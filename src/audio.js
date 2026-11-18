/**
 * audio.js — Sonidos de impacto sintetizados con WebAudio (sin archivos).
 * Se disparan con los eventos de colisión grabados por la física, por lo que
 * están sincronizados con la animación. Volumen y activación recordados en
 * las preferencias. Preparado para "paquetes" alternativos (`pack`).
 */
const PITCH = { d4: 3400, d6: 2600, d8: 2900, d10: 2700, d12: 2400, d20: 2200, dF: 2600 };

export class DiceAudio {
  constructor({ enabled = true, volume = 0.7, pack = 'resina' } = {}) {
    this.enabled = enabled;
    this.volume = volume;
    this.pack = pack;
    this.ctx = null;
    this._recent = [];
  }

  /** Debe llamarse en un gesto del usuario (política de autoplay). */
  unlock() {
    if (this.ctx) { if (this.ctx.state === 'suspended') this.ctx.resume(); return; }
    const AC = globalThis.AudioContext || globalThis.webkitAudioContext;
    if (!AC) return;
    this.ctx = new AC();
    this.master = this.ctx.createGain();
    this.master.gain.value = this.volume;
    this.master.connect(this.ctx.destination);
    // Buffer de ruido reutilizable
    const len = Math.floor(this.ctx.sampleRate * 0.12);
    this.noise = this.ctx.createBuffer(1, len, this.ctx.sampleRate);
    const ch = this.noise.getChannelData(0);
    for (let i = 0; i < len; i++) ch[i] = Math.random() * 2 - 1;
  }

  setVolume(v) { this.volume = v; if (this.master) this.master.gain.value = v; }
  setEnabled(on) { this.enabled = on; }

  /**
   * @param {{strength:number, kind:'dado'|'mesa'|'pared'}} ev
   * @param {string} dieType
   */
  impact(ev, dieType = 'd6') {
    if (!this.enabled || !this.ctx || this.volume <= 0) return;
    const now = this.ctx.currentTime;
    // Limitar voces simultáneas
    this._recent = this._recent.filter((t) => now - t < 0.05);
    if (this._recent.length > 6) return;
    this._recent.push(now);

    const amp = Math.min(1, ev.strength / 9);
    const src = this.ctx.createBufferSource();
    src.buffer = this.noise;
    src.playbackRate.value = 0.85 + Math.random() * 0.3;
    const bp = this.ctx.createBiquadFilter();
    bp.type = 'bandpass';
    // Fieltro = golpe sordo; pared = madera; dado-dado = "clac" agudo
    const base = PITCH[dieType] || 2600;
    bp.frequency.value = ev.kind === 'mesa' ? base * 0.35 : ev.kind === 'pared' ? 700 : base;
    bp.Q.value = ev.kind === 'dado' ? 6 : 1.4;
    const g = this.ctx.createGain();
    const peak = amp * (ev.kind === 'mesa' ? 0.9 : ev.kind === 'pared' ? 1.0 : 0.7);
    const dur = ev.kind === 'dado' ? 0.05 : ev.kind === 'pared' ? 0.09 : 0.07;
    g.gain.setValueAtTime(0.0001, now);
    g.gain.exponentialRampToValueAtTime(Math.max(0.0002, peak), now + 0.002);
    g.gain.exponentialRampToValueAtTime(0.0001, now + dur);
    src.connect(bp).connect(g).connect(this.master);
    src.start(now);
    src.stop(now + dur + 0.02);
    // Tono corto para el "clic" de resina en choques dado-dado
    if (ev.kind === 'dado') {
      const o = this.ctx.createOscillator();
      const og = this.ctx.createGain();
      o.frequency.value = base * (1.4 + Math.random() * 0.3);
      og.gain.setValueAtTime(peak * 0.25, now);
      og.gain.exponentialRampToValueAtTime(0.0001, now + 0.03);
      o.connect(og).connect(this.master);
      o.start(now); o.stop(now + 0.04);
    }
  }
}
