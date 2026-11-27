/**
 * rules.js — Motor de interpretación (puro, sin DOM ni aleatoriedad).
 *
 * Recibe los valores YA decididos por el RNG y una regla de juego, y devuelve
 * titular, detalle por dado, desglose por color y explicación paso a paso.
 *
 * Tipos de regla (`rule.kind`):
 *  - 'sum'     suma numérica (+ modificador; opcional `keep` para ventaja/desventaja)
 *  - 'fate'    suma Fate (+1/0/−1) neta (+ modificador)
 *  - 'pool'    reserva de éxitos: umbral (`threshold`/`thresholdParam`) o
 *              `successFaces`; `critFaces`; `botchFaces`; `onesCancel`;
 *              `botchWhenNoSuccess`; `combos`; `colorRules` (overrides por color)
 *  - 'v5'      Vampiro 5ª (oficial): 6+ éxito, parejas de 10 = 4 éxitos,
 *              crítico sucio (Hambre), fallo bestial (calavera de Hambre), dificultad
 *  - 'rouse'   chequeo de Despertar (V5): 6+ superado
 *  - 'wod'     El Réquiem / sistema compartido (8–10 éxito, un éxito por dado, la
 *              dificultad resta dados; dado de azar si la reserva queda en 0). Mecánica en wod.js.
 *  - 'wyrd'    lanzador de Wyrd: suma de dF blancos + suma de dF negros (sin más reglas; ver wyrd.js)
 *  - 'pending' reglas pendientes de definir: sólo se muestran valores
 *
 * Los parámetros (`params`) vienen del panel «Sistema» del tapete.
 * `rule.toggleParams` = { claveDeRegla: idDeParámetro } permite activar o
 * desactivar opciones de la regla desde el panel.
 */
import { displayValue, spokenValue } from './dice/faces.js';
import { interpretWyrd } from './wyrd.js';
import { WOD_RULES, WOD_MODES, countSuccesses, chainText, isSuccess, isCrit, recoverWillpower } from './wod.js';

/**
 * @typedef {{id?:string, type:string, color:string, colorName?:string, value:number}} RolledDie
 */

const fmtSigned = (n) => (n > 0 ? `+${n}` : n < 0 ? `−${Math.abs(n)}` : '0');
export { fmtSigned };

/** Escalera de Fate Condensado. */
export const FATE_LADDER = {
  8: 'Legendario', 7: 'Épico', 6: 'Fantástico', 5: 'Excelente', 4: 'Grande', 3: 'Bueno',
  2: 'Normal', 1: 'Regular', 0: 'Mediocre', [-1]: 'Malo', [-2]: 'Terrible',
};
/** Adjetivo de la escalera (admite valores fuera de ella). */
export function fateAdjective(n) {
  if (FATE_LADDER[n]) return FATE_LADDER[n];
  return n > 8 ? 'Más que Legendario' : 'Peor que Terrible';
}
export const fateLabel = (n) => `${fmtSigned(n)} ${fateAdjective(n)}`;

/** Resultado de Fate según aumentos (resultado − dificultad). */
export function fateOutcome(shifts) {
  if (shifts < 0) return { id: 'fallo', label: 'Fallo' };
  if (shifts === 0) return { id: 'empate', label: 'Empate' };
  if (shifts <= 2) return { id: 'exito', label: 'Éxito' };
  return { id: 'estilo', label: 'Éxito con estilo' };
}

/** Fusiona la regla base del juego con la del preset (p. ej. ventaja). */
export function mergeRule(base, override) {
  if (!override) return { ...base };
  return { ...base, ...override };
}

/** Regla efectiva para un color concreto (reglas por color). */
function ruleForColor(rule, color) {
  const o = rule.colorRules?.[color];
  return o ? { ...rule, ...o } : rule;
}

function resolveThreshold(r, params) {
  if (r.thresholdParam && params?.[r.thresholdParam] != null) return Number(params[r.thresholdParam]);
  return r.threshold ?? null;
}

/**
 * Interpreta una tirada.
 * @param {RolledDie[]} dice
 * @param {object} rule
 * @param {object} [params]
 */
