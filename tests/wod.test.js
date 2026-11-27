import { describe, it, expect } from 'vitest';
import {
  WOD_RULES, finalPool, poolFor, decideDice, chainFrom, countSuccesses, chainText, planWodState, wavesFor,
  willpowerCandidates, autoPickWillpower, applyWillpower, canSpendWillpower, recoverWillpower, initiativeTotal, willpowerMax,
  specialCount,
} from '../src/wod.js';
import { interpretWod } from '../src/rules.js';
import { getGame, GAMES } from '../src/data/games.js';
import { normalizeSystem, effectiveParams, clampSystem } from '../src/system.js';

/** RNG de prueba: devuelve la secuencia dada. */
const seq = (...v) => { let i = 0; return () => { if (i >= v.length) throw new Error('secuencia agotada'); return v[i++]; }; };
const st = (mode, ...chains) => ({ mode, pool: poolFor({ modo: mode }), dice: chains.map((c) => ({ chain: c })), willpowerUsed: false });

describe('El Réquiem · sistema de tiradas v1.0', () => {
  it('juegos que lo usan: Réquiem, Wraith: Ruido, Hombre Lobo: Cacería, Cazador, Veritas', () => {
    const ids = GAMES.filter((g) => g.rule.kind === 'wod').map((g) => g.id).sort();
    expect(ids).toEqual(['cazador', 'hl', 'requiem', 'veritas', 'wraith']);
    expect(getGame('cazador').name).toBe('Cazador: Quemar después de leer');
    expect(getGame('wraith').name).toBe('Wraith: Ruido');
    expect(getGame('hl').name).toBe('Hombre Lobo: Cacería');
    expect(getGame('requiem').boardNote).toBeFalsy();                       // capa sobrenatural ya definida
    expect(getGame('cazador').boardNote).toBeFalsy();                       // dado de Estrés con assets propios
    // Cada juego conserva su aspecto de dados
    expect(getGame('wraith').groupsFromSystem({ modo: 'normal', atributo: 2, habilidad: 2, dificultad: 0 })[0].color).toBe('ruido');
  });

  it('dificultad: selector 0–5 que resta dados (reserva X − dificultad Y = Z dados)', () => {
    expect(finalPool(5, 2)).toBe(3);
    const p = poolFor({ modo: 'normal', entrada: 'rasgos', atributo: 3, habilidad: 2, dificultad: 2 });
    expect(p.base).toBe(5);
    expect(p.dice).toBe(3);
    expect(p.formula).toBe('3 + 2 = 5 − dificultad 2 = 3 dados');
    expect(poolFor({ modo: 'normal', entrada: 'directa', reserva: 7, dificultad: 1 }).formula).toBe('reserva 7 − dificultad 1 = 6 dados');
    expect(WOD_RULES.difficulties.map((d) => d.value)).toEqual([0, 1, 2, 3, 4, 5]);
    const inp = getGame('requiem').system.find((i) => i.id === 'dificultad');
    expect(inp.type).toBe('select');
    expect(inp.options.map((o) => o.value)).toEqual([0, 1, 2, 3, 4, 5]);
    // El umbral no cambia: 8 sigue siendo éxito con dificultad 5
    expect(countSuccesses([{ chain: [8] }]).successes).toBe(1);
  });

  it('reserva 0 o menos: dado de azar (sólo el 10 es éxito, un 1 es pifia)', () => {
    const p = { modo: 'normal', entrada: 'rasgos', atributo: 1, habilidad: 1, dificultad: 2 };
    const pool = poolFor(p);
    expect(pool.chance).toBe(true);
    expect(pool.canRoll).toBe(true);
    expect(pool.dice).toBe(1);
    expect(pool.raw).toBe(0);
    expect(pool.formula).toBe('1 + 1 = 2 − dificultad 2 = 0 → dado de azar');
    const fail = interpretWod(planWodState(p, { roll: seq(8) })); // 8 no basta en el dado de azar
    expect(fail.wodOutcome).toBe('fallo');
    expect(fail.headline).toBe('Fallo');
    expect(fail.explanation.join(' ')).toMatch(/dado de azar/i);
    const ok = interpretWod(planWodState(p, { roll: seq(10) }));
    expect(ok.wodOutcome).toBe('exito');
    expect(ok.successes).toBe(1);
    const botch = interpretWod(planWodState(p, { roll: seq(1) }));
    expect(botch.wodOutcome).toBe('pifia');
    expect(poolFor({ ...p, dificultad: 3 }).raw).toBe(-1);
    expect(poolFor({ ...p, dificultad: 3 }).dice).toBe(1);
    expect(getGame('requiem').groupsFromSystem(p)).toEqual([{ type: 'd10', count: 1, color: 'negro' }]);
  });

  it('éxitos: 8, 9 o 10 = un éxito por dado, 1–7 nada; con uno basta', () => {
    const c = countSuccesses([[2], [4], [8]].map((chain) => ({ chain })));
    expect(c.successes).toBe(1);
    expect(c.outcome).toBe('exito');
    expect(countSuccesses([{ chain: [10] }]).successes).toBe(1);
    const r = interpretWod(st('normal', [7], [8], [9]));
    expect(r.successes).toBe(2);
    expect(r.headline).toBe('Éxito');
    expect(countSuccesses([[7], [6], [5]].map((chain) => ({ chain }))).outcome).toBe('fallo');
  });

  it('el 10 cuenta como un éxito y no se vuelve a tirar', () => {
    expect(WOD_RULES.explodeFaces).toEqual([]);
    expect(chainFrom(10, seq(8))).toEqual([10]);
    expect(chainFrom(9, seq())).toEqual([9]);
    const dice = decideDice(3, { roll: seq(10, 8, 2) });
    expect(dice.map((d) => d.chain)).toEqual([[10], [8], [2]]);
    expect(countSuccesses(dice).successes).toBe(2);
    const r = interpretWod({ mode: 'normal', pool: poolFor({ atributo: 2, habilidad: 1 }), dice });
    expect(r.chains).toEqual([]);
    expect(r.perDie.filter((d) => d.tags.includes('repetición del 10'))).toHaveLength(0);
    expect(wavesFor(dice).map((w) => w.map((e) => e.value))).toEqual([[10, 8, 2]]);
  });

  it('fallo y Pifia: 0 éxitos + algún 1; el 1 no cancela éxitos', () => {
    const f = interpretWod(st('normal', [2], [5], [7]));
    expect(f.wodOutcome).toBe('fallo');
    const p = interpretWod(st('normal', [1], [4], [6]));
    expect(p.wodOutcome).toBe('pifia');
    expect(p.headline).toBe('Pifia');
    expect(p.provisional).toBe(false);
    expect(p.headlineLabel).not.toContain('provisional');
    expect(p.explanation.join(' ')).toMatch(/nunca cancela/i);
    expect(interpretWod(st('normal', [1], [8])).wodOutcome).toBe('exito');
  });

  it('Voluntad: hasta 3 dados normales fallidos, una vez por tirada, con nuevos valores del RNG', () => {
    const s = st('normal', [1], [8], [3], [10], [5], [2]);
    expect(willpowerCandidates(s.dice)).toEqual([0, 2, 4, 5]);
    expect(autoPickWillpower(s.dice)).toEqual([0, 5, 2]); // los más bajos: 1, 2, 3
    expect(() => applyWillpower(s, [0, 2, 4, 5])).toThrow(/máximo 3/i);
    expect(() => applyWillpower(s, [1])).toThrow(/fallido/);
    expect(() => applyWillpower(s, [3])).toThrow(/fallido/);
    const n = applyWillpower(s, [0, 5, 2], { roll: seq(9, 10, 3) });
    expect(n.dice[0].chain).toEqual([9]);
    expect(n.dice[5].chain).toEqual([10]);                    // el 10 es un éxito y no se encadena
    expect(n.dice[2].chain).toEqual([3]);
    expect(n.dice[0].willpower).toEqual({ from: 1 });
    expect(n.dice[1].chain).toEqual([8]);                     // los demás no cambian
    expect(countSuccesses(n.dice).successes).toBe(4); // 9 · 8 · 10 · 10
    expect(n.willpowerUsed).toBe(true);
    expect(() => applyWillpower(n, [4])).toThrow(/ya gastada/i);
    expect(canSpendWillpower(n).ok).toBe(false);
    expect(canSpendWillpower(s, { current: 0, max: 4 }).ok).toBe(false);   // sin Voluntad no se puede
    expect(canSpendWillpower(st('virtud', [2])).ok).toBe(false);           // sólo acciones normales
    expect(canSpendWillpower(st('normal', [8], [9])).ok).toBe(false);      // nada que repetir
    const r = interpretWod(n);
    expect(r.perDie.filter((d) => d.dropped).map((d) => d.value)).toEqual([1, 3, 2]);
  });

  it('Virtud (≥1 éxito recupera TODA la Voluntad) y Vicio (≥1 éxito recupera 1)', () => {
    const pv = poolFor({ modo: 'virtud', virtud: 'Caridad', nivelVirtud: 3, dificultad: 4 });
    expect(pv.dice).toBe(3);               // la dificultad del panel no se aplica a Virtud/Vicio
    expect(pv.trait).toBe('Caridad');
    expect(recoverWillpower('virtud', 1, { current: 1, max: 5 }).tracker.current).toBe(5);
    expect(recoverWillpower('virtud', 0, { current: 1, max: 5 }).tracker.current).toBe(1);
    expect(recoverWillpower('vicio', 2, { current: 1, max: 5 }).tracker.current).toBe(3); // cada éxito, 1 punto
    expect(recoverWillpower('vicio', 1, { current: 5, max: 5 }).tracker.current).toBe(5);
    const v = interpretWod({ mode: 'virtud', pool: pv, dice: [{ chain: [2] }, { chain: [9] }, { chain: [3] }] });
    expect(v.subline).toContain('TODA la Voluntad');
    expect(v.headlineLabel).toBe('Virtud: Caridad');
    const vi = interpretWod({ mode: 'vicio', pool: poolFor({ modo: 'vicio', vicio: 'Ira', nivelVicio: 3 }), dice: [{ chain: [2] }, { chain: [7] }, { chain: [3] }] });
    expect(vi.recovery.recovered).toBe(0);
    expect(poolFor({ modo: 'vicio', nivelVicio: 0 }).canRoll).toBe(false);
    expect(WOD_RULES.virtues).toHaveLength(7);
    expect(WOD_RULES.vices).toContain('Soberbia');
  });

  it('Iniciativa: 1d10 + Destreza + Astucia (sin repetir el 10)', () => {
    expect(initiativeTotal(7, 3, 2)).toBe(12);
    const s = planWodState({ modo: 'iniciativa', destreza: 3, astucia: 2 }, { roll: seq(10) });
    expect(s.dice.map((d) => d.chain)).toEqual([[10]]);
    const r = interpretWod(s);
    expect(r.headline).toBe('15');
    expect(r.subline).toContain('1d10 (10) + Destreza 3 + Astucia 2 = 15');
  });

  it('panel: valores por juego, Voluntad = Resolución + Compostura (la actual no la supera)', () => {
    const g = getGame('requiem');
    const raw = normalizeSystem(g, null);
    expect(effectiveParams(g, raw)).toMatchObject({ modo: 'normal', atributo: 2, habilidad: 2, dificultad: 0 });
    expect(willpowerMax(3, 2)).toBe(5);
    expect(clampSystem(g, { ...raw, controlVoluntad: true, resolucion: 2, compostura: 1, voluntad: 9 }).voluntad).toBe(3);
    expect(clampSystem(g, { ...raw, dificultad: 9 }).dificultad).toBe(5);
    // Ajustar a mano el número de dados → reserva directa equivalente
    expect(g.systemFromGroups([{ type: 'd10', count: 6, color: 'negro' }], { modo: 'normal', dificultad: 1, atributo: 2, habilidad: 2 }))
      .toEqual({ entrada: 'directa', reserva: 7 });
    expect(g.boardInfo(effectiveParams(g, raw))[0]).toBe('Reserva final: 2 + 2 = 4 − dificultad 0 = 4 dados');
    expect(g.system.find((i) => i.id === 'resolucion').label).toBe('Aplomo');
  });

  describe('capa sobrenatural (Hambre, Rabia, Obsesión, Estrés)', () => {
    const N = (o = {}) => ({ modo: 'normal', entrada: 'directa', reserva: 5, dificultad: 0, ...o });
    const sn = (id) => WOD_RULES.supernatural[id];
    const ones = () => 1;
    it('configuración por juego en WOD_RULES', () => {
      expect(Object.fromEntries(Object.entries(WOD_RULES.supernatural).map(([k, v]) => [k, [v.label, v.max, v.color]]))).toEqual({
        requiem: ['Hambre', 5, 'rojo'], hl: ['Rabia', 5, 'rabia'], wraith: ['Obsesión', 10, 'catarsis'], cazador: ['Estrés', 5, 'estres'] });
      expect(Object.values(WOD_RULES.supernatural).some((v) => v.assetsPending)).toBe(false);
      for (const id of ['requiem', 'hl', 'wraith', 'cazador']) {
        const g = getGame(id);
        const inp = g.system.find((i) => i.id === sn(id).param);
        expect(inp.max).toBe(sn(id).max);
        expect(inp.showIf({ modo: 'virtud' })).toBe(false);            // Virtud/Vicio/Iniciativa no usan dados especiales
        expect(g.colors.some((c) => c.id === sn(id).color)).toBe(true);
      }
    });
    it('asignación: rasgo = nº de dados especiales de la reserva FINAL (tras Dificultad)', () => {
      expect(specialCount(2, 5)).toBe(2);
      expect(specialCount(7, 4, 10)).toBe(4);                            // rasgo ≥ reserva → todos
      expect(specialCount(12, 20, 10)).toBe(10);                         // Obsesión hasta 10
      const s1 = planWodState(N({ reserva: 6, dificultad: 2, hambre: 3 }), { roll: () => 5, supernatural: sn('requiem') });
      expect(s1.dice.length).toBe(4);
      expect(s1.dice.map((d) => !!d.special)).toEqual([false, true, true, true]);
      expect(s1.supernatural.count).toBe(3);
      const s2 = planWodState(N({ reserva: 12, obsesion: 10 }), { roll: () => 5, supernatural: sn('wraith') });
      expect(s2.dice.filter((d) => d.special).length).toBe(10);
      const s3 = planWodState(N({ reserva: 4, obsesion: 9 }), { roll: () => 5, supernatural: sn('wraith') });
      expect(s3.dice.every((d) => d.special)).toBe(true);
      // Tapete: grupos normales + especiales
      expect(getGame('wraith').groupsFromSystem(N({ reserva: 6, dificultad: 1, obsesion: 8 }))).toEqual([{ type: 'd10', count: 5, color: 'catarsis' }]);
      expect(getGame('requiem').groupsFromSystem(N({ hambre: 2 }))).toEqual([
        { type: 'd10', count: 3, color: 'negro' }, { type: 'd10', count: 2, color: 'rojo' }]);
      // Virtud/Vicio/Iniciativa: sin especiales
      const v = planWodState({ modo: 'virtud', nivelVirtud: 3, hambre: 5 }, { roll: () => 5, supernatural: sn('requiem') });
      expect(v.dice.some((d) => d.special)).toBe(false);
      expect(getGame('requiem').groupsFromSystem({ modo: 'virtud', nivelVirtud: 3, hambre: 5 }).every((g) => g.color === 'negro')).toBe(true);
    });
    it('el dado especial no explota: un 10 es un éxito y sigue siendo especial', () => {
      const s = planWodState(N({ reserva: 2, rabia: 1 }), { roll: seq(4, 10), supernatural: sn('hl') });
      expect(s.dice[1]).toEqual({ chain: [10], special: true });
      const r = interpretWod(s);
      expect(r.perDie.filter((d) => d.die === 1).every((d) => d.special && d.color === 'rabia')).toBe(true);
      expect(r.successes).toBe(1);
    });
    it('un 10 en dado especial se señala, pero el resultado sigue siendo Éxito (consecuencias pendientes)', () => {
      const mk = (...dice) => ({ mode: 'normal', pool: poolFor(N()), willpowerUsed: false, dice,
        supernatural: { ...sn('requiem'), stat: 1, count: 1 } });
      const r = interpretWod(mk({ chain: [8] }, { chain: [10], special: true }));
      expect(r.dirty).toBe(true);
      expect(r.headline).toBe('Éxito');
      expect(r.subline).toMatch(/pendientes/);
      const clean = interpretWod(mk({ chain: [10] }, { chain: [8], special: true }));
      expect(clean.dirty).toBe(false);
      expect(clean.headline).toBe('Éxito');
      const w = interpretWod({ ...mk({ chain: [9] }, { chain: [10], special: true }), supernatural: { ...sn('wraith'), stat: 1, count: 1 } });
      expect(w.headline).toBe('Éxito');
      expect(w.dirty).toBe(true);
    });
    it('Réquiem: dados rojos = mín(reserva, Hambre + rojos permanentes)', () => {
      const g = getGame('requiem');
      expect(g.system.some((i) => i.id === 'rojosPermanentes')).toBe(true);
      expect(g.system.find((i) => i.id === 'rojosPermanentes').max).toBe(4);
      expect(getGame('hl').system.some((i) => i.id === 'rojosPermanentes')).toBe(false);
      const s = planWodState(N({ reserva: 5, hambre: 2, rojosPermanentes: 2 }), { roll: () => 5, supernatural: sn('requiem') });
      expect(s.supernatural.stat).toBe(4);
      expect(s.supernatural.count).toBe(4);
      expect(s.dice.filter((d) => d.special).length).toBe(4);
      const s2 = planWodState(N({ reserva: 3, hambre: 5, rojosPermanentes: 4 }), { roll: () => 5, supernatural: sn('requiem') });
      expect(s2.supernatural.stat).toBe(9);
      expect(s2.dice.every((d) => d.special)).toBe(true);
      expect(s2.dice.length).toBe(3);
      expect(g.groupsFromSystem(N({ hambre: 2, rojosPermanentes: 1 }))).toEqual([
        { type: 'd10', count: 2, color: 'negro' }, { type: 'd10', count: 3, color: 'rojo' }]);
      const ch = planWodState({ modo: 'normal', entrada: 'directa', reserva: 1, dificultad: 2, hambre: 2 },
        { roll: seq(1), supernatural: sn('requiem') });
      expect(ch.pool.chance).toBe(true);
      expect(ch.dice[0].special).toBe(true);
      expect(interpretWod(ch).wodOutcome).toBe('especial');
    });
    it('fallo especial: 0 éxitos y algún 1 en dado especial; prevalece sobre la Pifia', () => {
      const S = (id, ...dice) => interpretWod({ mode: 'normal', pool: poolFor(N()), willpowerUsed: false, dice,
        supernatural: { ...sn(id), stat: 1, count: 1 } });
      const names = { requiem: 'Fallo bestial', hl: 'Fallo de Rabia', wraith: 'Fallo de Obsesión', cazador: 'Fallo de Estrés' };
      for (const [id, name] of Object.entries(names)) {
        const r = S(id, { chain: [1] }, { chain: [1], special: true });
        expect(r.headline).toBe(name);
        expect(r.wodOutcome).toBe('especial');
        expect(r.botch).toBe(false);
        expect(r.subline).toMatch(/toma el control/);
      }
      // 1 sólo en dado normal → Pifia como antes
      expect(S('requiem', { chain: [1] }, { chain: [4], special: true }).headline).toBe('Pifia');
      // Con éxito no hay fallo especial
      expect(S('requiem', { chain: [8] }, { chain: [1], special: true }).headline).toBe('Éxito');
    });
    it('la Voluntad no puede repetir dados especiales', () => {
      const s = planWodState(N({ reserva: 4, obsesion: 2 }), { roll: seq(2, 3, 1, 4), supernatural: sn('wraith') });
      expect(willpowerCandidates(s.dice)).toEqual([0, 1]);
      expect(() => applyWillpower(s, [2])).toThrow();
      const next = applyWillpower(s, [0, 1], { roll: seq(9, 2) });
      expect(next.dice.filter((d) => d.special).length).toBe(2);
      // Todos especiales → no se puede gastar
      const all = planWodState(N({ reserva: 2, obsesion: 5 }), { roll: () => 3, supernatural: sn('wraith') });
      expect(canSpendWillpower(all).ok).toBe(false);
    });
  });
});
