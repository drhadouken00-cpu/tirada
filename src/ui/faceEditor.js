/**
 * faceEditor.js — EDITOR DE CARAS (PRD §7). Diálogo a pantalla casi completa:
 *   izquierda: datos del set (nombre, punto de partida, tipo, color, textura, logo) y caras;
 *   derecha: vista previa 3D sobre la GEOMETRÍA REAL (arrastrar para girar, cara editada
 *   resaltada) y «Tirada de prueba» (RNG primero, física después, cara visible verificada).
 * Se abre desde el panel de preparación → sección «Set» → «Editor de caras…» / «Editar caras».
 */
import { h } from './dom.js';
import { TableRenderer } from '../render.js';
import { appearanceFor } from '../appearance.js';
import { restingPose } from '../physics.js';
import { simulate } from '../physicsClient.js';
import { rollValue } from '../roll.js';
import { getDieGeometry, upSlot } from '../dice/geometry.js';
import { slotValues, displayValue, possibleValues } from '../dice/faces.js';
import { DIE_TYPES } from '../dice/types.js';
import { resolveColor } from '../data/colors.js';
import { assetUrl } from '../assets.js';
import { FACE_CLASSES, LIMITS, classLabel, newCustomSet, fromBuiltin, builtinSources, changeType, updateFace,
  normalizeSet, imageRefs } from '../editor/model.js';
import { processUpload } from '../editor/upload.js';
import { exportSet, importSet } from '../editor/io.js';
import { ACCEPT } from '../editor/validate.js';

let dlg = null, renderer = null, ed = null;

/** Abre el editor. ctx: {game, games, store, images, physics, quality, onSaved(set), onDeleted()} */
export function openFaceEditor(ctx, setId = null) {
  const existing = setId ? ctx.store.getSet(setId) : null;
  const firstColor = ctx.game.colors[0].id;
  const draft = existing?.custom ? normalizeSet(structuredClone(existing))
    : newCustomSet({ name: 'Mis dados', gameId: ctx.game.id, type: ctx.game.dice.includes('d6') ? 'd6' : ctx.game.dice[0], color: firstColor, game: ctx.game });
  ed = { ctx, draft, existingId: existing?.custom ? existing.id : null, selected: possibleValues(draft.type).at(-1), notes: {}, test: null, busy: false };
  ensureDialog();
  render();
  dlg.showModal();
  if (!renderer) {
    renderer = new TableRenderer(dlg.querySelector('.fe-stage'), { quality: ctx.quality, closeUp: true, felt: { color: '#1f3f33' } });
    bindDrag();
  }
  requestAnimationFrame(() => { renderer.resize(); showPreview(true); });
  window.__tirada.editor = { get draft() { return ed?.draft; }, get test() { return ed?.test; }, select: (v) => selectFace(v) };
}

function ensureDialog() {
  if (dlg) return;
  dlg = h('dialog', { id: 'dlg-editor', class: 'dlg editor', 'aria-labelledby': 'fe-title' },
    h('div', { class: 'dlg-head' }, h('h2', { id: 'fe-title' }, 'Editor de caras'),
      h('button', { type: 'button', class: 'icon-btn', 'aria-label': 'Cerrar', onclick: () => close() }, '×')),
    h('div', { class: 'fe-main' },
      h('div', { class: 'fe-left' }),
      h('div', { class: 'fe-right' },
        h('div', { class: 'fe-stage', role: 'img', 'aria-label': 'Vista previa 3D del dado (arrastra para girar)' }),
        h('p', { class: 'fe-hint' }, 'Arrastra para girar el dado · la cara que editas aparece resaltada.'),
        h('div', { class: 'row fe-actions' },
          h('button', { type: 'button', class: 'btn small', id: 'fe-show', onclick: () => showPreview(true) }, 'Mostrar cara editada'),
          h('button', { type: 'button', class: 'btn small primary', id: 'fe-test', onclick: () => testRoll() }, 'Tirada de prueba')),
        h('p', { class: 'fe-test', id: 'fe-test-out', 'aria-live': 'polite' }))),
    h('div', { class: 'dlg-foot fe-foot' },
      h('button', { type: 'button', class: 'btn small', onclick: () => doExport() }, 'Exportar JSON'),
      h('label', { class: 'btn small file-btn' }, 'Importar JSON',
        h('input', { type: 'file', accept: 'application/json,.json', class: 'sr-only', id: 'fe-import', onchange: (e) => doImport(e.target) })),
      h('span', { class: 'spacer' }),
      h('button', { type: 'button', class: 'btn small danger', id: 'fe-delete', onclick: () => doDelete() }, 'Eliminar set'),
      h('button', { type: 'button', class: 'btn', onclick: () => close() }, 'Cancelar'),
      h('button', { type: 'button', class: 'btn primary', id: 'fe-save', onclick: () => save() }, 'Guardar set')));
  dlg.addEventListener('cancel', (e) => { e.preventDefault(); close(); });
  document.body.append(dlg);
}

