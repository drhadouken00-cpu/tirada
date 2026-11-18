/**
 * render.js — Escena Three.js: tapete de fieltro con paredes, luces, sombras
 * y reproducción de la trayectoria precalculada por physics.js.
 *
 * Sólo se renderiza cuando hace falta (animación, cambios, redimensionado)
 * para ahorrar batería. La calidad reducida baja sombras, resolución y
 * texturas, pero NUNCA toca el RNG ni los resultados.
 */
import * as THREE from 'three';
import { getThreeGeometry, getDieMaterials } from './dice/faceTextures.js';
import { FPS } from './physics.js';
import { assetEvents, getLoadedImage, preload } from './assets.js';

import { trayForCount } from './physics.js';

const WALL_H = 0.9;
/** Móvil / táctil (pantalla pequeña o puntero «grueso»): presupuesto de GPU más bajo. */
const isMobileLike = () => {
  try { return globalThis.matchMedia?.('(pointer: coarse)').matches || Math.min(screen.width, screen.height) < 600; } catch { return false; }
};
// Aristas: una geometría por TIPO y un material compartido (antes se creaban por dado y tirada sin liberarse)
const edgeGeoCache = new Map();
let edgeMat = null;
function edgesFor(type) {
  if (!edgeGeoCache.has(type)) edgeGeoCache.set(type, new THREE.EdgesGeometry(getThreeGeometry(type), 10));
  edgeMat ??= new THREE.LineBasicMaterial({ color: '#000000', transparent: true, opacity: 0.18 });
  return new THREE.LineSegments(edgeGeoCache.get(type), edgeMat);
}
const WALL_T = 0.5;

export class TableRenderer {
  /** @param {HTMLElement} container */
  constructor(container, { quality = 'alta', felt = {}, closeUp = false } = {}) {
    this.container = container;
    this.closeUp = closeUp;  // editor de caras: cámara cercana a un único dado
    this.quality = quality;
    this.felt = { color: '#1f5a3d', image: null, scale: 1, ...felt };
    this.tray = { w: 14, d: 9 };
    this.baseTray = this.tray;   // según la proporción de la pantalla; crece con la reserva (trayForCount)
    this.mobile = isMobileLike();
    this.dprScale = 1;           // resolución adaptativa: baja si la animación va lenta
    this._perf = null;
    this.dice = [];          // [{group, inner, type}]
    this.playing = null;
    this._needsRender = true;
    this.topInset = 0;       // px ocupados arriba por el panel «Sistema»
    this.bottomInset = 0;    // px reservados abajo (resultado compacto en móvil)
    this.onPoorPerf = null;  // callback: rendimiento pobre sostenido en calidad alta (main decide si reducir)
    this._slow = 0;

    this.renderer = new THREE.WebGLRenderer({ antialias: true, alpha: false, powerPreference: 'high-performance' });
    this.renderer.outputColorSpace = THREE.SRGBColorSpace;
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = 1.05;
    this.renderer.domElement.setAttribute('aria-hidden', 'true');
    container.appendChild(this.renderer.domElement);

    this.scene = new THREE.Scene();
    this.scene.background = new THREE.Color('#0d0f12');
    this.camera = new THREE.PerspectiveCamera(38, 1, 0.1, 200);

    // Luces
    this.scene.add(new THREE.HemisphereLight('#fff4e0', '#1a1410', 0.9));
    this.sun = new THREE.DirectionalLight('#ffffff', 2.2);
    this.sun.position.set(-6, 16, 8);
    this.sun.shadow.bias = -0.0005;
    this.sun.shadow.normalBias = 0.02;
    this.scene.add(this.sun, this.sun.target);
    const fill = new THREE.PointLight('#ffd9a8', 25, 40);
    fill.position.set(6, 8, -4);
    this.scene.add(fill);

    this.table = new THREE.Group();
    this.scene.add(this.table);
    this.diceRoot = new THREE.Group();
    this.scene.add(this.diceRoot);

    this.setQuality(quality);
    this._buildTable();

    this._ro = new ResizeObserver(() => this.resize());
    this._ro.observe(container);
    this.resize();
    assetEvents.addEventListener('repaint', () => this.invalidate());
    assetEvents.addEventListener('loaded', (e) => { if (e.detail === this.felt.image) { this._buildTable(); } });
    this._loop = this._loop.bind(this);
    requestAnimationFrame(this._loop);
  }