export function interpret(dice, rule, params = {}) {
  // Opciones activables desde el panel del tapete
  if (rule.toggleParams) {
    rule = { ...rule };
    for (const [key, pid] of Object.entries(rule.toggleParams)) if (params[pid] != null) rule[key] = !!params[pid];
  }
  const perDie = dice.map((d, i) => ({
    ...d,
    index: i,
    colorName: d.colorName || d.color,
    display: displayValue(d.type, d.value),
    spoken: spokenValue(d.type, d.value),
    tags: [],
    dropped: false,
  }));
  const explanation = [];
  let res;
  switch (rule.kind) {
    case 'sum': res = interpretSum(perDie, rule, params, explanation); break;
    case 'fate': res = interpretFate(perDie, rule, params, explanation); break;
    case 'pool': res = interpretPool(perDie, rule, params, explanation); break;
    case 'v5': res = interpretV5(perDie, rule, params, explanation); break;
    case 'rouse': res = interpretRouse(perDie, rule, explanation); break;
    case 'wyrd': res = interpretWyrd(perDie, explanation); break;
    case 'wod': {
      // Dados sueltos sin cadenas (p. ej. planRoll genérico): cada valor es su propia cadena
      const r = interpretWod({ mode: 'normal', pool: { mode: 'normal', formula: `${perDie.length} dados`, dice: perDie.length, difficulty: 0, canRoll: true },
        dice: perDie.map((d) => ({ chain: [d.value] })) });
      perDie.forEach((d, i) => { d.tags = r.perDie[i].tags; });
      explanation.push(...r.explanation);
      const { perDie: _p, byColor: _b, explanation: _e, ...rest } = r;
      res = rest;
      break;
    }
    case 'pending':
    default:
      res = { headline: '—', headlineLabel: 'Reglas pendientes de definir', outcome: 'pending', showColorSubtotals: false };
      explanation.push('Este juego aún no tiene reglas definidas: se muestran los valores sin interpretar.');
  }
  if (rule.note) explanation.push(rule.note);
  return {
    kind: rule.kind,
    ...res,
    perDie,
    byColor: breakdownByColor(perDie, res.showColorSubtotals),
    explanation,
  };
}

// ------------------------------------------------------------------ suma (D&D, genérica)
function interpretSum(perDie, rule, params, explanation) {
  const mod = rule.modifierParam ? Number(params[rule.modifierParam] || 0) : 0;
  let keep = rule.keep;
  // Ventaja / desventaja desde el panel
  const modo = rule.advantageParam ? params[rule.advantageParam] : null;
  if (!keep && (modo === 'ventaja' || modo === 'desventaja')) {
    const n20 = perDie.filter((d) => d.type === 'd20').length;
    if (n20 >= 2) keep = { type: 'd20', mode: modo === 'ventaja' ? 'highest' : 'lowest', count: 1, label: modo === 'ventaja' ? 'Ventaja' : 'Desventaja' };
    else explanation.push(`${modo === 'ventaja' ? 'Ventaja' : 'Desventaja'} requiere 2d20; se suma normalmente.`);
  }
  if (keep) {
    const candidates = perDie.filter((d) => !keep.type || d.type === keep.type);
    const sorted = [...candidates].sort((a, b) => (keep.mode === 'lowest' ? a.value - b.value : b.value - a.value));
    const kept = new Set(sorted.slice(0, keep.count));
    candidates.forEach((d) => { if (!kept.has(d)) { d.dropped = true; d.tags.push('descartado'); } else d.tags.push('conservado'); });
    const keptVals = sorted.slice(0, keep.count).map((d) => d.value);
    const dropVals = sorted.slice(keep.count).map((d) => d.value);
    explanation.push(
      `${keep.label || (keep.mode === 'lowest' ? 'Menor' : 'Mayor')}: de ${candidates.length}${keep.type || 'd'} se conserva${keep.count > 1 ? 'n' : ''} ` +
      `${keep.mode === 'lowest' ? 'el menor' : 'el mayor'} (${keptVals.join(', ') || '—'})` +
      (dropVals.length ? `; se descarta ${dropVals.join(', ')}.` : '.'),
    );
  }
  const used = perDie.filter((d) => !d.dropped);
  const sum = used.reduce((s, d) => s + d.value, 0);
  const total = sum + mod;
  explanation.push(`Suma: ${used.map((d) => d.value).join(' + ') || '0'} = ${sum}.`);
  if (mod) explanation.push(`Modificador ${fmtSigned(mod)} → total ${total}.`);

  const notes = [];
  // 20 / 1 natural en el d20 que cuenta (sólo se señala; sus efectos dependen de la situación)
  let natural = null;
  if (rule.naturalType) {
    const nat = used.filter((d) => d.type === rule.naturalType);
    if (nat.some((d) => d.value === 20)) natural = 20;
    else if (nat.some((d) => d.value === 1)) natural = 1;
    nat.forEach((d) => { if (d.value === 20) d.tags.push('20 natural'); if (d.value === 1) d.tags.push('1 natural'); });
    if (natural) { notes.push(natural === 20 ? '¡20 natural!' : '1 natural'); explanation.push(`${natural} natural en el d20 (señalado; su efecto depende de la situación).`); }
  }
  let outcome = 'total';
  const dc = rule.dcParam ? params[rule.dcParam] : null;
  if (dc != null) {
    const margin = total - dc;
    outcome = margin >= 0 ? 'exito' : 'fallo';
    notes.unshift(`${outcome === 'exito' ? 'Éxito' : 'Fallo'} contra CD ${dc} (margen ${fmtSigned(margin)})`);
    explanation.push(`CD ${dc}: ${total} ${margin >= 0 ? '≥' : '<'} ${dc} → ${outcome === 'exito' ? 'éxito' : 'fallo'}.`);
  }
  return { headline: String(total), headlineLabel: 'Total', total, outcome, natural, subline: notes.join(' · '), showColorSubtotals: !keep };
}

