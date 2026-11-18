/**
 * wod.js — «MUNDO DE TINIEBLAS — SISTEMA ESTÁNDAR v0.1» (reglas caseras del usuario, PROVISIONALES).
 *
 * Motor compartido por Vampiro: el Réquiem, Wraith: Ruido, Hombre Lobo (Caza) y Cazador.
 * Sólo mecánica pura (sin DOM): reservas, dificultad, decisión de valores con el RNG
 * (incluidas las repeticiones de los 10, ANTES de cualquier animación), recuento,
 * pifia, Voluntad, Virtud/Vicio e Iniciativa. La presentación está en rules.js.
 *
 * ►► Todas las constantes ajustables están en WOD_RULES (un único sitio). ◄◄
 * Capa sobrenatural (tipo V5, aprobada por el usuario): WOD_RULES.supernatural[juego] define el
 * rasgo (Hambre, Rabia, Obsesión, Estrés), su máximo y su dado especial. Rasgo = cuántos dados
 * de la reserva FINAL son especiales (si rasgo ≥ reserva, todos).
 */
import { randomBelow } from './rng.js';

export const WOD_RULES = {
  version: 'v0.1',
  die: 'd10',
  traitMin: 0,
  traitMax: 5,               // escala de rasgos 0–5 (§2)
  directPoolMax: 20,         // «reserva directa» del panel
  successFaces: [8, 9, 10],  // §9: sólo 8, 9 y 10 son éxito
  critFaces: [10],           // §9: 10 = éxito crítico
  explodeFaces: [10],        // §10: el 10 cuenta y se vuelve a tirar (encadenable)
  maxChain: 50,              // salvaguarda técnica (probabilidad despreciable: 10⁻⁵⁰)
  botch: { enabled: true, face: 1, provisional: true }, // §12: 0 éxitos + algún 1 = Pifia (propuesta)
  difficulties: [            // §8: la dificultad RESTA dados; el objetivo no cambia
    { value: 0, label: 'Normal' },
    { value: 1, label: 'Complicada' },
    { value: 2, label: 'Difícil' },
    { value: 3, label: 'Muy difícil' },
    { value: 4, label: 'Improbable' },
    { value: 5, label: 'Casi imposible' },
  ],
  willpower: {
    rerollMax: 3,            // §19: repetir hasta 3 dados normales fallidos
    cost: 1,
    oncePerRoll: true,
    rerollExplodes: true,    // el dado repetido es una tirada normal: su 10 también se repite (§29)
    modes: ['normal'],       // sólo acciones normales (no Virtud/Vicio/Iniciativa)
  },
  virtueRecover: 'all',      // §22: ≥1 éxito → recupera TODA la Voluntad
  viceRecover: 1,            // §21: ≥1 éxito → recupera 1 Voluntad
  initiative: { dice: 1, explodes: false }, // §25: 1d10 + Destreza + Astucia (total, sin éxitos)
  virtues: ['Caridad', 'Esperanza', 'Fe', 'Fortaleza', 'Justicia', 'Prudencia', 'Templanza'],
  vices: ['Avaricia', 'Envidia', 'Gula', 'Ira', 'Lujuria', 'Pereza', 'Soberbia'],
  zeroPoolMessage: 'El personaje no puede lograr razonablemente la acción bajo estas condiciones. '
    + 'Debe mejorar las circunstancias, conseguir ayuda, utilizar otro enfoque, emplear una capacidad especial o abandonar el intento.',
  /**
   * Capa sobrenatural por juego. Sólo en acciones normales (no Virtud/Vicio/Iniciativa).
   *  - param/label/max: rasgo del panel «Sistema» (0–max). Nº de dados especiales = min(rasgo, reserva final).
   *  - color: id del color del dado especial (definido en games.js). Explota en 10 como los normales;
   *    sus repeticiones siguen siendo especiales. La Voluntad NO puede repetirlos.
   *  - ≥1 éxito y algún 10 en un dado especial (incl. repeticiones) → dirty («… influye en cómo ocurre»).
   *  - 0 éxitos y algún 1 en un dado especial → fail (el impulso toma el control); prevalece sobre la Pifia.
   *  - assetsPending: el dado especial usa un aspecto provisional (sin símbolos propios todavía).
   */
  supernatural: {
    requiem: { param: 'hambre', label: 'Hambre', force: 'la Bestia', max: 5, color: 'rojo',
      dirty: 'Crítico sucio', fail: 'Fallo bestial' },
    hl: { param: 'rabia', label: 'Rabia', force: 'la Rabia', max: 5, color: 'rabia',
      dirty: 'Éxito sucio', fail: 'Fallo de Rabia' },
    wraith: { param: 'obsesion', label: 'Obsesión', force: 'la Obsesión', max: 10, color: 'catarsis',
      dirty: 'Éxito sucio', fail: 'Fallo de Obsesión' },
    cazador: { param: 'estres', label: 'Estrés', force: 'el Estrés', max: 5, color: 'estres',
      dirty: 'Éxito sucio', fail: 'Fallo de Estrés' },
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
export const isSuccess = (v) => R.successFaces.includes(v);
export const isCrit = (v) => R.critFaces.includes(v);
export const explodes = (v) => R.explodeFaces.includes(v);

/** §8: Reserva final = Reserva básica − Dificultad (puede quedar en 0 o menos). */
export function finalPool(base, difficulty) {
  return Math.round(Number(base) || 0) - Math.round(Number(difficulty) || 0);
}

/**
 * Reserva a tirar según el modo del panel.
 * @returns {{mode, dice:number, base:number, difficulty:number, bonus:number, canRoll:boolean, formula:string, trait?:string}}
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
  const fin = finalPool(base, difficulty);
  const baseTxt = direct ? `Reserva ${base}` : `${a} + ${s} = ${base}`;
  return { mode: 'normal', base, difficulty, dice: Math.max(0, fin), bonus: 0, canRoll: fin > 0,
    formula: `${baseTxt} − Dificultad ${difficulty} (${difficultyLabel(difficulty)}) = ${fin} ${fin === 1 ? 'dado' : 'dados'}` };
}

export const rollD10 = () => randomBelow(10) + 1;

/** §10: cadena de un dado (primer valor + repeticiones mientras salga 10). */
export function chainFrom(first, roll = rollD10, explode = true) {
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
export function decideDice(n, { roll = rollD10, explode = true, fixed = null } = {}) {
  if (fixed) return fixed.map((c) => ({ chain: [...c] }));
  return Array.from({ length: Math.max(0, n) }, () => ({ chain: chainFrom(roll(), roll, explode) }));
}

/** Éxitos de una cadena: cada 8–10 suma (el 10 suma y además se repite). */
export const chainSuccesses = (chain) => chain.filter(isSuccess).length;

/**
 * Recuento de una tirada de éxitos (acción normal, Virtud, Vicio).
 * outcome: 'exito' | 'especial' (fallo de la capa sobrenatural) | 'pifia' | 'fallo'; dirty = éxito sucio.
 */
export function countSuccesses(dice) {
  let successes = 0, crits = 0, ones = 0, explosions = 0, specialCrits = 0, specialOnes = 0, special = 0;
  for (const d of dice) {
    successes += chainSuccesses(d.chain);
    crits += d.chain.filter(isCrit).length;
    explosions += d.chain.length - 1;
    if (d.chain[0] === R.botch.face) ones++;
    if (d.special) {
      special++;
      specialCrits += d.chain.filter(isCrit).length;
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
/** Nº de dados especiales: rasgo (0–max) limitado a la reserva final. */
export function specialCount(stat, poolDice, max = R.traitMax) {
  return Math.min(clampInt(stat, 0, max), Math.max(0, poolDice));
}

/** Texto de cadena, p. ej. «10 → 10 → 8». */
export const chainText = (chain) => chain.join(' → ');

// ------------------------------------------------------------------ Voluntad (§19)
/** Dados NORMALES fallidos (primer valor 1–7) aún no repetidos con Voluntad (los especiales nunca). */
export function willpowerCandidates(dice) {
  return dice.map((d, i) => ({ d, i })).filter(({ d }) => !d.special && !d.willpower && !isSuccess(d.chain[0])).map(({ i }) => i);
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
 * Los valores nuevos los decide el RNG aquí, antes de animar.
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
    const chain = fixed ? [...fixed[k]] : chainFrom(roll(), roll, R.willpower.rerollExplodes);
    dice[i] = { chain, willpower: { from: dice[i].chain[0] } };
  });
  return { ...state, dice, willpowerUsed: true, willpowerIndices: uniq };
}

// ------------------------------------------------------------------ Virtud / Vicio / Iniciativa
/** §21–22: Voluntad tras Virtud/Vicio (tracker opcional: {current, max}). */
export function recoverWillpower(mode, successes, tracker = null) {
  if (successes < 1 || (mode !== 'virtud' && mode !== 'vicio')) return { recovered: 0, text: null, tracker };
  const text = mode === 'virtud' ? 'Recupera TODA la Voluntad' : `Recupera ${R.viceRecover} punto de Voluntad`;
  if (!tracker) return { recovered: mode === 'virtud' ? 'all' : R.viceRecover, text, tracker };
  const next = mode === 'virtud' ? tracker.max : Math.min(tracker.max, tracker.current + R.viceRecover);
  return { recovered: next - tracker.current, text, tracker: { ...tracker, current: next } };
}
/** §25: Iniciativa = 1d10 + Destreza + Astucia. */
export function initiativeTotal(d10, destreza, astucia) {
  return d10 + trait(destreza) + trait(astucia);
}
/** §18: Voluntad = Resolución + Compostura. */
export const willpowerMax = (resolucion, compostura) => trait(resolucion) + trait(compostura);

/**
 * Estado completo de una tirada WoD (lo que se guarda en el historial).
 * @returns {{mode, pool, dice:{chain:number[], willpower?:object}[], willpowerUsed:boolean}}
 */
export function planWodState(params, { roll = rollD10, fixed = null, supernatural = null } = {}) {
  const pool = poolFor(params);
  if (!pool.canRoll) return { mode: pool.mode, pool, dice: [], willpowerUsed: false, noRoll: true };
  const explode = pool.mode !== 'iniciativa' || R.initiative.explodes;
  const dice = decideDice(pool.dice, { roll, explode, fixed });
  const state = { mode: pool.mode, pool, dice, willpowerUsed: false };
  // Capa sobrenatural: los ÚLTIMOS k dados (mismo orden que los grupos del tapete) son especiales
  if (supernatural && pool.mode === 'normal') {
    const stat = clampInt(params[supernatural.param], 0, supernatural.max);
    const k = specialCount(stat, dice.length, supernatural.max);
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
