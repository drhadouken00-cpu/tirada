/**
 * editor/model.js — Modelo del EDITOR DE CARAS (PRD §7), sin DOM (testeable en Node).
 *
 * Un set personalizado es un set normal de «Mis dados» (store.saveSet) con:
 *   custom: true, type, color (color base del juego), logo (opcional),
 *   appearance[type] = { body, ink, bodyImage, faces: { [valor]: FaceSpec } }
 * FaceSpec (lo que pinta faceTextures.js + metadatos del editor):
 *   image (ruta o 'idb:…' | null), symbol ('blank' = cara lisa | null = número),
 *   scale, offsetX, offsetY (fracción de la caja), rotation (grados),
 *   class ('normal' | 'exito' | 'pifia' | 'critico'), effect (texto libre).
 * Las clases y efectos NO cambian las reglas del juego: se anotan en el resultado.
 * El valor de cada dado lo decide SIEMPRE el RNG; la cara sólo lo representa.
 */
import { possibleValues } from '../dice/faces.js';
import { DIE_TYPES, DIE_TYPE_IDS } from '../dice/types.js';
import { appearanceFor } from '../appearance.js';
import { resolveColor } from '../data/colors.js';

export const FACE_CLASSES = [
  { id: 'normal', label: 'Normal' },
  { id: 'exito', label: 'Éxito' },
  { id: 'pifia', label: 'Pifia' },
  { id: 'critico', label: 'Crítico' },
];
export const classLabel = (id) => FACE_CLASSES.find((c) => c.id === id)?.label || 'Normal';
export const EDITOR_TYPES = DIE_TYPE_IDS;          // d4, d6, d8, d10, d12, d20, dF
export const LIMITS = { scale: [0.3, 1.8], offset: [-0.45, 0.45], rotation: [-180, 180], effectMax: 120, nameMax: 40 };

const clamp = (v, [lo, hi], d = 0) => { const n = Number(v); return Number.isFinite(n) ? Math.max(lo, Math.min(hi, n)) : d; };

/** Cara por defecto: número del dado, sin imagen, clase normal. */
export function blankFace(over = {}) {
  return { image: null, symbol: null, scale: 1, offsetX: 0, offsetY: 0, rotation: 0, class: 'normal', effect: '', ...over };
}

/** Normaliza una cara (rango de transformaciones, clase válida, texto acotado). */
export function normalizeFace(f = {}) {
  const b = blankFace(f);
  return {
    image: typeof b.image === 'string' && b.image ? b.image : null,
    symbol: b.symbol === 'blank' ? 'blank' : null,
    scale: clamp(b.scale, LIMITS.scale, 1),
    offsetX: clamp(b.offsetX, LIMITS.offset, 0),
    offsetY: clamp(b.offsetY, LIMITS.offset, 0),
    rotation: clamp(b.rotation, LIMITS.rotation, 0),
    class: FACE_CLASSES.some((c) => c.id === b.class) ? b.class : 'normal',
    effect: String(b.effect || '').slice(0, LIMITS.effectMax),
  };
}

/** Set personalizado nuevo (vacío: cada cara muestra su número). */
export function newCustomSet({ name = 'Mis dados', gameId = null, type = 'd6', color = 'blanco', game = null } = {}) {
  if (!DIE_TYPES[type]) throw new Error(`Tipo de dado no válido: ${type}`);
  const c = resolveColor(game, color);
  const faces = Object.fromEntries(possibleValues(type).map((v) => [v, blankFace()]));
  return {
    custom: true, name, gameId, type, color, logo: null,
    groups: [{ type, count: 1, color }],
    appearance: { [type]: { body: c.body, ink: c.ink, bodyImage: null, faces } },
  };
}

/** Símbolos de los juegos integrados → clasificación del editor. */
const SYMBOL_CLASS = { skull: 'pifia', ankh: 'exito', crit: 'critico', hungerCrit: 'critico' };

/**
 * Duplica el aspecto de un dado INTEGRADO (p. ej. V5 negro, Hombre Lobo granito) como punto de
 * partida. Copia rutas e información; el juego integrado no se modifica.
 */
export function fromBuiltin(game, { type = 'd10', color, gameId = null, name } = {}) {
  const colorId = color || game.colors[0].id;
  const a = appearanceFor(game, { type, color: colorId });
  const c = resolveColor(game, colorId);
  const faces = {};
  for (const v of possibleValues(type)) {
    const f = a.faces[v] || {};
    faces[v] = normalizeFace({
      image: f.image || null,
      symbol: f.symbol === 'blank' && !f.image ? 'blank' : null,
      scale: f.scale ?? 1, offsetX: f.offsetX ?? 0, offsetY: f.offsetY ?? 0, rotation: f.rotation ?? 0,
      class: SYMBOL_CLASS[f.symbol] || 'normal',
    });
  }
  return {
    custom: true, name: name || `${game.name} · ${c.name} (copia)`, gameId, type, color: colorId, logo: game.logo || null,
    source: { gameId: game.id, color: colorId },
    groups: [{ type, count: 1, color: colorId }],
    appearance: { [type]: { body: a.body, ink: a.ink, bodyImage: a.bodyImage || null, faces } },
  };
}

