/**
 * system.js — Valores del panel «Sistema» de cada juego (datos puros).
 * Valores crudos: { [id]: valor, _on: { [idOpcional]: boolean } }
 * Valores efectivos (para el motor de reglas): las entradas opcionales
 * desactivadas valen null.
 */
export function defaultSystem(game) {
  const v = { _on: {} };
  for (const inp of game.system || []) {
    v[inp.id] = inp.default;
    if (inp.optional) v._on[inp.id] = inp.enabledByDefault !== false;
  }
  return v;
}

/** Fusiona valores guardados con los predeterminados (tolerante a cambios de config). */
export function normalizeSystem(game, saved) {
  const base = defaultSystem(game);
  if (!saved) return base;
  const out = { ...base, _on: { ...base._on, ...(saved._on || {}) } };
  for (const inp of game.system || []) if (saved[inp.id] !== undefined && saved[inp.id] !== null) out[inp.id] = saved[inp.id];
  return out;
}

export function effectiveParams(game, raw) {
  const out = {};
  for (const inp of game.system || []) {
    out[inp.id] = inp.optional && !raw?._on?.[inp.id] ? null : raw?.[inp.id] ?? inp.default;
  }
  return out;
}

/** Aplica los límites de cada entrada (p. ej. Hambre ≤ Reserva en V5). */
export function clampSystem(game, raw) {
  const out = { ...raw, _on: { ...(raw._on || {}) } };
  for (const inp of game.system || []) {
    const numericSelect = inp.type === 'select' && (inp.numeric || inp.options?.every((o) => typeof o.value === 'number'));
    if (inp.type === 'number' || inp.type === 'ladder' || numericSelect) {
      let v = Math.round(Number(out[inp.id]));
      if (!Number.isFinite(v)) v = inp.default;
      out[inp.id] = Math.max(inp.min ?? -Infinity, Math.min(inp.max ?? Infinity, v));
    }
  }
  if (game.id === 'v5' && out.hambre > out.reserva) out.hambre = out.reserva; // Hambre limitada a la reserva
  return game.clampHook ? game.clampHook(out) : out;
}
