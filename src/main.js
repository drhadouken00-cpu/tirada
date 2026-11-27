/**
 * main.js — Controlador de la aplicación Tirada.
 *
 * Orden de una tirada (garantía de equidad):
 *   1. RNG decide los valores  (roll.js / rng.js)
 *   2. Motor de reglas interpreta (rules.js)
 *   3. Física simula el lanzamiento con esos valores como objetivo (physics.js)
 *   4. Render reproduce la trayectoria; la malla está rotada por simetría para
 *      que la cara superior final == valor registrado (verificado al final).
 */
import { GAMES, getGame } from './data/games.js';
import { createStore } from './store.js';
import { TableRenderer } from './render.js';
import { simulate } from './physicsClient.js';
import { restingPose } from './physics.js';
import { DiceAudio } from './audio.js';
import { planRoll, totalDice, compositionText, newGroupId } from './roll.js';
import { clampCounts, groupsFor, countsFromGroups, summaryText, canRoll as wyrdCanRoll } from './wyrd.js';
import { spokenSummary } from './rules.js';
import { appearanceFor, lookGame, variantFor } from './appearance.js';
import { getDieGeometry, upSlot } from './dice/geometry.js';
import { slotValues } from './dice/faces.js';
import { renderGameSelector } from './ui/gameSelector.js';
import { renderPrep } from './ui/prepPanel.js';
import { renderResult } from './ui/results.js';
import { setupHistory } from './ui/history.js';
import { setupSettings } from './ui/settings.js';
import { $ } from './ui/dom.js'; // h: ver importación WoD
import { renderBoard as renderBoardPanel } from './ui/boardPanel.js';
import { normalizeSystem, effectiveParams, clampSystem } from './system.js';
import { randomFloat } from './rng.js';
import { WOD_RULES, planWodState, wavesFor, applyWillpower, canSpendWillpower, autoPickWillpower, willpowerCandidates, willpowerMax } from './wod.js';
import { interpretWod } from './rules.js';
import { colorName } from './data/colors.js';
import { h } from './ui/dom.js';
import { setAssetResolver } from './assets.js';
import { createImageStore } from './editor/imageStore.js';
import { annotateResult, imageRefs } from './editor/model.js';
import { openFaceEditor } from './ui/faceEditor.js';

const store = createStore();
const prefs = store.getPrefs();
// Imágenes del editor de caras (IndexedDB): las rutas 'idb:…' se resuelven a URL blob:
const images = createImageStore();
setAssetResolver((id) => images.url(id));

const app = {
  store,
  images,
  state: {
    prefs,
    game: getGame(prefs.gameId),
    groups: [],
    params: {},
    presetId: null,
    ruleOverride: null,
    activeSetId: null,
    rolling: false,
  },
};

// ------------------------------------------------------------------ servicios
const renderer = new TableRenderer($('#tapete'), { quality: prefs.quality, felt: { color: prefs.feltColor || '#1f5a3d' } });
const audio = new DiceAudio({ enabled: prefs.soundOn, volume: prefs.volume });

// Calidad adaptativa: en móvil/equipos modestos, si la animación va pobre (< ~30 fps sostenidos) en calidad alta,
// pasar a «reducida» y recordarlo — salvo que el usuario haya elegido la calidad en Ajustes (su elección manda).
const lowEnd = () => renderer.mobile || (navigator.hardwareConcurrency || 8) <= 4 || (navigator.deviceMemory || 8) <= 3;
renderer.onPoorPerf = () => {
  const p = app.state.prefs;
  if (p.qualityUser || p.quality !== 'alta' || !lowEnd()) return;
  // Se aplica al terminar la tirada en curso (cambiar materiales a mitad de animación daría un salto)
  pendingAutoQuality = true;
};
let pendingAutoQuality = false;
function applyPendingQuality() {
  if (!pendingAutoQuality) return;
  pendingAutoQuality = false;
  updatePrefs({ quality: 'reducida', qualityAuto: true }, true, { keepDice: true });
  stageMsg('Calidad gráfica reducida automáticamente para ir más fluido (puedes cambiarla en Ajustes).');
  setTimeout(() => { if ($('#stage-msg').textContent.startsWith('Calidad gráfica')) stageMsg(''); }, 5000);
}

// Resultado compacto en móvil: sólo titular + «Detalles» y la bandeja encuadrada por encima
const COMPACT_MQ = globalThis.matchMedia?.('(max-width: 860px), (orientation: landscape) and (max-height: 500px)');
const RESULT_RESERVE = 80; // px que ocupa el resultado plegado (+ margen) — fijo para que la cámara no salte al aparecer
function syncCompact() {
  const on = !!COMPACT_MQ?.matches;
  $('#result').classList.toggle('compact', on);
  renderer.setBottomInset(on ? RESULT_RESERVE : 0);
}

