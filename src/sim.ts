// Battle rules for individual soldiers. No networking or drawing here.
// Randomness comes from the battle's own seed, so a battle can be replayed exactly.
import { formationSlots, type Formation } from './formation';
import {
  HILL, MAP, clampToMap, distance, isSeen, lookouts, randomFrom, trunkAt, type Point,
} from './map';

export type Side = 'attacker' | 'defender';
export type UnitType = 'infantry' | 'cavalry' | 'artillery';
export type Role = 'soldier' | 'flag' | 'crew' | 'gun';
export type Loadout = Record<UnitType, number>;
export type Drill = 'march' | 'ready' | 'aim';

export interface Soldier extends Point {
  id: number;
  side: Side;
  type: UnitType;
  role: Role;
  regiment: number;
  height: number; // 1 is average
  pace: number; // 1 is average
  heading: number;
  hp: number;
  formation: Formation;
  rank: number;
  goal: (Point & { heading: number }) | null;
  chase: number | null; // regiment being charged
  gun: number | null; // the gun a crewman is serving
  drill: Drill;
  wanted: Drill;
  stageLeft: number;
  fireIn: number | null; // seconds until he pulls the trigger, once ordered to fire
  atWill: boolean;
  reloadLeft: number;
  strikeLeft: number;
  striking: number; // seconds left of the strike animation
}

export interface Regiment { id: number; side: Side; type: UnitType; size: number; morale: number; routing: boolean; calmFor: number }

export type Command =
  | { kind: 'move'; x: number; z: number }
  | { kind: 'attack'; regiment: number }
  | { kind: 'form'; formation: Formation }
  | { kind: 'atWill'; on: boolean }
  | { kind: 'stop' | 'ready' | 'aim' | 'fire' };

export interface Shot { from: number; kind: 'musket' | 'cannon'; x: number; z: number; heading: number; reach: number }
export interface Events { shots: Shot[]; deaths: number[]; clashes: Point[] }

export interface Battle {
  soldiers: Soldier[];
  regiments: Map<number, Regiment>;
  /** Ids of the enemies each side can see right now. */
  seen: Record<Side, Set<number>>;
  timeLeft: number;
  capture: number; // seconds the attacker has held the hill
  winner: Side | null;
  reason: string;
  random: () => number;
}

export const BUDGET = 1000;
export const BATTLE_SECONDS = 420;
export const CAPTURE_SECONDS = 20;
export const TICK = 0.1;
export const RELOAD_SECONDS = 4;
export const DRILL_SECONDS = 0.7; // to go from marching to ready, and from ready to aim

// Distances are in map units (a man is about 1.8 tall), speeds in units per second.
export const STATS = {
  infantry: { cost: 100, men: 24, hp: 1, speed: 4.2, range: 28, minRange: 0, reload: RELOAD_SECONDS, spacing: 1 },
  cavalry: { cost: 150, men: 12, hp: 2, speed: 10, range: 0, minRange: 0, reload: 0, spacing: 2.1 },
  artillery: { cost: 200, men: 8, hp: 1, speed: 3, range: 65, minRange: 8, reload: 6, spacing: 1 },
} satisfies Record<UnitType, object>;
export const UNIT_TYPES = Object.keys(STATS) as UnitType[];

const GUNS_PER_BATTERY = 2;
const GUN_SPACING = 6;
const FIRING_ARC = Math.PI / 3; // to each side of straight ahead
const POINT_BLANK_HIT = 0.32;
const MELEE_REACH = { infantry: 1.7, cavalry: 2.4, artillery: 1.5 };
const FORMATION_SPEED: Record<Formation, number> = { line: 1, column: 1.2, square: 0.45 };
const RALLY_MORALE = 45;
const RALLY_DISTANCE = 30;
const DRILL_ORDER: Drill[] = ['march', 'ready', 'aim'];

export const otherSide = (side: Side): Side => (side === 'attacker' ? 'defender' : 'attacker');
export const hasGun = (s: Soldier) => s.role === 'gun' || (s.type === 'infantry' && s.role === 'soldier');

