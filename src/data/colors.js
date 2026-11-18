/**
 * colors.js — Paleta global de colores de dado. Cada color tiene NOMBRE
 * (accesibilidad: nunca se identifica un dado sólo por el color).
 *  body: color del cuerpo · ink: color de números/símbolos
 *  pattern: 'solid' | 'marble' (textura procedimental provisional;
 *           se sustituirá por la textura de material suministrada)
 */
export const COLORS = {
  blanco:   { id: 'blanco',   name: 'Blanco',   body: '#f1eee6', ink: '#16161a', pattern: 'solid' },
  negro:    { id: 'negro',    name: 'Negro',    body: '#1d1d22', ink: '#f4f4f4', pattern: 'solid' },
  rojo:     { id: 'rojo',     name: 'Rojo',     body: '#b3212b', ink: '#ffffff', pattern: 'solid' },
  azul:     { id: 'azul',     name: 'Azul',     body: '#1f4fa8', ink: '#ffffff', pattern: 'solid' },
  verde:    { id: 'verde',    name: 'Verde',    body: '#2c7a4b', ink: '#ffffff', pattern: 'solid' },
  violeta:  { id: 'violeta',  name: 'Violeta',  body: '#6b3fa3', ink: '#ffffff', pattern: 'solid' },
  amarillo: { id: 'amarillo', name: 'Amarillo', body: '#e8b923', ink: '#16161a', pattern: 'solid' },
  marmolVerde: { id: 'marmolVerde', name: 'Mármol verde', body: '#2f6a4e', vein: '#9fd3b6', ink: '#c4161c', pattern: 'marble' },
  negroMarmolado: { id: 'negroMarmolado', name: 'Negro marmolado', body: '#17171b', vein: '#e9e9e9', ink: '#d0202a', pattern: 'marble' },
};

/**
 * Resuelve un color de juego: id de la paleta + overrides opcionales del juego
 * (p. ej. Hombre Lobo: negro con símbolos rojos).
 */
export function resolveColor(game, colorId) {
  const local = game?.colors?.find((c) => c.id === colorId) || {};
  const base = COLORS[local.base || colorId] || COLORS.blanco;
  return { ...base, ...local, id: colorId, name: local.name || base.name };
}

export function colorName(game, colorId) {
  return resolveColor(game, colorId).name;
}
