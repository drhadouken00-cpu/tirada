/** Worker: ejecuta la simulación fuera del hilo principal (sin congelar la UI). */
import { simulateThrow } from './physics.js';

self.onmessage = (e) => {
  const { id, payload } = e.data;
  try {
    const sim = simulateThrow(payload);
    self.postMessage({ id, sim }, sim.tracks.map((t) => t.buffer));
  } catch (err) {
    self.postMessage({ id, error: String(err?.stack || err) });
  }
};
