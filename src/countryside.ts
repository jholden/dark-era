// The small things that make the land look lived in and overgrown: bushes, logs, reeds, haystacks, carts, wells and fences. Nobody is hidden by them, and only the largest are in anyone's way.
import * as THREE from 'three';
import type { Land } from './cover';
import type { FogOfWar } from './fog';
import { type Foliage, RAGGED, SNOW_CAPS, groundHeight, inLeaf, leafMass, sway } from './landscape';
import { MAP, RIVER, distance, randomFrom, type Ground, type Point, type Prop } from './map';
import { box, limb, merge, paint, turned } from './shapes';

/** One thing standing somewhere. `sink` pushes it into the ground. */
interface Spot extends Point { turn: number; size: number; tall: number; color: THREE.Color; sink?: number }
const PATCH = 60;
/** Drawn in patches, so those off the screen cost nothing. */
function plant(geometry: THREE.BufferGeometry, material: THREE.Material, spots: Spot[], lush?: Foliage['lush']): THREE.InstancedMesh[] {
  const patches = new Map<string, Spot[]>(), matrix = new THREE.Matrix4(), turn = new THREE.Quaternion(), up = new THREE.Vector3(0, 1, 0);
  for (const spot of spots) { const key = `${Math.floor(spot.x / PATCH)} ${Math.floor(spot.z / PATCH)}`; patches.set(key, [...(patches.get(key) ?? []), spot]); }
  return [...patches.values()].map((patch) => {
    const mesh = new THREE.InstancedMesh(geometry, material, patch.length);
    patch.forEach(({ x, z, turn: a, size, tall, color, sink = 0 }, i) => {
      mesh.setMatrixAt(i, matrix.compose(new THREE.Vector3(x, groundHeight(x, z) - sink, z), turn.setFromAxisAngle(up, a), new THREE.Vector3(size, tall, size)));
      mesh.setColorAt(i, color);
    });
    if (lush) mesh.userData = { near: geometry, lush } satisfies Foliage;
    mesh.receiveShadow = true; // but they cast none, which would double the work of drawing them
    mesh.computeBoundingSphere();
    return mesh;
  });
}