  invalidate() { this._needsRender = true; }

  setQuality(q) {
    this.quality = q;
    const high = q === 'alta';
    this._applyPixelRatio();
    this.renderer.shadowMap.enabled = high;
    this.renderer.shadowMap.type = THREE.PCFShadowMap;
    this.sun.castShadow = high;
    // Sombras: 2048² (16 MB) en escritorio; 1024² (4 MB) en móvil — la bandeja mide ~15 u: sigue nítida
    const sm = high ? (this.mobile ? 1024 : 2048) : 512;
    this.sun.shadow.mapSize.set(sm, sm);
    if (this.sun.shadow.map) { this.sun.shadow.map.dispose(); this.sun.shadow.map = null; }
    this.scene.traverse((o) => { if (o.material) o.material.needsUpdate = true; });
    this.invalidate();
  }

  /** Resolución: DPR del dispositivo con tope (2 escritorio, 1,75 móvil; 1 en calidad reducida) × escala adaptativa. */
  _applyPixelRatio() {
    const cap = this.quality === 'alta' ? (this.mobile ? 1.75 : 2) : 1;
    const pr = Math.max(1, Math.min(window.devicePixelRatio || 1, cap) * this.dprScale);
    if (Math.abs(pr - this.renderer.getPixelRatio()) > 0.01) {
      this.renderer.setPixelRatio(pr);
      if (this.container) { const r = this.container.getBoundingClientRect(); this.renderer.setSize(Math.max(1, r.width), Math.max(1, r.height), false); }
    }
  }

  /**
   * Calidad adaptativa: si durante una animación la mediana del fotograma supera ~28 ms
   * (< 35 fps), se baja la resolución un 20 % (mín. DPR 1). Sólo resolución: mismo aspecto.
   */
  _adapt(dt) {
    const p = this._perf;
    if (!p || dt <= 0 || dt > 400) return;
    p.push(dt);
    if (p.length < 24) return;
    const med = [...p].sort((a, b) => a - b)[p.length >> 1];
    this._perf = [];
    if (med > 28 && this.renderer.getPixelRatio() > 1.01) {
      this.dprScale = Math.max(0.4, this.dprScale * 0.8);
      this._applyPixelRatio();
    }
    // Pobre de verdad (< ~30 fps) varias ventanas seguidas en calidad alta → avisar (una vez por sesión)
    this._slow = med > 34 ? this._slow + 1 : 0;
    if (this._slow >= 3 && this.quality === 'alta' && !this._poorFired) {
      this._poorFired = true;
      this.onPoorPerf?.({ medianMs: med, pixelRatio: this.renderer.getPixelRatio() });
    }
  }

  /** Tamaño de bandeja recomendado según la proporción del contenedor. */
  static traySizeFor(aspect) {
    return aspect >= 1 ? { w: 13, d: Math.max(7.5, Math.min(10, 13 / aspect)) } : { w: Math.max(7, 12 * aspect), d: 12 };
  }

  setTray(tray) {
    if (tray.w === this.tray.w && tray.d === this.tray.d) return;
    this.tray = tray;
    this._buildTable();
    this._fitCamera();
  }

  setFelt(felt) { this.felt = { ...this.felt, ...felt }; this._buildTable(); }

