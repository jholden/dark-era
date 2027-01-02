// What axes and cannonballs do to trees: a cut that opens up in the trunk, and chips of wood on the ground.
import * as THREE from 'three';
import { TREE, distance, randomFrom, type Ground, type Point, type Tree } from './map';
import { box, merge, paint } from './shapes';

const MOST = 32; // cuts in the whole forest. The oldest closes when there are more
const GIRTH = [0.325, 0.19, 0.24, 0.215]; // how thick each kind of trunk is at the height of a cut, from its middle
const CUT = { deep: 1.35, opens: 0.72 }; // deep as a share of the trunk's thickness, for a man on his own. The more men, the less each has to do
/** Where the blade of an axe lands, as 'ramDown' in `figures.ts` has it: how high, how far off the man stands, and how far around the trunk from him, since he swings from his right. */
const BLADE = { high: 0.9, off: 1.35, around: 0.7 };
const SHOT = { high: 1.4, varies: 0.5, deep: 0.85 };
const PALE = 0xdcb57c, HEART = 0xb98a52;

const places = Array.from({ length: MOST }, () => new THREE.Vector4()), sides = Array.from({ length: MOST }, () => new THREE.Vector4());
const FALLS = 8; // trees that can fall at once
const breaks = Array.from({ length: FALLS }, () => new THREE.Vector4()), along = Array.from({ length: FALLS }, () => new THREE.Vector3(0, 1, 0));
/** Lets the bark open where it is cut, and leaves out what a fallen tree has left behind as its stump. `places` are where, how high and how deep, and `sides` which way it opens, how thick the trunk is and how ragged the edge. */
export const WOUNDED = {
  uniforms: { cuts: { value: places }, cutSides: { value: sides }, breaks: { value: breaks }, breakAlong: { value: along } },
  declareFragment: `uniform vec4 breaks[${FALLS}]; uniform vec3 breakAlong[${FALLS}]; uniform vec4 cuts[${MOST}]; uniform vec4 cutSides[${MOST}];`,
  color: `
    if (!gl_FrontFacing) diffuseColor.rgb = vec3(0.55, 0.34, 0.15); // the wood behind a cut
    for (int i = 0; i < ${FALLS}; i++) {
      vec3 off = vField - breaks[i].xyz;
      float over = dot(off, breakAlong[i]);
      if (breaks[i].w > 0.0 && over < 0.0 && over > -2.2 && length(off - breakAlong[i] * over) < 0.8) discard;
    }
    for (int i = 0; i < ${MOST}; i++) {
      vec4 cut = cuts[i], side = cutSides[i];
      vec2 off = vField.xz - cut.xy;
      if (cut.w <= 0.0 || dot(off, off) > 1.0) continue;
      float within = dot(off, side.xy) - side.z + cut.w, torn = side.w * noise(vec2(vField.x + vField.z, vField.y * 0.6) * 19.0), edge = within * ${CUT.opens} - torn * 0.1, away = abs(vField.y - cut.z);
      if (within > 0.0 && away < edge) discard;
      if (within > -0.03) diffuseColor.rgb = mix(vec3(0.68, 0.43, 0.2), diffuseColor.rgb, smoothstep(0.02, 0.06, away - edge - torn * 0.22)); // bare wood where the bark has come off
    }`,
};

interface Wound { tree: Tree; slot: number; group: THREE.Group; inside: THREE.Mesh | null; chips: THREE.Mesh | null; step: number; way: number; shot: boolean; high: number }
let wounds: Wound[] = [], next = 0;
/** A new battlefield has sound trees. */
export function healTrees() { wounds = []; next = 0; for (const cut of [...places, ...breaks]) cut.w = 0; }

let latest = 0;
/** Makes room for one more falling tree. */
export const freeFall = () => latest++ % FALLS;
/** Where a falling tree has broken off, and which way its trunk points. Null once it is gone. */
export function breakOff(slot: number, at: THREE.Vector3 | null, up: THREE.Vector3) { if (at) breaks[slot].set(at.x, at.y, at.z, 1); else breaks[slot].w = 0; along[slot].copy(up); }
const BARK = [0x57432f, 0xcfc8b8, 0x4a3526, 0x8a6d4a];
/** The stump that is left where a tree was cut, and the bare end of the trunk that fell. Axes leave both a little pointed. */
export function brokenTrunk(kind: number, size: number, high: number, material: THREE.Material) {
  const r = GIRTH[kind] * size, point = () => paint(new THREE.ConeGeometry(r * 0.98, 0.14, 9), PALE);
  const stump = new THREE.Mesh(merge([paint(new THREE.CylinderGeometry(r, r * 1.5, high + 0.3, 11).translate(0, (high - 0.3) / 2, 0), BARK[kind]), point().translate(0, high + 0.07, 0)]), material), end = new THREE.Mesh(point().rotateX(Math.PI).translate(0, -0.07, 0), material);
  for (const mesh of [stump, end]) mesh.castShadow = mesh.receiveShadow = true;
  return { stump, end };
}