export function loadoutCost(loadout: Loadout): number {
  return UNIT_TYPES.reduce((sum, type) => sum + loadout[type] * STATS[type].cost, 0);
}
export function isValidLoadout(value: unknown): value is Loadout {
  if (typeof value !== 'object' || value === null) return false;
  const loadout = value as Loadout;
  if (!UNIT_TYPES.every((type) => Number.isInteger(loadout[type]) && loadout[type] >= 0)) return false;
  const cost = loadoutCost(loadout);
  return cost > 0 && cost <= BUDGET;
}

// --- Setting up

export function emptyBattle(seed = 1): Battle {
  return {
    soldiers: [], regiments: new Map(), seen: { attacker: new Set(), defender: new Set() },
    timeLeft: BATTLE_SECONDS, capture: 0, winner: null, reason: '', random: randomFrom(seed),
  };
}

export function createBattle(loadouts: Record<Side, Loadout>, seed = 1): Battle {
  const battle = emptyBattle(seed);
  for (const side of ['attacker', 'defender'] as const) {
    const front = side === 'attacker' ? -42 : 37;
    const rearward = side === 'attacker' ? -1 : 1;
    // Infantry in front, up to five regiments to a row, then cavalry, then guns.
    let depth = 0;
    for (const type of UNIT_TYPES) {
      const perRow = type === 'infantry' ? 4 : 5;
      const width = type === 'infantry' ? 15 : 14;
      for (let i = 0; i < loadouts[side][type]; i++) {
        const inRow = Math.min(perRow, loadouts[side][type] - Math.floor(i / perRow) * perRow);
        if (i % perRow === 0) depth += i === 0 && type === 'infantry' ? 0 : 5;
        addRegiment(battle, side, type, front + rearward * depth, ((i % perRow) - (inRow - 1) / 2) * width);
      }
    }
  }
  updateSight(battle);
  return battle;
}

export function addRegiment(battle: Battle, side: Side, type: UnitType, x: number, z: number): Soldier[] {
  const id = battle.regiments.size + 1;
  const size = STATS[type].men + 1;
  battle.regiments.set(id, { id, side, type, size, morale: 100, routing: false, calmFor: 99 });
  const roles: Role[] = [
    ...Array.from({ length: type === 'artillery' ? GUNS_PER_BATTERY : 0 }, (): Role => 'gun'),
    ...Array.from({ length: STATS[type].men }, (): Role => (type === 'artillery' ? 'crew' : 'soldier')),
    'flag',
  ];
  const heading = side === 'attacker' ? Math.PI / 2 : -Math.PI / 2;
  const men = roles.map((role): Soldier => ({
    id: battle.soldiers.reduce((max, s) => Math.max(max, s.id), 0) + 1,
    side, type, role, regiment: id, x, z, heading,
    height: role === 'gun' ? 1 : 0.91 + battle.random() * 0.18,
    pace: role === 'gun' ? 1 : 0.88 + battle.random() * 0.24,
    hp: STATS[type].hp, formation: 'line', rank: 0, goal: null, chase: null, gun: null,
    drill: 'march', wanted: 'march', stageLeft: 0, fireIn: null, atWill: false,
    reloadLeft: 0, strikeLeft: 0, striking: 0,
  }));
  men.forEach((s, i) => { s.id += i; });
  const guns = men.filter((s) => s.role === 'gun');
  men.filter((s) => s.role === 'crew').forEach((s, i) => { s.gun = guns[i % guns.length].id; });
  battle.soldiers.push(...men);
  arrange(men, { x, z }, heading, 'line');
  for (const s of men) {
    if (s.goal) { s.x = s.goal.x; s.z = s.goal.z; s.heading = s.goal.heading; s.goal = null; }
  }
  serveGuns(battle, true);
  return men;
}

// --- Commands

