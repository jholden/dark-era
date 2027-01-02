// The ground men fight on: where it rises, what is in the way, and what can be seen. Shared by the server and the drawing code.
import { Land } from './cover';
import { ACROSS, FORWARD, MAPS, generate, type Building, type Block, type Farm, type MapId, type MapSpec, type Oval, type Wall } from './battlefields';

export interface Point { x: number; z: number }
export interface Tree extends Point { size: number; kind: number }
/** A window of a house, as the house sees it: which wall it is in (front, back, right, left), how far along it, and on which floor. */
export interface Opening { wall: 0 | 1 | 2 | 3; along: number; floor: 0 | 1 | 2 }
/** Where a man stands at a window, and which way he looks out. */
export interface Post extends Point { heading: number; floor: 0 | 1 }
export const FLOOR_HEIGHT = 2.25;
/** A front door: how wide and high it is, how far behind the outside of the wall it hangs, and how far it opens. Its hinge is on the left as one sees it from inside. */
export const DOOR = { half: 0.475, high: 2.1, deep: 0.1, opens: 1.52 };
const AT_WINDOW = 0.42; // how far behind the outside of the wall he stands
/** Something that stands beside a building. Nobody can walk through the ones with a size. */
export interface Prop extends Point { kind: 'woodpile' | 'barrel' | 'well' | 'haystack' | 'cart' | 'loadedCart' | 'graves' | 'stall' | 'fountain' | 'obelisk'; turn: number }
const PROP_SIZE: Partial<Record<Prop['kind'], [halfWidth: number, halfDepth: number]>> = { well: [0.75, 0.75], haystack: [1.15, 1.15], cart: [1.5, 0.6], loadedCart: [1.5, 0.6], stall: [1.3, 0.75], fountain: [1.9, 1.9], obelisk: [1, 1] };
const PALM = 3; // the other kinds are oaks, birches and firs
const FARM_REACH = 14; // from the middle of a farm to its farthest corner
const YARD = { halfWidth: 11, halfDepth: 8, gate: 1.7 };
const WALL_HALF_THICKNESS = 0.3;
const BREACH = 2.6; // how wide a hole a cannonball knocks in a wall
/** A city wall: half its thickness, how many hits close together breach it and how wide the hole is, and the bank of earth behind it that defenders stand on. */
export const RAMPART = { half: 0.95, high: 3.1, hits: 8, spread: 3.5, breach: 5.8, bank: 1.6, step: 3.4, slope: 3.6 };
const CLIFF = { half: 1.5, wide: 5 }; // half the strip nobody can climb, and how far the slope reaches
/** Hollows washed out by the rain: how deep they are, half their width at the top, and how deep a man has to stand to be hidden. */
const HOLLOW = { deep: 1.7, half: 4.2, hides: 0.85, sight: 30, pairs: 2 };
const DEEPEST = 1.5; // however often the same spot is hit
const ROADSIDE = 3.6; // how far trees keep from the middle of a road, so their branches don't hang over it
/** Different ways to arrange a farm. The first looks the same from both ends, so it can stand in the middle of a map. */
const FARMYARDS = [
  { house: { x: -5, z: -3.3, halfWidth: 3.7, halfDepth: 2.3 }, barn: { x: 5, z: 3.2, halfWidth: 3.9, halfDepth: 2.5, turn: 0 } },
  { house: { x: -5.2, z: -3.4, halfWidth: 3.2, halfDepth: 2.2 }, barn: { x: 6.2, z: 0.6, halfWidth: 4.2, halfDepth: 2.3, turn: Math.PI / 2 } },
  { house: { x: 2.6, z: -3.5, halfWidth: 4.8, halfDepth: 2.3 }, barn: { x: -5.6, z: 3.6, halfWidth: 3, halfDepth: 2.1, turn: 0 } },
];

/** The river's size, and how long the gaps for its bridges are. */
/** An earth wall that sappers throw up: how long it is, in how many parts, and how far in front of it they dig the ditch. */
export const BANK = { long: 10, parts: 5, ditch: 1.8 };
/** The great bridge: how wide the walks along its sides are and how high, and how deep the water around it lies and the ground below. */
export const SPAN = { walk: 3.3, kerb: 0.14, water: -5.5, bed: -11 };
export const RIVER = { half: 3.6, bridge: 5.6, timber: 3.6, water: -0.42 }; // `timber` is how wide a bridge that sappers build is
const RIVER_END = 92, DEEP = 2.1, TIMBER_DECK = 0.35;
/** How high a stone bridge rises above the plain, this far from the middle of the river. */
export const archAt = (away: number) => 0.92 * (1 - (away / (RIVER.half + 1.7)) ** 2);
/** A stretch of the river's middle line. */
export interface Reach { from: Point; to: Point; kind: 'deep' | 'bridge'; timber?: boolean }
const smooth = (t: number) => { const k = Math.max(0, Math.min(1, t)); return k * k * (3 - 2 * k); };

export const MAP = { halfWidth: 90, halfDepth: 60 };
const TRUNK_RADIUS = 0.45;
/** How close to a trunk a shot meets the tree or its big branches, and how high up. */
export const TREE = { wide: 1.3, high: 5 };
/** How men stand at a low wall: so far behind the middle of it, and so far from each other. */
const LEANING = { back: 0.97, apart: 0.85 }; // far enough for his hands to stay clear of the stones
export const TREE_CLICK = 1; // the same for a tree
export const WALL_CLICK = 0.9; // how close to a wall one has to point to mean it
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
export interface Mark extends Point { radius: number; depth: number; breach: Point | null; cracked?: Point; raised?: Wall; bridge?: { from: Point; to: Point }; planks?: Point & { sinks: boolean }; felled?: { heading: number }; battered?: boolean } // `cracked`: a hit that a city wall withstood; `raised`: a bank of earth that sappers threw up, with the ditch they dug it from; `bridge`: a stretch of river they bridged; `planks`: a hit on such a bridge; `battered`: a hit on a house with men in it

const CELL = 4;
const cellKey = (x: number, z: number) => Math.floor(x / CELL) * 1000 + Math.floor(z / CELL);

/** Corners men can turn at, and the shortest way from each to every other, for men who need so much room. */
interface Corners { room: number; jumps: boolean; corners: Point[]; ways: number[][] }
const STAKES_HALF = 0.7; // how deep a row of stakes is, half of it
const FENCE_HALF = 0.06; // its thickness
export class Ground {
  readonly reaches: Reach[] = [];
  readonly trees: Tree[] = [];
  readonly buildings: Building[] = [];
  readonly walls: Wall[] = [];
  readonly props: Prop[] = [];
  private readonly hollows: Point[][] = []; // each a line along its bottom
  private readonly roads: Wall[] = []; // only for looks, but no tree stands on one
  private readonly craters = new Map<number, Mark[]>();
  private readonly blocks: Block[] = []; // everything men have to walk around
  private corners = new Map<string, Corners>();
  readonly fences: { from: Point; to: Point }[] = []; // around the fields. Horses jump them, and everyone else has to go around
  private hits: Point[] = []; // on city walls
  breaches: Point[] = []; // in city walls
  private readonly trunks = new Map<number, Tree[]>();

