/**
 * assets.js — Carga genérica de imágenes (PNG/JPG/WebP) con caché.
 *
 * Hook de assets: cualquier textura que use una imagen se dibuja primero con
 * el contenido generado y se redibuja cuando la imagen termina de cargar.
 * Un asset inexistente (404) NO rompe nada: se mantiene el contenido generado.
 * Las rutas son relativas a `public/` (p. ej. 'assets/dnd/faces/7.webp').
 */
const cache = new Map();
export const assetEvents = new EventTarget();

/**
 * Los assets integrados se sirven en WebP (APK ligero). Rutas antiguas guardadas en sets/historial
 * ('assets/…/x.png' o '.jpg') se redirigen a su versión .webp.
 */
export function builtinPath(path) {
  return typeof path === 'string' && /^\/?assets\/.+\.(png|jpe?g)$/i.test(path) ? path.replace(/\.(png|jpe?g)$/i, '.webp') : path;
}

/** Resuelve una ruta de assets respetando la base de Vite. */
export function assetUrl(path) {
  if (!path || /^(data:|blob:|https?:)/.test(path)) return path;
  const base = (import.meta.env?.BASE_URL || '/').replace(/\/$/, '');
  return `${base}/${builtinPath(path).replace(/^\//, '')}`;
}

/**
 * Resolución de rutas especiales: 'idb:<id>' = imagen del editor de caras guardada en IndexedDB
 * (main.js registra el resolutor que la convierte en una URL blob:).
 */
let resolver = null;
export function setAssetResolver(fn) { resolver = fn; }

/** @returns {Promise<HTMLImageElement|null>} */
export function loadImage(path) {
  if (!path) return Promise.resolve(null);
  if (cache.has(path)) return cache.get(path);
  const p = (path.startsWith('idb:') ? Promise.resolve(resolver ? resolver(path) : null) : Promise.resolve(assetUrl(path)))
    .catch(() => null)
    .then((src) => new Promise((resolve) => {
      if (!src) { resolve(null); return; }
      const img = new Image();
      img.decoding = 'async';
      img.onload = () => resolve(img);
      img.onerror = () => resolve(null);
      img.src = src;
    }));
  cache.set(path, p);
  return p;
}

/** Imagen ya cargada (síncrono) o null. */
const loaded = new Map();
const requested = new Map();
export function getLoadedImage(path) { return loaded.get(path) || null; }

/**
 * Pide la carga de una imagen. El evento 'loaded' se emite UNA sola vez por
 * ruta (llamar varias veces es seguro y no provoca bucles de repintado).
 */
export function preload(path) {
  if (!path) return Promise.resolve(null);
  if (requested.has(path)) return requested.get(path);
  const p = loadImage(path).then((img) => {
    if (img) {
      loaded.set(path, img);
      assetEvents.dispatchEvent(new CustomEvent('loaded', { detail: path }));
    } else {
      console.warn('Asset no disponible (se usa el contenido generado):', path);
    }
    return img;
  });
  requested.set(path, p);
  return p;
}

/**
 * Dibuja una imagen ajustada (contain) dentro de una caja centrada en (cx,cy)
 * de tamaño `box`, conservando proporción y transparencia.
 * @param {CanvasRenderingContext2D} ctx
 * @param {{scale?:number, offsetX?:number, offsetY?:number, rotation?:number}} t
 */
export function drawImageContain(ctx, img, cx, cy, box, t = {}) {
  const ar = img.naturalWidth / img.naturalHeight || 1;
  const s = box * (t.scale ?? 1);
  const w = ar >= 1 ? s : s * ar;
  const h = ar >= 1 ? s / ar : s;
  ctx.save();
  ctx.translate(cx + (t.offsetX || 0) * box, cy + (t.offsetY || 0) * box);
  ctx.rotate(((t.rotation || 0) * Math.PI) / 180);
  ctx.drawImage(img, -w / 2, -h / 2, w, h);
  ctx.restore();
}
