// Sculpts the horse. Muscles and bones are blended into one smooth skin, which is then bent
// into a pose for each leg, so that a walk, trot or gallop can be mixed from them.
import * as THREE from 'three';
import { BLADE, BRASS, ball, hoop, limb, merge, posable, vec, withDetail, type V3 } from './shapes';

/** The first pose is the base. Each leg (front left, front right, hind left, hind right) can reach, push back and fold. */
const LEGS = ['frontLeft', 'frontRight', 'hindLeft', 'hindRight'] as const;
const MOVES = ['reach', 'push', 'fold'] as const;
type Leg = (typeof LEGS)[number];
type LegPose = `${Leg} ${(typeof MOVES)[number]}`;
type BodyPose = 'stand' | 'nod' | 'stretch' | 'tailStream' | 'tailSwish';
type HorsePose = LegPose | BodyPose;
const HORSE_POSES: HorsePose[] = ['stand', ...LEGS.flatMap((leg) => MOVES.map((move): HorsePose => `${leg} ${move}`)), 'nod', 'stretch', 'tailStream', 'tailSwish'];
/** Blend weights leave out the base pose. */
export const HORSE_WEIGHTS = HORSE_POSES.length - 1;
export const NOD = HORSE_WEIGHTS - 4, STRETCH = HORSE_WEIGHTS - 3, TAIL_STREAM = HORSE_WEIGHTS - 2, TAIL_SWISH = HORSE_WEIGHTS - 1;

// --- The body, as rounded cones: from, to, radius at each end, and how much narrower than deep.
type Cone = [V3, V3, number, number, number?];
const TRUNK: Cone[] = [
  [[0, 1.3, -0.64], [0, 1.325, -0.2], 0.265, 0.232, 0.98], [[0, 1.325, -0.2], [0, 1.265, 0.2], 0.232, 0.272, 0.93],
  [[0, 1.265, 0.2], [0, 1.23, 0.5], 0.272, 0.235, 0.9],
  [[0, 1.47, 0.38], [0, 1.43, -0.02], 0.09, 0.1], [[0.11, 1.26, -0.76], [0.13, 1.08, -0.72], 0.165, 0.13], // withers, buttock
  [[0.12, 1.4, 0.36], [0.155, 1.08, 0.58], 0.13, 0.105], [[0.085, 1.12, 0.66], [0.08, 1.02, 0.6], 0.105, 0.09], // shoulder, breast
  [[0.15, 1.12, 0.5], [0.15, 1.0, 0.45], 0.1, 0.085],
];
const NECK: Cone[] = [
  [[0, 1.33, 0.52], [0, 1.62, 0.79], 0.225, 0.15, 0.62], [[0, 1.62, 0.79], [0, 1.9, 0.99], 0.15, 0.105, 0.66], // neck
  [[0, 1.93, 1.03], [0, 1.83, 1.13], 0.095, 0.108, 0.72], [[0, 1.89, 1.13], [0, 1.6, 1.39], 0.083, 0.052, 0.8], // skull, face
  [[0, 1.8, 1.12], [0, 1.57, 1.33], 0.075, 0.036, 0.72], [[0, 1.585, 1.4], [0, 1.555, 1.375], 0.056, 0.05, 0.95], // jaw, muzzle
  [[0.052, 1.885, 1.15], [0.05, 1.84, 1.2], 0.026, 0.02], // brow
];
/** Joints of a leg: elbow, knee, fetlock, hoof. For a hind leg: stifle, hock, fetlock, hoof, below a fixed hip. */
type Joints = [V3, V3, V3, V3];
const FRONT: Record<'stand' | (typeof MOVES)[number], Joints> = {
  stand: [[0.15, 1.0, 0.46], [0.15, 0.565, 0.5], [0.15, 0.2, 0.485], [0.15, 0.06, 0.54]],
  reach: [[0.15, 1.01, 0.52], [0.15, 0.6, 0.73], [0.15, 0.23, 0.88], [0.15, 0.08, 0.95]],
  push: [[0.15, 1.0, 0.42], [0.15, 0.58, 0.29], [0.15, 0.24, 0.1], [0.15, 0.1, 0.09]],
  fold: [[0.15, 1.03, 0.51], [0.15, 0.76, 0.84], [0.15, 0.48, 0.61], [0.15, 0.4, 0.48]],
};
const HIND: Record<'stand' | (typeof MOVES)[number], Joints> = {
  stand: [[0.165, 0.99, -0.47], [0.155, 0.61, -0.79], [0.155, 0.2, -0.74], [0.155, 0.06, -0.685]],
  reach: [[0.17, 1.0, -0.36], [0.155, 0.6, -0.55], [0.155, 0.22, -0.37], [0.155, 0.08, -0.29]],
  push: [[0.165, 0.97, -0.56], [0.155, 0.66, -0.97], [0.155, 0.28, -1.14], [0.155, 0.13, -1.15]],
  fold: [[0.17, 1.06, -0.36], [0.155, 0.76, -0.71], [0.155, 0.45, -0.52], [0.155, 0.34, -0.53]],
};
const HIP: V3 = [0.13, 1.24, -0.6];
const legCones = (j: Joints, hind: boolean): Cone[] => (hind ? [
  [HIP, j[0], 0.205, 0.13, 0.8], [j[0], j[1], 0.112, 0.05], [[j[1][0], j[1][1] + 0.05, j[1][2] - 0.035], j[1], 0.03, 0.05],
  [j[1], j[2], 0.044, 0.034], [j[2], j[2], 0.044, 0.044], [j[2], j[3], 0.034, 0.047], [j[3], [j[3][0], j[3][1] - 0.02, j[3][2] + 0.02], 0.052, 0.058],
] : [
  [j[0], j[1], 0.092, 0.046], [j[1], j[1], 0.053, 0.053], [j[1], j[2], 0.039, 0.033], [j[2], j[2], 0.043, 0.043],
  [j[2], j[3], 0.033, 0.047], [j[3], [j[3][0], j[3][1] - 0.02, j[3][2] + 0.02], 0.052, 0.058],
]);
const CONES: Cone[] = [...TRUNK, ...NECK, ...legCones(FRONT.stand, false), ...legCones(HIND.stand, true)];