const BUSHES = 420, SAPLINGS = 130, LOGS = 34, STUMPS = 46;
/** What grows and lies at the edge of the woods and under the trees. */
export function buildUndergrowth(fog: FogOfWar, ground: Ground, land: Land): THREE.InstancedMesh[] {
  const { snowy } = ground.spec, random = randomFrom(41), relief = snowy ? SNOW_CAPS : undefined;
  const spots = (count: number, from: number, to: number, apart: number, make: (p: Point) => Omit<Spot, 'x' | 'z'>): Spot[] => {
    const found: Spot[] = [];
    for (let tries = 0; tries < count * 60 && found.length < count; tries++) {
      const p = { x: (random() * 2 - 1) * (MAP.halfWidth + 8), z: (random() * 2 - 1) * (MAP.halfDepth + 8) }, depth = ground.woodsDepth(p);
      if (depth < from || depth > to || ground.toBuilding(p) < 2.5 || ground.toWall(p) < 1.5 || ground.toRiver(p) < RIVER.half + 2 || ground.iceDepth(p) < 1.05 || land.at(p).road > 0.05 || ground.trees.some((t) => distance(t, p) < apart)) continue;
      found.push({ ...p, ...make(p) });
    }
    return found;
  };
  const leafy = (dark: number) => (snowy ? new THREE.Color().setHSL(0.08 + random() * 0.03, 0.22, dark * 0.75) : new THREE.Color().setHSL(0.17 + random() * 0.11, 0.3, dark + random() * 0.25));
  const wild = (low: number, high: number) => { const size = low + random() * (high - low); return { turn: random() * 6.28, size, tall: size * (0.75 + random() * 0.5) }; };
  const leaves = fog.apply(new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.88 }), { relief: RAGGED + (relief ?? ''), vertex: sway('max(0.0, position.y - 0.3)', 0.05), color: 'diffuseColor.rgb *= 0.4 + 1.1 * (noise(vField.xz * 6.0 + vField.y * 4.0) * 0.55 + noise(vField.zy * 13.0 + vField.x * 6.0) * 0.45);' });
  const lushLeaves = fog.apply(new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.82, side: THREE.DoubleSide }), { relief, litFromAbove: true, vertex: sway('max(0.0, position.y - 0.3)', 0.05), color: 'diffuseColor.rgb *= 0.7 + 0.5 * noise(vField.xz * 3.0 + vField.y * 2.0);' });
  const wood = fog.apply(new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.95 }), { relief, color: 'diffuseColor.rgb *= 0.6 + 0.7 * noise(vField.xz * 7.0 + vField.y * 9.0);' });
  const bush = merge([leafMass([0, 0.45, 0], [0.85, 0.7, 0.8], 3, 0x587238, 2), leafMass([0.65, 0.3, 0.3], [0.6, 0.5, 0.6], 8, 0x4c6530, 2), leafMass([-0.45, 0.32, -0.5], [0.65, 0.5, 0.55], 5, 0x647c3e, 2)]);
  const sapling = merge([limb([[0, -0.2, 0], [0.04, 1, 0], [0, 2.1, 0.03]], [0.06, 0.045, 0.02], 0x6a5842, { sides: 5, rings: 4 }), leafMass([0, 1.75, 0], [0.55, 0.75, 0.55], 2, 0x6b8a3c, 2), leafMass([0.18, 2.4, 0.05], [0.36, 0.5, 0.36], 6, 0x7a9846, 2)]);
  const bark = 0x5a4632, cut = 0xb0926a, end = (x: number) => paint(new THREE.CylinderGeometry(0.2, 0.2, 0.02, 9).rotateZ(Math.PI / 2).translate(x, 0.14, 0), cut);
  const log = merge([paint(new THREE.CylinderGeometry(0.21, 0.28, 3.6, 9).rotateZ(Math.PI / 2).translate(0, 0.14, 0), bark), end(-1.81), end(1.81), limb([[0.5, 0.2, 0], [0.9, 0.6, 0.35], [1, 0.95, 0.5]], [0.08, 0.05, 0.02], bark, { sides: 5, rings: 3 })]);
  const stump = merge([paint(new THREE.CylinderGeometry(0.3, 0.45, 0.85, 10).translate(0, 0.1, 0), bark), paint(new THREE.CylinderGeometry(0.27, 0.27, 0.03, 10).translate(0, 0.53, 0), cut)]);
  const plain = () => new THREE.Color().setScalar(0.75 + random() * 0.35);
  return [
    ...plant(bush, leaves, spots(BUSHES, 0.97, 1.17, 1.1, () => ({ ...wild(0.65, 1.5), color: leafy(0.5) })), inLeaf(bush, [800, 0.17, 0.095, 11], leaves, lushLeaves)),
    ...(snowy ? [] : plant(sapling, leaves, spots(SAPLINGS, 0.96, 1.13, 1.4, () => ({ ...wild(0.7, 1.7), color: leafy(0.6) })), inLeaf(sapling, [520, 0.14, 0.08, 13], leaves, lushLeaves))),
    ...plant(log, wood, spots(LOGS, 1, 1.4, 1.8, () => ({ ...wild(0.8, 1.3), color: plain() }))),
    ...plant(stump, wood, spots(STUMPS, 0.94, 1.25, 1.2, () => ({ ...wild(0.7, 1.2), color: plain() }))),
  ];
}