// ------------------------------------------------------------------ Fate
function interpretFate(perDie, rule, params, explanation) {
  const skill = rule.skillParam ? Number(params[rule.skillParam] || 0) : 0;
  const bonus = rule.bonusParam ? Number(params[rule.bonusParam] || 0) : 0;
  const mod = rule.modifierParam ? Number(params[rule.modifierParam] || 0) : 0; // compatibilidad
  const plus = perDie.filter((d) => d.value > 0).length;
  const minus = perDie.filter((d) => d.value < 0).length;
  const zero = perDie.length - plus - minus;
  const net = plus - minus;
  const total = net + skill + bonus + mod;
  perDie.forEach((d) => d.tags.push(d.value > 0 ? 'más' : d.value < 0 ? 'menos' : 'cero'));
  explanation.push(`Dados: ${plus} «+», ${zero} «0», ${minus} «−» → neto ${fmtSigned(net)} (blancos y negros cuentan igual).`);
  if (rule.skillParam) explanation.push(`Habilidad ${fateLabel(skill)}${bonus ? `, bonus ${fmtSigned(bonus)}` : ''}${mod ? `, modificador ${fmtSigned(mod)}` : ''}.`);
  else if (mod) explanation.push(`Modificador ${fmtSigned(mod)}.`);
  explanation.push(`Resultado: ${fmtSigned(net)} ${skill < 0 ? '−' : '+'} ${Math.abs(skill)}${bonus ? ` ${bonus < 0 ? '−' : '+'} ${Math.abs(bonus)}` : ''}${mod ? ` ${mod < 0 ? '−' : '+'} ${Math.abs(mod)}` : ''} = ${fateLabel(total)}.`);
  const dif = rule.difficultyParam ? params[rule.difficultyParam] : null;
  let outcome = 'total', shifts = null, sub = '';
  if (dif != null) {
    shifts = total - dif;
    const o = fateOutcome(shifts);
    outcome = o.id;
    sub = `${o.label} · ${shifts} ${Math.abs(shifts) === 1 ? 'aumento' : 'aumentos'} contra ${fateLabel(dif)}`;
    explanation.push(`Aumentos: ${fmtSigned(total)} − (${fmtSigned(dif)}) = ${fmtSigned(shifts)} → ${o.label} (<0 fallo, 0 empate, 1–2 éxito, ≥3 éxito con estilo).`);
  }
  return {
    headline: fateLabel(total), headlineLabel: 'Resultado', total, net, shifts, outcome,
    outcomeLabel: dif != null ? fateOutcome(shifts).label : null,
    subline: sub, showColorSubtotals: true,
  };
}

