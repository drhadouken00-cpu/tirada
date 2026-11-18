/**
 * Panel de preparación: set, grupos (tipo, cantidad, color), presets,
 * parámetros del juego y notas.
 */
import { h, $ } from './dom.js';
import { DIE_TYPES } from '../dice/types.js';
import { resolveColor } from '../data/colors.js';
import { totalDice } from '../roll.js';
import { assetUrl } from '../assets.js';
import { clampCounts, summaryText, totalOf } from '../wyrd.js';

export function renderPrep(app, focusSel = null) {
  const { game, groups, presetId, activeSetId } = app.state;
  const maxDice = app.state.prefs.maxDice;
  const body = $('#prep-body');
  if (game.wyrd) return renderWyrdPrep(app, body, focusSel);
  const sets = app.store.listSets(game.id);

  // ------------------------------------------------ set
  // Sets integrados del juego (variantes de aspecto, p. ej. Veritas «Números» / «Símbolos»)
  const variants = game.variants || [];
  const curVariant = app.state.variantId || variants[0]?.id;
  const builtinOpts = variants.length
    ? variants.map((v) => h('option', { value: `variant:${v.id}`, selected: !activeSetId && v.id === curVariant }, `${v.name} · ${game.name}`))
    : [h('option', { value: '' }, `Predeterminado · ${game.name}`)];
  const setSelect = h('select', { id: 'set-select', 'aria-label': 'Set de dados' },
    ...builtinOpts,
    ...sets.map((s) => h('option', { value: s.id, selected: s.id === activeSetId }, s.custom ? `★ ${s.name}` : s.name)));
  setSelect.addEventListener('change', () => {
    const v = setSelect.value;
    if (v.startsWith('variant:')) app.setVariant(v.slice(8));
    else app.loadSet(v || null);
  });
  const active = sets.find((s) => s.id === activeSetId);
  const setSection = h('section', { class: 'section', 'aria-labelledby': 'sec-set' },
    h('h3', { id: 'sec-set' }, 'Set'),
    h('div', { class: 'row' }, setSelect),
    h('div', { class: 'row', style: { marginTop: '6px' } },
      active ? h('button', { type: 'button', class: 'btn small', onclick: () => app.saveSet(false) }, 'Guardar') : null,
      h('button', { type: 'button', class: 'btn small', onclick: () => app.saveSet(true) }, 'Guardar como…'),
      active ? h('button', { type: 'button', class: 'btn small', onclick: () => app.duplicateSet() }, 'Duplicar') : null,
      active ? h('button', { type: 'button', class: 'btn small danger', onclick: () => app.deleteSet() }, 'Eliminar') : null),
    // Editor de caras (PRD §7): set nuevo, o editar el set personalizado activo
    h('div', { class: 'row', style: { marginTop: '6px' } },
      h('button', { type: 'button', class: 'btn small', id: 'btn-editor', onclick: () => app.openEditor(null) }, 'Editor de caras…'),
      active?.custom ? h('button', { type: 'button', class: 'btn small primary', id: 'btn-editor-edit', onclick: () => app.openEditor(active.id) }, 'Editar caras') : null),
    active?.custom && active.logo ? h('div', { class: 'set-logo' }, h('img', { alt: `Logo de ${active.name}`, 'data-src': active.logo })) : null);
  // Logo del set personalizado (puede ser una imagen 'idb:' del editor)
  const logoImg = setSection.querySelector('.set-logo img');
  if (logoImg) {
    const p = logoImg.dataset.src;
    if (p.startsWith('idb:')) app.images.url(p).then((u) => { if (u) logoImg.src = u; });
    else logoImg.src = assetUrl(p);
  }

  // ------------------------------------------------ presets
  const presetSection = game.presets.length ? h('section', { class: 'section', 'aria-labelledby': 'sec-pre' },
    h('h3', { id: 'sec-pre' }, 'Presets'),
    h('div', { class: 'row' }, ...game.presets.map((p) => h('button', {
      type: 'button', class: 'btn small', 'aria-pressed': p.id === presetId ? 'true' : 'false',
      onclick: () => app.applyPreset(p),
    }, p.label)))) : null;

  const preset = game.presets.find((p) => p.id === presetId);
  const modeChip = preset?.rule ? h('div', { class: 'mode-chip' }, `Modo: ${preset.label}`,
    h('button', { type: 'button', 'aria-label': `Quitar modo ${preset.label}`, onclick: () => app.clearPreset() }, '×')) : null;

  // ------------------------------------------------ grupos
  const counter = h('span', { class: 'counter', id: 'dice-counter' });
  const updateCounter = () => {
    const n = totalDice(app.state.groups);
    counter.textContent = `Dados: ${n} / ${maxDice}`;
    counter.classList.toggle('over', n > maxDice);
    app.updateSummary();
  };
  const list = h('ul', { class: 'groups', 'aria-label': 'Grupos de dados' },
    ...groups.map((g, idx) => groupRow(app, game, g, idx, updateCounter)));
  const addBtn = h('button', { type: 'button', class: 'btn', id: 'add-group', onclick: () => app.addGroup() }, '+ Añadir grupo');
  const groupSection = h('section', { class: 'section', 'aria-labelledby': 'sec-groups' },
    h('h3', { id: 'sec-groups' }, 'Grupos de dados'), modeChip, list,
    h('div', { class: 'row', style: { justifyContent: 'space-between' } }, addBtn, counter));

  // ------------------------------------------------ notas
  const notes = [];
  if (game.rule.kind === 'pending' || game.rule.note) notes.push(h('p', { class: 'note' }, game.rule.note || 'Reglas pendientes de definir.'));
  body.replaceChildren(...[setSection, presetSection, groupSection, ...notes].filter(Boolean));
  updateCounter();
  if (focusSel) body.querySelector(focusSel)?.focus();
}