/** Física en el worker con aviso «Lanzando…» (botón al instante; aviso en el tapete si tarda > 120 ms). */
async function simulateWithCue(payload) {
  const btn = $('#btn-roll');
  const prev = btn.textContent;
  btn.textContent = 'Lanzando…';
  const cue = $('#stage-cue');
  const t = setTimeout(() => { cue.hidden = false; }, 120);
  try { return await simulate(payload); } finally { clearTimeout(t); cue.hidden = true; btn.textContent = prev; }
}

const systemReducedMotion = () => globalThis.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
const reducedMotion = () => (app.state.prefs.reducedMotion ?? systemReducedMotion());

// ------------------------------------------------------------------ juegos y sets
function cloneGroups(groups) {
  return groups.map((g) => ({ id: newGroupId(), type: g.type, count: g.count, color: g.color }));
}

function selectGame(id, { keepGroups = false } = {}) {
  const game = getGame(id);
  const s = app.state;
  s.game = game;
  s.params = normalizeSystem(game, s.prefs.systemByGame?.[game.id]);
  s.presetId = null;
  s.ruleOverride = null;
  // Set integrado (variante de aspecto) persistido por juego, p. ej. Veritas «Números»/«Símbolos»
  s.variantId = variantFor(game, s.prefs.variantByGame?.[game.id])?.id || null;
  const setId = game.wyrd ? null : s.prefs.activeSetByGame?.[game.id] || null;   // Wyrd: sin sets
  const set = setId ? store.getSet(setId) : null;
  s.activeSetId = set ? set.id : null;
  if (game.wyrd) {
    // Lanzador de Wyrd: recuentos Blanco/Negro persistidos por juego
    s.wyrdCounts = clampCounts(s.prefs.countsByGame?.[game.id] ?? game.wyrd.defaults);
    if (!keepGroups) s.groups = cloneGroups(groupsFor(s.wyrdCounts));
  } else if (!keepGroups) {
    s.groups = cloneGroups(set ? set.groups : game.defaultGroups);
    // Juegos cuyo panel define los dados (V5: Reserva/Hambre)
    if (!set) applySystemToGroups(true);
    else syncSystemFromGroups();
  }
  updatePrefs({ gameId: game.id }, false);
  $('#current-game').textContent = game.name;
  document.title = `Tirada · ${game.name}`;
  renderGameSelector($('#game-list'), GAMES, game.id, (gid) => selectGame(gid));
  renderPrep(app);
  renderBoard(app);
  previewDice();
}

// ------------------------------------------------------------------ panel «Sistema»
function renderBoard(a) {
  renderBoardPanel(a);
  const b = $('#board');
  renderer.setTopInset(b.hidden ? 0 : b.offsetHeight + 14);
}
const plainGroups = () => app.state.groups.map(({ type, count, color }) => ({ type, count, color }));

/** Recalcula los grupos a partir del panel (si el juego lo declara). */
function applySystemToGroups(force = false) {
  const { game } = app.state;
  if (!game.groupsFromSystem) return false;
  const next = game.groupsFromSystem(effectiveParams(game, app.state.params), plainGroups());
  if (!next) return false;
  if (!force && JSON.stringify(next) === JSON.stringify(plainGroups())) return false;
  app.state.groups = cloneGroups(next);
  return true;
}
/** Sincroniza el panel desde los grupos editados a mano (V5: Reserva/Hambre). */
function syncSystemFromGroups() {
  const { game } = app.state;
  if (!game.systemFromGroups) return;
  app.state.params = clampSystem(game, { ...app.state.params, ...game.systemFromGroups(plainGroups(), effectiveParams(game, app.state.params)) });
  persistSystem();
}
function persistSystem() {
  const s = app.state;
  updatePrefs({ systemByGame: { ...(s.prefs.systemByGame || {}), [s.game.id]: s.params } }, false);
}

/**
 * Cambia valores del panel. `onPatch` activa/desactiva entradas opcionales.
 */
app.setSystem = (patch, onPatch = null) => {
  const s = app.state;
  const affects = Object.keys(patch).some((k) => s.game.system.find((i) => i.id === k)?.affectsGroups);
  s.params = clampSystem(s.game, { ...s.params, ...patch, _on: { ...s.params._on, ...(onPatch || {}) } });
  persistSystem();
  if (affects) {
    const preset = s.game.presets.find((p) => p.id === s.presetId);
    if (preset?.lockSystem) { s.presetId = null; s.ruleOverride = null; }
    if (applySystemToGroups()) { renderPrep(app); previewDice(); }
  }
  const focusId = document.activeElement?.id;
  renderBoard(app);
  if (focusId) document.getElementById(focusId)?.focus();
};

