/**
 * physics.js — Simulación de lanzamiento con cannon-es (sin DOM: funciona en
 * navegador, Web Worker y Node para los tests).
 *
 * Flujo:
 *  1. El RNG ya ha decidido el valor de cada dado (`target`).
 *  2. Se simula el lanzamiento COMPLETO por adelantado a paso fijo y se graba
 *     la trayectoria (posición + cuaternión por fotograma) y los impactos.
 *  3. Al reposar, se detecta el slot superior de cada cuerpo y se calcula una
 *     rotación de SIMETRÍA del poliedro (`meshOffset`) que se aplica a la malla
 *     visual respecto al cuerpo: la forma es idéntica, pero la cara superior
 *     pasa a ser la del valor decidido. Así el dado "aterriza" en su resultado
 *     sin saltos al final y sin que la física influya en la probabilidad.
 *
 * La aleatoriedad del lanzamiento (posiciones, giros) es SÓLO cosmética.
 */
import * as CANNON from 'cannon-es';
import { Quaternion, Vector3 } from 'three';
import { getDieGeometry, symmetryRotation, upSlot } from './dice/geometry.js';
import { slotForValue, slotValues } from './dice/faces.js';
import { randomFloat } from './rng.js';

export const FPS = 60;
const SUBSTEPS = 2;
const COCKED_DOT = 0.97;   // cara superior a > ~14° de la horizontal → dado «montado»
const MAX_NUDGES = 3;      // (antes 2) — 3.ª pasada: menos dados apoyados en pared/vecinos
const NUDGE_DOT = 0.97;   // se corrigen todos los «montados» (> ~14°; antes sólo > ~18°)
const GRAVITY = -9.82 * 3; // unidades ≈ 1 dado; gravedad aumentada para un rodar "real"

export const DEFAULT_PHYSICS = { force: 6, angle: 0, friction: 0.35, restitution: 0.35, torque: 6 };

/**
 * Bandeja para n dados: la base (según la pantalla) crece con la reserva para que TODOS
 * puedan quedar planos. Cada dado necesita ≈ 9,5 u² (huella ≈ 2,1² con holgura); con 20 dados
 * la bandeja base (≈ 85–105 u²) estaba casi llena → dados apoyados unos en otros (inclinados).
 */
export function trayForCount(base, n) {
  const need = Math.max(0, n) * 9.5;
  const k = Math.max(1, Math.sqrt(need / (base.w * base.d)));
  return k === 1 ? base : { w: +(base.w * k).toFixed(2), d: +(base.d * k).toFixed(2) };
}

const shapeCache = new Map();
function shapeFor(type) {
  if (shapeCache.has(type)) return shapeCache.get(type);
  const g = getDieGeometry(type);
  const shape = new CANNON.ConvexPolyhedron({
    vertices: g.vertices.map((v) => new CANNON.Vec3(...v)),
    faces: g.faces.map((f) => [...f]),
  });
  shapeCache.set(type, shape);
  return shape;
}

/**
 * Simula una tirada.
 * @param {object} o
 * @param {{type:string, target:number}[]} o.dice
 * @param {object} [o.settings]  fuerza, ángulo, fricción, rebote, torque
 * @param {{w:number, d:number}} [o.tray]
 * @param {number} [o.maxSeconds]
 * @param {() => number} [o.random]  aleatoriedad cosmética
 * @param {{type:string,pos:number[],quat:number[]}[]} [o.obstacles]  dados quietos en la bandeja
 */
export function simulateThrow({ dice, settings = DEFAULT_PHYSICS, tray = { w: 13, d: 9 }, maxSeconds = 8, random = randomFloat, attempts = 2, obstacles = [] }) {
  let best = null;
  for (let a = 0; a < attempts; a++) {
    const sim = runOnce(dice, { ...DEFAULT_PHYSICS, ...settings }, tray, maxSeconds, random, obstacles);
    // Calidad de reposo: el dado "peor apoyado" (dot del slot superior)
    sim.flatness = Math.min(...sim.rest.map((r) => r.dot));
    if (!best || sim.flatness > best.flatness) best = sim;
    if (sim.flatness > COCKED_DOT) break; // todos planos: listo
  }
  // Rotación de la malla respecto al cuerpo para mostrar el valor decidido
  best.meshOffsets = dice.map((d, i) => {
    const geo = getDieGeometry(d.type);
    const from = slotForValue(d.type, d.target);
    return symmetryRotation(geo, from, best.rest[i].slot).toArray(); // [x,y,z,w]
  });
  return best;
}

