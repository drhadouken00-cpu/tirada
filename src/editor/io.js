/**
 * editor/io.js — Exportar / importar sets personalizados como JSON (imágenes incrustadas).
 */
import { imageRefs, remapImages, normalizeSet } from './model.js';
import { blobToDataURL, dataURLToBlob } from './imageStore.js';

export const EXPORT_FORMAT = 'tirada-set';
export const EXPORT_VERSION = 1;

/** Set → objeto JSON autocontenido (imágenes 'idb:' como data URL). */
export async function exportSet(set, images) {
  const embedded = {};
  for (const id of imageRefs(set)) {
    const blob = await images.get(id);
    if (blob) embedded[id] = await blobToDataURL(blob);
  }
  const { id: _id, createdAt: _c, updatedAt: _u, ...rest } = set;
  return { format: EXPORT_FORMAT, version: EXPORT_VERSION, exportedAt: new Date().toISOString(), set: rest, images: embedded };
}

/** JSON exportado → set listo para guardar (imágenes guardadas de nuevo con ids nuevos). */
export async function importSet(json, images, { gameId } = {}) {
  const obj = typeof json === 'string' ? JSON.parse(json) : json;
  if (obj?.format !== EXPORT_FORMAT || !obj.set) throw new Error('El archivo no es un set exportado de Tirada.');
  const map = {};
  for (const [oldId, url] of Object.entries(obj.images || {})) map[oldId] = await images.put(dataURLToBlob(url), { imported: true });
  // Referencias 'idb:' sin imagen incrustada → se quitan (la cara muestra su número)
  for (const id of imageRefs(obj.set)) if (!(id in map)) map[id] = null;
  const set = normalizeSet(remapImages(obj.set, map));
  return { ...set, gameId: gameId ?? set.gameId ?? null };
}
