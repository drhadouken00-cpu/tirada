/** Diálogo de historial: búsqueda, «Repetir configuración» y «Reproducir resultado». */
import { h, $ } from './dom.js';

export function setupHistory(app) {
  const dlg = $('#dlg-history');
  const search = $('#history-search');
  const list = $('#history-list');
  const render = () => {
    const items = app.store.searchHistory(search.value);
    if (!items.length) { list.replaceChildren(h('li', { class: 'h-meta' }, search.value ? 'Sin coincidencias.' : 'Aún no hay tiradas.')); return; }
    list.replaceChildren(...items.map((e) => h('li', { class: 'h-item' },
      h('div', { class: 'h-top' },
        h('span', { class: 'h-head' }, `${e.result.headlineLabel}: ${e.result.headline}`),
        h('time', { class: 'h-meta', datetime: new Date(e.ts).toISOString() }, new Date(e.ts).toLocaleString('es-ES'))),
      h('div', { class: 'h-meta' }, `${e.gameName} · ${e.setName}${e.presetLabel ? ' · ' + e.presetLabel : ''}`),
      h('div', { class: 'h-dice' }, `${e.composition} → ${e.dice.map((d) => d.display).join(', ')}`),
      e.result.subline ? h('div', { class: 'h-meta' }, e.result.subline) : null,
      h('div', { class: 'row' },
        h('button', { type: 'button', class: 'btn small', onclick: () => { dlg.close(); app.repeatFromHistory(e); } }, 'Repetir configuración'),
        h('button', { type: 'button', class: 'btn small', onclick: () => { dlg.close(); app.replayFromHistory(e); } }, 'Reproducir resultado')))));
  };
  search.addEventListener('input', render);
  $('#history-clear').addEventListener('click', () => {
    if (confirm('¿Borrar todo el historial?')) { app.store.clearHistory(); render(); }
  });
  $('#btn-history').addEventListener('click', () => { render(); dlg.showModal(); search.focus(); });
}
