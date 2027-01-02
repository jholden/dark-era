// Draws the battlefields: rolling or frozen ground, swaying grass, trees, rocks and falling snow.
import * as THREE from 'three';
import { dressBuildings } from './dressing';
import { fieldstone, fieldwork, stoneBridge, timberBridge, greatBridge, stakeRow } from './bridges';
import { buildLawn, leafed, type Lawn } from './lawn';
import { mergeVertices } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { wind } from './flags';
import { buildBanks, buildFences, buildUndergrowth, buildYards } from './countryside';
import { Land } from './cover';
import { WOUNDED, breakOff, brokenTrunk, closeCuts, freeFall, healTrees } from './treewounds';
import type { FogOfWar } from './fog';
import { ACROSS, FORWARD, type Building, type Wall } from './battlefields';
import { DOOR, FLOOR_HEIGHT, MAP, RAMPART, RIVER, SPAN, distance, groundOf, randomFrom, type Ground, type Opening, type Point, type Mark, type Tree } from './map';
import { simplified } from './simplify';
import { box, hoop, limb, merge, paint, turned, type V3 } from './shapes';

const GRASS_TUFTS = 20000;
const DESERT_TUFTS = 900;
const DRY_TUFTS = 3500; // what pokes through the snow

let current = groundOf('forest');
export const groundHeight = (x: number, z: number) => current.height(x, z);
/** How deep a hole a shot has left here, below zero on its rim. */
export const dentAt = (x: number, z: number) => current.craterDepth({ x, z });
/** Whether a horse galloping loose can pass here. */
export const isOpen = (p: { x: number; z: number }) => current.outside(p, 0.9) === p && !current.trunkAt(p);
const HORSE = { tail: 1.8, nose: 1.65, thick: 0.35 }; // how far it reaches behind and ahead of its middle, and half as wide as it is
/** How far a horse has to stand forward, or back if below zero, to keep its tail and nose out of buildings and walls. */
export function horseRoom(p: { x: number; z: number }, heading: number): number {
  const beyond = (reach: number, way: number) => {
    for (let d = 0.3; d <= reach; d += 0.3) { const at = { x: p.x + Math.sin(heading) * d * way, z: p.z + Math.cos(heading) * d * way }; if (current.outside(at, HORSE.thick, true) !== at) return reach - d + 0.3; }
    return 0;
  };
  return beyond(HORSE.tail, -1) - beyond(HORSE.nose, 1);
}
export const setGround = (ground: Ground) => { current = ground; };

export const sway = (stiffness: string, amount: number) => `
  vec3 root = instanceMatrix[3].xyz;
  float gust = sin(windTime * 1.7 - dot(root.xz, windDirection) * 0.22) * 0.5 + 0.65 + sin(windTime * 4.1 + root.x * 1.3) * 0.12;
  float bendBy = ${stiffness} * gust * ${amount.toFixed(3)};
  // The tuft is turned at random, so undo its turn to lean downwind.
  vec2 lean = vec2(dot(instanceMatrix[0].xz, windDirection), dot(instanceMatrix[2].xz, windDirection));
  transformed.xz += lean * bendBy;`;

export interface Landscape { group: THREE.Group; surface: THREE.Mesh; grass: THREE.Object3D; falling: Falling; ground: Ground; scarred: boolean; toppling: Toppling[]; lamps: boolean; chimneys: THREE.Vector3[]; built: THREE.Material; land: Land; doors: Doors | null; lawn?: Lawn; dressed?: boolean; sites: Map<string, THREE.Mesh> } // `built` is for what sappers build
export function buildLandscape(fog: FogOfWar, ground: Ground, lamps: boolean): Landscape {
  setGround(ground);
  healTrees();
  const group = new THREE.Group();
  const land = new Land(ground);
  const surface = buildSurface(fog, ground, land);
  const { snowy, desert } = ground.spec, town = ground.spec.town || ground.spec.span, grass = new THREE.Group();
  if (!town) grass.add(buildGrass(fog, ground, land));
  if (!snowy && !desert && !town) grass.add(buildFlowers(fog, ground, land));
  if (!desert && !town) grass.add(...buildUndergrowth(fog, ground, land), ...buildBanks(fog, ground));
  const doors = buildDoors(fog, ground);
  const falling = snowy ? buildFlakes(new THREE.Color(1, 1, 1), 0.75, BLIZZARD_FLAKES, CALM_FLAKES) : desert ? buildFlakes(new THREE.Color(0.8, 0.6, 0.36), 0.5, SAND_GRAINS, 0) : buildRain();
  group.add(surface, grass, ...buildTrees(fog, ground), ...(town ? [] : [buildRocks(fog, ground, land)]), ...buildFarms(fog, ground, lamps), ...buildRiver(fog, ground), ...buildSpan(fog, ground), ...(desert ? [] : buildFences(fog, ground, land)), ...(doors ? [doors.mesh] : []), falling);
  return { land, doors, group, surface, grass, falling, ground, scarred: false, toppling: [], sites: new Map(), lamps, chimneys: ground.buildings.filter((b) => b.kind === 'house' && b.look % 3 !== 2 && !desert).map(chimneyTop), built: fog.apply(new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.95 }), { color: 'diffuseColor.rgb *= 0.65 + 0.6 * noise(vField.xz * 6.0 + vField.y * 5.0);' }) };
}

/** What only the highest graphics show: the craft in the buildings, and grass and wheat, which don't do well in snow or sand. */
export function addFinery(landscape: Landscape, fog: FogOfWar) {
  const { ground, group, surface } = landscape;
  if (!landscape.dressed && !ground.spec.desert) {
    for (const mesh of dressBuildings(fog, ground, ground.spec.snowy ? SNOW_CAPS : undefined)) { mesh.userData.finery = true; group.add(mesh); }
    landscape.dressed = true;
  }
  if (landscape.lawn || ground.spec.snowy || ground.spec.desert || ground.spec.town || ground.spec.span) return;
  landscape.lawn = buildLawn(fog, ground, surface, GRID.columns, GRID.rows, MAP.halfWidth * 2 + 60, MAP.halfDepth * 2 + 60, landscape.land);
  for (const mesh of landscape.lawn.meshes) { mesh.userData.finery = true; group.add(mesh); }
}

/** Digs a crater into the ground, or knocks a hole in a wall. */
export function scar(landscape: Landscape, mark: Mark) {
  const { ground, group, surface, grass } = landscape;
  const felled = mark.felled && ground.trees.find((tree) => distance(tree, mark) < 0.1);
  ground.scar(mark);
  landscape.scarred = true;
  if (mark.depth) {
    dig(surface.geometry, ground, mark);
    landscape.lawn?.regrow();
    const away = new THREE.Matrix4().makeScale(0, 0, 0), matrix = new THREE.Matrix4();
    grass.traverse((plants) => {
      if (!(plants instanceof THREE.InstancedMesh)) return;
      const places = plants.instanceMatrix.array;
      for (let i = 0; i < plants.count; i++) if (Math.hypot(places[i * 16 + 12] - mark.x, places[i * 16 + 14] - mark.z) < mark.radius * 1.15) plants.setMatrixAt(i, away);
      plants.instanceMatrix.needsUpdate = true;
    });
    for (const rocks of group.children) if (rocks instanceof THREE.InstancedMesh && rocks.name === 'rocks') {
      for (let i = 0; i < rocks.count; i++) {
        rocks.getMatrixAt(i, matrix);
        const [x, , z] = [matrix.elements[12], 0, matrix.elements[14]];
        if (Math.hypot(x - mark.x, z - mark.z) < mark.radius * 1.5) rocks.setMatrixAt(i, matrix.setPosition(x, groundHeight(x, z), z));
      }
      rocks.instanceMatrix.needsUpdate = true;
    }
  }
  if (felled) topple(landscape, mark, mark.felled!.heading, felled, closeCuts(mark));
  if (mark.raised) group.add(earthwork(mark.raised, mark, landscape.built));
  if (mark.bridge) group.add(bridgeOfTimber(mark.bridge, landscape.built));
  if (mark.planks?.sinks) { const { planks } = mark; group.remove(...group.children.filter(({ userData: { bridge } }) => bridge && distance(bridge, planks) < 0.1)); }
  const { breach, cracked } = mark;
  if (breach || cracked) for (const farms of group.children) if (farms instanceof THREE.Mesh && farms.userData.stones) {
    const { stones } = farms.userData, city = ground.breaches.includes(breach!);
    if (cracked) tumbleStones(farms.geometry, stones, cracked, 1.1, RAMPART.high - 1.1); // only the top comes off
    else tumbleStones(farms.geometry, stones, breach!, city ? RAMPART.breach / 2 : 1.35);
  }
}
/** A tree that breaks off where it was cut, falls, slips off its stump, lies there while it is cut up, and is gone. */
interface Toppling { meshes: { mesh: THREE.InstancedMesh; i: number; stood: THREE.Matrix4 }[]; end: THREE.Mesh; slot: number; foot: THREE.Vector3; heading: number; high: number; time: number }
const TOPPLES = { seconds: 1.9, lies: 12, turn: 1.5, slips: 0.72, onward: 0.9, rests: 0.3 }; // `slips` is when the trunk slides off, and `rests` how high it lies then
function topple(landscape: Landscape, { x, z }: Point, heading: number, { kind, size }: Tree, high: number) {
  const meshes: Toppling['meshes'] = [], stood = new THREE.Matrix4(), ground = groundHeight(x, z);
  for (const mesh of landscape.group.children) if (mesh instanceof THREE.InstancedMesh && mesh.name === 'trees') for (let i = 0; i < mesh.count; i++) {
    mesh.getMatrixAt(i, stood);
    if (Math.hypot(stood.elements[12] - x, stood.elements[14] - z) < 0.1) meshes.push({ mesh, i, stood: stood.clone() });
  }
  const { stump, end } = brokenTrunk(kind, size, high, landscape.built);
  stump.position.set(x, ground, z);
  landscape.group.add(stump, end);
  landscape.toppling.push({ meshes, end, slot: freeFall(), foot: new THREE.Vector3(x, ground + high, z), heading, high, time: 0 });
}
export function toppleTrees(landscape: Landscape, dt: number) {
  const turned = new THREE.Matrix4(), at = new THREE.Vector3(), up = new THREE.Vector3();
  for (const tree of landscape.toppling) {
    tree.time += dt;
    const { meshes, end, slot, foot, heading, high, time } = tree, t = Math.min(1, time / TOPPLES.seconds), angle = TOPPLES.turn * t ** 2.6, slid = THREE.MathUtils.smoothstep(t, TOPPLES.slips, 1), isGone = time >= TOPPLES.lies; // slowly at first
    at.copy(foot).add(up.set(Math.sin(heading) * TOPPLES.onward * slid, -Math.max(0, high - TOPPLES.rests) * slid, Math.cos(heading) * TOPPLES.onward * slid));
    turned.makeRotationAxis(up.set(Math.cos(heading), 0, -Math.sin(heading)), angle);
    end.quaternion.setFromRotationMatrix(turned);
    end.position.copy(at);
    breakOff(slot, isGone ? null : at, up.set(0, 1, 0).applyQuaternion(end.quaternion));
    turned.setPosition(at).multiply(new THREE.Matrix4().makeTranslation(-foot.x, -foot.y, -foot.z));
    for (const { mesh, i, stood } of meshes) {
      mesh.setMatrixAt(i, isGone ? new THREE.Matrix4().makeScale(0, 0, 0) : turned.clone().multiply(stood));
      mesh.instanceMatrix.needsUpdate = true;
      if (time >= TOPPLES.seconds && time - dt < TOPPLES.seconds) mesh.computeBoundingSphere();
    }
    if (isGone) { end.removeFromParent(); end.geometry.dispose(); }
  }
  landscape.toppling = landscape.toppling.filter(({ time }) => time < TOPPLES.lies);
}
/** Lowers the ground around a crater, bares the earth, and works out the light again. */
function dig(geometry: THREE.BufferGeometry, ground: Ground, { x, z, radius }: Mark) {
  const { position, color, cover, normal } = geometry.attributes as Record<string, THREE.BufferAttribute>, reach = radius * 1.5 + 1.8;
  const near: number[] = [];
  for (let i = 0; i < position.count; i++) if (Math.abs(position.getX(i) - x) < reach && Math.abs(position.getZ(i) - z) < reach) near.push(i);
  const bared = geometry.userData.bared ??= new Float32Array(position.count); // how far each spot is dug up already
  for (const i of near) {
    const at = { x: position.getX(i), z: position.getZ(i) }, t = Math.hypot(at.x - x, at.z - z) / radius;
    position.setY(i, ground.bed(at.x, at.z));
    const earth = THREE.MathUtils.clamp(1.7 - t, 0, 1), more = Math.max(0, earth - bared[i]);
    if (more > 0) {
      bared[i] = earth;
      const dark = 1 - 0.5 * more * (t < 1 ? 1 : 0.5);
      color.setXYZ(i, color.getX(i) * dark, color.getY(i) * dark, color.getZ(i) * dark);
      cover.setX(i, Math.max(cover.getX(i), earth));
      cover.setY(i, cover.getY(i) * (1 - earth));
    }
    const step = 0.5, slope = new THREE.Vector3(ground.bed(at.x - step, at.z) - ground.bed(at.x + step, at.z), step * 2, ground.bed(at.x, at.z - step) - ground.bed(at.x, at.z + step)).normalize();
    normal.setXYZ(i, slope.x, slope.y, slope.z);
  }
  if (!near.length) return;
  const first = near[0], last = near[near.length - 1];
  for (const changed of [position, color, cover, normal]) {
    changed.addUpdateRange(first * changed.itemSize, (last - first + 1) * changed.itemSize);
    changed.needsUpdate = true;
  }
}
/** Where a wall's stones are in the model they share. */
interface Stone { x: number; z: number; first: number; count: number; up?: number; fallen?: boolean }
/** Scatters the stones of a wall around a hole. Of a city wall that still stands, only those higher `up` than this. */
function tumbleStones(geometry: THREE.BufferGeometry, stones: Stone[], at: { x: number; z: number }, reach: number, above = 0) {
  const position = geometry.attributes.position as THREE.BufferAttribute;
  for (const stone of stones) {
    if (stone.fallen || (stone.up ?? 0) < above || Math.hypot(stone.x - at.x, stone.z - at.z) > reach) continue;
    stone.fallen = stone.up !== undefined;
    let low = Infinity;
    for (let i = stone.first; i < stone.first + stone.count; i++) low = Math.min(low, position.getY(i));
    const a = Math.random() * 6.28, out = 0.4 + Math.random() * (stone.up === undefined ? 1.9 : 3.4), dx = Math.cos(a) * out, dz = Math.sin(a) * out;
    const buried = stone.up !== undefined && stone.up < 0 ? 1.35 : 0.12; // the big blocks at the foot of a city wall sink into the rubble
    const drop = groundHeight(stone.x + dx, stone.z + dz) - low - buried;
    for (let i = stone.first; i < stone.first + stone.count; i++) position.setXYZ(i, position.getX(i) + dx, position.getY(i) + drop, position.getZ(i) + dz);
    stone.x += dx;
    stone.z += dz;
    position.addUpdateRange(stone.first * 3, stone.count * 3);
  }
  position.needsUpdate = true;
}

