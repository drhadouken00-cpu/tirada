import { describe, it, expect } from 'vitest';
import { getDieGeometry, oppositeSlot, symmetryRotation } from '../src/dice/geometry.js';
import { slotValues, possibleValues, d4FaceVertexValues } from '../src/dice/faces.js';
import { DIE_TYPE_IDS } from '../src/dice/types.js';

const range = (n) => Array.from({ length: n }, (_, i) => i + 1);

describe('geometría y caras', () => {
  it('d20 tiene los valores 1–20 exactamente una vez', () => {
    const v = slotValues('d20');
    expect(v).toHaveLength(20);
    expect([...v].sort((a, b) => a - b)).toEqual(range(20));
  });
  it('d10 es un trapezoedro pentagonal con valores 1–10', () => {
    const g = getDieGeometry('d10');
    expect(g.faces).toHaveLength(10);
    expect(g.faces.every((f) => f.length === 4)).toBe(true); // cometas
    expect([...slotValues('d10')].sort((a, b) => a - b)).toEqual(range(10));
  });
  it('Fate: dos «+», dos «0», dos «−»; «+» opuesto a «−»', () => {
    const v = slotValues('dF');
    expect(v.filter((x) => x === 1)).toHaveLength(2);
    expect(v.filter((x) => x === 0)).toHaveLength(2);
    expect(v.filter((x) => x === -1)).toHaveLength(2);
    const g = getDieGeometry('dF');
    v.forEach((x, i) => expect(v[oppositeSlot(g, i)] + x).toBe(0));
  });
  it.each([['d4', 4, 4], ['d6', 6, 6], ['d8', 8, 8], ['d12', 12, 12], ['d20', 20, 20]])(
    '%s: %i caras, valores 1..N únicos', (t, faces, n) => {
      expect(getDieGeometry(t).faces).toHaveLength(faces);
      expect([...slotValues(t)].sort((a, b) => a - b)).toEqual(range(n));
    });
  it('caras opuestas suman N+1 (d6, d8, d10, d12, d20)', () => {
    for (const t of ['d6', 'd8', 'd10', 'd12', 'd20']) {
      const g = getDieGeometry(t), v = slotValues(t), n = v.length;
      v.forEach((x, i) => expect(x + v[oppositeSlot(g, i)]).toBe(n + 1));
    }
  });
  it('d4: cada cara muestra los 3 valores de sus vértices (el del vértice superior no aparece en la cara inferior)', () => {
    const fv = d4FaceVertexValues();
    expect(fv).toHaveLength(4);
    fv.forEach((f) => expect(new Set(f).size).toBe(3));
  });
  it('cada cara tiene su propia UV completa (no una lámina compartida)', () => {
    for (const t of DIE_TYPE_IDS) {
      const g = getDieGeometry(t);
      expect(g.faceUV).toHaveLength(g.faces.length);
      g.faceUV.forEach((uv) => uv.forEach(([u, v]) => { expect(u).toBeGreaterThanOrEqual(-1e-9); expect(u).toBeLessThanOrEqual(1 + 1e-9); expect(v).toBeGreaterThanOrEqual(-1e-9); expect(v).toBeLessThanOrEqual(1 + 1e-9); }));
    }
  });
  it('existe una rotación de simetría entre cualquier par de slots', () => {
    for (const t of DIE_TYPE_IDS) {
      const g = getDieGeometry(t);
      for (let a = 0; a < g.slots.length; a++) for (let b = 0; b < g.slots.length; b++) expect(() => symmetryRotation(g, a, b)).not.toThrow();
    }
  });
  it('valores posibles coinciden con las caras', () => {
    expect(possibleValues('dF')).toEqual([-1, 0, 1]);
    expect(possibleValues('d10')).toEqual(range(10));
  });
});

