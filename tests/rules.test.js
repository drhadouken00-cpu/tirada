import { describe, it, expect } from 'vitest';
import { interpret, mergeRule, spokenSummary, fateLabel, fateAdjective, fateOutcome } from '../src/rules.js';
import { clampSystem, defaultSystem, effectiveParams, normalizeSystem } from '../src/system.js';
import { getGame } from '../src/data/games.js';
import { planRoll, expandGroups } from '../src/roll.js';

const dice = (type, color, ...values) => values.map((value) => ({ type, color, colorName: color, value }));

describe('motor de reglas', () => {
  it('D&D: suma numérica con modificador', () => {
    const g = getGame('dnd');
    const r = interpret([...dice('d6', 'blanco', 3, 5), ...dice('d20', 'negro', 17), ...dice('d8', 'rojo', 2, 8)], g.rule, { modificador: 2, modo: 'normal', cd: null });
    expect(r.total).toBe(3 + 5 + 17 + 2 + 8 + 2);
    expect(r.byColor.map((c) => c.subtotal)).toEqual([8, 17, 10]);
  });
  it('D&D: ventaja conserva el mayor; desventaja el menor (desde el panel); sin subtotales por color', () => {
    const g = getGame('dnd');
    const roll = dice('d20', 'negro', 4, 17);
    expect(interpret(roll, g.rule, { modo: 'ventaja' }).total).toBe(17);
    expect(interpret(roll, g.rule, { modo: 'desventaja' }).total).toBe(4);
    const rv = interpret(roll, g.rule, { modo: 'ventaja' });
    expect(rv.perDie[0].dropped).toBe(true);
    expect(rv.byColor[0].subtotal).toBeNull();
    const r1 = interpret(dice('d20', 'negro', 9), g.rule, { modo: 'ventaja' });
    expect(r1.total).toBe(9);
    expect(r1.explanation.join(' ')).toContain('requiere 2d20');
    expect(g.groupsFromSystem({ modo: 'ventaja' }, [{ type: 'd20', count: 1, color: 'negro' }])[0].count).toBe(2);
  });
  it('D&D: CD opcional → éxito/fallo y margen; 20 y 1 naturales señalados', () => {
    const g = getGame('dnd');
    const ok = interpret(dice('d20', 'negro', 12), g.rule, { modificador: 3, modo: 'normal', cd: 15 });
    expect(ok.outcome).toBe('exito');
    expect(ok.subline).toContain('Éxito contra CD 15 (margen 0)');
    const ko = interpret(dice('d20', 'negro', 11), g.rule, { modificador: 3, modo: 'normal', cd: 15 });
    expect(ko.outcome).toBe('fallo');
    expect(ko.subline).toContain('margen −1');
    expect(interpret(dice('d20', 'negro', 11), g.rule, { modificador: 0, modo: 'normal', cd: null }).outcome).toBe('total');
    const n20 = interpret(dice('d20', 'negro', 20, 3), g.rule, { modo: 'ventaja', cd: null });
    expect(n20.natural).toBe(20);
    expect(n20.perDie[0].tags).toContain('20 natural');
    expect(interpret(dice('d20', 'negro', 20, 1), g.rule, { modo: 'desventaja', cd: null }).natural).toBe(1); // el 20 descartado no cuenta
  });
  it('Fate: escalera de adjetivos (y fuera de ella)', () => {
    expect(fateLabel(8)).toBe('+8 Legendario');
    expect(fateLabel(7)).toBe('+7 Épico');
    expect(fateLabel(4)).toBe('+4 Grande');
    expect(fateLabel(1)).toBe('+1 Regular');
    expect(fateLabel(0)).toBe('0 Mediocre');
    expect(fateLabel(-1)).toBe('−1 Malo');
    expect(fateLabel(-2)).toBe('−2 Terrible');
    expect(fateAdjective(10)).toBe('Más que Legendario');
    expect(fateAdjective(-4)).toBe('Peor que Terrible');
  });
  it('Fate: resultado = 4dF + habilidad + bonus; aumentos y desenlace', () => {
    const g = getGame('fate');
    const four = (...v) => [...dice('dF', 'blanco', v[0], v[1]), ...dice('dF', 'negro', v[2], v[3])];
    const r = interpret(four(1, 1, 0, -1), g.rule, { habilidad: 3, bonus: 2, dificultad: 3 });
    expect(r.total).toBe(6);
    expect(r.headline).toBe('+6 Fantástico');
    expect(r.shifts).toBe(3);
    expect(r.outcome).toBe('estilo');
    expect(r.subline).toContain('Éxito con estilo');
    for (const [shifts, id] of [[-1, 'fallo'], [0, 'empate'], [1, 'exito'], [2, 'exito'], [3, 'estilo'], [5, 'estilo']]) expect(fateOutcome(shifts).id).toBe(id);
    expect(interpret(four(0, 0, 1, -1), g.rule, { habilidad: 2, bonus: 0, dificultad: 2 }).outcome).toBe('empate');
    expect(interpret(four(-1, -1, 0, 0), g.rule, { habilidad: 2, bonus: 0, dificultad: 2 }).outcome).toBe('fallo');
    const nd = interpret(four(1, 1, 1, 1), g.rule, { habilidad: 4, bonus: 0, dificultad: null });
    expect(nd.headline).toBe('+8 Legendario');
    expect(nd.outcome).toBe('total');
    const a = interpret([...dice('dF', 'blanco', 1, 1), ...dice('dF', 'negro', -1, 0)], g.rule, { habilidad: 0, bonus: 0, dificultad: 0 });
    const b = interpret([...dice('dF', 'negro', 1, 1), ...dice('dF', 'blanco', -1, 0)], g.rule, { habilidad: 0, bonus: 0, dificultad: 0 });
    expect(a.total).toBe(b.total);  // blancos y negros cuentan igual
    expect(r.explanation.join(' ')).toContain('Aumentos');
  });
  it('V5: 6+ éxito; cada pareja de 10 vale 4 éxitos (cualquier color)', () => {
    const g = getGame('v5');
    const r = interpret([...dice('d10', 'negro', 10, 10, 6, 3), ...dice('d10', 'rojo', 5)], g.rule, { dificultad: 1 });
    expect(r.successes).toBe(3);
    expect(r.pairs).toBe(1);
    expect(r.total).toBe(5);              // 3 éxitos + 2 por la pareja
    expect(r.outcome).toBe('critico');
    const r3 = interpret(dice('d10', 'negro', 10, 10, 10), g.rule, { dificultad: 1 });
    expect(r3.total).toBe(5);             // una pareja + un 10 suelto
    expect(interpret(dice('d10', 'negro', 10, 10, 10, 10), g.rule, { dificultad: 1 }).total).toBe(8);
    expect(interpret([...dice('d10', 'rojo', 10), ...dice('d10', 'negro', 10)], g.rule, { dificultad: 1 }).total).toBe(4);
  });
  it('V5: crítico sucio si la pareja incluye un dado de Hambre', () => {
    const g = getGame('v5');
    const r = interpret([...dice('d10', 'negro', 10, 2), ...dice('d10', 'rojo', 10)], g.rule, { dificultad: 3 });
    expect(r.total).toBe(4);
    expect(r.messy).toBe(true);
    expect(r.outcome).toBe('critico-sucio');
    expect(r.headline).toBe('Crítico sucio');
    expect(r.perDie[2].tags).toContain('crítico de Hambre');
    expect(spokenSummary(r, g.name)).toContain('Crítico sucio');
    const clean = interpret(dice('d10', 'negro', 10, 10), g.rule, { dificultad: 1 });
    expect(clean.messy).toBe(false);
    const lose = interpret([...dice('d10', 'negro', 10), ...dice('d10', 'rojo', 10)], g.rule, { dificultad: 5 });
    expect(lose.outcome).toBe('fallo');   // pareja sin victoria → no hay crítico
  });
  it('V5: se emparejan primero los 10 normales; sucio sólo si una pareja necesita un 10 de Hambre', () => {
    const g = getGame('v5');
    const roll = (n, hgr) => interpret([...dice('d10', 'negro', ...Array(n).fill(10)), ...dice('d10', 'rojo', ...Array(hgr).fill(10))], g.rule, { dificultad: 1 });
    const cases = [[2, 1, 'critico', 5], [1, 1, 'critico-sucio', 4], [0, 2, 'critico-sucio', 4], [3, 1, 'critico-sucio', 8], [4, 1, 'critico', 9]];
    for (const [n, hgr, outcome, total] of cases) {
      const r = roll(n, hgr);
      expect([n, hgr, r.outcome, r.total]).toEqual([n, hgr, outcome, total]);
      expect(r.messy).toBe(outcome === 'critico-sucio');
    }
    expect(roll(2, 1).headline).toBe('Crítico');
    expect(roll(2, 1).explanation.join(' ')).toMatch(/10 suelto de Hambre/);
    expect(roll(3, 1).explanation.join(' ')).toMatch(/1 pareja normal \+ 1 con Hambre/);
  });
  it('V5: fallo bestial, fallo total y margen', () => {
    const g = getGame('v5');
    const b = interpret([...dice('d10', 'negro', 7, 3), ...dice('d10', 'rojo', 1)], g.rule, { dificultad: 2 });
    expect(b.outcome).toBe('fallo-bestial');
    expect(b.margin).toBe(-1);
    expect(b.perDie[2].tags).toContain('calavera');
    expect(spokenSummary(b, g.name)).toContain('Fallo bestial');
    const n = interpret(dice('d10', 'negro', 1, 2), g.rule, { dificultad: 1 });
    expect(n.outcome).toBe('fallo-total'); // un 1 en dado normal no es calavera
    const w = interpret([...dice('d10', 'negro', 8, 9), ...dice('d10', 'rojo', 1)], g.rule, { dificultad: 2 });
    expect(w.outcome).toBe('exito');       // calavera con victoria → sin fallo bestial
    expect(w.margin).toBe(0);
  });
  it('V5: Reserva/Hambre configuran los grupos; Hambre limitada a la reserva y a 5', () => {
    const g = getGame('v5');
    expect(g.groupsFromSystem({ reserva: 6, hambre: 2, colorNormal: 'negro' })).toEqual([
      { type: 'd10', count: 4, color: 'negro' }, { type: 'd10', count: 2, color: 'rojo' }]);
    expect(g.groupsFromSystem({ reserva: 3, hambre: 5, colorNormal: 'blanco' })).toEqual([{ type: 'd10', count: 3, color: 'rojo' }]);
    expect(g.groupsFromSystem({ reserva: 8, hambre: 7, colorNormal: 'negro' })).toEqual([
      { type: 'd10', count: 3, color: 'negro' }, { type: 'd10', count: 5, color: 'rojo' }]);
    expect(clampSystem(g, { reserva: 2, hambre: 4, dificultad: 1, _on: {} }).hambre).toBe(2);
    expect(clampSystem(g, { reserva: 9, hambre: 8, dificultad: 1, _on: {} }).hambre).toBe(5);
    expect(g.systemFromGroups([{ type: 'd10', count: 3, color: 'negro' }, { type: 'd10', count: 2, color: 'rojo' }])).toEqual({ reserva: 5, hambre: 2 });
  });
  it('V5: chequeo de Despertar (6+ superado, sin depender del Hambre)', () => {
    const g = getGame('v5');
    const rule = mergeRule(g.rule, g.presets.find((p) => p.id === 'rouse').rule);
    expect(interpret(dice('d10', 'negro', 6), rule).headline).toBe('Superado');
    const f = interpret(dice('d10', 'rojo', 5), rule);
    expect(f.headline).toBe('Fallido');
    expect(f.subline).toContain('Hambre aumenta');
  });
  it('Hombre Lobo: Cacería usa el Sistema Estándar (la dificultad resta dados, no cambia el objetivo)', () => {
    const g = getGame('hl');
    expect(g.rule.kind).toBe('wod');
    expect(g.groupsFromSystem({ modo: 'normal', entrada: 'rasgos', atributo: 3, habilidad: 2, dificultad: 2 })[0].count).toBe(3);
    expect(interpret(dice('d10', 'blanco', 8, 2, 2), g.rule).outcome).toBe('exito');
  });
  it('V20: interruptores del panel desactivan la anulación por 1', () => {
    const g = getGame('v20');
    const roll = dice('d10', 'marmolVerde', 6, 8, 1);
    expect(interpret(roll, g.rule, { dificultad: 6, unosAnulan: true, fracasos: true }).total).toBe(1);
    expect(interpret(roll, g.rule, { dificultad: 6, unosAnulan: false, fracasos: true }).total).toBe(2);
    expect(interpret(dice('d10', 'marmolVerde', 1, 2), g.rule, { dificultad: 6, unosAnulan: true, fracasos: false }).outcome).toBe('fallo');
  });
  it('panel: valores por defecto; opcionales desactivados → null', () => {
    const g = getGame('dnd');
    const raw = defaultSystem(g);
    expect(raw._on.cd).toBe(false);
    expect(effectiveParams(g, raw).cd).toBeNull();
    expect(effectiveParams(g, { ...raw, _on: { cd: true } }).cd).toBe(15);
    const f = normalizeSystem(getGame('fate'), { habilidad: 5 });
    expect(f.habilidad).toBe(5);
    expect(f.dificultad).toBe(2);
  });
  it('Hombre Lobo · La Caza: éxito en 8, 9 y 10', () => {
    const g = getGame('hl');
    const r = interpret(dice('d10', 'blanco', 7, 8, 9, 10, 1), g.rule);
    expect(r.successes).toBe(3);
    expect(r.perDie[0].tags).toEqual([]);
  });
  it('V20: dificultad, los 1 anulan éxitos, fracaso sin éxitos', () => {
    const g = getGame('v20');
    expect(interpret(dice('d10', 'marmolVerde', 6, 8, 1, 3), g.rule, { dificultad: 6 }).total).toBe(1);
    expect(interpret(dice('d10', 'marmolVerde', 2, 1, 3), g.rule, { dificultad: 6 }).outcome).toBe('fracaso');
    expect(interpret(dice('d10', 'marmolVerde', 7, 1), g.rule, { dificultad: 8 }).outcome).toBe('fracaso');
  });
  it('reglas por color (colorRules) sobrescriben umbrales', () => {
    const rule = { kind: 'pool', threshold: 6, colorRules: { rojo: { threshold: 9, botchFaces: [1] } } };
    const r = interpret([...dice('d10', 'blanco', 7, 1), ...dice('d10', 'rojo', 7, 1)], rule);
    expect(r.successes).toBe(1);
    expect(r.botches).toBe(1);
  });
  it('tirada mixta 2d6 blancos + 1d20 negro + 2d8 rojos y anuncio accesible', () => {
    const g = getGame('dnd');
    const groups = [{ type: 'd6', count: 2, color: 'blanco' }, { type: 'd20', count: 1, color: 'negro' }, { type: 'd8', count: 2, color: 'rojo' }];
    const p = planRoll({ game: g, groups, params: { modificador: 0 } });
    expect(p.dice.map((d) => d.type)).toEqual(['d6', 'd6', 'd20', 'd8', 'd8']);
    expect(p.result.total).toBe(p.dice.reduce((s, d) => s + d.value, 0));
    const txt = spokenSummary(p.result, g.name);
    expect(txt).toContain('Total');
    expect(txt).toContain('d20 negro');
  });
  it('«Reproducir resultado» usa los valores fijados sin sortear', () => {
    const g = getGame('dnd');
    const groups = [{ type: 'd20', count: 3, color: 'negro' }];
    const p = planRoll({ game: g, groups, fixedValues: [20, 1, 13] });
    expect(p.dice.map((d) => d.value)).toEqual([20, 1, 13]);
    expect(expandGroups(groups, g)).toHaveLength(3);
  });
});