app.loadSet = (setId) => {
  const s = app.state;
  const set = setId ? store.getSet(setId) : null;
  s.activeSetId = set?.id || null;
  s.groups = cloneGroups(set ? set.groups : s.game.defaultGroups);
  s.presetId = null; s.ruleOverride = null;
  if (set) syncSystemFromGroups(); else applySystemToGroups(true);
  renderBoard(app);
  updatePrefs({ activeSetByGame: { ...s.prefs.activeSetByGame, [s.game.id]: s.activeSetId } }, false);
  renderPrep(app, '#set-select');
  previewDice();
  announce(set ? `Set «${set.name}» cargado.` : 'Set predeterminado cargado.');
};

/** Elige un set integrado (variante de aspecto) del juego; sólo cambia el aspecto de los dados. */
app.setVariant = (variantId) => {
  const s = app.state;
  const v = variantFor(s.game, variantId);
  if (!v) return;
  s.variantId = v.id;
  updatePrefs({ variantByGame: { ...(s.prefs.variantByGame || {}), [s.game.id]: v.id } }, false);
  if (s.activeSetId) app.loadSet(null);
  else { renderPrep(app, '#set-select'); previewDice(); }
  announce(`Set «${v.name}» elegido.`);
};

app.saveSet = (asNew) => {
  const s = app.state;
  const current = s.activeSetId ? store.getSet(s.activeSetId) : null;
  const persist = (name, assign) => {
    const saved = store.saveSet({
      ...(asNew ? {} : current),
      id: asNew ? undefined : current?.id,
      name,
      gameId: assign ? s.game.id : null,
      groups: s.groups.map(({ type, count, color }) => ({ type, count, color })),
      appearance: (asNew ? null : current?.appearance) || {}, // overrides por cara (editor futuro)
    });
    s.activeSetId = saved.id;
    updatePrefs({ activeSetByGame: { ...s.prefs.activeSetByGame, [s.game.id]: saved.id } }, false);
    renderPrep(app, '#set-select');
    announce(`Set «${saved.name}» guardado.`);
  };
  if (!asNew && current) return persist(current.name, current.gameId != null);
  const dlg = $('#dlg-saveset');
  const name = $('#saveset-name');
  name.value = '';
  dlg.returnValue = '';
  dlg.showModal();
  dlg.addEventListener('close', function onClose() {
    dlg.removeEventListener('close', onClose);
    if (dlg.returnValue === 'ok' && name.value.trim()) persist(name.value.trim(), $('#saveset-game').checked);
  });
};

app.duplicateSet = () => {
  const copy = store.duplicateSet(app.state.activeSetId);
  if (copy) app.loadSet(copy.id);
};
app.deleteSet = () => {
  const set = store.getSet(app.state.activeSetId);
  if (set && confirm(`¿Eliminar el set «${set.name}»?`)) { store.deleteSet(set.id); gcImages(); app.loadSet(null); }
};
/** Borra del IndexedDB las imágenes que ya no usa ningún set. */
function gcImages() {
  const used = new Set();
  for (const st of store.listSets()) for (const id of imageRefs(st)) used.add(id);
  images.gc(used).catch(() => {});
}

// ------------------------------------------------------------------ editor de caras (PRD §7)
/** Abre el editor (setId = set personalizado a editar; null = set nuevo). */
app.openEditor = (setId = null) => {
  const s = app.state;
  openFaceEditor({
    game: s.game, games: GAMES, store, images, physics: s.prefs.physics, quality: s.prefs.quality,
    onSaved: (saved) => app.loadSet(saved.id),
    onDeleted: () => app.loadSet(null),
  }, setId);
};

// ------------------------------------------------------------------ grupos, presets, parámetros
app.addGroup = () => {
  const g = app.state.game;
  app.state.groups.push({ id: newGroupId(), type: g.dice.includes('d6') ? 'd6' : g.dice[0], count: 1, color: g.colors[0].id });
  syncSystemFromGroups();
  renderBoard(app);
  renderPrep(app, '.group:last-child .type-sel');
  previewDice();
};
app.removeGroup = (id) => {
  app.state.groups = app.state.groups.filter((g) => g.id !== id);
  syncSystemFromGroups();
  renderBoard(app);
  renderPrep(app, '#add-group');
  previewDice();
};
app.groupsChanged = (rerender = false) => {
  if (rerender) renderPrep(app);
  syncSystemFromGroups();
  renderBoard(app);
  previewDice();
};
app.applyPreset = (p) => {
  const s = app.state;
  s.groups = cloneGroups(p.groups);
  s.presetId = p.id;
  s.ruleOverride = p.rule || null;
  if (p.system) { s.params = clampSystem(s.game, { ...s.params, ...p.system }); persistSystem(); }
  if (!p.lockSystem) syncSystemFromGroups();
  renderPrep(app);
  renderBoard(app);
  previewDice();
  announce(`Preset ${p.label} aplicado.`);
};
app.clearPreset = () => { app.state.presetId = null; app.state.ruleOverride = null; renderPrep(app, '#add-group'); renderBoard(app); };