/** Carries out a command for the listed soldiers, skipping any this side may not command. */
export function command(battle: Battle, side: Side, ids: number[], order: Command) {
  if (battle.winner) return;
  const wanted = new Set(ids);
  const men = battle.soldiers.filter((s) => wanted.has(s.id) && s.side === side && !isRouting(battle, s));
  if (men.length === 0) return;

  if (order.kind === 'attack') {
    const target = battle.soldiers.filter((s) => s.regiment === order.regiment && battle.seen[side].has(s.id));
    if (target.length) attack(men, order.regiment, middle(target));
  } else if (order.kind === 'move') {
    march(men, order);
  } else if (order.kind === 'form') {
    for (const group of byRegiment(men)) {
      const enemy = nearestSeen(battle, side, middle(group));
      const heading = enemy ? headingTo(middle(group), enemy) : group[0].heading;
      release(group);
      arrange(group, middle(group), heading, order.formation);
    }
  } else if (order.kind === 'stop') {
    release(men);
  } else if (order.kind === 'atWill') {
    for (const s of men) if (hasGun(s)) s.atWill = order.on;
  } else {
    drill(battle, men.filter(hasGun), order.kind);
  }
}

/** The musket drill: ready, then aim, then fire. Steps can't be skipped. */
function drill(battle: Battle, men: Soldier[], step: 'ready' | 'aim' | 'fire') {
  if (step === 'ready') {
    for (const group of byRegiment(men)) {
      const enemy = nearestSeen(battle, group[0].side, middle(group));
      for (const s of group) {
        s.goal = null;
        s.wanted = 'ready';
        s.fireIn = null;
        // Turn toward the enemy, except in a square, where each man guards his own side.
        if (enemy && s.formation !== 'square') s.heading = headingTo(s, s.role === 'gun' ? enemy : offsetFrom(enemy, s, middle(group)));
      }
    }
  } else if (step === 'aim') {
    for (const s of men) if (s.wanted === 'ready') s.wanted = 'aim';
  } else {
    for (const s of men) if (s.wanted === 'aim') s.fireIn ??= battle.random() * 0.3; // a volley is never perfectly together
  }
}

const offsetFrom = (target: Point, s: Point, center: Point) => ({ x: target.x + s.x - center.x, z: target.z + s.z - center.z });

function release(men: Soldier[]) {
  for (const s of men) {
    s.goal = null; s.chase = null; s.wanted = 'march'; s.drill = 'march'; s.fireIn = null;
  }
}

function march(men: Soldier[], to: Point) {
  const from = middle(men);
  const turned = distance(from, to) > 3;
  for (const group of byRegiment(men)) {
    const center = middle(group);
    release(group);
    // Regiments keep their places relative to each other.
    const target = clampToMap(offsetFrom(to, center, from));
    arrange(group, target, turned ? headingTo(from, to) : group[0].heading, group[0].formation);
  }
}

function attack(men: Soldier[], regiment: number, target: Point) {
  const riders = men.filter((s) => s.type === 'cavalry');
  release(riders);
  for (const s of riders) s.chase = regiment;
  for (const type of ['infantry', 'artillery'] as const) {
    for (const group of byRegiment(men.filter((s) => s.type === type))) {
      const center = middle(group);
      const reach = STATS[type].range * 0.65;
      const d = distance(center, target);
      const stand = d > reach
        ? { x: target.x + ((center.x - target.x) / d) * reach, z: target.z + ((center.z - target.z) / d) * reach }
        : center;
      release(group);
      arrange(group, stand, headingTo(center, target), group[0].formation);
    }
  }
}

/** Sends a group from one regiment to its places in a formation centered on `center`. */
function arrange(men: Soldier[], center: Point, heading: number, formation: Formation) {
  const guns = men.filter((s) => s.role === 'gun');
  const flag = men.filter((s) => s.role === 'flag');
  const gunIds = new Set(guns.map((g) => g.id));
  // Crew move with their gun; crew ordered away on their own leave it.
  const others = men.filter((s) => s.role === 'soldier' || (s.role === 'crew' && !gunIds.has(s.gun ?? -1)));
  for (const s of others) if (s.role === 'crew') s.gun = null;

  const forward = { x: Math.sin(heading), z: Math.cos(heading) };
  const send = (s: Soldier, ahead: number, side: number, turn: number, rank: number) => {
    const place = clampToMap({
      x: center.x + forward.x * ahead + forward.z * side,
      z: center.z + forward.z * ahead - forward.x * side,
    });
    s.goal = { ...place, heading: heading + turn };
    s.formation = formation;
    s.rank = rank;
  };

  guns.forEach((g, i) => send(g, 0, (i - (guns.length - 1) / 2) * GUN_SPACING, 0, 0));
  // Horses can't stand in a square, so cavalry forms line instead.
  const shape = formation === 'square' && men[0].type !== 'infantry' ? 'line' : formation;
  const slots = formationSlots(others.length, shape, STATS[men[0].type].spacing);
  const waiting = new Set(others);
  for (const slot of slots) {
    const spot = {
      x: center.x + forward.x * slot.ahead + forward.z * slot.side,
      z: center.z + forward.z * slot.ahead - forward.x * slot.side,
    };
    const man = closest(spot, waiting)!;
    waiting.delete(man);
    send(man, slot.ahead, slot.side, slot.turn, slot.rank);
  }
  const alone = guns.length + others.length === 0;
  const behind = shape === 'square' || alone ? 0 : Math.min(0, ...slots.map((s) => s.ahead)) - (guns.length ? 4.5 : STATS[men[0].type].spacing * 1.4);
  for (const s of flag) send(s, behind, 0, 0, 1);
}

