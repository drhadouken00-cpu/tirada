/**
 * editor/upload.js — Procesa un archivo subido en el navegador: valida (formato, peso,
 * dimensiones, transparencia/damero falso), reduce a un tamaño razonable y lo guarda en
 * IndexedDB. Devuelve la referencia 'idb:…' + errores/advertencias para la interfaz.
 */
import { validateMeta, analyzePixels, pixelWarnings, OUTPUT_MAX } from './validate.js';

async function decode(file) {
  if (globalThis.createImageBitmap && file.type !== 'image/svg+xml') {
    try { return await createImageBitmap(file); } catch { /* sigue con <img> */ }
  }
  const url = URL.createObjectURL(file);
  try {
    return await new Promise((res, rej) => { const i = new Image(); i.onload = () => res(i); i.onerror = () => rej(new Error('No se pudo leer la imagen')); i.src = url; });
  } finally { setTimeout(() => URL.revokeObjectURL(url), 1000); }
}

const toBlob = (canvas, type, q) => new Promise((res) => canvas.toBlob(res, type, q));

/**
 * @param {File} file
 * @param {'face'|'body'|'logo'} kind
 * @param {ReturnType<import('./imageStore.js').createImageStore>} images
 * @returns {Promise<{ok:boolean, id?:string, errors:string[], warnings:string[], width?:number, height?:number}>}
 */
export async function processUpload(file, kind, images) {
  const pre = validateMeta({ type: file.type, size: file.size }, kind);
  if (!pre.ok) return pre;
  let img;
  try { img = await decode(file); } catch (e) { return { ok: false, errors: ['El archivo no es una imagen válida o está dañado.'], warnings: [] }; }
  const width = img.naturalWidth || img.width, height = img.naturalHeight || img.height;
  const meta = validateMeta({ type: file.type, size: file.size, width, height }, kind);
  if (!meta.ok) return meta;
  // Análisis de píxeles sobre una copia reducida (rápido)
  const A = 256, k = Math.min(1, A / Math.max(width, height));
  const aw = Math.max(1, Math.round(width * k)), ah = Math.max(1, Math.round(height * k));
  const ac = document.createElement('canvas'); ac.width = aw; ac.height = ah;
  const actx = ac.getContext('2d', { willReadFrequently: true });
  actx.drawImage(img, 0, 0, aw, ah);
  const analysis = analyzePixels(actx.getImageData(0, 0, aw, ah).data, aw, ah);
  const warnings = [...meta.warnings, ...pixelWarnings(analysis, kind)];
  // Salida: cara/logo PNG (conserva alfa) ≤ 512/640 px; cuerpo JPG cuadrado ≤ 1024 px
  const max = OUTPUT_MAX[kind];
  let sx = 0, sy = 0, sw = width, sh = height;
  if (kind === 'body') { const side = Math.min(width, height); sx = (width - side) / 2; sy = (height - side) / 2; sw = sh = side; }
  const s = Math.min(1, max / Math.max(sw, sh));
  const out = document.createElement('canvas');
  out.width = Math.max(1, Math.round(sw * s)); out.height = Math.max(1, Math.round(sh * s));
  const octx = out.getContext('2d');
  octx.imageSmoothingQuality = 'high';
  octx.drawImage(img, sx, sy, sw, sh, 0, 0, out.width, out.height);
  const blob = kind === 'body' ? await toBlob(out, 'image/jpeg', 0.9) : await toBlob(out, 'image/png');
  const id = await images.put(blob, { kind, name: file.name, width: out.width, height: out.height, original: { width, height, size: file.size } });
  return { ok: true, id, errors: [], warnings, width, height, analysis };
}