app.updateSummary = () => {
  const s = app.state;
  if (s.game.wyrd) {
    $('#sheet-summary').textContent = summaryText(s.wyrdCounts);
    if (!s.rolling) $('#btn-roll').disabled = !wyrdCanRoll(s.wyrdCounts);   // LANZAR desactivado con 0 dados
    return;
  }
  $('#sheet-summary').textContent = `Preparación · ${compositionText(s.groups, s.game) || 'sin dados'}`;
  if (!s.rolling) $('#btn-roll').disabled = false;
};

/** Lanzador de Wyrd: cambia el número de dados de un color (con límites 6/4/10) y lo persiste. */
app.setWyrdCount = (color, n, focusSel = null) => {
  const s = app.state;
  if (!s.game.wyrd || s.rolling) return;
  s.wyrdCounts = clampCounts({ ...s.wyrdCounts, [color]: n });
  s.groups = cloneGroups(groupsFor(s.wyrdCounts));
  updatePrefs({ countsByGame: { ...(s.prefs.countsByGame || {}), [s.game.id]: s.wyrdCounts } }, false);
  renderPrep(app, focusSel);
  previewDice();
};

// ------------------------------------------------------------------ preferencias
function updatePrefs(patch, apply = true, { keepDice = false } = {}) {
  const before = app.state.prefs;
  app.state.prefs = store.setPrefs(patch);
  const p = app.state.prefs;
  if (!apply) return;
  if (p.quality !== before.quality) { renderer.setQuality(p.quality); if (!keepDice) previewDice(); }
  if (p.feltColor !== before.feltColor) renderer.setFelt({ color: p.feltColor });
  audio.setEnabled(p.soundOn);
  audio.setVolume(p.volume);
  syncSoundButton();
  if (p.maxDice !== before.maxDice) renderPrep(app);
}
app.updatePrefs = updatePrefs;

function syncSoundButton() {
  const b = $('#btn-sound');
  b.setAttribute('aria-pressed', String(app.state.prefs.soundOn));
  b.querySelector('.wave')?.setAttribute('opacity', app.state.prefs.soundOn ? '1' : '0');
  b.setAttribute('aria-label', app.state.prefs.soundOn ? 'Sonido activado' : 'Sonido desactivado');
}

// ------------------------------------------------------------------ anuncios accesibles
function announce(text) {
  const el = $('#announcer');
  el.textContent = '';
  setTimeout(() => { el.textContent = text; }, 30);
}
function stageMsg(text) {
  const el = $('#stage-msg');
  el.textContent = text || '';
  el.hidden = !text;
}

// ------------------------------------------------------------------ vista previa (dados en reposo)
let previewTimer = 0;
function previewDice() {
  clearTimeout(previewTimer);
  previewTimer = setTimeout(() => {
    if (app.state.rolling) return;
    const s = app.state;
    const dice = s.groups.flatMap((g) => Array.from({ length: Math.min(g.count, 40) }, () => ({ type: g.type, color: g.color })))
      .slice(0, s.prefs.maxDice);
    renderer.setDice(dice, (d) => appearanceFor(lookGame(s.game, s.variantId), d, currentSet()));
    // Pose de reposo cosmética mostrando la cara más alta del dado
    renderer.showStatic(dice.map((d) => {
      const vals = slotValues(d.type);
      return restingPose(d.type, Math.max(...vals), (randomFloat() - 0.5) * 0.8);
    }));
    $('#result').hidden = true;
  }, 60);
}
const currentSet = () => (app.state.activeSetId ? store.getSet(app.state.activeSetId) : null);

// ------------------------------------------------------------------ tirada
/**
 * @param {{fixedValues?:number[], groups?:object[], fromHistory?:object}} [opts]
 */