// --- Advancing time

export function step(battle: Battle, dt: number): Events {
  const events: Events = { shots: [], deaths: [], clashes: [] };
  if (battle.winner) return events;
  const byId = new Map(battle.soldiers.map((s) => [s.id, s]));
  const grid = new Grid(battle.soldiers);
  const wounds = new Map<Soldier, number>();
  const wound = (s: Soldier) => wounds.set(s, (wounds.get(s) ?? 0) + 1);

  updateMorale(battle, dt);
  serveGuns(battle, false);
  for (const s of battle.soldiers) {
    s.strikeLeft = Math.max(0, s.strikeLeft - dt);
    s.striking = Math.max(0, s.striking - dt);
    if (isRouting(battle, s)) {
      if (s.role !== 'gun') walk(s, { x: homeEdge(s.side), z: s.z }, dt, 1.25);
      continue;
    }
    if (melee(battle, s, grid, wound, events)) {
      if (s.type !== 'cavalry') continue; // foot soldiers stand and fight
    }
    if (s.chase !== null) charge(battle, s, dt);
    else if (s.goal) {
      const shape = s.type === 'infantry' ? FORMATION_SPEED[s.formation] : 1;
      const pull = s.role === 'gun' ? Math.max(0.2, crewOf(battle, s).length / 4) : 1;
      if (walk(s, s.goal, dt, shape * pull)) {
        s.heading = s.goal.heading;
        s.goal = null;
      }
    } else if (hasGun(s)) workGun(battle, s, dt, wound, events);
  }
  separate(battle, new Grid(battle.soldiers));

  // Applied together, so neither side gains from being earlier in the list.
  for (const [s, hits] of wounds) {
    s.hp -= hits;
    if (s.hp > 0 || s.role === 'gun') continue;
    byId.delete(s.id);
    events.deaths.push(s.id);
    const regiment = battle.regiments.get(s.regiment)!;
    regiment.morale -= 145 / regiment.size;
    regiment.calmFor = 0;
  }
  battle.soldiers = battle.soldiers.filter((s) => byId.has(s.id) && !(s.role !== 'gun' && isRouting(battle, s) && Math.abs(s.x) >= MAP.halfWidth - 0.5));
  updateSight(battle);
  updateVictory(battle, dt);
  return events;
}

function workGun(battle: Battle, s: Soldier, dt: number, wound: (s: Soldier) => void, events: Events) {
  const crew = s.role === 'gun' ? crewOf(battle, s).filter((c) => distance(c, s) < 4).length : 0;
  if (s.role === 'gun' && crew < 2) return;

  if (s.atWill) {
    if (findTarget(battle, s)) {
      s.wanted = 'aim';
      if (s.drill === 'aim') s.fireIn ??= battle.random() * 0.8;
    } else if (s.wanted === 'aim') s.wanted = 'ready';
  }
  if (s.reloadLeft > 0) {
    s.reloadLeft = Math.max(0, s.reloadLeft - dt);
    return;
  }
  const now = DRILL_ORDER.indexOf(s.drill);
  if (DRILL_ORDER.indexOf(s.wanted) > now) {
    if (s.stageLeft <= 0) s.stageLeft = DRILL_SECONDS * (0.85 + battle.random() * 0.3);
    s.stageLeft -= dt;
    if (s.stageLeft <= 0) s.drill = DRILL_ORDER[now + 1];
    return;
  }
  if (s.drill !== 'aim' || s.fireIn === null) return;
  s.fireIn -= dt;
  if (s.fireIn > 0) return;

  const target = findTarget(battle, s);
  if (target) s.heading = headingTo(s, target);
  if (s.role === 'gun') fireCannon(battle, s, target, wound, events);
  else {
    const d = target ? distance(s, target) : STATS.infantry.range;
    if (target && battle.random() < POINT_BLANK_HIT * (1 - 0.72 * (d / STATS.infantry.range))) wound(target);
    events.shots.push({ from: s.id, kind: 'musket', x: s.x, z: s.z, heading: s.heading, reach: d });
  }
  s.fireIn = null;
  s.drill = 'ready';
  s.wanted = 'ready';
  s.reloadLeft = STATS[s.type].reload;
}