const RIVER_REEDS = 760, MARSH_REEDS = 420, RIVER_STONES = 150;
/** Reeds and cattails in clumps along the river and in the marshes, and stones in the shallows. */
export function buildBanks(fog: FogOfWar, ground: Ground): THREE.InstancedMesh[] {
  const { reaches, spec: { snowy, marshes } } = ground, random = randomFrom(43);
  if (!reaches.length && !marshes.length) return [];
  const blades = Array.from({ length: 8 }, (_, i) => {
    const a = i * 2.4, tall = 0.95 + (i % 4) * 0.24, out = 0.1 + (i % 3) * 0.09, x = Math.cos(a), z = Math.sin(a);
    const stem = limb([[x * out * 0.4, -0.3, z * out * 0.4], [x * out, tall * 0.55, z * out], [x * out * 2.1, tall, z * out * 2.1]], [0.016, 0.014, 0.003], 0x7d8544, { sides: 3, rings: 3 });
    return i % 4 === 3 ? [stem, paint(new THREE.CylinderGeometry(0.035, 0.035, 0.2, 5).translate(x * out * 2, tall - 0.06, z * out * 2), 0x4a3220)] : [stem];
  }).flat();
  const material = fog.apply(new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.9 }), { vertex: sway('position.y * position.y', 0.16) });
  const reed = (p: Point): Spot => { const size = 0.8 + random() * 0.6; return { ...p, turn: random() * 6.28, size, tall: size * (0.8 + random() * 0.45), color: snowy ? new THREE.Color(1.15, 0.95, 0.75) : new THREE.Color().setHSL(0.14 + random() * 0.08, 0.35, 0.6 + random() * 0.25) }; };
  const isCrossing = (p: Point) => reaches.some((r) => r.kind !== 'deep' && distance(p, { x: (r.from.x + r.to.x) / 2, z: (r.from.z + r.to.z) / 2 }) < RIVER[r.kind] / 2 + 4.5);
  /** A spot so far from the middle of the river. */
  const beside = (least: number, most: number): Point => {
    const { from, to } = reaches[Math.floor(random() * reaches.length)], t = random(), long = distance(from, to), off = (random() < 0.5 ? -1 : 1) * (least + random() * (most - least));
    return { x: from.x + (to.x - from.x) * t - ((to.z - from.z) / long) * off, z: from.z + (to.z - from.z) * t + ((to.x - from.x) / long) * off };
  };
  const reeds: Spot[] = [], stones: Spot[] = [];
  for (let tries = 0; reaches.length && tries < RIVER_REEDS * 8 && reeds.length < RIVER_REEDS; tries++) {
    const p = beside(RIVER.half - 0.2, RIVER.half + 1.7);
    if (ground.toRiver(p) > RIVER.half - 0.4 && !isCrossing(p) && Math.sin(p.x * 0.42 + p.z * 0.21) + Math.sin(p.z * 0.63 + 1) * 0.6 > 0.15) reeds.push(reed(p));
  }
  for (let i = 0; marshes.length && i < MARSH_REEDS; i++) {
    const marsh = marshes[Math.floor(random() * marshes.length)], a = random() * 6.28, d = Math.sqrt(random()), p = { x: marsh.x + Math.cos(a) * d * marsh.halfWidth, z: marsh.z + Math.sin(a) * d * marsh.halfDepth };
    if (ground.marshDepth(p) < 0.95 && ground.toRoad(p) > 2) reeds.push(reed(p));
  }
  for (let i = 0; reaches.length && i < RIVER_STONES; i++) {
    const p = beside(RIVER.half - 1.6, RIVER.half + 1.4), size = 0.25 + random() ** 2 * 1.1;
    if (!reaches.some((r) => r.kind === 'bridge' && distance(p, { x: (r.from.x + r.to.x) / 2, z: (r.from.z + r.to.z) / 2 }) < RIVER.half + 3.5)) stones.push({ ...p, turn: random() * 6.28, size, tall: size * (0.6 + random() * 0.5), color: new THREE.Color().setScalar(0.6 + random() * 0.4), sink: Math.min(0, groundHeight(p.x, p.z) - RIVER.water + 0.12) });
  }
  const rock = fog.apply(new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.55 }), { color: 'diffuseColor.rgb *= 0.65 + 0.6 * noise(vField.xz * 6.0 + vField.y * 4.0);', relief: snowy ? SNOW_CAPS : undefined });
  return [...plant(merge(blades), material, reeds), ...plant(leafMass([0, 0, 0], [0.6, 0.42, 0.5], 4, 0x837f74, 2), rock, stones)];
}