async function roll(opts = {}) {
  const s = app.state;
  if (s.rolling) return;
  if (isWod() && !opts.fixedValues) return rollWod();
  if (s.game.wyrd && !wyrdCanRoll(countsFromGroups(opts.groups || s.groups))) {
    stageMsg('Elige al menos 1 dado para lanzar.'); announce('No hay dados que lanzar.'); return;
  }
  const groups = opts.groups || s.groups;
  const n = totalDice(groups);
  if (n === 0) { stageMsg('Añade al menos un grupo de dados.'); announce('No hay dados que lanzar.'); return; }
  if (n > s.prefs.maxDice) { stageMsg(`Máximo ${s.prefs.maxDice} dados por tirada (hay ${n}).`); announce(`Demasiados dados: ${n} de ${s.prefs.maxDice}.`); return; }
  stageMsg('');
  audio.unlock();
  s.rolling = true;
  const btn = $('#btn-roll');
  btn.disabled = true;
  btn.textContent = 'Rodando…';
  $('#result').hidden = true;
  clearTimeout(previewTimer);
  try {
    // 1-2: RNG + reglas (antes de cualquier física)
    const params = effectiveParams(s.game, s.params);
    const plan = planRoll({ game: s.game, groups, params, ruleOverride: s.ruleOverride, fixedValues: opts.fixedValues || null });
    const set = currentSet();
    renderer.setDice(plan.dice, (d) => appearanceFor(lookGame(s.game, s.variantId), d, set));

    if (opts.fixedValues) {
      // «Reproducir resultado»: sin sorteo ni trayectoria; dados en reposo con sus valores
      renderer.showStatic(plan.dice.map((d) => restingPose(d.type, d.value, (randomFloat() - 0.5) * 0.8)));
    } else {
      // 3-4: física con los valores como objetivo y reproducción
      const sim = await simulateWithCue({
        dice: plan.dice.map((d) => ({ type: d.type, target: d.value })),
        settings: s.prefs.physics,
        tray: renderer.tray,
      });
      await renderer.play(sim, {
        reducedMotion: reducedMotion(),
        onImpact: (ev) => audio.impact(ev, plan.dice[ev.die]?.type),
      });
    }
    verifyVisible(plan.dice);
    annotateResult(plan.result, set);   // clasificación/efecto de las caras del set personalizado
    renderResult(s.game, plan.result);
    renderWodActions(null);
    announce(spokenSummary(plan.result, s.game.name));
    if (!opts.fixedValues) {
      const preset = s.game.presets.find((p) => p.id === s.presetId);
      store.addHistory({
        gameId: s.game.id,
        gameName: s.game.name,
        setId: s.activeSetId,
        setName: set?.name || variantFor(s.game, s.variantId)?.name || 'Predeterminado', variantId: s.variantId || null,
        presetId: s.presetId,
        presetLabel: preset?.label || null,
        ruleOverride: s.ruleOverride,
        groups: groups.map(({ type, count, color }) => ({ type, count, color })),
        composition: compositionText(groups, s.game),
        params,                                 // valores efectivos usados por las reglas
        system: structuredClone(s.params),      // valores crudos del panel (para restaurar)
        physics: { ...s.prefs.physics },
        dice: plan.dice.map((d, i) => ({ type: d.type, color: d.color, colorName: d.colorName, value: d.value, display: plan.display[i] })),
        result: { headline: plan.result.headline, headlineLabel: plan.result.headlineLabel, subline: plan.result.subline || '', explanation: plan.result.explanation },
        // Wyrd: desglose Blancos / Negros / Total
        ...(plan.result.wyrd ? { wyrd: { groups: plan.result.wyrd.groups.map(({ color, label, count, values, sum }) => ({ color, label, count, values, sum })), total: plan.result.wyrd.total, lines: plan.result.wyrd.lines } } : {}),
      });
    }
    window.__tirada.last = plan;
  } catch (e) {
    console.error(e);
    stageMsg('Error al lanzar los dados.');
  } finally {
    s.rolling = false;
    btn.disabled = false;
    btn.textContent = 'Lanzar';
    app.updateSummary();
    applyPendingQuality();
  }
}

/** Comprueba que la cara superior VISIBLE de cada dado coincide con el valor registrado. */
function verifyVisible(dice) {
  const qs = renderer.visualQuaternions();
  const seen = dice.map((d, i) => slotValues(d.type)[upSlot(getDieGeometry(d.type), qs[i]).slot]);
  const ok = seen.every((v, i) => v === dice[i].value);
  window.__tirada.lastCheck = { ok, recorded: dice.map((d) => d.value), visible: seen };
  if (!ok) console.error('Cara visible ≠ resultado registrado', window.__tirada.lastCheck);
  return ok;
}

