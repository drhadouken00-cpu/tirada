/**
 * wyrd.js — Lanzador de dados de Wyrd (puro, testeable en Node).
 *
 * Reglas del usuario, EXACTAS y nada más:
 *  - Sólo dados Fate/Fudge (dF): 2 caras «+», 2 «0», 2 «−» → +1 / 0 / −1.
 *  - Dos grupos: dF Blanco (reserva normal) máx. 6 · dF Negro (magia) máx. 4.
 *    Total máx. 10; mínimo 1 dado para lanzar. Pueden lanzarse juntos.
 *  - Todos los dados a la vez. Resultado = suma(blancos) + suma(negros).
 *    El color no cambia el valor ni las probabilidades.
 *  - Sin más reglas: ni magia, ni Wyrd, ni habilidades, ni dificultad, ni escalera de adjetivos.
 */
export const WYRD = {
  type: 'dF',
  pools: [
    { color: 'blanco', label: 'Dados blancos', plural: 'Blancos', max: 6 },
    { color: 'negro', label: 'Dados negros — magia', plural: 'Negros', max: 4 },
  ],
  maxTotal: 10,
  minTotal: 1,
  defaults: { blanco: 4, negro: 0 },
};

export const signed = (n) => (n > 0 ? `+${n}` : n < 0 ? `−${Math.abs(n)}` : '0');

const int = (v) => Math.round(Number(v) || 0);

/** Recorta los recuentos a 0–6 / 0–4 y total ≤ 10 (si se pasa, se recorta el último grupo). */
export function clampCounts(counts = {}) {
  const out = {};
  let left = WYRD.maxTotal;
  for (const p of WYRD.pools) {
    const n = Math.max(0, Math.min(p.max, left, int(counts[p.color] ?? 0)));
    out[p.color] = n;
    left -= n;
  }
  return out;
}

export const totalOf = (counts) => WYRD.pools.reduce((s, p) => s + (counts[p.color] || 0), 0);
export const canRoll = (counts) => {
  const t = totalOf(counts);
  return t >= WYRD.minTotal && t <= WYRD.maxTotal;
};

/** Recuentos → grupos del tapete (sólo dF; los grupos vacíos no se lanzan). */
export function groupsFor(counts) {
  const c = clampCounts(counts);
  return WYRD.pools.filter((p) => c[p.color] > 0).map((p) => ({ type: WYRD.type, count: c[p.color], color: p.color }));
}
/** Grupos (p. ej. de un set o del historial) → recuentos. */
export function countsFromGroups(groups = []) {
  const c = {};
  for (const p of WYRD.pools) c[p.color] = groups.filter((g) => g.type === WYRD.type && g.color === p.color).reduce((s, g) => s + int(g.count), 0);
  return clampCounts(c);
}

/** «PREPARADO — 5dF Blanco + 2dF Negro» */
export function summaryText(counts) {
  const c = clampCounts(counts);
  const parts = WYRD.pools.filter((p) => c[p.color] > 0).map((p) => `${c[p.color]}dF ${p.color === 'blanco' ? 'Blanco' : 'Negro'}`);
  return `PREPARADO — ${parts.length ? parts.join(' + ') : 'sin dados'}`;
}

/**
 * Interpretación: sólo sumas por color y total. `perDie` llega con los valores ya decididos por el RNG.
 * Devuelve el formato común de resultados + `wyrd` {groups:[{color,label,count,values,sum}], total}.
 */
export function interpretWyrd(perDie, explanation) {
  const groups = WYRD.pools.map((p) => {
    const dice = perDie.filter((d) => d.color === p.color);
    const values = dice.map((d) => d.value);
    return { color: p.color, label: p.plural, count: dice.length, values, sum: values.reduce((s, v) => s + v, 0) };
  });
  const total = groups.reduce((s, g) => s + g.sum, 0);
  for (const g of groups) {
    explanation.push(g.count
      ? `${g.label} (${g.count}dF): ${g.values.map(signed).join(', ')} = ${signed(g.sum)}.`
      : `${g.label}: sin dados = 0.`);
  }
  explanation.push(`Total: ${groups.map((g) => signed(g.sum)).join(' + ')} = ${signed(total)}.`);
  const lines = [...groups.map((g) => `${g.label}: ${signed(g.sum)}`), `Total: ${signed(total)}`];
  return {
    headline: signed(total), headlineLabel: 'Total', total, outcome: 'total',
    subline: lines.join(' · '),
    showColorSubtotals: true,
    wyrd: { groups, total, lines },
  };
}
