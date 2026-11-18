import { describe, it, expect } from 'vitest';
import { validateMeta, analyzePixels, pixelWarnings, MAX_BYTES } from '../src/editor/validate.js';
import { newCustomSet, fromBuiltin, builtinSources, updateFace, changeType, normalizeSet, normalizeFace,
  annotateResult, faceInfo, imageRefs, remapImages } from '../src/editor/model.js';
import { createImageStore, memoryBackend, blobToDataURL, dataURLToBlob } from '../src/editor/imageStore.js';
import { exportSet, importSet } from '../src/editor/io.js';
import { createStore, memoryStorage } from '../src/store.js';
import { appearanceFor } from '../src/appearance.js';
import { planRoll } from '../src/roll.js';
import { simulateThrow, visibleValue } from '../src/physics.js';
import { possibleValues } from '../src/dice/faces.js';
import { GAMES, getGame } from '../src/data/games.js';

/** Imagen RGBA sintética. fn(x,y) → [r,g,b,a] */
const img = (w, h, fn) => { const d = new Uint8ClampedArray(w * h * 4); for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) d.set(fn(x, y), (y * w + x) * 4); return d; };
const finalQuat = (sim, i) => { const t = sim.tracks[i], k = (sim.frameCount - 1) * 7; return [t[k + 3], t[k + 4], t[k + 5], t[k + 6]]; };

describe('editor de caras · validación de imágenes', () => {
  it('formato, peso máximo 10 MB y dimensiones', () => {
    expect(validateMeta({ type: 'image/png', size: 2000, width: 512, height: 512 }, 'face')).toEqual({ ok: true, errors: [], warnings: [] });
    expect(validateMeta({ type: 'image/gif', size: 2000 }, 'face').ok).toBe(false);
    const big = validateMeta({ type: 'image/png', size: MAX_BYTES + 1 }, 'face');
    expect(big.ok).toBe(false); expect(big.errors[0]).toMatch(/10 MB/);
    expect(validateMeta({ type: 'image/png', size: 10, width: 16, height: 16 }, 'face').errors[0]).toMatch(/pequeña/);
    expect(validateMeta({ type: 'image/png', size: 10, width: 9000, height: 100 }, 'face').ok).toBe(false);
    expect(validateMeta({ type: 'image/png', size: 10, width: 64, height: 64 }, 'face').warnings[0]).toMatch(/Resolución baja/);
    expect(validateMeta({ type: 'image/jpeg', size: 10, width: 512, height: 512 }, 'face').warnings.join()).toMatch(/transparencia/);
    expect(validateMeta({ type: 'image/jpeg', size: 10, width: 1536, height: 1024 }, 'body').warnings.join()).toMatch(/no es cuadrada/);
  });
  it('transparencia real, fondo opaco y damero falso', () => {
    const W = 64;
    const transparent = analyzePixels(img(W, W, (x, y) => (Math.hypot(x - 32, y - 32) < 14 ? [255, 215, 0, 255] : [0, 0, 0, 0])), W, W);
    expect(transparent.hasTransparency).toBe(true);
    expect(transparent.checkerboard).toBe(false);
    expect(pixelWarnings(transparent)).toEqual([]);
    const opaque = analyzePixels(img(W, W, () => [30, 120, 60, 255]), W, W);
    expect(opaque.hasTransparency).toBe(false);
    expect(pixelWarnings(opaque)[0]).toMatch(/no tiene transparencia/);
    const checker = analyzePixels(img(W, W, (x, y) => ((Math.floor(x / 8) + Math.floor(y / 8)) % 2 ? [204, 204, 204, 255] : [255, 255, 255, 255])), W, W);
    expect(checker.checkerboard).toBe(true);
    expect(pixelWarnings(checker)[0]).toMatch(/damero/);
    expect(pixelWarnings(checker, 'body')).toEqual([]);   // las texturas del cuerpo son opacas por diseño
  });
});