// ------------------------------------------------------------------ historial
function restoreFrom(entry) {
  if (entry.gameId !== app.state.game.id) selectGame(entry.gameId, { keepGroups: true });
  const s = app.state;
  s.groups = cloneGroups(entry.groups);
  if (entry.variantId && variantFor(s.game, entry.variantId)) s.variantId = entry.variantId;
  if (s.game.wyrd) {
    s.wyrdCounts = countsFromGroups(entry.groups);
    s.groups = cloneGroups(groupsFor(s.wyrdCounts));
    updatePrefs({ countsByGame: { ...(s.prefs.countsByGame || {}), [s.game.id]: s.wyrdCounts } }, false);
  }
  if (entry.system) s.params = normalizeSystem(s.game, entry.system);
  else if (entry.params) {
    // Entradas antiguas: sólo valores efectivos (null = opcional desactivado)
    const on = {};
    for (const [k, v] of Object.entries(entry.params)) if (v === null) on[k] = false; else on[k] = true;
    s.params = normalizeSystem(s.game, { ...entry.params, _on: on });
  }
  s.params = clampSystem(s.game, s.params);
  persistSystem();
  s.presetId = entry.presetId || null;
  s.ruleOverride = entry.ruleOverride || null;
  renderPrep(app);
  renderBoard(app);
}
app.repeatFromHistory = (entry) => { restoreFrom(entry); roll(); };
app.replayFromHistory = (entry) => {
  if (entry.wod) return replayWod(entry);
  restoreFrom(entry);
  roll({ fixedValues: entry.dice.map((d) => d.value) });
};


// ------------------------------------------------------------------ El Réquiem · sistema compartido de tiradas
/**
 * Tirada WoD: el RNG decide TODO (reserva + repeticiones de cada 10) antes de animar.
 * Animación por oleadas: oleada 0 = reserva; oleada k = repetición k de los 10 (dados nuevos
 * lanzados con los anteriores como obstáculos fijos). Al final se verifica cada cara visible.
 */
let wod = null; // { state, color, colorName, rendered:[{die, step, value}], replay }
const isWod = () => app.state.game.rule.kind === 'wod';
function wodTracker(p) {
  return p.controlVoluntad ? { current: Number(p.voluntad) || 0, max: willpowerMax(p.resolucion, p.compostura) } : null;
}
function wodResult() {
  const p = effectiveParams(app.state.game, app.state.params);
  return annotateResult(interpretWod(wod.state, { color: wod.color, colorName: wod.colorName, tracker: wodTracker(p) }), currentSet());
}

/** Lanza una oleada de dados nuevos sobre la bandeja (los existentes quedan como obstáculos). */
async function throwWave(entries, fresh) {
  const s = app.state;
  const dice = entries.map((e) => ({ type: 'd10', color: wodDieColor(e.die) }));
  const look = (d) => appearanceFor(lookGame(s.game, s.variantId), d, currentSet());
  const obstacles = fresh ? [] : renderer.restPoses();
  const idx = fresh ? (renderer.setDice(dice, look), dice.map((_, i) => i)) : renderer.appendDice(dice, look);
  if (fresh) wod.rendered = [];
  wod.rendered.push(...entries);
  const sim = await simulateWithCue({ dice: entries.map((e) => ({ type: 'd10', target: e.value })), settings: s.prefs.physics, tray: renderer.tray, obstacles });
  await renderer.play(sim, { reducedMotion: reducedMotion(), indices: idx, onImpact: (ev) => audio.impact(ev, 'd10') });
}
async function animateWod(indices, fresh) {
  const waves = wavesFor(wod.state.dice, indices);
  for (let k = 0; k < waves.length; k++) {
    if (k > 0) stageMsg(`El 10 se repite… (${k}.ª repetición)`);
    await throwWave(waves[k], fresh && k === 0);
  }
  stageMsg('');
}
/** Color del dado i de la tirada WoD (los especiales de la capa sobrenatural llevan el suyo). */
function wodDieColor(i) {
  const sn = wod.state.supernatural;
  return wod.state.dice[i]?.special && sn ? sn.color : wod.color;
}
function wodDiceList() { return wod.rendered.map((r) => ({ type: 'd10', value: r.value })); }

function startRolling(label = 'Rodando…') {
  app.state.rolling = true;
  const btn = $('#btn-roll');
  btn.disabled = true;
  btn.textContent = label;
  $('#result').hidden = true;
  clearTimeout(previewTimer);
  audio.unlock();
}
function stopRolling() {
  app.state.rolling = false;
  const btn = $('#btn-roll');
  btn.disabled = false;
  btn.textContent = 'Lanzar';
  applyPendingQuality();
}

