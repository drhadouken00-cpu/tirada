/** Panel de resultado: titular, detalle por dado, desglose por color y explicación. */
import { h, $ } from './dom.js';
import { resolveColor } from '../data/colors.js';

const tagClass = (t) => 't-' + t.normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/\s+/g, '-');

export function renderResult(game, result) {
  const box = $('#result');
  // Cada resultado nuevo aparece plegado en móvil (la bandeja con los dados queda a la vista)
  box.classList.remove('expanded');
  const more = $('#result-more');
  if (more) { more.setAttribute('aria-expanded', 'false'); more.textContent = 'Detalles'; }
  $('#result-label').textContent = result.headlineLabel;
  const hl = $('#result-headline');
  hl.textContent = result.headline;
  hl.className = 'result-headline ' + (result.outcome || '');
  $('#result-subline').textContent = result.wyrd ? '' : result.subline || '';
  if (result.wyrd) return renderWyrd(game, result, box);

  $('#result-dice').replaceChildren(...result.perDie.map((d) => {
    const c = resolveColor(game, d.color);
    return h('li', { class: 'die-chip' + (d.dropped ? ' dropped' : '') },
      h('span', { class: 'face', style: { background: c.body, color: c.ink }, 'aria-hidden': 'true' }, d.display),
      h('span', {}, `${d.type} ${d.colorName.toLowerCase()}`),
      h('span', { class: 'sr-only' }, `: ${d.spoken}`),
      ...d.tags.map((t) => h('span', { class: 'tag ' + tagClass(t) }, t)));
  }));

  $('#result-colors').replaceChildren(
    h('strong', {}, 'Por color'),
    ...result.byColor.map((g) => {
      const c = resolveColor(game, g.color);
      const tags = Object.entries(g.tagCounts)
        .filter(([t]) => !['más', 'menos', 'cero', 'conservado', 'descartado', 'superado', 'fallido'].includes(t))
        .map(([t, n]) => `${n} ${t}`).join(', ');
      return h('div', { class: 'color-row' },
        h('span', { class: 'swatch', style: { background: c.body }, 'aria-hidden': 'true' }),
        h('strong', {}, g.colorName),
        h('span', {}, `${g.composition}: ${g.faces.join(', ')}`),
        g.subtotal != null ? h('span', { class: 'muted' }, `(suma de caras ${g.subtotal})`) : null,
        tags ? h('span', {}, `· caras: ${tags}`) : null);
    }));

  $('#result-explain').replaceChildren(...result.explanation.map((e) => h('li', {}, e)));
  box.hidden = false;
}

/** Wyrd: dos bloques separados por color (nunca mezclados) + «Blancos / Negros / Total». */
function renderWyrd(game, result, box) {
  const { groups, total } = result.wyrd;
  const signed = (n) => (n > 0 ? `+${n}` : n < 0 ? `−${Math.abs(n)}` : '0');
  $('#result-dice').replaceChildren(...groups.map((g) => {
    const c = resolveColor(game, g.color);
    const dice = result.perDie.filter((d) => d.color === g.color);
    return h('li', { class: `wyrd-group wyrd-${g.color}` },
      h('div', { class: 'wyrd-group-head' },
        h('span', { class: 'swatch', style: { background: c.body }, 'aria-hidden': 'true' }),
        h('strong', {}, `${g.label}: ${signed(g.sum)}`),
        h('span', { class: 'muted' }, g.count ? `${g.count}dF` : 'sin dados')),
      h('div', { class: 'wyrd-group-dice' }, ...dice.map((d) => h('span', { class: 'face', style: { background: c.body, color: c.ink }, title: d.spoken }, d.display))));
  }));
  $('#result-colors').replaceChildren(h('div', { class: 'wyrd-lines', id: 'wyrd-lines' },
    ...groups.map((g) => h('span', { class: `wyrd-line wyrd-${g.color}` }, `${g.label}: ${signed(g.sum)}`)),
    h('span', { class: 'wyrd-line wyrd-total' }, `Total: ${signed(total)}`)));
  $('#result-explain').replaceChildren(...result.explanation.map((e) => h('li', {}, e)));
  box.hidden = false;
}