/** Bumps the surface by a noise pattern, so low sun picks out every tuft and drift. */
const bumps = (pattern: string, strength: number) => `
  { vec2 e = vec2(0.14, 0.0); vec2 q = vField.xz;
    #define BUMP(p) (${pattern})
    float dx = BUMP(q + e.xy) - BUMP(q - e.xy), dz = BUMP(q + e.yx) - BUMP(q - e.yx);
    normal = normalize(normal - (viewMatrix * vec4(dx, 0.0, dz, 0.0)).xyz * ${strength.toFixed(2)}); }`;

/** The streets of a town are paved with bricks: in rows, and around the great square in a zigzag. */
const BRICKS = `
    vec2 way = vec2(dot(vField.xz, vec2(${ACROSS.x}, ${ACROSS.z})), dot(vField.xz, vec2(${FORWARD.x}, ${FORWARD.z}))), laid = way * 2.0, brick, at; // at: where in its brick this is, two long and one wide
    bool square = abs(way.x) < 17.0 && abs(way.y) < 12.6;
    if (square) {
      laid = vec2(laid.x + laid.y, laid.y - laid.x) * 0.7071;
      vec2 cell = floor(laid), inside = fract(laid);
      float turn = mod(cell.x - cell.y, 4.0);
      if (turn < 1.5) { brick = cell - vec2(turn, 0.0); at = inside + vec2(turn, 0.0); }
      else { brick = cell - vec2(0.0, 3.0 - turn); at = inside.yx + vec2(3.0 - turn, 0.0); }
    } else {
      laid.x += mod(floor(laid.y), 2.0);
      brick = vec2(floor(laid.x * 0.5), floor(laid.y)); at = vec2(mod(laid.x, 2.0), fract(laid.y));
    }
    float near = 1.0 - smoothstep(45.0, 130.0, length(vField - cameraPosition)); // too small to see from far away
    float seam = (1.0 - smoothstep(0.03, 0.11, min(min(at.x, 2.0 - at.x), min(at.y, 1.0 - at.y)))) * near, tint = mix(0.5, fract(sin(dot(brick, vec2(12.99, 78.23))) * 437.58), 0.35 + 0.65 * near);
    vec3 bricks = mix(vec3(0.19, 0.1, 0.078), vec3(0.38, 0.235, 0.175), tint);
    dirt = mix(bricks, vec3(0.17, 0.15, 0.13), seam * 0.8) * (0.85 + 0.2 * worn);`;
/** The roadway of the great bridge: big worn slabs of stone. */
const SLABS = `
    vec2 laid = vec2(dot(vField.xz, vec2(${ACROSS.x}, ${ACROSS.z})) / 1.5, dot(vField.xz, vec2(${FORWARD.x}, ${FORWARD.z})) / 0.95);
    laid.x += mod(floor(laid.y), 2.0) * 0.5;
    vec2 at = fract(laid), off = min(at, 1.0 - at) * vec2(1.5, 0.95);
    float near = 1.0 - smoothstep(30.0, 90.0, length(vField - cameraPosition)), tint = mix(0.5, fract(sin(dot(floor(laid), vec2(12.99, 78.23))) * 437.58), 0.4 + 0.6 * near);
    dirt = mix(vec3(0.25, 0.238, 0.215), vec3(0.355, 0.338, 0.3), tint) * (0.8 + 0.3 * worn) * (1.0 - 0.6 * near * (1.0 - smoothstep(0.02, 0.06, min(off.x, off.y))));`;
/** Roads with worn edges and wheel ruts, and fields in rows. `vCover` holds how much of each there is, then which way the rows run. A wheat field counts below zero. */
const coverColor = (snowy: boolean, desert = false, paving = '') => `
  {
    float worn = noise(vField.xz * 1.6) * 0.6 + noise(vField.xz * 5.0) * 0.4;
    float road = smoothstep(0.4, 0.62, vCover.x + (worn - 0.5) * 0.5);
    vec3 dirt = ${snowy ? 'vec3(0.36, 0.33, 0.31)' : desert ? 'vec3(0.5, 0.33, 0.16)' : 'vec3(0.27, 0.2, 0.125)'} * (0.72 + 0.55 * worn);
    ${paving}
    diffuseColor.rgb = mix(diffuseColor.rgb, dirt, road * ${snowy ? '0.62' : desert ? '0.6' : '0.85'});
    float field = smoothstep(0.35, 0.6, abs(vCover.y) + (worn - 0.5) * 0.35);
    if (field > 0.0) {
      vec2 rows = normalize(vCover.zw + 0.0001);
      float row = 0.5 + 0.5 * sin(dot(vField.xz, rows) * 7.0 + noise(vField.xz * 0.7) * 1.2);
      row = mix(row, 0.5, smoothstep(50.0, 110.0, length(vField - cameraPosition))); // too fine to see from far away
      vec3 plowed = ${snowy ? 'mix(vec3(0.36, 0.35, 0.36), vec3(0.6, 0.65, 0.72), smoothstep(0.05, 0.75, row * 0.75 + worn * 0.35))' : 'mix(vec3(0.085, 0.056, 0.035), vec3(0.2, 0.14, 0.085), row)'};
      vec3 wheat = ${snowy ? 'plowed' : 'mix(vec3(0.27, 0.185, 0.06), vec3(0.56, 0.41, 0.15), row)'} * (0.8 + 0.4 * worn);
      diffuseColor.rgb = mix(diffuseColor.rgb, vCover.y < 0.0 ? wheat : plowed, field * 0.9);
    }
  }`;
/** Rain gathers in low spots and wheel ruts, and mirrors the sky. */
const PUDDLES = `
  if (wet > 0.0) {
    float puddle = smoothstep(0.6, 0.72, noise(vField.xz * 0.4 + 3.0) * 0.7 + noise(vField.xz * 1.7) * 0.3 + 0.1 * vCover.x) * smoothstep(0.93, 0.985, abs(normalize(cross(dFdx(vField), dFdy(vField))).y)) * wet;
    roughnessFactor = mix(mix(roughnessFactor, 0.6, wet), 0.08, puddle);
    diffuseColor.rgb *= 1.0 - 0.45 * puddle;
    normal = normalize(mix(normal, normalize((viewMatrix * vec4(0.0, 1.0, 0.0, 0.0)).xyz), puddle));
  }`;