// ------------------------------------------------------------------ reserva de éxitos
function interpretPool(perDie, rule, params, explanation) {
  const L = { success: 'éxito', crit: 'crítico', botch: 'pifia', ...(rule.labels || {}) };
  let successes = 0, crits = 0, botches = 0;
  for (const d of perDie) {
    const r = ruleForColor(rule, d.color);
    const thr = resolveThreshold(r, params);
    const isCrit = !!r.critFaces?.includes(d.value);
    const isSuccess = isCrit ? r.critCountsAsSuccess !== false
      : (r.successFaces?.includes(d.value) || (thr != null && d.value >= thr));
    const isBotch = !!r.botchFaces?.includes(d.value) && !isSuccess;
    if (isSuccess) { successes++; d.tags.push(L.success); }
    if (isCrit) { crits++; d.tags.push(L.crit); }
    if (isBotch) { botches++; d.tags.push(L.botch); }
  }
  // Descripción de qué cuenta como éxito
  const thr = resolveThreshold(rule, params);
  const crit = rule.critFaces?.length ? `; ${L.crit}: ${rule.critFaces.join(', ')}` : '';
  const botch = rule.botchFaces?.length ? `; ${L.botch}: ${rule.botchFaces.join(', ')}` : '';
  const succDesc = thr != null ? `${thr} o más` : (rule.successFaces || []).join(', ');
  explanation.push(`${cap(L.success)}: ${succDesc}${crit}${botch}.`);
  explanation.push(`Caras de ${L.success}: ${successes}${crits ? ` (de ellas ${crits} ${plural(L.crit, crits)})` : ''}${botches ? `; ${plural(L.botch, botches)}: ${botches}` : ''}.`);

  let net = successes;
  if (rule.onesCancel && botches) {
    net = successes - botches;
    explanation.push(`Cada ${L.botch} anula un ${L.success}: ${successes} − ${botches} = ${net}.`);
  }
  const comboNotes = [];
  for (const c of rule.combos || []) {
    const n = perDie.filter((d) => c.faces.includes(d.value)).length;
    const groups = Math.floor(n / c.size);
    if (groups > 0) {
      net += groups * (c.bonus || 0);
      comboNotes.push(`${c.label} ×${groups}`);
      explanation.push(`${c.label}: ${groups}${c.bonus ? ` → ${fmtSigned(groups * c.bonus)} ${plural(L.success, 2)}` : ' (bonificación pendiente de configurar)'}.`);
    }
  }
  let outcome;
  if (rule.botchWhenNoSuccess && successes === 0 && botches > 0) {
    outcome = 'fracaso';
    explanation.push(`Sin ${plural(L.success, 2)} y con al menos un ${L.botch}: fracaso.`);
  } else outcome = net > 0 ? 'exito' : 'fallo';
  const shown = Math.max(net, 0);
  const req = rule.requiredParam ? params[rule.requiredParam] : null;
  let reqNote = null;
  if (req != null && outcome !== 'fracaso') {
    outcome = net >= req ? 'exito' : 'fallo';
    reqNote = `${outcome === 'exito' ? 'Éxito' : 'Fallo'} contra dificultad ${req} (margen ${fmtSigned(net - req)})`;
    explanation.push(`Dificultad ${req} éxitos: ${shown} ${net >= req ? '≥' : '<'} ${req} → ${outcome === 'exito' ? 'éxito' : 'fallo'}.`);
  }
  const headline = outcome === 'fracaso' ? 'Fracaso' : `${shown} ${plural(L.success, shown)}`;
  const extras = reqNote ? [reqNote] : [];
  if (crits) extras.push(`${crits} ${plural(L.crit, crits)}`);
  if (botches && !rule.onesCancel) extras.push(`${botches} ${plural(L.botch, botches)}`);
  extras.push(...comboNotes);
  return {
    headline,
    headlineLabel: outcome === 'fracaso' ? 'Fracaso' : reqNote ? (outcome === 'exito' ? 'Éxito' : 'Fallo') : (net > 0 ? 'Éxitos' : 'Sin éxitos'),
    subline: extras.join(' · '),
    total: net,
    successes, crits, botches,
    outcome,
    showColorSubtotals: false, // cancelaciones/combos cruzan colores → sin subtotales
  };
}

