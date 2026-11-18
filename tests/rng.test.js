import { describe, it, expect } from 'vitest';
import { randomBelow, randomInt } from '../src/rng.js';
import { rollValue } from '../src/roll.js';

describe('RNG (crypto)', () => {
  it('rango correcto', () => {
    for (let i = 0; i < 5000; i++) {
      const v = randomInt(1, 20);
      expect(v >= 1 && v <= 20 && Number.isInteger(v)).toBe(true);
    }
  });
  it('distribución ~uniforme en d20 (chi-cuadrado, 200 000 tiradas)', () => {
    const N = 200000, k = 20, counts = new Array(k).fill(0);
    for (let i = 0; i < N; i++) counts[randomBelow(k)]++;
    const e = N / k;
    const chi2 = counts.reduce((s, c) => s + (c - e) ** 2 / e, 0);
    // gl = 19; p=0.001 → 43.8
    expect(chi2).toBeLessThan(43.8);
    counts.forEach((c) => expect(Math.abs(c - e) / e).toBeLessThan(0.05));
  });
  it('Fate: −1/0/+1 equiprobables', () => {
    const N = 60000, c = { '-1': 0, 0: 0, 1: 0 };
    for (let i = 0; i < N; i++) c[rollValue('dF')]++;
    Object.values(c).forEach((n) => expect(Math.abs(n - N / 3) / (N / 3)).toBeLessThan(0.04));
  });
  it('d10 incluye el 10 y nunca el 0', () => {
    const seen = new Set();
    for (let i = 0; i < 3000; i++) seen.add(rollValue('d10'));
    expect([...seen].sort((a, b) => a - b)).toEqual([1, 2, 3, 4, 5, 6, 7, 8, 9, 10]);
  });
});
