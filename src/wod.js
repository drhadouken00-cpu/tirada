/**
 * wod.js — Sistema compartido de El Réquiem (documento de mesa v1.0, 27/11/2026).
 *
 * Motor compartido por Vampiro: el Réquiem, Wraith: Ruido, Hombre Lobo (Cacería) y Cazador
 * (y Veritas, que usa las mismas tiradas). Sólo mecánica pura (sin DOM): reservas, dificultad,
 * decisión de valores con el RNG, recuento, pifia, Voluntad, Virtud/Vicio e Iniciativa.
 * La presentación está en rules.js.
 *
 * Fuente: «Manual de sistema y ficha de personaje — El Réquiem», cap. 05 (tiradas, dificultad,
 * pifias y dados rojos), cap. 07 (Voluntad, Virtud/Vicio) y cap. 08 (Hambre y rojos permanentes).
 * Las constantes ajustables están en WOD_RULES. Lo que el documento no cierra se marca en
 * WOD_RULES.assumptions y no sustituye un acuerdo de mesa.
 */
import { randomBelow } from './rng.js';

export const WOD_RULES = {
  version: '1.0',
  source: 'El Réquiem — documento de sistema 27/11/2026',
  die: 'd10',
  traitMin: 0,
  traitMax: 5,               // escala de rasgos 0–5
  directPoolMax: 20,         // «reserva directa» del panel
  successFaces: [8, 9, 10],  // cap. 05: 8, 9 o 10 = un éxito por dado
  critFaces: [10],           // el 10 sigue teniendo símbolo propio; cuenta como un éxito, no dos
  explodeFaces: [],          // el documento no repite los 10; un 10 es un éxito y nada más
  maxChain: 50,              // salvaguarda por si se reactivan explosiones
  botch: { enabled: true, face: 1, provisional: false }, // cap. 05: 0 éxitos + algún 1 = pifia; el 1 no cancela éxitos
  difficulties: [            // cap. 05: la dificultad RESTA dados (0–5); el umbral 8–10 no cambia
    { value: 0, label: '0 — no resta', short: 'no resta' },
    { value: 1, label: '1 (−1 dado)', short: '−1 dado' },
    { value: 2, label: '2 (−2 dados)', short: '−2 dados' },
    { value: 3, label: '3 (−3 dados)', short: '−3 dados' },
    { value: 4, label: '4 (−4 dados)', short: '−4 dados' },
    { value: 5, label: '5 (−5 dados)', short: '−5 dados' },
  ],
  willpower: {
    // El documento no detalla cuántos dados se repiten; sí dice (cap. 05, referencia V5)
    // que los dados de Hambre no se pueden repetir con Voluntad. Se conserva el tope de 3
    // dados normales fallidos, una vez por tirada (asunción; ver assumptions).
    rerollMax: 3,
    cost: 1,
    oncePerRoll: true,
    rerollExplodes: false,
    modes: ['normal'],
  },
  virtueRecover: 'all',      // cap. 07: ≥1 éxito en Virtud (con sacrificio real) → toda la Voluntad
  viceRecover: 1,            // cap. 07: cada éxito en Vicio recupera 1 Voluntad
  initiative: { dice: 1, explodes: false }, // 1d10 + Destreza + Astucia; la iniciativa de mesa sigue pendiente de cierre
  virtues: ['Caridad', 'Esperanza', 'Fe', 'Fortaleza', 'Justicia', 'Prudencia', 'Templanza'],
  vices: ['Avaricia', 'Envidia', 'Gula', 'Ira', 'Lujuria', 'Pereza', 'Soberbia'],
  zeroPoolMessage: 'El personaje no puede lograr razonablemente la acción bajo estas condiciones. '
    + 'Debe mejorar las circunstancias, conseguir ayuda, utilizar otro enfoque, emplear una capacidad especial o abandonar el intento.',
  chanceDie: {
    // El documento no dice qué ocurre si la reserva queda en 0 o menos. Se aplica la regla
    // oficial de Crónicas de las Tinieblas: un d10, sólo el 10 es éxito, un 1 es pifia.
    enabled: true,
    successFaces: [10],
    botchFace: 1,
    assumption: 'Dado de azar (Crónicas de las Tinieblas): la reserva ha quedado en 0 o menos. '
      + 'Se tira un único d10; sólo el 10 es éxito y un 1 es pifia. Esta regla no figura en el documento de mesa.',
  },
  assumptions: [
    'Dado de azar cuando la reserva final es ≤ 0 (regla oficial de Crónicas de las Tinieblas; no está en el documento).',
    'Voluntad en una tirada: repetir hasta 3 dados normales fallidos, una vez por tirada. El documento solo confirma que los dados de Hambre no se repiten con Voluntad.',
    'Críticos conflictivos / consecuencias de dobles dieces bajo el umbral 8–10: el documento los deja pendientes. Un 10 en dado especial se señala, sin cambiar el resultado de Éxito.',
  ],
  /**
   * Capa sobrenatural por juego.
   *  - Sólo en acciones normales (no Virtud/Vicio/Iniciativa), como en V5 / cap. 05.
   *  - Dados especiales = mín(reserva final, rasgo [+ extras]). Sustituyen dados ordinarios.
   *  - En Réquiem, rojos = mín(reserva, Hambre + rojos permanentes), cap. 08.
   *  - La Voluntad NO puede repetir dados especiales.
   *  - 0 éxitos y algún 1 en un dado especial → fallo bestial / de impulso (cap. 05 lo confirma para el 1 rojo).
   *  - ≥1 éxito y algún 10 en un dado especial → se señala; las consecuencias exactas siguen pendientes.
   */
  supernatural: {
    requiem: { param: 'hambre', extraParam: 'rojosPermanentes', extraMax: 4, combinedMax: 9,
      label: 'Hambre', force: 'la Bestia', max: 5, color: 'rojo',
      dirty: '10 en dado rojo', fail: 'Fallo bestial' },
    hl: { param: 'rabia', label: 'Rabia', force: 'la Rabia', max: 5, color: 'rabia',
      dirty: '10 en dado de Rabia', fail: 'Fallo de Rabia' },
    wraith: { param: 'obsesion', label: 'Obsesión', force: 'la Obsesión', max: 10, color: 'catarsis',
      dirty: '10 en dado de Obsesión', fail: 'Fallo de Obsesión' },
    cazador: { param: 'estres', label: 'Estrés', force: 'el Estrés', max: 5, color: 'estres',
      dirty: '10 en dado de Estrés', fail: 'Fallo de Estrés' },
  },
};