function recordWod(result, extraLabel = null) {
  const s = app.state;
  const set = currentSet();
  const live = result.perDie.filter((d) => !d.dropped);
  store.addHistory({
    gameId: s.game.id, gameName: s.game.name, setId: s.activeSetId, setName: set?.name || variantFor(s.game, s.variantId)?.name || 'Predeterminado', variantId: s.variantId || null,
    presetId: null, presetLabel: extraLabel || (wod.state.mode === 'normal' ? null : result.headlineLabel), ruleOverride: null,
    groups: plainGroups(),
    composition: `${wod.state.dice.length}d10 ${wod.colorName.toLowerCase()}${wod.state.supernatural?.count ? ` (${wod.state.supernatural.count} de ${wod.state.supernatural.label})` : ''}${result.chains.length ? ` + ${live.length - wod.state.dice.length} por 10` : ''}`,
    params: effectiveParams(s.game, s.params), system: structuredClone(s.params), physics: { ...s.prefs.physics },
    dice: live.map((d) => ({ type: 'd10', color: d.color, colorName: d.colorName, value: d.value, display: d.display })),
    wod: structuredClone({ ...wod.state, color: wod.color, colorName: wod.colorName }),
    result: { headline: result.headline, headlineLabel: result.headlineLabel, subline: result.subline || '', explanation: result.explanation },
  });
}

function showWodResult(result) {
  renderResult(app.state.game, result);
  renderWodActions(result);
  announce(spokenSummary(result, app.state.game.name) + (result.chains?.length ? ` Repeticiones del 10: ${result.chains.join('; ')}.` : ''));
}

async function rollWod() {
  const s = app.state;
  if (s.rolling) return;
  if (applySystemToGroups()) renderPrep(app);
  const params = effectiveParams(s.game, s.params);
  // 1) RNG: reserva (y explosiones, si las hubiera) antes de cualquier física
  const sn = s.game.supernatural || null;
  const state = planWodState(params, { supernatural: sn });
  if (state.supernatural) state.supernatural.colorName = colorName(s.game, sn.color);
  const color = s.groups.find((g) => g.color !== sn?.color)?.color || s.game.colors.find((c) => c.id !== sn?.color).id;
  wod = { state, color, colorName: colorName(s.game, color), rendered: [], replay: false };
  if (state.noRoll) {
    const r = interpretWod(state, { color, colorName: wod.colorName });
    stageMsg('Reserva 0: no se tira.');
    showWodResult(r);
    return;
  }
  if (state.pool.dice > s.prefs.maxDice) { stageMsg(`Máximo ${s.prefs.maxDice} dados por tirada (hay ${state.pool.dice}).`); return; }
  stageMsg('');
  startRolling();
  try {
    await animateWod(null, true);
    verifyVisible(wodDiceList());
    const result = wodResult();
    // Virtud/Vicio con Voluntad registrada: aplicar la recuperación
    if (result.recovery?.tracker && result.recovery.recovered) {
      s.params = clampSystem(s.game, { ...s.params, voluntad: result.recovery.tracker.current });
      persistSystem();
      renderBoard(app);
    }
    showWodResult(result);
    recordWod(result);
    window.__tirada.last = { wod: wod.state, result };
  } catch (e) {
    console.error(e);
    stageMsg('Error al lanzar los dados.');
  } finally { stopRolling(); }
}

/** §19 Gastar Voluntad: repite hasta 3 dados normales fallidos de la última tirada (una vez). */
async function spendWillpower(indices) {
  const s = app.state;
  if (s.rolling || !wod || wod.replay) return;
  const p = effectiveParams(s.game, s.params);
  const tracker = wodTracker(p);
  const can = canSpendWillpower(wod.state, tracker);
  if (!can.ok) { announce(can.reason); return; }
  const next = applyWillpower(wod.state, indices); // RNG decide los nuevos valores (y sus 10) ya
  startRolling('Voluntad…');
  try {
    const drop = wod.rendered.map((r, i) => (next.willpowerIndices.includes(r.die) ? i : -1)).filter((i) => i >= 0);
    renderer.removeDice(drop);
    wod.rendered = wod.rendered.filter((_, i) => !drop.includes(i));
    wod.state = next;
    await animateWod(next.willpowerIndices, false);
    verifyVisible(wodDiceList());
    if (tracker) {
      s.params = clampSystem(s.game, { ...s.params, voluntad: Math.max(0, tracker.current - WOD_RULES.willpower.cost) });
      persistSystem();
      renderBoard(app);
    }
    const result = wodResult();
    showWodResult(result);
    recordWod(result, 'Gastar Voluntad');
    window.__tirada.last = { wod: wod.state, result };
  } catch (e) {
    console.error(e);
    stageMsg('Error al repetir con Voluntad.');
  } finally { stopRolling(); }
}
app.spendWillpower = spendWillpower;