// ------------------------------------------------------------------ Vampiro 5ª (oficial)
export const V5_OUTCOMES = {
  'critico-sucio': 'Crítico sucio', critico: 'Crítico', exito: 'Éxito',
  'fallo-bestial': 'Fallo bestial', 'fallo-total': 'Fallo total', fallo: 'Fallo',
};
function interpretV5(perDie, rule, params, explanation) {
  const isHunger = (d) => d.color === rule.hungerColor;
  let successes = 0, tens = 0, hungerTens = 0, skulls = 0;
  for (const d of perDie) {
    const h = isHunger(d);
    if (d.value >= 6) { successes++; d.tags.push('éxito'); }
    if (d.value === 10) { tens++; if (h) hungerTens++; d.tags.push(h ? 'crítico de Hambre' : 'crítico'); }
    if (h && d.value === 1) { skulls++; d.tags.push('calavera'); }
  }
  // Parejas de 10: primero se emparejan los 10 NORMALES entre sí; los que sobren (un normal suelto
  // y los de Hambre) forman el resto. Crítico sucio sólo si alguna pareja formada incluye un 10 de Hambre.
  const normalTens = tens - hungerTens;
  const pairs = Math.floor(tens / 2);
  const normalPairs = Math.floor(normalTens / 2);
  const hungerPairs = pairs - normalPairs;          // parejas que incluyen al menos un 10 de Hambre
  const leftover = tens % 2;                        // 10 suelto (1 éxito simple)
  const leftoverHunger = leftover && (normalTens % 2 === 0) ? 1 : 0;
  const total = successes + pairs * 2;
  const diff = Math.max(0, Number(params[rule.difficultyParam] ?? 1));
  const critical = pairs > 0;
  const messy = hungerPairs > 0;
  const win = total >= diff;
  const margin = total - diff;
  explanation.push(`Cada dado con 6 o más es un éxito: ${successes} ${successes === 1 ? 'éxito' : 'éxitos'}.`);
  if (tens) {
    explanation.push(`Dieces: ${tens}${hungerTens ? ` (${hungerTens} de Hambre)` : ''} → ${pairs} ${pairs === 1 ? 'pareja' : 'parejas'}${pairs ? `; cada pareja vale 4 éxitos en lugar de 2 (+${pairs * 2})` : ''}.`);
    if (hungerTens && pairs) {
      const parts = [];
      if (normalPairs) parts.push(`${normalPairs} ${normalPairs === 1 ? 'pareja normal' : 'parejas normales'}`);
      if (hungerPairs) parts.push(`${hungerPairs} con Hambre`);
      explanation.push(`Se emparejan primero los 10 normales entre sí: ${parts.join(' + ')}`
        + `${leftover ? `; queda un 10 suelto${leftoverHunger ? ' de Hambre' : ''} (éxito simple)` : ''}.`);
    }
  }
  explanation.push(`Total: ${successes}${pairs ? ` + ${pairs * 2}` : ''} = ${total} ${total === 1 ? 'éxito' : 'éxitos'} contra dificultad ${diff} → margen ${fmtSigned(margin)}.`);
  let outcome;
  if (win) {
    outcome = messy ? 'critico-sucio' : critical ? 'critico' : 'exito';
    if (messy) explanation.push('Crítico sucio: al menos una pareja de dieces tiene que incluir un dado de Hambre.');
    else if (critical && hungerTens) explanation.push('Crítico limpio: todas las parejas son de 10 normales; el 10 de Hambre sobrante es sólo un éxito.');
    else if (critical) explanation.push('Crítico: victoria con al menos una pareja de dieces.');
  } else {
    outcome = skulls ? 'fallo-bestial' : total === 0 ? 'fallo-total' : 'fallo';
    if (skulls) explanation.push(`Fallo bestial: no se alcanza la dificultad y hay ${skulls} ${skulls === 1 ? 'calavera' : 'calaveras'} en dados de Hambre${total === 0 ? ' (además, fallo total: ningún éxito)' : ''}.`);
    else if (total === 0) explanation.push('Fallo total: ningún éxito.');
    if (critical) explanation.push('Hay pareja de dieces, pero sin victoria no hay crítico.');
  }
  if (win && skulls) explanation.push('Hay calaveras de Hambre, pero con victoria no hay fallo bestial.');
  const sub = [`${total} ${total === 1 ? 'éxito' : 'éxitos'}`, `dificultad ${diff}`, `margen ${fmtSigned(margin)}`];
  if (skulls) sub.push(`${skulls} ${skulls === 1 ? 'calavera' : 'calaveras'}`);
  return {
    headline: V5_OUTCOMES[outcome], headlineLabel: win ? 'Victoria' : 'Derrota',
    subline: sub.join(' · '), total, successes, pairs, critical, messy, margin, outcome,
    showColorSubtotals: false,
  };
}

