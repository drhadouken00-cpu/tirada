// Auditoría de la física (Node): estabilidad, tiempos, dados inclinados/escapados, pools grandes.
import { simulateThrow, visibleValue, trayForCount } from '../../src/physics.js';
import { rollValue } from '../../src/roll.js';
import { getDieGeometry, upSlot } from '../../src/dice/geometry.js';
import { Quaternion } from 'three';

const trays = { escritorio: { w: 13, d: 8.2 }, movil: { w: 7, d: 12 } };
const types = ['d4', 'd6', 'd8', 'd10', 'd12', 'd20', 'dF'];
const N = Number(process.env.RUNS || 12);
const sizes = (process.env.SIZES || '1,5,10,20').split(',').map(Number);
const rows = [];
for (const [tname, base] of Object.entries(trays)) {
  for (const n of sizes) {
    const tray = process.env.FIXED_TRAY ? base : trayForCount(base, n);
    let ms = 0, worstMs = 0; const frames = []; let cocked = 0, ambiguous = 0, out = 0, timeouts = 0, wrong = 0, worstDot = 1, highSpawn = 0, total = 0;
    for (let r = 0; r < N; r++) {
      const dice = Array.from({ length: n }, (_, i) => { const type = types[(r + i) % types.length]; return { type, target: rollValue(type) }; });
      const t0 = performance.now();
      const sim = simulateThrow({ dice, tray });
      const dt = performance.now() - t0; ms += dt; worstMs = Math.max(worstMs, dt);
      frames.push(sim.frameCount);
      if (sim.frameCount >= 8 * 60) timeouts++;
      const last = (sim.frameCount - 1) * 7;
      dice.forEach((d, i) => {
        total++;
        const t = sim.tracks[i];
        let minY = Infinity, maxOut = -Infinity;
        for (let k = 0; k < sim.frameCount; k++) {
          minY = Math.min(minY, t[k * 7 + 1]);
          maxOut = Math.max(maxOut, Math.abs(t[k * 7]) - tray.w / 2, Math.abs(t[k * 7 + 2]) - tray.d / 2);
        }
        if (t[1] > 13.2) highSpawn++;
        if (minY < 0.15 || maxOut > 0) out++;
        const q = [t[last + 3], t[last + 4], t[last + 5], t[last + 6]];
        const dot = upSlot(getDieGeometry(d.type), new Quaternion(...q)).dot;
        worstDot = Math.min(worstDot, dot);
        if (dot < 0.97) cocked++;
        if (dot < 0.9) ambiguous++;
        if (visibleValue(d.type, q, sim.meshOffsets[i]) !== d.target) wrong++;
      });
    }
    frames.sort((a, b) => a - b);
    rows.push({ bandeja: tname, dados: n, 'ms/sim': Math.round(ms / N), 'ms máx': Math.round(worstMs), 'reposo s med': +(frames[frames.length >> 1] / 60).toFixed(2),
      'reposo s máx': +(frames[frames.length - 1] / 60).toFixed(2), 'agotan 8s': timeouts, 'inclinados %': +(100 * cocked / total).toFixed(1), 'ambiguos %': +(100 * ambiguous / total).toFixed(1),
      'peor dot': +worstDot.toFixed(3), 'fuera bandeja': out, 'nacen > techo': highSpawn, 'cara≠valor': wrong });
  }
}
console.table(rows);
