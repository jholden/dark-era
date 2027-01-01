// What stands over a river, and what sappers build: stone and timber bridges, and banks of earth held up by baskets and stakes.
import * as THREE from 'three';
import { mergeVertices } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import type { Span, Wall } from './battlefields';
import { RIVER, archAt, distance, type Point } from './map';
import { ball, box, hoop, limb, paint, turned, type V3 } from './shapes';

const shaded = (color: number, random: () => number, spread = 0.4) => new THREE.Color(color).multiplyScalar(1 - spread / 2 + random() * spread).getHex();
const MORTAR = 0x6f685a, STONE = 0x8f8776, WORN = 0xa29a87, WOOD = 0x6a5238, PLANK = 0x9a7c54, ROPE = 0xb59a6a;

/** A stone with rounded, uneven edges that fills about this much room. */
export function fieldstone([wide, high, deep]: V3, color: number, random: () => number, detail = 1): THREE.BufferGeometry {
  const raw = new THREE.IcosahedronGeometry(1, detail);
  raw.deleteAttribute('uv');
  raw.deleteAttribute('normal');
  const stone = mergeVertices(raw), p = stone.attributes.position, seed = random() * 50;
  for (let i = 0; i < p.count; i++) {
    // Pushed out toward the corners of a box, then dented here and there.
    const [x, y, z] = [p.getX(i), p.getY(i), p.getZ(i)], most = Math.max(Math.abs(x), Math.abs(y), Math.abs(z)), square = 0.84 / most + 0.16, dent = 1 + 0.06 * Math.sin(x * 4.1 + seed) * Math.sin(y * 3.7 + seed * 2) + 0.05 * Math.sin(z * 5.3 + seed * 3);
    p.setXYZ(i, x * square * dent * wide / 2, y * square * dent * high / 2, z * square * dent * deep / 2);
  }
  stone.computeVertexNormals();
  return paint(stone, color);
}

/** A soft heap of earth, lumpy but without edges. */
function clod([wide, high, deep]: V3, color: number, random: () => number): THREE.BufferGeometry {
  const raw = new THREE.IcosahedronGeometry(1, 4);
  raw.deleteAttribute('uv');
  raw.deleteAttribute('normal');
  const heap = mergeVertices(raw), p = heap.attributes.position, seed = random() * 50;
  for (let i = 0; i < p.count; i++) { const [x, y, z] = [p.getX(i), p.getY(i), p.getZ(i)], lump = 1 + 0.07 * Math.sin(x * 5 + seed) * Math.sin(z * 4.4 + seed * 2) + 0.035 * Math.sin(x * 13 + seed * 3) * Math.sin(y * 11 + z * 12 + seed); p.setXYZ(i, x * lump * wide / 2, y * lump * high / 2, z * lump * deep / 2); }
  heap.computeVertexNormals();
  return paint(heap, color);
}

/** A stretch of river with whatever crosses it: its middle, and the turn that brings its length onto x and the way over onto z. */
const crossing = (from: Point, to: Point) => ({ x: (from.x + to.x) / 2, z: (from.z + to.z) / 2, turn: Math.atan2(from.z - to.z, to.x - from.x) });

