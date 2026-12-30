// The ground men fight on: where it rises, what is in the way, and what can be seen. Shared by the server and the drawing code.
import { ACROSS, FORWARD, MAPS, generate, type Building, type Block, type Farm, type MapId, type MapSpec, type Oval, type Wall } from './battlefields';

export interface Point { x: number; z: number }
export interface Tree extends Point { size: number; kind: number }
const FARM_REACH = 14; // from the middle of a farm to its farthest corner
const YARD = { halfWidth: 11, halfDepth: 8, gate: 1.7 };
const WALL_HALF_THICKNESS = 0.3;
const BREACH = 2.6; // how wide a hole a cannonball knocks in a wall
const DEEPEST = 1.5; // however often the same spot is hit
const ROADSIDE = 3.6; // how far trees keep from the middle of a road, so their branches don't hang over it
/** Different ways to arrange a farm. The first looks the same from both ends, so it can stand in the middle of a map. */
const FARMYARDS = [
  { house: { x: -5, z: -3.3, halfWidth: 3.7, halfDepth: 2.3 }, barn: { x: 5, z: 3.2, halfWidth: 3.9, halfDepth: 2.5, turn: 0 } },
  { house: { x: -5.2, z: -3.4, halfWidth: 3.2, halfDepth: 2.2 }, barn: { x: 6.2, z: 0.6, halfWidth: 4.2, halfDepth: 2.3, turn: Math.PI / 2 } },
  { house: { x: 2.6, z: -3.5, halfWidth: 4.8, halfDepth: 2.3 }, barn: { x: -5.6, z: 3.6, halfWidth: 3, halfDepth: 2.1, turn: 0 } },
];

/** The river's size, and how long the gaps for its crossings are. */
export const RIVER = { half: 3.6, bridge: 5.6, ford: 11, water: -0.42 };
const RIVER_END = 92, DEEP = 2.1, SHALLOW = 0.78, BRIDGE_DECK = 0.35;
/** A stretch of the river's middle line. */
export interface Reach { from: Point; to: Point; kind: 'deep' | 'bridge' | 'ford' }
const smooth = (t: number) => { const k = Math.max(0, Math.min(1, t)); return k * k * (3 - 2 * k); };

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

const midpoint = (a: Point, b: Point): Point => ({ x: (a.x + b.x) / 2, z: (a.z + b.z) / 2 });
function distanceToLine(p: Point, from: Point, to: Point): number {
  const dx = to.x - from.x, dz = to.z - from.z, t = Math.max(0, Math.min(1, ((p.x - from.x) * dx + (p.z - from.z) * dz) / (dx * dx + dz * dz || 1)));
  return Math.hypot(p.x - from.x - t * dx, p.z - from.z - t * dz);
}
const blockAlong = (from: Point, to: Point, halfDepth: number): Block => ({ ...midpoint(from, to), halfWidth: distance(from, to) / 2, halfDepth, turn: Math.atan2(from.z - to.z, to.x - from.x) });

/** What a cannonball did to the ground: a crater, unless its depth is 0, and perhaps a hole in a wall. */
export interface Mark extends Point { radius: number; depth: number; breach: Point | null }

const CELL = 4;
const cellKey = (x: number, z: number) => Math.floor(x / CELL) * 1000 + Math.floor(z / CELL);

export class Ground {
  readonly reaches: Reach[] = [];
  readonly trees: Tree[] = [];
  readonly buildings: Building[] = [];
  readonly walls: Wall[] = [];
  private readonly roads: Wall[] = []; // only for looks, but no tree stands on one
  private readonly craters = new Map<number, Mark[]>();
  private readonly blocks: Block[] = []; // everything men have to walk around
  private readonly corners = new Map<number, { corners: Point[]; ways: number[][] }>();
  private readonly trunks = new Map<number, Tree[]>();