function interpretRouse(perDie, rule, explanation) {
  const thr = rule.threshold ?? 6;
  const pass = perDie.some((d) => d.value >= thr);
  perDie.forEach((d) => d.tags.push(d.value >= thr ? 'superado' : 'fallido'));
  explanation.push(`Chequeo de Despertar: ${thr} o más lo supera (no depende del Hambre).`);
  if (!pass) explanation.push('Fallido: el Hambre aumenta en 1.');
  return {
    headline: pass ? 'Superado' : 'Fallido', headlineLabel: 'Chequeo de Despertar',
    subline: pass ? 'El Hambre no aumenta' : 'El Hambre aumenta en 1', outcome: pass ? 'exito' : 'fallo',
    showColorSubtotals: false,
  };
}

// ------------------------------------------------------------------ desglose
/**
 * Desglose por color. Sólo muestra subtotales cuando no son engañosos
 * (suma simple / Fate). En reservas se dan recuentos de caras, no "éxitos netos".
 */
export function breakdownByColor(perDie, showSubtotals) {
  const map = new Map();
  for (const d of perDie) {
    if (!map.has(d.color)) map.set(d.color, { color: d.color, colorName: d.colorName, dice: [], tagCounts: {} });
    const g = map.get(d.color);
    g.dice.push(d);
    for (const t of d.tags) g.tagCounts[t] = (g.tagCounts[t] || 0) + 1;
  }
  return [...map.values()].map((g) => {
    const comp = {};
    g.dice.forEach((d) => { comp[d.type] = (comp[d.type] || 0) + 1; });
    return {
      color: g.color,
      colorName: g.colorName,
      count: g.dice.length,
      composition: Object.entries(comp).map(([t, n]) => `${n}${t}`).join(' + '),
      faces: g.dice.map((d) => d.display),
      tagCounts: g.tagCounts,
      subtotal: showSubtotals ? g.dice.reduce((s, d) => s + d.value, 0) : null,
    };
  });
}

/** Texto para lector de pantalla: total, interpretación y valores individuales. */
export function spokenSummary(result, gameName) {
  const parts = [];
  if (gameName) parts.push(gameName + '.');
  if (result.kind === 'pending') parts.push('Reglas pendientes de definir.');
  else parts.push(`${result.headlineLabel}: ${result.headline}.`);
  if (result.subline) parts.push(result.subline + '.');
  const dice = result.perDie.map((d) => `${d.type} ${d.colorName.toLowerCase()} ${d.spoken}${d.dropped ? ' (descartado)' : ''}`);
  parts.push(`Dados: ${dice.join(', ')}.`);
  return parts.join(' ');
}

function cap(s) { return s.charAt(0).toUpperCase() + s.slice(1); }
function plural(word, n) {
  if (n === 1) return word;
  return /[aeiouáéíóú]$/.test(word) ? word + 's' : word + 'es';
}
export { plural as _plural };