export const WOD_MODES = [
  { value: 'normal', label: 'Acción normal' },
  { value: 'virtud', label: 'Virtud' },
  { value: 'vicio', label: 'Vicio' },
  { value: 'iniciativa', label: 'Iniciativa' },
];

const R = WOD_RULES;
const clampInt = (v, lo, hi) => Math.max(lo, Math.min(hi, Math.round(Number(v) || 0)));
const trait = (v) => clampInt(v, R.traitMin, R.traitMax);

export function difficultyLabel(n) {
  return R.difficulties.find((d) => d.value === Number(n))?.label ?? `Dificultad ${n}`;
}
export const isSuccess = (v, chance = false) => (chance ? R.chanceDie.successFaces : R.successFaces).includes(v);
export const isCrit = (v) => R.critFaces.includes(v);
export const explodes = (v) => R.explodeFaces.includes(v);
export const rollsExplode = (mode) => {
  if (mode === 'iniciativa') return !!R.initiative.explodes;
  return R.explodeFaces.length > 0;
};

/** cap. 05: Reserva final = Reserva básica − Dificultad (puede quedar en 0 o menos). */
export function finalPool(base, difficulty) {
  return Math.round(Number(base) || 0) - Math.round(Number(difficulty) || 0);
}

/**
 * Reserva a tirar según el modo del panel.
 * @returns {{mode, dice:number, base:number, difficulty:number, bonus:number, canRoll:boolean, chance?:boolean, raw?:number, formula:string, trait?:string}}
 */