describe('editor de caras · modelo y mapeo por cara', () => {
  it('set nuevo: todas las caras del tipo, número por defecto, clase normal', () => {
    for (const t of ['d4', 'd6', 'd8', 'd10', 'd12', 'd20', 'dF']) {
      const s = newCustomSet({ type: t });
      expect(Object.keys(s.appearance[t].faces).map(Number).sort((a, b) => a - b)).toEqual(possibleValues(t));
      expect(s.groups).toEqual([{ type: t, count: 1, color: 'blanco' }]);
    }
  });
  it('imagen, transformación, clasificación, efecto y cara lisa se reflejan en la apariencia', () => {
    let s = newCustomSet({ type: 'd6', gameId: 'bn' });
    s = updateFace(s, 6, { image: 'idb:abc', scale: 1.3, offsetX: 0.1, rotation: 90, class: 'critico', effect: 'Daño doble' });
    s = updateFace(s, 1, { symbol: 'blank', class: 'pifia' });
    s = updateFace(s, 3, { scale: 99, offsetY: -9, rotation: 999, class: 'raro' });   // valores fuera de rango
    const a = appearanceFor(getGame('bn'), { type: 'd6', color: 'blanco' }, s);
    expect(a.faces[6]).toMatchObject({ image: 'idb:abc', scale: 1.3, offsetX: 0.1, rotation: 90, class: 'critico', effect: 'Daño doble' });
    expect(a.faces[1]).toMatchObject({ image: null, symbol: 'blank' });
    expect(a.faces[3]).toMatchObject({ scale: 1.8, offsetY: -0.45, rotation: 180, class: 'normal' });
    expect(a.faces[2]).toMatchObject({ image: null, symbol: null });    // número
    expect(faceInfo(s, 'd6', 6)).toEqual({ class: 'critico', effect: 'Daño doble' });
  });
  it('duplicar un set integrado (V5, Hombre Lobo) sin alterar el integrado', () => {
    const v5 = getGame('v5');
    const before = JSON.stringify(v5.faceSymbols);
    const s = fromBuiltin(v5, { type: 'd10', color: 'negro', gameId: 'bn' });
    expect(s.appearance.d10.bodyImage).toBe('assets/v5/body-negro.webp');
    expect(s.appearance.d10.faces[10]).toMatchObject({ image: 'assets/v5/symbols/critico-blanco.webp', class: 'critico' });
    expect(s.appearance.d10.faces[7]).toMatchObject({ image: 'assets/v5/symbols/exito-blanco.webp', class: 'exito' });
    expect(s.appearance.d10.faces[3]).toMatchObject({ image: null, symbol: 'blank', class: 'normal' });
    const hl = fromBuiltin(getGame('hl'), { type: 'd10', color: 'negro' });
    expect(hl.appearance.d10.faces[1]).toMatchObject({ image: 'assets/hl/symbols/pifia-blanco.webp', class: 'pifia' });
    // editar la copia no toca el integrado
    updateFace(s, 10, { image: null });
    s.appearance.d10.faces[10].image = 'x';
    expect(JSON.stringify(v5.faceSymbols)).toBe(before);
    expect(appearanceFor(v5, { type: 'd10', color: 'negro' }).faces[10].image).toBe('assets/v5/symbols/critico-blanco.webp');
    const srcs = builtinSources(GAMES);
    expect(srcs.some((x) => x.gameId === 'v5' && x.color === 'negro')).toBe(true);
    expect(srcs.some((x) => x.gameId === 'hl' && x.color === 'rabia')).toBe(true);
  });
  it('cambiar el tipo reinicia las caras; normalizeSet completa y acota', () => {
    const s = changeType(updateFace(newCustomSet({ type: 'd6' }), 6, { image: 'idb:x' }), 'd20');
    expect(Object.keys(s.appearance.d20.faces)).toHaveLength(20);
    expect(s.appearance.d6).toBeUndefined();
    const n = normalizeSet({ ...s, name: '   ', groups: [{ count: 99 }] });
    expect(n.name).toBe('Mis dados');
    expect(n.groups).toEqual([{ type: 'd20', count: 20, color: 'blanco' }]);
    expect(normalizeFace({ effect: 'x'.repeat(500) }).effect).toHaveLength(120);
  });
  it('el resultado se anota con la clase y el efecto de la cara (sin cambiar las reglas)', () => {
    let s = newCustomSet({ type: 'd6', gameId: 'bn', name: 'Pruebas' });
    s = updateFace(s, 6, { class: 'critico', effect: 'Daño doble' });
    s = updateFace(s, 1, { class: 'pifia' });
    const g = getGame('bn');
    const plan = planRoll({ game: g, groups: [{ type: 'd6', count: 3, color: 'blanco' }], fixedValues: [6, 1, 4] });
    const total = plan.result.total;
    annotateResult(plan.result, s);
    expect(plan.result.total).toBe(total);
    expect(plan.result.perDie[0].tags).toContain('cara: crítico');
    expect(plan.result.perDie[1].tags).toContain('cara: pifia');
    expect(plan.result.explanation.join(' ')).toMatch(/1 pifia, 1 crítico/);
    expect(plan.result.explanation.join(' ')).toMatch(/Daño doble/);
    // set integrado (no personalizado) → sin cambios
    const p2 = planRoll({ game: g, groups: [{ type: 'd6', count: 1, color: 'blanco' }], fixedValues: [6] });
    const n = p2.result.explanation.length;
    annotateResult(p2.result, null);
    expect(p2.result.explanation).toHaveLength(n);
  });
});