const CLIFF_ROCK = 0x77736b;
const GRID = { columns: 280, rows: 210 };
function buildSurface(fog: FogOfWar, ground: Ground, land: Land): THREE.Mesh {
  const { snowy, desert } = ground.spec, { columns, rows } = GRID;
  const geometry = new THREE.PlaneGeometry(MAP.halfWidth * 2 + 60, MAP.halfDepth * 2 + 60, columns, rows).rotateX(-Math.PI / 2);
  const position = geometry.attributes.position;
  const colors: number[] = [], ice: number[] = [], covers: number[] = [];
  const [open, patchy, woods] = snowy ? [0xc6d1de, 0xa9b8ca, 0x8f9db0] : desert ? [0xc39d64, 0xb08850, 0x85793f] : [0x5f6b3b, 0x827d4b, 0x4a3f2a];
  const meadow = new THREE.Color(open), dry = new THREE.Color(patchy), soil = new THREE.Color(woods), mud = new THREE.Color(0x3b3524), mixed = new THREE.Color(), cliff = new THREE.Color();
  const crest = new THREE.Color(snowy ? 0xe6edf5 : desert ? 0xe2c48c : 0x9a9a55), bare = new THREE.Color(snowy ? 0x75746f : desert ? 0xb08a56 : 0x776145);
  const heights = Array.from({ length: position.count }, (_, i) => ground.bed(position.getX(i), position.getZ(i)));
  /** The height a number of steps to the side. */
  const near = (i: number, across: number, down: number) => {
    const column = i % (columns + 1), row = Math.floor(i / (columns + 1));
    return heights[THREE.MathUtils.clamp(row + down, 0, rows) * (columns + 1) + THREE.MathUtils.clamp(column + across, 0, columns)];
  };
  const around = (i: number, steps: number) => (near(i, steps, 0) + near(i, -steps, 0) + near(i, 0, steps) + near(i, 0, -steps)) / 4;
  for (let i = 0; i < position.count; i++) {
    const x = position.getX(i), z = position.getZ(i), p = { x, z };
    const height = heights[i];
    position.setY(i, height);
    const patch = 0.5 + 0.5 * Math.sin(x * 0.11 + Math.sin(z * 0.17) * 1.7) * Math.cos(z * 0.13 + x * 0.04);
    mixed.copy(meadow).lerp(dry, patch * 0.65).lerp(soil, THREE.MathUtils.smoothstep(ground.woodsDepth(p), 0.95, 1.1) * 0.85);
    mixed.lerp(mud, Math.max(1 - THREE.MathUtils.smoothstep(ground.toRiver(p), RIVER.half + 0.6, RIVER.half + 3.7 + 1.3 * Math.sin(x * 0.31 + z * 0.17) * Math.sin(z * 0.43)), 0.75 * (1 - THREE.MathUtils.smoothstep(ground.marshDepth(p), 0.75, 1.15))));
    // Hilltops are bleached by the sun, and the earth shows through on steep slopes.
    const steep = Math.hypot(near(i, 1, 0) - near(i, -1, 0), near(i, 0, 1) - near(i, 0, -1)) / 1.75;
    mixed.lerp(crest, THREE.MathUtils.smoothstep(ground.rise(p), 1.5, 6.5) * 0.5).lerp(bare, THREE.MathUtils.smoothstep(steep + 0.12 * Math.sin(x * 0.9 + z * 0.4) * Math.sin(z * 1.1), 0.34, 0.72) * 0.7);
    if (ground.spec.mountain) mixed.lerp(cliff.setHex(CLIFF_ROCK), THREE.MathUtils.smoothstep(steep + 0.25 * Math.sin(x * 1.7 + z) * Math.sin(z * 2.3 - x * 0.6), 0.75, 1.3) * 0.9);
    // Soft shade in hollows, at the foot of hills and under the trees.
    let light = THREE.MathUtils.clamp(1 - (around(i, 5) - height) * 1.3 - (around(i, 12) - height) * 0.22, 0.5, 1.22);
    for (const tree of ground.trees) {
      const d = Math.hypot(tree.x - x, tree.z - z) / (3.4 * tree.size);
      if (d < 1) light *= 0.56 + 0.44 * d * d;
    }
    // Little daylight reaches the foot of a building or a wall.
    light *= (1 - 0.6 * Math.exp(-ground.toBuilding(p) / 1.5)) * (1 - 0.4 * Math.exp(-ground.toWall(p) / 0.8));
    light = Math.max(light, 0.3);
    colors.push(mixed.r * light, mixed.g * light, mixed.b * light);
    const { road, field, wheat, turn } = land.at(p);
    covers.push(road, wheat ? -field : field, Math.sin(turn) * (field && 1), Math.cos(turn) * (field && 1));
    ice.push(1 - THREE.MathUtils.smoothstep(ground.iceDepth(p), 0.93, 1.01));
  }
  geometry.setAttribute('color', new THREE.Float32BufferAttribute(colors, 3));
  geometry.setAttribute('cover', new THREE.Float32BufferAttribute(covers, 4));
  geometry.setAttribute('ice', new THREE.Float32BufferAttribute(ice, 1));
  geometry.computeVertexNormals();
  const grassy = `
    float grain = noise(vField.xz * 0.6) * 0.45 + noise(vField.xz * 2.7) * 0.3 + noise(vField.xz * 11.0) * 0.25;
    diffuseColor.rgb *= 0.66 + grain * 0.66;
    // Single blades and bits of earth, too fine to see from far away. Greener and yellower patches lie over it all.
    float close = 1.0 - smoothstep(14.0, 60.0, length(vField - cameraPosition));
    float blades = noise(vField.xz * vec2(34.0, 19.0)) * 0.5 + noise(vField.zx * vec2(47.0, 26.0) + vField.xz * 9.0) * 0.5;
    diffuseColor.rgb *= 1.0 + (blades - 0.5) * 0.6 * close;
    diffuseColor.rgb *= mix(vec3(0.86, 1.0, 0.84), vec3(1.12, 1.0, 0.88), noise(vField.xz * 0.09 + 20.0) * 0.65 + noise(vField.xz * 0.8 + 4.0) * 0.35);
    diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.19, 0.145, 0.085), smoothstep(0.62, 0.8, noise(vField.xz * 0.23 + 7.0) * 0.7 + grain * 0.35) * 0.55);`;
  // Wind ripples that bend around each other, and grains that catch the light.
  const ripples = 'sin(p.x * 5.5 + p.y * 2.2 + noise(p * 0.45) * 9.0)';
  const sandy = `
    vec2 p = vField.xz;
    float grain = noise(p * 0.35) * 0.55 + noise(p * 1.7) * 0.45, close = 1.0 - smoothstep(18.0, 75.0, length(vField - cameraPosition));
    diffuseColor.rgb *= 0.84 + grain * 0.3;
    diffuseColor.rgb *= 1.0 + (0.06 * ${ripples} * smoothstep(0.35, 0.65, noise(p * 0.12 + 5.0)) + (noise(p * 31.0) - 0.5) * 0.22) * close;
    diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.36, 0.24, 0.13), smoothstep(0.66, 0.8, noise(p * 0.2 + 11.0) * 0.75 + grain * 0.25) * 0.4);`;
  const snowyColor = `
    float drift = noise(vField.xz * 0.35) * 0.6 + noise(vField.xz * 1.9) * 0.4;
    diffuseColor.rgb *= 0.84 + drift * 0.24;
    if (vIce > 0.01) {
      // Dark, deep ice with white cracks and wind-blown snow lying on it.
      vec2 w = vField.xz + 0.7 * vec2(noise(vField.xz * 0.5), noise(vField.xz * 0.5 + 9.0));
      float deep = noise(w * 0.12) * 0.6 + noise(w * 0.5) * 0.4;
      vec3 frozen = mix(vec3(0.03, 0.095, 0.14), vec3(0.13, 0.27, 0.34), deep);
      float crackA = abs(noise(w * 0.21 + 3.0) - 0.5), crackB = abs(noise(w * 0.47 + 21.0) - 0.5), crackC = abs(noise(w * 1.1 + 40.0) - 0.5);
      float cracks = (1.0 - smoothstep(0.0, 0.007, crackA)) * 0.8 + 0.35 * (1.0 - smoothstep(0.0, 0.008, crackB)) + 0.1 * (1.0 - smoothstep(0.0, 0.02, crackC));
      frozen = mix(frozen, vec3(0.75, 0.86, 0.92), clamp(cracks, 0.0, 1.0) * 0.8);
      float dusting = smoothstep(0.52, 0.74, noise(vField.xz * 0.16 + 5.0) * 0.65 + noise(vField.xz * vec2(0.5, 1.4)) * 0.35);
      bare = vIce * (1.0 - dusting);
      diffuseColor.rgb = mix(diffuseColor.rgb, frozen, bare);
    }`;
  const material = fog.apply(new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.95 }), snowy ? {
    declare: 'attribute float ice; varying float vIce; attribute vec4 cover; varying vec4 vCover;', vertex: 'vIce = ice; vCover = cover;',
    declareFragment: 'varying float vIce; float bare = 0.0; varying vec4 vCover;', color: snowyColor + coverColor(true),
    relief: `roughnessFactor = mix(roughnessFactor, 0.2, bare); if (bare < 0.5) ${bumps('noise(p * 0.8) * 0.75 + noise(p * 2.6) * 0.3', 0.7)}`,
  } : desert ? {
    declare: 'attribute vec4 cover; varying vec4 vCover;', vertex: 'vCover = cover;', declareFragment: 'varying vec4 vCover;', color: sandy + coverColor(false, true),
    relief: `{ float close = 1.0 - smoothstep(18.0, 75.0, length(vField - cameraPosition)); vec2 r = vField.xz, e = vec2(0.05, 0.0); if (close > 0.0) {
      #define RIPPLE(q) (sin((q).x * 5.5 + (q).y * 2.2 + noise((q) * 0.45) * 9.0))
      float much = close * 0.55 * smoothstep(0.35, 0.65, noise(r * 0.12 + 5.0)) * (1.0 - smoothstep(0.2, 0.6, vCover.x));
      normal = normalize(normal - (viewMatrix * vec4(RIPPLE(r + e.xy) - RIPPLE(r - e.xy), 0.0, RIPPLE(r + e.yx) - RIPPLE(r - e.yx), 0.0)).xyz * much); } }`,
  } : {
    declare: 'attribute vec4 cover; varying vec4 vCover;', vertex: 'vCover = cover;', declareFragment: 'varying vec4 vCover;', color: grassy + coverColor(false, false, ground.spec.town ? BRICKS : ground.spec.span ? SLABS : ''), relief: bumps('noise(p * 1.1) * 0.6 + noise(p * 3.7) * 0.4', 0.85) + PUDDLES,
  });
  const mesh = new THREE.Mesh(geometry, material);
  mesh.receiveShadow = true;
  mesh.renderOrder = -2;
  return mesh;
}

/** Rain or snow, in a box that follows the camera. */
type Falling = (THREE.Points | THREE.LineSegments) & { material: THREE.ShaderMaterial };
/** `moved` is how far the camera has gone and `fallen` how far the snow has, both counted in boxes, so nothing jumps when zooming makes the box larger. */
const inBox = () => ({ focus: { value: new THREE.Vector3() }, moved: { value: new THREE.Vector3() }, fallen: { value: new THREE.Vector3() }, storm: { value: 0 }, box: { value: 60 }, pixels: { value: 800 } });
const SNOW_FALLS = { down: 1.7, faster: 2.6, blown: 2.4, harder: 5 }; // meters a second, and how many times more a blizzard adds
/** Keeps the rain or snow around the camera, which has moved this far since the last frame. */
export function driftFalling({ material: { uniforms } }: Falling, at: THREE.Vector3, step: THREE.Vector3, size: number, storm: number, dt: number) {
  const { moved, fallen } = uniforms, blown = SNOW_FALLS.blown * (1 + SNOW_FALLS.harder * storm) * dt;
  uniforms.focus.value.copy(at);
  uniforms.box.value = size;
  uniforms.storm.value = storm;
  moved.value.addScaledVector(step, -1 / size);
  for (const axis of ['x', 'y', 'z'] as const) moved.value[axis] %= 1;
  fallen.value.x += (wind.direction.value.x * blown) / size;
  fallen.value.y -= (SNOW_FALLS.down * (1 + SNOW_FALLS.faster * storm) * dt) / size;
  fallen.value.z += (wind.direction.value.y * blown) / size;
}
/** Lets as much fall as the weather asks for. A little snow always falls on snowy maps. */
export function letFall(falling: Falling, storm: number) {
  const all = falling.geometry.attributes.position.count, always = (falling.userData.always as number | undefined) ?? 0;
  falling.geometry.setDrawRange(0, Math.floor((always + (all - always) * storm) / 2) * 2);
}
const DROPS = 4200;
function buildRain(): Falling {
  const random = randomFrom(5);
  const places: number[] = [], ends: number[] = [];
  for (let i = 0; i < DROPS; i++) { const p = [random(), random(), random()]; places.push(...p, ...p); ends.push(0, 1); }
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.Float32BufferAttribute(places, 3));
  geometry.setAttribute('end', new THREE.Float32BufferAttribute(ends, 1));
  const material = new THREE.ShaderMaterial({
    transparent: true, depthWrite: false,
    uniforms: { windTime: wind.time, windDirection: wind.direction, ...inBox() },
    vertexShader: `
      attribute float end; uniform float windTime; uniform vec2 windDirection; uniform vec3 focus; uniform vec3 moved; uniform float box; varying float vFade;
      void main() {
        float speed = 0.9 + fract(position.x * 7.3 + position.y * 3.1) * 0.25;
        vec3 fall = vec3(windDirection.x * 0.16, -1.0, windDirection.y * 0.16);
        // A whole number of boxes each second keeps the drops from jumping when the box grows.
        vec3 p = (fract(position + fall * windTime * speed + moved) - 0.5) * box + focus;
        p -= fall * end * (0.35 + box * 0.012);
        vec4 view = viewMatrix * vec4(p, 1.0);
        gl_Position = projectionMatrix * view;
        vFade = smoothstep(1.5, 6.0, -view.z) * (1.0 - end * 0.8);
      }`,
    fragmentShader: 'varying float vFade; void main() { gl_FragColor = vec4(0.78, 0.86, 0.93, 0.34 * vFade); }',
  });
  const lines = new THREE.LineSegments(geometry, material);
  lines.frustumCulled = false;
  return lines;
}
const BLIZZARD_FLAKES = 90000, SAND_GRAINS = 15000, CALM_FLAKES = 2600;
/** Snowflakes, or grains of sand in the wind. `most` is how many there are in the thick of a storm, and `always` is how many there are in calm weather. */
function buildFlakes(color: THREE.Color, thick: number, most: number, always: number): Falling {
  const random = randomFrom(3);
  const flakes = Array.from({ length: most * 3 }, () => random());
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.Float32BufferAttribute(flakes, 3));
  const material = new THREE.ShaderMaterial({
    transparent: true, depthWrite: false,
    uniforms: { windTime: wind.time, ...inBox() },
    vertexShader: `
      uniform float windTime; uniform vec3 focus; uniform vec3 moved; uniform vec3 fallen; uniform float storm; uniform float box; uniform float pixels; varying float vFade;
      void main() {
        float own = fract(position.x * 7.3 + position.y * 3.1);
        vec2 waver = vec2(sin(windTime * 0.9 + own * 40.0), cos(windTime * 0.7 + own * 30.0)) * 0.5 / box;
        vec3 p = (fract(position + moved + fallen * vec3(1.0, 1.0 + own * 0.75, 1.0) + vec3(waver.x, 0.0, waver.y)) - 0.5) * box + focus;
        vec4 view = viewMatrix * vec4(p, 1.0);
        gl_Position = projectionMatrix * view;
        gl_PointSize = max(1.4, (0.035 + own * 0.05) * (1.0 + 0.8 * storm) * pixels / -view.z);
        vFade = smoothstep(2.0, 6.0, -view.z);
      }`,
    fragmentShader: `varying float vFade; void main() { gl_FragColor = vec4(${color.toArray().map((v) => v.toFixed(3)).join()}, ${thick.toFixed(2)} * vFade * smoothstep(0.5, 0.15, length(gl_PointCoord - 0.5))); }`,
  });
  const points = new THREE.Points(geometry, material);
  points.frustumCulled = false;
  points.userData.always = always;
  return points;
}