  _feltTexture() {
    const S = this.quality === 'alta' ? 512 : 256;
    const c = document.createElement('canvas');
    c.width = c.height = S;
    const ctx = c.getContext('2d');
    const img = this.felt.image ? getLoadedImage(this.felt.image) : null;
    if (this.felt.image && !img) preload(this.felt.image);
    if (img) ctx.drawImage(img, 0, 0, S, S);
    else {
      ctx.fillStyle = this.felt.color;
      ctx.fillRect(0, 0, S, S);
      // Fibras: ruido fino para aspecto de fieltro
      const id = ctx.getImageData(0, 0, S, S);
      for (let i = 0; i < id.data.length; i += 4) {
        const n = (Math.random() - 0.5) * 22;
        id.data[i] += n; id.data[i + 1] += n; id.data[i + 2] += n;
      }
      ctx.putImageData(id, 0, 0);
    }
    const tex = new THREE.CanvasTexture(c);
    tex.colorSpace = THREE.SRGBColorSpace;
    tex.wrapS = tex.wrapT = THREE.RepeatWrapping;
    tex.repeat.set((this.tray.w / 4) * this.felt.scale, (this.tray.d / 4) * this.felt.scale);
    return tex;
  }

  _buildTable() {
    // Liberar GPU de la mesa anterior (se reconstruye al redimensionar / cambiar de bandeja)
    this.table.traverse((o) => {
      if (o.geometry) o.geometry.dispose();
      if (o.material) { o.material.map?.dispose(); o.material.dispose(); }
    });
    this.table.clear();
    const { w, d } = this.tray;
    const felt = new THREE.Mesh(
      new THREE.PlaneGeometry(w, d),
      new THREE.MeshStandardMaterial({ map: this._feltTexture(), roughness: 0.95, metalness: 0 }),
    );
    felt.rotation.x = -Math.PI / 2;
    felt.receiveShadow = true;
    this.table.add(felt);
    // Paredes de madera
    const wood = new THREE.MeshStandardMaterial({ color: '#5a3a22', roughness: 0.6, metalness: 0.05 });
    const mk = (sx, sz, x, z) => {
      const m = new THREE.Mesh(new THREE.BoxGeometry(sx, WALL_H, sz), wood);
      m.position.set(x, WALL_H / 2, z);
      m.castShadow = m.receiveShadow = true;
      this.table.add(m);
    };
    mk(w + WALL_T * 2, WALL_T, 0, -d / 2 - WALL_T / 2);
    mk(w + WALL_T * 2, WALL_T, 0, d / 2 + WALL_T / 2);
    mk(WALL_T, d, -w / 2 - WALL_T / 2, 0);
    mk(WALL_T, d, w / 2 + WALL_T / 2, 0);
    // Fondo (suelo exterior oscuro)
    const floor = new THREE.Mesh(new THREE.PlaneGeometry(80, 80), new THREE.MeshStandardMaterial({ color: '#15110e', roughness: 1 }));
    floor.rotation.x = -Math.PI / 2;
    floor.position.y = -0.01;
    floor.receiveShadow = true;
    this.table.add(floor);
    // Sombras ajustadas a la bandeja
    const cam = this.sun.shadow.camera;
    const ext = Math.max(w, d) * 0.75;
    cam.left = -ext; cam.right = ext; cam.top = ext; cam.bottom = -ext; cam.near = 1; cam.far = 50;
    cam.updateProjectionMatrix();
    this.invalidate();
  }

  /** Ajusta la distancia de cámara para que toda la bandeja (con paredes) quepa en pantalla. */
  _fitCamera() {
    const { w, d } = this.tray;
    const hw = w / 2 + WALL_T, hd = d / 2 + WALL_T;
    const pts = [];
    for (const x of [-hw, hw]) for (const z of [-hd, hd]) for (const y of [0, WALL_H]) pts.push(new THREE.Vector3(x, y, z));
    const tilt = (20 * Math.PI) / 180; // inclinación respecto a la vertical
    const v = new THREE.Vector3();
    for (let dist = 6; dist < 120; dist += 0.25) {
      this.camera.position.set(0, Math.cos(tilt) * dist, Math.sin(tilt) * dist);
      this.camera.lookAt(0, 0, 0.15 * hd);
      this.camera.updateMatrixWorld();
      if (pts.every((p) => { v.copy(p).project(this.camera); return Math.abs(v.x) <= 0.97 && Math.abs(v.y) <= 0.95; })) break;
    }
    if (this.closeUp) {
      this.camera.position.set(0, 4.4, 2.3);
      this.camera.lookAt(0, 0.55, 0);
      this.camera.updateMatrixWorld();
    }
    this.invalidate();
  }