  constructor(readonly spec: MapSpec) {
    for (const farm of spec.farms) this.layOut(farm);
    this.buildings.push(...spec.buildings);
    this.walls.push(...spec.walls);
    this.blocks.push(...this.buildings, ...this.walls.map(({ from, to }) => blockAlong(from, to, WALL_HALF_THICKNESS)));
    if (spec.river) this.runRiver();
    this.layRoads();
    const random = randomFrom(this.spec.seed);
    for (let tries = 0; tries < 9000; tries++) {
      const p = { x: (random() * 2 - 1) * (MAP.halfWidth + 6), z: (random() * 2 - 1) * (MAP.halfDepth + 6) };
      const size = 0.8 + random() * 0.55;
      const pick = random();
      const kind = this.spec.snowy ? (pick < 0.75 ? 2 : 1) : Math.floor(pick * 3); // firs suit the winter maps
      if (this.woodsDepth(p) < 1.03 || this.nearFarm(p) || this.toRiver(p) < RIVER.half + 3 || this.toRoad(p) < ROADSIDE || this.trees.some((t) => distance(t, p) < this.spec.treeSpacing)) continue;
      this.trees.push({ ...p, size, kind });
    }
    for (const tree of this.trees) {
      const keys = new Set([-1, 0, 1].flatMap((dx) => [-1, 0, 1].map((dz) => cellKey(tree.x + dx, tree.z + dz))));
      for (const key of keys) this.trunks.set(key, [...(this.trunks.get(key) ?? []), tree]);
    }
  }

  /** The same ground before anyone fired a cannon at it, for a battle to wreck. */
  fresh(): Ground {
    return Object.assign(Object.create(Ground.prototype) as Ground, this, { walls: [...this.walls], blocks: [...this.blocks], craters: new Map() });
  }
  /** Works out what a cannonball does when it comes down at `p`, having flown from `from`. */
  strike(from: Point, p: Point, size: number): Mark | null {
    // It smashes any wall just in front of where it lands, or just behind.
    const d = distance(from, p) || 1, on = (way: number): Point => ({ x: p.x + ((p.x - from.x) / d) * way, z: p.z + ((p.z - from.z) / d) * way });
    let breach: Point | null = null;
    for (let way = -4; way <= 2 && !breach; way += 0.4) if (this.toWall(on(way)) < 0.35) breach = on(way);
    const soft = this.iceDepth(p) > 1.05 && this.toRiver(p) > RIVER.half + 2 && this.toBuilding(p) > 1 && !this.trees.some((t) => distance(t, p) < 2);
    if (!soft && !breach) return null;
    return { ...p, radius: 1.7 + size * 0.7, depth: soft ? 0.42 + size * 0.2 : 0, breach };
  }
  /** Leaves the mark on this ground. */
  scar(mark: Mark) {
    if (mark.depth) for (const dx of [-1, 0, 1]) for (const dz of [-1, 0, 1]) {
      const key = cellKey(mark.x + dx * CELL, mark.z + dz * CELL);
      this.craters.set(key, [...(this.craters.get(key) ?? []), mark]);
    }
    if (!mark.breach) return;
    const { breach } = mark;
    for (const wall of this.walls.filter(({ from, to }) => distanceToLine(breach, from, to) < BREACH / 2)) {
      const { from, to } = wall, length = distance(from, to), at = ((breach.x - from.x) * (to.x - from.x) + (breach.z - from.z) * (to.z - from.z)) / length;
      const along = (d: number): Point => ({ x: from.x + ((to.x - from.x) * d) / length, z: from.z + ((to.z - from.z) * d) / length });
      const rest: Wall[] = [];
      if (at - BREACH / 2 > 0.6) rest.push({ ...wall, to: along(at - BREACH / 2) });
      if (length - at - BREACH / 2 > 0.6) rest.push({ ...wall, from: along(at + BREACH / 2) });
      this.walls.splice(this.walls.indexOf(wall), 1, ...rest);
    }
    this.blocks.splice(0, Infinity, ...this.buildings, ...this.walls.map(({ from, to }) => blockAlong(from, to, WALL_HALF_THICKNESS)), ...this.deepWater());
  }
  /** How far below the old ground `p` lies. A little earth is thrown up around the rim. */
  craterDepth(p: Point): number {
    let depth = 0;
    for (const c of this.craters.get(cellKey(p.x, p.z)) ?? []) {
      const t = distance(c, p) / c.radius;
      depth += t < 1 ? c.depth * (1 - t * t) - c.depth * 0.25 * t * t : t < 1.5 ? -c.depth * 0.25 * (1 - (t - 1) * 2) : 0;
    }
    return Math.min(DEEPEST, depth);
  }