const WOOD = 0x6a5238, OLD_WOOD = 0x7d6a50, HAY = 0xb5964c, STONE = 0x8f897c;
const rod = (radius: number, length: number, color: number, sides = 7) => paint(new THREE.CylinderGeometry(radius, radius, length, sides), color);
const barrel = () => [paint(turned([[0.01, 0], [0.24, 0], [0.31, 0.42], [0.24, 0.84], [0.01, 0.84]], WOOD, { sides: 10, steps: 6 }), WOOD), ...[0.2, 0.64].map((y) => paint(new THREE.CylinderGeometry(0.302, 0.302, 0.05, 10).translate(0, y, 0), 0x2f2c29))];
const woodpile = () => [0, 1, 2, 3].flatMap((row) => Array.from({ length: 8 - (row % 2) }, (_, i) => rod(0.12, 0.7, i % 3 ? 0x8a6e4a : 0x6f5538, 6).rotateZ(Math.PI / 2).translate(0, 0.1 + row * 0.21, (i - 3.5 + (row % 2) / 2) * 0.24)));
const haystack = () => [turned([[0.01, -0.3], [1.25, -0.3], [1.5, 0.35], [1.35, 1.1], [0.8, 1.9], [0.2, 2.4], [0.01, 2.45]], HAY, { sides: 14, steps: 9 }), rod(0.05, 1, WOOD).translate(0, 2.6, 0)];
const cart = (loaded: boolean) => [
  box([0, 0.78, 0], [2.3, 0.1, 1.15], OLD_WOOD), ...[-1, 1].flatMap((s) => [box([0, 1.02, s * 0.56], [2.3, 0.36, 0.06], OLD_WOOD), box([1.75, 0.7, s * 0.36], [1.7, 0.08, 0.08], WOOD)]), box([-1.13, 1.02, 0], [0.06, 0.36, 1.1], OLD_WOOD),
  ...[-1, 1].flatMap((s) => [paint(new THREE.TorusGeometry(0.62, 0.055, 5, 18).translate(0, 0.62, s * 0.7), WOOD), ...[0, 1, 2, 3].map((k) => box([0, 0, 0], [1.2, 0.06, 0.05], WOOD).rotateZ((k * Math.PI) / 4).translate(0, 0.62, s * 0.7))]),
  rod(0.05, 1.5, WOOD).rotateX(Math.PI / 2).translate(0, 0.62, 0), ...(loaded ? [leafMass([-0.05, 1.3, 0], [1.05, 0.5, 0.6], 3, HAY, 2)] : []),
];
const well = () => [
  ...[0, 1, 2].flatMap((row) => Array.from({ length: 9 }, (_, i) => box([0.72, 0.08 + row * 0.29, 0], [0.26, 0.28, 0.5], (i + row) % 3 ? STONE : 0x7b7568).rotateY(((i + (row % 2) / 2) / 9) * Math.PI * 2))),
  paint(new THREE.CylinderGeometry(0.6, 0.6, 0.02, 14).translate(0, 0.45, 0), 0x10171a), ...[-1, 1].map((s) => box([s * 0.78, 1.2, 0], [0.12, 1.9, 0.12], WOOD)), rod(0.07, 1.5, WOOD).rotateZ(Math.PI / 2).translate(0, 1.6, 0),
  ...[-1, 1].map((s) => box([0, 0, s * 0.42], [1.95, 0.07, 0.95], 0x6b4a36).rotateX(s * 0.62).translate(0, 2.1, 0)), rod(0.12, 0.26, OLD_WOOD).translate(0.1, 0.98, 0.0), rod(0.012, 0.5, 0xa08c62, 4).translate(0.1, 1.35, 0),
];
const graves = (random: () => number) => Array.from({ length: 10 }, (_, i) => box([0, 0.28, 0], [0.5, 0.95 + random() * 0.2, 0.13], i % 3 ? STONE : 0x77736a).rotateZ((random() - 0.5) * 0.16).rotateX((random() - 0.5) * 0.16).translate((i % 5 - 2) * 1.5, 0, i < 5 ? 0 : -1.5));

/** Everything that stands around the houses and barns. */
export function buildYards(ground: Ground): THREE.BufferGeometry[] {
  const random = randomFrom(47), make: Record<Prop['kind'], () => THREE.BufferGeometry[]> = { woodpile, barrel, well, haystack, cart: () => cart(false), loadedCart: () => cart(true), graves: () => graves(random) };
  return ground.props.flatMap(({ kind, x, z, turn }) => make[kind]().map((part) => part.rotateY(turn).translate(x, groundHeight(x, z), z)));
}

