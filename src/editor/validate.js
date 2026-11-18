/**
 * editor/validate.js — Validación de imágenes subidas al editor (PRD §7), sin DOM.
 * Errores bloquean la subida; advertencias se muestran pero se permite continuar.
 */
export const MAX_BYTES = 10 * 1024 * 1024;   // 10 MB
export const ACCEPT = {
  face: ['image/png', 'image/webp', 'image/jpeg'],
  body: ['image/png', 'image/jpeg', 'image/webp'],
  logo: ['image/png', 'image/webp', 'image/jpeg', 'image/svg+xml'],
};
export const DIMS = { min: 32, max: 8192, lowRes: { face: 128, body: 256, logo: 96 } };
export const OUTPUT_MAX = { face: 512, body: 1024, logo: 640 };

const mb = (n) => `${(n / 1024 / 1024).toFixed(1)} MB`;

/**
 * Comprobaciones por metadatos (formato, tamaño, dimensiones).
 * @param {{type:string, size:number, width?:number, height?:number, name?:string}} file
 * @param {'face'|'body'|'logo'} kind
 */
export function validateMeta(file, kind = 'face') {
  const errors = [], warnings = [];
  const type = (file.type || '').toLowerCase();
  if (!ACCEPT[kind].includes(type)) errors.push(`Formato no admitido (${type || 'desconocido'}). Usa PNG${kind === 'face' ? ' (recomendado, con transparencia)' : ', JPG o WebP'}.`);
  if (file.size > MAX_BYTES) errors.push(`El archivo pesa ${mb(file.size)}: máximo 10 MB.`);
  if (file.size === 0) errors.push('El archivo está vacío.');
  if (file.width != null && file.height != null) {
    const { width: w, height: h } = file;
    if (w < DIMS.min || h < DIMS.min) errors.push(`Imagen demasiado pequeña (${w}×${h}); mínimo ${DIMS.min}×${DIMS.min} px.`);
    else if (w > DIMS.max || h > DIMS.max) errors.push(`Imagen demasiado grande (${w}×${h}); máximo ${DIMS.max} px por lado.`);
    else {
      if (Math.max(w, h) < DIMS.lowRes[kind]) warnings.push(`Resolución baja (${w}×${h}): puede verse borrosa en el dado.`);
      const ar = Math.max(w, h) / Math.min(w, h);
      if (kind === 'body' && ar > 1.05) warnings.push(`La textura no es cuadrada (${w}×${h}): se usará un recorte cuadrado (sin estirar).`);
      if (kind === 'face' && ar > 2.5) warnings.push(`Imagen muy alargada (${w}×${h}): quedará pequeña en la cara.`);
    }
  }
  if (kind === 'face' && type === 'image/jpeg') warnings.push('JPG no tiene transparencia: el fondo de la imagen tapará el cuerpo del dado.');
  return { ok: errors.length === 0, errors, warnings };
}

/**
 * Análisis de píxeles RGBA (transparencia, fondo opaco, damero falso).
 * @param {Uint8ClampedArray|Uint8Array} data  RGBA
 */
export function analyzePixels(data, w, h) {
  const n = w * h;
  let transparent = 0;
  for (let i = 3; i < data.length; i += 4) if (data[i] < 250) transparent++;
  // Banda del borde (≈4 % del lado)
  const band = Math.max(1, Math.round(Math.min(w, h) * 0.04));
  const border = [];
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    if (x >= band && x < w - band && y >= band && y < h - band) continue;
    border.push(((y * w) + x) * 4);
  }
  let opaqueB = 0, neutralB = 0;
  const lum = [];
  for (const i of border) {
    if (data[i + 3] >= 250) opaqueB++;
    const r = data[i], g = data[i + 1], b = data[i + 2];
    if (data[i + 3] >= 250 && Math.max(r, g, b) - Math.min(r, g, b) < 14) { neutralB++; lum.push((r + g + b) / 3); }
  }
  const hasTransparency = transparent / n > 0.01;
  const opaqueBorder = opaqueB / border.length > 0.98;
  // Damero falso: borde opaco, neutro y con DOS tonos claros bien separados y alternados
  let checkerboard = false;
  if (opaqueBorder && neutralB / border.length > 0.9 && lum.length > 16) {
    const sorted = [...lum].sort((a, b) => a - b);
    const lo = sorted[Math.floor(sorted.length * 0.2)], hi = sorted[Math.floor(sorted.length * 0.8)];
    const mid = (lo + hi) / 2;
    const fracLo = lum.filter((v) => v < mid).length / lum.length;
    let switches = 0;
    const row = [];
    for (let x = 0; x < w; x++) { const i = x * 4; row.push((data[i] + data[i + 1] + data[i + 2]) / 3 < mid); }
    for (let x = 1; x < w; x++) if (row[x] !== row[x - 1]) switches++;
    checkerboard = hi - lo > 12 && lo > 90 && fracLo > 0.2 && fracLo < 0.8 && switches >= 4;
  }
  return { hasTransparency, opaqueBorder, checkerboard, transparentFraction: transparent / n };
}

/** Advertencias en español a partir del análisis de píxeles. */
export function pixelWarnings(a, kind = 'face') {
  const out = [];
  if (kind === 'body') return out;   // la textura del cuerpo es opaca por diseño
  if (a.checkerboard) out.push('Parece un damero de «transparencia» FALSO (cuadros grises dibujados): se verá en el dado. Exporta el PNG con transparencia real.');
  else if (!a.hasTransparency && kind === 'face') out.push('La imagen no tiene transparencia: su fondo tapará el cuerpo del dado.');
  else if (a.opaqueBorder && kind === 'face') out.push('El borde de la imagen es opaco: puede verse un recuadro alrededor del símbolo.');
  return out;
}
