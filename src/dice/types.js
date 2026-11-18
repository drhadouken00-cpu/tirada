/**
 * types.js — Catálogo de tipos de dado soportados.
 * `reading`: cómo se lee el resultado.
 *   - 'face'   → cuenta la cara que mira hacia arriba (d6, d8, d10, d12, d20, Fate).
 *   - 'vertex' → cuenta el vértice que apunta hacia arriba (d4 clásico).
 */
/** Escala global de los dados (hito 2: +25 % para mejorar la lectura; 20 dados siguen cabiendo). */
export const DIE_SCALE = 1.25;

const BASE = {
  d4:  { id: 'd4',  label: 'd4',  sides: 4,  reading: 'vertex', radius: 0.95 },
  d6:  { id: 'd6',  label: 'd6',  sides: 6,  reading: 'face',   radius: 0.80 },
  d8:  { id: 'd8',  label: 'd8',  sides: 8,  reading: 'face',   radius: 0.85 },
  d10: { id: 'd10', label: 'd10', sides: 10, reading: 'face',   radius: 0.85 },
  d12: { id: 'd12', label: 'd12', sides: 12, reading: 'face',   radius: 0.88 },
  d20: { id: 'd20', label: 'd20', sides: 20, reading: 'face',   radius: 0.92 },
  dF:  { id: 'dF',  label: 'dF', longLabel: 'dado Fate', sides: 6, reading: 'face', radius: 0.80, fate: true },
};

export const DIE_TYPES = Object.fromEntries(
  Object.entries(BASE).map(([k, v]) => [k, { ...v, radius: v.radius * DIE_SCALE }]),
);

export const DIE_TYPE_IDS = Object.keys(DIE_TYPES);