/** An old bridge of a single arch, with a cobbled roadway that rises to the middle and low walls along both sides. */
export function stoneBridge(from: Point, to: Point, random: () => number): THREE.BufferGeometry[] {
  const { x, z, turn } = crossing(from, to), half = RIVER.bridge / 2, span = RIVER.half + 1.7, parts: THREE.BufferGeometry[] = [], arch = { half: 3.15, foot: -1.5, crown: 0.36 };
  const under = (d: number) => arch.foot + (arch.crown - arch.foot) * Math.sqrt(Math.max(0, 1 - (d / arch.half) ** 2));
  // The body of the bridge with the arch cut out of it, seen from the side and as deep as the bridge is wide.
  const side = new THREE.Shape(), steps = 26;
  side.moveTo(-span, -2.4);
  for (let i = 0; i <= steps; i++) { const d = -span + (2 * span * i) / steps; side.lineTo(d, archAt(d) - 0.07); }
  side.lineTo(span, -2.4);
  side.lineTo(arch.half, -2.4);
  for (let i = 0; i <= steps; i++) { const d = arch.half * Math.cos((Math.PI * i) / steps); side.lineTo(d, under(d)); }
  side.lineTo(-arch.half, -2.4);
  parts.push(paint(new THREE.ExtrudeGeometry(side, { depth: half * 2 + 0.12, bevelEnabled: false }).translate(0, 0, -half - 0.06).rotateY(-Math.PI / 2), MORTAR));
  for (const s of [-1, 1]) {
    // Wedge stones around the arch, and courses of blocks between it and the roadway.
    for (let i = 0; i < 25; i++) {
      const a = (Math.PI * (i + 0.5)) / 25, d = arch.half * Math.cos(a) * 1.045, y = arch.foot + (arch.crown - arch.foot) * Math.sin(a) + 0.12, tilt = Math.atan2(Math.cos(a) / arch.half, Math.sin(a) / (arch.crown - arch.foot));
      parts.push(fieldstone([0.3, 0.6, 0.52], shaded(WORN, random), random).rotateX(tilt).translate(s * (half - 0.02), y, d));
    }
    for (let y = -1.9; y < 0.9; y += 0.27) for (let d = -span + (random() * 0.3); d < span; ) {
      const long = 0.42 + random() * 0.4, at = d + long / 2;
      d += long;
      if (y + 0.16 > archAt(at) || (Math.abs(at) < arch.half + 0.35 && y < under(at) + 0.42)) continue;
      parts.push(fieldstone([0.2, 0.32, long * 1.1], shaded(STONE, random), random).translate(s * half, y, at));
    }
    // Mortar fills the low wall, from inside the bridge up to the flat stones on top.
    const core = new THREE.Shape();
    core.moveTo(-span + 0.1, archAt(-span + 0.1) - 0.3);
    for (let i = 0; i <= steps; i++) { const d = (span - 0.1) * ((2 * i) / steps - 1); core.lineTo(d, archAt(d) + 0.7); }
    for (let i = steps; i >= 0; i--) { const d = (span - 0.1) * ((2 * i) / steps - 1); core.lineTo(d, archAt(d) - 0.3); }
    parts.push(paint(new THREE.ExtrudeGeometry(core, { depth: 0.24, bevelEnabled: false }).translate(0, 0, -0.12).rotateY(-Math.PI / 2).translate(s * (half + 0.04), 0, 0), MORTAR));
    // The low wall: two courses that follow the rise, flat stones on top, and a post at either end.
    for (const [up, high, thick] of [[0.17, 0.5, 0.4], [0.56, 0.42, 0.37]]) for (let d = -span + 0.25; d < span - 0.3; ) {
      const long = 0.45 + random() * 0.35, at = Math.min(span - 0.3, d + long / 2), slope = Math.atan2(archAt(at + 0.1) - archAt(at - 0.1), 0.2);
      parts.push(fieldstone([thick, high, long * 1.08], shaded(STONE, random), random).rotateX(-slope).translate(s * (half + 0.04), archAt(at) + up, at));
      d += long;
    }
    for (let i = 0; i < 14; i++) { const d = (i / 13 - 0.5) * (span * 2 - 0.7), slope = Math.atan2(archAt(d + 0.1) - archAt(d - 0.1), 0.2); parts.push(fieldstone([0.52, 0.15, 0.74], shaded(WORN, random, 0.3), random).rotateX(-slope).translate(s * (half + 0.04), archAt(d) + 0.8, d)); }
    for (const e of [-1, 1]) parts.push(fieldstone([0.6, 1.5, 0.6], shaded(WORN, random, 0.2), random), fieldstone([0.74, 0.2, 0.74], shaded(WORN, random, 0.2), random).translate(0, 0.78, 0)), parts.slice(-2).forEach((part) => part.translate(s * (half + 0.06), 0.42, e * (span - 0.15)));
  }
  // Cobbles in rows across, a little lower where the wheels run.
  const rows = 34, across = 16;
  for (let r = 0; r < rows; r++) for (let c = 0; c < across; c++) {
    const d = ((r + 0.5) / rows - 0.5) * span * 2, wide = (half * 2 - 0.4) / across, px = (c - (across - 1) / 2) * wide + (r % 2 ? wide * 0.25 : -wide * 0.25), rut = 0.03 * (Math.exp(-(((Math.abs(px) - 0.85) / 0.3) ** 2)));
    parts.push(fieldstone([wide * 1.02, 0.15, (span * 2 / rows) * 1.02], shaded(0x877f6f, random, 0.45), random, 0).translate(px, archAt(d) - 0.055 - rut + random() * 0.014, d));
  }
  return parts.map((part) => part.rotateY(turn).translate(x, 0, z));
}