/** Distance from a point to a cone's skin; negative inside. One side is modeled and mirrored. */
function toCone(x: number, y: number, z: number, [a, b, ra, rb, narrow = 1]: Cone): number {
  const px = (x - a[0]) / narrow, py = y - a[1], pz = z - a[2];
  const dx = (b[0] - a[0]) / narrow, dy = b[1] - a[1], dz = b[2] - a[2];
  const length = dx * dx + dy * dy + dz * dz;
  const t = length ? Math.max(0, Math.min(1, (px * dx + py * dy + pz * dz) / length)) : 0;
  return Math.hypot(px - dx * t, py - dy * t, pz - dz * t) - (ra + (rb - ra) * t);
}
/** All cones melted together: broad blends on the body, tight ones down the thin legs. */
function skin(x: number, y: number, z: number): number {
  const side = Math.abs(x);
  const melt = 0.012 + 0.05 * Math.max(0, Math.min(1, (y - 0.7) / 0.35)) * (z > 0.95 ? 0.45 : 1);
  let sum = 0, nearest = Infinity;
  const all = CONES.map((cone) => { const d = toCone(side, y, z, cone); nearest = Math.min(nearest, d); return d; });
  for (const d of all) sum += Math.exp((nearest - d) / melt);
  return nearest - melt * Math.log(sum);
}

/** Finds the zero surface of `skin` on a grid ("surface nets") and pulls every point exactly onto it. */
function skinMesh(cell: number): { points: THREE.Vector3[]; index: number[] } {
  const low = [-0.42, -0.04, -1.08], size = [0.84, 2.16, 2.62].map((s) => Math.ceil(s / cell) + 1);
  const [nx, ny, nz] = size;
  const at = (i: number, j: number, k: number) => i + nx * (j + ny * k);
  const field = new Float32Array(nx * ny * nz);
  for (let k = 0; k < nz; k++) for (let j = 0; j < ny; j++) for (let i = 0; i < nx; i++) field[at(i, j, k)] = skin(low[0] + i * cell, low[1] + j * cell, low[2] + k * cell);
  const vertexOf = new Int32Array(field.length).fill(-1);
  const points: THREE.Vector3[] = [], index: number[] = [];
  for (let k = 0; k < nz - 1; k++) for (let j = 0; j < ny - 1; j++) for (let i = 0; i < nx - 1; i++) {
    let sx = 0, sy = 0, sz = 0, crossings = 0;
    const corner = (c: number) => field[at(i + (c & 1), j + ((c >> 1) & 1), k + ((c >> 2) & 1))];
    for (let a = 0; a < 8; a++) for (const bit of [1, 2, 4]) {
      if (a & bit) continue;
      const from = corner(a), to = corner(a | bit);
      if (from < 0 === to < 0) continue;
      const t = from / (from - to);
      sx += (a & 1) + (bit === 1 ? t : 0); sy += ((a >> 1) & 1) + (bit === 2 ? t : 0); sz += ((a >> 2) & 1) + (bit === 4 ? t : 0);
      crossings++;
    }
    if (!crossings) continue;
    vertexOf[at(i, j, k)] = points.length;
    points.push(new THREE.Vector3(low[0] + (i + sx / crossings) * cell, low[1] + (j + sy / crossings) * cell, low[2] + (k + sz / crossings) * cell));
  }
  const steps = [1, nx, nx * ny];
  for (let k = 1; k < nz - 1; k++) for (let j = 1; j < ny - 1; j++) for (let i = 1; i < nx - 1; i++) for (let axis = 0; axis < 3; axis++) {
    const here = at(i, j, k), inside = field[here] < 0;
    if (inside === field[here + steps[axis]] < 0) continue;
    const u = steps[(axis + 1) % 3], v = steps[(axis + 2) % 3];
    const [a, b, c, d] = [vertexOf[here], vertexOf[here - u], vertexOf[here - u - v], vertexOf[here - v]];
    if (inside) index.push(a, b, c, a, c, d);
    else index.push(a, c, b, a, d, c);
  }
  for (const p of points) for (let pull = 0; pull < 2; pull++) p.addScaledVector(slope(p), -skin(p.x, p.y, p.z));
  return { points, index };
}
function slope({ x, y, z }: THREE.Vector3): THREE.Vector3 {
  const e = 0.006;
  return new THREE.Vector3(skin(x + e, y, z) - skin(x - e, y, z), skin(x, y + e, z) - skin(x, y - e, z), skin(x, y, z + e) - skin(x, y, z - e)).normalize();
}

