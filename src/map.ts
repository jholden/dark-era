// The battlefield: a forest with a clearing. Shared by the server and the drawing code.

export interface Point { x: number; z: number }
export interface Tree extends Point { size: number; kind: number }

export const MAP = { halfWidth: 90, halfDepth: 60 };
export const HILL = { x: 14, z: 0, radius: 11 };
export const CLEARING = { x: 4, z: 0, halfWidth: 67, halfDepth: 45 };
export const TRUNK_RADIUS = 0.45;

const SIGHT_OPEN = 55;
const SIGHT_INTO_WOODS = 24;
const TREE_SPACING = 4.6;

export const distance = (a: Point, b: Point) => Math.hypot(a.x - b.x, a.z - b.z);

export function clampToMap(p: Point): Point {
  return {
    x: Math.max(-MAP.halfWidth, Math.min(MAP.halfWidth, p.x)),
    z: Math.max(-MAP.halfDepth, Math.min(MAP.halfDepth, p.z)),
  };
}

/** Repeatable random numbers from 0 to 1 (mulberry32). */
export function randomFrom(seed: number): () => number {
  return () => {
    seed = (seed + 0x6d2b79f5) | 0;
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** Below 1 inside the clearing, above 1 in the woods. The edge wobbles so it looks natural. */
export function woodsDepth(p: Point): number {
  const dx = (p.x - CLEARING.x) / CLEARING.halfWidth;
  const dz = (p.z - CLEARING.z) / CLEARING.halfDepth;
  const angle = Math.atan2(dz, dx);
  return Math.hypot(dx, dz) + 0.05 * Math.sin(angle * 5 + 1) + 0.035 * Math.sin(angle * 9);
}
export const inWoods = (p: Point) => woodsDepth(p) > 1;

/** How far away a man standing at `p` can be spotted. */
export const sightTo = (p: Point) => (inWoods(p) ? SIGHT_INTO_WOODS : SIGHT_OPEN);

/** Groups nearby observers so visibility checks stay cheap with hundreds of men. */
export function lookouts(men: Point[]): Point[] {
  const cells = new Map<number, Point>();
  for (const m of men) cells.set(Math.round(m.x / 3) * 1000 + Math.round(m.z / 3), m);
  return [...cells.values()];
}
export function isSeen(p: Point, observers: Point[]): boolean {
  const sight = sightTo(p);
  return observers.some((o) => distance(o, p) <= sight);
}

export const TREES: Tree[] = plantTrees();

function plantTrees(): Tree[] {
  const random = randomFrom(1805);
  const trees: Tree[] = [];
  for (let tries = 0; tries < 9000; tries++) {
    const p = { x: (random() * 2 - 1) * (MAP.halfWidth + 6), z: (random() * 2 - 1) * (MAP.halfDepth + 6) };
    const size = 0.8 + random() * 0.55;
    const kind = Math.floor(random() * 3);
    if (woodsDepth(p) < 1.03 || trees.some((t) => distance(t, p) < TREE_SPACING)) continue;
    trees.push({ ...p, size, kind });
  }
  return trees;
}

/** The tree trunk a man at `p` is walking into, if any. */
export function trunkAt(p: Point): Tree | undefined {
  return trunkGrid.get(cellKey(p.x, p.z))?.find((t) => distance(t, p) < TRUNK_RADIUS + 0.35);
}
const CELL = 4;
const cellKey = (x: number, z: number) => Math.floor(x / CELL) * 1000 + Math.floor(z / CELL);
const trunkGrid = new Map<number, Tree[]>();
for (const tree of TREES) {
  const keys = new Set([-1, 0, 1].flatMap((dx) => [-1, 0, 1].map((dz) => cellKey(tree.x + dx, tree.z + dz))));
  for (const key of keys) trunkGrid.set(key, [...(trunkGrid.get(key) ?? []), tree]);
}