  private layOut(farm: Farm) {
    const at = (x: number, z: number): Point => ({ x: farm.x + x * Math.cos(farm.turn) + z * Math.sin(farm.turn), z: farm.z - x * Math.sin(farm.turn) + z * Math.cos(farm.turn) });
    const { house, barn } = FARMYARDS[farm.yard ?? 0], look = (farm.look ?? 0) + this.buildings.length;
    this.buildings.push({ ...at(house.x, house.z), halfWidth: house.halfWidth, halfDepth: house.halfDepth, turn: farm.turn, kind: 'house', look }, { ...at(barn.x, barn.z), halfWidth: barn.halfWidth, halfDepth: barn.halfDepth, turn: farm.turn + barn.turn, kind: 'barn', look });
    // A gate in the middle of every side.
    const { halfWidth: w, halfDepth: d, gate } = YARD;
    for (const s of [-1, 1]) for (const [a, b] of [[-1, -gate], [gate, 1]] as const) {
      const along = (end: number, half: number) => (Math.abs(end) === 1 ? end * half : end);
      this.walls.push({ from: at(along(a, w), s * d), to: at(along(b, w), s * d) }, { from: at(s * w, along(a, d)), to: at(s * w, along(b, d)) });
    }
  }
  private nearFarm(p: Point) { return this.spec.farms.some((farm) => distance(farm, p) < FARM_REACH); }

  /** The roads of the map itself, one over a bridge in the middle, and a track to every farm. */
  private layRoads() {
    const { farms, river, roads } = this.spec;
    for (const road of roads) this.pave(road);
    if (river?.crossings.some((c) => c.at === 0 && c.kind === 'bridge')) {
      for (const side of [-1, 1]) this.pave([[0, 0], [side * 14, 0], [side * 34, side * 3], [side * 58, side * -2], [side * 100, 0]].map(([forward, across]) => ({ x: FORWARD.x * forward - FORWARD.z * across, z: FORWARD.z * forward + FORWARD.x * across })));
    }
    farms.forEach((farm) => {
      const at = (x: number, z: number): Point => ({ x: farm.x + x * Math.cos(farm.turn) + z * Math.sin(farm.turn), z: farm.z - x * Math.sin(farm.turn) + z * Math.cos(farm.turn) });
      // A track leaves through the gate that faces away from the middle. A farm in the very middle has one on both sides.
      const central = distance(farm, { x: 0, z: 0 }) < 1;
      const outward = (p: Point) => Math.hypot(p.x, p.z);
      const gates = [at(0, 1), at(0, -1), at(1, 0), at(-1, 0)].sort((a, b) => outward(b) - outward(a));
      const track = (gate: Point) => {
        const dx = gate.x - farm.x, dz = gate.z - farm.z;
        return [0, 14, 30, 55, 120].map((d, k) => ({ x: farm.x + dx * d - dz * [0, 0, 3, 1, -8][k], z: farm.z + dz * d + dx * [0, 0, 3, 1, -8][k] }));
      };
      const isClear = (points: Point[]) => this.spec.buildings.every((b) => points.every((p, k) => k === 0 || distanceToLine(b, points[k - 1], p) > Math.hypot(b.halfWidth, b.halfDepth) + 1.5));
      const tracks = (central ? [at(1, 0), at(-1, 0)] : gates).map(track).filter(isClear);
      for (const points of central ? tracks : tracks.slice(0, 1)) this.pave(points);
    });
  }
  private pave(points: Point[]) { for (let i = 1; i < points.length; i++) this.roads.push({ from: points[i - 1], to: points[i] }); }
  /** How far `p` is from the middle of the nearest road. */
  toRoad(p: Point): number { return this.roads.reduce((best, { from, to }) => Math.min(best, distanceToLine(p, from, to)), Infinity); }

  /** Cuts the river into deep stretches with gaps where it can be crossed. */
  private runRiver() {
    const { bend, crossings } = this.spec.river!;
    const at = (s: number): Point => { const off = bend * Math.sin(s * 0.07); return { x: ACROSS.x * s + FORWARD.x * off, z: ACROSS.z * s + FORWARD.z * off }; };
    const deep = (start: number, end: number) => {
      const pieces = Math.max(1, Math.round((end - start) / 13));
      for (let i = 0; i < pieces; i++) this.reaches.push({ from: at(start + ((end - start) * i) / pieces), to: at(start + ((end - start) * (i + 1)) / pieces), kind: 'deep' });
    };
    let s = -RIVER_END;
    for (const crossing of [...crossings].sort((a, b) => a.at - b.at)) {
      const half = RIVER[crossing.kind] / 2;
      deep(s, crossing.at - half);
      this.reaches.push({ from: at(crossing.at - half), to: at(crossing.at + half), kind: crossing.kind });
      s = crossing.at + half;
    }
    deep(s, RIVER_END);
    this.blocks.push(...this.deepWater());
  }
  private deepWater(): Block[] { return this.reaches.filter((reach) => reach.kind === 'deep').map(({ from, to }) => blockAlong(from, to, RIVER.half)); }
  /** How far `p` is from the middle of the river. */
  toRiver(p: Point): number { return this.reaches.reduce((best, reach) => Math.min(best, distanceToLine(p, reach.from, reach.to)), Infinity); }
  private crossingAt(p: Point, kind: 'bridge' | 'ford', reach: number) { return this.reaches.some((r) => r.kind === kind && distanceToLine(p, r.from, r.to) < reach); }
  /** Ground that slows men down. */
  footing(p: Point): 'ford' | 'marsh' | null {
    if (this.reaches.length && this.crossingAt(p, 'ford', RIVER.half)) return 'ford';
    return this.marshDepth(p) < 1 ? 'marsh' : null;
  }
  /** Below 1 in a marsh. */
  marshDepth(p: Point) { return this.spec.marshes.reduce((best, marsh) => Math.min(best, depthOutside(marsh, p, 0.06)), Infinity); }