  /** Reserva espacio arriba (panel «Sistema» superpuesto) para que no tape la bandeja. */
  setTopInset(px) {
    px = Math.round(px);
    if (px === this.topInset) return;
    this.topInset = px;
    this.resize();
  }

  /** Reserva espacio abajo (resultado compacto en móvil) para que la bandeja quede encima. */
  setBottomInset(px) {
    px = Math.round(px);
    if (px === this.bottomInset) return;
    this.bottomInset = px;
    this.resize();
  }

  resize() {
    const r = this.container.getBoundingClientRect();
    const wpx = Math.max(1, r.width), hpx = Math.max(1, r.height);
    const top = Math.min(this.topInset, hpx * 0.35);
    const bottom = Math.min(this.bottomInset, hpx * 0.25);
    const usable = Math.max(1, hpx - top - bottom);
    this.renderer.setSize(wpx, hpx, false);
    // Encuadre calculado sobre la zona útil (entre el panel y el resultado) …
    this.camera.clearViewOffset();
    this.camera.aspect = wpx / usable;
    this.camera.updateProjectionMatrix();
    this.baseTray = TableRenderer.traySizeFor(wpx / usable);
    if (!this.playing) this.setTray(trayForCount(this.baseTray, this.dice.length));
    this._fitCamera();
    // … y desplazado en el lienzo completo
    if (top > 0 || bottom > 0) this.camera.setViewOffset(wpx, usable, 0, -top, wpx, hpx);
    this.camera.updateProjectionMatrix();
    this.invalidate();
  }

  /** Crea las mallas de los dados. appearanceFor(die) → apariencia. */
  setDice(dice, appearanceFor) {
    this.diceRoot.clear();
    this.dice = [];
    // Reservas grandes: bandeja mayor (la física usa this.tray) para que todos queden planos
    if (!this.closeUp) this.setTray(trayForCount(this.baseTray, dice.length));
    this.appendDice(dice, appearanceFor);
  }

  /** Añade dados (ocultos hasta reproducir) sin quitar los que ya están. Devuelve sus índices. */
  appendDice(dice, appearanceFor) {
    const start = this.dice.length;
    this.dice.push(...dice.map((d) => {
      const group = new THREE.Group();
      const inner = new THREE.Mesh(getThreeGeometry(d.type), getDieMaterials(d.type, appearanceFor(d), this.quality));
      inner.castShadow = this.quality === 'alta';
      inner.receiveShadow = this.quality === 'alta';
      group.add(inner);
      if (this.quality === 'alta') {
        inner.add(edgesFor(d.type));
      }
      group.visible = false;
      this.diceRoot.add(group);
      return { group, inner, type: d.type };
    }));
    this.invalidate();
    return dice.map((_, k) => start + k);
  }

  /** Retira dados de la bandeja (p. ej. los que se vuelven a tirar con Voluntad). */
  removeDice(indices) {
    const drop = new Set(indices);
    this.dice.forEach((d, i) => { if (drop.has(i)) this.diceRoot.remove(d.group); });
    this.dice = this.dice.filter((_, i) => !drop.has(i));
    this.invalidate();
  }

  /** Poses actuales (cuerpo) para usarlas como obstáculos de la siguiente oleada. */
  restPoses(indices = null) {
    return (indices || this.dice.map((_, i) => i)).map((i) => {
      const g = this.dice[i].group;
      return { type: this.dice[i].type, pos: g.position.toArray(), quat: g.quaternion.toArray() };
    });
  }