/** Roundshot flies past the point of aim, so deep formations suffer most. */
function fireCannon(battle: Battle, gun: Soldier, target: Soldier | null, wound: (s: Soldier) => void, events: Events) {
  const reach = target ? distance(gun, target) : STATS.artillery.range;
  const heading = gun.heading + (battle.random() - 0.5) * 0.045;
  const forward = { x: Math.sin(heading), z: Math.cos(heading) };
  for (const s of battle.soldiers) {
    if (s.side === gun.side || s.role === 'gun') continue;
    const ahead = (s.x - gun.x) * forward.x + (s.z - gun.z) * forward.z;
    const aside = Math.abs((s.x - gun.x) * forward.z - (s.z - gun.z) * forward.x);
    if (ahead > reach - 1.5 && ahead < reach + 9 && aside < 1 && battle.random() < 0.65) {
      wound(s);
      wound(s); // roundshot kills a horseman outright
    }
  }
  events.shots.push({ from: gun.id, kind: 'cannon', x: gun.x, z: gun.z, heading, reach });
}

function findTarget(battle: Battle, s: Soldier): Soldier | null {
  if (s.type === 'infantry' && s.rank > 1) return null; // men behind the second rank have no clear shot
  const { range, minRange } = STATS[s.type];
  let best: Soldier | null = null;
  let bestDistance = range;
  for (const enemy of battle.soldiers) {
    if (enemy.side === s.side || enemy.role === 'gun' || !battle.seen[s.side].has(enemy.id)) continue;
    // Spread fire along the enemy line instead of everyone picking the same man.
    const d = distance(s, enemy) + ((enemy.id * 7 + s.id * 13) % 10) * 0.25;
    if (d >= bestDistance || d < minRange) continue;
    const off = headingTo(s, enemy) - s.heading;
    if (Math.abs(Math.atan2(Math.sin(off), Math.cos(off))) > FIRING_ARC) continue;
    best = enemy;
    bestDistance = d;
  }
  return best;
}

/** Fights an enemy within arm's reach. Returns whether there was one. */
function melee(battle: Battle, s: Soldier, grid: Grid, wound: (s: Soldier) => void, events: Events): boolean {
  if (s.role === 'gun') return false;
  const enemy = grid.near(s, MELEE_REACH[s.type]).find((e) => e.side !== s.side && e.role !== 'gun');
  if (!enemy) return false;
  if (s.strikeLeft > 0) return true;
  s.heading = headingTo(s, enemy);
  s.strikeLeft = s.type === 'cavalry' ? 1 : 1.4;
  s.striking = 0.5;
  events.clashes.push({ x: s.x, z: s.z });
  if (battle.random() < meleeChance(battle, s, enemy)) wound(enemy);
  return true;
}

function meleeChance(battle: Battle, s: Soldier, enemy: Soldier): number {
  if (s.role !== 'soldier') return 0.1;
  const inSquare = (m: Soldier) => m.type === 'infantry' && m.formation === 'square' && !m.goal;
  if (s.type === 'cavalry') {
    if (isRouting(battle, enemy)) return 0.95;
    if (inSquare(enemy)) return 0.08;
    return enemy.type === 'cavalry' ? 0.25 : enemy.type === 'artillery' ? 0.8 : 0.45;
  }
  if (enemy.type === 'cavalry') return inSquare(s) ? 0.55 : 0.2;
  return 0.25;
}

