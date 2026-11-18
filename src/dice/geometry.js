/**
 * geometry.js — Geometría REAL de cada dado (datos puros, sin DOM).
 *
 * Para cada tipo se genera:
 *  - vertices: [[x,y,z], ...]
 *  - faces:    [[i,j,k,...], ...]  ordenadas CCW vistas desde fuera
 *  - normals / centers por cara
 *  - slots:    direcciones de lectura (normales de cara o vértices para el d4)
 *  - faceUV:   coordenadas UV de cada vértice de cada cara (cada cara tiene
 *              su propia textura completa → nunca una "lámina" de números)
 *
 * También calcula rotaciones de SIMETRÍA del poliedro: una rotación que
 * lleva el slot A al slot B dejando la forma idéntica. Se usa para orientar
 * la malla visual respecto al cuerpo físico y así garantizar que la cara
 * superior final muestra el valor decidido por el RNG.
 */
import { Vector3, Quaternion } from 'three';
import { DIE_TYPES } from './types.js';

const PHI = (1 + Math.sqrt(5)) / 2;

// ---------------------------------------------------------------- vértices base
function baseVertices(type) {
  switch (type) {
    case 'd4':
      return [[1, 1, 1], [1, -1, -1], [-1, 1, -1], [-1, -1, 1]];
    case 'd6':
    case 'dF': {
      const v = [];
      for (const x of [-1, 1]) for (const y of [-1, 1]) for (const z of [-1, 1]) v.push([x, y, z]);
      return v;
    }
    case 'd8':
      return [[1, 0, 0], [-1, 0, 0], [0, 1, 0], [0, -1, 0], [0, 0, 1], [0, 0, -1]];
    case 'd10': {
      // Trapezoedro pentagonal: 2 polos + anillo de 10 vértices en zigzag.
      // Condición de planaridad de las cometas: h = a·(1+cos36°)/(1−cos36°).
      const a = 0.105;
      const c = Math.cos(Math.PI / 5);
      const h = a * (1 + c) / (1 - c);
      const v = [[0, h, 0], [0, -h, 0]];
      for (let k = 0; k < 10; k++) {
        const ang = (k * Math.PI) / 5;
        v.push([Math.cos(ang), k % 2 === 0 ? a : -a, Math.sin(ang)]);
      }
      return v;
    }
    case 'd12': {
      const v = [];
      for (const x of [-1, 1]) for (const y of [-1, 1]) for (const z of [-1, 1]) v.push([x, y, z]);
      const ip = 1 / PHI;
      for (const s1 of [-1, 1]) for (const s2 of [-1, 1]) {
        v.push([0, s1 * ip, s2 * PHI]);
        v.push([s1 * ip, s2 * PHI, 0]);
        v.push([s1 * PHI, 0, s2 * ip]);
      }
      return v;
    }
    case 'd20': {
      const v = [];
      for (const s1 of [-1, 1]) for (const s2 of [-1, 1]) {
        v.push([0, s1, s2 * PHI]);
        v.push([s1, s2 * PHI, 0]);
        v.push([s2 * PHI, 0, s1]);
      }
      return v;
    }
    default:
      throw new Error(`Tipo de dado desconocido: ${type}`);
  }
}

// ---------------------------------------------------------------- envolvente
/**
 * Encuentra las caras (planos de soporte) de un poliedro convexo dado por sus
 * vértices. O(n^4) pero n ≤ 20, así que es instantáneo y se cachea.
 */
function hullFaces(verts) {
  const P = verts.map((p) => new Vector3(...p));
  const planes = [];
  const eps = 1e-5;
  for (let i = 0; i < P.length; i++)
    for (let j = i + 1; j < P.length; j++)
      for (let k = j + 1; k < P.length; k++) {
        const n = new Vector3().subVectors(P[j], P[i]).cross(new Vector3().subVectors(P[k], P[i]));
        if (n.lengthSq() < 1e-10) continue;
        n.normalize();
        let d = n.dot(P[i]);
        let pos = 0, neg = 0;
        for (const p of P) {
          const s = n.dot(p) - d;
          if (s > eps) pos++; else if (s < -eps) neg++;
        }
        if (pos && neg) continue;           // no es plano de soporte
        if (pos) { n.negate(); d = -d; }    // normal hacia fuera
        if (planes.some((pl) => pl.n.dot(n) > 1 - 1e-6)) continue;
        const idx = [];
        P.forEach((p, m) => { if (Math.abs(n.dot(p) - d) < 1e-4) idx.push(m); });
        planes.push({ n, idx });
      }
  // Ordenar los vértices de cada cara en sentido antihorario visto desde fuera
  return planes.map(({ n, idx }) => {
    const c = new Vector3();
    idx.forEach((m) => c.add(P[m]));
    c.divideScalar(idx.length);
    const u = new Vector3().subVectors(P[idx[0]], c).normalize();
    const r = new Vector3().crossVectors(u, n); // r × u = n
    idx.sort((a, b) => {
      const pa = new Vector3().subVectors(P[a], c), pb = new Vector3().subVectors(P[b], c);
      return Math.atan2(pa.dot(u), pa.dot(r)) - Math.atan2(pb.dot(u), pb.dot(r));
    });
    return idx;
  });
}

// ---------------------------------------------------------------- construcción
const cache = new Map();

/**
 * Devuelve la definición geométrica (cacheada) de un tipo de dado.
 * @param {keyof DIE_TYPES} type
 */