export function poolFor(p = {}) {
  const mode = p.modo || 'normal';
  if (mode === 'virtud' || mode === 'vicio') {
    const level = trait(mode === 'virtud' ? p.nivelVirtud : p.nivelVicio);
    const name = (mode === 'virtud' ? p.virtud : p.vicio) || (mode === 'virtud' ? R.virtues[0] : R.vices[0]);
    return { mode, base: level, difficulty: 0, dice: level, bonus: 0, canRoll: level > 0, trait: name,
      formula: `${name} ${level} → ${level} ${level === 1 ? 'dado' : 'dados'}` };
  }
  if (mode === 'iniciativa') {
    const dex = trait(p.destreza), wits = trait(p.astucia);
    return { mode, base: R.initiative.dice, difficulty: 0, dice: R.initiative.dice, bonus: dex + wits, canRoll: true,
      formula: `1d10 + Destreza ${dex} + Astucia ${wits}` };
  }
  const direct = p.entrada === 'directa';
  const a = trait(p.atributo), s = trait(p.habilidad);
  const base = direct ? clampInt(p.reserva, 0, R.directPoolMax) : a + s;
  const difficulty = clampInt(p.dificultad, 0, R.difficulties.length - 1);
  const raw = finalPool(base, difficulty);
  const chance = raw <= 0 && R.chanceDie.enabled;
  const dice = chance ? 1 : Math.max(0, raw);
  const baseTxt = direct ? `reserva ${base}` : `${a} + ${s} = ${base}`;
  const resultTxt = chance
    ? `${raw} → dado de azar`
    : `${raw} ${raw === 1 ? 'dado' : 'dados'}`;
  return { mode: 'normal', base, difficulty, dice, bonus: 0, canRoll: dice > 0, chance, raw,
    formula: `${baseTxt} − dificultad ${difficulty} = ${resultTxt}` };
}

export const rollD10 = () => randomBelow(10) + 1;

/** Cadena de un dado (primer valor + repeticiones si hay explosiones activas). */
export function chainFrom(first, roll = rollD10, explode = rollsExplode('normal')) {
  const chain = [first];
  while (explode && explodes(chain[chain.length - 1]) && chain.length < R.maxChain) chain.push(roll());
  return chain;
}

/**
 * Decide TODOS los valores de una tirada (incluidas las repeticiones) antes de animar.
 * @param {number} n  dados
 * @param {{roll?:Function, explode?:boolean, fixed?:number[][]}} [o]  fixed = cadenas ya decididas (reproducir)
 * @returns {{chain:number[]}[]}
 */
export function decideDice(n, { roll = rollD10, explode = rollsExplode('normal'), fixed = null } = {}) {
  if (fixed) return fixed.map((c) => ({ chain: [...c] }));
  return Array.from({ length: Math.max(0, n) }, () => ({ chain: chainFrom(roll(), roll, explode) }));
}

/** Éxitos de una cadena. En dado de azar sólo cuenta el 10. */
export const chainSuccesses = (chain, chance = false) => chain.filter((v) => isSuccess(v, chance)).length;

/**
 * Recuento de una tirada de éxitos (acción normal, Virtud, Vicio).
 * outcome: 'exito' | 'especial' (fallo de la capa sobrenatural) | 'pifia' | 'fallo'; dirty = 10 en dado especial.
 */