/** A narrow bridge that sappers lay over the river: trestles in the water, beams on them, planks across, and rope along the sides. In the order in which it is built. */
export function timberBridge(from: Point, to: Point, random: () => number): THREE.BufferGeometry[] {
  const { x, z, turn } = crossing(from, to), half = RIVER.timber / 2 - 0.25, span = RIVER.half * 2 + 3.6, parts: THREE.BufferGeometry[] = [], pole = (a: V3, b: V3, thick: number, color = WOOD) => limb([a, b], [thick, thick * 0.86], shaded(color, random), { sides: 7, rings: 2 });
  const lashing = (at: V3, thick: number) => [0, 1, 2].map((i) => paint(new THREE.TorusGeometry(thick, 0.016, 4, 9).rotateY(Math.PI / 2).rotateX(random() * 0.5 - 0.25).translate(at[0] + (i - 1) * 0.035, at[1], at[2]), ROPE));
  for (const k of [-0.33, -0.11, 0.11, 0.33]) {
    const d = k * span;
    // Two spread legs, a crossbar low down, braces from corner to corner, and the beam they carry.
    parts.push(pole([-half - 0.32, -2.5, d], [-half + 0.12, 0.2, d], 0.12), pole([half + 0.32, -2.5, d], [half - 0.12, 0.2, d], 0.12), pole([-half - 0.2, -0.55, d], [half + 0.2, -0.55, d], 0.07), pole([-half - 0.15, -0.6, d + 0.06], [half - 0.1, 0.05, d + 0.06], 0.05), pole([half + 0.15, -0.6, d - 0.06], [-half + 0.1, 0.05, d - 0.06], 0.05), pole([-half - 0.3, 0.06, d], [half + 0.3, 0.06, d], 0.115));
    for (const s of [-1, 1]) parts.push(...lashing([s * (half - 0.1), 0.06, d], 0.15));
  }
  for (const across of [-0.82, -0.28, 0.28, 0.82]) for (const e of [-1, 1]) parts.push(pole([across * half + random() * 0.05, 0.2, e * span * 0.5], [across * half - random() * 0.05, 0.2, -e * 0.2], 0.085)); // logs, from either bank to past the middle
  for (const e of [-1, 1]) for (const [y, off] of [[0.0, 0], [0.14, 0.12]]) parts.push(pole([-half - 0.4, y, e * (span / 2 - 0.1 + off)], [half + 0.4, y, e * (span / 2 - 0.1 + off)], 0.12)); // sills on the banks
  const planks = 38;
  for (let i = 0; i < planks; i++) {
    const wide = (span / planks) * (0.86 + random() * 0.1), d = ((i + 0.5) / planks - 0.5) * span, long = half * 2 + 0.25 + random() * 0.4;
    parts.push(box([(random() - 0.5) * 0.16, 0, 0], [long, 0.07 + random() * 0.02, wide], shaded(PLANK, random, 0.5)).rotateZ((random() - 0.5) * 0.012).rotateY((random() - 0.5) * 0.05).translate(0, 0.31 + random() * 0.012, d));
  }
  // Wheel boards on top, and posts with a sagging rope.
  for (const s of [-1, 1]) {
    for (let i = 0; i < 4; i++) parts.push(box([s * 0.62, 0.375, ((i + 0.5) / 4 - 0.5) * span], [0.26, 0.045, (span / 4) * 0.97], shaded(PLANK, random, 0.35)));
    const posts = Array.from({ length: 5 }, (_, i): V3 => [s * (half + 0.08), 1.12 + random() * 0.08, (i / 4 - 0.5) * (span - 0.9)]);
    for (const post of posts) parts.push(pole([post[0] - s * 0.03, 0.05, post[2]], post, 0.05));
    for (let i = 1; i < posts.length; i++) { const [a, b] = [posts[i - 1], posts[i]]; parts.push(limb([[a[0], a[1] - 0.08, a[2]], [a[0], a[1] - 0.24, (a[2] + b[2]) / 2], [b[0], b[1] - 0.08, b[2]]], [0.02, 0.02], ROPE, { sides: 5, rings: 7 })); }
  }
  return parts.map((part) => part.rotateY(turn).translate(x, 0, z));
}

