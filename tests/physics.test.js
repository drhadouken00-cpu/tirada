import { describe, it, expect } from 'vitest';
import { simulateThrow, visibleValue, restingPose } from '../src/physics.js';
import { rollValue } from '../src/roll.js';
import { possibleValues } from '../src/dice/faces.js';
import { DIE_TYPE_IDS } from '../src/dice/types.js';

const finalQuat = (sim, i) => {
  const t = sim.tracks[i], k = (sim.frameCount - 1) * 7;
  return [t[k + 3], t[k + 4], t[k + 5], t[k + 6]];
};

describe('física: la cara superior visible == valor decidido por el RNG', () => {
  it.each(DIE_TYPE_IDS)('%s (varias tiradas)', (type) => {
    for (let k = 0; k < 4; k++) {
      const dice = Array.from({ length: 3 }, () => ({ type, target: rollValue(type) }));
      const sim = simulateThrow({ dice });
      dice.forEach((d, i) => expect(visibleValue(type, finalQuat(sim, i), sim.meshOffsets[i])).toBe(d.target));
    }
  });
  it('tirada mixta de 10 dados con parámetros extremos', () => {
    const types = ['d4', 'd6', 'd8', 'd10', 'd12', 'd20', 'dF', 'd20', 'd10', 'd6'];
    const dice = types.map((type) => ({ type, target: rollValue(type) }));
    const sim = simulateThrow({ dice, settings: { force: 10, angle: 200, friction: 0, restitution: 0.9, torque: 10 } });
    dice.forEach((d, i) => expect(visibleValue(d.type, finalQuat(sim, i), sim.meshOffsets[i])).toBe(d.target));
  });
  it('pose de reposo («Reproducir») muestra cada valor posible', () => {
    for (const t of DIE_TYPE_IDS) for (const v of possibleValues(t)) {
      const { quat } = restingPose(t, v, 0.3);
      expect(visibleValue(t, quat, [0, 0, 0, 1])).toBe(v);
    }
  });
});

import { trayForCount } from '../src/physics.js';
describe('física: reservas grandes (auditoría móvil)', () => {
  it('la bandeja crece con la reserva y 20 dados nacen bajo el techo y dentro de la bandeja', () => {
    expect(trayForCount({ w: 13, d: 8.2 }, 5)).toEqual({ w: 13, d: 8.2 });
    const t = trayForCount({ w: 7, d: 12 }, 20);
    expect(t.w * t.d).toBeGreaterThanOrEqual(20 * 9.5 - 1);
    const dice = Array.from({ length: 20 }, (_, i) => ({ type: ['d6', 'd20', 'd10', 'd4'][i % 4], target: 1 }));
    const sim = simulateThrow({ dice, tray: t });
    dice.forEach((d, i) => {
      const tr = sim.tracks[i];
      expect(tr[1]).toBeLessThan(13);                      // techo invisible en y = 14
      for (let k = 0; k < sim.frameCount; k++) {
        expect(Math.abs(tr[k * 7])).toBeLessThan(t.w / 2);
        expect(Math.abs(tr[k * 7 + 2])).toBeLessThan(t.d / 2);
        expect(tr[k * 7 + 1]).toBeGreaterThan(0.1);
      }
      expect(visibleValue(d.type, finalQuat(sim, i), sim.meshOffsets[i])).toBe(1);
    });
  });
});
