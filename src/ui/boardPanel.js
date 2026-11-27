/**
 * Panel «Sistema» integrado en el tapete: entradas declaradas por cada juego
 * (game.system) que el motor de reglas usa para interpretar la tirada.
 */
import { h, $ } from './dom.js';
import { fateLabel, fmtSigned } from '../rules.js';

// En pantallas compactas el panel aparece plegado (título + resumen) para no tapar la bandeja.
let boardOpen = false;

export function renderBoard(app) {
  const { game, params } = app.state;
  const box = $('#board');
  const inputs = game.system || [];
  if (game.rule.kind === 'pending') {
    box.replaceChildren(h('p', { class: 'board-pending' }, 'Sistema: reglas pendientes de definir'));
    box.hidden = false;
    return;
  }
  if (!inputs.length) { box.hidden = true; box.replaceChildren(); return; }
  const preset = game.presets.find((p) => p.id === app.state.presetId);
  const locked = preset?.lockSystem;
  box.hidden = false;
  box.classList.toggle('collapsed', !boardOpen);
  const toggle = h('button', {
    type: 'button', class: 'board-toggle', id: 'board-toggle', 'aria-expanded': String(boardOpen),
    onclick: () => {
      boardOpen = !boardOpen;
      box.classList.toggle('collapsed', !boardOpen);
      toggle.setAttribute('aria-expanded', String(boardOpen));
    },
  }, 'Sistema', locked ? h('span', { class: 'board-lock' }, ` · ${preset.label}`) : null);
  box.replaceChildren(
    h('h2', { class: 'board-title' }, toggle),
    h('div', { class: 'board-fields' }, ...inputs.filter((inp) => !inp.showIf || inp.showIf(params)).map((inp) => field(app, inp, params, locked))),
    // Resumen calculado (p. ej. «Reserva final: 2 + 2 = 4 − Dificultad 1 = 3 dados») y notas
    ...(game.boardInfo ? [h('p', { class: 'board-info', id: 'board-info', 'aria-live': 'polite' }, game.boardInfo(params).join(' · '))] : []),
    ...(game.boardNote ? [h('p', { class: 'board-note' }, game.boardNote)] : []),
  );
}

function field(app, inp, params, locked) {
  const id = `sys-${inp.id}`;
  const on = !inp.optional || params._on?.[inp.id];
  const set = (v) => app.setSystem({ [inp.id]: v });
  let control;
  if (inp.type === 'select') {
    const selected = String(params[inp.id]);
    const numeric = inp.numeric || inp.options.every((o) => typeof o.value === 'number');
    control = h('select', { id, 'aria-label': inp.label, disabled: !on || locked },
      ...inp.options.map((o) => h('option', { value: o.value, selected: String(o.value) === selected }, o.label)));
    control.addEventListener('change', () => set(numeric ? Number(control.value) : control.value));
  } else if (inp.type === 'toggle') {
    control = h('input', { id, type: 'checkbox', checked: !!params[inp.id], disabled: locked });
    control.addEventListener('change', () => set(control.checked));
    return h('label', { class: 'bf bf-toggle' }, control, h('span', {}, inp.label));
  } else {
    // number / ladder con botones −/+
    const max = inp.id === 'hambre' && app.state.game.id === 'v5' ? Math.min(inp.max, params.reserva) : inp.max;
    const input = h('input', { id, 'aria-label': inp.label, type: 'number', min: inp.min, max, step: 1, value: params[inp.id], disabled: !on || locked, inputmode: 'numeric' });
    input.addEventListener('change', () => set(Number(input.value)));
    const minus = h('button', { type: 'button', 'aria-label': `${inp.label}: menos`, disabled: !on || locked, onclick: () => set(Number(params[inp.id]) - 1) }, '−');
    const plus = h('button', { type: 'button', 'aria-label': `${inp.label}: más`, disabled: !on || locked, onclick: () => set(Number(params[inp.id]) + 1) }, '+');
    const extra = inp.type === 'ladder'
      ? h('output', { class: 'bf-adj', for: id }, on ? fateLabel(Number(params[inp.id])) : 'sin dificultad')
      : inp.valueLabel ? h('output', { class: 'bf-adj', for: id }, inp.valueLabel(Number(params[inp.id])))
      : inp.signed ? h('output', { class: 'bf-adj', for: id }, fmtSigned(Number(params[inp.id]))) : null;
    control = h('span', { class: 'bf-num' }, minus, input, plus, extra);
  }
  const labelEl = inp.optional
    ? h('label', { class: 'bf-label' }, (() => {
      const cb = h('input', { type: 'checkbox', checked: on, disabled: locked, 'aria-label': `Usar ${inp.label}` });
      cb.addEventListener('change', () => app.setSystem({}, { [inp.id]: cb.checked }));
      return cb;
    })(), h('span', {}, inp.label))
    : h('label', { class: 'bf-label', for: id }, inp.label);
  return h('div', { class: 'bf' }, labelEl, control, inp.hint ? h('span', { class: 'bf-hint' }, inp.hint) : null);
}