/** One post of a fence with the rails to the next. Whoever marches through it knocks it over. */
interface Panel extends Point { next: Point | null; first: number; count: number; fallen: number; side: number }
/** Split rail fences all around the fields, with a gate. The rails run from post to post, so they follow the ground. */
export function buildFences(fog: FogOfWar, ground: Ground, land: Land): THREE.Mesh[] {
  const random = randomFrom(53), parts: THREE.BufferGeometry[] = [], panels: Panel[] = [];
  let first = 0;
  for (const field of land.fields) {
    const posts = land.fenceOf(field).map((p) => ({ ...p, free: ground.isRoomFor(p, 1), up: groundHeight(p.x, p.z), tall: 1.05 + random() * 0.12 }));
    posts.forEach((post, i) => {
      if (!post.free) return;
      const own = [limb([[post.x, post.up - 0.3, post.z], [post.x + (random() - 0.5) * 0.06, post.up + post.tall, post.z + (random() - 0.5) * 0.06]], [0.075, 0.06], OLD_WOOD, { sides: 6, rings: 2 })];
      const next = posts[i + 1]?.free ? posts[i + 1] : null;
      if (next) for (const y of [0.42, 0.86]) own.push(limb([[post.x, post.up + y + (random() - 0.5) * 0.07, post.z], [next.x, next.up + y + (random() - 0.5) * 0.07, next.z]], [0.045, 0.055, 0.04], random() < 0.5 ? OLD_WOOD : WOOD, { sides: 5, rings: 2, flatten: 0.7 }));
      const count = own.reduce((sum, part) => sum + part.attributes.position.count, 0);
      panels.push({ x: post.x, z: post.z, next: next && { x: next.x, z: next.z }, first, count, fallen: 0, side: 1 });
      first += count;
      parts.push(...own);
    });
  }
  if (!parts.length) return [];
  const mesh = new THREE.Mesh(merge(parts), fog.apply(new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.95 }), { relief: ground.spec.snowy ? SNOW_CAPS : undefined, color: 'diffuseColor.rgb *= 0.6 + 0.7 * noise(vField.xz * 7.0 + vField.y * 9.0);' }));
  mesh.castShadow = mesh.receiveShadow = true;
  mesh.userData = { panels, upright: Float32Array.from(mesh.geometry.attributes.position.array) };
  return [mesh];
}
const FALLS = { seconds: 0.45, reach: 0.55, flat: 1.45 };
/** Topples the fences that men and horses march through. Returns whether any fell. */
export function trample(fences: THREE.Mesh, men: { x: number; z: number; heading: number; speed: number }[], dt: number): boolean {
  const { panels, upright } = fences.userData as { panels: Panel[]; upright: Float32Array }, position = fences.geometry.attributes.position as THREE.BufferAttribute, movers = men.filter((m) => m.speed > 0.3);
  let changed = false;
  for (const panel of panels) {
    const { x, z, next, first, count } = panel, dx = (next?.x ?? x) - x, dz = (next?.z ?? z) - z, long = Math.hypot(dx, dz);
    if (panel.fallen >= 1) continue;
    if (!panel.fallen) {
      const by = movers.find((m) => { const t = long ? Math.max(0, Math.min(1, ((m.x - x) * dx + (m.z - z) * dz) / (long * long))) : 0; return Math.abs(m.x - x) < 4 && Math.hypot(m.x - x - dx * t, m.z - z - dz * t) < FALLS.reach; });
      if (!by) continue;
      panel.side = Math.sin(by.heading) * -dz + Math.cos(by.heading) * dx >= 0 ? 1 : -1; // the way he is going
    }
    panel.fallen = Math.min(1, panel.fallen + dt / FALLS.seconds);
    const angle = FALLS.flat * panel.fallen ** 2, sin = Math.sin(angle) * panel.side, cos = Math.cos(angle), across = long ? { x: -dz / long, z: dx / long } : { x: 1, z: 0 };
    for (let i = first; i < first + count; i++) {
      const px = upright[i * 3], py = upright[i * 3 + 1], pz = upright[i * 3 + 2], ground = groundHeight(px, pz), up = py - ground;
      position.setXYZ(i, px + across.x * up * sin, groundHeight(px + across.x * up * sin, pz + across.z * up * sin) + up * cos + 0.06 * panel.fallen, pz + across.z * up * sin);
    }
    position.addUpdateRange(first * 3, count * 3);
    changed = true;
  }
  if (changed) position.needsUpdate = true;
  return changed;
}
