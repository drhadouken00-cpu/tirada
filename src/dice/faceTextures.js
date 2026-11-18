/**
 * faceTextures.js — Texturas POR CARA generadas en canvas.
 *
 * Cada cara de cada dado recibe su propia textura con su número/símbolo
 * (nunca una lámina con todos los números). Si la apariencia define una
 * imagen para ese valor (`faces[value].image`), se dibuja la imagen
 * respetando proporción, transparencia, escala, posición y rotación.
 * Si define `bodyImage`, se usa como material del cuerpo (p. ej. mármol).
 */
import * as THREE from 'three';
import { getDieGeometry } from './geometry.js';
import { slotValues, displayValue, needsUnderline, d4FaceVertexValues } from './faces.js';
import { getLoadedImage, preload, drawImageContain, assetEvents } from '../assets.js';

const matCache = new Map();
const geoCache = new Map();

/** BufferGeometry no indexada: un grupo (material) por cara, UV propias por cara. */
export function getThreeGeometry(type) {
  if (geoCache.has(type)) return geoCache.get(type);
  const g = getDieGeometry(type);
  const pos = [], nor = [], uv = [];
  const geom = new THREE.BufferGeometry();
  let start = 0;
  g.faces.forEach((f, fi) => {
    const n = g.normals[fi];
    const fuv = g.faceUV[fi];
    let count = 0;
    for (let k = 1; k < f.length - 1; k++) {
      for (const idx of [0, k, k + 1]) {
        pos.push(...g.vertices[f[idx]]);
        nor.push(...n);
        uv.push(...fuv[idx]);
        count++;
      }
    }
    geom.addGroup(start, count, fi);
    start += count;
  });
  geom.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  geom.setAttribute('normal', new THREE.Float32BufferAttribute(nor, 3));
  geom.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  geom.computeBoundingSphere();
  geoCache.set(type, geom);
  return geom;
}

