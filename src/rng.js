/**
 * rng.js — Generador aleatorio justo basado en crypto.getRandomValues.
 *
 * El RESULTADO de cada dado se decide aquí, ANTES de simular la física.
 * La física y el render sólo "escenifican" el valor ya decidido, de modo que
 * la calidad gráfica, la fricción, el rebote, etc. nunca alteran las
 * probabilidades.
 */

const cryptoObj = globalThis.crypto;
if (!cryptoObj || typeof cryptoObj.getRandomValues !== 'function') {
  throw new Error('Tirada necesita crypto.getRandomValues (navegador moderno o Node ≥ 19).');
}

const buf = new Uint32Array(1);
const UINT32_RANGE = 0x100000000; // 2^32

/** Entero uniforme de 32 bits. */
function uint32() {
  cryptoObj.getRandomValues(buf);
  return buf[0];
}

/**
 * Entero uniforme en [0, n) sin sesgo de módulo (muestreo por rechazo).
 * @param {number} n  entero ≥ 1
 */
export function randomBelow(n) {
  if (!Number.isInteger(n) || n < 1 || n > UINT32_RANGE) throw new RangeError(`n inválido: ${n}`);
  const limit = UINT32_RANGE - (UINT32_RANGE % n); // múltiplo exacto de n
  let x;
  do { x = uint32(); } while (x >= limit);
  return x % n;
}

/** Entero uniforme en [min, max] (ambos incluidos). */
export function randomInt(min, max) {
  return min + randomBelow(max - min + 1);
}

/** Elige un elemento uniforme de un array. */
export function pick(arr) {
  return arr[randomBelow(arr.length)];
}

/** Flotante en [0, 1) — SÓLO para cosmética (posiciones iniciales del lanzamiento). */
export function randomFloat() {
  return uint32() / UINT32_RANGE;
}
