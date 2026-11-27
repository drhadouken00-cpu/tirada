import { describe, it, expect } from 'vitest';
import { getGame } from '../src/data/games.js';
import { appearanceFor, lookGame, variantFor } from '../src/appearance.js';
import { createStore, memoryStorage } from '../src/store.js';
import { slotValues, displayValue, needsUnderline } from '../src/dice/faces.js';
import { getDieGeometry } from '../src/dice/geometry.js';
import { simulateThrow, visibleValue, restingPose } from '../src/physics.js';
import { planWodState, supernaturalFor } from '../src/wod.js';
import { interpretWod } from '../src/rules.js';
import { existsSync } from 'node:fs';

const g = getGame('veritas');
const finalQuat = (sim, i) => { const t = sim.tracks[i], k = (sim.frameCount - 1) * 7; return [t[k + 3], t[k + 4], t[k + 5], t[k + 6]]; };
const seq = (...v) => { let i = 0; return () => v[i++]; };

describe('Veritas · d10 con cometa de mármol y Sistema Estándar WoD', () => {
  it('usa las reglas WoD (sin «pendientes»), un solo color y SIN rasgo sobrenatural', () => {
    expect(g.rule).toEqual({ kind: 'wod' });
    expect(g.rule.note).toBeUndefined();
    expect(g.dice).toEqual(['d10']);
    expect(g.colors.map((c) => c.id)).toEqual(['veritas']);
    expect(g.supernatural).toBeNull();
    expect(supernaturalFor('veritas')).toBeNull();
    const ids = g.system.map((i) => i.id);
    expect(ids).toEqual(expect.arrayContaining(['modo', 'atributo', 'habilidad', 'dificultad', 'controlVoluntad']));
    for (const t of ['hambre', 'rabia', 'obsesion', 'estres']) expect(ids).not.toContain(t);
    // Los grupos siguen al panel: siempre d10 Veritas (sin dados especiales)
    const groups = g.groupsFromSystem({ modo: 'normal', entrada: 'rasgos', atributo: 3, habilidad: 2, dificultad: 0 });
    expect(groups).toEqual([{ type: 'd10', count: 5, color: 'veritas' }]);
    expect(g.boardInfo({ modo: 'normal', entrada: 'rasgos', atributo: 3, habilidad: 2, dificultad: 0 }).join(' ')).toMatch(/Reserva final/);
  });
  it('reglas: 8–10 un éxito por dado, el 10 no se encadena, pifia = 0 éxitos + un 1', () => {
    const st = planWodState({ modo: 'normal', entrada: 'directa', reserva: 3, dificultad: 0 }, { roll: seq(10, 2, 9) });
    const r = interpretWod(st, { color: 'veritas', colorName: 'Veritas' });
    expect(r.successes ?? r.total).toBe(2);
    expect(r.wodOutcome).toBe('exito');
    const bad = interpretWod(planWodState({ modo: 'normal', entrada: 'directa', reserva: 2, dificultad: 0 }, { roll: seq(1, 5) }), { color: 'veritas' });
    expect(bad.wodOutcome).toBe('pifia');
  });
  it('caras numeradas 1–10 (el 10 es «10»), únicas; 6 y 9 marcados', () => {
    const vals = slotValues('d10');
    expect([...vals].sort((a, b) => a - b)).toEqual([1, 2, 3, 4, 5, 6, 7, 8, 9, 10]);
    expect(new Set(vals).size).toBe(10);
    expect(getDieGeometry('d10').faces).toHaveLength(10);
    expect(displayValue('d10', 10)).toBe('10');
    expect(needsUnderline('d10', 6) && needsUnderline('d10', 9)).toBe(true);
    const app = appearanceFor(g, { type: 'd10', color: 'veritas' });
    expect(Object.values(app.faces).some((f) => f.symbol)).toBe(false);   // números en todas las caras
    expect(app.faceTiles).toEqual(['assets/veritas/kite-a.webp', 'assets/veritas/kite-b.webp']);
    expect(app.numberStyle.fill).toBeTruthy();
    for (const t of app.faceTiles) expect(existsSync(`public/${t}`)).toBe(true);
  });
  it('la cara final visible coincide con el valor tirado (cada valor, física real)', () => {
    for (const v of slotValues('d10')) expect(visibleValue('d10', restingPose('d10', v, 0.4).quat, [0, 0, 0, 1])).toBe(v);
    const dice = [1, 6, 9, 10, 4].map((target) => ({ type: 'd10', target }));
    const sim = simulateThrow({ dice });
    dice.forEach((d, i) => expect(visibleValue('d10', finalQuat(sim, i), sim.meshOffsets[i])).toBe(d.target));
  });
  it('dos sets integrados: «Números» (predeterminado) y «Símbolos»', () => {
    expect(g.variants.map((v) => [v.id, v.name])).toEqual([['numeros', 'Números'], ['simbolos', 'Símbolos']]);
    expect(variantFor(g, null).id).toBe('numeros');
    expect(variantFor(g, 'simbolos').id).toBe('simbolos');
    expect(variantFor(g, 'otro').id).toBe('numeros');
    expect(lookGame(g, 'numeros')).toBe(g);
    // persistido por juego en las preferencias
    const mem = memoryStorage();
    createStore(mem).setPrefs({ variantByGame: { veritas: 'simbolos' } });
    expect(createStore(mem).getPrefs().variantByGame.veritas).toBe('simbolos');   // otra sesión, mismo almacén
    expect(createStore(memoryStorage()).getPrefs().variantByGame).toEqual({});
  });
  it('«Símbolos»: 1 pifia, 8–9 éxito, 10 crítico, 2–7 lisas; mismo cuerpo de cometa y color', () => {
    const num = appearanceFor(lookGame(g, 'numeros'), { type: 'd10', color: 'veritas' });
    const sym = appearanceFor(lookGame(g, 'simbolos'), { type: 'd10', color: 'veritas' });
    expect(sym.faces[1].image).toBe('assets/veritas/symbols/pifia.webp');
    expect(sym.faces[8].image).toBe('assets/veritas/symbols/exito.webp');
    expect(sym.faces[9].image).toBe('assets/veritas/symbols/exito.webp');
    expect(sym.faces[10].image).toBe('assets/veritas/symbols/critico.webp');
    for (const v of [2, 3, 4, 5, 6, 7]) { expect(sym.faces[v].symbol).toBe('blank'); expect(sym.faces[v].image).toBeUndefined(); }
    for (const p of ['pifia', 'exito', 'critico']) expect(existsSync(`public/assets/veritas/symbols/${p}.webp`)).toBe(true);
    expect(sym.faceTiles).toEqual(num.faceTiles);
    expect(sym.body).toBe(num.body);
    expect(Object.keys(num.faces)).toHaveLength(0);       // «Números»: números generados en todas las caras
  });
  it('el set es sólo aspecto: mismas reglas WoD, mismo color, sin rasgo', () => {
    const lg = lookGame(g, 'simbolos');
    expect(lg.rule).toEqual(g.rule);
    expect(lg.system).toBe(g.system);
    expect(lg.colors).toBe(g.colors);
    expect(lg.supernatural).toBeNull();
    const p = { modo: 'normal', entrada: 'rasgos', atributo: 2, habilidad: 2, dificultad: 0 };
    expect(lg.groupsFromSystem(p)).toEqual(g.groupsFromSystem(p));
    const st = planWodState({ modo: 'normal', entrada: 'directa', reserva: 3, dificultad: 0 }, { roll: seq(10, 9, 1) });
    expect(interpretWod(st, { color: 'veritas' }).successes).toBe(2);   // 10 + 9; el 1 no cancela
  });
});
