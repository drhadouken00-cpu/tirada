/**
 * roll.js — Lógica de tirada independiente de la UI (testeable en Node).
 * 1) expandir grupos → dados individuales
 * 2) decidir valores con el RNG (ANTES de cualquier física)
 * 3) interpretar con el motor de reglas
 */
import { randomBelow } from './rng.js';
import { possibleValues, displayValue } from './dice/faces.js';
import { interpret, mergeRule } from './rules.js';
import { colorName } from './data/colors.js';

let gid = 0;
export const newGroupId = () => `g${Date.now().toString(36)}${(gid++).toString(36)}`;

export function totalDice(groups) {
  return groups.reduce((s, g) => s + (Number(g.count) || 0), 0);
}

/** Grupos → lista plana de dados con nombre de color. */
export function expandGroups(groups, game) {
  const dice = [];
  for (const g of groups) {
    for (let i = 0; i < g.count; i++) {
      dice.push({ id: `${g.id || 'g'}-${i}`, type: g.type, color: g.color, colorName: colorName(game, g.color) });
    }
  }
  return dice;
}

/** Valor justo para un dado: uniforme sobre sus valores posibles. */
export function rollValue(type) {
  const vals = possibleValues(type); // dF: −1,0,+1 equiprobables (2 caras de cada)
  return vals[randomBelow(vals.length)];
}

/** Decide y anota los valores de todos los dados. */
export function decideValues(dice, fixedValues = null) {
  return dice.map((d, i) => ({ ...d, value: fixedValues ? fixedValues[i] : rollValue(d.type) }));
}

export function compositionText(groups, game) {
  return groups.map((g) => `${g.count}${g.type} ${colorName(game, g.color).toLowerCase()}`).join(' + ');
}

/** Tirada completa sin física (valores + interpretación). */
export function planRoll({ game, groups, params = {}, ruleOverride = null, fixedValues = null }) {
  const dice = decideValues(expandGroups(groups, game), fixedValues);
  const rule = mergeRule(game.rule, ruleOverride);
  const result = interpret(dice, rule, params);
  return { dice, rule, result, display: dice.map((d) => displayValue(d.type, d.value)) };
}