const FLOWERS = 2600;
const PETALS = [0xe9e4d2, 0xd8b13a, 0xb2332c, 0x6a62a8].map((c) => new THREE.Color(c));
/** Daisies, buttercups, poppies and bellflowers, each growing in patches of its own. */
function buildFlowers(fog: FogOfWar, ground: Ground, land: Land): THREE.InstancedMesh {
  const random = randomFrom(23);
  const corners: number[] = [], faces: number[] = [];
  for (let i = 0; i < 6; i++) { // six little blossoms at different heights, each tilted its own way
    const a = i * 2.4, out = 0.06 + i * 0.045, x = Math.cos(a) * out, z = Math.sin(a) * out, y = 0.2 + ((i * 5) % 6) * 0.03, s = 0.024 + (i % 3) * 0.004, first = corners.length / 3;
    corners.push(x - s, y, z, x, y + s * 0.6, z + s, x + s, y, z, x, y - s * 0.6, z - s);
    faces.push(first, first + 1, first + 2, first, first + 2, first + 3);
  }
  const blossom = new THREE.BufferGeometry();
  blossom.setAttribute('position', new THREE.Float32BufferAttribute(corners, 3));
  blossom.setAttribute('normal', new THREE.Float32BufferAttribute(corners.map((_, i) => (i % 3 === 1 ? 1 : 0)), 3));
  blossom.setIndex(faces);
  const mesh = new THREE.InstancedMesh(blossom, fog.apply(new THREE.MeshStandardMaterial({ roughness: 0.8, side: THREE.DoubleSide }), { vertex: sway('position.y * position.y', 0.75), litFromAbove: true }), FLOWERS);
  const matrix = new THREE.Matrix4(), turn = new THREE.Quaternion(), up = new THREE.Vector3(0, 1, 0);
  for (let i = 0; i < FLOWERS;) {
    const middle = { x: (random() * 2 - 1) * MAP.halfWidth, z: (random() * 2 - 1) * MAP.halfDepth }, kind = PETALS[Math.floor(random() * PETALS.length)], spread = 2 + random() * 4;
    for (let k = 0; k < 26 && i < FLOWERS; k++) {
      const a = random() * 6.28, d = Math.sqrt(random()) * spread, p = { x: middle.x + Math.cos(a) * d, z: middle.z + Math.sin(a) * d };
      const { road, field } = land.at(p);
      if (ground.woodsDepth(p) > 0.98 || road > 0.2 || field > 0.1 || ground.toRiver(p) < RIVER.half + 1.5 || ground.marshDepth(p) < 1.1) continue;
      const s = 0.8 + random() * 0.6;
      mesh.setMatrixAt(i, matrix.compose(new THREE.Vector3(p.x, groundHeight(p.x, p.z), p.z), turn.setFromAxisAngle(up, random() * 6.28), new THREE.Vector3(s, s, s)));
      mesh.setColorAt(i++, kind);
    }
  }
  mesh.frustumCulled = false;
  return mesh;
}
function buildGrass(fog: FogOfWar, ground: Ground, land: Land): THREE.InstancedMesh {
  const random = randomFrom(7);
  // Flat, curved blades: thousands of tufts have to stay cheap to draw.
  const corners: number[] = [], faces: number[] = [];
  const shades: number[] = []; // dark at the foot, pale at the tip
  for (let i = 0; i < 11; i++) {
    const a = i * 2.4, out = { x: Math.cos(a), z: Math.sin(a) }, h = 0.2 + ((i * 7) % 11) * 0.026, spread = 0.05 + ((i * 4) % 11) * 0.022, first = corners.length / 3;
    for (const [up, reach, width, shade] of [[-0.05, spread * 0.8, 0.012, 0.6], [0.6 * h, spread, 0.01, 1], [h, spread + 0.12, 0, 1.55]]) {
      for (const side of width ? [-1, 1] : [0]) { corners.push(out.x * reach - out.z * side * width, up, out.z * reach + out.x * side * width); shades.push(shade, shade, shade * 0.9); }
    }
    faces.push(...[0, 1, 2, 1, 3, 2, 2, 3, 4].map((v) => first + v));
  }
  const tuft = new THREE.BufferGeometry();
  tuft.setAttribute('position', new THREE.Float32BufferAttribute(corners, 3));
  tuft.setAttribute('normal', new THREE.Float32BufferAttribute(corners.map((_, i) => (i % 3 === 1 ? 1 : 0)), 3)); // lit like the ground
  tuft.setAttribute('color', new THREE.Float32BufferAttribute(shades, 3));
  tuft.setIndex(faces);
  const material = fog.apply(new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.9, side: THREE.DoubleSide }), {
    vertex: sway('position.y * position.y', 0.75), litFromAbove: true,
    color: 'diffuseColor.rgb *= 0.75 + 0.5 * noise(vField.xz * 3.0);',
  });
  const mesh = new THREE.InstancedMesh(tuft, material, ground.spec.snowy ? DRY_TUFTS : ground.spec.desert ? DESERT_TUFTS : GRASS_TUFTS);
  const matrix = new THREE.Matrix4(), turn = new THREE.Quaternion(), up = new THREE.Vector3(0, 1, 0), color = new THREE.Color();
  for (let i = 0; i < mesh.count;) {
    const x = (random() * 2 - 1) * MAP.halfWidth, z = (random() * 2 - 1) * MAP.halfDepth;
    const depth = ground.woodsDepth({ x, z });
    if (ground.iceDepth({ x, z }) < 1.02 || ground.outside({ x, z }, 0.2, true).x !== x || ground.toRiver({ x, z }) < RIVER.half + 0.8) continue;
    const reeds = ground.marshDepth({ x, z }) < 1, { road, field } = land.at({ x, z });
    if (road > 0.45 || field > 0.4) continue;
    // Thick in patches, thinner under the trees.
    if (!reeds && random() > (depth > 1 ? 0.35 : 0.4 + 0.6 * Math.sin(x * 0.19 + 2) * Math.cos(z * 0.23))) continue;
    const s = (0.75 + random() * 0.8) * (reeds ? 1.7 : 1);
    matrix.compose(new THREE.Vector3(x, groundHeight(x, z), z), turn.setFromAxisAngle(up, random() * 6.28), new THREE.Vector3(reeds ? s * 0.6 : s, s, reeds ? s * 0.6 : s));
    mesh.setMatrixAt(i, matrix);
    if (ground.spec.snowy || ground.spec.desert) mesh.setColorAt(i, color.setHSL(0.11 + random() * 0.03, 0.3, 0.2 + random() * 0.12));
    else mesh.setColorAt(i, color.setHSL(0.165 + random() * 0.075, 0.36 + random() * 0.16, 0.11 + random() * 0.08));
    i++;
  }
  mesh.receiveShadow = true;
  mesh.frustumCulled = false;
  return mesh;
}

/** A rounded, lumpy mass of leaves. */
export function leafMass(at: V3, size: V3, seed: number, color: number, detail = 4): THREE.BufferGeometry {
  const raw = new THREE.IcosahedronGeometry(1, detail);
  raw.deleteAttribute('uv');
  raw.deleteAttribute('normal');
  const g = mergeVertices(raw);
  const p = g.attributes.position;
  for (let i = 0; i < p.count; i++) {
    const [x, y, z] = [p.getX(i), p.getY(i), p.getZ(i)];
    const lump = 1 + 0.13 * Math.sin(x * 5 + seed) * Math.sin(y * 5.5 + seed * 2) + 0.09 * Math.sin(z * 9 + seed * 3 + x * 4);
    p.setXYZ(i, x * lump * size[0] + at[0], y * lump * size[1] + at[1], z * lump * size[2] + at[2]);
  }
  g.computeVertexNormals();
  return paint(g, color);
}

function treeModels(): { wood: THREE.BufferGeometry; leaves: THREE.BufferGeometry }[] {
  const trunk = (color: number, height: number, radius: number, branches: V3[]) => merge([
    limb([[0, -0.4, 0], [0.04, 0.5, 0.02], [-0.06, height * 0.55, 0.05], [0.03, height, 0]], [radius * 1.9, radius * 1.1, radius * 0.85, radius * 0.4], color, { sides: 9, rings: 12 }),
    ...branches.map(([x, y, z]) => limb([[0, y - 1.1, 0], [x * 0.5, y - 0.4, z * 0.5], [x, y, z]], [radius * 0.55, radius * 0.4, radius * 0.18], color, { sides: 6, rings: 5 })),
  ]);
  const crown = (color: number, masses: [V3, V3][]) => merge(masses.map(([at, size], i) => leafMass(at, size, i * 1.7 + color, color)));
  // Skirts of a fir tree, each with a drooping, uneven hem.
  const fir = merge(Array.from({ length: 6 }, (_, i) => {
    const y = 1.7 + i * 1.08, r = 1.95 - i * 0.3;
    const g = turned([[r * 0.35, y + 0.12], [r * 0.92, y - 0.32], [r, y - 0.26], [r * 0.62, y + 0.42], [r * 0.2, y + 1.3], [0.01, y + 1.75]], 0x2f4a30, { sides: 35, steps: 11 });
    const p = g.attributes.position;
    for (let v = 0; v < p.count; v++) {
      const a = Math.atan2(p.getZ(v), p.getX(v)), out = Math.hypot(p.getX(v), p.getZ(v)) / r;
      const k = 1 + 0.13 * out * Math.sin(a * 7 + i * 2);
      p.setXYZ(v, p.getX(v) * k, p.getY(v) - 0.12 * out * Math.cos(a * 7 + i * 2), p.getZ(v) * k);
    }
    g.computeVertexNormals();
    return g;
  }));
  return [
    { // oak
      wood: trunk(0x57432f, 4.2, 0.3, [[1.3, 4, 0.5], [-1.2, 4.2, 0.4], [0.2, 4.3, -1.3]]),
      leaves: crown(0x4a6b2c, [[[0, 6.1, 0], [1.9, 1.45, 1.9]], [[1.6, 4.9, 0.6], [1.45, 1.1, 1.4]], [[-1.5, 5.1, 0.6], [1.5, 1.15, 1.4]], [[0.2, 4.9, -1.6], [1.55, 1.1, 1.35]], [[0.3, 4.8, 1.6], [1.3, 1, 1.2]], [[-0.5, 7, -0.3], [1.2, 0.95, 1.2]]]),
    },
    { // birch
      wood: trunk(0xcfc8b8, 5.4, 0.17, [[0.8, 4.8, 0.3], [-0.7, 5.2, -0.4]]),
      leaves: crown(0x7d9440, [[[0, 7, 0], [1.15, 1.4, 1.15]], [[0.7, 5.6, 0.3], [1.05, 1.05, 1]], [[-0.7, 5.8, -0.35], [1.05, 1.1, 1]], [[0.05, 4.8, 0.55], [0.9, 0.8, 0.85]]]),
    },
    { wood: trunk(0x4a3526, 7.5, 0.22, []), leaves: fir },
    { // date palm: a leaning, ringed trunk under a crown of drooping fronds
      wood: merge([limb([[0, -0.4, 0], [0.12, 1.6, 0.05], [0.42, 4, 0.1], [0.55, 6.1, 0.1]], [0.27, 0.2, 0.17, 0.2], 0x8a6d4a, { sides: 9, rings: 14 }), ...Array.from({ length: 9 }, (_, i) => paint(new THREE.TorusGeometry(0.19, 0.035, 5, 10).rotateX(Math.PI / 2).translate(0.1 + i * 0.05, 1.4 + i * 0.52, 0.06), 0x6f5539))]),
      leaves: merge(Array.from({ length: 17 }, (_, i) => {
        const a = i * 2.4, up = 1 - i / 17, long = 2.3 + (i % 3) * 0.25, at = (out: number, high: number): V3 => [0.55 + Math.cos(a) * out, 6.1 + high, 0.1 + Math.sin(a) * out];
        return limb([at(0.05, 0), at(long * 0.4, 0.35 + up * 0.75), at(long * 0.8, 0.1 + up * 0.7), at(long, -0.75 + up * 0.8)], [0.05, 0.27, 0.24, 0.02], i > 13 ? 0x8f7c4a : 0x73804a, { sides: 5, rings: 7, flatten: 0.2 });
      })),
    },
  ];
}

/** Settles snow on whatever faces the sky. */
export const SNOW_CAPS = `
  float skyward = inverseTransformDirection(normal, viewMatrix).y;
  float settled = smoothstep(0.12, 0.55, skyward + (noise(vField.xz * 2.2 + vField.y) - 0.5) * 0.6);
  diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.83, 0.88, 0.94), settled * 0.94);`;

/** Frays the outline of a crown into leaves, and lets a little sky through it. */
export const RAGGED = `
  { float edge = abs(dot(normalize(vNormal), normalize(vViewPosition))), leaf = noise(vField.xy * 9.0 + vField.z * 5.0) * 0.6 + noise(vField.zy * 15.0 + vField.x * 7.0) * 0.4;
    if (leaf > 0.42 + edge * 0.75) discard; }`;

/** Trees are drawn in patches, so those off the screen cost nothing. */
const PATCH = 60;
const DISTANT_LEAVES = 650, DISTANT_WOOD = 140;
/** Swaps every tree for a simpler one, or back. */
export function drawTrees({ group }: Landscape, detail: 'near' | 'distant' | 'lush') {
  group.traverse((plants) => {
    if (!(plants instanceof THREE.InstancedMesh) || !plants.userData.near) return;
    const { near, distant, lush } = plants.userData as Foliage;
    plants.geometry = detail === 'lush' && lush ? lush.shape() : detail === 'distant' && distant ? distant : near;
    if (lush) plants.material = detail === 'lush' ? lush.material : lush.plain;
  });
}
/** The shapes a plant can have. `lush` has leaves of its own, which are only made if somebody wants to see them. */
export interface Foliage { near: THREE.BufferGeometry; distant?: THREE.BufferGeometry; lush?: { shape(): THREE.BufferGeometry; material: THREE.Material; plain: THREE.Material } }
export function inLeaf(crown: THREE.BufferGeometry, [count, long, wide, seed]: [number, number, number, number], plain: THREE.Material, material: THREE.Material): Foliage['lush'] {
  let made: THREE.BufferGeometry | null = null;
  return { shape: () => (made ??= leafed(crown, count, long, wide, seed)), material, plain };
}
const LEAVES: [number, number, number, number][] = [[2600, 0.27, 0.15, 3], [1400, 0.2, 0.12, 5], [1800, 0.4, 0.07, 7]]; // how many an oak, a birch and a fir have, and how long and wide they are
function buildTrees(fog: FogOfWar, ground: Ground): THREE.InstancedMesh[] {
  const random = randomFrom(11);
  const relief = ground.spec.snowy ? SNOW_CAPS : undefined;
  const matrix = new THREE.Matrix4(), turn = new THREE.Quaternion(), up = new THREE.Vector3(0, 1, 0), color = new THREE.Color();
  return treeModels().flatMap((model, kind) => {
    const trees = ground.trees.filter((t) => t.kind === kind);
    if (!trees.length) return [];
    const woodMaterial = fog.apply(new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.95, side: THREE.DoubleSide, shadowSide: THREE.BackSide }), // the inside shows where a trunk is cut
      { ...WOUNDED, color: 'diffuseColor.rgb *= 0.65 + 0.6 * noise(vec2(vField.x * 9.0 + vField.z * 9.0, vField.y * 2.5));' + WOUNDED.color, relief });
    const leafMaterial = fog.apply(new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.85 }), {
      relief: kind < 2 ? RAGGED + (relief ?? '') : relief, vertex: sway('max(0.0, position.y - 2.0)', 0.028),
      color: `
        float leafy = noise(vField.xz * 5.0 + vField.y * 3.0) * 0.55 + noise(vField.zy * 11.0 + vField.x * 5.0) * 0.45;
        // Darker underneath and toward the trunk, like real foliage.
        diffuseColor.rgb *= (0.45 + leafy * 0.95) * smoothstep(-3.0, 6.0, vField.y);`,
    });
    const lushMaterial = fog.apply(new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.8, side: THREE.DoubleSide }), {
      relief, litFromAbove: true, vertex: sway('max(0.0, position.y - 2.0)', 0.028) + '\n transformed += normal * sin(windTime * 5.0 + dot(position, vec3(9.0, 7.0, 11.0))) * 0.012;', // every leaf trembles a little
      color: 'diffuseColor.rgb *= (0.7 + 0.45 * noise(vField.xz * 2.0 + vField.y)) * smoothstep(-3.0, 6.0, vField.y);',
    });
    const shapes: { wood: Foliage; leaves: Foliage } = { wood: { near: model.wood, distant: simplified(model.wood, DISTANT_WOOD) }, leaves: { near: model.leaves, distant: simplified(model.leaves, DISTANT_LEAVES), lush: LEAVES[kind] && inLeaf(model.leaves, LEAVES[kind], leafMaterial, lushMaterial) } };
    const patches = new Map<string, typeof trees>();
    for (const tree of trees) { const key = `${Math.floor(tree.x / PATCH)} ${Math.floor(tree.z / PATCH)}`; patches.set(key, [...(patches.get(key) ?? []), tree]); }
    return [...patches.values()].flatMap((patch) => {
      const wood = new THREE.InstancedMesh(shapes.wood.near, woodMaterial, patch.length), leaves = new THREE.InstancedMesh(shapes.leaves.near, leafMaterial, patch.length);
      wood.userData = shapes.wood;
      leaves.userData = shapes.leaves;
      patch.forEach((tree, i) => {
        matrix.compose(new THREE.Vector3(tree.x, groundHeight(tree.x, tree.z), tree.z), turn.setFromAxisAngle(up, random() * 6.28), new THREE.Vector3(tree.size, tree.size * (0.9 + random() * 0.25), tree.size));
        wood.setMatrixAt(i, matrix);
        leaves.setMatrixAt(i, matrix);
        leaves.setColorAt(i, color.setHSL(0.17 + random() * 0.12, 0.25, 0.78 + random() * 0.2));
      });
      wood.name = leaves.name = 'trees';
      for (const mesh of [wood, leaves]) { mesh.castShadow = mesh.receiveShadow = true; mesh.computeBoundingSphere(); }
      return [wood, leaves];
    });
  });
}