  constructor(readonly spec: MapSpec) {
    for (const farm of spec.farms) this.layOut(farm);
    this.buildings.push(...spec.buildings);
    this.walls.push(...spec.walls);
    if (spec.river) this.runRiver();
    this.layRoads();
    this.washOut();
    const random = randomFrom(this.spec.seed);
    for (let tries = 0; tries < 9000; tries++) {
      const p = { x: (random() * 2 - 1) * (MAP.halfWidth + 6), z: (random() * 2 - 1) * (MAP.halfDepth + 6) };
      const size = 0.8 + random() * 0.55;
      const pick = random();
      const kind = this.spec.desert ? PALM : this.spec.snowy ? (pick < 0.75 ? 2 : 1) : Math.floor(pick * 3); // firs suit the winter maps
      if (this.woodsDepth(p) < 1.03 || this.nearFarm(p) || this.toRiver(p) < RIVER.half + 3 || this.toRoad(p) < ROADSIDE || this.trees.some((t) => distance(t, p) < this.spec.treeSpacing)) continue;
      this.trees.push({ ...p, size, kind });
    }
    for (const tree of this.trees) {
      const keys = new Set([-1, 0, 1].flatMap((dx) => [-1, 0, 1].map((dz) => cellKey(tree.x + dx, tree.z + dz))));
      for (const key of keys) this.trunks.set(key, [...(this.trunks.get(key) ?? []), tree]);
    }
    this.props.push(...(spec.props ?? []));
    if (!spec.desert) { this.furnish(); this.fences.push(...new Land(this).fences()); }
    this.gatherBlocks();
  }
  /** Whether nothing else stands within `room` of this spot. */
  isRoomFor(p: Point, room: number, own?: Building): boolean {
    return this.buildings.every((b) => b === own || distance(b, p) > Math.hypot(b.halfWidth, b.halfDepth) + room) && this.toWall(p) > room && this.toRoad(p) > room + 0.8 && this.toRiver(p) > RIVER.half + room + 2 && !this.trees.some((t) => distance(t, p) < room + 0.8);
  }
  /** Puts woodpiles, barrels, haystacks, carts and wells beside the houses and barns. */
  private furnish() {
    for (const b of this.buildings) {
      const { kind, look, halfWidth: w, halfDepth: d } = b, end = look % 2 ? 1 : -1;
      /** So far along the building and out from it, as the building sees it. */
      const beside = (what: Prop['kind'], across: number, ahead: number, room: number, turn: number) => {
        const p = this.outOf(b, across, ahead);
        if (this.isRoomFor(p, room, b)) this.props.push({ ...p, kind: what, turn: b.turn + turn });
      };
      if (kind === 'house') {
        if (look % 3 !== 1) beside('woodpile', end * (w + 0.42), -d * 0.25, 0.8, 0);
        if (look % 3 !== 0) for (const k of [0, 0.68]) beside('barrel', end * (w * 0.36 + k), d + 0.42, 0.5, 0);
        if (look % 4 === 1 && !this.spec.town) beside('well', -end * (w + 1.5), 0.3, 1, 0.3);
      } else if (kind === 'barn') {
        beside('haystack', end * (w + 1.9), 0.2, 1.5, 0);
        beside(look % 2 ? 'cart' : 'loadedCart', -end * w * 0.55, d + 1.2, 1.3, end > 0 ? 0.12 : Math.PI + 0.12);
      } else if (kind === 'church') for (const side of [-1, 1]) beside('graves', w * 0.3, side * (d + 2.1), 2.2, side > 0 ? Math.PI : 0);
    }
  }
  /** The props too big to walk through, and the stone sides of the bridges, which reach a little way onto the banks. */
  private obstacles(): Block[] {
    const props = this.props.flatMap(({ kind, x, z, turn }) => { const size = PROP_SIZE[kind]; return size ? [{ x, z, turn, halfWidth: size[0], halfDepth: size[1] }] : []; });
    const sides = this.reaches.filter((r) => r.kind === 'bridge' && !r.timber).flatMap(({ from, to }) => {
      const middle = midpoint(from, to), long = distance(from, to), dx = (to.x - from.x) / long, dz = (to.z - from.z) / long, half = RIVER.half + 1.4;
      return [-1, 1].map((side) => { const off = side * (RIVER.bridge / 2 + 0.12), at = (d: number): Point => ({ x: middle.x + dx * off - dz * d, z: middle.z + dz * off + dx * d }); return blockAlong(at(-half), at(half), 0.2); });
    });
    return [...props, ...sides];
  }