/** The two bare faces of a cut. `deep` is how far it goes in. */
function faces(thick: number, deep: number, ragged: number, random: () => number): THREE.BufferGeometry {
  const STRIPS = 7, corners: number[] = [], inner = thick * 0.94;
  for (const up of [1, -1]) for (let i = 0; i < STRIPS; i++) {
    const at = (k: number) => { const z = inner - deep + (k / STRIPS) * deep; return { z, y: up * (z - inner + deep) * CUT.opens, half: Math.sqrt(Math.max(0, inner * inner - z * z)) }; }, a = at(i), b = at(i + 1);
    const quad = [[-a.half, a.y, a.z], [a.half, a.y, a.z], [b.half, b.y, b.z], [-b.half, b.y, b.z]];
    for (const k of up > 0 ? [0, 1, 2, 0, 2, 3] : [0, 2, 1, 0, 3, 2]) corners.push(...quad[k]);
  }
  const wood = new THREE.BufferGeometry().setAttribute('position', new THREE.Float32BufferAttribute(corners, 3));
  wood.computeVertexNormals();
  // Torn fibers stand out of a hole that a ball has made.
  const fibers = ragged ? Array.from({ length: 16 }, (_, i) => {
    const up = i % 2 ? 1 : -1, across = (random() - 0.5) * 1.5 * thick, long = 0.1 + random() * 0.15, high = up * deep * CUT.opens * (0.5 + random() * 0.5);
    return paint(new THREE.ConeGeometry(0.01 + random() * 0.012, long, 4).rotateX(up > 0 ? Math.PI - 0.7 - random() * 0.6 : 0.7 + random() * 0.6).rotateY((random() - 0.5) * 0.8).translate(across, high, Math.sqrt(Math.max(0, thick * thick - across * across)) + 0.02), random() < 0.5 ? PALE : HEART);
  }) : [];
  return merge([paint(wood, PALE), ...fibers]);
}
/** Chips that have flown out of the cut, more of them the longer the work goes on. */
function litter(tree: Tree, way: number, count: number, far: number, height: (x: number, z: number) => number): THREE.BufferGeometry {
  const random = randomFrom(Math.round(Math.abs(tree.x * 97 + tree.z * 31 + way * 13)));
  return merge(Array.from({ length: count }, () => {
    const a = way + (random() - 0.5) * 2.6, out = 0.4 + random() ** 1.4 * far, x = Math.sin(a) * out, z = Math.cos(a) * out, size = 0.7 + random() * 0.9;
    return box([0, 0, 0], [0.13 * size, 0.022, 0.07 * size], random() < 0.6 ? PALE : HEART).rotateZ((random() - 0.5) * 0.7).rotateY(random() * 6.28).translate(x, height(tree.x + x, tree.z + z) - height(tree.x, tree.z) + 0.02, z);
  }));
}

/** Opens a cut in the tree at `at`, or deepens it. `way` is the side it is on, and `done` how far it goes, from 0 to 1. */
function wound({ group: field, ground, built }: { group: THREE.Group; ground: Ground; built: THREE.Material }, at: Point, way: number, done: number, shot: boolean, share = 1, high = SHOT.high + (Math.random() - 0.5) * SHOT.varies) {
  const height = (x: number, z: number) => ground.height(x, z), step = Math.ceil(done * 12);
  let w = wounds.find((one) => !shot && !one.shot && distance(one.tree, at) < 0.1 && Math.cos(one.way - way) > 0.94);
  if (w && step <= w.step) return;
  if (!w) {
    const tree = ground.trees.find((t) => distance(t, at) < TREE.wide + 0.1);
    if (!tree) return;
    const slot = next++ % MOST, oldest = wounds.find((one) => one.slot === slot);
    if (oldest) { oldest.inside?.removeFromParent(); oldest.inside?.geometry.dispose(); wounds = wounds.filter((one) => one !== oldest); } // its chips stay
    w = { tree, slot, group: new THREE.Group(), inside: null, chips: null, step: 0, way, shot, high };
    w.group.position.set(tree.x, height(tree.x, tree.z), tree.z);
    wounds.push(w);
    field.add(w.group);
  }
  w.step = step;
  const { tree, slot, group } = w, thick = GIRTH[tree.kind] * tree.size, deep = thick * (shot ? SHOT.deep : CUT.deep * share) * (step / 12);
  places[slot].set(tree.x, tree.z, group.position.y + w.high, deep);
  sides[slot].set(Math.sin(w.way), Math.cos(w.way), thick, shot ? 1 : 0.12);
  for (const old of [w.inside, w.chips]) if (old) { group.remove(old); old.geometry.dispose(); }
  w.inside = new THREE.Mesh(faces(thick, deep, shot ? 1 : 0, Math.random), built);
  w.inside.position.y = w.high;
  w.inside.rotation.y = w.way;
  w.chips = new THREE.Mesh(litter(tree, w.way, shot ? 34 : Math.ceil((6 + step * 9) * share), shot ? 2.4 : 1.5, height), built);
  w.inside.receiveShadow = w.chips.receiveShadow = w.chips.castShadow = true;
  group.add(w.inside, w.chips);
}
type Field = Parameters<typeof wound>[0];
/** Shows how far sappers have cut into each tree, where each of them hits it. */
export function showChopping(field: Field, chopped: { x: number; z: number; ways: number[]; done: number }[]) {
  const { ground } = field;
  for (const { x, z, ways, done } of chopped) for (const way of ways) {
    const stands = ground.height(x + Math.sin(way) * BLADE.off, z + Math.cos(way) * BLADE.off) - ground.height(x, z); // higher or lower than the foot of the tree
    wound(field, { x, z }, way + BLADE.around, done, false, 1.15 / (ways.length + 0.15) ** 0.45, BLADE.high + stands);
  }
}
/** A cannonball that came from `heading` tears a hole in the tree. */
export function shootTree(field: Field, at: Point, heading: number) { wound(field, at, heading + Math.PI, 1, true); }
/** A tree that falls leaves its chips. Returns how high it was cut. */
export function closeCuts(at: Point): number {
  const cuts = wounds.filter((w) => !w.shot && distance(w.tree, at) < 0.1);
  for (const w of wounds) if (distance(w.tree, at) < 0.1) { places[w.slot].w = 0; w.inside?.removeFromParent(); w.inside = null; }
  wounds = wounds.filter((w) => w.inside);
  return cuts.length ? cuts.reduce((sum, w) => sum + w.high, 0) / cuts.length : BLADE.high;
}