// ------------------------------------------------------------------ helpers
const face = (v = ed.selected) => ed.draft.appearance[ed.draft.type].faces[v];
const ap = () => ed.draft.appearance[ed.draft.type];
function thumb(path, alt) {
  const img = h('img', { alt, class: 'fe-thumb' });
  if (!path) return null;
  if (path.startsWith('idb:')) ed.ctx.images.url(path).then((u) => { if (u) img.src = u; });
  else img.src = assetUrl(path);
  return img;
}
function notesFor(key) {
  const n = ed.notes[key];
  if (!n) return null;
  return h('ul', { class: 'fe-notes' }, ...n.errors.map((t) => h('li', { class: 'err' }, t)), ...n.warnings.map((t) => h('li', { class: 'warn' }, t)),
    n.ok && !n.warnings.length ? h('li', { class: 'ok' }, 'Imagen correcta.') : null);
}
function upload(kind, key, onId) {
  const input = h('input', { type: 'file', accept: ACCEPT[kind].join(','), class: 'sr-only', 'data-key': key });
  input.addEventListener('change', async () => {
    const file = input.files?.[0];
    if (!file) return;
    const r = await processUpload(file, kind, ed.ctx.images);
    ed.notes[key] = r;
    if (r.ok) onId(r.id);
    render(); schedulePreview();
  });
  return h('label', { class: 'btn small file-btn' }, kind === 'face' ? 'Subir PNG…' : 'Subir imagen…', input);
}
function range(label, value, [lo, hi], step, onInput, fmt = (v) => v) {
  const out = h('output', {}, fmt(value));
  const inp = h('input', { type: 'range', min: lo, max: hi, step, value, 'aria-label': label });
  inp.addEventListener('input', () => { out.textContent = fmt(Number(inp.value)); onInput(Number(inp.value)); });
  return h('label', { class: 'fe-range' }, h('span', {}, label), inp, out);
}
function setFace(patch, rerender = false) {
  ed.draft = updateFace(ed.draft, ed.selected, patch);
  if (rerender) render();
  else renderFaceChips();
  schedulePreview();
}