export function countSuccesses(dice) {
  let successes = 0, crits = 0, ones = 0, explosions = 0, specialCrits = 0, specialOnes = 0, special = 0;
  for (const d of dice) {
    const chance = !!d.chance;
    successes += chainSuccesses(d.chain, chance);
    crits += d.chain.filter((v) => isCrit(v) && isSuccess(v, chance)).length;
    explosions += d.chain.length - 1;
    if (d.chain[0] === R.botch.face) ones++;
    if (d.special) {
      special++;
      specialCrits += d.chain.filter((v) => isCrit(v) && isSuccess(v, chance)).length;
      if (d.chain[0] === R.botch.face) specialOnes++;
    }
  }
  const dirty = successes > 0 && specialCrits > 0;
  const specialFail = successes === 0 && specialOnes > 0;
  const botch = !specialFail && R.botch.enabled && successes === 0 && ones > 0;
  const outcome = successes > 0 ? 'exito' : specialFail ? 'especial' : botch ? 'pifia' : 'fallo';
  return { successes, crits, ones, explosions, botch, special, specialCrits, specialOnes, dirty, specialFail, outcome };
}

// ------------------------------------------------------------------ Capa sobrenatural
/** Configuración de la capa sobrenatural de un juego (o null). */
export const supernaturalFor = (gameId) => R.supernatural[gameId] || null;

/** Rasgo efectivo de dados especiales: Hambre, o Hambre + rojos permanentes en Réquiem. */
export function specialStat(params = {}, sn) {
  if (!sn) return 0;
  const main = clampInt(params[sn.param], 0, sn.max);
  const extra = sn.extraParam ? clampInt(params[sn.extraParam], 0, sn.extraMax ?? 4) : 0;
  return main + extra;
}

/** Nº de dados especiales: rasgo (0–max) limitado a la reserva final. */
export function specialCount(stat, poolDice, max = R.traitMax) {
  return Math.min(clampInt(stat, 0, max), Math.max(0, poolDice));
}

/** Dados especiales a colocar en una reserva, según parámetros y juego. */
export function specialsFor(params, pool, sn) {
  if (!sn || pool?.mode !== 'normal') return 0;
  return specialCount(specialStat(params, sn), pool.dice, sn.combinedMax ?? sn.max);
}

/** Texto de cadena, p. ej. «10 → 10 → 8». */
export const chainText = (chain) => chain.join(' → ');

// ------------------------------------------------------------------ Voluntad
/** Dados NORMALES fallidos (primer valor sin éxito) aún no repetidos con Voluntad (los especiales nunca). */
export function willpowerCandidates(dice) {
  return dice.map((d, i) => ({ d, i }))
    .filter(({ d }) => !d.special && !d.willpower && !isSuccess(d.chain[0], !!d.chance))
    .map(({ i }) => i);
}
/** Selección automática: los fallos más bajos (hasta 3). */
export function autoPickWillpower(dice, max = R.willpower.rerollMax) {
  return willpowerCandidates(dice).sort((a, b) => dice[a].chain[0] - dice[b].chain[0] || a - b).slice(0, max);
}
/** ¿Se puede gastar Voluntad en esta tirada? */
export function canSpendWillpower(state, tracker = null) {
  if (!R.willpower.modes.includes(state.mode)) return { ok: false, reason: 'La Voluntad sólo repite dados de acciones normales.' };
  if (R.willpower.oncePerRoll && state.willpowerUsed) return { ok: false, reason: 'Ya se gastó Voluntad en esta tirada.' };
  if (tracker && tracker.current < R.willpower.cost) return { ok: false, reason: 'Sin Voluntad: no puede recurrir a este esfuerzo hasta recuperar puntos.' };
  if (!willpowerCandidates(state.dice).length) return { ok: false, reason: 'No hay dados fallidos que repetir.' };
  return { ok: true };
}
/**
 * Repite con Voluntad los dados indicados (máx. 3, sólo fallidos, una vez por tirada).
 * Los valores nuevos los decide el RNG aquí, antes de animar. Un dado de azar sigue siendo de azar.
 */