function buildRocks(fog: FogOfWar, ground: Ground, land: Land): THREE.InstancedMesh {
  const random = randomFrom(23);
  const mesh = new THREE.InstancedMesh(leafMass([0, 0, 0], [0.6, 0.4, 0.5], 4, ground.spec.desert ? 0xb08d5e : 0x8a867b, 3), fog.apply(new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.9 }), { color: 'diffuseColor.rgb *= 0.7 + 0.5 * noise(vField.xz * 6.0 + vField.y * 4.0);', relief: ground.spec.snowy ? SNOW_CAPS : undefined }), 210);
  const matrix = new THREE.Matrix4(), turn = new THREE.Quaternion();
  let home = { x: 0, z: 0 }, i = 0;
  while (i < mesh.count) {
    // Pebbles lie around the bigger stones they broke off.
    const alone = i % 5 === 0, s = alone ? 0.35 + random() ** 2 * 1.1 : 0.08 + random() ** 2 * 0.3;
    if (alone) home = { x: (random() * 2 - 1) * MAP.halfWidth, z: (random() * 2 - 1) * MAP.halfDepth };
    const x = home.x + (alone ? 0 : (random() - 0.5) * 3.4), z = home.z + (alone ? 0 : (random() - 0.5) * 3.4);
    const { road, field } = land.at({ x, z });
    if (ground.outside({ x, z }, 1, true).x !== x || ground.toRiver({ x, z }) < RIVER.half + 1 || road > 0.1 || field > 0.1) continue;
    matrix.compose(new THREE.Vector3(x, groundHeight(x, z), z), turn.setFromEuler(new THREE.Euler(random(), random() * 6, random())), new THREE.Vector3(s, s, s));
    mesh.setMatrixAt(i++, matrix);
  }
  mesh.castShadow = mesh.receiveShadow = true;
  mesh.name = 'rocks';
  mesh.frustumCulled = false;
  return mesh;
}

