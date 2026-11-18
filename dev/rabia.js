/**
 * SOLO DESARROLLO — render 3D real de un dado concreto con caras forzadas (poses de reposo;
 * no usa el RNG ni la UI). Por defecto el dado de Rabia de Hombre Lobo.
 * Uso: npx vite --port 5174 → http://localhost:5174/dev/rabia.html?game=wraith&color=catarsis&v=1,8,10,4
 */
import { TableRenderer } from '../src/render.js';
import { appearanceFor } from '../src/appearance.js';
import { getGame } from '../src/data/games.js';
import { restingPose } from '../src/physics.js';
import { getDieGeometry, upSlot } from '../src/dice/geometry.js';
import { slotValues } from '../src/dice/faces.js';

const q = new URLSearchParams(location.search);
const values = (q.get('v') || '1,8,10,4').split(',').map(Number);
const game = getGame(q.get('game') || 'hl');
const color = q.get('color') || 'rabia';
const r = new TableRenderer(document.getElementById('tapete'), { quality: 'alta', felt: { color: q.get('felt') || '#1f5a3d' } });
const dice = values.map(() => ({ type: 'd10', color }));
r.setDice(dice, (d) => appearanceFor(game, d));
r.showStatic(values.map((v, i) => restingPose('d10', v, (i - 1.5) * 0.35)));
setTimeout(() => {
  r.invalidate();
  const seen = r.visualQuaternions().map((qq) => slotValues('d10')[upSlot(getDieGeometry('d10'), qq).slot]);
  window.__harness = { values, seen, ok: seen.every((v, i) => v === values[i]) };
}, 2500);
