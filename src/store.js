/**
 * store.js — Persistencia local (localStorage) de preferencias, historial y sets.
 * Todo se queda en el dispositivo (privacidad por defecto). Versión de esquema
 * en la clave para poder migrar en el futuro.
 */
const PREFIX = 'tirada.v1.';

/** Almacenamiento en memoria (tests / navegadores sin localStorage). */
export function memoryStorage() {
  const m = new Map();
  return {
    getItem: (k) => (m.has(k) ? m.get(k) : null),
    setItem: (k, v) => m.set(k, String(v)),
    removeItem: (k) => m.delete(k),
  };
}

export const DEFAULT_PREFS = {
  gameId: 'dnd',
  soundOn: true,
  volume: 0.7,
  quality: 'alta',            // 'alta' | 'reducida'
  qualityUser: false,         // true → la eligió el usuario en Ajustes (la adaptativa no la toca)
  qualityAuto: false,         // true → se redujo automáticamente por rendimiento pobre
  reducedMotion: null,        // null → seguir prefers-reduced-motion del sistema
  maxDice: 20,
  historyLimit: 50,
  physics: { force: 6, angle: 0, friction: 0.35, restitution: 0.35, torque: 6 },
  activeSetByGame: {},        // gameId → setId (o null = predeterminado)
  systemByGame: {},           // gameId → valores del panel «Sistema»
  variantByGame: {},          // gameId → set integrado (variante de aspecto)
  countsByGame: {},           // gameId → recuentos por color (lanzador de Wyrd)
};

const uid = () => Date.now().toString(36) + Math.random().toString(36).slice(2, 8);

export function createStore(storage) {
  const st = storage || safeLocalStorage() || memoryStorage();
  const read = (k, fallback) => {
    try {
      const raw = st.getItem(PREFIX + k);
      return raw == null ? fallback : JSON.parse(raw);
    } catch { return fallback; }
  };
  const write = (k, v) => {
    try { st.setItem(PREFIX + k, JSON.stringify(v)); } catch (e) { console.warn('No se pudo guardar', k, e); }
  };

  return {
    // ------------------------------------------------ preferencias
    getPrefs() {
      const p = read('prefs', {});
      return { ...DEFAULT_PREFS, ...p, physics: { ...DEFAULT_PREFS.physics, ...(p.physics || {}) } };
    },
    setPrefs(patch) {
      const next = { ...this.getPrefs(), ...patch };
      write('prefs', next);
      return next;
    },

    // ------------------------------------------------ historial
    getHistory() { return read('history', []); },
    addHistory(entry) {
      const limit = this.getPrefs().historyLimit || 50;
      const e = { id: uid(), ts: Date.now(), ...entry };
      const list = [e, ...this.getHistory()].slice(0, limit);
      write('history', list);
      return e;
    },
    clearHistory() { write('history', []); },
    searchHistory(q) {
      const list = this.getHistory();
      const needle = norm(q || '');
      if (!needle) return list;
      return list.filter((e) => norm([
        e.gameName, e.setName, e.composition, e.result?.headline, e.result?.headlineLabel,
        e.dice?.map((d) => `${d.type} ${d.colorName} ${d.display}`).join(' '),
        new Date(e.ts).toLocaleString('es-ES'),
      ].join(' ')).includes(needle));
    },

    // ------------------------------------------------ sets personalizados
    listSets(gameId) {
      const all = read('sets', []);
      return gameId ? all.filter((s) => !s.gameId || s.gameId === gameId) : all;
    },
    getSet(id) { return read('sets', []).find((s) => s.id === id) || null; },
    saveSet(set) {
      const all = read('sets', []);
      const s = { ...set, id: set.id || uid(), updatedAt: Date.now() };
      const i = all.findIndex((x) => x.id === s.id);
      if (i >= 0) all[i] = s; else all.push({ createdAt: Date.now(), ...s });
      write('sets', all);
      return s;
    },
    duplicateSet(id) {
      const s = this.getSet(id);
      if (!s) return null;
      const { id: _drop, ...rest } = s;
      return this.saveSet({ ...structuredClone(rest), name: `${s.name} (copia)` });
    },
    deleteSet(id) { write('sets', read('sets', []).filter((s) => s.id !== id)); },
  };
}

function safeLocalStorage() {
  try {
    const ls = globalThis.localStorage;
    if (!ls) return null;
    ls.setItem('__t', '1'); ls.removeItem('__t');
    return ls;
  } catch { return null; }
}

function norm(s) {
  return String(s).toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '');
}