export function applyWillpower(state, indices, { roll = rollD10, fixed = null } = {}) {
  const uniq = [...new Set(indices)];
  if (R.willpower.oncePerRoll && state.willpowerUsed) throw new Error('Voluntad ya gastada en esta tirada');
  if (!uniq.length) throw new Error('Elige al menos un dado');
  if (uniq.length > R.willpower.rerollMax) throw new Error(`Como máximo ${R.willpower.rerollMax} dados`);
  const cand = new Set(willpowerCandidates(state.dice));
  for (const i of uniq) if (!cand.has(i)) throw new Error(`El dado ${i + 1} no es un dado normal fallido`);
  const dice = state.dice.map((d) => ({ ...d, chain: [...d.chain] }));
  uniq.forEach((i, k) => {
    const explode = R.willpower.rerollExplodes && !dice[i].chance;
    const chain = fixed ? [...fixed[k]] : chainFrom(roll(), roll, explode);
    dice[i] = { ...dice[i], chain, willpower: { from: dice[i].chain[0] } };
  });
  return { ...state, dice, willpowerUsed: true, willpowerIndices: uniq };
}

// ------------------------------------------------------------------ Virtud / Vicio / Iniciativa
/** cap. 07: Voluntad tras Virtud/Vicio (tracker opcional: {current, max}). */
export function recoverWillpower(mode, successes, tracker = null) {
  if (successes < 1 || (mode !== 'virtud' && mode !== 'vicio')) return { recovered: 0, text: null, tracker };
  if (mode === 'virtud') {
    const text = 'Recupera TODA la Voluntad';
    if (!tracker) return { recovered: 'all', text, tracker };
    return { recovered: tracker.max - tracker.current, text, tracker: { ...tracker, current: tracker.max } };
  }
  const gained = successes * R.viceRecover;
  const text = gained === 1 ? 'Recupera 1 punto de Voluntad' : `Recupera ${gained} puntos de Voluntad`;
  if (!tracker) return { recovered: gained, text, tracker };
  const next = Math.min(tracker.max, tracker.current + gained);
  return { recovered: next - tracker.current, text, tracker: { ...tracker, current: next } };
}
/** Iniciativa = 1d10 + Destreza + Astucia. */
export function initiativeTotal(d10, destreza, astucia) {
  return d10 + trait(destreza) + trait(astucia);
}
/** cap. 07: Fuerza de Voluntad = Aplomo + Compostura (el id de ficha sigue siendo resolucion). */
export const willpowerMax = (resolucion, compostura) => trait(resolucion) + trait(compostura);

/**
 * Estado completo de una tirada WoD (lo que se guarda en el historial).
 * @returns {{mode, pool, dice:{chain:number[], willpower?:object, chance?:boolean, special?:boolean}[], willpowerUsed:boolean}}
 */
export function planWodState(params, { roll = rollD10, fixed = null, supernatural = null } = {}) {
  const pool = poolFor(params);
  if (!pool.canRoll) return { mode: pool.mode, pool, dice: [], willpowerUsed: false, noRoll: true };
  const explode = rollsExplode(pool.mode) && !pool.chance;
  const dice = decideDice(pool.dice, { roll, explode, fixed });
  if (pool.chance) dice.forEach((d) => { d.chance = true; });
  const state = { mode: pool.mode, pool, dice, willpowerUsed: false };
  // Capa sobrenatural: los ÚLTIMOS k dados (mismo orden que los grupos del tapete) son especiales
  if (supernatural && pool.mode === 'normal') {
    const stat = specialStat(params, supernatural);
    const k = specialCount(stat, dice.length, supernatural.combinedMax ?? supernatural.max);
    dice.forEach((d, i) => { if (i >= dice.length - k) d.special = true; });
    state.supernatural = { ...supernatural, stat, count: k };
  }
  return state;
}

/**
 * Oleadas de animación: oleada 0 = primer valor de cada dado; oleada k = k-ésima repetición
 * de los dados cuya cadena es más larga. Devuelve [{die, step, value}] por oleada.
 */
export function wavesFor(dice, indices = null) {
  const list = indices || dice.map((_, i) => i);
  const waves = [];
  for (const i of list) dice[i].chain.forEach((v, k) => { (waves[k] ||= []).push({ die: i, step: k, value: v }); });
  return waves;
}