// ------------------------------------------------------------------ render del panel izquierdo
function render() {
  const { ctx, draft } = ed;
  const left = dlg.querySelector('.fe-left');
  const scroll = left.scrollTop;
  dlg.querySelector('#fe-delete').hidden = !ed.existingId;
  dlg.querySelector('#fe-title').textContent = ed.existingId ? `Editor de caras · ${draft.name}` : 'Editor de caras · set nuevo';

  const name = h('input', { id: 'fe-name', value: draft.name, maxlength: LIMITS.nameMax, autocomplete: 'off' });
  name.addEventListener('input', () => { ed.draft = { ...ed.draft, name: name.value }; });

  const sources = builtinSources(ctx.games);
  const src = h('select', { id: 'fe-source', 'aria-label': 'Punto de partida' },
    h('option', { value: '' }, 'Vacío (números)'),
    ...sources.map((s, i) => h('option', { value: i, selected: draft.source && draft.source.gameId === s.gameId && draft.source.color === s.color },
      `${s.gameName} · ${s.colorName} (${DIE_TYPES[s.type].label})`)));
  const srcBtn = h('button', { type: 'button', class: 'btn small', onclick: () => {
    const s = sources[Number(src.value)];
    if (src.value !== '' && !s) return;
    if (Object.values(ap().faces).some((f) => f.image) && !confirm('¿Sustituir las caras actuales por las del punto de partida?')) return;
    const base = s ? fromBuiltin(ctx.games.find((g) => g.id === s.gameId), { type: s.type, color: s.color, gameId: ctx.game.id })
      : newCustomSet({ name: draft.name, gameId: ctx.game.id, type: draft.type, color: draft.color, game: ctx.game });
    // El color base del set debe existir en el juego actual
    const color = ctx.game.colors.some((c) => c.id === base.color) ? base.color : draft.color;
    ed.draft = { ...base, name: ed.existingId ? draft.name : base.name, color, groups: [{ type: base.type, count: draft.groups[0].count, color }] };
    ed.selected = possibleValues(base.type).at(-1);
    ed.notes = {};
    render(); showPreview(true);
  } }, 'Usar');

  const typeSel = h('select', { id: 'fe-type', 'aria-label': 'Tipo de dado' },
    ...Object.values(DIE_TYPES).map((t) => h('option', { value: t.id, selected: t.id === draft.type }, t.longLabel || t.label)));
  typeSel.addEventListener('change', () => {
    if (Object.values(ap().faces).some((f) => f.image) && !confirm('Cambiar el tipo reinicia las caras. ¿Continuar?')) { typeSel.value = draft.type; return; }
    ed.draft = changeType(ed.draft, typeSel.value);
    ed.selected = possibleValues(typeSel.value).at(-1);
    render(); showPreview(true);
  });
  const colorSel = h('select', { id: 'fe-color', 'aria-label': 'Color base' },
    ...ctx.game.colors.map((c) => h('option', { value: c.id, selected: c.id === draft.color }, resolveColor(ctx.game, c.id).name)));
  colorSel.addEventListener('change', () => {
    const c = resolveColor(ctx.game, colorSel.value);
    ed.draft = { ...ed.draft, color: colorSel.value, appearance: { [draft.type]: { ...ap(), body: c.body, ink: c.ink } } };
    render(); schedulePreview();
  });
  const colorIn = (key, label) => {
    const i = h('input', { type: 'color', value: ap()[key] || '#888888', 'aria-label': label });
    i.addEventListener('input', () => { ed.draft = { ...ed.draft, appearance: { [ed.draft.type]: { ...ap(), [key]: i.value } } }; schedulePreview(); });
    return h('label', { class: 'fe-color' }, h('span', {}, label), i);
  };

  const body = h('div', { class: 'fe-asset' },
    thumb(ap().bodyImage, 'Textura del cuerpo') || h('span', { class: 'muted' }, 'Sin textura (color liso)'),
    upload('body', 'body', (id) => { ed.draft = { ...ed.draft, appearance: { [ed.draft.type]: { ...ap(), bodyImage: id } } }; }),
    ap().bodyImage ? h('button', { type: 'button', class: 'btn small', onclick: () => { ed.draft = { ...ed.draft, appearance: { [ed.draft.type]: { ...ap(), bodyImage: null } } }; delete ed.notes.body; render(); schedulePreview(); } }, 'Quitar') : null);
  const logo = h('div', { class: 'fe-asset' },
    thumb(draft.logo, 'Logo') || h('span', { class: 'muted' }, 'Sin logo'),
    upload('logo', 'logo', (id) => { ed.draft = { ...ed.draft, logo: id }; }),
    draft.logo ? h('button', { type: 'button', class: 'btn small', onclick: () => { ed.draft = { ...ed.draft, logo: null }; delete ed.notes.logo; render(); } }, 'Quitar') : null);

  left.replaceChildren(
    h('section', { class: 'fe-sec' },
      h('label', { class: 'field' }, h('span', {}, 'Nombre del set'), name),
      h('div', { class: 'field' }, h('span', {}, 'Punto de partida (duplica un dado integrado sin modificarlo)'), h('div', { class: 'row' }, src, srcBtn)),
      h('div', { class: 'fe-grid2' },
        h('label', { class: 'field' }, h('span', {}, 'Tipo de dado'), typeSel),
        h('label', { class: 'field' }, h('span', {}, 'Color base'), colorSel)),
      h('div', { class: 'row' }, colorIn('body', 'Color del cuerpo'), colorIn('ink', 'Color de números'))),
    h('section', { class: 'fe-sec' }, h('h3', {}, 'Textura del cuerpo'), h('p', { class: 'muted small' }, 'Separada de las caras: se recorta en cuadrado (sin estirar).'), body, notesFor('body')),
    h('section', { class: 'fe-sec' }, h('h3', {}, 'Logo del juego (opcional)'), logo, notesFor('logo')),
    h('section', { class: 'fe-sec' }, h('h3', {}, 'Caras'), h('div', { class: 'fe-chips', role: 'listbox', 'aria-label': 'Caras del dado' })),
    h('section', { class: 'fe-sec fe-face', id: 'fe-face' }));
  renderFaceChips();
  renderFacePanel();
  left.scrollTop = scroll;
}