function charge(battle: Battle, s: Soldier, dt: number) {
  const prey = new Set(battle.soldiers.filter((e) => e.regiment === s.chase && e.role !== 'gun' && battle.seen[s.side].has(e.id)));
  const target = closest(s, prey);
  if (!target) s.chase = null;
  else if (distance(s, target) > MELEE_REACH[s.type] * 0.8) walk(s, target, dt, 1.15);
}

/** Attached crew stand in their places around their gun. */
function serveGuns(battle: Battle, instantly: boolean) {
  for (const gun of battle.soldiers) {
    if (gun.role !== 'gun') continue;
    crewOf(battle, gun).forEach((s, i) => {
      const side = i % 2 ? 1.25 : -1.25;
      const back = i < 2 ? -0.1 : -1.9;
      const place = {
        x: gun.x + Math.sin(gun.heading) * back + Math.cos(gun.heading) * side,
        z: gun.z + Math.cos(gun.heading) * back - Math.sin(gun.heading) * side,
      };
      if (instantly) Object.assign(s, place, { heading: gun.heading });
      else s.goal = distance(s, place) > 0.3 ? { ...place, heading: gun.heading } : null;
    });
  }
}
const crewOf = (battle: Battle, gun: Soldier) =>
  battle.soldiers.filter((s) => s.gun === gun.id && !isRouting(battle, s));

// --- Movement helpers

function walk(s: Soldier, to: Point, dt: number, multiplier: number): boolean {
  const remaining = distance(s, to);
  const stride = STATS[s.role === 'crew' ? 'infantry' : s.type].speed * s.pace * multiplier * dt;
  if (remaining <= stride) {
    s.x = to.x;
    s.z = to.z;
    return true;
  }
  s.heading = headingTo(s, to);
  s.x += ((to.x - s.x) / remaining) * stride;
  s.z += ((to.z - s.z) / remaining) * stride;
  const tree = trunkAt(s);
  if (tree) {
    if (distance(tree, to) < 1.2) return true; // his place is where the tree stands: close enough
    // Slide around the trunk, always to the same side so he can't get stuck.
    const away = headingTo(tree, s) + 0.45;
    s.x = tree.x + Math.sin(away) * 0.85;
    s.z = tree.z + Math.cos(away) * 0.85;
  }
  return false;
}

/** Keeps bodies from overlapping. */
function separate(battle: Battle, grid: Grid) {
  const size = (s: Soldier) => (s.role === 'gun' ? 1 : s.type === 'cavalry' ? 0.8 : 0.38);
  for (const a of battle.soldiers) {
    for (const b of grid.near(a, 2)) {
      if (b.id <= a.id || a.gun === b.id || b.gun === a.id) continue;
      const room = size(a) + size(b);
      const gap = distance(a, b);
      if (gap >= room) continue;
      const push = Math.min(0.15, (room - gap) / 2);
      const dx = gap > 0 ? (a.x - b.x) / gap : 1;
      const dz = gap > 0 ? (a.z - b.z) / gap : 0;
      if (a.role !== 'gun') Object.assign(a, clampToMap({ x: a.x + dx * push, z: a.z + dz * push }));
      if (b.role !== 'gun') Object.assign(b, clampToMap({ x: b.x - dx * push, z: b.z - dz * push }));
    }
  }
}

/** Finds neighbors without comparing every pair of men. */
class Grid {
  private readonly cells = new Map<number, Soldier[]>();
  constructor(soldiers: Soldier[]) {
    for (const s of soldiers) {
      const key = this.key(Math.floor(s.x / 3), Math.floor(s.z / 3));
      const cell = this.cells.get(key);
      if (cell) cell.push(s);
      else this.cells.set(key, [s]);
    }
  }
  private key(cx: number, cz: number) { return cx * 1000 + cz; }
  /** Works for radii up to 3. Nearest first. */
  near(p: Point, radius: number): Soldier[] {
    const found: Soldier[] = [];
    const cx = Math.floor(p.x / 3), cz = Math.floor(p.z / 3);
    for (let x = cx - 1; x <= cx + 1; x++) for (let z = cz - 1; z <= cz + 1; z++) {
      for (const s of this.cells.get(this.key(x, z)) ?? []) if (s !== p && distance(s, p) <= radius) found.push(s);
    }
    return found.length > 1 ? found.sort((a, b) => distance(a, p) - distance(b, p)) : found;
  }
}

