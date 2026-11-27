/**
 * games.js — Configuración de juegos (datos, sin lógica).
 *
 * Cada juego define: tipos de dado permitidos, colores (con nombre), set
 * predeterminado (grupos), presets, `system` (entradas del panel «Sistema»
 * integrado en el tapete, persistidas por juego) y regla de interpretación.
 *
 * Tipos de entrada de `system`:
 *   number · ladder (escalera Fate con adjetivo) · select (options) · toggle
 *   `optional: true` → la entrada puede desactivarse (valor null).
 *   `affectsGroups: true` → al cambiar se recalculan los grupos con
 *   `groupsFromSystem(params, game)`; `systemFromGroups(groups)` sincroniza al revés.
 * Las reglas NO definidas por el PRD se marcan como `pending` — no se inventan.
 *
 * Assets (rutas relativas a public/, ver scripts/import_assets.py):
 *  - `logo`: logo del selector. Si falta o no carga → iniciales estilizadas.
 *  - `logoPlate`: logo de tinta oscura → placa clara sutil dentro de la caja del logo (misma ficha).
 *  - `faceImages`: PNG por valor ({v} = valor) para los tipos indicados.
 *  - colores con `bodyImage`: textura de material del cuerpo (p. ej. mármol).
 */
import { WOD_RULES, WOD_MODES, poolFor, willpowerMax, supernaturalFor, specialsFor } from '../wod.js';
import { WYRD, groupsFor as wyrdGroups } from '../wyrd.js';
const ALL = ['d4', 'd6', 'd8', 'd10', 'd12', 'd20', 'dF'];


