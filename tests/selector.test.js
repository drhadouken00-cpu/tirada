import { describe, it, expect } from 'vitest';
import { logoFit, LOGO_BOX_ASPECT } from '../src/ui/gameSelector.js';
import { GAMES } from '../src/data/games.js';

describe('selector: logos homogéneos', () => {
  it('nunca deforma: la proporción del logo se conserva dentro de la caja', () => {
    for (const a of [1, 1.6, 2.03, 3, 3.22, 5]) {
      const f = logoFit(a);
      expect(f.w).toBeLessThanOrEqual(1);
      expect(f.h).toBeLessThanOrEqual(1);
      expect((f.w * LOGO_BOX_ASPECT) / f.h).toBeCloseTo(a, 6);
    }
  });
  it('iguala el peso visual: logos anchos y altos ocupan un área parecida', () => {
    const areas = [1.6, 2.03, 3.0, 3.22].map((a) => { const f = logoFit(a); return f.w * f.h; });
    expect(Math.max(...areas) / Math.min(...areas)).toBeLessThan(1.25);
  });
  it('sin diseños especiales por juego (ficha única)', () => {
    for (const g of GAMES) { expect(g.logoFit).toBeUndefined(); expect(g.logoBg).toBeUndefined(); }
  });
});