/** A basket woven of willow, open at both ends and filled with earth. */
function gabion(filling: number, random: () => number): THREE.BufferGeometry[] {
  const high = 0.88, around = 14, rows = 9, weave = new THREE.CylinderGeometry(0.29, 0.27, high, around, rows, true), p = weave.attributes.position;
  for (let i = 0; i < p.count; i++) { const row = Math.floor(i / (around + 1)), column = i % (around + 1), out = 1 + ((row + (column % around)) % 2 ? 0.055 : -0.03); p.setXYZ(i, p.getX(i) * out, p.getY(i) + high / 2, p.getZ(i) * out); }
  weave.computeVertexNormals();
  return [paint(weave, shaded(0x8a6d43, random, 0.3)), ...Array.from({ length: 7 }, (_, i) => { const a = (i / 7) * Math.PI * 2 + 0.2; return limb([[Math.cos(a) * 0.285, 0.05, Math.sin(a) * 0.285], [Math.cos(a) * 0.3, high + 0.08 + random() * 0.09, Math.sin(a) * 0.3]], [0.016, 0.009], 0x6f5535, { sides: 4, rings: 2 }); }), fieldstone([0.56, 0.24, 0.56], shaded(filling, random, 0.3), random).translate(0, high - 0.02, 0)];
}

