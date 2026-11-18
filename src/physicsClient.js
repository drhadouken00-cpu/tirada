/** Cliente de la simulación: usa un Web Worker si es posible; si no, el hilo principal. */
import { simulateThrow } from './physics.js';

let worker = null;
let seq = 0;
const pending = new Map();

function getWorker() {
  if (worker !== null) return worker;
  try {
    worker = new Worker(new URL('./physics.worker.js', import.meta.url), { type: 'module' });
    worker.onmessage = (e) => {
      const p = pending.get(e.data.id);
      if (!p) return;
      pending.delete(e.data.id);
      e.data.error ? p.reject(new Error(e.data.error)) : p.resolve(e.data.sim);
    };
    // Si el worker falla, las tiradas pendientes se simulan en el hilo principal (antes esperaban 10 s)
    worker.onerror = () => {
      worker = false;
      for (const [id, p] of pending) { pending.delete(id); p.resolve(simulateThrow(p.payload)); }
    };
  } catch { worker = false; }
  return worker;
}

export function simulate(payload) {
  const w = getWorker();
  if (!w) return Promise.resolve(simulateThrow(payload));
  return new Promise((resolve, reject) => {
    const id = ++seq;
    pending.set(id, { resolve, reject, payload });
    w.postMessage({ id, payload });
    // Salvaguarda: si el worker no responde, simular en el hilo principal. 30 s (antes 10 s): en un
    // móvil lento una reserva grande podía tardar > 10 s y se simulaba DOS veces (y se congelaba la UI).
    setTimeout(() => {
      if (pending.has(id)) { pending.delete(id); resolve(simulateThrow(payload)); }
    }, 30000);
  });
}