describe('editor de caras · persistencia', () => {
  it('el set se guarda en «Mis dados» (localStorage) y se lista en su juego', () => {
    const store = createStore(memoryStorage());
    const s = normalizeSet(updateFace(newCustomSet({ type: 'd8', gameId: 'bn', name: 'Runas' }), 8, { image: 'idb:r8', class: 'exito' }));
    const saved = store.saveSet(s);
    expect(store.listSets('bn').map((x) => x.name)).toEqual(['Runas']);
    const back = store.getSet(saved.id);
    expect(back.custom).toBe(true);
    expect(back.appearance.d8.faces[8]).toMatchObject({ image: 'idb:r8', class: 'exito' });
    expect(store.listSets('dnd')).toEqual([]);
  });
  it('imágenes como Blob (IndexedDB / memoria), recolección de huérfanas', async () => {
    const images = createImageStore(memoryBackend());
    const a = await images.put(new Blob([new Uint8Array([1, 2, 3])], { type: 'image/png' }), { kind: 'face' });
    const b = await images.put(new Blob([new Uint8Array([4])], { type: 'image/png' }));
    expect(a).toMatch(/^idb:/);
    expect((await images.get(a)).size).toBe(3);
    expect((await images.meta(a)).kind).toBe('face');
    const s = updateFace(newCustomSet({ type: 'd6' }), 2, { image: a });
    expect([...imageRefs(s)]).toEqual([a]);
    expect(await images.gc(imageRefs(s))).toEqual([b]);
    expect(await images.get(b)).toBeNull();
  });
  it('exportar / importar JSON con las imágenes incrustadas (ids nuevos)', async () => {
    const images = createImageStore(memoryBackend());
    const png = new Blob([new Uint8Array([137, 80, 78, 71, 9, 9])], { type: 'image/png' });
    const id = await images.put(png);
    expect((await dataURLToBlob(await blobToDataURL(png)).arrayBuffer()).byteLength).toBe(6);
    let s = newCustomSet({ type: 'd10', gameId: 'bn', name: 'Exportado' });
    s = { ...updateFace(s, 10, { image: id, class: 'critico' }), logo: id };
    const json = JSON.stringify(await exportSet(s, images));
    const other = createImageStore(memoryBackend());
    const imp = await importSet(json, other, { gameId: 'dnd' });
    const nid = imp.appearance.d10.faces[10].image;
    expect(nid).toMatch(/^idb:/); expect(nid).not.toBe(id);
    expect(imp.logo).toBe(nid);
    expect(imp.gameId).toBe('dnd');
    expect(imp.appearance.d10.faces[10].class).toBe('critico');
    expect((await other.get(nid)).size).toBe(6);
    await expect(importSet('{"format":"otra"}', other)).rejects.toThrow(/no es un set/);
    expect(remapImages(s, { [id]: 'idb:z' }).logo).toBe('idb:z');
  });
});

describe('editor de caras · los sets personalizados tiran correctamente', () => {
  it('RNG primero; la cara visible coincide con el valor y la cara mostrada es la del set', () => {
    for (const t of ['d4', 'd6', 'd8', 'd10', 'd12', 'd20', 'dF']) {
      let s = newCustomSet({ type: t, gameId: 'bn' });
      for (const v of possibleValues(t)) s = updateFace(s, v, { image: `idb:${t}-${v}`, class: v === possibleValues(t).at(-1) ? 'critico' : 'normal' });
      const plan = planRoll({ game: getGame('bn'), groups: s.groups.map((g) => ({ ...g, count: 4 })) });
      const sim = simulateThrow({ dice: plan.dice.map((d) => ({ type: d.type, target: d.value })) });
      plan.dice.forEach((d, i) => {
        expect(possibleValues(t)).toContain(d.value);
        expect(visibleValue(t, finalQuat(sim, i), sim.meshOffsets[i])).toBe(d.value);
        expect(appearanceFor(getGame('bn'), d, s).faces[d.value].image).toBe(`idb:${t}-${d.value}`);
      });
    }
  });
});
