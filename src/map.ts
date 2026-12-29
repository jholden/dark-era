// The battlefields. Shared by the server and the drawing code.

export interface Point { x: number; z: number }
export interface Tree extends Point { size: number; kind: number }
interface Oval extends Point { halfWidth: number; halfDepth: number }

export const MAP_IDS = ['forest', 'snow', 'lake'] as const;
export type MapId = (typeof MAP_IDS)[number];
interface MapSpec { name: string; clearing: Oval; ice?: Oval; snowy: boolean; seed: number; treeSpacing: number; relief: number }
export const MAPS: Record<MapId, MapSpec> = {
  forest: { name: 'Forest clearing', clearing: { x: 0, z: 0, halfWidth: 70, halfDepth: 45 }, snowy: false, seed: 1805, treeSpacing: 4.6, relief: 1 },
  snow: { name: 'Winter forest', clearing: { x: 0, z: 0, halfWidth: 70, halfDepth: 45 }, snowy: true, seed: 1812, treeSpacing: 4.6, relief: 1 },
  lake: { name: 'Frozen lake', clearing: { x: 0, z: 0, halfWidth: 78, halfDepth: 52 }, ice: { x: 0, z: 0, halfWidth: 44, halfDepth: 36 }, snowy: true, seed: 1807, treeSpacing: 5.4, relief: 0.7 },
};

export const MAP = { halfWidth: 90, halfDepth: 60 };
const TRUNK_RADIUS = 0.45;
const SIGHT_OPEN = 55;
const SIGHT_INTO_WOODS = 24;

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

/** Groups nearby observers so visibility checks stay cheap with hundreds of men. */
export function lookouts(men: Point[]): Point[] {
  const cells = new Map<number, Point>();
  for (const m of men) cells.set(Math.round(m.x / 3) * 1000 + Math.round(m.z / 3), m);
  return [...cells.values()];
}

/** Below 1 inside the oval, above 1 outside. The edge wobbles so it looks natural. */
function depthOutside(oval: Oval, p: Point, wobble: number): number {
  const dx = (p.x - oval.x) / oval.halfWidth, dz = (p.z - oval.z) / oval.halfDepth;
  const angle = Math.atan2(dz, dx);
  return Math.hypot(dx, dz) + wobble * (Math.sin(angle * 5 + 1) + 0.7 * Math.sin(angle * 9));
}

const CELL = 4;
const cellKey = (x: number, z: number) => Math.floor(x / CELL) * 1000 + Math.floor(z / CELL);

export class Ground {
  readonly spec: MapSpec;
  readonly trees: Tree[] = [];
  private readonly trunks = new Map<number, Tree[]>();

  constructor(readonly id: MapId) {
    this.spec = MAPS[id];
    const random = randomFrom(this.spec.seed);
    for (let tries = 0; tries < 9000; tries++) {
      const p = { x: (random() * 2 - 1) * (MAP.halfWidth + 6), z: (random() * 2 - 1) * (MAP.halfDepth + 6) };
      const size = 0.8 + random() * 0.55;
      const pick = random();
      const kind = this.spec.snowy ? (pick < 0.75 ? 2 : 1) : Math.floor(pick * 3); // firs suit the winter maps
      if (this.woodsDepth(p) < 1.03 || this.trees.some((t) => distance(t, p) < this.spec.treeSpacing)) continue;
      this.trees.push({ ...p, size, kind });
    }
    for (const tree of this.trees) {
      const keys = new Set([-1, 0, 1].flatMap((dx) => [-1, 0, 1].map((dz) => cellKey(tree.x + dx, tree.z + dz))));
      for (const key of keys) this.trunks.set(key, [...(this.trunks.get(key) ?? []), tree]);
    }
  }

  woodsDepth(p: Point) { return depthOutside(this.spec.clearing, p, 0.05); }
  inWoods(p: Point) { return this.woodsDepth(p) > 1; }
  /** Below 1 on the ice. Infinite on maps without a lake. */
  iceDepth(p: Point) { return this.spec.ice ? depthOutside(this.spec.ice, p, 0.035) : Infinity; }

  /** How far away a man standing at `p` can be spotted. */
  sightTo(p: Point) { return this.inWoods(p) ? SIGHT_INTO_WOODS : SIGHT_OPEN; }
  isSeen(p: Point, observers: Point[]): boolean {
    const sight = this.sightTo(p);
    return observers.some((o) => distance(o, p) <= sight);
  }

  /** The tree trunk a man at `p` is walking into, if any. */
  trunkAt(p: Point): Tree | undefined {
    return this.trunks.get(cellKey(p.x, p.z))?.find((t) => distance(t, p) < TRUNK_RADIUS + 0.35);
  }

  /** Height of the ground. Only the drawing uses this; it doesn't change how men fight. */
  height(x: number, z: number): number {
    const rolling = Math.sin(x * 0.07 + 1) * Math.cos(z * 0.09) * 1.15 + Math.sin(x * 0.045 - z * 0.06 + 2) * 1.05 + Math.sin(x * 0.17 + z * 0.13) * 0.22;
    if (!this.spec.ice) return rolling * this.spec.relief;
    const shore = Math.max(0, Math.min(1, (this.iceDepth({ x, z }) - 0.98) / 0.35));
    return shore * shore * (3 - 2 * shore) * (1.3 + rolling * this.spec.relief);
  }
}

const grounds = new Map<MapId, Ground>();
export function groundOf(id: MapId): Ground {
  let ground = grounds.get(id);
  if (!ground) grounds.set(id, (ground = new Ground(id)));
  return ground;
}
