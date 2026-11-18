/**
 * faces.js — Mapeo slot → valor de cada tipo de dado (datos puros).
 *
 * - Numéricos estándar: valores 1..N una sola vez; caras opuestas suman N+1.
 * - d10: valores 1–10 (el "10" es un 10 real, no un 0).
 * - Fate (dF): dos «+» (+1), dos «0» (en blanco) y dos «−» (−1); «+» opuesto a «−».
 * - d4: los valores se asignan a los VÉRTICES; se lee el vértice superior.
 *
 * También define el modelo de datos de apariencia por cara, preparado para
 * el futuro editor de caras (PNG por cara con escala/posición/rotación).
 */
import { DIE_TYPES } from './types.js';
import { getDieGeometry, oppositeSlot } from './geometry.js';

const valueCache = new Map();

/** Valores por slot (índice de cara, o de vértice en el d4). */
export function slotValues(type) {
  if (valueCache.has(type)) return valueCache.get(type);
  const geo = getDieGeometry(type);
  const n = geo.slots.length;
  let values;
  if (type === 'd4') {
    values = [1, 2, 3, 4];
  } else {
    values = new Array(n).fill(null);
    const pairs = type === 'dF' ? [[1, -1], [1, -1], [0, 0]] : null;
    let k = 0;
    for (let i = 0; i < n; i++) {
      if (values[i] !== null) continue;
      const o = oppositeSlot(geo, i);
      if (pairs) {
        [values[i], values[o]] = pairs[k++];
      } else {
        k++;
        // Alternar alto/bajo para repartir los valores por la superficie
        const lo = k, hi = n + 1 - k;
        if (k % 2) { values[i] = lo; values[o] = hi; } else { values[i] = hi; values[o] = lo; }
      }
    }
  }
  valueCache.set(type, values);
  return values;
}

/** Valores posibles (multiconjunto) de un tipo, en el orden del RNG. */
export function possibleValues(type) {
  if (type === 'dF') return [-1, 0, 1];
  const n = DIE_TYPES[type].sides;
  return Array.from({ length: n }, (_, i) => i + 1);
}

/** Primer slot que contiene un valor dado. */
export function slotForValue(type, value) {
  const i = slotValues(type).indexOf(value);
  if (i < 0) throw new Error(`Valor ${value} imposible en ${type}`);
  return i;
}

/** Valores de los vértices de cada cara del d4 (para dibujar sus 3 números). */
export function d4FaceVertexValues() {
  const geo = getDieGeometry('d4');
  const vals = slotValues('d4');
  return geo.faces.map((f) => f.map((vi) => vals[vi]));
}

/** Texto visible de un valor. */
export function displayValue(type, value) {
  if (type === 'dF') return value > 0 ? '+' : value < 0 ? '−' : '0';
  return String(value);
}

/** Etiqueta hablada (lector de pantalla). */
export function spokenValue(type, value) {
  if (type === 'dF') return value > 0 ? 'más' : value < 0 ? 'menos' : 'cero';
  return String(value);
}

/** 6 y 9 llevan marca para distinguirlos (dados de 8+ caras). */
export function needsUnderline(type, value) {
  return (value === 6 || value === 9) && DIE_TYPES[type].sides >= 8;
}

/**
 * Modelo de apariencia de una cara (listo para el editor de caras).
 * @typedef {Object} FaceSpec
 * @property {string|null} image     URL/dataURL de un PNG (null → número generado)
 * @property {number} scale          1 = encaja en el área útil de la cara
 * @property {number} offsetX        desplazamiento relativo (−0.5..0.5)
 * @property {number} offsetY
 * @property {number} rotation       grados
 * @property {'normal'|'exito'|'pifia'|'critico'} classification
 * @property {string} effect         efecto adicional (texto libre)
 */
export function defaultFaceSpec() {
  return { image: null, scale: 1, offsetX: 0, offsetY: 0, rotation: 0, classification: 'normal', effect: '' };
}