/** The colors of a bank: its top, its foot, the lumps that fell off it and what is in the baskets. */
const HEAPS = { earth: [0x66502f, 0x5b4729, 0x6b5434, 0x5b4730], sand: [0xc9a468, 0xba9459, 0xc39d64, 0xb48e55], snow: [0xdde6f0, 0xc9d5e4, 0xe4ebf3, 0xd3deea] };
/** One stretch of sharpened stakes, driven into the ground so that they lean toward the enemy, with a log behind them to hold them up. Each has its own place, like the pieces of a bank. */
export function stakeRow({ from, to }: Wall, ahead: Point, high: (x: number, z: number) => number, random: () => number): { part: THREE.BufferGeometry; x: number; z: number }[] {
  const long = distance(from, to), dx = (to.x - from.x) / long, dz = (to.z - from.z) / long, front = (ahead.x - from.x) * -dz + (ahead.z - from.z) * dx > 0 ? 1 : -1, pieces: { part: THREE.BufferGeometry; x: number; z: number }[] = [];
  /** A point so far along the row, toward the enemy and up. */
  const at = (along: number, out: number, up: number): V3 => { const x = from.x + dx * along - dz * front * out, z = from.z + dz * along + dx * front * out; return [x, high(x, z) + up, z]; };
  const plant = (along: number, points: V3[], radii: number[], color: number) => { const [x, , z] = at(along, 0, 0); pieces.push({ part: limb(points, radii, color, { sides: 7, rings: 7 }), x, z }); };
  const count = Math.round(long / 0.36);
  for (let i = 0; i < count; i++) {
    const along = ((i + 0.5) / count) * long + (random() - 0.5) * 0.08, tip = 1.18 + random() * 0.24, out = 0.52 + random() * 0.14, sway = (random() - 0.5) * 0.16, bark = shaded(0x6b5136, random, 0.35);
    const foot = at(along - sway, -0.5, -0.35), point = at(along + sway, out, tip), on = (t: number): V3 => [0, 1, 2].map((k) => foot[k] + (point[k] - foot[k]) * t) as V3;
    plant(along, [foot, on(0.43), on(0.86)], [0.06, 0.056, 0.05], bark);
    plant(along, [on(0.85), point], [0.052, 0.003], shaded(0xb8966a, random, 0.2)); // the fresh cut
  }
  plant(long / 2, [at(-0.12, -0.13, 0.33), at(long / 2, -0.1, 0.36), at(long + 0.12, -0.13, 0.33)], [0.07, 0.075, 0.066], shaded(0x5f4830, random, 0.2));
  for (const along of [0.3, long - 0.3]) plant(along, [at(along, 0.28, -0.2), at(along, 0, 0.27), at(along, -0.2, 0.6)], [0.05, 0.048, 0.04], shaded(0x6b5136, random, 0.3)); // props
  return pieces;
}
/** One stretch of a bank that sappers dig, seen from behind: earth, sand or snow heaped up toward the enemy, a row of baskets or blocks of packed snow to hold it, a bundle of brushwood on top, and stakes pointing out over the ditch. Each piece has its own place, so that a cannonball can scatter it. */
export function fieldwork({ from, to }: Wall, ditch: Point, stuff: keyof typeof HEAPS, high: (x: number, z: number) => number, random: () => number): { part: THREE.BufferGeometry; x: number; z: number }[] {
  const long = distance(from, to), dx = (to.x - from.x) / long, dz = (to.z - from.z) / long, front = (ditch.x - from.x) * -dz + (ditch.z - from.z) * dx > 0 ? 1 : -1, turn = Math.atan2(-dz, dx), pieces: { part: THREE.BufferGeometry; x: number; z: number }[] = [];
  /** So far along the bank, toward the enemy and up. Parts are made facing the enemy along z. */
  const put = (part: THREE.BufferGeometry, along: number, ahead: number, up = 0) => {
    const x = from.x + dx * along - dz * front * ahead, z = from.z + dz * along + dx * front * ahead;
    pieces.push({ part: part.rotateY(turn + (front > 0 ? 0 : Math.PI)).translate(x, high(x, z) + up, z), x, z });
  };
  const [top, foot, lumps, filling] = HEAPS[stuff], spread = stuff === 'earth' ? 1 : 0.45;
  const clods = Math.max(3, Math.round(long / 0.42));
  for (let i = 0; i < clods; i++) {
    const along = ((i + 0.5) / clods) * long, tall = 0.94 + random() * 0.12;
    put(clod([1.25 + random() * 0.3, tall * 1.7, 1.35 + random() * 0.2], shaded(top, random, 0.16 * spread), random), along, 0.2, 0.08);
    put(clod([0.9 + random() * 0.4, 0.55, 0.9], shaded(foot, random, 0.2 * spread), random), along + (random() - 0.5) * 0.3, 0.72 + random() * 0.12, 0.02);
    for (let k = 0; k < 5; k++) { const size = 0.07 + random() * 0.13; put(fieldstone([size * 1.3, size, size], shaded(lumps, random, 0.5 * spread), random, 0), along + (random() - 0.5) * 0.6, 0.5 + random() * 0.9, 0.1 + Math.max(0, 0.5 - random() * 0.7)); }
  }
  const baskets = Math.max(2, Math.round(long / 0.62));
  if (stuff === 'snow') for (let row = 0; row < 3; row++) for (let i = 0; i < baskets; i++) put(fieldstone([long / baskets + 0.05, 0.36, 0.5], shaded(filling, random, 0.14), random, 2), ((i + (row % 2 ? 0.25 : 0.75)) / baskets) * long, -0.32 + row * 0.04, 0.14 + row * 0.3);
  else for (let i = 0; i < baskets; i++) for (const part of gabion(filling, random)) put(part, ((i + 0.5) / baskets) * long, -0.34);
  const middle = high((from.x + to.x) / 2, (from.z + to.z) / 2), start = high(from.x, from.z) - middle, end = high(to.x, to.z) - middle, [left, right] = front > 0 ? [start, end] : [end, start]; // the bundle follows the slope, below the muskets
  for (let i = 0; i < 9; i++) { const lift = random() * 0.1; put(limb([[-long / 2 - 0.05 + random() * 0.15, left + lift, (random() - 0.5) * 0.17], [0, lift + random() * 0.04, (random() - 0.5) * 0.17], [long / 2 + 0.05 - random() * 0.15, right + lift, (random() - 0.5) * 0.17]], [0.022, 0.026, 0.014], shaded(0x6d5434, random, 0.5), { sides: 5, rings: 4 }), long / 2, -0.2, 0.91); } // the bundle
  const stakes = Math.max(2, Math.round(long / 0.5));
  for (let i = 0; i < stakes; i++) { const lean = 0.42 + random() * 0.16, reach = 1.0 + random() * 0.2; put(limb([[0, 0.25, -0.2], [(random() - 0.5) * 0.1, 0.25 + Math.sin(lean) * reach, Math.cos(lean) * reach], [(random() - 0.5) * 0.1, 0.25 + Math.sin(lean) * (reach + 0.2), Math.cos(lean) * (reach + 0.2)]], [0.05, 0.045, 0.004], shaded(0x8a7048, random, 0.3), { sides: 6, rings: 5 }), ((i + 0.5) / stakes) * long, 0.42, 0.1); }
  return pieces;
}