/** Two sloping sides that meet along the length of the building, and the wall's triangular ends below them. */
function roof(length: number, half: number, eaves: number, height: number, color: number, ends: number): THREE.BufferGeometry[] {
  const over = 0.45, slope = Math.atan2(height, half), side = Math.hypot(half, height) + over;
  const gable = new THREE.ExtrudeGeometry(new THREE.Shape([new THREE.Vector2(-half, 0), new THREE.Vector2(half, 0), new THREE.Vector2(0, height)]), { depth: length, bevelEnabled: false });
  return [
    paint(gable.translate(0, eaves, -length / 2).rotateY(Math.PI / 2), ends),
    ...[-1, 1].map((s) => paint(new THREE.BoxGeometry(length + over * 2, 0.22, side).translate(0, 0.1, side / 2).rotateX(slope).rotateY(s > 0 ? 0 : Math.PI).translate(0, eaves + height, 0), color)),
  ];
}
const TIMBER = 0x4a3524, PLASTER = 0xd8ccb0, STONE = 0x8f897c;
const PLASTERS = [PLASTER, 0xc9b48a, 0xe4ddcc, 0xb9a48c, 0xc7bfae, 0xd6bd9a], ROOFS = [0x84452f, 0x5f5a58, 0x9a8250, 0x6e3f2c, 0x4c5358, 0x94583a, 0x7b6a48], SHUTTERS = [0x3d5a4a, 0x5a2f2a, 0x2f4660, 0x6b5a34, 0x47504a];
/** How high a house's walls and roof are, and where its chimney stands. */
export const houseSize = ({ halfWidth: w, look, gabled, storeys = look % 3 === 1 ? 2 : 1 }: Building) => ({ floors: storeys, tall: storeys > 1 ? 0.2 + storeys * FLOOR_HEIGHT : 2.9 - (look % 4) * 0.12, steep: gabled ? w * (1.05 + (look % 3) * 0.14) : 2.1 + (look % 3) * 0.35, chimney: (look % 2 ? -1 : 1) * w * (gabled ? 0.15 : 0.6) });
export const TOWN_STONE = 0xb5aa96;
/** What a house is made of, and the colors of its shutters and its door. */
export const looksOf = ({ look, fine, paint }: Building) => { const shutter = SHUTTERS[look % SHUTTERS.length], stony = look % 5 === 3 && !paint; return { timbered: look % 4 !== 2 && !fine, stony, shutter, door: look % 2 ? shutter : 0x5b3d26, walls: paint ?? (stony ? 0x9c9484 : PLASTERS[look % PLASTERS.length]) }; };
/** The pitched roofs of a building: how long and wide, where they begin and how high they go, their color, how far along the building their middle is, and whether they run from front to back. */
export function roofsOf(b: Building): { length: number; half: number; eaves: number; height: number; color: number; shift: number; turned?: boolean }[] {
  const { kind, look, halfWidth: w, halfDepth: d } = b;
  if (kind === 'house') { const { tall, steep } = houseSize(b); return [{ length: (b.gabled ? d : w) * 2, half: b.gabled ? w : d, eaves: tall, height: steep, color: ROOFS[look % ROOFS.length], shift: 0, turned: b.gabled }]; }
  if (kind === 'hall') return [{ length: w * 2, half: d, eaves: HALL.tall, height: 3.2, color: look % 2 ? 0x84452f : 0x4c5358, shift: 0 }];
  if (kind === 'barn') return [{ length: w * 2, half: d, eaves: 2.7, height: 2.5, color: [0x9a8250, 0x7b6a48, 0x6e3f2c][look % 3], shift: 0 }]; // thatch or tiles
  if (kind === 'church') { const nave = (w - d * 0.92) * 2; return [{ length: nave, half: d, eaves: 5.2, height: 3.4, color: 0x4a5157, shift: w - nave / 2 }]; }
  return [];
}
const roofed = (b: Building, ends: number) => roofsOf(b).flatMap(({ length, half, eaves, height, color, shift, turned }) => roof(length, half, eaves, height, color, ends).map((part) => part.translate(shift, 0, 0).rotateY(turned ? Math.PI / 2 : 0)));
function chimneyTop(building: Building): THREE.Vector3 {
  const { tall, steep, chimney } = houseSize(building), { x, z, turn } = building;
  return new THREE.Vector3(chimney, tall + steep * 0.81 + 1.35, -0.5).applyAxisAngle(new THREE.Vector3(0, 1, 0), turn).add(new THREE.Vector3(x, groundHeight(x, z), z));
}
export const WINDOW = { half: 0.5, sill: 1.16, top: 2.2 };
/** The walls of a house with holes for its windows, which stand open, and a dark room behind them. */
function hollowWalls({ halfWidth: w, halfDepth: d }: Building, openings: Opening[], tall: number, color: number, shutter: number | null): THREE.BufferGeometry[] {
  const thick = 0.2, { half, sill, top } = WINDOW, frame = shutter === null ? TIMBER : 0xe6dfcc;
  const parts = ([0, 1, 2, 3] as const).flatMap((wall) => {
    const long = (wall < 2 ? w : d) - (wall < 2 ? 0 : thick), out = (wall < 2 ? d : w) - thick / 2, mine = openings.filter((o) => o.wall === wall), pieces: THREE.BufferGeometry[] = [];
    const slab = (from: number, to: number, low: number, high: number): void => {
      if (!wall && from < DOOR.half && to > -DOOR.half && low < DOOR.high) { slab(from, -DOOR.half, low, high); slab(DOOR.half, to, low, high); slab(Math.max(from, -DOOR.half), Math.min(to, DOOR.half), DOOR.high, high); return; } // the doorway
      if (to - from > 0.01 && high - low > 0.01) pieces.push(box([(from + to) / 2, (low + high) / 2, out], [to - from, high - low, thick], color));
    };
    let low = -1.6;
    for (const floor of [0, 1, 2] as const) {
      const holes = mine.filter((o) => o.floor === floor).map(({ along }) => (wall === 1 || wall === 2 ? -along : along)).sort((a, b) => a - b), up = floor * FLOOR_HEIGHT; // seen from outside, two of the walls run the other way
      if (!holes.length) continue;
      slab(-long, long, low, up + sill);
      [...holes, Infinity].forEach((x, i) => slab(i ? holes[i - 1] + half : -long, Math.min(long, x - half), up + sill, up + top));
      for (const x of holes) pieces.push(
        box([x, up + sill, out + 0.05], [half * 2 + 0.16, 0.08, thick + 0.12], frame), box([x, up + top, out + 0.02], [half * 2 + 0.16, 0.09, thick + 0.06], frame), ...[-1, 1].map((s) => box([x + s * half, up + (sill + top) / 2, out + 0.02], [0.07, top - sill, thick + 0.05], frame)),
        ...(shutter === null ? [] : [-1, 1].map((s) => box([x + s * (half + 0.24), up + (sill + top) / 2, out + thick / 2 + 0.05], [0.4, top - sill + 0.06, 0.07], shutter))),
      );
      low = up + top;
    }
    slab(-long, long, low, tall);
    return pieces.map((piece) => piece.rotateY([0, Math.PI, Math.PI / 2, -Math.PI / 2][wall]));
  });
  return [...parts, box([0, tall / 2 - 0.2, -0.35], [w * 2 - 2, tall, d * 2 - 2.7], PANE), ...doorway(d), ...[1, 2].filter((floor) => openings.some((o) => o.floor === floor)).map((floor) => box([0, floor * FLOOR_HEIGHT - 0.1, 0], [w * 2 - thick * 2, 0.14, d * 2 - thick * 2], 0x3a2a1c))];
}
/** The frame of a front door. */
const doorway = (d: number) => [...[-1, 1].map((s) => box([s * (DOOR.half + 0.04), DOOR.high / 2, d - 0.05], [0.1, DOOR.high, 0.3], TIMBER)), box([0, DOOR.high + 0.04, d - 0.05], [DOOR.half * 2 + 0.2, 0.1, 0.3], TIMBER)];
/** What a house stands on: stones all around, open at the door, and a floor. */
function footing(w: number, d: number, out: number, top: number, color: number): THREE.BufferGeometry[] {
  const deep = 1.1, thick = 0.24 + out, y = (top - deep) / 2, high = top + deep, side = w + out - DOOR.half - 0.1;
  return [
    box([0, y, -d - out + thick / 2], [(w + out) * 2, high, thick], color), ...[-1, 1].flatMap((s) => [box([s * (w + out - thick / 2), y, 0], [thick, high, (d + out) * 2], color), box([s * (DOOR.half + 0.1 + side / 2), y, d + out - thick / 2], [side, high, thick], color)]),
    box([0, -deep / 2, 0], [w * 2, deep + 0.03, d * 2 + out], 0x4a3626),
  ];
}
/** Planks on iron straps, with the hinge at x = 0. The color is each house's own. */
function doorLeaf(): THREE.BufferGeometry {
  const wide = DOOR.half * 2, plank = wide / 5;
  return merge([
    ...Array.from({ length: 5 }, (_, i) => box([(i + 0.5) * plank, DOOR.high / 2 + 0.01, 0], [plank * 0.96, DOOR.high - 0.03, 0.055], [0xffffff, 0xdcdcdc, 0xf2f2f2, 0xd0d0d0, 0xe8e8e8][i])),
    ...[0.45, 1.65].map((y) => box([wide * 0.42, y, 0], [wide * 0.8, 0.06, 0.08], 0x33302c)), box([wide - 0.1, 1.02, 0], [0.06, 0.06, 0.2], 0x2a2724),
  ]);
}
interface Doors { mesh: THREE.InstancedMesh; houses: number[]; open: Float32Array }
function buildDoors(fog: FogOfWar, ground: Ground): Doors | null {
  const houses = ground.buildings.flatMap(({ kind }, i) => (kind === 'house' ? [i] : []));
  if (!houses.length) return null;
  const mesh = new THREE.InstancedMesh(doorLeaf(), fog.apply(new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.85 }), { color: 'diffuseColor.rgb *= 0.72 + 0.4 * noise(vec2(vField.x + vField.z, vField.y * 0.3) * 14.0);' }), houses.length);
  houses.forEach((house, i) => mesh.setColorAt(i, new THREE.Color(ground.spec.desert ? 0x5b3d26 : looksOf(ground.buildings[house]).door)));
  mesh.castShadow = mesh.receiveShadow = true;
  const doors = { mesh, houses, open: new Float32Array(houses.length) };
  houses.forEach((_, i) => hangDoor(ground, doors, i));
  mesh.computeBoundingSphere();
  return doors;
}
function hangDoor(ground: Ground, { mesh, houses, open }: Doors, i: number) {
  const b = ground.buildings[houses[i]], { x, z } = ground.atDoor(b, -DOOR.deep, -DOOR.half);
  mesh.setMatrixAt(i, new THREE.Matrix4().makeRotationY(b.turn + open[i] * DOOR.opens).setPosition(x, groundHeight(b.x, b.z), z));
}
const DOOR_SPEED = 2; // how much of the way it can swing in a second
/** Swings the doors toward where they should be. */
export function swingDoors({ ground, doors }: Landscape, open: [number, number][], dt: number) {
  if (!doors) return;
  const goals = new Map(open);
  doors.houses.forEach((house, i) => {
    const off = (goals.get(house) ?? 0) - doors.open[i];
    if (Math.abs(off) < 0.001) return;
    doors.open[i] += Math.sign(off) * Math.min(Math.abs(off), DOOR_SPEED * dt);
    hangDoor(ground, doors, i);
    doors.mesh.instanceMatrix.needsUpdate = true;
  });
}
/** How high the low wall in front of `p` reaches, or null if there is none. */
export function wallTop(p: Point, heading: number): number | null {
  const at = { x: p.x + Math.sin(heading) * LEANS_AT, z: p.z + Math.cos(heading) * LEANS_AT }, wall = current.lowWalls(at, 0.5)[0];
  return wall ? groundHeight(at.x, at.z) + (wall.earth ? EARTH_TOP : WALL_TOP) : null;
}
const LEANS_AT = 0.97, WALL_TOP = 1.04, EARTH_TOP = 1.2;
/** How high a floor of the house at `p` is. */
export function floorHeight(p: Point, floor: 0 | 1): number {
  const house = current.houseNear(p, 0.5);
  return house === null ? groundHeight(p.x, p.z) : groundHeight(current.buildings[house].x, current.buildings[house].z) + floor * FLOOR_HEIGHT;
}
/** Every look has its own colors, height and chimney; some houses are timbered, some bare stone, and some have an upper floor. */
function house(building: Building, openings: Opening[]): THREE.BufferGeometry[] {
  const { halfWidth: w, halfDepth: d } = building, { floors, tall, steep, chimney } = houseSize(building), beam = 0.17;
  const { timbered, stony, walls, shutter } = looksOf(building), besideDoor = DOOR.half + 0.1;
  const posts = [-w, -w / 3, w / 3, w].flatMap((x) => [-1, 1].map((s) => box([x, tall / 2, s * d], [beam, tall, beam], TIMBER)));
  const rails = [0.95, ...Array.from({ length: floors - 1 }, (_, i) => 2.65 + i * FLOOR_HEIGHT), tall - 0.08].flatMap((y) => [-1, 1].flatMap((s) => [...(s > 0 && y < DOOR.high ? [-1, 1].map((k) => box([k * (w + besideDoor) / 2, y, d], [w - besideDoor, beam, beam], TIMBER)) : [box([0, y, s * d], [w * 2, beam, beam], TIMBER)]), box([s * w, y, 0], [beam, beam, d * 2], TIMBER)]));
  return [
    ...hollowWalls(building, openings, tall, walls, shutter), ...footing(w, d, 0.08, 0.5, STONE),
    ...(timbered && !stony ? [...posts, ...rails] : []), ...(building.fine ? fineries(building) : []),
    ...roofed(building, walls),
    box([chimney, tall + steep * 0.81, -0.5], [0.75, 2.4, 0.75], STONE), box([chimney, tall + steep * 0.81 + 1.25, -0.5], [0.92, 0.16, 0.92], 0x6f695e),
  ];
}
/** The stone corners and ledges of a fine house, and the windows in its roof. */
function fineries(building: Building): THREE.BufferGeometry[] {
  const { halfWidth: w, halfDepth: d, look } = building, { floors, tall, steep } = houseSize(building), up = 0.3, out = d * (1 - up), slates = roofsOf(building)[0].color;
  const ledges = [...Array.from({ length: floors - 1 }, (_, i) => 2.65 + i * FLOOR_HEIGHT), tall - 0.1];
  return [
    ...ledges.map((y, i) => { const last = i === ledges.length - 1, s = last ? 0.34 : 0.18; return box([0, y, 0], [w * 2 + (last ? 0 : 0.02), last ? 0.26 : 0.16, d * 2 + s], TOWN_STONE); }),
    ...[-1, 1].flatMap((sx) => [-1, 1].flatMap((sz) => Array.from({ length: Math.floor(tall / 0.5) }, (_, i) => box([sx * (w - (i % 2 ? 0.16 : 0.24)), 0.3 + i * 0.5, sz * d], [i % 2 ? 0.32 : 0.48, 0.44, 0.14], TOWN_STONE)))),
    box([0, DOOR.high + 0.24, d + 0.14], [DOOR.half * 2 + 0.7, 0.14, 0.4], TOWN_STONE), // over the door
    ...(look % 3 ? [-1, 1].flatMap((s) => [-0.45, 0.45].flatMap((k) => {
      const x = k * w, y = tall + steep * up, half = 0.55, gable = new THREE.ExtrudeGeometry(new THREE.Shape([new THREE.Vector2(-half - 0.14, 0), new THREE.Vector2(half + 0.14, 0), new THREE.Vector2(0, 0.55)]), { depth: 1.5, bevelEnabled: false });
      return [box([x, y + 0.45, s * (out - 0.55)], [half * 2, 1.1, 1.3], TOWN_STONE), box([x, y + 0.5, s * (out + 0.11)], [0.66, 0.76, 0.06], PANE), paint(gable.translate(x, y + 0.98, s > 0 ? out - 1.3 : -out - 0.2), slates)];
    })) : []),
  ];
}
const HALL = { tall: 7.6, arches: 5 };
/** A town hall: open-looking arches below, tall windows above, and a tower in the middle with a clock. One has a pointed cap, the other a dome. */
function hall(building: Building): THREE.BufferGeometry[] {
  const { halfWidth: w, halfDepth: d, look } = building, { tall, arches } = HALL, wall = look % 2 ? 0xc9a27e : 0xcfc4ab, trim = TOWN_STONE, top = tall + 6.4, side = 1.7;
  const bays = Array.from({ length: arches }, (_, i) => -w + ((i + 0.5) * 2 * w) / arches);
  const arch = (x: number, y: number, z: number, wide: number, high: number, color: number) => [box([x, y, z], [wide, high, 0.14], color), paint(new THREE.CylinderGeometry(wide / 2, wide / 2, 0.14, 16).rotateX(Math.PI / 2).translate(x, y + high / 2, z), color)];
  const clock = [0, 1, 2, 3].flatMap((k) => [
    paint(new THREE.CylinderGeometry(0.85, 0.85, 0.1, 24).rotateX(Math.PI / 2).translate(0, top - 1.3, side + 0.06), 0x3a3530), paint(new THREE.CylinderGeometry(0.72, 0.72, 0.12, 24).rotateX(Math.PI / 2).translate(0, top - 1.3, side + 0.07), 0xeee6d0),
    box([0, 0.2, 0], [0.07, 0.42, 0.05], 0x26221e).rotateZ(-1).translate(0, top - 1.3, side + 0.15), box([0, 0.28, 0], [0.05, 0.58, 0.05], 0x26221e).rotateZ(0.5).translate(0, top - 1.3, side + 0.15),
  ].map((part) => part.rotateY((k * Math.PI) / 2)));
  return [
    box([0, tall / 2 - 0.8, 0], [w * 2, tall + 1.6, d * 2], wall), box([0, -0.5, 0], [w * 2 + 0.3, 1.7, d * 2 + 0.3], STONE), ...roofed(building, wall),
    box([0, 3.75, 0], [w * 2 + 0.2, 0.28, d * 2 + 0.3], trim), box([0, tall - 0.1, 0], [w * 2 + 0.1, 0.34, d * 2 + 0.5], trim),
    ...[-1, 1].flatMap((s) => bays.flatMap((x) => [...arch(x, 1.3, s * (d + 0.02), 1.7, 2.4, 0x2b241d), ...arch(x, 5.2, s * (d + 0.02), 1.05, 1.7, trim), ...arch(x, 5.2, s * (d + 0.06), 0.8, 1.6, PANE)])),
    ...[-1, 1].flatMap((s) => Array.from({ length: arches + 1 }, (_, i) => box([-w + (i * 2 * w) / arches, 2.1, s * (d + 0.1)], [0.5, 4.2, 0.36], trim))),
    ...[-1, 1].flatMap((s) => [-0.45, 0.45].flatMap((k) => [box([s * (w + 0.02), 5.3, k * d], [0.12, 2, 1.1], trim), box([s * (w + 0.05), 5.3, k * d], [0.12, 1.75, 0.85], PANE)])),
    box([0, (tall + top) / 2, 0], [side * 2, top - tall, side * 2], wall), box([0, top, 0], [side * 2 + 0.5, 0.35, side * 2 + 0.5], trim), ...clock,
    ...(look % 2
      ? [paint(new THREE.SphereGeometry(side * 0.98, 18, 9, 0, Math.PI * 2, 0, Math.PI / 2).scale(1, 1.25, 1).translate(0, top + 0.15, 0), 0x5f7d70), paint(new THREE.CylinderGeometry(0.06, 0.06, 1.6, 6).translate(0, top + 2.9, 0), 0xc9a24a)]
      : [paint(new THREE.ConeGeometry(side * 1.5, 4.6, 4).rotateY(Math.PI / 4).translate(0, top + 2.4, 0), 0x4c5358), paint(new THREE.CylinderGeometry(0.06, 0.06, 1.4, 6).translate(0, top + 5.2, 0), 0xc9a24a)]),
  ];
}
/** A windmill: a tapering tower under a cap, with four latticed sails. */
function mill({ halfWidth: w, look }: Building): THREE.BufferGeometry[] {
  const boarded = look % 2 === 1, hub = 7.6, turn = 0.35 + look * 0.4;
  const sails = [0, 1, 2, 3].flatMap((i) => [
    box([0, 2.7, 0], [0.16, 5.4, 0.14], TIMBER), box([0.45, 3.3, 0.02], [0.72, 3.9, 0.05], 0xd9cfb6),
    ...Array.from({ length: 6 }, (_, k) => box([0.42, 1.6 + k * 0.68, 0.06], [0.84, 0.06, 0.06], TIMBER)),
  ].map((g) => g.rotateZ(turn + (i * Math.PI) / 2).translate(0, hub, w * 0.86)));
  return [
    paint(new THREE.CylinderGeometry(w * 0.68, w * 1.05, 9.6, boarded ? 8 : 18).translate(0, 3.3, 0), boarded ? 0x6d5a42 : 0xbcb09a), paint(new THREE.CylinderGeometry(w * 1.12, w * 1.16, 1.6, 18).translate(0, -0.2, 0), STONE),
    paint(new THREE.ConeGeometry(w * 0.86, 1.9, 18).translate(0, 9, 0), 0x4a4038), paint(new THREE.CylinderGeometry(0.16, 0.16, 1.5, 10).rotateX(Math.PI / 2).translate(0, hub, w * 0.6), TIMBER),
    box([0, 1.1, w * 0.97], [1, 2.2, 0.16], 0x4c3723), ...[3.2, 5.4].map((y) => box([w * 0.82, y, 0], [0.16, 0.8, 0.6], PANE)), ...sails,
  ];
}
/** A stone church: a long nave under a slate roof, and a square tower with a spire at one end. */
function church(building: Building): THREE.BufferGeometry[] {
  const { halfWidth: w, halfDepth: d } = building;
  const stone = 0xa9a08e, dark = CHURCH_PANE, slate = 0x4a5157, tall = 5.2, side = d * 0.92, tower = -w + side, top = 11.5, nave = w * 2 - side * 2, middle = w - nave / 2;
  const arch = (x: number, y: number, z: number, wide: number, high: number, color = dark) => [box([x, y, z], [wide, high, 0.12], color), paint(new THREE.CylinderGeometry(wide / 2, wide / 2, 0.12, 14).rotateX(Math.PI / 2).translate(x, y + high / 2, z), color)];
  const spire = paint(new THREE.ConeGeometry(side * 1.5, 7, 4).rotateY(Math.PI / 4).translate(tower, top + 3.5, 0), slate);
  return [
    box([middle, tall / 2 - 0.8, 0], [nave, tall + 1.6, d * 2], stone), ...roofed(building, stone),
    ...[-1, 1].flatMap((s) => [-0.32, 0, 0.32].flatMap((k) => arch(middle + k * nave, 2.6, s * (d + 0.02), 0.75, 2.2))),
    ...[-1, 1].flatMap((s) => [-0.48, -0.16, 0.16, 0.48].map((k) => box([middle + k * nave, 1.9, s * (d + 0.12)], [0.4, 4.6, 0.4], 0x8f8776))), // buttresses
    box([tower, top / 2 - 0.8, 0], [side * 2, top + 1.6, side * 2], stone), box([tower, 5.6, 0], [side * 2 + 0.24, 0.26, side * 2 + 0.24], 0x8f8776), box([tower, top, 0], [side * 2 + 0.4, 0.4, side * 2 + 0.4], 0x8f8776),
    ...[-1, 1].flatMap((s) => arch(tower, 9, s * (side + 0.02), 1.1, 1.7)), ...arch(tower, 1.3, side + 0.02, 1.5, 2.6, 0x4c3723),
    spire, box([tower, top + 7.6, 0], [0.1, 1.5, 0.1], 0xc9a24a), box([tower, top + 7.9, 0], [0.75, 0.1, 0.1], 0xc9a24a),
  ];
}
function barn(building: Building): THREE.BufferGeometry[] {
  const { halfWidth: w, halfDepth: d } = building;
  const tall = 2.7, boards = Array.from({ length: 17 }, (_, i) => -w + (i * w) / 8);
  return [
    box([0, tall / 2 - 0.8, 0], [w * 2, tall + 1.6, d * 2], 0x6d553a), box([0, -0.25, 0], [w * 2 + 0.2, 1.7, d * 2 + 0.2], STONE),
    ...boards.flatMap((x) => [-1, 1].map((s) => box([x, tall / 2 + 0.3, s * d], [0.09, tall - 0.6, 0.09], 0x574229))),
    ...[-1, 1].flatMap((s) => [box([s * 0.72, 1.15, -d - 0.05], [1.36, 2.3, 0.1], 0x4c3723), box([s * 0.72, 1.15, -d - 0.11], [1.6, 0.13, 0.05], 0x33261a)]),
    ...roofed(building, 0x6d553a),
  ];
}