// ------------------------------------------------------------------ El Réquiem · sistema compartido (wod.js)
/**
 * Presenta una tirada del sistema compartido (estado de wod.js) con el formato común de resultados.
 * @param {object} st  { mode, pool, dice:[{chain, willpower?, chance?, special?}], willpowerUsed, noRoll? }
 * @param {{color?:string, colorName?:string, tracker?:{current:number,max:number}|null}} [o]
 */
export function interpretWod(st, { color = 'negro', colorName = color, tracker = null } = {}) {
  const explanation = [];
  const pool = st.pool;
  const modeLabel = WOD_MODES.find((m) => m.value === st.mode)?.label || 'Acción normal';
  const base = { kind: 'wod', mode: st.mode, showColorSubtotals: false, chains: [] };
  if (st.noRoll) {
    explanation.push(`Reserva final: ${pool.formula}.`, WOD_RULES.zeroPoolMessage);
    return { ...base, headline: 'Sin tirada', headlineLabel: 'Reserva 0', outcome: 'fallo', noRoll: true,
      subline: 'No es razonablemente posible en estas condiciones', perDie: [], byColor: [], explanation, successes: 0 };
  }
  const perDie = [];
  const sn = st.supernatural || null;
  const mk = (value, tags, extra = {}) => ({
    type: 'd10', color, colorName, value, display: displayValue('d10', value), spoken: spokenValue('d10', value),
    tags, dropped: false, index: perDie.length, ...extra,
  });
  st.dice.forEach((d, i) => {
    const look = d.special && sn ? { color: sn.color, colorName: sn.colorName || sn.label, special: true } : {};
    if (d.willpower) perDie.push(mk(d.willpower.from, ['repetido con Voluntad'], { dropped: true, die: i, step: -1 }));
    d.chain.forEach((v, k) => {
      const tags = [];
      if (d.special && sn) tags.push(sn.label);
      if (d.chance) tags.push('dado de azar');
      if (st.mode !== 'iniciativa') {
        if (isSuccess(v, !!d.chance)) tags.push(isCrit(v) ? 'éxito (10)' : 'éxito');
        else if (d.chance && v !== WOD_RULES.botch.face) tags.push('sin éxito (azar)');
        if (k > 0) tags.push('repetición del 10');
      }
      if (d.willpower && k === 0) tags.push('Voluntad');
      perDie.push(mk(v, tags, { die: i, step: k, chance: !!d.chance, ...look }));
    });
  });
  const chains = st.dice.filter((d) => d.chain.length > 1).map((d) => chainText(d.chain));

  if (st.mode === 'iniciativa') {
    const d10 = st.dice[0].chain[0];
    const total = d10 + pool.bonus;
    explanation.push(`Iniciativa: 1d10 (${d10}) + Destreza + Astucia (${pool.bonus}) = ${total}.`,
      'Declaración en orden inverso (menor iniciativa declara primero); resolución en orden normal (mayor actúa primero).');
    return { ...base, headline: String(total), headlineLabel: 'Iniciativa', outcome: 'total', total,
      subline: `${pool.formula.replace('1d10', `1d10 (${d10})`)} = ${total}`, perDie, byColor: breakdownByColor(perDie, false), explanation, chains };
  }
  const live = perDie.filter((d) => !d.dropped);
  const c = countSuccesses(st.dice);
  if (c.botch) live.filter((d) => d.value === WOD_RULES.botch.face && d.step === 0).forEach((d) => d.tags.push('uno'));
  if (c.specialFail) live.filter((d) => d.special && d.value === WOD_RULES.botch.face && d.step === 0).forEach((d) => d.tags.push(sn.fail));
  if (c.dirty) live.filter((d) => d.special && isCrit(d.value)).forEach((d) => d.tags.push(sn.dirty));
  explanation.push(`Reserva: ${pool.formula}.`);
  if (pool.chance) explanation.push(WOD_RULES.chanceDie.assumption);
  if (sn && sn.count) {
    const how = sn.extraParam
      ? `${sn.label} + permanentes = ${sn.stat}`
      : `${sn.label} ${sn.stat}`;
    explanation.push(`${how}: ${sn.count} de ${st.dice.length} ${st.dice.length === 1 ? 'dado es' : 'dados son'} especiales (sustituyen dados ordinarios, no aumentan la reserva).`);
  }
  if (pool.chance) {
    explanation.push(`Éxitos (dado de azar): sólo el 10 es éxito → ${c.successes} ${c.successes === 1 ? 'éxito' : 'éxitos'}.`);
  } else {
    explanation.push(`Éxitos: 8, 9 o 10 = un éxito por dado (el 1 no cancela éxitos) → ${c.successes} ${c.successes === 1 ? 'éxito' : 'éxitos'}${c.crits ? ` (incluye ${c.crits} ${c.crits === 1 ? 'diez' : 'dieces'})` : ''}.`);
  }
  if (chains.length) explanation.push(`Repeticiones del 10: ${chains.join(' · ')}.`);
  if (st.willpowerUsed) {
    const n = st.willpowerIndices?.length || 0;
    explanation.push(`Voluntad gastada: ${n} ${n === 1 ? 'dado fallido repetido' : 'dados fallidos repetidos'} (máx. ${WOD_RULES.willpower.rerollMax}).`);
  }
  if (c.outcome === 'exito') explanation.push('Con un éxito basta: la acción se consigue; los éxitos adicionales pueden importar en el daño o en la calidad narrativa.');
  if (c.dirty) explanation.push(`Hay un 10 en un dado especial. El documento deja pendientes las consecuencias exactas de los dieces bajo el umbral 8–10; se señala, pero el resultado sigue siendo un éxito.`);
  if (c.outcome === 'exito') { /* ya explicado */ }
  else if (c.outcome === 'especial') explanation.push(`${sn.fail}: 0 éxitos y algún dado de ${sn.label} muestra 1 → ${sn.force} toma el control (prevalece sobre la Pifia).`);
  else if (c.outcome === 'pifia') explanation.push('Pifia: 0 éxitos y al menos un 1. El 1 nunca cancela éxitos.');
  else explanation.push('0 éxitos: fallo (la acción no se consigue).');
  const sub = [`${c.successes} ${c.successes === 1 ? 'éxito' : 'éxitos'}`];
  if (st.mode === 'normal') {
    if (pool.chance) sub.push(`dado de azar (reserva ${pool.raw} tras dificultad ${pool.difficulty})`);
    else sub.push(`${pool.dice} ${pool.dice === 1 ? 'dado' : 'dados'} (dificultad ${pool.difficulty})`);
  }
  if (sn && sn.count) sub.push(`${sn.count} de ${sn.label}`);
  if (c.dirty) sub.push(`${sn.dirty} (consecuencias pendientes)`);
  if (c.outcome === 'especial') sub.push(`${sn.force} toma el control`);
  if (chains.length) sub.push(`10 repetidos: ${chains.join(' · ')}`);
  let recovery = null;
  if (st.mode === 'virtud' || st.mode === 'vicio') {
    recovery = recoverWillpower(st.mode, c.successes, tracker);
    if (recovery.text) { sub.push(recovery.text); explanation.push(`${modeLabel} (${pool.trait}): ${recovery.text}.`); }
    else explanation.push(`${modeLabel} (${pool.trait}): sin éxitos no se recupera Voluntad.`);
  }
  if (st.willpowerUsed) sub.push('Voluntad gastada');
  return {
    ...base,
    headline: c.outcome === 'exito' ? 'Éxito' : c.outcome === 'especial' ? sn.fail : c.outcome === 'pifia' ? 'Pifia' : 'Fallo',
    headlineLabel: st.mode === 'normal' ? (pool.chance ? 'Dado de azar' : modeLabel) : `${modeLabel}: ${pool.trait}`,
    provisional: false,
    chance: !!pool.chance,
    outcome: c.outcome === 'exito' ? (c.crits ? 'critico' : 'exito') : c.outcome === 'pifia' || c.outcome === 'especial' ? 'fracaso' : 'fallo',
    wodOutcome: c.outcome, successes: c.successes, crits: c.crits, botch: c.botch, total: c.successes,
    dirty: c.dirty, specialFail: c.specialFail, supernatural: sn,
    subline: sub.join(' · '), recovery,
    perDie, byColor: breakdownByColor(live, false), explanation, chains,
  };
}