/** The great bridge from below its roadway up: arches on pillars with pointed feet, walks along both sides, and lamps and statues on the walls. Across it is x, and along it z. `glass` is what glows. */
export function greatBridge({ half, wider, middle }: Span, random: () => number): { stones: THREE.BufferGeometry[]; glass: THREE.BufferGeometry[] } {
  const stones: THREE.BufferGeometry[] = [], glass: THREE.BufferGeometry[] = [], LONG = 135, PITCH = 15, ARCH = { half: 5.6, foot: -6.5, crown: -1.5 }, STONE = 0x9c927e, DARK = 0x23211e, IRON = 0x24282a;
  const block = (x: number, y: number, z: number, wide: number, high: number, long: number, color = STONE, spread = 0.18) => stones.push(box([x, y, z], [wide, high, long], shaded(color, random, spread)));
  /** One arch between two pillars, in the side of the bridge at `x`, which looks out to `side`. */
  const arch = (x: number, side: number, z: number) => {
    const face = new THREE.Shape([[-PITCH / 2, -11], [-PITCH / 2, -0.3], [PITCH / 2, -0.3], [PITCH / 2, -11], [ARCH.half, -11]].map(([a, b]) => new THREE.Vector2(a, b)));
    for (let i = 0; i <= 20; i++) { const a = (Math.PI * i) / 20; face.lineTo(ARCH.half * Math.cos(a), ARCH.foot + (ARCH.crown - ARCH.foot) * Math.sin(a)); }
    face.lineTo(-ARCH.half, -11);
    stones.push(paint(new THREE.ExtrudeGeometry(face, { depth: 1.1, bevelEnabled: false }).translate(0, 0, -0.55).rotateY(-Math.PI / 2).translate(x, 0, z), 0x8a806d));
    stones.push(box([x - side * 0.62, -5.6, z], [0.1, 10.6, PITCH], DARK)); // it is dark under there
    for (let i = 0; i < 17; i++) { // wedge stones, the middle one larger
      const a = (Math.PI * (i + 0.5)) / 17, key = i === 8 ? 1.35 : 1;
      stones.push(box([0, 0, 0], [0.5, 0.8 * key, 1], shaded(WORN, random, 0.24)).rotateX(Math.atan2(Math.cos(a) / ARCH.half, Math.sin(a) / (ARCH.crown - ARCH.foot))).translate(x + side * 0.42, ARCH.foot + (ARCH.crown - ARCH.foot + 0.32) * Math.sin(a), z + (ARCH.half + 0.3) * Math.cos(a)));
    }
    for (let y = -5.2; y < -0.6; y += 0.52) for (const s of [-1, 1]) for (let d = PITCH / 2; d > 0.2; ) { // courses of blocks beside the arch
      const long = 0.8 + random() * 0.7, at = d - long / 2, up = (y + 0.3 - ARCH.foot) / (ARCH.crown - ARCH.foot), open = up < 1 ? ARCH.half * Math.sqrt(1 - Math.max(0, up) ** 2) + 0.85 : 0;
      if (at - long / 2 < open) break;
      block(x + side * 0.56, y, z + s * at, 0.14, 0.49, long - 0.04, STONE, 0.3);
      d -= long;
    }
  };
  /** A pillar with a pointed foot that splits the water, and what stands on the wall above it. */
  const pillar = (x: number, side: number, z: number, top: 'lamp' | 'statue') => {
    const foot = new THREE.CylinderGeometry(2.1, 2.3, 7.4, 6).translate(x + side * 0.7, -7.3, z), cap = new THREE.ConeGeometry(2.25, 1.5, 6).translate(x + side * 0.7, -2.9, z);
    stones.push(paint(foot, shaded(0x7d7464, random, 0.15)), paint(cap, shaded(WORN, random, 0.15)), paint(new THREE.CylinderGeometry(2.42, 2.42, 0.35, 6).translate(x + side * 0.7, -3.7, z), STONE));
    block(x + side * 0.55, -1.7, z, 1, 3.4, 1.9); // it goes on up the side as a flat buttress
    block(x - side * 0.35, 0.75, z, 1.1, 1.3, 1.3); block(x - side * 0.35, 1.45, z, 1.3, 0.16, 1.5, WORN); // the foot of the lamp or statue
    const at = x - side * 0.35;
    if (top === 'lamp') {
      const post = (y: number, low: number, high: number, tall: number) => stones.push(paint(new THREE.CylinderGeometry(high, low, tall, 8).translate(at, y + tall / 2, z), IRON));
      post(1.5, 0.2, 0.09, 0.45); post(1.95, 0.06, 0.05, 2.2); post(3.05, 0.1, 0.1, 0.08); post(4.15, 0.07, 0.19, 0.12);
      for (const s of [-1, 1]) stones.push(box([at, 3.85, z + s * 0.27], [0.05, 0.05, 0.5], IRON));
      glass.push(paint(new THREE.CylinderGeometry(0.2, 0.13, 0.42, 6).translate(at, 4.48, z), 0xffd79a));
      stones.push(paint(new THREE.ConeGeometry(0.27, 0.26, 6).translate(at, 4.82, z), IRON), paint(new THREE.SphereGeometry(0.05, 6, 5).translate(at, 4.99, z), IRON));
    } else { // a woman in a long robe who holds up a wreath, and looks down the bridge
      const pale = 0xb9b2a2, looks = z < 0 ? -1 : 1, part = (...points: V3[]) => points.map(([a, b, c]): V3 => [at + a, 1.53 + b, z + c * looks]);
      stones.push(
        turned([[0.02, 0], [0.42, 0], [0.38, 0.35], [0.29, 0.95], [0.2, 1.35], [0.25, 1.62], [0.24, 1.8], [0.1, 1.95], [0.075, 2.05]], pale, { sides: 14, depth: 0.8 }).translate(at, 1.53, z),
        ...Array.from({ length: 9 }, (_, i) => { const a = (i / 9) * 6.28; return limb(part([Math.cos(a) * 0.4, 0.02, Math.sin(a) * 0.32], [Math.cos(a) * 0.3, 0.8, Math.sin(a) * 0.24], [Math.cos(a) * 0.17, 1.34, Math.sin(a) * 0.14]), [0.05, 0.04, 0.015], pale, { sides: 5, rings: 5 }); }), // the folds of the robe
        ball([at, 3.77, z], [0.125, 0.16, 0.14], pale), ball([at, 3.84, z - 0.07 * looks], [0.14, 0.13, 0.13], 0xa39b8a),
        limb(part([0.22, 1.72, 0], [0.38, 2.05, 0.14], [0.3, 2.45, 0.28]), [0.075, 0.06, 0.04], pale, { sides: 7, rings: 6 }), limb(part([-0.22, 1.72, 0], [-0.34, 1.38, 0.05], [-0.2, 1.16, 0.22]), [0.075, 0.06, 0.04], pale, { sides: 7, rings: 6 }),
        hoop([at + 0.3, 4.16, z + 0.3 * looks], 0.17, 0.035, pale, [Math.PI / 2, 0, 0]),
      );
    }
  };
  /** The walk, its kerb and the ledge under the wall. */
  const walk = (x: number, side: number, from: number, to: number) => {
    const long = (to - from) / Math.round((to - from) / 1.25);
    for (let z = from + long / 2; z < to; z += long) for (const [wide, off] of [[0.32, -3.14], [1.28, -2.33], [1.28, -1.03]]) block(x + side * off, -0.25, z, wide - 0.02, 0.78, long - 0.025, wide < 1 ? WORN : STONE, 0.16);
    block(x - side * 1.4, -0.3, (from + to) / 2, 3.7, 0.8, to - from, 0x5f584b, 0); // what shows in the gaps between the slabs
    for (let z = from + long / 2; z < to; z += long) { block(x + side * 0.12, -0.2, z, 1.2, 0.68, long - 0.03, STONE, 0.14); block(x + side * 0.45, -0.42, z, 1.2, 0.26, long - 0.02, WORN, 0.2); }
  };
  for (const side of [-1, 1]) {
    for (let z = middle + PITCH / 2; z < LONG; z += PITCH) for (const end of [-1, 1]) {
      const count = Math.round((z - middle) / PITCH - 0.5);
      arch(side * half, side, end * z);
      pillar(side * half, side, end * (z + PITCH / 2), count % 2 ? 'lamp' : 'statue');
    }
    for (const end of [-1, 1]) { arch(side * wider, side, (end * PITCH) / 2); walk(side * half, side, end > 0 ? middle : -LONG, end > 0 ? LONG : -middle); pillar(side * wider, side, end * middle, 'lamp'); }
    pillar(side * wider, side, 0, 'statue');
    walk(side * wider, side, -middle, middle);
    for (const end of [-1, 1]) block((side * (half + wider)) / 2, -5.6, end * (middle - 0.1), wider - half, 10.8, 0.9, 0x8a806d, 0); // where it grows wider
    for (const end of [-1, 1]) block((side * (half + wider)) / 2 - side * 1.5, -0.25, end * (middle - 1.7), wider - half + 3.3, 0.782, 3.35, STONE, 0.1);
  }
  return { stones, glass };
}
