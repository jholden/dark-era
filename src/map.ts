// The battlefields. Shared by the server and the drawing code.

export interface Point { x: number; z: number }
export interface Tree extends Point { size: number; kind: number }
/** Hills come in pairs mirrored through the middle, so neither corner has the better ground. */
interface Hill extends Point { radius: number; height: number }
const mirrored = (hill: Hill): Hill[] => [hill, { ...hill, x: -hill.x, z: -hill.z }];
interface Oval extends Point { halfWidth: number; halfDepth: number }

/** A farm: a house and a barn in a yard with a low stone wall around it. `turn` is its heading. */
interface Farm extends Point { turn: number }
/** Something solid that nobody can walk through. */
interface Block extends Point { halfWidth: number; halfDepth: number; turn: number }
/** Shots can't pass through a building either. */
export interface Building extends Block { kind: 'house' | 'barn' }
export interface Wall { from: Point; to: Point }
const FARM_REACH = 14; // from the middle of a farm to its farthest corner
const YARD = { halfWidth: 11, halfDepth: 8, gate: 1.7 };
const WALL_HALF_THICKNESS = 0.3;

export const MAP_IDS = ['forest', 'snow', 'lake'] as const;
export type MapId = (typeof MAP_IDS)[number];
interface MapSpec { name: string; clearing: Oval; ice?: Oval; snowy: boolean; seed: number; treeSpacing: number; relief: number; hills: Hill[]; farm: Farm }
/** Each map has one farm, at a spot that is equally far from both armies' corners. */
export const MAPS: Record<MapId, MapSpec> = {
  forest: { name: 'Forest clearing', clearing: { x: 0, z: 0, halfWidth: 70, halfDepth: 45 }, snowy: false, seed: 1805, treeSpacing: 4.6, relief: 1, hills: [{ x: 0, z: 0, radius: 20, height: 6 }, ...mirrored({ x: -36, z: 21, radius: 15, height: 4.5 })], farm: { x: 20, z: -30, turn: 0.2 } },
  snow: { name: 'Winter forest', clearing: { x: 0, z: 0, halfWidth: 70, halfDepth: 45 }, snowy: true, seed: 1812, treeSpacing: 4.6, relief: 1, hills: mirrored({ x: -27, z: 14, radius: 20, height: 6 }), farm: { x: 0, z: 0, turn: 0.35 } },
  lake: { name: 'Frozen lake', clearing: { x: 0, z: 0, halfWidth: 78, halfDepth: 52 }, ice: { x: 0, z: 0, halfWidth: 44, halfDepth: 36 }, snowy: true, seed: 1807, treeSpacing: 5.4, relief: 0.7, hills: mirrored({ x: -55, z: 25, radius: 15, height: 5.5 }), farm: { x: 26, z: -39, turn: -0.15 } },
};