  /** The same ground before anyone fired a cannon at it, for a battle to wreck. */
  fresh(): Ground {
    return Object.assign(Object.create(Ground.prototype) as Ground, this, { walls: [...this.walls], blocks: [...this.blocks], reaches: [...this.reaches], trees: [...this.trees], trunks: new Map(this.trunks), craters: new Map(), hits: [], breaches: [] });
  }
  /** Works out what a cannonball does when it comes down at `p`, having flown from `from`. */
  strike(from: Point, p: Point, size: number): Mark | null {
    if (this.spec.siege && this.toRampart(p) < 0.5) {
      const breached = this.hits.filter((hit) => distance(hit, p) < RAMPART.spread).length + 1 >= RAMPART.hits;
      return breached ? { ...p, radius: 3.6, depth: 0.3, breach: { x: p.x, z: p.z } } : { ...p, radius: 0, depth: 0, breach: null, cracked: { x: p.x, z: p.z } };
    }
    const bridge = this.reaches.find((r) => r.timber && distanceToLine(p, r.from, r.to) < RIVER.half + 1 && distance(p, midpoint(r.from, r.to)) < RIVER.half + 1.5);
    if (bridge) {
      const middle = midpoint(bridge.from, bridge.to);
      return { ...p, radius: 0, depth: 0, breach: null, planks: { ...middle, sinks: this.hits.some((hit) => distance(hit, middle) < 0.1) } }; // the second hit brings it down
    }
    // It smashes any wall just in front of where it lands, or just behind.
    const d = distance(from, p) || 1, on = (way: number): Point => ({ x: p.x + ((p.x - from.x) / d) * way, z: p.z + ((p.z - from.z) / d) * way });
    let breach: Point | null = null;
    for (let way = -4; way <= 2 && !breach; way += 0.4) if (this.toWall(on(way)) < 0.35 && !(this.spec.siege && this.toRampart(on(way)) < 0.5)) breach = on(way);
    const soft = !this.spec.span && this.iceDepth(p) > 1.05 && this.toRiver(p) > RIVER.half + 2 && this.toBuilding(p) > 1 && !this.trees.some((t) => distance(t, p) < 2);
    if (!soft && !breach) return null;
    return { ...p, radius: 1.7 + size * 0.7, depth: soft ? 0.42 + size * 0.2 : 0, breach };
  }
  /** Leaves the mark on this ground. */
  scar(mark: Mark) {
    if (mark.depth) for (const dx of [-1, 0, 1]) for (const dz of [-1, 0, 1]) {
      const key = cellKey(mark.x + dx * CELL, mark.z + dz * CELL);
      this.craters.set(key, [...(this.craters.get(key) ?? []), mark]);
    }
    if (mark.cracked) this.hits.push(mark.cracked);
    if (mark.raised) {
      this.walls.push(mark.raised);
      this.dug = true;
      this.chartAgain();
    }
    if (mark.bridge) {
      const { from, to } = mark.bridge, reach = this.reaches.find((r) => r.kind === 'deep' && distanceToLine(midpoint(from, to), r.from, r.to) < 0.1);
      if (reach) this.reaches.splice(this.reaches.indexOf(reach), 1, { ...reach, to: from }, { from, to, kind: 'bridge', timber: true }, { ...reach, from: to });
      this.chartAgain();
    }
    if (mark.planks) {
      const { planks } = mark, bridge = this.reaches.findIndex((r) => r.timber && distance(midpoint(r.from, r.to), planks) < 0.1);
      this.hits = this.hits.filter((hit) => distance(hit, planks) > 0.1);
      if (!planks.sinks) this.hits.push(planks);
      else if (bridge >= 0) { this.reaches[bridge] = { from: this.reaches[bridge].from, to: this.reaches[bridge].to, kind: 'deep' }; this.chartAgain(); }
    }
    const felled = mark.felled && this.trees.findIndex((t) => distance(t, mark) < 0.1);
    if (felled !== undefined && felled >= 0) {
      const [tree] = this.trees.splice(felled, 1);
      for (const [key, trees] of this.trunks) if (trees.includes(tree)) this.trunks.set(key, trees.filter((t) => t !== tree));
    }
    if (!mark.breach) return;
    const { breach } = mark, city = this.spec.siege && this.toRampart(breach) < 0.5, wide = city ? RAMPART.breach : BREACH;
    const ends: Wall[] = []; // what is left on either side of the hole
    if (city) this.breaches.push(breach);
    for (const wall of this.walls.filter(({ from, to }) => distanceToLine(breach, from, to) < (city ? 0.5 : BREACH / 2))) {
      const { from, to } = wall, length = distance(from, to), at = ((breach.x - from.x) * (to.x - from.x) + (breach.z - from.z) * (to.z - from.z)) / length;
      const along = (d: number): Point => ({ x: from.x + ((to.x - from.x) * d) / length, z: from.z + ((to.z - from.z) * d) / length });
      const rest: Wall[] = [];
      if (at - wide / 2 > 0.6) rest.push({ ...wall, to: along(at - wide / 2) });
      if (length - at - wide / 2 > 0.6) rest.push({ ...wall, from: along(at + wide / 2) });
      this.walls.splice(this.walls.indexOf(wall), 1, ...rest);
      ends.push(...rest);
    }
    this.gatherBlocks();
    if (city) this.openWays(ends);
  }
  private gatherBlocks() { this.blocks.splice(0, Infinity, ...(this.spec.rows ?? this.buildings), ...this.wallBlocks(), ...this.cliffs(), ...this.deepWater(), ...this.besideSpan(), ...this.obstacles(), ...this.fences.map(({ from, to }) => ({ ...blockAlong(from, to, FENCE_HALF), low: true }))); }
  /** After the ground has changed so much that the old ways may no longer lead anywhere. They are worked out again when someone needs them. */
  private chartAgain() { this.gatherBlocks(); this.corners = new Map(); }
  private wallBlocks(): Block[] { return this.walls.map(({ from, to, rampart, stakes }) => blockAlong(from, to, rampart ? RAMPART.half : stakes ? STAKES_HALF : WALL_HALF_THICKNESS)); }

  private cliffs(): Block[] { return (this.spec.mountain?.cliffs ?? []).flatMap((line) => line.slice(1).map((to, i) => blockAlong(line[i], to, CLIFF.half))); }
  /** How high the mountain and the ramps up to it lift this spot. */
  private mountainAt(p: Point): number {
    const { height, edge, ramps } = this.spec.mountain!;
    let inside = false, away = Infinity;
    edge.forEach((to, i) => {
      const from = edge[(i || edge.length) - 1];
      if (i) away = Math.min(away, distanceToLine(p, from, to));
      if (from.z > p.z !== to.z > p.z && p.x < from.x + ((to.x - from.x) * (p.z - from.z)) / (to.z - from.z)) inside = !inside;
    });
    let rise = height * (1 - smooth(((inside ? -away : away) + CLIFF.wide / 2) / CLIFF.wide));
    for (const { line, half } of ramps) for (let i = 1; i < line.length; i++) {
      const from = line[i - 1], to = line[i], dx = to.x - from.x, dz = to.z - from.z, t = Math.max(0, Math.min(1, ((p.x - from.x) * dx + (p.z - from.z) * dz) / (dx * dx + dz * dz)));
      const aside = Math.hypot(p.x - from.x - t * dx, p.z - from.z - t * dz);
      rise = Math.max(rise, (from.up + (to.up - from.up) * t) * (1 - smooth((aside - half) / CLIFF.wide)));
    }
    return rise;
  }
  /** Whether `p` is up on the mountaintop. */
  isAtop(p: Point): boolean { return !!this.spec.mountain && this.mountainAt(p) > this.spec.mountain.height * 0.9; }

  // --- A walled city