export const headingTo = (from: Point, to: Point) => Math.atan2(to.x - from.x, to.z - from.z);
export function middle(points: Point[]): Point {
  return {
    x: points.reduce((sum, p) => sum + p.x, 0) / points.length,
    z: points.reduce((sum, p) => sum + p.z, 0) / points.length,
  };
}
export function closest<T extends Point>(p: Point, options: Iterable<T>): T | null {
  let best: T | null = null;
  let bestDistance = Infinity;
  for (const option of options) {
    const d = distance(p, option);
    if (d < bestDistance) { best = option; bestDistance = d; }
  }
  return best;
}
export function byRegiment(men: Soldier[]): Soldier[][] {
  const groups = new Map<number, Soldier[]>();
  for (const s of men) groups.set(s.regiment, [...(groups.get(s.regiment) ?? []), s]);
  return [...groups.values()];
}
function nearestSeen(battle: Battle, side: Side, from: Point): Soldier | null {
  return closest(from, battle.soldiers.filter((s) => s.role !== 'gun' && battle.seen[side].has(s.id)));
}
const homeEdge = (side: Side) => (side === 'attacker' ? -MAP.halfWidth : MAP.halfWidth);

// --- Morale, sight and victory

export const isRouting = (battle: Battle, s: Soldier) => battle.regiments.get(s.regiment)!.routing;

function updateMorale(battle: Battle, dt: number) {
  for (const regiment of battle.regiments.values()) {
    regiment.calmFor += dt;
    if (regiment.calmFor > 6) regiment.morale = Math.min(100, regiment.morale + 3 * dt);
    if (!regiment.routing && regiment.morale <= 0) {
      regiment.routing = true;
      regiment.morale = 0;
      const men = battle.soldiers.filter((s) => s.regiment === regiment.id);
      release(men);
      for (const s of men) { s.gun = null; s.atWill = false; }
    } else if (regiment.routing && regiment.morale >= RALLY_MORALE) {
      const men = battle.soldiers.filter((s) => s.regiment === regiment.id && s.role !== 'gun');
      const enemies = battle.soldiers.filter((s) => s.side !== regiment.side);
      const near = men.length > 0 && enemies.some((e) => distance(e, men[0]) < RALLY_DISTANCE);
      if (men.length && !near) {
        regiment.routing = false;
        arrange(men, middle(men), men[0].heading + Math.PI, 'line');
      }
    }
  }
}

function updateSight(battle: Battle) {
  for (const side of ['attacker', 'defender'] as const) {
    const observers = lookouts(battle.soldiers.filter((s) => s.side === side && s.role !== 'gun'));
    battle.seen[side] = new Set(battle.soldiers.filter((s) => s.side !== side && isSeen(s, observers)).map((s) => s.id));
  }
}

function updateVictory(battle: Battle, dt: number) {
  const fighting = (side: Side) => battle.soldiers.filter((s) => s.side === side && s.role !== 'gun' && !isRouting(battle, s));
  const onHill = (s: Soldier) => distance(s, HILL) <= HILL.radius;
  const attackers = fighting('attacker');
  const defenders = fighting('defender');

  battle.timeLeft = Math.max(0, battle.timeLeft - dt);
  if (!defenders.some(onHill)) {
    if (attackers.some(onHill)) battle.capture += dt;
    else battle.capture = Math.max(0, battle.capture - dt);
  }
  if (attackers.length === 0) finish(battle, 'defender', 'The attacking army is broken.');
  else if (defenders.length === 0) finish(battle, 'attacker', 'The defending army is broken.');
  else if (battle.capture >= CAPTURE_SECONDS) finish(battle, 'attacker', 'The hill has been taken.');
  else if (battle.timeLeft === 0) finish(battle, 'defender', 'The hill held until time ran out.');
}

export function finish(battle: Battle, winner: Side, reason: string) {
  battle.winner = winner;
  battle.reason = reason;
}
