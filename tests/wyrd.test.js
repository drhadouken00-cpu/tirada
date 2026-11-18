import { describe, it, expect } from 'vitest';
import { WYRD, clampCounts, canRoll, totalOf, groupsFor, countsFromGroups, summaryText, signed } from '../src/wyrd.js';
import { getGame } from '../src/data/games.js';
import { planRoll, rollValue } from '../src/roll.js';
import { interpret } from '../src/rules.js';
import { slotValues } from '../src/dice/faces.js';

const g = getGame('wyrd');
const dice = (color, ...v) => v.map((value) => ({ type: 'dF', color, colorName: color === 'blanco' ? 'Blanco' : 'Negro', value }));

describe('Wyrd · lanzador dF blanco/negro', () => {
  it('sólo dF, dos grupos Blanco/Negro, sin sistema, presets ni reglas pendientes', () => {
    expect(g.dice).toEqual(['dF']);
    expect(g.colors.map((c) => c.id)).toEqual(['blanco', 'negro']);
    expect(g.rule).toEqual({ kind: 'wyrd' });
    expect(g.system).toEqual([]);
    expect(g.presets).toEqual([]);
    expect(g.rule.note).toBeUndefined();
    expect(g.defaultGroups.every((x) => x.type === 'dF')).toBe(true);
    // mismos dF que Fate (sin arte propio)
    expect(getGame('fate').colors.map((c) => c.id)).toEqual(['blanco', 'negro']);
  });
  it('dF: 2 «+», 2 «0», 2 «−» → +1/0/−1', () => {
    const s = slotValues('dF');
    expect([...s].sort()).toEqual([-1, -1, 0, 0, 1, 1].sort());
    for (let i = 0; i < 300; i++) expect([-1, 0, 1]).toContain(rollValue('dF'));
  });
  it('límites: blancos 0–6, negros 0–4, total ≤ 10, mínimo 1 para lanzar', () => {
    expect(WYRD.pools.map((p) => p.max)).toEqual([6, 4]);
    expect(clampCounts({ blanco: 9, negro: 9 })).toEqual({ blanco: 6, negro: 4 });
    expect(clampCounts({ blanco: -3, negro: 2.4 })).toEqual({ blanco: 0, negro: 2 });
    expect(totalOf(clampCounts({ blanco: 99, negro: 99 }))).toBe(10);
    expect(canRoll({ blanco: 0, negro: 0 })).toBe(false);
    expect(canRoll({ blanco: 1, negro: 0 })).toBe(true);
    expect(canRoll({ blanco: 0, negro: 1 })).toBe(true);
    expect(canRoll({ blanco: 6, negro: 4 })).toBe(true);
    expect(groupsFor({ blanco: 5, negro: 2 })).toEqual([{ type: 'dF', count: 5, color: 'blanco' }, { type: 'dF', count: 2, color: 'negro' }]);
    expect(groupsFor({ blanco: 0, negro: 3 })).toEqual([{ type: 'dF', count: 3, color: 'negro' }]);
    expect(countsFromGroups([{ type: 'dF', count: 8, color: 'blanco' }, { type: 'd10', count: 3, color: 'negro' }])).toEqual({ blanco: 6, negro: 0 });
  });
  it('resumen «PREPARADO — 5dF Blanco + 2dF Negro»', () => {
    expect(summaryText({ blanco: 5, negro: 2 })).toBe('PREPARADO — 5dF Blanco + 2dF Negro');
    expect(summaryText({ blanco: 0, negro: 3 })).toBe('PREPARADO — 3dF Negro');
    expect(summaryText({ blanco: 0, negro: 0 })).toBe('PREPARADO — sin dados');
  });
  it('suma por grupo y total con signo; desglose «Blancos / Negros / Total»', () => {
    const r = interpret([...dice('blanco', 1, 1, 0, -1, 0), ...dice('negro', 1, -1)], g.rule);
    expect(r.wyrd.groups.map((x) => [x.label, x.sum])).toEqual([['Blancos', 1], ['Negros', 0]]);
    expect(r.total).toBe(1);
    expect(r.headline).toBe('+1');
    expect(r.headlineLabel).toBe('Total');
    expect(r.wyrd.lines).toEqual(['Blancos: +1', 'Negros: 0', 'Total: +1']);
    expect(r.subline).toBe('Blancos: +1 · Negros: 0 · Total: +1');
    const neg = interpret([...dice('blanco', -1, -1), ...dice('negro', -1, 0, 0)], g.rule);
    expect(neg.wyrd.lines).toEqual(['Blancos: −2', 'Negros: −1', 'Total: −3']);
    const onlyBlack = interpret(dice('negro', 1, 1), g.rule);
    expect(onlyBlack.wyrd.lines).toEqual(['Blancos: 0', 'Negros: +2', 'Total: +2']);
    expect(signed(0)).toBe('0');
  });
  it('el color no cambia el valor: mismos valores → misma suma', () => {
    const a = interpret(dice('blanco', 1, 0, -1, 1), g.rule).total;
    const b = interpret(dice('negro', 1, 0, -1, 1), g.rule).total;
    expect(a).toBe(b);
  });
  it('sin reglas extra: ni etiquetas, ni adjetivos, ni dificultad/éxito', () => {
    const r = interpret([...dice('blanco', 1, 1, 1, 1, 1, 1), ...dice('negro', 1, 1, 1, 1)], g.rule, { dificultad: 3, habilidad: 4 });
    expect(r.total).toBe(10);
    expect(r.headline).toBe('+10');
    expect(r.outcome).toBe('total');
    expect(r.perDie.every((d) => d.tags.length === 0)).toBe(true);
    const txt = [r.headline, r.subline, ...r.explanation].join(' ');
    expect(txt).not.toMatch(/Legendario|Épico|Fantástico|Excelente|Grande|Bueno|Normal|Regular|Mediocre|Malo|Terrible|éxito|fallo|empate|aumento|dificultad|magia|pendiente/i);
    expect(r.shifts).toBeUndefined();
  });
  it('RNG primero: tirada 5 blancos + 2 negros, todos a la vez, total = suma registrada', () => {
    for (let k = 0; k < 50; k++) {
      const p = planRoll({ game: g, groups: groupsFor({ blanco: 5, negro: 2 }) });
      expect(p.dice).toHaveLength(7);
      expect(p.dice.map((d) => d.color)).toEqual([...Array(5).fill('blanco'), ...Array(2).fill('negro')]);
      const w = p.dice.filter((d) => d.color === 'blanco').reduce((s, d) => s + d.value, 0);
      const b = p.dice.filter((d) => d.color === 'negro').reduce((s, d) => s + d.value, 0);
      expect(p.result.wyrd.groups[0].sum).toBe(w);
      expect(p.result.wyrd.groups[1].sum).toBe(b);
      expect(p.result.total).toBe(w + b);
    }
  });
});