/** Dados integrados que se pueden duplicar: [{gameId, gameName, type, color, colorName}]. */
export function builtinSources(games) {
  const out = [];
  for (const g of games) {
    const types = g.faceSymbols ? ['d10'] : g.faceImages ? g.faceImages.types : [];
    for (const t of types) for (const c of g.colors) {
      const a = appearanceFor(g, { type: t, color: c.id });
      if (!a.bodyImage && !Object.values(a.faces).some((f) => f.image)) continue;   // sólo aspectos con assets
      out.push({ gameId: g.id, gameName: g.name, type: t, color: c.id, colorName: resolveColor(g, c.id).name });
    }
  }
  return out;
}

/** Cambia el tipo de dado de un borrador (las caras se reinician; el cuerpo se conserva). */
export function changeType(set, type) {
  const old = set.appearance?.[set.type] || {};
  const faces = Object.fromEntries(possibleValues(type).map((v) => [v, blankFace()]));
  return { ...set, type, groups: [{ ...(set.groups?.[0] || {}), type, color: set.color }],
    appearance: { [type]: { body: old.body, ink: old.ink, bodyImage: old.bodyImage || null, faces } } };
}

/** Actualiza una cara del borrador (inmutable). */
export function updateFace(set, value, patch) {
  const ap = set.appearance[set.type];
  return { ...set, appearance: { ...set.appearance, [set.type]: { ...ap, faces: { ...ap.faces, [value]: normalizeFace({ ...ap.faces[value], ...patch }) } } } };
}

/** Set listo para guardar: caras normalizadas, valores completos, grupos coherentes. */
export function normalizeSet(set) {
  const type = DIE_TYPES[set.type] ? set.type : 'd6';
  const ap = set.appearance?.[type] || {};
  const faces = Object.fromEntries(possibleValues(type).map((v) => [v, normalizeFace(ap.faces?.[v])]));
  const g0 = set.groups?.[0] || {};
  const count = Math.max(1, Math.min(20, Math.round(Number(g0.count) || 1)));
  return {
    ...set, custom: true, type,
    name: String(set.name || 'Mis dados').trim().slice(0, LIMITS.nameMax) || 'Mis dados',
    groups: [{ type, count, color: set.color }],
    appearance: { [type]: { body: ap.body || '#f1eee6', ink: ap.ink || '#16161a', bodyImage: ap.bodyImage || null, faces } },
  };
}

/** Clase y efecto de la cara de un valor en un set (o null si el set no la define). */
export function faceInfo(set, type, value) {
  const f = set?.appearance?.[type]?.faces?.[value];
  if (!f) return null;
  return { class: f.class || 'normal', effect: f.effect || '' };
}

/**
 * Anota un resultado con la clasificación/efecto de las caras del set personalizado.
 * No altera el cálculo de las reglas: añade etiquetas por dado y un resumen en la explicación.
 */
export function annotateResult(result, set) {
  if (!set?.custom || !result?.perDie) return result;
  const counts = {}, effects = [];
  for (const d of result.perDie) {
    if (d.dropped) continue;
    const info = faceInfo(set, d.type, d.value);
    if (!info) continue;
    if (info.class !== 'normal') {
      counts[info.class] = (counts[info.class] || 0) + 1;
      const tag = `cara: ${classLabel(info.class).toLowerCase()}`;
      if (!d.tags.includes(tag)) d.tags.push(tag);
    }
    if (info.effect) { d.effect = info.effect; effects.push(`${d.display ?? d.value}: ${info.effect}`); }
  }
  const parts = FACE_CLASSES.filter((c) => counts[c.id]).map((c) => `${counts[c.id]} ${c.label.toLowerCase()}`);
  result.faceClasses = counts;
  if (parts.length) result.explanation.push(`Caras del set «${set.name}»: ${parts.join(', ')}.`);
  if (effects.length) result.explanation.push(`Efectos de cara: ${effects.join(' · ')}.`);
  return result;
}

/** Ids de imágenes ('idb:…') usados por un set. */
export function imageRefs(set) {
  const ids = new Set();
  const add = (p) => { if (typeof p === 'string' && p.startsWith('idb:')) ids.add(p); };
  add(set?.logo);
  for (const ap of Object.values(set?.appearance || {})) {
    add(ap?.bodyImage);
    for (const f of Object.values(ap?.faces || {})) add(f?.image);
  }
  return ids;
}

/** Sustituye referencias de imagen (p. ej. al importar). */
export function remapImages(set, map) {
  const r = (p) => (p && map[p] !== undefined ? map[p] : p);
  const out = structuredClone(set);
  out.logo = r(out.logo);
  for (const ap of Object.values(out.appearance || {})) {
    ap.bodyImage = r(ap.bodyImage);
    for (const f of Object.values(ap.faces || {})) f.image = r(f.image);
  }
  return out;
}