function renderFaceChips() {
  const box = dlg.querySelector('.fe-chips');
  if (!box) return;
  const t = ed.draft.type;
  box.replaceChildren(...possibleValues(t).map((v) => {
    const f = face(v);
    return h('button', { type: 'button', role: 'option', class: `fe-chip cls-${f.class}`, 'aria-selected': String(v === ed.selected), 'data-v': v,
      title: `${displayValue(t, v)} · ${classLabel(f.class)}${f.effect ? ` · ${f.effect}` : ''}`,
      onclick: () => selectFace(v) },
    h('b', {}, displayValue(t, v)), f.image ? h('i', { class: 'dot', 'aria-label': 'con imagen' }) : null,
    f.symbol === 'blank' ? h('small', {}, 'lisa') : f.class !== 'normal' ? h('small', {}, classLabel(f.class)) : null);
  }));
}
function selectFace(v) { ed.selected = Number(v); renderFaceChips(); renderFacePanel(); showPreview(true); }

function renderFacePanel() {
  const t = ed.draft.type, v = ed.selected, f = face();
  const key = `face:${v}`;
  const cls = h('select', { id: 'fe-class', 'aria-label': 'Clasificación' }, ...FACE_CLASSES.map((c) => h('option', { value: c.id, selected: c.id === f.class }, c.label)));
  cls.addEventListener('change', () => setFace({ class: cls.value }));
  const eff = h('input', { id: 'fe-effect', value: f.effect, maxlength: LIMITS.effectMax, placeholder: 'p. ej. «Gana 1 punto de Ira»', autocomplete: 'off' });
  eff.addEventListener('input', () => setFace({ effect: eff.value }));
  const blank = h('input', { type: 'checkbox', id: 'fe-blank', checked: f.symbol === 'blank' });
  blank.addEventListener('change', () => setFace({ symbol: blank.checked ? 'blank' : null }, true));
  const rot = (d) => setFace({ rotation: ((((f.rotation + d) + 180) % 360) + 360) % 360 - 180 }, true);
  dlg.querySelector('#fe-face').replaceChildren(
    h('h3', {}, `Cara ${displayValue(t, v)}`, h('span', { class: 'muted small' }, ` · valor ${v}`)),
    h('div', { class: 'fe-asset' },
      thumb(f.image, `Imagen de la cara ${v}`) || h('span', { class: 'muted' }, f.symbol === 'blank' ? 'Cara lisa' : 'Sin imagen: se muestra el número'),
      upload('face', key, (id) => setFace({ image: id, symbol: null }, true)),
      f.image ? h('button', { type: 'button', class: 'btn small', onclick: () => { delete ed.notes[key]; setFace({ image: null }, true); } }, 'Quitar imagen') : null),
    notesFor(key),
    h('label', { class: 'check' }, blank, ' Cara lisa (sin número ni imagen)'),
    range('Escala', f.scale, LIMITS.scale, 0.01, (x) => setFace({ scale: x }), (x) => `${Math.round(x * 100)} %`),
    range('Posición X', f.offsetX, LIMITS.offset, 0.01, (x) => setFace({ offsetX: x }), (x) => x.toFixed(2)),
    range('Posición Y', f.offsetY, LIMITS.offset, 0.01, (x) => setFace({ offsetY: x }), (x) => x.toFixed(2)),
    h('div', { class: 'row' },
      range('Rotación', f.rotation, LIMITS.rotation, 1, (x) => setFace({ rotation: x }), (x) => `${Math.round(x)}°`),
      h('button', { type: 'button', class: 'btn small', 'aria-label': 'Girar 90° a la izquierda', onclick: () => rot(-90) }, '↺ 90°'),
      h('button', { type: 'button', class: 'btn small', 'aria-label': 'Girar 90° a la derecha', onclick: () => rot(90) }, '↻ 90°')),
    h('div', { class: 'fe-grid2' },
      h('label', { class: 'field' }, h('span', {}, 'Clasificación'), cls),
      h('label', { class: 'field' }, h('span', {}, 'Efecto adicional (opcional)'), eff)));
}