/** A flat-roofed house of mud brick, with roof beams that stick out of the wall. Some have a room on the roof. */
function mudHouse(building: Building, openings: Opening[]): THREE.BufferGeometry[] {
  const { halfWidth: w, halfDepth: d, look } = building;
  const tall = 2.9 + (look % 3) * 0.3, mud = [0xc29a66, 0xcfae7c, 0xb58b58][look % 3], edge = 0xa98050, upper = look % 2 === 0, uw = w * 0.5, ud = d * 0.72, ux = (look % 4 < 2 ? 1 : -1) * w * 0.42;
  const rim = (x: number, y: number, z: number, hw: number, hd: number) => [-1, 1].flatMap((s) => [box([x, y, z + s * (hd - 0.1)], [hw * 2, 0.42, 0.24], mud), box([x + s * (hw - 0.1), y, z], [0.24, 0.42, hd * 2], mud)]);
  const beams = Array.from({ length: Math.round(w * 1.4) }, (_, i) => box([-w + ((i + 0.5) * 2 * w) / Math.round(w * 1.4), tall - 0.42, 0], [0.13, 0.13, d * 2 + 0.55], TIMBER));
  const hole = (x: number, y: number, z: number, wide: number, high: number) => box([x, y, z], [wide, high, 0.1], PANE);
  return [
    ...hollowWalls(building, openings, tall, mud, null), box([0, tall - 0.08, 0], [w * 2, 0.16, d * 2], mud), ...footing(w, d, 0.11, 0.55, edge), ...rim(0, tall + 0.18, 0, w, d), ...beams,
    box([0, 2.18, d + 0.04], [1.4, 0.16, 0.16], TIMBER),
    ...(upper ? [box([ux, tall + 1.15, 0], [uw * 2, 2.3, ud * 2], mud), ...rim(ux, tall + 2.42, 0, uw, ud), hole(ux, tall + 1.3, ud + 0.01, 0.5, 0.7)] : []),
    ...(look % 4 === 1 ? [...[-1, 1].map((s) => box([s * 1.5, 1.05, d + 1.7], [0.09, 2.3, 0.09], TIMBER)), box([0, 0, 0], [3.5, 0.05, 1.9], 0xa8643c).rotateX(0.12).translate(0, 2.28, d + 0.9)] : []), // an awning
  ];
}
/** An old pyramid. Its smooth casing is gone, except near the top. */
function pyramid({ halfWidth: w }: Building): THREE.BufferGeometry[] {
  const random = randomFrom(77), steps = 26, high = w * 1.27, stone = new THREE.Color(0xc09a63);
  const courses = Array.from({ length: steps }, (_, i) => {
    const half = w * (1 - i / steps) * (i / steps > 0.7 ? 0.75 : 1) + (random() - 0.5) * 0.12, y = (i * high) / steps;
    return box([(random() - 0.5) * 0.1, y + high / steps / 2 - (i ? 0 : 1), (random() - 0.5) * 0.1], [half * 2, high / steps + (i ? 0 : 2), half * 2], stone.clone().multiplyScalar(0.82 + random() * 0.26).getHex());
  });
  const cap = paint(new THREE.ConeGeometry(w * 0.3 * Math.SQRT2, high * 0.3, 4).rotateY(Math.PI / 4).translate(0, high * 0.87, 0), 0xd9c197);
  const rubble = Array.from({ length: 40 }, () => { const s = random() * 4, along = (random() * 2 - 1) * w, out = w + random() ** 2 * 1.6, size = 0.3 + random() * 0.6; return box([0, 0, 0], [size * 1.3, size, size], stone.clone().multiplyScalar(0.7 + random() * 0.3).getHex()).rotateY(random() * 3).translate(...((s < 1 ? [along, 0.1, out] : s < 2 ? [along, 0.1, -out] : s < 3 ? [out, 0.1, along] : [-out, 0.1, along]) as V3)); });
  return [...courses, cap, box([0, 1.2, w - 1.2], [2.8, 2.9, 2.6], 0xa98455), box([0, 0.95, w + 0.08], [1.2, 1.9, 0.1], PANE), ...rubble];
}

/** A square tower in the city wall, with battlements. The two beside the gate are taller. */
function tower({ halfWidth: w, look }: Building): THREE.BufferGeometry[] {
  const tall = look ? 7.4 : 5.6, stone = 0x9b9382, edge = 0x857d6d, corbels = w * 2 + 0.7;
  return [
    box([0, tall / 2 - 1, 0], [w * 2, tall + 2, w * 2], stone), box([0, 0.1, 0], [w * 2 + 0.6, 1.6, w * 2 + 0.6], edge), box([0, tall - 0.3, 0], [corbels, 0.5, corbels], edge),
    ...[-1, 1].flatMap((s) => [-1, 0, 1].flatMap((k) => [box([(k * corbels) / 2.7, tall + 0.45, (s * corbels) / 2.25], [0.95, 1.1, 0.45], stone), box([(s * corbels) / 2.25, tall + 0.45, (k * corbels) / 2.7], [0.45, 1.1, 0.95], stone)])),
    ...[-1, 1].flatMap((s) => [box([0, tall * 0.62, s * (w + 0.01)], [0.22, 1.2, 0.08], CHURCH_PANE), box([s * (w + 0.01), tall * 0.62, 0], [0.08, 1.2, 0.22], CHURCH_PANE)]),
    ...(look ? [paint(new THREE.CylinderGeometry(0.05, 0.05, 3, 6).translate(0, tall + 1.9, 0), TIMBER)] : []),
  ];
}
/** The arch over the city gate, between its two towers. */
function gateArch(wide: number): THREE.BufferGeometry[] {
  const stone = 0x9b9382;
  return [
    box([0, 5, 0], [1.7, 1.9, wide], stone), ...[-1, 0, 1].map((k) => box([-0.62, 6.35, (k * wide) / 3.1], [0.45, 0.9, 0.9], stone)),
    ...Array.from({ length: 9 }, (_, i) => { const a = (i / 8) * Math.PI; return box([0, 0, 0], [1.9, 0.5, 0.75], 0x857d6d).rotateX(-a + Math.PI / 2).translate(0, 3 + Math.sin(a) * 1.1, (Math.cos(a) * wide) / 2); }),
  ];
}
/** Darkens the lower corners of a wall, which shades it softly all the way up. */
function darkenFoot(part: THREE.BufferGeometry): THREE.BufferGeometry {
  const { position, color } = part.attributes;
  for (let i = 0; i < position.count; i++) if (position.getY(i) < 0.3) color.setXYZ(i, color.getX(i) * 0.5, color.getY(i) * 0.5, color.getZ(i) * 0.52);
  return part;
}
/** The heaps that make up a bank of earth. */
function heaps(from: { x: number; z: number }, to: { x: number; z: number }, random: () => number) {
  const pieces = Math.max(1, Math.round(distance(from, to) / 0.7));
  return Array.from({ length: pieces + 1 }, (_, i) => {
    const t = i / pieces, x = from.x + (to.x - from.x) * t, z = from.z + (to.z - from.z) * t, high = 1.2 + random() * 0.16;
    const heap = leafMass([0, 0, 0], [1.5, high, 0.85 + random() * 0.12], random() * 9, new THREE.Color(0x5f4a30).multiplyScalar(0.85 + random() * 0.25).getHex(), 2);
    return { heap: heap.rotateY(Math.atan2(from.z - to.z, to.x - from.x) + (random() - 0.5) * 0.25).translate(x, groundHeight(x, z), z), x, z };
  });
}
/** What sappers have put up in the middle of a battle, whole or as far as they have come. `done` runs from 0 to 1. */
function earthwork(wall: Wall, ditch: Point, material: THREE.Material): THREE.Mesh {
  const random = randomFrom(Math.round((wall.from.x * 13 + wall.from.z * 7) * 10));
  const pieces = wall.stakes ? stakeRow(wall, ditch, groundHeight, random) : fieldwork(wall, ditch, current.spec.snowy ? 'snow' : current.spec.desert ? 'sand' : 'earth', groundHeight, random), stones: Stone[] = [];
  let first = 0;
  for (const { part, x, z } of pieces) { stones.push({ x, z, first, count: part.attributes.position.count }); first += part.attributes.position.count; }
  const mesh = new THREE.Mesh(merge(pieces.map(({ part }) => part)), material);
  mesh.castShadow = mesh.receiveShadow = true;
  mesh.userData.stones = stones;
  return mesh;
}
function bridgeOfTimber({ from, to }: { from: Point; to: Point }, material: THREE.Material): THREE.Mesh {
  const mesh = new THREE.Mesh(merge(timberBridge(from, to, randomFrom(Math.round((from.x * 13 + from.z * 7) * 10)))), material);
  mesh.castShadow = mesh.receiveShadow = true;
  mesh.userData.bridge = { x: (from.x + to.x) / 2, z: (from.z + to.z) / 2 };
  return mesh;
}
const PLAN = { fits: new THREE.MeshLambertMaterial({ color: 0x7fd07a, emissive: 0x1f4a1c, transparent: true, opacity: 0.55 }), not: new THREE.MeshLambertMaterial({ color: 0xe0513f, emissive: 0x5a1410, transparent: true, opacity: 0.55 }) };
/** Something sappers could build, see-through, before the order is given. */
export function planned(bridge: { from: Point; to: Point } | null, bank: { from: Point; to: Point; ditch: Point }[], fits: boolean, stakes = false): THREE.Group {
  const material = fits ? PLAN.fits : PLAN.not, plan = new THREE.Group();
  if (bridge) plan.add(bridgeOfTimber(bridge, material));
  for (const { from, to, ditch } of bank) plan.add(earthwork({ from, to, stakes }, ditch, material));
  for (const mesh of plan.children) mesh.castShadow = mesh.receiveShadow = false;
  return plan;
}
const SUNK = { bank: 1.15, stakes: 1.5, bridge: 1.9 }; // how deep it starts, so that nothing of it shows
/** Shows what sappers are still working on. It rises slowly out of the ground, or out of the river. */
export function showWorks(landscape: Landscape, works: { bridge: boolean; stakes: boolean; from: Point; to: Point; ditch: Point; done: number }[]) {
  const { group, built, sites } = landscape, seen = new Set<string>();
  for (const { bridge, stakes, from, to, ditch, done } of works) {
    const key = [bridge, from.x.toFixed(1), from.z.toFixed(1)].join(' ');
    seen.add(key);
    let mesh = sites.get(key);
    if (!mesh) {
      mesh = bridge ? bridgeOfTimber({ from, to }, built) : earthwork({ from, to, stakes }, ditch, built);
      delete mesh.userData.stones; delete mesh.userData.bridge; // it can't be shot to pieces before it stands
      sites.set(key, mesh);
      group.add(mesh);
      landscape.scarred = true;
    }
    mesh.position.y = -(bridge ? SUNK.bridge : stakes ? SUNK.stakes : SUNK.bank) * (1 - done);
  }
  for (const [key, mesh] of sites) if (!seen.has(key)) { group.remove(mesh); mesh.geometry.dispose(); sites.delete(key); }
}
/** Houses, barns and the dry stone walls around their yards. */
const PANE = 0x1d2329, CHURCH_PANE = 0x20262c;
/** Candlelight behind the window panes, which are known by their color. */
const CANDLELIGHT = `
  if (${[PANE, CHURCH_PANE].map((hex) => { const { r, g, b } = new THREE.Color(hex); return `distance(vColor.rgb, vec3(${r.toFixed(5)}, ${g.toFixed(5)}, ${b.toFixed(5)})) < 0.0015`; }).join(' || ')})
    totalEmissiveRadiance += vec3(1.0, 0.36, 0.07) * (0.55 + 0.6 * hash(floor(vField.xz * 0.15))) * (0.94 + 0.06 * sin(windTime * 7.0 + vField.x));`;