// --- Bending the skin
const between = (from: THREE.Vector3, to: THREE.Vector3) => new THREE.Quaternion().setFromUnitVectors(from.clone().normalize(), to.clone().normalize());

/** Moves a point with the leg bones near it. */
function bendLeg(p: THREE.Vector3, leg: Leg, move: (typeof MOVES)[number]): THREE.Vector3 {
  const hind = leg.startsWith('hind'), side = leg.endsWith('Left') ? 1 : -1;
  if (p.x * side < 0 || p.y > 1.36) return p.clone();
  const set = hind ? HIND : FRONT;
  const place = ([x, y, z]: V3) => new THREE.Vector3(x * side, y, z);
  const chain = (j: Joints) => (hind ? [HIP, ...j] : j).map(place);
  const rest = chain(set.stand), posed = chain(set[move]);
  const cones = hind ? legCones(HIND.stand, true) : legCones(FRONT.stand, false);
  const owner = hind ? [0, 1, 1, 2, 2, 3, 3] : [0, 0, 1, 1, 2, 2]; // the bone each cone hangs on
  const reach = rest.slice(1).map(() => Infinity);
  cones.forEach((cone, i) => { reach[owner[i]] = Math.min(reach[owner[i]], toCone(Math.abs(p.x), p.y, p.z, cone)); });
  const trunk = Math.min(...TRUNK.map((cone) => toCone(Math.abs(p.x), p.y, p.z, cone)));
  const soft = 0.016 + 0.024 * THREE.MathUtils.smoothstep(p.y, 0.7, 1);
  const own = THREE.MathUtils.smoothstep(Math.abs(p.x), 0.015, 0.085); // the breastbone belongs to neither leg
  const nearest = Math.min(trunk, ...reach);
  const hold = Math.exp((nearest - trunk) / soft) + (1 - own);
  const result = p.clone().multiplyScalar(hold);
  let total = hold;
  reach.forEach((d, bone) => {
    const weight = Math.exp((nearest - d) / soft) * own;
    if (weight < 0.001) return;
    const turn = between(rest[bone + 1].clone().sub(rest[bone]), posed[bone + 1].clone().sub(posed[bone]));
    result.addScaledVector(p.clone().sub(rest[bone]).applyQuaternion(turn).add(posed[bone]), weight);
    total += weight;
  });
  return result.divideScalar(total);
}
/** Swings the neck and head down (or, with a negative angle, up and forward). */
function bendNeck(p: THREE.Vector3, angle: number, open: number): THREE.Vector3 {
  const smooth = THREE.MathUtils.smoothstep;
  const along = smooth((p.y - 1.3) * 0.75 + (p.z - 0.5) * 0.65, 0, 0.62) * smooth(p.y, 1.16, 1.5) * smooth(p.z, 0.36, 0.56);
  if (!along) return p.clone();
  const q = p.clone();
  const head = smooth(p.z - 0.5 * (p.y - 1.9), 0.98, 1.12) * smooth(p.y, 1.38, 1.5); // the chest is this far forward too, but lower
  if (head) q.sub(POLL).applyAxisAngle(ACROSS, -open * head).add(POLL);
  return q.sub(NECK_ROOT).applyAxisAngle(ACROSS, angle * along).add(NECK_ROOT);
}
const ACROSS = new THREE.Vector3(1, 0, 0), POLL = new THREE.Vector3(0, 1.92, 1.02), NECK_ROOT = new THREE.Vector3(0, 1.32, 0.52);