function runOnce(dice, s, tray, maxSeconds, random, obstacles = []) {
  const world = new CANNON.World({ gravity: new CANNON.Vec3(0, GRAVITY, 0) });
  world.allowSleep = true;
  world.broadphase = new CANNON.SAPBroadphase(world);
  world.solver.iterations = 12;

  const mDie = new CANNON.Material('dado');
  const mFloor = new CANNON.Material('tapete');
  const mWall = new CANNON.Material('pared');
  world.addContactMaterial(new CANNON.ContactMaterial(mDie, mFloor, { friction: s.friction, restitution: s.restitution }));
  world.addContactMaterial(new CANNON.ContactMaterial(mDie, mWall, { friction: s.friction * 0.5, restitution: Math.min(0.95, s.restitution + 0.2) }));
  world.addContactMaterial(new CANNON.ContactMaterial(mDie, mDie, { friction: s.friction * 0.6, restitution: Math.min(0.95, s.restitution + 0.1) }));

  // Suelo + 4 paredes + techo invisibles (planos infinitos: nada escapa)
  const addPlane = (mat, kind, pos, axis, ang) => {
    const b = new CANNON.Body({ mass: 0, material: mat, shape: new CANNON.Plane() });
    b.position.set(...pos);
    if (axis) b.quaternion.setFromAxisAngle(new CANNON.Vec3(...axis), ang);
    b.kind = kind;
    world.addBody(b);
  };
  const hw = tray.w / 2, hd = tray.d / 2;
  addPlane(mFloor, 'mesa', [0, 0, 0], [1, 0, 0], -Math.PI / 2);
  addPlane(mWall, 'pared', [-hw, 0, 0], [0, 1, 0], Math.PI / 2);
  addPlane(mWall, 'pared', [hw, 0, 0], [0, 1, 0], -Math.PI / 2);
  addPlane(mWall, 'pared', [0, 0, -hd], [0, 1, 0], 0);
  addPlane(mWall, 'pared', [0, 0, hd], [0, 1, 0], Math.PI);
  addPlane(mWall, 'pared', [0, 14, 0], [1, 0, 0], Math.PI / 2);

  // Dados ya en reposo de una oleada anterior (repeticiones de 10, Voluntad): obstáculos fijos
  for (const o of obstacles) {
    const b = new CANNON.Body({ mass: 0, material: mDie, shape: shapeFor(o.type) });
    b.position.set(...o.pos);
    b.quaternion.set(...o.quat);
    b.kind = 'dado-quieto';
    world.addBody(b);
  }

  // Dirección de lanzamiento (ángulo en el plano de la mesa)
  // Bandeja vertical (móvil): se lanza a lo largo del lado LARGO (antes chocaban de inmediato con la pared)
  const portrait = tray.d > tray.w * 1.15;
  const ang = (((s.angle || 0) + (portrait ? 90 : 0)) * Math.PI) / 180;
  const dir = new Vector3(Math.cos(ang), 0, Math.sin(ang));
  const perp = new Vector3(-dir.z, 0, dir.x);
  // Punto de salida: borde opuesto a la dirección, dentro de la bandeja
  const reach = Math.min(Math.abs(dir.x) > 1e-6 ? (hw - 1.7) / Math.abs(dir.x) : Infinity,
                         Math.abs(dir.z) > 1e-6 ? (hd - 1.7) / Math.abs(dir.z) : Infinity);
  const start = dir.clone().multiplyScalar(-reach);
  const lateralSpan = Math.min(Math.abs(perp.x) > 1e-6 ? (hw - 1.4) / Math.abs(perp.x) : Infinity,
                               Math.abs(perp.z) > 1e-6 ? (hd - 1.4) / Math.abs(perp.z) : Infinity);

  const n = dice.length;
  // «Puñado» de dados: columnas a lo ancho, filas hacia delante y capas en altura limitadas
  // (antes, con 20 dados se apilaban hasta y≈21, POR ENCIMA del techo invisible en y=14).
  const SP = 2.4;   // > 2 × radio circunscrito máximo (d4 ≈ 1.19): sin solapes al nacer
  const cols = Math.max(1, Math.min(n, Math.floor((lateralSpan * 2) / SP) + 1));
  const depth = Math.max(1, Math.min(3, Math.floor((reach * 2 - 1) / SP) + 1));
  const perLayer = cols * depth;
  const bodies = dice.map((d, i) => {
    const b = new CANNON.Body({ mass: 1, material: mDie, shape: shapeFor(d.type) });
    b.linearDamping = 0.12;
    b.angularDamping = 0.12;
    b.allowSleep = true;
    b.sleepSpeedLimit = 0.2;
    b.sleepTimeLimit = 0.2;
    b.kind = 'dado';
    b.dieIndex = i;
    const layer = Math.floor(i / perLayer), j = i % perLayer;
    const inLayer = Math.min(perLayer, n - layer * perLayer);
    const lc = Math.min(cols, inLayer);
    const col = j % cols, row = Math.floor(j / cols);
    const lat = lc > 1 ? (col / (lc - 1) - 0.5) * 2 * Math.min(lateralSpan, (lc - 1) * SP / 2) : 0;
    const p = start.clone()
      .add(perp.clone().multiplyScalar(lat + (random() - 0.5) * 0.3))
      .add(dir.clone().multiplyScalar(row * SP + (layer % 2) * SP * 0.5));
    b.position.set(p.x, Math.min(2.4 + layer * SP + random() * 0.4, 12.6), p.z);
    const q = new Quaternion().setFromAxisAngle(new Vector3(random() - 0.5, random() - 0.5, random() - 0.5).normalize(), random() * Math.PI * 2);
    b.quaternion.set(q.x, q.y, q.z, q.w);
    const speed = 3 + s.force * 1.5 * (0.85 + random() * 0.3);
    const v = dir.clone().multiplyScalar(speed).add(perp.clone().multiplyScalar((random() - 0.5) * 2.5));
    b.velocity.set(v.x, -1 - random() * 2, v.z);
    const t = s.torque * 3;
    b.angularVelocity.set((random() - 0.5) * 2 * t, (random() - 0.5) * 2 * t, (random() - 0.5) * 2 * t);
    world.addBody(b);
    return b;
  });

  // Impactos para el sonido (limitados por dado)
  const events = [];
  const lastHit = new Array(n).fill(-99);
  let frame = 0;
  bodies.forEach((b, i) => b.addEventListener('collide', (e) => {
    const v = Math.abs(e.contact.getImpactVelocityAlongNormal());
    if (v < 0.8 || frame - lastHit[i] < 4) return;
    const other = e.body === b ? e.target : e.body;
    if (other.kind === 'dado' && other.dieIndex < i) return; // un solo evento por par
    lastHit[i] = frame;
    events.push({ frame, die: i, strength: v, kind: other.kind || 'mesa' });
  }));

  let maxFrames = Math.round(maxSeconds * FPS);
  const tracks = bodies.map(() => []);
  const UP = new Vector3(0, 1, 0);
  const tilted = () => bodies.map((b, i) => ({ b, i, u: upSlot(getDieGeometry(dice[i].type), b.quaternion) })).filter((r) => r.u.dot < NUDGE_DOT);
  let calm = 0, nudges = 0, lastNudge = -999;
  for (frame = 0; frame < maxFrames; frame++) {
    // Amortiguación progresiva: evita dados que "bailan" eternamente
    if (frame === Math.round(2.5 * FPS) || frame === 4 * FPS) {
      const d = frame === 4 * FPS ? 0.7 : 0.35;
      bodies.forEach((b) => { b.linearDamping = d; b.angularDamping = d; });
    }
    for (let k = 0; k < SUBSTEPS; k++) world.step(1 / (FPS * SUBSTEPS));
    let moving = false;
    bodies.forEach((b, i) => {
      tracks[i].push(b.position.x, b.position.y, b.position.z, b.quaternion.x, b.quaternion.y, b.quaternion.z, b.quaternion.w);
      if (b.sleepState !== CANNON.Body.SLEEPING &&
          (b.velocity.lengthSquared() > 0.02 || b.angularVelocity.lengthSquared() > 0.06)) moving = true;
    });
    calm = moving ? 0 : calm + 1;
    // Dados casi quietos pero sin terminar (balanceo lento tras los 6 s): se dan por quietos
    const late = frame > 4.5 * FPS && frame - lastNudge > 0.6 * FPS; // tras un vuelco, 0,6 s de margen (antes 1 s)
    if (calm > 12 || late && bodies.every((b) => b.velocity.lengthSquared() < 0.05 && b.angularVelocity.lengthSquared() < 0.2)) {
      // Dados «montados» (apoyados en otro o en la pared, cara superior ambigua): pequeño vuelco
      // hacia su cara más cercana, como cuando un dado inclinado acaba de caer. Máx. 2 veces.
      const bad = nudges < MAX_NUDGES ? tilted() : [];
      if (!bad.length) { frame++; break; }
      nudges++;
      lastNudge = frame;
      calm = 0;
      for (const { b, i, u } of bad) {
        const sw = getDieGeometry(dice[i].type)._slots[u.slot].clone()
          .applyQuaternion(new Quaternion(b.quaternion.x, b.quaternion.y, b.quaternion.z, b.quaternion.w));
        const axis = new Vector3().crossVectors(sw, UP);
        if (axis.lengthSq() < 1e-6) axis.set(1, 0, 0);
        axis.normalize().multiplyScalar(3.2 + random() * 1.2);
        b.wakeUp();
        b.linearDamping = b.angularDamping = 0.35;
        // salto pequeño alejándose del dado más cercano (lo que suele sostenerlo) y del borde
        let ox = -b.position.x * 0.18, oz = -b.position.z * 0.18, best = Infinity;   // también lejos de la pared
        for (const o of bodies) {
          if (o === b) continue;
          const dx = b.position.x - o.position.x, dz = b.position.z - o.position.z, d2 = dx * dx + dz * dz;
          if (d2 < best) { best = d2; if (d2 < 6.25) { const dd = Math.sqrt(d2) || 1; ox += (dx / dd) * 1.3; oz += (dz / dd) * 1.3; } }
        }
        b.velocity.set(ox + (random() - 0.5) * 0.5, 2.3 + random() * 0.6, oz + (random() - 0.5) * 0.5);
        b.angularVelocity.set(axis.x, axis.y, axis.z);
      }
      maxFrames = Math.min(maxFrames + 2 * FPS, Math.round((maxSeconds + 4) * FPS));
    }
  }
  const rest = bodies.map((b, i) => upSlot(getDieGeometry(dice[i].type), b.quaternion));
  return {
    frameCount: frame,
    tracks: tracks.map((t) => Float32Array.from(t)),
    events,
    rest,
  };
}

/** Lee el valor visible final (cuerpo · offset de malla) — usado en tests y verificación. */
export function visibleValue(type, bodyQuat, meshOffset) {
  const q = new Quaternion(...bodyQuat).multiply(new Quaternion(...meshOffset));
  const { slot } = upSlot(getDieGeometry(type), q);
  return slotValues(type)[slot];
}

/**
 * Orientación en reposo que muestra `value` arriba (para «Reproducir resultado»
 * sin simular). Devuelve {quat:[x,y,z,w], lift} donde lift es la altura del centro.
 */
export function restingPose(type, value, yaw = 0) {
  const geo = getDieGeometry(type);
  const slot = slotForValue(type, value);
  const q = new Quaternion().setFromUnitVectors(new Vector3(...geo.slots[slot]), new Vector3(0, 1, 0));
  q.premultiply(new Quaternion().setFromAxisAngle(new Vector3(0, 1, 0), yaw));
  const lift = -Math.min(...geo.vertices.map((v) => new Vector3(...v).applyQuaternion(q).y));
  return { quat: q.toArray(), lift };
}