export function getDieGeometry(type) {
  if (cache.has(type)) return cache.get(type);
  const info = DIE_TYPES[type];
  if (!info) throw new Error(`Tipo de dado desconocido: ${type}`);

  // Escalar al radio circunscrito deseado
  let verts = baseVertices(type);
  const maxR = Math.max(...verts.map((p) => Math.hypot(...p)));
  verts = verts.map((p) => p.map((x) => (x / maxR) * info.radius));
  const V = verts.map((p) => new Vector3(...p));

  let faces = hullFaces(verts);
  // Orden estable de caras: por normal (y desc, luego x, luego z)
  const normalOf = (f) => {
    const a = V[f[0]], b = V[f[1]], c = V[f[2]];
    return new Vector3().subVectors(b, a).cross(new Vector3().subVectors(c, a)).normalize();
  };
  faces.sort((fa, fb) => {
    const na = normalOf(fa), nb = normalOf(fb);
    return (nb.y - na.y) || (na.x - nb.x) || (na.z - nb.z);
  });

  // "Arriba" de la textura de cada cara: el primer vértice de la lista.
  // - d10: el polo (vértice más alejado del ecuador) → número alineado con la cometa.
  // - d6/dF: cuadrados → arriba hacia el punto medio de una arista (se trata abajo).
  if (type === 'd10') {
    faces = faces.map((f) => {
      let best = 0;
      f.forEach((m, k) => { if (Math.abs(V[m].y) > Math.abs(V[f[best]].y)) best = k; });
      return [...f.slice(best), ...f.slice(0, best)];
    });
  }

  const normals = faces.map(normalOf);
  const centers = faces.map((f) => {
    const c = new Vector3();
    f.forEach((m) => c.add(V[m]));
    return c.divideScalar(f.length);
  });

  // UV por cara (cada cara usa su textura completa [0,1]²)
  const squareUp = type === 'd6' || type === 'dF';
  const faceUV = faces.map((f, fi) => {
    const c = centers[fi], n = normals[fi];
    const up = squareUp
      ? new Vector3().addVectors(V[f[0]], V[f[1]]).multiplyScalar(0.5).sub(c).normalize()
      : new Vector3().subVectors(V[f[0]], c).normalize();
    const right = new Vector3().crossVectors(up, n);
    let R = 0;
    const loc = f.map((m) => {
      const d = new Vector3().subVectors(V[m], c);
      const x = d.dot(right), y = d.dot(up);
      R = Math.max(R, Math.abs(x), Math.abs(y));
      return [x, y];
    });
    return loc.map(([x, y]) => [0.5 + (0.5 * x) / R, 0.5 + (0.5 * y) / R]);
  });

  // Direcciones de lectura
  const slots = info.reading === 'vertex'
    ? V.map((v) => v.clone().normalize())
    : normals.map((n) => n.clone());

  const geo = {
    type,
    vertices: verts,
    faces,
    normals: normals.map((n) => n.toArray()),
    centers: centers.map((c) => c.toArray()),
    faceUV,
    slots: slots.map((s) => s.toArray()),
    _V: V,
    _slots: slots,
    _sym: new Map(),
  };
  cache.set(type, geo);
  return geo;
}

/** Índice del slot opuesto (dirección ≈ −dir) o -1 si no existe (d4). */
export function oppositeSlot(geo, slot) {
  const s = geo._slots[slot];
  return geo._slots.findIndex((t) => t.dot(s) < -1 + 1e-4);
}

/**
 * Rotación de simetría (en el marco del cuerpo) que lleva el slot `from` al
 * slot `to` y mapea el conjunto de vértices sobre sí mismo.
 * @returns {Quaternion}
 */
export function symmetryRotation(geo, from, to) {
  const key = from * 64 + to;
  if (geo._sym.has(key)) return geo._sym.get(key).clone();
  const a = geo._slots[from], b = geo._slots[to];
  const q1 = new Quaternion().setFromUnitVectors(a, b);
  const V = geo._V;
  const tol = 1e-3 * DIE_TYPES[geo.type].radius;
  // Vértice de referencia no paralelo al eje
  const ref = V.find((v) => Math.abs(v.clone().normalize().dot(a)) < 0.999);
  const refRot = ref.clone().applyQuaternion(q1);
  const project = (v) => v.clone().sub(b.clone().multiplyScalar(v.dot(b)));
  const pr = project(refRot);
  for (const w of V) {
    if (Math.abs(w.dot(b) - refRot.dot(b)) > tol) continue;
    const pw = project(w);
    if (Math.abs(pw.length() - pr.length()) > tol) continue;
    // ángulo con signo alrededor de b
    const ang = Math.atan2(new Vector3().crossVectors(pr, pw).dot(b), pr.dot(pw));
    const q = new Quaternion().setFromAxisAngle(b, ang).multiply(q1);
    const ok = V.every((v) => {
      const r = v.clone().applyQuaternion(q);
      return V.some((u) => u.distanceTo(r) < tol);
    });
    if (ok) {
      geo._sym.set(key, q.clone());
      return q;
    }
  }
  throw new Error(`Sin simetría ${geo.type}: ${from}→${to}`);
}

/**
 * Slot que mira más hacia "arriba" dado un cuaternión de orientación.
 * @param {object} geo
 * @param {{x,y,z,w}} quat  orientación mundo
 * @param {Vector3} [up]
 * @returns {{slot:number, dot:number}}
 */
export function upSlot(geo, quat, up = new Vector3(0, 1, 0)) {
  const q = new Quaternion(quat.x, quat.y, quat.z, quat.w);
  let best = -1, bestDot = -Infinity;
  geo._slots.forEach((s, i) => {
    const d = s.clone().applyQuaternion(q).dot(up);
    if (d > bestDot) { bestDot = d; best = i; }
  });
  return { slot: best, dot: bestDot };
}