function bendAll(p: THREE.Vector3, pose: HorsePose): THREE.Vector3 {
  if (pose === 'nod') return bendNeck(p, 0.42, 0.1);
  if (pose === 'stretch') return bendNeck(p, 0.3, 0.42);
  if (pose === 'stand' || pose === 'tailStream' || pose === 'tailSwish') return p.clone();
  const [leg, move] = pose.split(' ') as [Leg, (typeof MOVES)[number]];
  return bendLeg(p, leg, move);
}

/** The nearest place to `p` that is `off` meters outside his skin. */
function onSkin(p: V3, off: number): V3 {
  const at = vec(p);
  for (let i = 0; i < 8; i++) at.addScaledVector(slope(at), off - skin(at.x, at.y, at.z));
  return at.toArray() as V3;
}
/** The noseband, close around his face. */
const noseband = (): V3[] => Array.from({ length: 14 }, (_, i) => { const a = (i / 14) * Math.PI * 2; return onSkin([Math.cos(a) * 0.12, 1.705 + Math.sin(a) * 0.09, 1.27 + Math.sin(a) * 0.11], 0.003); });

// --- Mane, tail and tack
type Part = 'coat' | 'hair' | 'leather' | 'cloth' | 'trim' | 'brass' | 'steel' | 'eye';
const PARTS: Part[] = ['coat', 'hair', 'leather', 'cloth', 'trim', 'brass', 'steel', 'eye'];