/** Botonera bajo el resultado: elegir dados fallidos (auto: los más bajos) y gastar Voluntad. */
function renderWodActions(result) {
  const box = $('#result-actions');
  box.replaceChildren();
  box.hidden = true;
  if (!result || result.kind !== 'wod' || result.noRoll || !wod || wod.state.mode !== 'normal') return;
  box.hidden = false;
  if (wod.replay) { box.append(h('p', { class: 'muted' }, 'Reproducción del historial: la Voluntad no se puede gastar aquí.')); return; }
  if (wod.state.willpowerUsed) { box.append(h('p', { class: 'muted' }, 'Voluntad ya gastada en esta tirada.')); return; }
  const tracker = wodTracker(effectiveParams(app.state.game, app.state.params));
  const can = canSpendWillpower(wod.state, tracker);
  if (!can.ok) { box.append(h('p', { class: 'muted' }, can.reason)); return; }
  const max = WOD_RULES.willpower.rerollMax;
  const chosen = new Set(autoPickWillpower(wod.state.dice));
  const btn = h('button', { type: 'button', class: 'btn primary small', id: 'btn-willpower' });
  const sync = () => {
    btn.textContent = `Gastar Voluntad · repetir ${chosen.size} ${chosen.size === 1 ? 'dado' : 'dados'}`;
    btn.disabled = chosen.size === 0;
    chips.forEach((c) => c.setAttribute('aria-pressed', String(chosen.has(Number(c.dataset.i)))));
  };
  const chips = willpowerCandidates(wod.state.dice).map((i) => h('button', {
    type: 'button', class: 'wp-chip', 'data-i': i, 'aria-label': `Dado ${i + 1}: ${wod.state.dice[i].chain[0]}`,
    onclick: () => { if (chosen.has(i)) chosen.delete(i); else if (chosen.size < max) chosen.add(i); sync(); },
  }, String(wod.state.dice[i].chain[0])));
  btn.addEventListener('click', () => spendWillpower([...chosen]));
  box.append(
    h('p', { class: 'wp-help' }, `Voluntad${tracker ? ` (${tracker.current}/${tracker.max})` : ''}: elige hasta ${max} dados fallidos (preseleccionados los más bajos)`
      + `${wod.state.supernatural?.count ? `; los dados de ${wod.state.supernatural.label} no se pueden repetir` : ''}.`),
    h('div', { class: 'wp-chips' }, ...chips), btn);
  sync();
}

/** «Reproducir resultado» de una tirada WoD: dados en reposo con todos sus valores, sin sorteo. */
function replayWod(entry) {
  restoreFrom(entry);
  const s = app.state;
  const st = structuredClone(entry.wod);
  wod = { state: st, color: st.color, colorName: st.colorName, rendered: [], replay: true };
  wod.rendered = wavesFor(st.dice).flat();
  renderer.setDice(wod.rendered.map((r) => ({ type: 'd10', color: wodDieColor(r.die) })), (d) => appearanceFor(lookGame(s.game, s.variantId), d, currentSet()));
  renderer.showStatic(wod.rendered.map((r) => restingPose('d10', r.value, (randomFloat() - 0.5) * 0.8)));
  verifyVisible(wodDiceList());
  showWodResult(interpretWod(st, { color: wod.color, colorName: wod.colorName }));
}

// ------------------------------------------------------------------ eventos globales
$('#btn-roll').addEventListener('click', () => roll());
$('#btn-sound').addEventListener('click', () => { audio.unlock(); updatePrefs({ soundOn: !app.state.prefs.soundOn }); });
$('#result-close').addEventListener('click', () => { $('#result').hidden = true; $('#btn-roll').focus(); });
$('#result-more').addEventListener('click', () => {
  const box = $('#result');
  const open = !box.classList.contains('expanded');
  box.classList.toggle('expanded', open);
  $('#result-more').setAttribute('aria-expanded', String(open));
  $('#result-more').textContent = open ? 'Menos' : 'Detalles';
});
COMPACT_MQ?.addEventListener?.('change', syncCompact);
syncCompact();
$('#sheet-toggle').addEventListener('click', () => {
  const prep = $('#prep');
  const open = !prep.classList.contains('open');
  prep.classList.toggle('open', open);
  $('#sheet-toggle').setAttribute('aria-expanded', String(open));
});
document.addEventListener('keydown', (e) => {
  // Espacio = Lanzar cuando el foco no está en un control
  const t = e.target;
  const inControl = t.closest?.('input, select, textarea, button, dialog, [contenteditable]');
  if (e.code === 'Space' && !inControl) { e.preventDefault(); roll(); }
});

// El panel «Sistema» cambia de alto al redimensionar: reajustar el encuadre
new ResizeObserver(() => { const b = $('#board'); renderer.setTopInset(b.hidden ? 0 : b.offsetHeight + 14); }).observe($('#board'));

// ------------------------------------------------------------------ arranque
window.__tirada = { app, roll, renderer };
setupHistory(app);
setupSettings(app);
syncSoundButton();
selectGame(app.state.game.id);