// ------------------------------------------------------------------ vista previa 3D
let pvTimer = 0;
function schedulePreview() { clearTimeout(pvTimer); pvTimer = setTimeout(() => showPreview(false), 90); }
function lookFor(highlight) {
  const set = structuredClone(ed.draft);
  if (highlight) set.appearance[set.type].faces[ed.selected].highlight = true;
  return (d) => appearanceFor(ed.ctx.game, d, set);
}
/** reorient=true → gira el dado para mostrar la cara editada arriba (si no, conserva el giro). */
function showPreview(reorient) {
  if (!renderer || ed.busy) return;
  const t = ed.draft.type;
  const prev = renderer.dice[0]?.group.quaternion.clone();
  renderer.setCloseUp(true);
  renderer.setDice([{ type: t, color: ed.draft.color }], lookFor(true));
  const pose = restingPose(t, ed.selected, 0.35);
  renderer.showStatic([pose]);
  const g = renderer.dice[0].group;
  g.position.set(0, pose.lift, 0);
  if (!reorient && prev && renderer._lastType === t) g.quaternion.copy(prev);
  renderer._lastType = t;
  renderer.invalidate();
}
function bindDrag() {
  const el = dlg.querySelector('.fe-stage');
  let last = null;
  el.addEventListener('pointerdown', (e) => { if (ed.busy) return; last = [e.clientX, e.clientY]; el.setPointerCapture(e.pointerId); });
  el.addEventListener('pointermove', (e) => {
    if (!last) return;
    renderer.rotateDie(0, (e.clientX - last[0]) * 0.012, (e.clientY - last[1]) * 0.012);
    last = [e.clientX, e.clientY];
  });
  const end = () => { last = null; };
  el.addEventListener('pointerup', end); el.addEventListener('pointercancel', end);
}

/** Tirada de prueba: valor decidido por el RNG ANTES de la física; se verifica la cara visible. */
async function testRoll() {
  if (ed.busy) return;
  ed.busy = true;
  const out = dlg.querySelector('#fe-test-out');
  const t = ed.draft.type;
  const value = rollValue(t);
  try {
    renderer.setCloseUp(false);
    renderer.setDice([{ type: t, color: ed.draft.color }], lookFor(false));
    const sim = await simulate({ dice: [{ type: t, target: value }], settings: ed.ctx.physics, tray: renderer.tray });
    await renderer.play(sim, {});
    const q = renderer.visualQuaternions()[0];
    const seen = slotValues(t)[upSlot(getDieGeometry(t), q).slot];
    const f = face(value);
    ed.test = { value, seen, ok: seen === value, class: f.class, effect: f.effect };
    out.textContent = `Tirada de prueba: ${displayValue(t, value)} · ${classLabel(f.class)}${f.effect ? ` · ${f.effect}` : ''} · `
      + (seen === value ? 'cara visible = valor ✓' : `¡cara visible ${seen}!`);
  } catch (e) {
    console.error(e);
    out.textContent = 'Error en la tirada de prueba.';
  } finally { ed.busy = false; }
}

// ------------------------------------------------------------------ guardar, borrar, exportar, importar
async function gc(extra = []) {
  const used = new Set(extra);
  for (const s of ed.ctx.store.listSets()) for (const id of imageRefs(s)) used.add(id);
  await ed.ctx.images.gc(used).catch(() => {});
}
async function save() {
  const set = normalizeSet({ ...ed.draft, name: dlg.querySelector('#fe-name').value, gameId: ed.ctx.game.id });
  if (!ed.ctx.game.colors.some((c) => c.id === set.color)) set.color = ed.ctx.game.colors[0].id;
  const prev = ed.existingId ? ed.ctx.store.getSet(ed.existingId) : null;
  const saved = ed.ctx.store.saveSet({ ...(prev || {}), ...set, id: ed.existingId || undefined });
  await gc();
  dlg.close();
  ed.ctx.onSaved(saved);
}
async function doDelete() {
  if (!ed.existingId || !confirm(`¿Eliminar el set «${ed.draft.name}» y sus imágenes?`)) return;
  ed.ctx.store.deleteSet(ed.existingId);
  await gc();
  dlg.close();
  ed.ctx.onDeleted();
}
async function close() {
  await gc();   // borra las imágenes subidas en este borrador si no se guardó
  dlg.close();
}
async function doExport() {
  const obj = await exportSet(normalizeSet(ed.draft), ed.ctx.images);
  const blob = new Blob([JSON.stringify(obj)], { type: 'application/json' });
  const a = h('a', { href: URL.createObjectURL(blob), download: `${(ed.draft.name || 'set').replace(/[^\w\-áéíóúñ ]+/gi, '_')}.tirada.json` });
  document.body.append(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(a.href), 2000);
}
async function doImport(input) {
  const file = input.files?.[0];
  input.value = '';
  if (!file) return;
  try {
    const set = await importSet(await file.text(), ed.ctx.images, { gameId: ed.ctx.game.id });
    if (!ed.ctx.game.colors.some((c) => c.id === set.color)) set.color = ed.ctx.game.colors[0].id;
    ed.draft = set;
    ed.existingId = null;
    ed.selected = possibleValues(set.type).at(-1);
    ed.notes = {};
    render(); showPreview(true);
  } catch (e) { alert(`No se pudo importar: ${e.message}`); }
}