// ------------------------------------------------------------------ El Réquiem · sistema de tiradas (documento de mesa v1.0)
// Motor compartido (src/wod.js) para Réquiem, Wraith: Ruido, Hombre Lobo: Cacería, Cazador y Veritas.
// Cada juego conserva su logo y el aspecto de sus dados. Capa sobrenatural: WOD_RULES.supernatural.
const T = { type: 'number', min: WOD_RULES.traitMin, max: WOD_RULES.traitMax };
const isMode = (...m) => (p) => m.includes(p.modo || 'normal');
export const WOD_SYSTEM = [
  { id: 'modo', label: 'Tirada', type: 'select', default: 'normal', affectsGroups: true, options: WOD_MODES },
  { id: 'entrada', label: 'Reserva', type: 'select', default: 'rasgos', affectsGroups: true, showIf: isMode('normal'),
    options: [{ value: 'rasgos', label: 'Atributo + Habilidad' }, { value: 'directa', label: 'Número directo' }] },
  { id: 'atributo', label: 'Atributo', ...T, default: 2, affectsGroups: true, showIf: (p) => isMode('normal')(p) && p.entrada !== 'directa' },
  { id: 'habilidad', label: 'Habilidad / Competencia', ...T, default: 2, affectsGroups: true, showIf: (p) => isMode('normal')(p) && p.entrada !== 'directa' },
  { id: 'reserva', label: 'Reserva básica', type: 'number', min: 0, max: WOD_RULES.directPoolMax, default: 4, affectsGroups: true,
    showIf: (p) => isMode('normal')(p) && p.entrada === 'directa' },
  { id: 'dificultad', label: 'Dificultad (resta dados)', type: 'select', numeric: true, default: 0,
    min: 0, max: WOD_RULES.difficulties.length - 1,
    affectsGroups: true, showIf: isMode('normal'),
    options: WOD_RULES.difficulties.map((d) => ({ value: d.value, label: d.label })) },
  { id: 'virtud', label: 'Virtud', type: 'select', default: WOD_RULES.virtues[0], showIf: isMode('virtud'),
    options: WOD_RULES.virtues.map((v) => ({ value: v, label: v })) },
  { id: 'nivelVirtud', label: 'Nivel', ...T, default: 2, affectsGroups: true, showIf: isMode('virtud') },
  { id: 'vicio', label: 'Vicio', type: 'select', default: WOD_RULES.vices[0], showIf: isMode('vicio'),
    options: WOD_RULES.vices.map((v) => ({ value: v, label: v })) },
  { id: 'nivelVicio', label: 'Nivel', ...T, default: 2, affectsGroups: true, showIf: isMode('vicio') },
  { id: 'destreza', label: 'Destreza', ...T, default: 2, showIf: isMode('iniciativa') },
  { id: 'astucia', label: 'Astucia', ...T, default: 2, showIf: isMode('iniciativa') },
  { id: 'controlVoluntad', label: 'Llevar Voluntad', type: 'toggle', default: false },
  { id: 'resolucion', label: 'Aplomo', ...T, default: 2, showIf: (p) => !!p.controlVoluntad },
  { id: 'compostura', label: 'Compostura', ...T, default: 2, showIf: (p) => !!p.controlVoluntad },
  { id: 'voluntad', label: 'Voluntad actual', type: 'number', min: 0, max: WOD_RULES.traitMax * 2, default: 4, showIf: (p) => !!p.controlVoluntad },
];
/** Entradas del panel para el rasgo sobrenatural (Hambre, Rabia, Obsesión, Estrés; en Réquiem, también rojos permanentes). */
function supernaturalInputs(sn) {
  const main = { id: sn.param, label: `${sn.label} (dados especiales)`, type: 'number', min: 0, max: sn.max, default: 0,
    affectsGroups: true, showIf: isMode('normal') };
  if (!sn.extraParam) return [main];
  return [main, {
    id: sn.extraParam, label: 'Dados rojos permanentes', type: 'number', min: 0, max: sn.extraMax ?? 4, default: 0,
    affectsGroups: true, showIf: isMode('normal'),
    hint: 'No se quitan al alimentarse. Rojos = mín(reserva, Hambre + permanentes).',
  }];
}
/** Configuración común de un juego con el Sistema Estándar. */
function wodGame(game) {
  const sn = supernaturalFor(game.id);
  const specialId = sn?.color;
  const normalIds = game.colors.map((c) => c.id).filter((id) => id !== specialId);
  // El rasgo va justo después de la Dificultad (sólo acciones normales)
  const system = sn ? WOD_SYSTEM.flatMap((i) => (i.id === 'dificultad' ? [i, ...supernaturalInputs(sn)] : [i])) : WOD_SYSTEM;
  return {
    dice: ['d10'],
    system,
    rule: { kind: 'wod' },
    supernatural: sn,
    presets: [],
    // Los dados del tapete siguen al panel: normales + (al final) los especiales del rasgo sobrenatural
    groupsFromSystem: (p, current = []) => {
      const pool = poolFor(p);
      const cur = current.find((g) => normalIds.includes(g.color))?.color;
      const color = cur || game.wodColor || normalIds[0];
      const k = specialsFor(p, pool, sn);
      const out = [];
      if (pool.dice - k > 0) out.push({ type: 'd10', count: pool.dice - k, color });
      if (k > 0) out.push({ type: 'd10', count: k, color: specialId });
      return out;
    },
    // Cambiar a mano el número de dados ajusta el panel (acción normal → reserva directa; especiales → rasgo)
    systemFromGroups: (groups, p = {}) => {
      const d10 = groups.filter((g) => g.type === 'd10');
      const n = d10.reduce((k, g) => k + g.count, 0);
      const mode = p.modo || 'normal';
      if (mode === 'virtud') return { nivelVirtud: Math.min(WOD_RULES.traitMax, n) };
      if (mode === 'vicio') return { nivelVicio: Math.min(WOD_RULES.traitMax, n) };
      if (mode === 'iniciativa') return {};
      const out = n === poolFor(p).dice ? {} : { entrada: 'directa', reserva: Math.min(WOD_RULES.directPoolMax, n + (Number(p.dificultad) || 0)) };
      if (sn) {
        const sc = d10.filter((g) => g.color === specialId).reduce((k, g) => k + g.count, 0);
        const expected = specialsFor({ ...p, ...out }, { mode: 'normal', dice: n }, sn);
        if (sc !== expected) {
          const extra = sn.extraParam ? Number((out[sn.extraParam] ?? p[sn.extraParam]) || 0) : 0;
          out[sn.param] = Math.min(sn.max, Math.max(0, sc - extra));
        }
      }
      return out;
    },
    // Voluntad actual ≤ Resolución + Compostura
    clampHook: (v) => { if (v.controlVoluntad) v.voluntad = Math.min(v.voluntad, willpowerMax(v.resolucion, v.compostura)); return v; },
    boardInfo: (p) => {
      const pool = poolFor(p);
      const heading = pool.mode === 'iniciativa' ? 'Iniciativa' : 'Reserva final';
      const lines = [pool.canRoll ? `${heading}: ${pool.formula}` : `Reserva final: ${pool.formula} → no se tira`];
      if (sn && pool.mode === 'normal' && pool.canRoll) {
        const k = specialsFor(p, pool, sn);
        const extra = sn.extraParam ? ` + permanentes ${Number(p[sn.extraParam]) || 0}` : '';
        lines.push(`${sn.label} ${Number(p[sn.param]) || 0}${extra} → ${k} de ${pool.dice} ${pool.dice === 1 ? 'dado' : 'dados'} ${k === 1 ? 'especial' : 'especiales'}`
          + (sn.assetsPending ? ' (assets pendientes)' : ''));
      }
      if (pool.mode === 'virtud') lines.push('≥1 éxito: recupera TODA la Voluntad');
      if (pool.mode === 'vicio') lines.push('cada éxito recupera 1 Voluntad');
      if (p.controlVoluntad) lines.push(`Voluntad ${p.voluntad} / ${willpowerMax(p.resolucion, p.compostura)}`);
      return lines;
    },
    boardNote: sn?.assetsPending ? `Dado de ${sn.label}: aspecto provisional (assets pendientes).` : null,
    ...game,
  };
}

