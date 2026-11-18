/**
 * appearance.js — Resuelve la apariencia visual de un dado:
 *   paleta global → color del juego → imágenes por cara del juego → overrides del set.
 *
 * Los overrides del set (`set.appearance[type].faces[value]`) son el punto de
 * entrada del futuro editor de caras: PNG del usuario, escala, posición,
 * rotación y clasificación por cara.
 */
import { resolveColor } from './data/colors.js';
import { possibleValues } from './dice/faces.js';

/**
 * @param {object} game
 * @param {{type:string, color:string}} die
 * @param {object|null} set
 */
export function appearanceFor(game, die, set = null) {
  const c = resolveColor(game, die.color);
  const faces = {};
  const fi = game?.faceImages;
  if (fi && fi.types.includes(die.type) && (!fi.colors || fi.colors.includes(die.color))) {
    for (const v of possibleValues(die.type)) faces[v] = { image: fi.pattern.replace('{v}', v), scale: 1 };
  }
  // Símbolos vectoriales provisionales por cara (p. ej. V5); valores sin símbolo → cara lisa
  const fs = game?.faceSymbols;
  if (fs && die.type === 'd10') {
    const map = fs[die.color] || fs.normal || {};
    for (const v of possibleValues(die.type)) {
      const symbol = map[v] || 'blank';
      const img = fs.imagesByColor?.[die.color]?.[symbol] ?? fs.images?.[symbol];
      const style = img ? fs.styleByColor?.[die.color]?.[symbol] : null;
      faces[v] = { ...(faces[v] || {}), symbol, ...(img ? { image: img } : {}), ...(style || {}) };
    }
  }
  const ov = set?.appearance?.[die.type];
  if (ov?.faces) for (const [v, spec] of Object.entries(ov.faces)) faces[v] = { ...(faces[v] || {}), ...spec };
  return {
    colorId: die.color,
    body: ov?.body || c.body,
    ink: ov?.ink || c.ink,
    pattern: c.pattern || 'solid',
    vein: c.vein || null,
    bodyImage: ov?.bodyImage ?? c.bodyImage ?? null,
    faceTiles: c.faceTiles || null,      // fondo completo por cara (p. ej. cometa de Veritas)
    numberStyle: c.numberStyle || null,  // estilo de los números generados
    legibility: c.legibility || null, // placa/halo detrás de los PNG (no altera el PNG)
    faces,
  };
}

/**
 * Variantes de aspecto integradas de un juego (p. ej. Veritas: «Números» / «Símbolos»).
 * Sólo cambian el ASPECTO (faceSymbols / faceImages); color, reglas y valores no cambian.
 */
export function variantFor(game, variantId) {
  const vs = game?.variants;
  if (!vs?.length) return null;
  return vs.find((v) => v.id === variantId) || vs[0];
}
/** Juego con el aspecto de la variante aplicado (para appearanceFor). */
export function lookGame(game, variantId) {
  const v = variantFor(game, variantId);
  if (!v?.look) return game;
  return { ...game, ...v.look };
}