function trappings(pose: HorsePose): [Part, THREE.BufferGeometry][] {
  const neck = (points: V3[]): V3[] => points.map((p) => bendAll(vec(p), pose === 'nod' || pose === 'stretch' ? pose : 'stand').toArray() as V3);
  const both = (make: (s: 1 | -1) => [Part, THREE.BufferGeometry][]) => [...make(1), ...make(-1)];
  // The tail is a bundle of locks, each a little different.
  const tail = Array.from({ length: 7 }, (_, i): [Part, THREE.BufferGeometry] => {
    const a = (i / 7) * Math.PI * 2, sx = Math.cos(a) * 0.035, sz = Math.sin(a) * 0.03, long = 0.92 + ((i * 5) % 7) * 0.03;
    const hang: V3[] = pose === 'tailStream'
      ? [[sx * 0.4, 1.42, -0.86], [sx, 1.44 + sz, -1.08], [sx * 2.4, 1.3 + sz * 2, -1.4 * long], [sx * 3.4, 1.1 + sz * 3, -1.72 * long]]
      : pose === 'tailSwish'
        ? [[sx * 0.4, 1.42, -0.86], [0.05 + sx, 1.32, -1.0 + sz], [0.24 + sx * 2, 0.95, -1.02 + sz * 2], [0.4 + sx * 2, 1.42 - 0.85 * long, -0.97 + sz * 2]]
        : [[sx * 0.4, 1.42, -0.86], [sx, 1.32, -0.99 + sz], [sx * 2, 0.95, -1.03 + sz * 2], [sx * 1.6, 1.42 - 0.9 * long, -1.0 + sz * 2]];
    return ['hair', limb(hang, [0.03, 0.042, 0.04, 0.006], 0, { sides: 6, rings: 9, flatten: 0.7 })];
  });
  // Locks of mane fall to the right of the crest, with a forelock between the ears.
  const mane = Array.from({ length: 19 }, (_, i): [Part, THREE.BufferGeometry] => {
    const t = i / 18, y = 1.965 - t * 0.44, z = 0.93 - t * 0.42, drop = 0.17 + 0.09 * Math.sin(t * Math.PI) + ((i * 3) % 4) * 0.012;
    return ['hair', limb(neck([[0.012, y + 0.035, z], [-0.055, y + 0.01, z - 0.012], [-0.115 - t * 0.02, y - drop * 0.55, z + 0.02], [-0.125 - t * 0.03, y - drop, z + 0.035]]), [0.03, 0.042, 0.036, 0.007], 0, { sides: 6, rings: 7, flatten: 0.4 })];
  });
  const strap = (points: V3[], width: number): [Part, THREE.BufferGeometry] => ['leather', limb(neck(points), points.map(() => width), 0, { sides: 5, rings: points.length * 3, flatten: 0.5 })];
  const ring = (points: V3[]) => neck([...points, points[0]]);
  return [
    ...tail, ...mane,
    ['hair', limb(neck([[0, 2.03, 1.02], [0.01, 1.99, 1.12], [0.015, 1.88, 1.185]]), [0.025, 0.032, 0.005], 0, { sides: 6, rings: 6, flatten: 0.5 })],
    ...both((s): [Part, THREE.BufferGeometry][] => [
      ['coat', limb(neck([[s * 0.045, 1.98, 1.005], [s * 0.062, 2.07, 1.015], [s * 0.056, 2.15, 1.035]]), [0.022, 0.03, 0.004], 0, { sides: 7, rings: 7, flatten: 0.55 })],
      ['eye', ball(neck([onSkin([s * 0.1, 1.855, 1.195], -0.008)])[0], [0.018, 0.02, 0.024], 0, 10)],
      // A heavy upper lid and a thin lower one.
      ['coat', limb(neck(([[1.846, 1.166], [1.872, 1.176], [1.88, 1.196], [1.868, 1.217], [1.846, 1.226]] as const).map(([y, z]) => onSkin([s * 0.1, y, z], 0.003))), [0.005, 0.009, 0.01, 0.009, 0.005], 0, { sides: 6, rings: 9 })],
      ['coat', limb(neck(([[1.846, 1.166], [1.833, 1.182], [1.831, 1.204], [1.846, 1.226]] as const).map(([y, z]) => onSkin([s * 0.1, y, z], 0.001))), [0.004, 0.006, 0.006, 0.004], 0, { sides: 6, rings: 8 })],
      ['leather', ball(neck([onSkin([s * 0.06, 1.6, 1.46], -0.006)])[0], [0.011, 0.016, 0.012], 0, 6)], // nostril
      strap([[s * 0.06, 1.99, 1.02], ...([[1.92, 1.06], [1.85, 1.1], [1.77, 1.175], [1.7, 1.25], [1.6, 1.36]] as const).map(([y, z]) => onSkin([s * 0.12, y, z], 0.003))], 0.008),
      ['steel', ball(neck([[s * 0.057, 1.59, 1.37]])[0], [0.009, 0.024, 0.024], 0, 6)],
      strap([[s * 0.057, 1.59, 1.37], [s * 0.2, 1.62, 0.95], [s * 0.13, 1.81, 0.5], [0.08, 1.81, 0.345]], 0.008), // reins, both ends in the rider's left hand
      ['leather', limb([[s * 0.24, 1.47, 0.02], [s * 0.315, 1.2, 0.08], [s * 0.36, 1.04, 0.12]], [0.012, 0.012, 0.012], 0, { sides: 5, rings: 4 })],
      ['steel', hoop([s * 0.375, 1.0, 0.13], 0.052, 0.009, BLADE, [0, 0, Math.PI / 2])],
    ]),
    ['leather', limb(neck([-0.09, -0.06, -0.03, 0, 0.03, 0.06, 0.09].map((x) => onSkin([x, 1.97 - Math.abs(x) * 0.6, 1.17 - Math.abs(x) * 0.7], 0.003))), [0.008, 0.008], 0, { sides: 5, rings: 18 })],
    ['leather', limb(ring(noseband()), [0.008, 0.008], 0, { sides: 5, rings: 30 })],
    ['brass', ball(neck([[0, 1.925, 1.195]])[0], [0.017, 0.022, 0.01], BRASS, 6)],
    // Breast strap, girth, saddlecloth with its border, saddle and rolled cloak.
    ['leather', limb([[0.24, 1.36, 0.16], [0.225, 1.2, 0.58], [0, 1.13, 0.79], [-0.225, 1.2, 0.58], [-0.24, 1.36, 0.16]], [0.017, 0.017], 0, { sides: 6, rings: 18, flatten: 0.5 })],
    ['brass', ball([0, 1.13, 0.8], [0.03, 0.034, 0.014], BRASS, 7)],
    ['leather', hoop([0, 1.255, 0.13], 0.268, 0.018, 0, [Math.PI / 2, 0, 0], [0.92, 1.5, 1.08])],
    ['trim', ball([0, 1.3, -0.27], [0.308, 0.305, 0.45], 0, 20)], ['cloth', ball([0, 1.322, -0.27], [0.318, 0.292, 0.405], 0, 20)],
    ['leather', limb([[0, 1.66, -0.33], [0, 1.585, -0.14], [0, 1.585, 0.02], [0, 1.68, 0.17]], [0.085, 0.165, 0.15, 0.045], 0, { sides: 12, rings: 12, flatten: 0.42 })],
    ['trim', limb([[-0.24, 1.61, -0.44], [0, 1.655, -0.45], [0.24, 1.61, -0.44]], [0.068, 0.072, 0.068], 0, { rings: 7 })],
  ];
}