// ------------------------------------------------------------------ utilidades de dibujo
function mulberry32(a) {
  return () => {
    a |= 0; a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
function hashStr(s) { let h = 2166136261; for (const c of s) h = Math.imul(h ^ c.charCodeAt(0), 16777619); return h >>> 0; }

function shade(hex, f) {
  const c = new THREE.Color(hex);
  return '#' + c.multiplyScalar(f).getHexString();
}

/** Distancia mínima del centro (0.5,0.5) a los lados del polígono → radio inscrito. */
function inradius(poly) {
  let r = Infinity;
  for (let i = 0; i < poly.length; i++) {
    const [x1, y1] = poly[i], [x2, y2] = poly[(i + 1) % poly.length];
    const dx = x2 - x1, dy = y2 - y1;
    const d = Math.abs(dy * (0.5 - x1) - dx * (0.5 - y1)) / Math.hypot(dx, dy);
    r = Math.min(r, d);
  }
  return r;
}

function drawBody(ctx, S, app, seed) {
  ctx.fillStyle = app.body;
  ctx.fillRect(0, 0, S, S);
  const img = app.bodyImage ? getLoadedImage(app.bodyImage) : null;
  if (img) {
    // "cover": cubrir toda la cara con un recorte distinto por cara
    const rnd = mulberry32(seed);
    // Recorte CUADRADO (sin estirar) distinto por cara, evitando los bordes de la imagen
    const W = img.naturalWidth, H = img.naturalHeight;
    const crop = Math.min(W, H) * 0.6;
    const sx = (W - crop) * (0.12 + 0.76 * rnd());
    const sy = (H - crop) * (0.12 + 0.76 * rnd());
    ctx.drawImage(img, sx, sy, crop, crop, 0, 0, S, S);
    // Suavizar las vetas para que no compitan con los números
    if (app.legibility?.marbleFade) {
      ctx.save(); ctx.globalAlpha = app.legibility.marbleFade; ctx.fillStyle = app.body; ctx.fillRect(0, 0, S, S); ctx.restore();
    }
  } else if (app.pattern === 'marble') {
    // Vetas procedurales provisionales
    const rnd = mulberry32(seed);
    ctx.save();
    ctx.globalAlpha = 0.35;
    ctx.strokeStyle = app.vein || '#ffffff';
    for (let i = 0; i < 7; i++) {
      ctx.lineWidth = S * (0.004 + rnd() * 0.012);
      ctx.beginPath();
      let x = rnd() * S, y = 0;
      ctx.moveTo(x, y);
      while (y < S) { x += (rnd() - 0.5) * S * 0.25; y += S * (0.08 + rnd() * 0.1); ctx.lineTo(x, y); }
      ctx.stroke();
    }
    ctx.restore();
  }
}

function drawBevel(ctx, S, poly, body) {
  // Borde ligeramente oscuro: sugiere arista biselada y mejora la lectura
  ctx.save();
  ctx.beginPath();
  poly.forEach(([u, v], i) => (i ? ctx.lineTo(u * S, (1 - v) * S) : ctx.moveTo(u * S, (1 - v) * S)));
  ctx.closePath();
  ctx.lineWidth = S * 0.035;
  ctx.strokeStyle = shade(body, 0.72);
  ctx.stroke();
  ctx.restore();
}

/**
 * Placa + halo de legibilidad detrás de una imagen de cara. Se dibuja una
 * silueta difuminada (sombra del canal alfa) y luego el PNG intacto encima:
 * no se deforma ni se recolorea la imagen del usuario.
 */
function drawImageLegible(ctx, img, cx, cy, size, spec, leg) {
  if (leg?.plate) {
    const g = ctx.createRadialGradient(cx, cy, size * 0.05, cx, cy, size * 0.62);
    g.addColorStop(0, leg.plate);
    g.addColorStop(0.7, leg.plate);
    g.addColorStop(1, 'rgba(0,0,0,0)');
    ctx.fillStyle = g;
    ctx.beginPath(); ctx.arc(cx, cy, size * 0.62, 0, Math.PI * 2); ctx.fill();
  }
  if (leg?.glow) {
    ctx.save();
    ctx.shadowColor = leg.glow;
    ctx.shadowBlur = ctx.canvas.width * (leg.glowBlur || 0.04);
    for (let i = 0; i < 2; i++) drawImageContain(ctx, img, cx, cy, size, spec);
    ctx.restore();
  }
  drawImageContain(ctx, img, cx, cy, size, spec);
}

/** Símbolos vectoriales provisionales (V5): ankh, crítico, calavera, crítico de Hambre. */
function drawVectorSymbol(ctx, name, size, ink, body) {
  if (name === 'blank') return;
  const s = size;
  ctx.fillStyle = ink;
  ctx.strokeStyle = ink;
  const ankh = (scale = 1) => {
    const k = s * scale;
    ctx.lineWidth = k * 0.1;
    ctx.beginPath(); ctx.ellipse(0, -k * 0.22, k * 0.13, k * 0.17, 0, 0, Math.PI * 2); ctx.stroke();
    ctx.fillRect(-k * 0.05, -k * 0.06, k * 0.1, k * 0.46);   // tallo
    ctx.fillRect(-k * 0.26, -k * 0.06, k * 0.52, k * 0.09);  // travesaño
  };
  const burst = (r0, r1, n) => {
    ctx.lineWidth = s * 0.045;
    for (let i = 0; i < n; i++) {
      const a = (i / n) * Math.PI * 2 + Math.PI / n;
      ctx.beginPath(); ctx.moveTo(Math.cos(a) * r0, Math.sin(a) * r0); ctx.lineTo(Math.cos(a) * r1, Math.sin(a) * r1); ctx.stroke();
    }
  };
  if (name === 'ankh') ankh(0.95);
  else if (name === 'crit') {
    ankh(0.72);
    burst(s * 0.36, s * 0.48, 8);
  } else if (name === 'hungerCrit') {
    ankh(0.66);
    burst(s * 0.36, s * 0.48, 8);
    // colmillos
    for (const x of [-0.15, 0.15]) {
      ctx.beginPath(); ctx.moveTo(s * (x - 0.06), s * 0.16); ctx.lineTo(s * (x + 0.06), s * 0.16); ctx.lineTo(s * x, s * 0.34); ctx.closePath(); ctx.fill();
    }
  } else if (name === 'skull') {
    ctx.beginPath(); ctx.ellipse(0, -s * 0.08, s * 0.3, s * 0.27, 0, 0, Math.PI * 2); ctx.fill();
    ctx.fillRect(-s * 0.17, s * 0.1, s * 0.34, s * 0.2);
    ctx.fillStyle = body;
    for (const x of [-0.12, 0.12]) { ctx.beginPath(); ctx.ellipse(s * x, -s * 0.08, s * 0.08, s * 0.09, 0, 0, Math.PI * 2); ctx.fill(); }
    ctx.beginPath(); ctx.moveTo(0, s * 0.02); ctx.lineTo(-s * 0.04, s * 0.1); ctx.lineTo(s * 0.04, s * 0.1); ctx.closePath(); ctx.fill();
    for (const x of [-0.09, 0, 0.09]) ctx.fillRect(s * (x - 0.012), s * 0.2, s * 0.024, s * 0.1);
  }
}

function drawSymbol(ctx, type, value, cx, cy, size, app, spec, outline) {
  const ink = app.ink;
  const img = spec?.image ? getLoadedImage(spec.image) : null;
  if (img) {
    // Halo por cara (p. ej. ankh negro sobre Hambre roja) además de la legibilidad del color
    const leg = spec.glow ? { ...(app.legibility || {}), glow: spec.glow, glowBlur: spec.glowBlur } : app.legibility;
    drawImageLegible(ctx, img, cx, cy, size, spec, leg);
    return;
  }
  if (spec?.image) preload(spec.image); // se redibujará al cargar
  ctx.save();
  ctx.translate(cx, cy);
  ctx.rotate(((spec?.rotation || 0) * Math.PI) / 180);
  ctx.fillStyle = ink;
  if (spec?.symbol) {
    drawVectorSymbol(ctx, spec.symbol, size, ink, app.body);
  } else if (type === 'dF') {
    // Símbolos Fate como formas (nítidos a cualquier resolución). 0 = cara lisa.
    const L = size * 0.7, T = size * 0.17;
    if (value !== 0) ctx.fillRect(-L / 2, -T / 2, L, T);
    if (value > 0) ctx.fillRect(-T / 2, -L / 2, T, L);
  } else {
    const txt = displayValue(type, value);
    const fs = size * (txt.length > 1 ? 0.72 : 0.9);
    const ns = app.numberStyle;
    ctx.font = `${ns?.weight || 700} ${fs}px ${ns?.font || '"Trebuchet MS", "Segoe UI", system-ui, sans-serif'}`;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    if (ns) {
      // Número con canto (p. ej. Veritas: azul profundo con borde plateado y sombra suave)
      const under = needsUnderline(type, value) ? ctx.measureText(txt).width : 0;
      const shapes = (fn) => { fn((c) => c.fillText(txt, 0, fs * 0.04), (c) => c.strokeText(txt, 0, fs * 0.04)); };
      ctx.lineJoin = 'round';
      if (ns.shadow) { ctx.save(); ctx.shadowColor = ns.shadow; ctx.shadowBlur = fs * 0.12; ctx.shadowOffsetY = fs * 0.03; }
      ctx.lineWidth = fs * (ns.edgeWidth || 0.1);
      ctx.strokeStyle = ns.edge || '#ffffff';
      shapes((_, stroke) => stroke(ctx));
      if (under) { ctx.strokeRect(-under / 2, fs * 0.45, under, fs * 0.08); }
      if (ns.shadow) ctx.restore();
      ctx.fillStyle = ns.fill || ink;
      shapes((fill) => fill(ctx));
      if (under) ctx.fillRect(-under / 2, fs * 0.45, under, fs * 0.08);
      ctx.restore();
      return;
    }
    if (outline) { ctx.lineWidth = fs * 0.08; ctx.strokeStyle = outline; ctx.strokeText(txt, 0, fs * 0.04); }
    ctx.fillText(txt, 0, fs * 0.04);
    if (needsUnderline(type, value)) {
      const w = ctx.measureText(txt).width;
      ctx.fillRect(-w / 2, fs * 0.45, w, fs * 0.07);
    }
  }
  ctx.restore();
}

const HIGHLIGHT = '#ffd166';
/** Editor de caras: contorno luminoso de la cara que se está editando. */
function drawHighlight(ctx, S, poly) {
  ctx.save();
  ctx.beginPath();
  poly.forEach(([u, v], i) => (i ? ctx.lineTo(u * S, (1 - v) * S) : ctx.moveTo(u * S, (1 - v) * S)));
  ctx.closePath();
  ctx.shadowColor = HIGHLIGHT; ctx.shadowBlur = S * 0.05;
  ctx.lineWidth = S * 0.045; ctx.strokeStyle = HIGHLIGHT;
  ctx.stroke();
  ctx.restore();
}

/**
 * Dibuja la textura de UNA cara.
 * @param {HTMLCanvasElement} canvas
 */
function paintFace(canvas, type, faceIndex, app) {
  const S = canvas.width;
  const ctx = canvas.getContext('2d');
  const g = getDieGeometry(type);
  const poly = g.faceUV[faceIndex];
  const tile = app.faceTiles?.length ? getLoadedImage(app.faceTiles[faceIndex % app.faceTiles.length]) : null;
  if (tile) {
    // Fondo por cara ya ajustado a la cometa (marco a lo largo de las aristas): sin bisel añadido
    ctx.drawImage(tile, 0, 0, S, S);
  } else {
    drawBody(ctx, S, app, hashStr(`${app.colorId}|${type}|${faceIndex}`));
    drawBevel(ctx, S, poly, app.body);
  }
  const r = inradius(poly) * S;
  const outline = app.pattern === 'marble' ? shade(app.body, 0.4) : null;
  if (type === 'd4') {
    // d4 clásico: tres números, cada uno junto a su vértice y orientado hacia él
    const vals = d4FaceVertexValues()[faceIndex];
    poly.forEach(([u, v], k) => {
      const px = u * S, py = (1 - v) * S;
      const cx = S / 2 + (px - S / 2) * 0.52, cy = S / 2 + (py - S / 2) * 0.52;
      const rot = Math.atan2(px - S / 2, -(py - S / 2)) * 180 / Math.PI;
      const spec = { ...(app.faces?.[vals[k]] || {}) };
      spec.rotation = (spec.rotation || 0) + rot;
      if (spec.highlight) {   // editor: anillo alrededor del número resaltado
        ctx.save(); ctx.strokeStyle = HIGHLIGHT; ctx.lineWidth = S * 0.02;
        ctx.beginPath(); ctx.arc(cx, cy, r * 0.62, 0, Math.PI * 2); ctx.stroke(); ctx.restore();
      }
      drawSymbol(ctx, type, vals[k], cx, cy, r * 0.95, app, spec, outline);
    });
  } else {
    const value = slotValues(type)[faceIndex];
    const spec = app.faces?.[value];
    if (spec?.highlight) drawHighlight(ctx, S, poly);
    // d10: la cometa es estrecha; los PNG con halo admiten una caja algo mayor
    const box = r * 2 * (type === 'd10' ? (spec?.image ? 1.05 : 0.9) : 0.82);
    // En el d10 la cometa es alargada: desplazar ligeramente hacia la parte ancha
    const cy = type === 'd10' ? S * 0.56 : S / 2;
    drawSymbol(ctx, type, value, S / 2, cy, box, app, spec, outline);
  }
}

/**
 * Materiales (uno por cara) para un tipo de dado y una apariencia.
 * @param {string} type
 * @param {{colorId:string, body:string, ink:string, pattern?:string, vein?:string, bodyImage?:string, faces?:object}} app
 * @param {'alta'|'reducida'} quality
 */
export function getDieMaterials(type, app, quality = 'alta') {
  const key = `${type}|${quality}|${JSON.stringify(app)}`;
  if (matCache.has(key)) return matCache.get(key);
  // Límite de caché (el editor genera muchas variantes al mover los deslizadores)
  if (matCache.size > 160) {
    const [oldKey, oldMats] = matCache.entries().next().value;
    matCache.delete(oldKey);
    oldMats.forEach((m) => { m.map?.dispose(); m.dispose(); });
  }
  // Caras con PNG o mármol: más resolución para que los detalles se lean
  const rich = app.bodyImage || app.faceTiles?.length || Object.values(app.faces || {}).some((f) => f?.image);
  // Móvil: un dado ocupa ~60–90 px CSS (≈ 150–250 px reales); 384² basta para PNG/mármol
  // (−44 % de memoria por cara frente a 512²). Escritorio: 512².
  const small = typeof window !== 'undefined' && Math.min(window.screen?.width || 9999, window.screen?.height || 9999) < 600;
  const S = quality === 'alta' ? (rich ? (small ? 384 : 512) : 256) : 128;
  const g = getDieGeometry(type);
  const entries = g.faces.map((_, fi) => {
    const canvas = document.createElement('canvas');
    canvas.width = canvas.height = S;
    paintFace(canvas, type, fi, app);
    const tex = new THREE.CanvasTexture(canvas);
    tex.colorSpace = THREE.SRGBColorSpace;
    tex.anisotropy = quality === 'alta' ? 4 : 1;
    const mat = quality === 'alta'
      ? new THREE.MeshStandardMaterial({ map: tex, roughness: app.pattern === 'marble' ? 0.25 : 0.42, metalness: 0.02 })
      : new THREE.MeshLambertMaterial({ map: tex });
    return { canvas, tex, mat, fi };
  });
  const mats = entries.map((e) => e.mat);
  matCache.set(key, mats);

  // Hook de assets: redibujar cuando lleguen las imágenes de cara / cuerpo
  const paths = new Set([app.bodyImage, ...(app.faceTiles || []), ...Object.values(app.faces || {}).map((f) => f?.image)].filter(Boolean));
  if (paths.size) {
    const onLoad = (e) => {
      if (!paths.has(e.detail)) return;
      entries.forEach((en) => { paintFace(en.canvas, type, en.fi, app); en.tex.needsUpdate = true; });
      assetEvents.dispatchEvent(new Event('repaint'));
    };
    assetEvents.addEventListener('loaded', onLoad);
    paths.forEach((p) => preload(p));
  }
  return mats;
}