function groupRow(app, game, g, idx, updateCounter) {
  const maxDice = app.state.prefs.maxDice;
  const types = [...new Set([...game.dice, g.type])];
  const colors = [...new Set([...game.colors.map((c) => c.id), g.color])];
  const label = () => `Grupo ${idx + 1}`;

  const typeSel = h('select', { 'aria-label': `${label()}: tipo de dado`, 'data-gid': g.id, class: 'type-sel' },
    ...types.map((t) => h('option', { value: t, selected: t === g.type }, DIE_TYPES[t].label)));
  typeSel.addEventListener('change', () => { g.type = typeSel.value; app.groupsChanged(); });

  const qty = h('input', { type: 'number', min: 1, max: maxDice, value: g.count, inputmode: 'numeric', 'aria-label': `${label()}: cantidad` });
  const setQty = (v) => {
    g.count = Math.max(1, Math.min(maxDice, Math.round(Number(v) || 1)));
    qty.value = g.count;
    updateCounter();
    app.groupsChanged(false);
  };
  qty.addEventListener('change', () => setQty(qty.value));
  const minus = h('button', { type: 'button', 'aria-label': `${label()}: uno menos`, onclick: () => setQty(g.count - 1) }, '−');
  const plus = h('button', { type: 'button', 'aria-label': `${label()}: uno más`, onclick: () => setQty(g.count + 1) }, '+');

  const swatch = h('span', { class: 'swatch', 'aria-hidden': 'true' });
  const colorSel = h('select', { 'aria-label': `${label()}: color` },
    ...colors.map((c) => h('option', { value: c, selected: c === g.color }, resolveColor(game, c).name)));
  const paint = () => { swatch.style.background = resolveColor(game, colorSel.value).body; };
  colorSel.addEventListener('change', () => { g.color = colorSel.value; paint(); app.groupsChanged(false); });
  paint();

  const del = h('button', { type: 'button', class: 'del', 'aria-label': `Eliminar ${label().toLowerCase()}`, onclick: () => app.removeGroup(g.id) }, '🗑');
  return h('li', { class: 'group' },
    h('span', { class: 'qty' }, minus, qty, plus),
    typeSel,
    h('span', { class: 'color-wrap' }, swatch, colorSel),
    del);
}

/**
 * Lanzador de Wyrd: sólo dos controles (Dados blancos 0–6 · Dados negros — magia 0–4) y el resumen.
 * Sin sets, presets, otros tipos de dado ni grupos extra.
 */
function renderWyrdPrep(app, body, focusSel) {
  const { wyrd } = app.state.game;
  const counts = clampCounts(app.state.wyrdCounts);
  const rows = wyrd.pools.map((p) => {
    const n = counts[p.color];
    const left = wyrd.maxTotal - totalOf(counts);
    const max = Math.min(p.max, n + left);
    const id = `wyrd-${p.color}`;
    const set = (v) => app.setWyrdCount(p.color, v, `#${id}`);
    const input = h('input', { id, type: 'number', min: 0, max, value: n, inputmode: 'numeric', 'aria-label': `${p.label} (0–${p.max})` });
    input.addEventListener('change', () => set(input.value));
    return h('li', { class: `wyrd-row wyrd-${p.color}` },
      h('span', { class: 'wyrd-label' }, h('span', { class: 'wyrd-die', 'aria-hidden': 'true' }, '+'), p.label.toUpperCase()),
      h('span', { class: 'qty' },
        h('button', { type: 'button', id: `${id}-minus`, 'aria-label': `${p.label}: uno menos`, disabled: n <= 0, onclick: () => app.setWyrdCount(p.color, n - 1, `#${id}-minus`) }, '−'),
        input,
        h('button', { type: 'button', id: `${id}-plus`, 'aria-label': `${p.label}: uno más`, disabled: n >= max, onclick: () => app.setWyrdCount(p.color, n + 1, `#${id}-plus`) }, '+')),
      h('span', { class: 'wyrd-range' }, `0–${p.max}`));
  });
  const total = totalOf(counts);
  body.replaceChildren(h('section', { class: 'section', 'aria-labelledby': 'sec-wyrd' },
    h('h3', { id: 'sec-wyrd' }, 'Dados Fate (dF)'),
    h('ul', { class: 'wyrd-pools', 'aria-label': 'Dados de Wyrd' }, ...rows),
    h('p', { class: 'wyrd-summary', id: 'wyrd-summary', 'aria-live': 'polite' }, summaryText(counts)),
    h('p', { class: 'counter' + (total < wyrd.minTotal ? ' over' : ''), id: 'dice-counter' },
      total < wyrd.minTotal ? 'Elige al menos 1 dado para lanzar.' : `Dados: ${total} / ${wyrd.maxTotal}`)));
  app.updateSummary();
  if (focusSel) {
    const el = body.querySelector(focusSel);
    (el && !el.disabled ? el : body.querySelector(focusSel.replace(/-(plus|minus)$/, '')))?.focus();
  }
}