interface Model { geometry: THREE.BufferGeometry; part: Uint8Array; shade: Float32Array }
const models = new Map<number, Model>();
/** The shape is the same for every horse, so it is worked out once for each level of detail. */
function horseModel(detail: number): Model {
  const made = models.get(detail);
  if (made) return made;
  const { points, index } = skinMesh(detail > 0.7 ? 0.031 : 0.044);
  const part: number[] = [], shade: number[] = [], finish: number[] = [];
  for (const p of points) {
    // How open the skin is to the light: dark between the legs, under the belly and behind the jaw.
    const out = slope(p);
    const open = [0.06, 0.16, 0.3].reduce((sum, far) => sum + Math.max(0, Math.min(1, skin(p.x + out.x * far, p.y + out.y * far, p.z + out.z * far) / far)), 0) / 3;
    part.push(0); finish.push(4);
    shade.push((0.42 + 0.58 * open) * (0.86 + 0.14 * out.y));
  }
  const poses = HORSE_POSES.map((pose, i) => {
    const coat = new THREE.BufferGeometry();
    coat.setAttribute('position', new THREE.Float32BufferAttribute(points.flatMap((p) => bendAll(p, pose).toArray()), 3));
    coat.setIndex(index);
    coat.computeVertexNormals();
    const pieces = withDetail(detail, () => trappings(pose));
    if (i === 0) for (const [name, g] of pieces) for (let v = 0; v < g.attributes.position.count; v++) {
      part.push(PARTS.indexOf(name));
      shade.push(name === 'hair' ? 0.8 + 0.4 * ((v * 7) % 5) / 5 : 1);
      finish.push(name === 'brass' || name === 'steel' || name === 'eye' ? 2 : name === 'cloth' || name === 'trim' ? 0 : 4);
    }
    return merge([coat, ...pieces.map(([, g]) => { g.deleteAttribute('color'); g.deleteAttribute('finish'); return g; })]);
  });
  const geometry = posable(poses);
  geometry.setAttribute('finish', new THREE.Float32BufferAttribute(finish, 1));
  const model = { geometry, part: Uint8Array.from(part), shade: Float32Array.from(shade) };
  models.set(detail, model);
  return model;
}

export interface HorseColors { coat: number; cloth: number; trim: number; markings: number }
/** Colors one horse: dark legs and muzzle on a bay, dapples on a gray, and white socks or a blaze on some. */
export function paintHorse(detail: number, colors: HorseColors): THREE.BufferGeometry {
  const { geometry, part, shade } = horseModel(detail);
  const own = new THREE.BufferGeometry();
  for (const [name, attribute] of Object.entries(geometry.attributes)) own.setAttribute(name, attribute);
  own.morphAttributes = geometry.morphAttributes;
  own.setIndex(geometry.index);

  const coat = new THREE.Color(colors.coat), black = new THREE.Color(0x120d0b), white = new THREE.Color(0xe9e4da), pink = new THREE.Color(0x6b4a43);
  const gray = coat.r > 0.18 && Math.abs(coat.r - coat.b) < 0.12;
  const flat: Record<Exclude<Part, 'coat'>, THREE.Color> = {
    hair: gray ? new THREE.Color(0x8f8a82) : black, leather: new THREE.Color(0x2c1a11), cloth: new THREE.Color(colors.cloth), trim: new THREE.Color(colors.trim),
    brass: new THREE.Color(BRASS), steel: new THREE.Color(BLADE), eye: new THREE.Color(0x24140b),
  };
  const position = geometry.attributes.position;
  const out = new Float32Array(position.count * 3), c = new THREE.Color();
  const smooth = THREE.MathUtils.smoothstep;
  for (let i = 0; i < position.count; i++) {
    const name = PARTS[part[i]];
    if (name !== 'coat') c.copy(flat[name]);
    else {
      const x = position.getX(i), y = position.getY(i), z = position.getZ(i);
      c.copy(coat);
      if (gray) c.multiplyScalar(0.88 + 0.16 * smooth(Math.sin(x * 23 + z * 17) * Math.sin(y * 21 - z * 13), -0.2, 0.6));
      else c.multiplyScalar(0.92 + 0.12 * Math.sin(y * 5 + z * 3));
      c.lerp(black, (1 - smooth(y, 0.36, 0.78)) * (gray ? 0.45 : 0.88));
      const muzzle = smooth(z - 0.45 * (y - 1.6), 1.32, 1.43);
      c.lerp(gray ? pink : black, muzzle * 0.65);
      const leg = (x > 0 ? 1 : 0) + (z > 0 ? 2 : 0);
      if ((colors.markings >> leg) & 1) c.lerp(white, 1 - smooth(y, 0.24, 0.32)); // sock
      if (colors.markings & 16) c.lerp(white, (1 - smooth(Math.abs(x), 0.016, 0.03)) * smooth(z, 1.17, 1.21) * smooth(y, 1.56, 1.66) * (1 - smooth(y, 1.88, 1.95))); // blaze
      if (y < 0.088) c.setHex((colors.markings >> leg) & 1 ? 0x8a7860 : 0x1b1511); // hoof
    }
    c.multiplyScalar(shade[i]);
    out.set([c.r, c.g, c.b], i * 3);
  }
  own.setAttribute('color', new THREE.BufferAttribute(out, 3));
  return own;
}

