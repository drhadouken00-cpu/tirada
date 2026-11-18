/** Diálogo de ajustes: física, calidad, movimiento reducido, sonido, límites y tapete. */
import { h, $ } from './dom.js';
import { DEFAULT_PREFS } from '../store.js';

const SLIDERS = [
  { id: 'force', label: 'Fuerza', min: 1, max: 10, step: 0.5 },
  { id: 'angle', label: 'Ángulo (dirección)', min: 0, max: 359, step: 1, unit: '°' },
  { id: 'friction', label: 'Fricción', min: 0, max: 1, step: 0.05 },
  { id: 'restitution', label: 'Rebote', min: 0, max: 0.9, step: 0.05 },
  { id: 'torque', label: 'Torque (giro)', min: 0, max: 10, step: 0.5 },
];

export function setupSettings(app) {
  const dlg = $('#dlg-settings');
  const body = $('#settings-body');
  const render = () => {
    const p = app.state.prefs;
    const slider = (s, value, onInput) => {
      const out = h('output', {}, fmt(value, s.unit));
      const inp = h('input', { type: 'range', min: s.min, max: s.max, step: s.step, value, id: `set-${s.id}` });
      inp.addEventListener('input', () => { out.textContent = fmt(inp.value, s.unit); onInput(Number(inp.value)); });
      return h('label', { class: 'slider' }, h('span', {}, s.label), inp, out);
    };
    const physics = h('fieldset', {}, h('legend', {}, 'Física del lanzamiento'),
      ...SLIDERS.map((s) => slider(s, p.physics[s.id], (v) => app.updatePrefs({ physics: { ...app.state.prefs.physics, [s.id]: v } }))),
      h('p', { class: 'note' }, 'La física sólo escenifica: el resultado lo decide antes el generador aleatorio.'));

    const radio = (name, value, label, checked, onChange) => {
      const r = h('input', { type: 'radio', name, value, checked });
      r.addEventListener('change', () => r.checked && onChange(value));
      return h('label', { class: 'check' }, r, label);
    };
    const quality = h('fieldset', {}, h('legend', {}, 'Calidad gráfica'),
      radio('q', 'alta', 'Alta (sombras y detalle)', p.quality === 'alta', (v) => app.updatePrefs({ quality: v, qualityUser: true, qualityAuto: false })),
      radio('q', 'reducida', 'Reducida (dispositivos limitados; no altera probabilidades)', p.quality === 'reducida', (v) => app.updatePrefs({ quality: v, qualityUser: true, qualityAuto: false })),
      p.qualityAuto ? h('p', { class: 'note' }, 'Se redujo automáticamente porque la animación iba lenta en este dispositivo. Elige «Alta» para volver a ella; no se cambiará más sin tu permiso.') : null);

    const rm = String(p.reducedMotion);
    const motion = h('fieldset', {}, h('legend', {}, 'Movimiento'),
      radio('rm', 'null', 'Según el sistema', rm === 'null', () => app.updatePrefs({ reducedMotion: null })),
      radio('rm', 'true', 'Reducido (sin animación, mismo resultado)', rm === 'true', () => app.updatePrefs({ reducedMotion: true })),
      radio('rm', 'false', 'Completo', rm === 'false', () => app.updatePrefs({ reducedMotion: false })));

    const soundOn = h('input', { type: 'checkbox', checked: p.soundOn });
    soundOn.addEventListener('change', () => app.updatePrefs({ soundOn: soundOn.checked }));
    const sound = h('fieldset', {}, h('legend', {}, 'Sonido'),
      h('label', { class: 'check' }, soundOn, 'Sonidos de impacto'),
      slider({ id: 'volume', label: 'Volumen', min: 0, max: 1, step: 0.05 }, p.volume, (v) => app.updatePrefs({ volume: v })));

    const num = (label, key, min, max) => {
      const i = h('input', { type: 'number', min, max, value: p[key] });
      i.addEventListener('change', () => {
        const v = Math.max(min, Math.min(max, Math.round(Number(i.value) || min)));
        i.value = v;
        app.updatePrefs({ [key]: v });
      });
      return h('label', { class: 'field' }, h('span', {}, label), i);
    };
    const felt = h('input', { type: 'color', value: p.feltColor || '#1f5a3d' });
    felt.addEventListener('change', () => app.updatePrefs({ feltColor: felt.value }));
    const limits = h('fieldset', {}, h('legend', {}, 'Límites y tapete'),
      num('Máximo de dados por tirada', 'maxDice', 1, 40),
      num('Tiradas guardadas en el historial', 'historyLimit', 10, 200),
      h('label', { class: 'field' }, h('span', {}, 'Color del tapete'), felt));

    const reset = h('button', { type: 'button', class: 'btn', onclick: () => {
      app.updatePrefs({ physics: { ...DEFAULT_PREFS.physics }, quality: 'alta', qualityUser: false, qualityAuto: false, reducedMotion: null, maxDice: 20, historyLimit: 50, feltColor: '#1f5a3d' });
      render();
    } }, 'Restablecer valores');
    body.replaceChildren(physics, quality, motion, sound, limits, reset);
  };
  $('#btn-settings').addEventListener('click', () => { render(); dlg.showModal(); });
}

function fmt(v, unit = '') { return `${Number(v)}${unit}`; }