export const GAMES = [
  {
    id: 'dnd',
    name: 'Dungeons & Dragons',
    initials: 'D&D',
    accent: '#b3212b',
    logo: 'assets/dnd/logo.webp',
    dice: ['d4', 'd6', 'd8', 'd10', 'd12', 'd20'],
    // Números PNG suministrados (rojo/dorado): 1–10 sueltos, 11–20 compuestos ya entregados.
    faceImages: { pattern: 'assets/dnd/faces/{v}.webp', types: ['d4', 'd6', 'd8', 'd10', 'd12', 'd20'] },
    colors: [{ id: 'negro' }, { id: 'blanco' }, { id: 'rojo' }, { id: 'azul' }, { id: 'verde' }, { id: 'violeta' }],
    defaultGroups: [{ type: 'd20', count: 1, color: 'negro' }],
    system: [
      { id: 'modificador', label: 'Modificador', type: 'number', min: -30, max: 30, default: 0, signed: true },
      { id: 'modo', label: 'Tirada', type: 'select', default: 'normal', affectsGroups: true,
        options: [{ value: 'normal', label: 'Normal' }, { value: 'ventaja', label: 'Ventaja' }, { value: 'desventaja', label: 'Desventaja' }] },
      { id: 'cd', label: 'CD', type: 'number', min: 1, max: 40, default: 15, optional: true, enabledByDefault: false },
    ],
    // Ventaja/desventaja necesitan 2d20: se ajustan los grupos automáticamente.
    groupsFromSystem: (p, groups) => {
      if (p.modo === 'normal') return null;
      const d20 = groups.filter((g) => g.type === 'd20').reduce((n, g) => n + g.count, 0);
      if (d20 >= 2) return null;
      const i = groups.findIndex((g) => g.type === 'd20');
      if (i >= 0) return groups.map((g, k) => (k === i ? { ...g, count: 2 } : g));
      return [...groups, { type: 'd20', count: 2, color: 'negro' }];
    },
    rule: { kind: 'sum', modifierParam: 'modificador', advantageParam: 'modo', dcParam: 'cd', naturalType: 'd20' },
    presets: [
      { id: '1d20', label: '1d20', groups: [{ type: 'd20', count: 1, color: 'negro' }], system: { modo: 'normal' } },
      { id: 'ventaja', label: 'Ventaja', groups: [{ type: 'd20', count: 2, color: 'negro' }], system: { modo: 'ventaja' } },
      { id: 'desventaja', label: 'Desventaja', groups: [{ type: 'd20', count: 2, color: 'negro' }], system: { modo: 'desventaja' } },
      { id: 'mixta', label: 'Mixta (ejemplo)', system: { modo: 'normal' }, groups: [
        { type: 'd6', count: 2, color: 'blanco' }, { type: 'd20', count: 1, color: 'negro' }, { type: 'd8', count: 2, color: 'rojo' }] },
    ],
  },
  {
    id: 'fate',
    name: 'Fate condensado',
    initials: 'F',
    accent: '#d9a441',
    logo: 'assets/fate/logo.webp',
    dice: ['dF'],
    colors: [{ id: 'blanco' }, { id: 'negro' }],
    defaultGroups: [{ type: 'dF', count: 4, color: 'blanco' }],
    system: [
      { id: 'habilidad', label: 'Habilidad', type: 'ladder', min: -4, max: 12, default: 2 },
      { id: 'bonus', label: 'Bonus (aspectos/proezas)', type: 'number', min: -10, max: 20, default: 0, signed: true,
        hint: '+2 por invocación' },
      { id: 'dificultad', label: 'Dificultad / Oposición', type: 'ladder', min: -4, max: 12, default: 2, optional: true, enabledByDefault: true },
    ],
    // Resultado = 4dF neto + habilidad + bonus. Blancos y negros cuentan igual.
    rule: { kind: 'fate', skillParam: 'habilidad', bonusParam: 'bonus', difficultyParam: 'dificultad' },
    presets: [
      { id: '4df', label: '4dF', groups: [{ type: 'dF', count: 4, color: 'blanco' }] },
      { id: '2b2n', label: '2 blancos + 2 negros', groups: [{ type: 'dF', count: 2, color: 'blanco' }, { type: 'dF', count: 2, color: 'negro' }] },
    ],
  },
  {
    id: 'bn',
    name: 'Blanco y negro',
    initials: 'B/N',
    accent: '#cfcfcf',
    logo: null,
    dice: ALL,
    colors: [{ id: 'blanco' }, { id: 'negro' }],
    defaultGroups: [{ type: 'd6', count: 2, color: 'blanco' }, { type: 'd6', count: 2, color: 'negro' }],
    system: [],
    // PRD: "significado configurable" → de momento sólo suma + desglose por color.
    rule: { kind: 'sum', note: 'Significado de cada color pendiente de configurar; se muestra la suma y el desglose por color.' },
    presets: [],
  },
  {
    id: 'v20',
    name: 'Vampiro 20 aniversario',
    initials: 'V20',
    accent: '#2f6a4e',
    logo: 'assets/v20/logo.webp',
    dice: ['d10'],
    // Números rojos PNG 1–10 (el 10 es un único archivo) sobre mármol verde (dado.png).
    faceImages: { pattern: 'assets/v20/faces/{v}.webp', types: ['d10'] },
    colors: [{ id: 'marmolVerde', bodyImage: 'assets/v20/body-marble.webp',
      // Legibilidad: placa oscura suave + halo claro detrás de los números (el PNG no se altera)
      legibility: { plate: 'rgba(8,18,12,0.55)', glow: 'rgba(255,236,214,0.8)', glowBlur: 0.045, marbleFade: 0.25 } }],
    defaultGroups: [{ type: 'd10', count: 5, color: 'marmolVerde' }],
    system: [
      { id: 'dificultad', label: 'Dificultad', type: 'number', min: 2, max: 10, default: 6 },
      { id: 'unosAnulan', label: 'Los 1 anulan éxitos', type: 'toggle', default: true },
      { id: 'fracasos', label: 'Fracaso con 1 y sin éxitos', type: 'toggle', default: true },
    ],
    // Efecto del 1 configurable desde el panel: cada 1 anula un éxito; fracaso si no hay éxitos y sale algún 1.
    rule: {
      kind: 'pool', thresholdParam: 'dificultad', botchFaces: [1],
      onesCancel: true, botchWhenNoSuccess: true,
      toggleParams: { onesCancel: 'unosAnulan', botchWhenNoSuccess: 'fracasos' },
      labels: { success: 'éxito', botch: 'uno' },
      note: 'Efecto del 1 (anula éxitos / fracaso) configurable en el panel «Sistema» del tapete.',
    },
    presets: [],
  },
  {
    id: 'v5',
    name: 'Vampiro 5ª edición',
    initials: 'V5',
    accent: '#8e1b22',
    logo: 'assets/v5/logo.webp',   // título oficial ancho
    dice: ['d10'],
    // Reglas oficiales de V5 (confirmado por el usuario). Dados normales (negros o blancos,
    // configurable) y dados de Hambre (rojos). Símbolos provisionales dibujados por cara
    // (vacío 1–5, ankh 6–9, crítico 10; Hambre: calavera en 1, crítico de Hambre en 10),
    // sustituibles por PNG del usuario.
    colors: [
      // Texturas suministradas por el usuario; símbolos claros sobre negro y negros sobre rojo
      { id: 'negro', name: 'Normal negro', body: '#141416', ink: '#efe6d6', bodyImage: 'assets/v5/body-negro.webp' },
      { id: 'blanco', name: 'Normal blanco', ink: '#111111' },  // opción alternativa (sin textura)
      { id: 'rojo', name: 'Hambre', body: '#7d0d14', ink: '#0b0b0b', bodyImage: 'assets/v5/body-rojo.webp' },
    ],
    faceSymbols: {
      normal: { 6: 'ankh', 7: 'ankh', 8: 'ankh', 9: 'ankh', 10: 'crit' },
      rojo: { 1: 'skull', 6: 'ankh', 7: 'ankh', 8: 'ankh', 9: 'ankh', 10: 'hungerCrit' },
      // PNG oficiales por color de dado (scripts/import_assets.py, lote v5_raw3). Prioridad:
      // imagesByColor[color][símbolo] → images[símbolo] → dibujo vectorial provisional.
      imagesByColor: {
        negro: { ankh: 'assets/v5/symbols/exito-blanco.webp', crit: 'assets/v5/symbols/critico-blanco.webp' },
        blanco: { ankh: 'assets/v5/symbols/exito-negro.webp', crit: 'assets/v5/symbols/critico-negro.webp' },
        rojo: {
          skull: 'assets/v5/symbols/pifia-hambre.webp',        // 1: fallo bestial
          ankh: 'assets/v5/symbols/exito-hambre.webp',         // 6–9
          hungerCrit: 'assets/v5/symbols/critico-hambre.webp', // 10: crítico de Hambre
        },
      },
      // Ajustes de dibujo por color y símbolo (no deforman: escala uniforme + halo del canal alfa).
      // Ankh negro de Hambre: ~18 % mayor y halo claro fino para que destaque sobre el rojo.
      styleByColor: {
        rojo: { ankh: { scale: 1.18, glow: 'rgba(255, 226, 205, 0.6)', glowBlur: 0.012 } },
      },
      images: {},
    },
    defaultGroups: [{ type: 'd10', count: 4, color: 'negro' }, { type: 'd10', count: 1, color: 'rojo' }],
    system: [
      { id: 'reserva', label: 'Reserva', type: 'number', min: 1, max: 20, default: 5, affectsGroups: true },
      { id: 'hambre', label: 'Hambre', type: 'number', min: 0, max: 5, default: 1, affectsGroups: true },
      { id: 'dificultad', label: 'Dificultad (éxitos)', type: 'number', min: 1, max: 15, default: 1 },
      { id: 'colorNormal', label: 'Dados normales', type: 'select', default: 'negro', affectsGroups: true,
        options: [{ value: 'negro', label: 'Negros' }, { value: 'blanco', label: 'Blancos' }] },
    ],
    // normales = reserva − hambre, Hambre = min(hambre, reserva)
    groupsFromSystem: (p) => {
      const reserva = Math.max(1, p.reserva | 0);
      const hambre = Math.max(0, Math.min(p.hambre | 0, 5, reserva));
      const out = [];
      if (reserva - hambre > 0) out.push({ type: 'd10', count: reserva - hambre, color: p.colorNormal || 'negro' });
      if (hambre > 0) out.push({ type: 'd10', count: hambre, color: 'rojo' });
      return out;
    },
    systemFromGroups: (groups) => {
      const d10 = groups.filter((g) => g.type === 'd10');
      const hambre = d10.filter((g) => g.color === 'rojo').reduce((n, g) => n + g.count, 0);
      const reserva = d10.reduce((n, g) => n + g.count, 0);
      return { reserva: Math.max(1, reserva), hambre: Math.min(hambre, 5) };
    },
    rule: { kind: 'v5', hungerColor: 'rojo', difficultyParam: 'dificultad' },
    presets: [
      { id: 'rouse', label: 'Chequeo de Despertar', groups: [{ type: 'd10', count: 1, color: 'negro' }], lockSystem: true,
        rule: { kind: 'rouse', threshold: 6 } },
    ],
  },
  wodGame({
    id: 'hl',
    name: 'Hombre Lobo: Cacería',
    initials: 'HL',
    accent: '#7a5a2a',
    logo: 'assets/hl/logo.webp',
    // Dado de granito oscuro con símbolos blancos (lote hl_raw); único color: el blanco no contrastaría
    colors: [
      { id: 'negro', name: 'Granito', body: '#2b2b2c', ink: '#f6f4f0', bodyImage: 'assets/hl/body-granito.webp' },
      // Dado de Rabia (capa sobrenatural): lo pone el rasgo «Rabia» del panel
      { id: 'rabia', base: 'rojo', name: 'Rabia', body: '#1a0605', ink: '#ffffff', bodyImage: 'assets/hl/body-rabia.webp' },
    ],
    defaultGroups: [{ type: 'd10', count: 4, color: 'negro' }],
    // Caras según el Sistema Estándar: 1 pifia, 2–7 lisas, 8–9 éxito, 10 crítico
    faceSymbols: {
      normal: { 1: 'skull', 8: 'ankh', 9: 'ankh', 10: 'crit' },
      imagesByColor: {
        negro: {
          skull: 'assets/hl/symbols/pifia-blanco.webp',    // ojo con púas
          ankh: 'assets/hl/symbols/exito-blanco.webp',     // cabeza de lobo
          crit: 'assets/hl/symbols/critico-blanco.webp',   // lobo de tres cabezas
        },
        // Dado de Rabia (activo: capa sobrenatural)
        rabia: {
          skull: 'assets/hl/symbols/rabia-pifia.webp',     // 1: ojo en espiral
          ankh: 'assets/hl/symbols/rabia-exito.webp',      // 8–9: zarpazos
          crit: 'assets/hl/symbols/rabia-critico.webp',    // 10: sigilo lunar
        },
      },
      rabia: { 1: 'skull', 8: 'ankh', 9: 'ankh', 10: 'crit' },
      images: {},
    },
  }),
  wodGame({
    id: 'requiem',
    name: 'Vampiro: el Réquiem',
    initials: 'VR',
    accent: '#5a0f14',
    logo: 'assets/requiem/logo.webp',   // fondo negro convertido en alfa
    // Dado normal con el aspecto del negro de V5 (mismos archivos: textura aclarada + símbolos blancos).
    colors: [
      { id: 'negro', name: 'Negro', body: '#141416', ink: '#efe6d6', bodyImage: 'assets/v5/body-negro.webp' },
      // Dado de Hambre (capa sobrenatural): lo pone el rasgo «Hambre» del panel
      { id: 'rojo', name: 'Hambre', body: '#7d0d14', ink: '#0b0b0b', bodyImage: 'assets/v5/body-rojo.webp' },
    ],
    defaultGroups: [{ type: 'd10', count: 4, color: 'negro' }],
    // Caras según el Sistema Estándar: 8–9 éxito (ankh), 10 éxito crítico; 1–7 lisas (sin calavera)
    faceSymbols: {
      normal: { 8: 'ankh', 9: 'ankh', 10: 'crit' },
      // Dado de Hambre (rojo de V5 con umbrales del Réquiem): 1 calavera, 2–7 lisas,
      // 8–9 ankh negro (agrandado + halo), 10 fauces.
      rojo: { 1: 'skull', 8: 'ankh', 9: 'ankh', 10: 'hungerCrit' },
      imagesByColor: {
        negro: { ankh: 'assets/v5/symbols/exito-blanco.webp', crit: 'assets/v5/symbols/critico-blanco.webp' },
        rojo: {
          skull: 'assets/v5/symbols/pifia-hambre.webp',
          ankh: 'assets/v5/symbols/exito-hambre.webp',
          hungerCrit: 'assets/v5/symbols/critico-hambre.webp',
        },
      },
      styleByColor: { rojo: { ankh: { scale: 1.18, glow: 'rgba(255, 226, 205, 0.6)', glowBlur: 0.012 } } },
      images: {},
    },
  }),
  wodGame({
    id: 'cazador',
    name: 'Cazador: Quemar después de leer',
    initials: 'CQ',
    accent: '#8a8a8a',
    logo: 'assets/cazador/logo.webp',   // logo nuevo, letras claras
    // Lote cz_raw: dado normal de granito crema con símbolos dorados (contorno oscuro) y dado de
    // Estrés de metal amarillo oxidado con símbolos negros.
    colors: [
      { id: 'granito', base: 'blanco', name: 'Granito', body: '#b9a891', ink: '#2a1c08', bodyImage: 'assets/cazador/body-normal.webp' },
      // Dado de Estrés (capa sobrenatural): lo pone el rasgo «Estrés» del panel
      { id: 'estres', base: 'rojo', name: 'Estrés', body: '#c08a1c', ink: '#111111', bodyImage: 'assets/cazador/body-estres.webp' },
    ],
    defaultGroups: [{ type: 'd10', count: 4, color: 'granito' }],
    // Caras: 1 pifia, 2–7 lisas, 8–9 éxito, 10 crítico (iguales en ambos dados)
    faceSymbols: {
      normal: { 1: 'skull', 8: 'ankh', 9: 'ankh', 10: 'crit' },
      estres: { 1: 'skull', 8: 'ankh', 9: 'ankh', 10: 'crit' },
      imagesByColor: {
        granito: {
          skull: 'assets/cazador/symbols/pifia-oro.webp',     // calavera dorada
          ankh: 'assets/cazador/symbols/exito-oro.webp',      // diana dorada
          crit: 'assets/cazador/symbols/critico-oro.webp',    // diana con impactos de bala
        },
        estres: {
          skull: 'assets/cazador/symbols/estres-pifia.webp',   // exclamación agrietada
          ankh: 'assets/cazador/symbols/estres-exito.webp',    // diana agrietada
          crit: 'assets/cazador/symbols/estres-critico.webp',  // puño con grietas de rayo
        },
      },
      images: {},
    },
  }),
  wodGame({
    id: 'wraith',
    name: 'Wraith: Ruido',
    initials: 'W',
    accent: '#3b8a5a',
    logo: 'assets/wraith/logo.webp',
    // Lote wr_raw: dado normal de mármol humo verde/negro con símbolos blancos y dado de Catarsis
    // (humo negro/blanco, símbolos dorados) para la Obsesión.
    colors: [
      { id: 'ruido', base: 'verde', name: 'Ruido', body: '#0e1a16', ink: '#f4f4f4', bodyImage: 'assets/wraith/body-normal.webp' },
      // Dado de Catarsis (capa sobrenatural): lo pone el rasgo «Obsesión» del panel
      { id: 'catarsis', base: 'negro', name: 'Catarsis', body: '#151515', ink: '#e8c060', bodyImage: 'assets/wraith/body-catarsis.webp' },
    ],
    defaultGroups: [{ type: 'd10', count: 4, color: 'ruido' }],
    // Caras: 1 pifia, 2–7 lisas, 8–9 éxito, 10 crítico (iguales en ambos dados)
    faceSymbols: {
      normal: { 1: 'skull', 8: 'ankh', 9: 'ankh', 10: 'crit' },
      catarsis: { 1: 'skull', 8: 'ankh', 9: 'ankh', 10: 'crit' },
      imagesByColor: {
        ruido: {
          skull: 'assets/wraith/symbols/pifia-blanco.webp',    // espiral
          ankh: 'assets/wraith/symbols/exito-blanco.webp',     // marcas de conteo goteando
          crit: 'assets/wraith/symbols/critico-blanco.webp',   // sigilo circular con conteo
        },
        catarsis: {
          skull: 'assets/wraith/symbols/catarsis-pifia.webp',  // espiral dorada salpicada
          ankh: 'assets/wraith/symbols/catarsis-exito.webp',   // conteo dorado
          crit: 'assets/wraith/symbols/catarsis-critico.webp', // dientes dorados
        },
      },
      images: {},
    },
  }),
  // Veritas: MISMO Sistema Estándar WoD (src/wod.js) que Réquiem/Wraith/Cazador/Hombre Lobo,
  // SIN capa sobrenatural ni segundo color: un único d10 (mármol blanco-azul con marco plateado).
  wodGame({
    id: 'veritas',
    name: 'Veritas',
    initials: 'Ve',
    accent: '#1f4fa8',
    logo: null,
    colors: [
      // Fondo por cara: cometa de la red «wrapper del dado.png» enderezada (scripts/veritas_tile.py),
      // alternando 2 cometas distintas. Números 1–10 azul profundo con canto plateado.
      { id: 'veritas', base: 'blanco', name: 'Veritas', body: '#dfe3ea', ink: '#14306e',
        faceTiles: ['assets/veritas/kite-a.webp', 'assets/veritas/kite-b.webp'],
        numberStyle: { fill: '#163a8c', edge: '#dfe5ee', edgeWidth: 0.075, shadow: 'rgba(8, 16, 40, 0.55)', weight: 800 } },
    ],
    defaultGroups: [{ type: 'd10', count: 4, color: 'veritas' }],
    // Dos sets integrados (sólo aspecto; mismo color, mismas reglas WoD, sin rasgo), elegidos en el
    // selector «Set» y persistidos por juego:
    //  - «Números» (predeterminado): 1–10 en todas las caras.
    //  - «Símbolos»: 1 pifia, 8–9 éxito, 10 crítico; 2–7 lisas (igual que los demás dados WoD).
    variants: [
      { id: 'numeros', name: 'Números' },
      { id: 'simbolos', name: 'Símbolos', look: {
        faceSymbols: {
          normal: { 1: 'skull', 8: 'ankh', 9: 'ankh', 10: 'crit' },
          imagesByColor: {
            veritas: {
              skull: 'assets/veritas/symbols/pifia.webp',     // círculo azul roto
              ankh: 'assets/veritas/symbols/exito.webp',      // visto en anillo
              crit: 'assets/veritas/symbols/critico.webp',    // ojo con estrella
            },
          },
          // El marco plateado de la cometa ocupa el borde: símbolos algo mayores para igualar el
          // tamaño visible de los demás dados WoD (el ojo es ancho → un poco más)
          styleByColor: { veritas: { skull: { scale: 1.3 }, ankh: { scale: 1.3 }, crit: { scale: 1.4 } } },
          images: {},
        },
      } },
    ],
  }),
  {
    id: 'wyrd',
    name: 'Wyrd',
    initials: 'Wy',
    accent: '#6b3fa3',
    logo: 'assets/wyrd/logo.webp',
    // Lanzador de Wyrd (src/wyrd.js): sólo dF, dos grupos fijos (Blanco máx. 6 · Negro/magia máx. 4).
    dice: ['dF'],
    // Mismos dF blanco y negro que Fate (aspecto idéntico, sin arte propio)
    colors: [{ id: 'blanco' }, { id: 'negro' }],
    wyrd: WYRD,
    defaultGroups: wyrdGroups(WYRD.defaults),
    system: [],
    rule: { kind: 'wyrd' },
    presets: [],
  },
];

export function getGame(id) {
  return GAMES.find((g) => g.id === id) || GAMES[0];
}