// --- Gaits
interface Gait { starts: number[]; onGround: number; reach: number; lift: number; stride: number }
/** When each leg's step starts in the cycle, how long it stays down, and how far one full cycle carries the horse. */
const WALK: Gait = { starts: [0.25, 0.75, 0, 0.5], onGround: 0.62, reach: 0.6, lift: 0.42, stride: 1.75 }; // four even beats
const TROT: Gait = { starts: [0, 0.5, 0.5, 0], onGround: 0.44, reach: 0.82, lift: 0.8, stride: 2.9 }; // diagonal pairs
const GALLOP: Gait = { starts: [0.42, 0.55, 0, 0.12], onGround: 0.29, reach: 1.25, lift: 0.95, stride: 5.6 }; // hind legs, then front
/** Three kinds of horses, by how they move. `long` is the length of a stride, `high` how far the hooves come up, `leap` how much he rises and rocks at a gallop, `head` how low he carries it, and `toss` how much he throws it about. */
interface Manner { long: number; high: number; leap: number; head: number; toss: number; gallop: Gait; rest: 'dozes' | 'paws' | 'tosses' }
const MANNERS: Manner[] = [
  { long: 1.12, high: 0.78, leap: 0.7, head: 0.2, toss: 0.7, gallop: GALLOP, rest: 'dozes' }, // steady: long, flat strides with his head low
  { long: 0.84, high: 1.22, leap: 0.95, head: -0.14, toss: 0.8, gallop: { ...GALLOP, starts: [0.5, 0.64, 0, 0.18], onGround: 0.33 }, rest: 'paws' }, // proud: short, high steps with his neck up
  { long: 1, high: 1.05, leap: 1.5, head: 0.02, toss: 1.9, gallop: { ...GALLOP, starts: [0.52, 0.42, 0.1, 0], onGround: 0.25 }, rest: 'tosses' }, // fiery: great bounds off the other leg, tossing his head
];
export interface Motion { cycle: number; rise: number; pitch: number }