  /** How far `p` is from the nearest building, and from the nearest wall. 0 inside. */
  toBuilding(p: Point): number { return this.buildings.reduce((best, b) => Math.min(best, this.toBlock(b, p)), Infinity); }
  toWall(p: Point): number { return this.walls.reduce((best, { from, to }) => Math.min(best, distanceToLine(p, from, to)), Infinity); }
  private toBlock(b: Block, p: Point): number {
    const [across, along] = this.within(b, p);
    return Math.hypot(Math.max(0, Math.abs(across) - b.halfWidth), Math.max(0, Math.abs(along) - b.halfDepth));
  }

  /** `p` as seen from a block: across it and along it. */
  private within(b: Block, p: Point): [number, number] {
    const dx = p.x - b.x, dz = p.z - b.z, cos = Math.cos(b.turn), sin = Math.sin(b.turn);
    return [dx * cos - dz * sin, dx * sin + dz * cos];
  }
  /** Whether the straight way from `a` to `c` touches the block, made larger by `room` on every side. */
  private crosses(b: Block, a: Point, c: Point, room: number): boolean {
    if (distanceToLine(b, a, c) > Math.hypot(b.halfWidth, b.halfDepth) + room * 1.5) return false;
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
  isBlocked(from: Point, to: Point) { return this.buildings.some((b) => this.crosses(b, from, to, 0)); }
  /** The nearest spot to `p` outside every building and wall, and out of deep water. */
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
    }).filter((c) => this.outside(c, room) === c && Math.abs(c.x) < MAP.halfWidth && Math.abs(c.z) < MAP.halfDepth);
    const ways = corners.map((a) => corners.map((c) => (this.isClear(a, c, room) ? distance(a, c) : Infinity)));
    corners.forEach((_, via) => ways.forEach((row) => row.forEach((_, to) => { row[to] = Math.min(row[to], row[via] + ways[via][to]); })));
    const made = { corners, ways };
    this.corners.set(room, made);
    return made;
  }
  /** Works out the ways around everything ahead of time, so the first order of a battle doesn't have to wait for it. */
  chart(rooms: number[]) { for (const room of rooms) this.cornersFor(room); }
  private isClear(a: Point, c: Point, room: number) { return !this.blocks.some((b) => this.crosses(b, a, c, room - 0.05)); }
  /** Where to head first on the way from `from` to `to`: `to` itself, or a corner to turn at if something is in the way. */
  wayAround(from: Point, to: Point, room: number): Point {
    if (this.isClear(from, to, room)) return to;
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
    return this.nearFarm(p) || this.spec.walls.length ? this.walls.filter(({ from, to }) => distanceToLine(p, from, to) < reach) : [];
  }
  /** Whether a man at `p` has a stone wall between him and someone shooting from `from`. */
  isBehindWall(p: Point, from: Point): boolean {
    const side = (a: Point, b: Point, c: Point) => Math.sign((b.x - a.x) * (c.z - a.z) - (b.z - a.z) * (c.x - a.x));
    return this.wallsNear(p, WALL_SHELTER).some((w) => side(w.from, w.to, p) !== side(w.from, w.to, from) && side(p, from, w.from) !== side(p, from, w.to));
  }

  /** Whether even a cannon can get from one army's side to the other's. */
  isPassable(): boolean {
    const start = { x: -MAP.halfWidth * 0.75, z: -MAP.halfDepth * 0.75 }, end = { x: -start.x, z: -start.z };
    return this.isClear(start, end, 1.3) || this.wayAround(start, end, 1.3) !== end;
  }

  /** Below 1 in the clearing, above 1 in the forest around it. */
  forestDepth(p: Point) { return depthOutside(this.spec.clearing, p, 0.05); }
  /** Above 1 anywhere among trees, also in a copse in the open. */
  woodsDepth(p: Point) { return this.spec.copses.reduce((depth, copse) => Math.max(depth, 2 - depthOutside(copse, p, 0.06)), this.forestDepth(p)); }
  inWoods(p: Point) { return this.woodsDepth(p) > 1; }
  /** Below 1 on the ice. Infinite on maps without a lake. */
  iceDepth(p: Point) { return this.spec.ice ? depthOutside(this.spec.ice, p, 0.035) : Infinity; }

  /** How far away a man standing at `p` can be spotted. */
  sightTo(p: Point) { return this.inWoods(p) ? SIGHT_INTO_WOODS : SIGHT_OPEN; }
  /** Extra sight from high ground. It doesn't help to see into the woods. */
  outlook(observer: Point) { return this.rise(observer) * SIGHT_PER_RISE; }
  isSeen(p: Point, observers: Point[], clarity = 1): boolean {
    const sight = this.sightTo(p), open = !this.inWoods(p);
    return observers.some((o) => distance(o, p) <= (sight + (open ? this.outlook(o) : 0)) * clarity);
  }

  /** How high a hill lifts this spot above the plain. This is the height that matters in a fight. */
  rise(p: Point): number {
    let rise = 0;
    for (const hill of this.spec.hills) {
      const dx = p.x - hill.x, dz = p.z - hill.z, cos = Math.cos(hill.turn ?? 0), sin = Math.sin(hill.turn ?? 0);
      const t = Math.hypot((dx * cos - dz * sin) / (hill.stretch ?? 1), dx * sin + dz * cos) / hill.radius;
      if (t < 1) rise += hill.height * (1 - t * t * (3 - 2 * t));
    }
    return rise;
  }

  /** The tree trunk a man at `p` is walking into, if any. */
  trunkAt(p: Point): Tree | undefined {
    return this.trunks.get(cellKey(p.x, p.z))?.find((t) => distance(t, p) < TRUNK_RADIUS + 0.35);
  }

  /** Height a man stands at: the ground, or the deck of a bridge. */
  height(x: number, z: number): number {
    const p = { x, z };
    if (this.reaches.length && this.crossingAt(p, 'bridge', RIVER.half + 1.6)) return BRIDGE_DECK * (1 - smooth((this.toRiver(p) - RIVER.half) / 1.6));
    return this.bed(x, z);
  }
  /** Height of the ground itself, with whatever craters are in it. */
  bed(x: number, z: number): number { return this.lie(x, z) - this.craterDepth({ x, z }); }
  /** The hills and the river's bed, plus gentle bumps that don't change how men fight. */
  private lie(x: number, z: number): number {
    const rolling = Math.sin(x * 0.07 + 1) * Math.cos(z * 0.09) * 1.15 + Math.sin(x * 0.045 - z * 0.06 + 2) * 1.05 + Math.sin(x * 0.17 + z * 0.13) * 0.22;
    const p = { x, z }, rise = this.rise(p);
    if (this.spec.ice) return rise + smooth((this.iceDepth(p) - 0.98) / 0.35) * (1.3 + rolling * this.spec.relief);
    if (!this.reaches.length) return rise + rolling * this.spec.relief;
    // The land flattens out toward the river, which has cut a bed into it.
    const away = this.toRiver(p);
    const ford = this.reaches.reduce((most, r) => (r.kind === 'ford' ? Math.max(most, 1 - smooth((distance(p, midpoint(r.from, r.to)) - RIVER.ford / 2) / 3.5)) : most), 0);
    return (rise + rolling * this.spec.relief) * smooth((away - RIVER.half - 1) / 13) - (1 - smooth(away / (RIVER.half + 2.4))) * (DEEP + (SHALLOW - DEEP) * ford);
  }
}

const grounds = new Map<MapId, Ground>();
let latestRandom: { seed: number; ground: Ground } | null = null;
/** The seed only matters for the random map. */
export function groundOf(id: MapId, seed = 1): Ground {
  if (id === 'random') {
    if (latestRandom?.seed === seed) return latestRandom.ground;
    let ground = new Ground(generate(seed));
    for (let next = seed + 1; !ground.isPassable(); next++) ground = new Ground(generate(next));
    latestRandom = { seed, ground };
    return ground;
  }
  let ground = grounds.get(id);
  if (!ground) grounds.set(id, (ground = new Ground(MAPS[id])));
  return ground;
}