  /** How far `p` is from what still stands of the city walls. */
  toRampart(p: Point): number { return this.walls.reduce((best, { from, to, rampart }) => (rampart ? Math.min(best, distanceToLine(p, from, to)) : best), Infinity); }
  /** The nearest stretch of the city's old wall line, and whether `p` is on the inside of it. */
  private ringAt(p: Point): { from: Point; to: Point; away: number; inside: boolean } {
    const { ring, heart } = this.spec.siege!;
    let best = 0, away = Infinity;
    for (let i = 1; i < ring.length; i++) { const d = distanceToLine(p, ring[i - 1], ring[i]); if (d < away) { away = d; best = i; } }
    const from = ring[best - 1], to = ring[best], side = (q: Point) => (to.x - from.x) * (q.z - from.z) - (to.z - from.z) * (q.x - from.x);
    return { from, to, away, inside: side(p) * side(heart) > 0 };
  }
  isInCity(p: Point): boolean { return !!this.spec.siege && this.ringAt(p).inside; }
  /** Whether a man at `p` stands on the bank behind a city wall, high enough to shoot over it. */
  isOnWall(p: Point): boolean { return !!this.spec.siege && this.toRampart(p) < RAMPART.step && this.ringAt(p).inside; }
  /** A place on that bank near `p`, `back` meters from the middle of the wall, and the way out over it. */
  onWall(p: Point, back: number): Point & { heading: number } {
    const { from, to } = this.ringAt(p), length = distance(from, to), along = { x: (to.x - from.x) / length, z: (to.z - from.z) / length };
    const t = Math.max(0, Math.min(length, (p.x - from.x) * along.x + (p.z - from.z) * along.z)), { heart } = this.spec.siege!;
    const inward = (heart.x - from.x) * -along.z + (heart.z - from.z) * along.x > 0 ? { x: -along.z, z: along.x } : { x: along.z, z: -along.x };
    return { x: from.x + along.x * t + inward.x * back, z: from.z + along.z * t + inward.z * back, heading: Math.atan2(-inward.x, -inward.z) };
  }
  /** Whether a city wall stands between two points. */
  isWalledOff(a: Point, b: Point): boolean { return !!this.spec.siege && this.wallHit(a, b) !== null; }
  /** Where the straight way from `a` to `b` first meets a city wall. */
  wallHit(a: Point, b: Point): Point | null {
    let first = Infinity;
    const dx = b.x - a.x, dz = b.z - a.z;
    for (const { from, to, rampart } of this.walls) {
      if (!rampart) continue;
      const ex = to.x - from.x, ez = to.z - from.z, cross = dx * ez - dz * ex;
      if (Math.abs(cross) < 1e-9) continue;
      const t = ((from.x - a.x) * ez - (from.z - a.z) * ex) / cross, u = ((from.x - a.x) * dz - (from.z - a.z) * dx) / cross;
      if (t >= 0 && t <= 1 && u >= 0 && u <= 1) first = Math.min(first, t);
    }
    return first === Infinity ? null : { x: a.x + dx * first, z: a.z + dz * first };
  }
  /** The bank behind the walls, which leaves the gate free and falls away where they are breached. */
  private bank(p: Point): number {
    const { away, inside } = this.ringAt(p);
    if (!inside || away > RAMPART.step + RAMPART.slope) return 0;
    const gaps = this.breaches.reduce((room, breach) => Math.min(room, smooth((distance(breach, p) - 3) / 2)), smooth((distance(this.spec.uneven!.gate, p) - 5.5) / 3));
    return RAMPART.bank * (1 - smooth((away - RAMPART.step + 0.6) / RAMPART.slope)) * gaps;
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
  /** The farm whose yard, walls included, this is in. `wider` may be below zero for the ground well within. */
  yardAt(p: Point, wider = 0.8): Farm | null {
    return this.spec.farms.find(({ x, z, turn }) => {
      const dx = p.x - x, dz = p.z - z;
      return Math.abs(dx * Math.cos(turn) - dz * Math.sin(turn)) < YARD.halfWidth + wider && Math.abs(dx * Math.sin(turn) + dz * Math.cos(turn)) < YARD.halfDepth + wider;
    }) ?? null;
  }
  private nearFarm(p: Point) { return this.spec.farms.some((farm) => distance(farm, p) < FARM_REACH); }

  /** Finds room for a few hollows on open, level ground. Each has a twin on the other side of the map, so they favor nobody. */
  private washOut() {
    const { spec } = this, random = randomFrom(spec.seed + 77);
    const isFree = (p: Point) => Math.abs(p.x) < MAP.halfWidth - 6 && Math.abs(p.z) < MAP.halfDepth - 6 && Math.hypot(p.x, p.z) > 9 && this.woodsDepth(p) < 0.95 && this.toBuilding(p) > 5.5 && this.toWall(p) > 5 && this.toRoad(p) > 5
      && this.toRiver(p) > RIVER.half + 9 && this.iceDepth(p) > 1.3 && this.marshDepth(p) > 1.3 && this.rise(p) < 2.2 && !this.isInCity(p) && (!spec.mountain || this.mountainAt(p) < 0.05) && this.hollowDepth(p) === 0;
    for (let tries = 0, found = 0; tries < 400 && found < HOLLOW.pairs; tries++) {
      const line: Point[] = [{ x: (random() * 2 - 1) * MAP.halfWidth, z: (random() * 2 - 1) * MAP.halfDepth }], steps = 3 + Math.floor(random() * 2);
      let turn = random() * Math.PI * 2;
      for (let i = 0; i < steps; i++, turn += (random() - 0.5) * 1.3) line.push({ x: line[i].x + Math.sin(turn) * 5.5, z: line[i].z + Math.cos(turn) * 5.5 });
      const twin = line.map(({ x, z }) => ({ x: -x, z: -z }));
      if (![...line, ...twin].every(isFree)) continue;
      this.hollows.push(line, twin);
      found++;
    }
  }
  /** How far a hollow lies below the ground around it. It runs out at both ends and its sides are a little ragged. */
  hollowDepth(p: Point): number {
    let deepest = 0;
    for (const line of this.hollows) {
      if (distance(line[0], p) > 30) continue;
      let away = Infinity;
      for (let i = 1; i < line.length; i++) away = Math.min(away, distanceToLine(p, line[i - 1], line[i]));
      const ends = Math.min(distance(p, line[0]), distance(p, line[line.length - 1])), ragged = 1 + 0.14 * Math.cos(p.x * 0.9) * Math.cos(p.z * 0.8);
      deepest = Math.max(deepest, HOLLOW.deep * (1 - smooth(away / (HOLLOW.half * ragged))) * (0.45 + 0.55 * smooth(ends / 5)));
    }
    return deepest;
  }
  /** Whether a man at `p` stands low enough in a hollow to be hard to see and to hit. */
  isInHollow(p: Point): boolean { return this.hollowDepth(p) > HOLLOW.hides; }

  /** The roads of the map itself, one over a bridge in the middle, and a track to every farm. */
  private layRoads() {
    const { farms, river, roads } = this.spec;
    for (const road of roads) this.pave(road);
    if (river?.bridges.includes(0)) {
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
  /** Lays a road through these places. One that comes to a stone bridge runs straight over it. */
  private pave(through: Point[]) {
    const points = through.flatMap((p, i) => {
      const bridge = this.reaches.find((r) => r.kind === 'bridge' && distance(midpoint(r.from, r.to), p) < 8);
      if (!bridge) return [p];
      const middle = midpoint(bridge.from, bridge.to), long = distance(bridge.from, bridge.to), over = { x: -(bridge.to.z - bridge.from.z) / long, z: (bridge.to.x - bridge.from.x) / long };
      const toward = (q: Point | undefined) => { if (!q) return []; const side = (q.x - middle.x) * over.x + (q.z - middle.z) * over.z > 0 ? 1 : -1; return [{ x: middle.x + over.x * side * 9, z: middle.z + over.z * side * 9 }]; };
      return [...toward(through[i - 1]), middle, ...toward(through[i + 1])];
    });
    for (let i = 1; i < points.length; i++) this.roads.push({ from: points[i - 1], to: points[i] });
  }
  /** How far `p` is from the middle of the nearest road. */
  toRoad(p: Point): number { return this.roads.reduce((best, { from, to }) => Math.min(best, distanceToLine(p, from, to)), Infinity); }

  /** Cuts the river into deep stretches with gaps for the bridges. */
  private runRiver() {
    const { bend, bridges } = this.spec.river!;
    const at = (s: number): Point => { const off = bend * Math.sin(s * 0.07); return { x: ACROSS.x * s + FORWARD.x * off, z: ACROSS.z * s + FORWARD.z * off }; };
    const deep = (start: number, end: number) => {
      const pieces = Math.max(1, Math.round((end - start) / 13));
      for (let i = 0; i < pieces; i++) this.reaches.push({ from: at(start + ((end - start) * i) / pieces), to: at(start + ((end - start) * (i + 1)) / pieces), kind: 'deep' });
    };
    let s = -RIVER_END;
    for (const middle of [...bridges].sort((a, b) => a - b)) {
      const half = RIVER.bridge / 2;
      deep(s, middle - half);
      this.reaches.push({ from: at(middle - half), to: at(middle + half), kind: 'bridge' });
      s = middle + half;
    }
    deep(s, RIVER_END);
  }
  private deepWater(): Block[] { return this.reaches.filter((reach) => reach.kind === 'deep').map(({ from, to }) => blockAlong(from, to, RIVER.half)); }
  /** The water on both sides of the great bridge. */
  private besideSpan(): Block[] {
    const { span } = this.spec;
    if (!span) return [];
    const OUT = 120, END = 180, turn = Math.atan2(-ACROSS.z, ACROSS.x), water = (half: number, from: number, to: number) => [-1, 1].map((side): Block => { const a = (side * (half + OUT)) / 2, f = (from + to) / 2; return { x: ACROSS.x * a + FORWARD.x * f, z: ACROSS.z * a + FORWARD.z * f, halfWidth: (OUT - half) / 2, halfDepth: (to - from) / 2, turn }; });
    const { half, wider, middle } = span, wall = 0.7; // from the inside of the wall, so nobody gets behind it
    return [...water(half - wall, middle - wall, END), ...water(wider - wall, wall - middle, middle - wall), ...water(half - wall, -END, wall - middle)];
  }
  /** How far `p` is beyond the edge of the great bridge, below 0 on it. */
  overWater({ x, z }: Point): number {
    const { span } = this.spec;
    return span ? Math.abs(x * ACROSS.x + z * ACROSS.z) - (Math.abs(x * FORWARD.x + z * FORWARD.z) < span.middle ? span.wider : span.half) : -Infinity;
  }
  /** How far `p` is from the middle of the river. */
  toRiver(p: Point): number { return this.reaches.reduce((best, reach) => Math.min(best, distanceToLine(p, reach.from, reach.to)), Infinity); }
  /** Ground that slows men down. */
  footing(p: Point): 'marsh' | null { return this.marshDepth(p) < 1 ? 'marsh' : null; }
  /** Below 1 in a marsh. */
  marshDepth(p: Point) { return this.spec.marshes.reduce((best, marsh) => Math.min(best, depthOutside(marsh, p, 0.06)), Infinity); }

  /** How far `p` is from the nearest building, and from the nearest wall. 0 inside. */
  toBuilding(p: Point): number { return this.buildings.reduce((best, b) => Math.min(best, this.toBlock(b, p)), Infinity); }
  toWall(p: Point): number { return this.walls.reduce((best, { from, to }) => Math.min(best, distanceToLine(p, from, to)), Infinity); }
  private toBlock(b: Block, p: Point): number {
    const [across, along] = this.within(b, p);
    return Math.hypot(Math.max(0, Math.abs(across) - b.halfWidth), Math.max(0, Math.abs(along) - b.halfDepth));
  }

  /** The nearest house that men can go into within `reach` of `p`. The tall ones of the city stay shut. */
  houseNear(p: Point, reach: number): number | null {
    let best: number | null = null, nearest = reach;
    this.buildings.forEach((b, i) => { const away = this.toBlock(b, p); if (b.kind === 'house' && b.storeys !== 3 && away <= nearest) { nearest = away; best = i; } });
    return best;
  }
  openingsOf({ halfWidth: w, look, storeys, blind }: Building): Opening[] {
    const floors = ([0, 1, 2] as const).slice(0, storeys ?? (look % 3 === 1 && !this.spec.desert ? 2 : 1));
    return floors.flatMap((floor) => [...([0, 1] as const).flatMap((wall) => [-w * 0.66, w * 0.66, ...(floor ? [0] : [])].map((along) => ({ wall, along, floor }))), ...([2, 3] as const).filter((wall) => !blind?.includes(wall)).map((wall) => ({ wall, along: 0, floor }))]);
  }
  /** Where men can shoot from in a house, one for each of its windows. Nobody goes up to a third floor. */
  postsIn(b: Building): Post[] {
    return this.openingsOf(b).flatMap(({ wall, along, floor }): Post[] => {
      if (floor === 2) return [];
      const d = b.halfDepth - AT_WINDOW, w = b.halfWidth - AT_WINDOW, [across, ahead] = [[along, d], [along, -d], [w, along], [-w, along]][wall];
      return [{ ...this.outOf(b, across, ahead), heading: b.turn + [0, Math.PI, Math.PI / 2, -Math.PI / 2][wall], floor }];
    });
  }
  /** Just outside the front door. */
  doorOf(b: Building): Point { return this.atDoor(b, 0.9); }
  /** So far outside the front door, or inside if below 0, and so far to its right. */
  atDoor(b: Building, ahead: number, aside = 0): Point { return this.outOf(b, aside, b.halfDepth + ahead); }
  /** Somewhere in the middle of a house, out of sight. */
  roomIn(b: Building, share: number): Point { return this.outOf(b, (share * 2 - 1) * Math.max(0.2, b.halfWidth - 1.6), 0); }
  toHouse(house: number, p: Point): number { return this.toBlock(this.buildings[house], p); }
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
  /** Whether a building stops a shot, unless one of the two is inside it, or a city wall, unless one of the two stands on its bank. */
  isBlocked(from: Point, to: Point) {
    return this.buildings.some((b) => this.crosses(b, from, to, 0) && !(b.kind === 'tower' && (this.isOnWall(from) || this.isOnWall(to))) && this.toBlock(b, from) > 0 && this.toBlock(b, to) > 0) || (this.isWalledOff(from, to) && !this.isOnWall(from) && !this.isOnWall(to));
  }
  /** The nearest spot to `p` outside every building and wall, and out of deep water. A rider `jumps` fences, so they don't count for him. */
  outside(p: Point, room: number, jumps = false, again = !!this.spec.span): Point {
    for (const b of this.blocks) {
      if (jumps && b.low) continue;
      const [across, along] = this.within(b, p), w = b.halfWidth + room, d = b.halfDepth + room;
      if (Math.abs(across) >= w || Math.abs(along) >= d) continue;
      const sideways = w - Math.abs(across) < d - Math.abs(along);
      const out = this.outOf(b, sideways ? (across < 0 ? -w : w) : across, sideways ? along : along < 0 ? -d : d);
      return again ? this.outside(out, room, jumps, false) : out; // in a corner of the great bridge the way out of one block leads into the next
    }
    return p;
  }
  private outOf(b: Block, across: number, along: number): Point {
    const cos = Math.cos(b.turn), sin = Math.sin(b.turn);
    return { x: b.x + across * cos + along * sin, z: b.z - across * sin + along * cos };
  }
  private cornersOf(blocks: Block[], room: number, jumps: boolean): Point[] {
    return blocks.flatMap((b) => {
      const w = b.halfWidth + room + 0.1, d = b.halfDepth + room + 0.1;
      return [[-w, -d], [w, -d], [w, d], [-w, d]].map(([across, along]) => this.outOf(b, across, along));
    }).filter((c) => this.outside(c, room, jumps) === c && Math.abs(c.x) < MAP.halfWidth && Math.abs(c.z) < MAP.halfDepth);
  }
  /** Corners a man can turn at, keeping `room` from every building and wall, with the shortest way from each to every other. */
  private cornersFor(room: number, jumps: boolean): Corners {
    const key = `${room} ${jumps}`, known = this.corners.get(key);
    if (known) return known;
    const corners = this.cornersOf(jumps ? this.blocks.filter((b) => !b.low) : this.blocks, room, jumps);
    const ways = corners.map((a) => corners.map((c) => (this.isClear(a, c, room, jumps) ? distance(a, c) : Infinity)));
    corners.forEach((_, via) => ways.forEach((row) => row.forEach((_, to) => { row[to] = Math.min(row[to], row[via] + ways[via][to]); })));
    const made = { room, jumps, corners, ways };
    this.corners.set(key, made);
    return made;
  }
  /** Adds the corners beside a new hole in a city wall to the ways already known, which is much quicker than starting over. */
  private openWays(ends: Wall[]) {
    const known = [...this.corners];
    this.corners = new Map(); // the old ones belong to every battle on this map
    for (const [key, { room, jumps, corners, ways }] of known) {
      const fresh = this.cornersOf(ends.map(({ from, to }) => blockAlong(from, to, RAMPART.half)), room, jumps).filter((c) => corners.every((old) => distance(old, c) > 0.05));
      const all = [...corners, ...fresh], old = corners.length, direct = fresh.map((c) => all.map((other) => (this.isClear(c, other, room, jumps) ? distance(c, other) : Infinity)));
      const reach = direct.map((row) => all.map((_, to) => { let best = row[to]; if (to < old) for (let via = 0; via < old; via++) best = Math.min(best, row[via] + ways[via][to]); return best; }));
      const table = all.map((_, i) => all.map((_, k) => (i < old && k < old ? ways[i][k] : i >= old ? reach[i - old][k] : reach[k - old][i])));
      for (let via = old; via < all.length; via++) for (const row of table) for (let to = 0; to < all.length; to++) row[to] = Math.min(row[to], row[via] + table[via][to]);
      this.corners.set(key, { room, jumps, corners: all, ways: table });
    }
  }
  /** Works out the ways around everything ahead of time, so the first order of a battle doesn't have to wait for it. */
  chart(kinds: [room: number, jumps: boolean][]) { for (const [room, jumps] of kinds) this.cornersFor(room, jumps); }
  /** How far ahead of a rider a fence crosses his way, below 0 once he is over it, or null if there is none within `reach`. */
  fenceAhead(p: Point, heading: number, reach: number): number | null {
    const vx = Math.sin(heading), vz = Math.cos(heading);
    let nearest: number | null = null;
    for (const { from, to } of this.fences) {
      if (distanceToLine(p, from, to) > reach) continue;
      const dx = to.x - from.x, dz = to.z - from.z, long = Math.hypot(dx, dz), across = (vz * dx - vx * dz) / long;
      if (Math.abs(across) < 0.35) continue; // he rides along it
      const ahead = ((from.z - p.z) * dx - (from.x - p.x) * dz) / long / across, t = ((p.x + vx * ahead - from.x) * dx + (p.z + vz * ahead - from.z) * dz) / (long * long);
      if (t > -0.02 && t < 1.02 && Math.abs(ahead) < Math.min(reach, Math.abs(nearest ?? reach))) nearest = ahead;
    }
    return nearest;
  }
  isClear(a: Point, c: Point, room: number, jumps = false) { return !this.blocks.some((b) => !(jumps && b.low) && this.crosses(b, a, c, room - 0.05)); }
  /** Where to head first on the way from `from` to `to`: `to` itself, or a corner to turn at if something is in the way. */
  wayAround(from: Point, to: Point, room: number, jumps = false): Point {
    if (this.isClear(from, to, room, jumps)) return to;
    const { corners, ways } = this.cornersFor(room, jumps);
    const last = corners.map((c) => (this.isClear(c, to, room, jumps) ? distance(c, to) : Infinity));
    let best = to, shortest = Infinity;
    corners.forEach((c, i) => {
      const first = distance(from, c);
      if (first < 0.15 || !this.isClear(from, c, room, jumps)) return; // he has already reached this one
      const length = first + Math.min(...ways[i].map((way, k) => way + last[k]));
      if (length < shortest) { shortest = length; best = c; }
    });
    return best;
  }
  private dug = false; // sappers threw up an earth wall, which can be far from any farm
  /** Walls within `reach` of `p`. */
  wallsNear(p: Point, reach: number): Wall[] {
    return this.nearFarm(p) || this.spec.walls.length || this.dug ? this.walls.filter(({ from, to, stakes }) => !stakes && distanceToLine(p, from, to) < reach) : [];
  }
  /** Walls one can shoot over, within `reach` of `p`. */
  lowWalls(p: Point, reach: number): Wall[] { return this.walls.filter((w) => !w.rampart && !w.stakes && distanceToLine(p, w.from, w.to) < reach); }
  /** Places for men to lean on the low walls within `reach` of `p`, on the side away from `enemy`. City walls have a bank to stand on instead. The wall at `p` will do whichever way it runs. */
  wallPlaces(p: Point, reach: number, threat: Point, inside: boolean | null = null): (Point & { heading: number })[] {
    const farm = inside === null ? null : this.yardAt(p);
    return this.lowWalls(p, reach).flatMap(({ from, to, earth }) => {
      // Around a farmyard they face out if they are inside, and in if they are outside, wherever the enemy is.
      const yard = farm && this.yardAt(midpoint(from, to)) === farm, enemy = !yard ? threat : inside ? { x: from.x + to.x - farm.x, z: from.z + to.z - farm.z } : farm;
      const length = distance(from, to), along = { x: (to.x - from.x) / length, z: (to.z - from.z) / length }, beyond = (enemy.x - from.x) * -along.z + (enemy.z - from.z) * along.x > 0 ? 1 : -1;
      const out = { x: -along.z * beyond, z: along.x * beyond }, off = distance(enemy, from) || 1;
      if (!yard && ((enemy.x - from.x) * out.x + (enemy.z - from.z) * out.z) / off < 0.4 && distanceToLine(p, from, to) > 1.5) return []; // it runs toward him, and hides nobody
      // The parts of an earth wall join up, so nobody has to keep clear of their ends.
      const room = Math.floor((length - (earth ? 0 : 0.4)) / LEANING.apart);
      return Array.from({ length: room }, (_, i) => {
        const t = earth ? ((i + 0.5) * length) / room : 0.4 + (i + 0.5) * LEANING.apart;
        return { x: from.x + along.x * t - out.x * LEANING.back, z: from.z + along.z * t - out.z * LEANING.back, heading: Math.atan2(out.x, out.z) };
      });
    }).filter((spot) => distance(spot, p) < reach && !this.trunkAt(spot) && distance(this.outside(spot, 0.48), spot) < 0.05);
  }
  /** The earth wall sappers would throw up at `p`, facing `heading`, part by part, and whether each part fits. */
  bankSite(p: Point, heading: number): { from: Point; to: Point; ditch: Point; fits: boolean }[] {
    const place = (ahead: number, aside: number): Point => ({ x: p.x + Math.sin(heading) * ahead + Math.cos(heading) * aside, z: p.z + Math.cos(heading) * ahead - Math.sin(heading) * aside }), long = BANK.long / BANK.parts;
    return Array.from({ length: BANK.parts }, (_, i) => {
      const left = -BANK.long / 2 + i * long, from = place(0, left), to = place(0, left + long), near = place(BANK.ditch, left), far = place(BANK.ditch, left + long);
      return { from, to, ditch: midpoint(near, far), fits: this.canRaise(from, to) && this.canRaise(near, far) };
    });
  }
  /** Whether sappers can throw up a bank of earth from one point to the other. */
  private canRaise(from: Point, to: Point): boolean {
    return [0, 0.25, 0.5, 0.75, 1].every((t) => {
      const p = { x: from.x + (to.x - from.x) * t, z: from.z + (to.z - from.z) * t };
      return Math.abs(p.x) < MAP.halfWidth - 1 && Math.abs(p.z) < MAP.halfDepth - 1 && this.toBuilding(p) > 1.3 && this.toWall(p) > 0.75 && this.overWater(p) < -1 && this.toRiver(p) > RIVER.half + 1 && this.iceDepth(p) > 1.05 && !this.trees.some((tree) => distance(tree, p) < 1);
    });
  }
  /** Where sappers would bridge the deep water at `p`: the stretch of river, and the place to work from on the bank where the `men` are. */
  bridgeSite(p: Point, men: Point, reach = RIVER.half): { from: Point; to: Point; bank: Point } | null {
    let best: { from: Point; to: Point; bank: Point } | null = null, nearest = reach;
    for (const { from, to } of this.reaches.filter(({ kind }) => kind === 'deep')) {
      const length = distance(from, to), room = RIVER.timber / 2 + 1, dx = (to.x - from.x) / length, dz = (to.z - from.z) / length;
      if (length < room * 2) continue;
      const along = Math.max(room, Math.min(length - room, (p.x - from.x) * dx + (p.z - from.z) * dz)), at = (d: number): Point => ({ x: from.x + dx * d, z: from.z + dz * d }), middle = at(along), away = distance(middle, p);
      if (away >= nearest || Math.abs(middle.x) > MAP.halfWidth - 4 || Math.abs(middle.z) > MAP.halfDepth - 4) continue;
      const side = (men.x - middle.x) * -dz + (men.z - middle.z) * dx > 0 ? 1 : -1, off = side * (RIVER.half + 1);
      nearest = away;
      best = { from: at(along - RIVER.timber / 2), to: at(along + RIVER.timber / 2), bank: { x: middle.x - dz * off, z: middle.z + dx * off } };
    }
    return best;
  }
  /** The nearest spot on any wall within `reach`, city walls included. */
  nearestWall(p: Point, reach: number): (Point & { rampart: boolean; stakes: boolean }) | null {
    let best: (Point & { rampart: boolean; stakes: boolean }) | null = null, nearest = reach;
    for (const { from, to, rampart, stakes } of this.walls) {
      const dx = to.x - from.x, dz = to.z - from.z, t = Math.max(0.1, Math.min(0.9, ((p.x - from.x) * dx + (p.z - from.z) * dz) / (dx * dx + dz * dz))), at = { x: from.x + dx * t, z: from.z + dz * t }, away = distance(at, p);
      if (away < nearest) { nearest = away; best = { ...at, rampart: !!rampart, stakes: !!stakes }; }
    }
    return best;
  }
  /** Whether a man here stands close enough to a low wall, and faces it, to rest his musket on top. */
  isLeaning(p: Point, heading: number): boolean {
    return this.wallsNear(p, LEANING.back + 0.3).some(({ from, to, rampart }) => {
      if (rampart) return false;
      const length = distance(from, to), nx = -(to.z - from.z) / length, nz = (to.x - from.x) / length, side = (p.x - from.x) * nx + (p.z - from.z) * nz > 0 ? -1 : 1;
      return (Math.sin(heading) * nx + Math.cos(heading) * nz) * side > 0.5;
    });
  }
  /** Whether a man at `p` has a stone wall between him and someone shooting from `from`. */
  isBehindWall(p: Point, from: Point): boolean {
    const side = (a: Point, b: Point, c: Point) => Math.sign((b.x - a.x) * (c.z - a.z) - (b.z - a.z) * (c.x - a.x));
    return this.wallsNear(p, WALL_SHELTER).some((w) => side(w.from, w.to, p) !== side(w.from, w.to, from) && side(p, from, w.from) !== side(p, from, w.to));
  }

  /** Whether even a cannon can get from one army's side to the other's. */
  isPassable(): boolean {
    const start = { x: -MAP.halfWidth * 0.75, z: -MAP.halfDepth * 0.75 }, end = { x: -start.x, z: -start.z };
    return this.isClear(start, end, 1.3, true) || this.wayAround(start, end, 1.3, true) !== end;
  }

  /** Below 1 in the clearing, above 1 in the forest around it. */
  forestDepth(p: Point) { return depthOutside(this.spec.clearing, p, 0.05); }
  /** Above 1 anywhere among trees, also in a copse in the open. */
  woodsDepth(p: Point) { return this.spec.copses.reduce((depth, copse) => Math.max(depth, 2 - depthOutside(copse, p, 0.06)), this.forestDepth(p)); }
  inWoods(p: Point) { return this.woodsDepth(p) > 1; }
  /** Below 1 on the ice. Infinite on maps without a lake. */
  iceDepth(p: Point) { return this.spec.ice ? depthOutside(this.spec.ice, p, 0.035) : Infinity; }

  /** How far away a man standing at `p` can be spotted. */
  sightTo(p: Point) { return this.inWoods(p) ? SIGHT_INTO_WOODS : this.isInHollow(p) ? HOLLOW.sight : SIGHT_OPEN; }
  /** Extra sight from high ground. It doesn't help to see into the woods. */
  outlook(observer: Point) { return this.rise(observer) * SIGHT_PER_RISE; }
  isSeen(p: Point, observers: Point[], clarity = 1): boolean {
    const sight = this.sightTo(p), open = !this.inWoods(p);
    const high = this.isOnWall(p);
    return observers.some((o) => {
      const away = distance(o, p), reach = (sight + (open ? this.outlook(o) : 0)) * clarity;
      return away <= reach && (!this.spec.siege || high || !this.isWalledOff(o, p) || this.isOnWall(o));
    });
  }

  /** How high a hill lifts this spot above the plain. This is the height that matters in a fight. */
  rise(p: Point): number {
    let rise = this.spec.siege ? this.bank(p) : this.spec.mountain ? this.mountainAt(p) : 0;
    for (const hill of this.spec.hills) {
      const dx = p.x - hill.x, dz = p.z - hill.z, cos = Math.cos(hill.turn ?? 0), sin = Math.sin(hill.turn ?? 0);
      // Spurs and gullies make no two sides alike. A hill's twin has the same ones, seen from the other army, and a hill in the middle looks the same to both.
      const middle = Math.abs(hill.x) + Math.abs(hill.z) < 1, flip = hill.turn === undefined && !middle && hill.x + hill.z * 0.618 < 0 ? -1 : 1, own = middle ? 0 : hill.radius + this.spec.seed % 7;
      const u = (flip * (dx * cos - dz * sin)) / (hill.stretch ?? 1), v = flip * (dx * sin + dz * cos), away = Math.hypot(u, v) / hill.radius;
      if (away > 1.35) continue;
      const a = Math.atan2(v, u), odd = middle ? 0 : 1;
      const spurs = 0.1 * Math.cos(2 * a + own + 1) + 0.05 * Math.cos(4 * a + own * 2) + 0.04 * Math.cos(8 * a + own) + odd * (0.08 * Math.cos(3 * a + own * 3) + 0.06 * Math.cos(5 * a + own));
      const t = away / (1 + spurs * smooth(away * 1.6));
      if (t < 1) rise += hill.height * (1 - t * t * (3 - 2 * t)) * (1 + 0.1 * Math.cos(u * 0.42 + own) * Math.cos(v * 0.5 + own));
    }
    return rise;
  }

  /** The trees in the way of a flat shot, nearest first. From high ground it can pass over them. */
  treesBetween(from: Point, to: Point): Tree[] {
    const long = distance(from, to) || 1, start = this.height(from.x, from.z), end = this.height(to.x, to.z);
    return this.trees.filter((t) => distanceToLine(t, from, to) < TREE.wide && start + ((end - start) * distance(from, t)) / long < this.height(t.x, t.z) + TREE.high).sort((a, b) => distance(a, from) - distance(b, from));
  }
  /** The nearest tree within `reach` of `p` that men can get at. */
  treeNear(p: Point, reach: number, spared: (tree: Tree) => boolean = () => false): Tree | null {
    return this.trees.filter((t) => distance(t, p) < reach && Math.abs(t.x) < MAP.halfWidth - 1.5 && Math.abs(t.z) < MAP.halfDepth - 1.5 && !spared(t)).sort((a, b) => distance(a, p) - distance(b, p))[0] ?? null;
  }
  /** The tree trunk a man at `p` is walking into, if any. */
  trunkAt(p: Point): Tree | undefined {
    return this.trunks.get(cellKey(p.x, p.z))?.find((t) => distance(t, p) < TRUNK_RADIUS + 0.35);
  }

  /** Height a man stands at: the ground, or the deck of a bridge. */
  height(x: number, z: number): number {
    const p = { x, z };
    const bridge = this.reaches.find((r) => r.kind === 'bridge' && distanceToLine(p, r.from, r.to) < RIVER.half + 1.7);
    if (bridge) {
      const away = distanceToLine(p, bridge.from, bridge.to);
      return bridge.timber ? TIMBER_DECK * (1 - smooth((away - RIVER.half) / 1.6)) : away > RIVER.half ? Math.max(archAt(away), this.bed(x, z)) : archAt(away);
    }
    if (this.spec.span) { const over = this.overWater(p); return over > 0.7 ? SPAN.bed : over > -SPAN.walk ? SPAN.kerb : 0; }
    return this.bed(x, z);
  }
  /** Height of the ground itself, with whatever craters are in it. */
  bed(x: number, z: number): number { return this.lie(x, z) - this.hollowDepth({ x, z }) - this.craterDepth({ x, z }); }
  /** The hills and the river's bed, plus gentle bumps that don't change how men fight. */
  private lie(x: number, z: number): number {
    const rolling = Math.sin(x * 0.07 + 1) * Math.cos(z * 0.09) * 1.15 + Math.sin(x * 0.045 - z * 0.06 + 2) * 1.05 + Math.sin(x * 0.17 + z * 0.13) * 0.22
      + Math.sin(x * 0.31 + Math.sin(z * 0.19) * 1.6) * Math.sin(z * 0.27 + Math.sin(x * 0.13) * 1.8) * 0.3 + Math.sin(x * 0.74 + z * 0.35) * Math.sin(z * 0.66 - x * 0.28 + 1) * 0.09;
    const p = { x, z }, rise = this.rise(p);
    if (this.spec.span) return this.overWater(p) > -2 ? SPAN.bed : 0; // the edge itself is under the walks
    if (this.spec.ice) return rise + smooth((this.iceDepth(p) - 0.98) / 0.35) * (1.3 + rolling * this.spec.relief);
    if (!this.reaches.length) return rise + rolling * this.spec.relief;
    // The land flattens out toward the river, which has cut a bed into it.
    const away = this.toRiver(p);
    return (rise + rolling * this.spec.relief) * smooth((away - RIVER.half - 1) / 13) - (1 - smooth(away / (RIVER.half + 2.4))) * DEEP;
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