/** Advances the stride and works out the pose. Gaits melt into each other as the horse speeds up. */
export function ride(motion: Motion, weights: Float32Array, speed: number, dt: number, time: number, own: number) {
  const smooth = THREE.MathUtils.smoothstep, manner = MANNERS[own % MANNERS.length];
  const trot = smooth(speed, 2, 3.6), gallop = smooth(speed, 7.3, 9.2), going = smooth(speed, 0.15, 1.1);
  const mix: [Gait, number][] = [[WALK, 1 - trot], [TROT, trot * (1 - gallop)], [manner.gallop, gallop]];
  const stride = mix.reduce((sum, [gait, share]) => sum + gait.stride * share, 0) * manner.long;
  motion.cycle = (motion.cycle + (speed * dt) / stride) % 1;
  const turn = motion.cycle * Math.PI * 2;
  weights.fill(0);
  for (let leg = 0; leg < 4; leg++) {
    let swing = 0, lift = 0;
    for (const [gait, share] of mix) {
      if (!share) continue;
      const at = (motion.cycle - gait.starts[leg] + 1) % 1;
      if (at < gait.onGround) swing += share * gait.reach * (1 - (2 * at) / gait.onGround); // carried back under the horse
      else {
        const through = (at - gait.onGround) / (1 - gait.onGround);
        swing -= share * gait.reach * Math.cos(through * Math.PI);
        lift += share * gait.lift * manner.high * Math.sin(through * Math.PI);
      }
    }
    weights[leg * 3] = Math.max(0, swing) * going * (1 - lift * 0.45);
    weights[leg * 3 + 1] = Math.max(0, -swing) * going * (1 - lift * 0.55);
    weights[leg * 3 + 2] = lift * going;
  }
  // The head balances the stride. At rest he looks about, lowers his head and flicks his tail.
  const still = 1 - going;
  weights[NOD] = going * (0.16 + manner.head + 0.13 * manner.toss * Math.sin(turn * (gallop > 0.5 ? 1 : 2)));
  if (still > 0) rest(weights, manner, still, time + own * 7.3);
  weights[STRETCH] = gallop * (0.75 + 0.2 * Math.sin(turn + 1));
  weights[TAIL_STREAM] = smooth(speed, 2, 9);
  weights[TAIL_SWISH] = (1 - weights[TAIL_STREAM]) * (0.3 * Math.sin(time * 1.3 + own) + 0.7 * Math.max(0, Math.sin(time * 0.9 + own * 1.7)) ** 6 * Math.sin(time * 7));
  motion.rise = going * (trot * (1 - gallop) * 0.055 * Math.abs(Math.sin(turn)) + gallop * 0.13 * manner.leap * (0.5 + 0.5 * Math.sin(turn - 0.6)) + (1 - trot) * 0.014 * Math.sin(turn * 2));
  motion.pitch = gallop * going * 0.085 * manner.leap * Math.sin(turn + 0.9);
}
/** A jump over a fence. `ahead` goes from 1 where it begins to -1 where he lands. His forelegs fold as he rises, then his hind legs follow. */
export function leap(motion: Motion, weights: Float32Array, ahead: number, { high, pitch }: { high: number; pitch: number }) {
  const up = (1 + Math.cos(ahead * Math.PI)) / 2, front = up * THREE.MathUtils.smoothstep(ahead, -0.9, -0.1), hind = up * (1 - THREE.MathUtils.smoothstep(ahead, -0.2, 0.7));
  for (let leg = 0; leg < 4; leg++) {
    const isHind = leg > 1, fold = isHind ? hind : front, stretch = up - fold;
    weights[leg * 3] = weights[leg * 3] * (1 - up) + (isHind ? 0 : 0.5 * front + 0.9 * stretch);
    weights[leg * 3 + 1] = weights[leg * 3 + 1] * (1 - up) + (isHind ? 1.1 * stretch : 0);
    weights[leg * 3 + 2] = weights[leg * 3 + 2] * (1 - up) + fold;
  }
  weights[STRETCH] = weights[STRETCH] * (1 - up) + 0.9 * up;
  motion.rise = motion.rise * (1 - up) + high * up;
  motion.pitch = motion.pitch * (1 - up) - pitch * Math.sin(ahead * Math.PI);
}
/** What a horse does with himself while he stands. Every so often each has a moment of his own. */
function rest(weights: Float32Array, { rest: does, head }: Manner, still: number, time: number) {
  const smooth = THREE.MathUtils.smoothstep, spell = (every: number, long: number) => { const t = time % every; return smooth(t, 0, 0.6) * (1 - smooth(t, long - 0.6, long)); };
  let nod = 0.2 + head + 0.12 * Math.sin(time * 0.35);
  if (does === 'dozes') nod += 0.75 * spell(17, 8) + 0.05 * Math.sin(time * 2.6) * spell(17, 8);
  else if (does === 'paws') {
    // He lifts a forefoot, puts it out and scrapes it back over the ground.
    const digs = spell(13, 4.2) * still, at = (time * 0.9) % 1, back = smooth(at, 0.45, 1);
    weights[0] += digs * 0.4 * smooth(at, 0.1, 0.45) * (1 - back);
    weights[1] += digs * 0.25 * back * (1 - smooth(at, 0.85, 1));
    weights[2] += digs * 0.45 * Math.sin(Math.min(1, at / 0.45) * Math.PI);
    nod += 0.3 * digs;
  } else nod += 0.32 * Math.sin(time * 6.5) * spell(11, 2.4);
  weights[NOD] += still * nod;
}
/** A fallen horse: legs loosely folded, neck stretched along the ground. */
export function collapse(weights: Float32Array, own: number, ease: number) {
  for (let i = 0; i < weights.length; i++) {
    const goal = i < 12 ? [0.35, 0.1, 0.5][i % 3] * (0.5 + 0.5 * Math.abs(Math.sin(own * 3.3 + i * 1.9))) : i === STRETCH ? 0.8 : 0;
    weights[i] += (goal - weights[i]) * ease;
  }
}