  _applyFrame(sim, f, indices = null) {
    const k = Math.min(f, sim.frameCount - 1) * 7;
    (indices || this.dice.map((_, i) => i)).forEach((di, i) => {
      const d = this.dice[di];
      const t = sim.tracks[i];
      d.group.position.set(t[k], t[k + 1], t[k + 2]);
      d.group.quaternion.set(t[k + 3], t[k + 4], t[k + 5], t[k + 6]);
      d.group.visible = true;
    });
  }

  /**
   * Reproduce una simulación. Devuelve una promesa que se resuelve al reposar.
   * @param {object} sim  resultado de simulateThrow
   * @param {{onImpact?:Function, reducedMotion?:boolean}} opts
   */
  play(sim, { onImpact, reducedMotion = false, indices = null } = {}) {
    // indices: qué dados de la bandeja anima esta simulación (oleadas); el resto queda quieto
    const idx = indices || this.dice.map((_, i) => i);
    idx.forEach((di, i) => this.dice[di].inner.quaternion.fromArray(sim.meshOffsets[i]));
    if (reducedMotion) {
      // Movimiento reducido: mostrar directamente la posición final (mismo resultado)
      this._applyFrame(sim, sim.frameCount - 1, idx);
      this.invalidate();
      return Promise.resolve();
    }
    return new Promise((resolve) => {
      this.playing = { sim, t0: performance.now(), nextEvent: 0, onImpact, resolve, indices: idx };
      this._perf = [];
      this._lastT = 0;
    });
  }

  /** Coloca dados en reposo con orientaciones dadas (Reproducir resultado). */
  showStatic(poses) {
    const n = poses.length;
    const cols = Math.ceil(Math.sqrt(n * (this.tray.w / this.tray.d)));
    const rows = Math.ceil(n / cols);
    const gap = Math.min(2.1, (this.tray.w - 2) / cols, (this.tray.d - 2) / rows);
    this.dice.forEach((d, i) => {
      const c = i % cols, r = Math.floor(i / cols);
      d.inner.quaternion.identity();
      d.group.position.set((c - (cols - 1) / 2) * gap, poses[i].lift, (r - (rows - 1) / 2) * gap);
      d.group.quaternion.fromArray(poses[i].quat);
      d.group.visible = true;
    });
    this.invalidate();
  }

  /** Editor: cámara cercana (true) o encuadre de toda la bandeja (false, tirada de prueba). */
  setCloseUp(on) { this.closeUp = on; this._fitCamera(); }

  /** Editor: gira el dado i con el puntero (rotación en ejes de mundo). */
  rotateDie(i, dx, dy) {
    const g = this.dice[i]?.group;
    if (!g) return;
    const qy = new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), dx);
    const qx = new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(1, 0, 0), dy);
    g.quaternion.premultiply(qy).premultiply(qx);
    this.invalidate();
  }

  /** Cuaterniones mundo de la malla visual (verificación cara visible). */
  visualQuaternions() {
    return this.dice.map((d) => {
      const q = new THREE.Quaternion();
      d.inner.getWorldQuaternion(q);
      return q;
    });
  }

  _loop(now) {
    requestAnimationFrame(this._loop);
    const p = this.playing;
    if (p) {
      if (this._lastT) this._adapt(now - this._lastT);
      this._lastT = now;
      const f = Math.floor(((now - p.t0) / 1000) * FPS);
      this._applyFrame(p.sim, f, p.indices);
      while (p.nextEvent < p.sim.events.length && p.sim.events[p.nextEvent].frame <= f) {
        p.onImpact?.(p.sim.events[p.nextEvent]);
        p.nextEvent++;
      }
      if (f >= p.sim.frameCount - 1) {
        this.playing = null;
        this._perf = null;
        p.resolve();
      }
      this._needsRender = true;
    }
    if (this._needsRender) {
      this._needsRender = false;
      this.renderer.render(this.scene, this.camera);
    }
  }
}