function buildFarms(fog: FogOfWar, ground: Ground, lamps: boolean): THREE.Mesh[] {
  if (!ground.buildings.length) return [];
  const parts: THREE.BufferGeometry[] = [], stones: Stone[] = [];
  for (const building of ground.buildings) {
    const { x, z, turn, kind } = building;
    for (const part of { house: ground.spec.desert ? mudHouse : house, barn, church, hall, mill, tower, pyramid }[kind](building, ground.openingsOf(building))) parts.push(darkenFoot(part).rotateY(turn).translate(x, groundHeight(x, z), z));
  }
  if (ground.spec.siege) { const { gate } = ground.spec.uneven!; for (const part of gateArch(5.4)) parts.push(part.translate(gate.x, groundHeight(gate.x, gate.z), gate.z)); }
  parts.push(...buildYards(ground));
  const random = randomFrom(31);
  let first = parts.reduce((sum, part) => sum + part.attributes.position.count, 0);
  for (const { from, to, earth, rampart, parapet } of ground.walls) {
    if (rampart) { // big square blocks around a core of rubble, with battlements on top
      const length = distance(from, to), turn = Math.atan2(-(to.z - from.z), to.x - from.x), pieces = Math.round(length / 1.25), size = length / pieces, sin = Math.sin(turn), cos = Math.cos(turn), sideOut = ground.isInCity({ x: (from.x + to.x) / 2 + sin * 2, z: (from.z + to.z) / 2 + cos * 2 }) ? -1 : 1;
      const add = (part: THREE.BufferGeometry, x: number, z: number, up: number) => { parts.push(part.rotateY(turn).translate(x, groundHeight(from.x + sin * sideOut * 2, from.z + cos * sideOut * 2), z)); stones.push({ x, z, first, count: part.attributes.position.count, up }); first += part.attributes.position.count; };
      for (let row = 0; row < 5; row++) for (let i = 0; i < pieces; i++) {
        const along = (i + 0.5 + (row % 2 ? 0.28 : 0)) * size, t = Math.min(length - size / 2, along) / length, x = from.x + (to.x - from.x) * t, z = from.z + (to.z - from.z) * t, high = row === 0 ? 1.7 : 0.62, y = row === 0 ? -0.23 : 0.62 * row + 0.31;
        add(paint(new THREE.BoxGeometry(size * 0.985, high * 0.98, RAMPART.half * 2 - row * 0.07 + random() * 0.08).translate(0, y, 0), new THREE.Color(0x9b9382).multiplyScalar(0.8 + random() * 0.34).getHex()), x, z, y);
      }
      for (let i = 0; i < pieces; i++) if (i % 2 === 0) { const t = (i + 0.5) / pieces; add(box([0, RAMPART.high + 0.28, sideOut * (RAMPART.half - 0.28)], [size * 0.92, 0.62, 0.5], new THREE.Color(0x9b9382).multiplyScalar(0.8 + random() * 0.3).getHex()), from.x + (to.x - from.x) * t, from.z + (to.z - from.z) * t, RAMPART.high); }
      continue;
    }
    if (parapet) { // smooth blocks with a broad coping
      const length = distance(from, to), turn = Math.atan2(-(to.z - from.z), to.x - from.x), pieces = Math.max(1, Math.round(length / 1.1)), size = length / pieces;
      for (let i = 0; i < pieces; i++) for (const [up, high, deep, wide] of [[0.14, 0.2, 0.62, 1], [0.34, 0.5, 0.42, 0.97], [0.84, 0.2, 0.64, 0.99]]) {
        const t = (i + 0.5) / pieces, x = from.x + (to.x - from.x) * t, z = from.z + (to.z - from.z) * t, part = box([0, up + high / 2, 0], [size * wide, high, deep], new THREE.Color(0xa89e8a).multiplyScalar(0.84 + random() * 0.24).getHex()).rotateY(turn).translate(x, 0, z);
        parts.push(part); stones.push({ x, z, first, count: part.attributes.position.count }); first += part.attributes.position.count;
      }
      continue;
    }
    if (earth) { // a bank of heaped earth, bare on top and steep
      for (const { heap, x, z } of heaps(from, to, random)) {
        parts.push(heap);
        stones.push({ x, z, first, count: heap.attributes.position.count });
        first += heap.attributes.position.count;
      }
      continue;
    }
    // Two courses of rough stones, following the lie of the land, under flat ones that a musket can lie on.
    const length = distance(from, to), turn = Math.atan2(-(to.z - from.z), to.x - from.x);
    for (const [y, size, thick] of [[0.18, 0.75, 0.58], [0.66, 0.62, 0.48], [WALL_TOP - 0.1, 0.7, 0.46]]) for (let along = 0; along < length; along += size) {
      const t = Math.min(1, (along + size / 2) / length), x = from.x + (to.x - from.x) * t, z = from.z + (to.z - from.z) * t;
      const shade = new THREE.Color(ground.spec.desert ? 0xb8925e : STONE).multiplyScalar(0.72 + random() * 0.5).getHex();
      const low = y < 0.3, flat = y > 0.9, split = 0.35 + random() * 0.3; // sometimes two stones to a length
      const pair = (random() < 0.35 ? [split, 1 - split] : [1]).map((share, k, { length }) => fieldstone([size * share * 1.08, (low ? 0.86 : flat ? 0.3 : 0.45) * (0.92 + random() * 0.14), thick * (0.92 + random() * 0.24)], new THREE.Color(shade).multiplyScalar(0.88 + random() * 0.24).getHex(), random).rotateZ(flat ? 0 : (random() - 0.5) * 0.14).translate(length < 2 ? 0 : ((k ? split : split - 1) * size) / 2, 0, 0));
      const stone = merge(pair);
      stone.rotateY(turn + (random() - 0.5) * 0.08);
      if (flat) { // level on top, and no higher or lower than the ground under it
        const spots = stone.attributes.position;
        for (let i = 0; i < spots.count; i++) spots.setY(i, Math.max(-0.12, Math.min(0.1, spots.getY(i))) + groundHeight(x + spots.getX(i), z + spots.getZ(i)) - groundHeight(x, z));
        stone.computeVertexNormals();
      }
      parts.push(stone.translate(x, groundHeight(x, z) + y, z));
      stones.push({ x, z, first, count: stone.attributes.position.count });
      first += stone.attributes.position.count;
    }
  }
  const mesh = new THREE.Mesh(merge(parts), fog.apply(new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.92 }), {
    color: 'diffuseColor.rgb *= 0.7 + 0.35 * noise(vec2(vField.x + vField.z, vField.y * 1.6) * 3.5) + 0.25 * noise(vField.xz * 9.0 + vField.y * 7.0);',
    declareFragment: 'uniform float windTime;', relief: (ground.spec.snowy ? SNOW_CAPS : '') + (lamps ? CANDLELIGHT : ''),
  }));
  mesh.castShadow = mesh.receiveShadow = true;
  mesh.userData.stones = stones;
  return [mesh];
}

/** Which way the river runs. */
const DOWNSTREAM = `vec2(${ACROSS.x}, ${ACROSS.z})`;
/** Dark water with long streaks drawn out by the current. `bank` in the shape is -1 on one bank and 1 on the other. */
function flowing(fog: FogOfWar, surface: THREE.BufferGeometry): THREE.Mesh {
  const water = new THREE.Mesh(surface, fog.apply(new THREE.MeshStandardMaterial({ color: 0x2c474b, roughness: 0.16, side: THREE.DoubleSide }), {
    declare: 'attribute float bank; varying float vBank;', vertex: 'vBank = bank;', declareFragment: 'varying float vBank; uniform float windTime;', mirror: true,
    // Brown and shallow at the edges, dark in the middle, with long streaks drawn out by the current and a little foam along the banks.
    color: `
      float edge = smoothstep(0.35, 0.76, abs(vBank)), down = dot(vField.xz, ${DOWNSTREAM}), over = dot(vField.xz, vec2(${FORWARD.x}, ${FORWARD.z}));
      float current = windTime * (0.95 - 0.55 * edge), streak = noise(vec2((down - current) * 0.28, over * 1.5)) * 0.6 + noise(vec2((down - current) * 0.9, over * 3.6)) * 0.4;
      diffuseColor.rgb = mix(diffuseColor.rgb * (0.5 + 0.95 * streak), vec3(0.16, 0.135, 0.085) * (0.7 + 0.6 * streak), edge * 0.75);
      diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.62, 0.66, 0.64), smoothstep(0.66, 0.84, streak + 0.12 * edge) * (0.04 + 0.2 * edge));`,
    relief: bumps(`noise((p - ${DOWNSTREAM} * windTime * 0.8) * 1.3) * 0.6 + noise((p - ${DOWNSTREAM} * windTime * 1.3) * 3.1) * 0.4`, 0.4),
  }));
  water.receiveShadow = true;
  return water;
}
/** The great bridge below and beside its roadway, its lamps, and the water around it. */
function buildSpan(fog: FogOfWar, ground: Ground): THREE.Mesh[] {
  const { span } = ground.spec;
  if (!span) return [];
  const surface = new THREE.PlaneGeometry(900, 900).rotateX(-Math.PI / 2).translate(0, SPAN.water, 0);
  surface.setAttribute('bank', new THREE.Float32BufferAttribute(new Float32Array(surface.attributes.position.count), 1));
  const turn = Math.atan2(-ACROSS.z, ACROSS.x), { stones, glass } = greatBridge(span, randomFrom(53));
  const bridge = new THREE.Mesh(merge(stones).rotateY(turn), fog.apply(new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.9 }), { color: 'diffuseColor.rgb *= 0.68 + 0.5 * noise(vField.xz * 2.3 + vField.y * 3.0) + 0.12 * noise(vField.zx * 11.0 + vField.y * 9.0);' }));
  bridge.castShadow = bridge.receiveShadow = true;
  return [flowing(fog, surface), bridge, new THREE.Mesh(merge(glass).rotateY(turn), fog.apply(new THREE.MeshStandardMaterial({ vertexColors: true, emissive: 0xffa040, emissiveIntensity: 0.9 }), {}))];
}
/** Dark, rippled water that flows, and stone bridges over it. */
function buildRiver(fog: FogOfWar, ground: Ground): THREE.Mesh[] {
  const { reaches } = ground;
  if (!reaches.length) return [];
  const middle = [...reaches.map((r) => r.from), reaches[reaches.length - 1].to], wide = RIVER.half + 2.2;
  const corners: number[] = [], faces: number[] = [], banks: number[] = [];
  middle.forEach((p, i) => {
    const before = middle[Math.max(0, i - 1)], after = middle[Math.min(middle.length - 1, i + 1)], length = distance(before, after);
    const across = { x: -(after.z - before.z) / length, z: (after.x - before.x) / length };
    for (const side of [-1, 1]) corners.push(p.x + across.x * side * wide, RIVER.water, p.z + across.z * side * wide);
    banks.push(-1, 1);
    if (i) faces.push(i * 2 - 2, i * 2 - 1, i * 2, i * 2 - 1, i * 2 + 1, i * 2);
  });
  const surface = new THREE.BufferGeometry();
  surface.setAttribute('position', new THREE.Float32BufferAttribute(corners, 3));
  surface.setAttribute('normal', new THREE.Float32BufferAttribute(corners.map((_, i) => (i % 3 === 1 ? 1 : 0)), 3));
  surface.setAttribute('bank', new THREE.Float32BufferAttribute(banks, 1)); // -1 on one bank and 1 on the other
  surface.setIndex(faces);
  const water = flowing(fog, surface);

  const stones: THREE.BufferGeometry[] = [];
  const random = randomFrom(17);
  for (const { from, to } of reaches.filter((r) => r.kind === 'bridge' && !r.timber)) stones.push(...stoneBridge(from, to, random));
  if (!stones.length) return [water];
  const bridges = new THREE.Mesh(merge(stones), fog.apply(new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.92 }), { color: 'diffuseColor.rgb *= 0.65 + 0.6 * noise(vField.xz * 3.0 + vField.y * 4.0);' }));
  bridges.castShadow = bridges.receiveShadow = true;
  return [water, bridges];
}

/** A thin ring to lay under a selected man. */
export const selectionRing = () => hoop([0, 0, 0], 0.5, 0.035, 0xffffff);