export const MAP = { halfWidth: 90, halfDepth: 60 };
const TRUNK_RADIUS = 0.45;
export const WALL_SHELTER = 1.8; // how close behind a wall a man must stand to be covered by it
const SIGHT_OPEN = 55;
const SIGHT_INTO_WOODS = 24;
const SIGHT_PER_RISE = 3; // how much farther a man sees for each unit he stands above the plain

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
  readonly buildings: Building[] = [];
  readonly walls: Wall[] = [];
  private readonly blocks: Block[] = []; // everything men have to walk around
  private readonly corners = new Map<number, { corners: Point[]; ways: number[][] }>();
  private readonly trunks = new Map<number, Tree[]>();

  constructor(readonly id: MapId) {
    this.spec = MAPS[id];
    this.layOut(this.spec.farm);
    const random = randomFrom(this.spec.seed);
    for (let tries = 0; tries < 9000; tries++) {
      const p = { x: (random() * 2 - 1) * (MAP.halfWidth + 6), z: (random() * 2 - 1) * (MAP.halfDepth + 6) };
      const size = 0.8 + random() * 0.55;
      const pick = random();
      const kind = this.spec.snowy ? (pick < 0.75 ? 2 : 1) : Math.floor(pick * 3); // firs suit the winter maps
      if (this.woodsDepth(p) < 1.03 || this.nearFarm(p) || this.trees.some((t) => distance(t, p) < this.spec.treeSpacing)) continue;
      this.trees.push({ ...p, size, kind });
    }
    for (const tree of this.trees) {
      const keys = new Set([-1, 0, 1].flatMap((dx) => [-1, 0, 1].map((dz) => cellKey(tree.x + dx, tree.z + dz))));
      for (const key of keys) this.trunks.set(key, [...(this.trunks.get(key) ?? []), tree]);
    }
  }

  private layOut(farm: Farm) {
    const at = (x: number, z: number): Point => ({ x: farm.x + x * Math.cos(farm.turn) + z * Math.sin(farm.turn), z: farm.z - x * Math.sin(farm.turn) + z * Math.cos(farm.turn) });
    this.buildings.push({ ...at(-5, -3.3), halfWidth: 3.7, halfDepth: 2.3, turn: farm.turn, kind: 'house' }, { ...at(5, 3.2), halfWidth: 3.9, halfDepth: 2.5, turn: farm.turn, kind: 'barn' });
    // A gate in the middle of every side.
    const { halfWidth: w, halfDepth: d, gate } = YARD;
    for (const s of [-1, 1]) for (const [a, b] of [[-1, -gate], [gate, 1]] as const) {
      const along = (end: number, half: number) => (Math.abs(end) === 1 ? end * half : end);
      this.walls.push({ from: at(along(a, w), s * d), to: at(along(b, w), s * d) }, { from: at(s * w, along(a, d)), to: at(s * w, along(b, d)) });
    }
    this.blocks.push(...this.buildings, ...this.walls.map(({ from, to }): Block => ({
      x: (from.x + to.x) / 2, z: (from.z + to.z) / 2, halfWidth: distance(from, to) / 2, halfDepth: WALL_HALF_THICKNESS, turn: Math.atan2(from.z - to.z, to.x - from.x),
    })));
  }
  private nearFarm(p: Point) { return distance(this.spec.farm, p) < FARM_REACH; }

  /** `p` as seen from a block: across it and along it. */
  private within(b: Block, p: Point): [number, number] {
    const dx = p.x - b.x, dz = p.z - b.z, cos = Math.cos(b.turn), sin = Math.sin(b.turn);
    return [dx * cos - dz * sin, dx * sin + dz * cos];
  }
  /** Whether the straight way from `a` to `c` touches the block, made larger by `room` on every side. */
  private crosses(b: Block, a: Point, c: Point, room: number): boolean {
    const from = this.within(b, a), to = this.within(b, c);
    let enter = 0, leave = 1;
    for (const [i, half] of [[0, b.halfWidth + room], [1, b.halfDepth + room]] as const) {
      const step = to[i] - from[i];
      if (Math.abs(step) < 1e-9) { if (Math.abs(from[i]) >= half) return false; continue; }
      const t1 = (-half - from[i]) / step, t2 = (half - from[i]) / step;
      enter = Math.max(enter, Math.min(t1, t2));
      leave = Math.min(leave, Math.max(t1, t2));
    }
    return enter < leave;
  }
  /** Whether a building stops a shot. */
  isBlocked(from: Point, to: Point) { return this.nearFarmLine(from, to) && this.buildings.some((b) => this.crosses(b, from, to, 0)); }
  private nearFarmLine(from: Point, to: Point) {
    return distance(this.spec.farm, from) < distance(from, to) + FARM_REACH;
  }
  /** The nearest spot to `p` outside every building and wall. */
  outside(p: Point, room: number): Point {
    for (const b of this.blocks) {
      const [across, along] = this.within(b, p), w = b.halfWidth + room, d = b.halfDepth + room;
      if (Math.abs(across) >= w || Math.abs(along) >= d) continue;
      const sideways = w - Math.abs(across) < d - Math.abs(along);
      return this.outOf(b, sideways ? (across < 0 ? -w : w) : across, sideways ? along : along < 0 ? -d : d);
    }
    return p;
  }
  private outOf(b: Block, across: number, along: number): Point {
    const cos = Math.cos(b.turn), sin = Math.sin(b.turn);
    return { x: b.x + across * cos + along * sin, z: b.z - across * sin + along * cos };
  }
  /** Corners a man can turn at, keeping `room` from every building and wall, with the shortest way from each to every other. */
  private cornersFor(room: number): { corners: Point[]; ways: number[][] } {
    const known = this.corners.get(room);
    if (known) return known;
    const corners = this.blocks.flatMap((b) => {
      const w = b.halfWidth + room + 0.1, d = b.halfDepth + room + 0.1;
      return [[-w, -d], [w, -d], [w, d], [-w, d]].map(([across, along]) => this.outOf(b, across, along));
    }).filter((c) => this.outside(c, room) === c);
    const ways = corners.map((a) => corners.map((c) => (this.isClear(a, c, room) ? distance(a, c) : Infinity)));
    corners.forEach((_, via) => ways.forEach((row) => row.forEach((_, to) => { row[to] = Math.min(row[to], row[via] + ways[via][to]); })));
    const made = { corners, ways };
    this.corners.set(room, made);
    return made;
  }
  private isClear(a: Point, c: Point, room: number) { return !this.blocks.some((b) => this.crosses(b, a, c, room - 0.05)); }
  /** Where to head first on the way from `from` to `to`: `to` itself, or a corner to turn at if something is in the way. */
  wayAround(from: Point, to: Point, room: number): Point {
    if (!this.nearFarmLine(from, to) || this.isClear(from, to, room)) return to;
    const { corners, ways } = this.cornersFor(room);
    const last = corners.map((c) => (this.isClear(c, to, room) ? distance(c, to) : Infinity));
    let best = to, shortest = Infinity;
    corners.forEach((c, i) => {
      const first = distance(from, c);
      if (first < 0.15 || !this.isClear(from, c, room)) return; // he has already reached this one
      const length = first + Math.min(...ways[i].map((way, k) => way + last[k]));
      if (length < shortest) { shortest = length; best = c; }
    });
    return best;
  }
  /** Stone walls within `reach` of `p`. */
  wallsNear(p: Point, reach: number): Wall[] {
    return this.nearFarm(p) ? this.walls.filter(({ from, to }) => {
      const dx = to.x - from.x, dz = to.z - from.z;
      const t = Math.max(0, Math.min(1, ((p.x - from.x) * dx + (p.z - from.z) * dz) / (dx * dx + dz * dz)));
      return Math.hypot(p.x - from.x - t * dx, p.z - from.z - t * dz) < reach;
    }) : [];
  }
  /** Whether a man at `p` has a stone wall between him and someone shooting from `from`. */
  isBehindWall(p: Point, from: Point): boolean {
    const side = (a: Point, b: Point, c: Point) => Math.sign((b.x - a.x) * (c.z - a.z) - (b.z - a.z) * (c.x - a.x));
    return this.wallsNear(p, WALL_SHELTER).some((w) => side(w.from, w.to, p) !== side(w.from, w.to, from) && side(p, from, w.from) !== side(p, from, w.to));
  }

  woodsDepth(p: Point) { return depthOutside(this.spec.clearing, p, 0.05); }
  inWoods(p: Point) { return this.woodsDepth(p) > 1; }
  /** Below 1 on the ice. Infinite on maps without a lake. */
  iceDepth(p: Point) { return this.spec.ice ? depthOutside(this.spec.ice, p, 0.035) : Infinity; }

  /** How far away a man standing at `p` can be spotted. */
  sightTo(p: Point) { return this.inWoods(p) ? SIGHT_INTO_WOODS : SIGHT_OPEN; }
  /** Extra sight from high ground. It doesn't help to see into the woods. */
  outlook(observer: Point) { return this.rise(observer) * SIGHT_PER_RISE; }
  isSeen(p: Point, observers: Point[]): boolean {
    const sight = this.sightTo(p), open = !this.inWoods(p);
    return observers.some((o) => distance(o, p) <= sight + (open ? this.outlook(o) : 0));
  }

  /** How high a hill lifts this spot above the plain. This is the height that matters in a fight. */
  rise(p: Point): number {
    let rise = 0;
    for (const hill of this.spec.hills) {
      const t = distance(hill, p) / hill.radius;
      if (t < 1) rise += hill.height * (1 - t * t * (3 - 2 * t));
    }
    return rise;
  }

  /** The tree trunk a man at `p` is walking into, if any. */
  trunkAt(p: Point): Tree | undefined {
    return this.trunks.get(cellKey(p.x, p.z))?.find((t) => distance(t, p) < TRUNK_RADIUS + 0.35);
  }

  /** Height of the ground as drawn: the hills, plus gentle bumps that don't change how men fight. */
  height(x: number, z: number): number {
    const rolling = Math.sin(x * 0.07 + 1) * Math.cos(z * 0.09) * 1.15 + Math.sin(x * 0.045 - z * 0.06 + 2) * 1.05 + Math.sin(x * 0.17 + z * 0.13) * 0.22;
    const rise = this.rise({ x, z });
    if (!this.spec.ice) return rise + rolling * this.spec.relief;
    const shore = Math.max(0, Math.min(1, (this.iceDepth({ x, z }) - 0.98) / 0.35));
    return rise + shore * shore * (3 - 2 * shore) * (1.3 + rolling * this.spec.relief);
  }
}

const grounds = new Map<MapId, Ground>();
export function groundOf(id: MapId): Ground {
  let ground = grounds.get(id);
  if (!ground) grounds.set(id, (ground = new Ground(id)));
  return ground;
}