import { appearanceFor } from '../src/appearance.js';
import { getGame } from '../src/data/games.js';
describe('apariencia V5 (símbolos provisionales por cara)', () => {
  it('normal: 1–5 lisas, 6–9 ankh, 10 crítico; Hambre: 1 calavera, 10 crítico de Hambre', () => {
    const g = getGame('v5');
    const n = appearanceFor(g, { type: 'd10', color: 'negro' }).faces;
    expect([1, 2, 3, 4, 5].map((v) => n[v].symbol)).toEqual(Array(5).fill('blank'));
    expect([6, 7, 8, 9].map((v) => n[v].symbol)).toEqual(Array(4).fill('ankh'));
    expect(n[10].symbol).toBe('crit');
    const h = appearanceFor(g, { type: 'd10', color: 'rojo' }).faces;
    expect(h[1].symbol).toBe('skull');
    expect(h[2].symbol).toBe('blank');
    expect(h[10].symbol).toBe('hungerCrit');
  });
  it('V5: cuerpos con textura (negro por defecto, Hambre roja), blanco disponible; símbolos sustituibles por PNG', () => {
    const g = getGame('v5');
    expect(g.system.find((i) => i.id === 'colorNormal').default).toBe('negro');
    expect(g.colors.map((c) => c.id)).toContain('blanco');
    expect(appearanceFor(g, { type: 'd10', color: 'negro' }).bodyImage).toBe('assets/v5/body-negro.webp');
    expect(appearanceFor(g, { type: 'd10', color: 'rojo' }).bodyImage).toBe('assets/v5/body-rojo.webp');
    expect(appearanceFor(g, { type: 'd10', color: 'blanco' }).bodyImage).toBeNull();
    const withPng = { ...g, faceSymbols: { ...g.faceSymbols, imagesByColor: undefined, images: { ankh: 'assets/v5/symbols/x.webp' } } };
    const f = appearanceFor(withPng, { type: 'd10', color: 'rojo' }).faces;
    expect(f[7].image).toBe('assets/v5/symbols/x.webp');
    expect(f[1].image).toBeUndefined();
    expect(getGame('v5').logo).toBe('assets/v5/logo.webp');
  });
  it('V5: PNG oficiales por color (negro blancos, blanco negros, Hambre dedicados); 1–5 lisas sin imagen', () => {
    const g = getGame('v5');
    const n = appearanceFor(g, { type: 'd10', color: 'negro' }).faces;
    expect(n[6].image).toBe('assets/v5/symbols/exito-blanco.webp');
    expect(n[9].image).toBe('assets/v5/symbols/exito-blanco.webp');
    expect(n[10].image).toBe('assets/v5/symbols/critico-blanco.webp');
    expect(n[1].image).toBeUndefined();
    expect(Object.values(n).some((f) => f.symbol === 'skull')).toBe(false);
    const b = appearanceFor(g, { type: 'd10', color: 'blanco' }).faces;
    expect(b[7].image).toBe('assets/v5/symbols/exito-negro.webp');
    expect(b[10].image).toBe('assets/v5/symbols/critico-negro.webp');
    const r = appearanceFor(g, { type: 'd10', color: 'rojo' }).faces;
    expect(r[1].image).toBe('assets/v5/symbols/pifia-hambre.webp');
    expect([2, 3, 4, 5].map((v) => r[v].image)).toEqual([undefined, undefined, undefined, undefined]);
    expect(r[8].image).toBe('assets/v5/symbols/exito-hambre.webp');
    expect(r[10].image).toBe('assets/v5/symbols/critico-hambre.webp');
    // Solo el ankh de Hambre se agranda (escala uniforme) y lleva halo; el resto, intacto
    expect(r[7].scale).toBeGreaterThan(1.1); expect(r[7].scale).toBeLessThan(1.25); expect(r[7].glow).toBeTruthy();
    expect(r[1].scale).toBeUndefined(); expect(r[10].glow).toBeUndefined(); expect(n[7].scale).toBeUndefined();
  });
  it('Réquiem: dado negro de V5; 8–9 ankh, 10 crítico, 1–7 lisas (sin calavera)', () => {
    const g = getGame('requiem');
    expect(g.colors.map((c) => c.id)).toEqual(['negro', 'rojo']);
    const a = appearanceFor(g, { type: 'd10', color: 'negro' });
    expect(a.bodyImage).toBe('assets/v5/body-negro.webp');
    expect([1, 2, 3, 4, 5, 6, 7].map((v) => a.faces[v].symbol)).toEqual(Array(7).fill('blank'));
    expect([1, 2, 3, 4, 5, 6, 7].map((v) => a.faces[v].image)).toEqual(Array(7).fill(undefined));
    expect([8, 9].map((v) => a.faces[v].image)).toEqual(['assets/v5/symbols/exito-blanco.webp', 'assets/v5/symbols/exito-blanco.webp']);
    expect(a.faces[10].symbol).toBe('crit');
    expect(a.faces[10].image).toBe('assets/v5/symbols/critico-blanco.webp');
  });
  it('Réquiem: dado de Hambre ACTIVO (rasgo Hambre): 1 calavera, 2–7 lisas, 8–9 ankh con halo, 10 fauces', () => {
    const g = getGame('requiem');
    expect(g.hungerColorPending).toBeUndefined();
    expect(g.groupsFromSystem({ modo: 'normal', atributo: 3, habilidad: 2, dificultad: 0 }).every((x) => x.color === 'negro')).toBe(true); // Hambre 0
    expect(g.groupsFromSystem({ modo: 'normal', atributo: 3, habilidad: 2, dificultad: 0, hambre: 1 }).at(-1)).toEqual({ type: 'd10', count: 1, color: 'rojo' });
    const a = appearanceFor(g, { type: 'd10', color: 'rojo' });
    expect(a.bodyImage).toBe('assets/v5/body-rojo.webp');
    expect(a.faces[1].image).toBe('assets/v5/symbols/pifia-hambre.webp');
    expect([2, 3, 4, 5, 6, 7].map((v) => a.faces[v].symbol)).toEqual(Array(6).fill('blank'));
    expect(a.faces[8].image).toBe('assets/v5/symbols/exito-hambre.webp');
    expect(a.faces[9].scale).toBe(1.18);
    expect(a.faces[9].glow).toBeTruthy();
    expect(a.faces[10].image).toBe('assets/v5/symbols/critico-hambre.webp');
  });
  it('Hombre Lobo: Cacería: granito; 1 pifia, 2–7 lisas, 8–9 éxito, 10 crítico (símbolos blancos)', () => {
    const g = getGame('hl');
    expect(g.colors.map((c) => c.id)).toEqual(['negro', 'rabia']);
    expect(g.symbolAssets).toBeUndefined();
    const a = appearanceFor(g, { type: 'd10', color: 'negro' });
    expect(a.bodyImage).toBe('assets/hl/body-granito.webp');
    expect(a.faces[1].image).toBe('assets/hl/symbols/pifia-blanco.webp');
    expect([2, 3, 4, 5, 6, 7].map((v) => a.faces[v].symbol)).toEqual(Array(6).fill('blank'));
    expect([2, 3, 4, 5, 6, 7].map((v) => a.faces[v].image)).toEqual(Array(6).fill(undefined));
    expect([8, 9].map((v) => a.faces[v].image)).toEqual(['assets/hl/symbols/exito-blanco.webp', 'assets/hl/symbols/exito-blanco.webp']);
    expect(a.faces[10].image).toBe('assets/hl/symbols/critico-blanco.webp');
  });
  it('Hombre Lobo: dado de Rabia ACTIVO (rasgo Rabia): 1 pifia, 2–7 lisas, 8–9 zarpazos, 10 sigilo lunar', () => {
    const g = getGame('hl');
    expect(g.rageColorPending).toBeUndefined();
    expect(g.system.some((i) => i.id === 'rabia')).toBe(true);
    expect(g.groupsFromSystem({ modo: 'normal', atributo: 3, habilidad: 2, dificultad: 0, rabia: 2 }).at(-1)).toEqual({ type: 'd10', count: 2, color: 'rabia' });
    const a = appearanceFor(g, { type: 'd10', color: 'rabia' });
    expect(a.bodyImage).toBe('assets/hl/body-rabia.webp');
    expect(a.faces[1].image).toBe('assets/hl/symbols/rabia-pifia.webp');
    expect([2, 3, 4, 5, 6, 7].map((v) => a.faces[v].symbol)).toEqual(Array(6).fill('blank'));
    expect([2, 3, 4, 5, 6, 7].map((v) => a.faces[v].image)).toEqual(Array(6).fill(undefined));
    expect([8, 9].map((v) => a.faces[v].image)).toEqual(['assets/hl/symbols/rabia-exito.webp', 'assets/hl/symbols/rabia-exito.webp']);
    expect(a.faces[10].image).toBe('assets/hl/symbols/rabia-critico.webp');
    expect(Object.values(a.faces).some((f) => f.image?.includes('sin-asignar'))).toBe(false);
  });
  it('Wraith: dado normal «Ruido» (único normal): 1 espiral, 2–7 lisas, 8–9 conteo, 10 sigilo (blancos)', () => {
    const g = getGame('wraith');
    expect(g.colors.map((c) => c.id)).toEqual(['ruido', 'catarsis']);
    expect(g.defaultGroups).toEqual([{ type: 'd10', count: 4, color: 'ruido' }]);
    expect(g.boardNote).toBeFalsy();
    const a = appearanceFor(g, { type: 'd10', color: 'ruido' });
    expect(a.bodyImage).toBe('assets/wraith/body-normal.webp');
    expect(a.faces[1].image).toBe('assets/wraith/symbols/pifia-blanco.webp');
    expect([2, 3, 4, 5, 6, 7].map((v) => a.faces[v].symbol)).toEqual(Array(6).fill('blank'));
    expect([2, 3, 4, 5, 6, 7].map((v) => a.faces[v].image)).toEqual(Array(6).fill(undefined));
    expect([8, 9].map((v) => a.faces[v].image)).toEqual(['assets/wraith/symbols/exito-blanco.webp', 'assets/wraith/symbols/exito-blanco.webp']);
    expect(a.faces[10].image).toBe('assets/wraith/symbols/critico-blanco.webp');
  });
  it('Wraith: dado de Catarsis (rasgo Obsesión 0–10): 1 espiral dorada, 2–7 lisas, 8–9 conteo dorado, 10 dientes', () => {
    const g = getGame('wraith');
    expect(g.system.find((i) => i.id === 'obsesion').max).toBe(10);
    // Sólo aparece por la Obsesión (Obsesión 0 → ningún dado de Catarsis)
    expect(g.groupsFromSystem({ modo: 'normal', atributo: 2, habilidad: 2, dificultad: 0 })).toEqual([{ type: 'd10', count: 4, color: 'ruido' }]);
    expect(g.groupsFromSystem({ modo: 'normal', atributo: 2, habilidad: 2, dificultad: 0, obsesion: 1 })).toEqual([
      { type: 'd10', count: 3, color: 'ruido' }, { type: 'd10', count: 1, color: 'catarsis' }]);
    const a = appearanceFor(g, { type: 'd10', color: 'catarsis' });
    expect(a.bodyImage).toBe('assets/wraith/body-catarsis.webp');
    expect(a.faces[1].image).toBe('assets/wraith/symbols/catarsis-pifia.webp');
    expect([2, 3, 4, 5, 6, 7].map((v) => a.faces[v].image)).toEqual(Array(6).fill(undefined));
    expect([8, 9].map((v) => a.faces[v].image)).toEqual(['assets/wraith/symbols/catarsis-exito.webp', 'assets/wraith/symbols/catarsis-exito.webp']);
    expect(a.faces[10].image).toBe('assets/wraith/symbols/catarsis-critico.webp');
    expect(Object.values(a.faces).some((f) => /dientez|sin-asignar/.test(f.image || ''))).toBe(false);
  });
  it('Cazador: dado normal «Granito» (único normal): 1 calavera, 2–7 lisas, 8–9 diana, 10 diana con impactos (oro)', () => {
    const g = getGame('cazador');
    expect(g.colors.map((c) => c.id)).toEqual(['granito', 'estres']);
    expect(g.defaultGroups).toEqual([{ type: 'd10', count: 4, color: 'granito' }]);
    const a = appearanceFor(g, { type: 'd10', color: 'granito' });
    expect(a.bodyImage).toBe('assets/cazador/body-normal.webp');
    expect(a.faces[1].image).toBe('assets/cazador/symbols/pifia-oro.webp');
    expect([2, 3, 4, 5, 6, 7].map((v) => a.faces[v].symbol)).toEqual(Array(6).fill('blank'));
    expect([2, 3, 4, 5, 6, 7].map((v) => a.faces[v].image)).toEqual(Array(6).fill(undefined));
    expect([8, 9].map((v) => a.faces[v].image)).toEqual(['assets/cazador/symbols/exito-oro.webp', 'assets/cazador/symbols/exito-oro.webp']);
    expect(a.faces[10].image).toBe('assets/cazador/symbols/critico-oro.webp');
  });
  it('Cazador: dado de Estrés (rasgo Estrés): 1 exclamación, 2–7 lisas, 8–9 diana agrietada, 10 puño; sin «assets pendientes»', () => {
    const g = getGame('cazador');
    expect(g.supernatural.color).toBe('estres');                              // dado especial del rasgo
    expect(g.system.find((i) => i.id === 'estres').max).toBe(5);
    expect(g.groupsFromSystem({ modo: 'normal', atributo: 2, habilidad: 2, dificultad: 0 })).toEqual([{ type: 'd10', count: 4, color: 'granito' }]);
    expect(g.groupsFromSystem({ modo: 'normal', atributo: 2, habilidad: 2, dificultad: 0, estres: 2 })).toEqual([
      { type: 'd10', count: 2, color: 'granito' }, { type: 'd10', count: 2, color: 'estres' }]);
    const a = appearanceFor(g, { type: 'd10', color: 'estres' });
    expect(a.bodyImage).toBe('assets/cazador/body-estres.webp');
    expect(a.faces[1].image).toBe('assets/cazador/symbols/estres-pifia.webp');
    expect([2, 3, 4, 5, 6, 7].map((v) => a.faces[v].image)).toEqual(Array(6).fill(undefined));
    expect([8, 9].map((v) => a.faces[v].image)).toEqual(['assets/cazador/symbols/estres-exito.webp', 'assets/cazador/symbols/estres-exito.webp']);
    expect(a.faces[10].image).toBe('assets/cazador/symbols/estres-critico.webp');
    expect(Object.values(a.faces).some((f) => /exito\.jpg|Skull/.test(f.image || ''))).toBe(false);
    expect(g.boardNote).toBeFalsy();
    expect(g.boardInfo({ modo: 'normal', atributo: 2, habilidad: 2, dificultad: 0, estres: 1 }).join(' ')).not.toMatch(/pendiente/);
  });
  it('V20: PNG por cara + mármol + placa de legibilidad', () => {
    const a = appearanceFor(getGame('v20'), { type: 'd10', color: 'marmolVerde' });
    expect(a.faces[10].image).toBe('assets/v20/faces/10.webp');
    expect(a.bodyImage).toBe('assets/v20/body-marble.webp');
    expect(a.legibility.glow).toBeTruthy();
  });
});
