/**
 * editor/imageStore.js — Imágenes del editor (caras, cuerpo, logo) como Blobs en IndexedDB.
 * Los sets (localStorage) sólo guardan referencias 'idb:<id>'; así los sets siguen siendo
 * pequeños y las imágenes no agotan la cuota de localStorage.
 * Backend en memoria para tests / navegadores sin IndexedDB.
 */
const DB = 'tirada-images', STORE = 'images';
const uid = () => Date.now().toString(36) + Math.random().toString(36).slice(2, 10);

export function memoryBackend() {
  const m = new Map();
  return {
    put: async (id, rec) => { m.set(id, rec); },
    get: async (id) => m.get(id) || null,
    del: async (id) => { m.delete(id); },
    keys: async () => [...m.keys()],
  };
}

export function idbBackend(indexedDB = globalThis.indexedDB) {
  if (!indexedDB) return null;
  let dbp = null;
  const db = () => (dbp ||= new Promise((res, rej) => {
    const r = indexedDB.open(DB, 1);
    r.onupgradeneeded = () => r.result.createObjectStore(STORE);
    r.onsuccess = () => res(r.result);
    r.onerror = () => rej(r.error);
  }));
  const tx = async (mode, fn) => {
    const d = await db();
    return new Promise((res, rej) => {
      const t = d.transaction(STORE, mode);
      const req = fn(t.objectStore(STORE));
      t.oncomplete = () => res(req?.result ?? null);
      t.onerror = () => rej(t.error);
    });
  };
  return {
    put: (id, rec) => tx('readwrite', (s) => s.put(rec, id)),
    get: (id) => tx('readonly', (s) => s.get(id)),
    del: (id) => tx('readwrite', (s) => s.delete(id)),
    keys: () => tx('readonly', (s) => s.getAllKeys()),
  };
}

export function createImageStore(backend = idbBackend() || memoryBackend()) {
  const urls = new Map();
  return {
    /** Guarda un Blob y devuelve su referencia 'idb:…'. */
    async put(blob, meta = {}) {
      const id = `idb:${uid()}`;
      await backend.put(id, { blob, type: blob.type, size: blob.size, ...meta, savedAt: Date.now() });
      return id;
    },
    async get(id) { return (await backend.get(id))?.blob || null; },
    async meta(id) { const r = await backend.get(id); if (!r) return null; const { blob: _b, ...m } = r; return m; },
    async delete(id) { await backend.del(id); const u = urls.get(id); if (u) { URL.revokeObjectURL?.(u); urls.delete(id); } },
    keys: () => backend.keys(),
    /** URL utilizable por <img> / canvas (blob: URL cacheada). */
    async url(id) {
      if (urls.has(id)) return urls.get(id);
      const b = await this.get(id);
      if (!b) return null;
      const u = URL.createObjectURL(b);
      urls.set(id, u);
      return u;
    },
    /** Borra imágenes que ya no usa ningún set (ni el borrador abierto). */
    async gc(usedIds) {
      const used = new Set(usedIds);
      const removed = [];
      for (const k of await backend.keys()) if (!used.has(k)) { await this.delete(k); removed.push(k); }
      return removed;
    },
  };
}

// ------------------------------------------------------------------ exportar / importar (JSON)
export async function blobToDataURL(blob) {
  const buf = new Uint8Array(await blob.arrayBuffer());
  let bin = '';
  for (let i = 0; i < buf.length; i += 0x8000) bin += String.fromCharCode(...buf.subarray(i, i + 0x8000));
  return `data:${blob.type || 'application/octet-stream'};base64,${btoa(bin)}`;
}
export function dataURLToBlob(url) {
  const m = /^data:([^;,]*)(;base64)?,(.*)$/s.exec(url || '');
  if (!m) throw new Error('Imagen incrustada no válida');
  const bin = m[2] ? atob(m[3]) : decodeURIComponent(m[3]);
  const bytes = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
  return new Blob([bytes], { type: m[1] || 'application/octet-stream' });
}
