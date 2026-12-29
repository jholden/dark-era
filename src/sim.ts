// Battle rules. Pure and deterministic: no networking, no rendering, no randomness.

export type Side = 'attacker' | 'defender';
export type UnitType = 'infantry' | 'cavalry' | 'artillery';
export type Loadout = Record<UnitType, number>;
export interface Point { x: number; z: number }

export type Order =
  | { kind: 'idle' }
  | { kind: 'move'; x: number; z: number }
  | { kind: 'attack'; targetId: number };

export interface Unit extends Point {
  id: number;
  side: Side;
  type: UnitType;
  heading: number;
  men: number;
  morale: number;
  routing: boolean;
  order: Order;
  reloadLeft: number;
  sinceHit: number;
}

export interface Shot { from: number; to: number }

export interface Battle {
  units: Unit[];
  timeLeft: number;
  capture: number; // seconds the attacker has held the hill
  winner: Side | null;
  reason: string;
}

export const MAP = { halfWidth: 70, halfDepth: 45 };
export const HILL = { x: 20, z: 0, radius: 11 };
export const BUDGET = 1000;
export const BATTLE_SECONDS = 360;
export const CAPTURE_SECONDS = 20;
export const TICK = 0.1;

// Distances are in map units, times in seconds, speed in map units per second.
export const STATS = {
  infantry: { cost: 100, men: 100, speed: 3.5, range: 15, minRange: 0, damage: 9, reload: 3 },
  cavalry: { cost: 150, men: 80, speed: 8, range: 3.5, minRange: 0, damage: 7, reload: 1 },
  artillery: { cost: 200, men: 40, speed: 2, range: 45, minRange: 8, damage: 14, reload: 5 },
} satisfies Record<UnitType, object>;

export const UNIT_TYPES = Object.keys(STATS) as UnitType[];

const MORALE_LOSS_PER_CASUALTY = 1;
const MORALE_RECOVERY = 3;
const RECOVERY_DELAY = 5;
const RALLY_MORALE = 40;
const STEADY_MORALE = 50;
const SAFE_DISTANCE = 25;
const UNIT_SPACING = 7;

export const distance = (a: Point, b: Point) => Math.hypot(a.x - b.x, a.z - b.z);
export const otherSide = (side: Side): Side => (side === 'attacker' ? 'defender' : 'attacker');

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

export function createUnit(id: number, side: Side, type: UnitType, x: number, z: number): Unit {
  return {
    id, side, type, x, z,
    heading: side === 'attacker' ? Math.PI / 2 : -Math.PI / 2,
    men: STATS[type].men,
    morale: 100,
    routing: false,
    order: { kind: 'idle' },
    reloadLeft: 0,
    sinceHit: RECOVERY_DELAY,
  };
}

export function createBattle(loadouts: Record<Side, Loadout>): Battle {
  const units: Unit[] = [];
  for (const side of ['attacker', 'defender'] as const) {
    // Each arm deploys in its own line: cavalry behind infantry, guns at the rear.
    const front = side === 'attacker' ? -42 : 34;
    const rearward = side === 'attacker' ? -1 : 1;
    UNIT_TYPES.forEach((type, line) => {
      const count = loadouts[side][type];
      for (let i = 0; i < count; i++) {
        const z = (i - (count - 1) / 2) * 8;
        units.push(createUnit(units.length + 1, side, type, front + rearward * line * 9, z));
      }
    });
  }
  return { units, timeLeft: BATTLE_SECONDS, capture: 0, winner: null, reason: '' };
}

/** Applies an order if this side may give it. Returns false for illegal orders. */
export function giveOrder(battle: Battle, side: Side, unitId: number, order: Order): boolean {
  const unit = battle.units.find((u) => u.id === unitId);
  if (!unit || unit.side !== side || unit.routing || battle.winner) return false;
  if (order.kind === 'attack') {
    const target = battle.units.find((u) => u.id === order.targetId);
    if (!target || target.side === side) return false;
  }
  unit.order = order.kind === 'move' ? { kind: 'move', ...clampToMap(order) } : order;
  return true;
}

export function damageAgainst(attacker: Unit, target: Unit): number {
  const stats = STATS[attacker.type];
  let multiplier = 1;
  if (attacker.type === 'cavalry') {
    if (target.type === 'artillery') multiplier = 2.5;
    // Steady infantry hold cavalry off with bayonets; shaken infantry get ridden down.
    if (target.type === 'infantry') multiplier = target.morale >= STEADY_MORALE ? 0.5 : 1.5;
  }
  if (attacker.type === 'infantry' && target.type === 'cavalry') multiplier = 1.5;
  return stats.damage * multiplier * (attacker.men / stats.men);
}

/** Advances the battle and returns the shots fired, for drawing smoke. */
export function step(battle: Battle, dt: number): Shot[] {
  if (battle.winner) return [];
  const byId = new Map(battle.units.map((u) => [u.id, u]));
  const shots: Shot[] = [];
  const hits: { target: Unit; damage: number }[] = [];

  for (const unit of battle.units) {
    unit.reloadLeft = Math.max(0, unit.reloadLeft - dt);
    unit.sinceHit += dt;
    if (unit.sinceHit >= RECOVERY_DELAY) unit.morale = Math.min(100, unit.morale + MORALE_RECOVERY * dt);

    if (unit.routing) {
      const homeEdge = unit.side === 'attacker' ? -MAP.halfWidth : MAP.halfWidth;
      moveToward(unit, { x: homeEdge, z: unit.z }, dt);
      const enemyDistance = Math.min(...battle.units.filter((u) => u.side !== unit.side).map((u) => distance(u, unit)));
      if (unit.morale >= RALLY_MORALE && enemyDistance > SAFE_DISTANCE) unit.routing = false;
      continue;
    }

    const target = chooseTarget(unit, battle.units, byId, dt);
    if (target && unit.reloadLeft === 0) {
      unit.reloadLeft = STATS[unit.type].reload;
      shots.push({ from: unit.id, to: target.id });
      hits.push({ target, damage: damageAgainst(unit, target) });
    }
  }

  // Applied together, so neither side gains from being earlier in the list.
  for (const { target, damage } of hits) {
    target.men -= damage;
    target.morale = Math.max(0, target.morale - damage * MORALE_LOSS_PER_CASUALTY);
    target.sinceHit = 0;
    if (target.morale === 0) {
      target.routing = true;
      target.order = { kind: 'idle' };
    }
  }

  battle.units = battle.units.filter((u) => u.men >= 1 && !hasFledMap(u));
  separate(battle.units);
  updateVictory(battle, dt);
  return shots;
}

/** Moves the unit as its order requires and returns an enemy it can fire on now. */
function chooseTarget(unit: Unit, units: Unit[], byId: Map<number, Unit>, dt: number): Unit | null {
  const { order } = unit;
  if (order.kind === 'move') {
    if (moveToward(unit, order, dt)) unit.order = { kind: 'idle' };
    return null; // no firing on the march
  }
  if (order.kind === 'attack') {
    const target = byId.get(order.targetId);
    if (target && target.men >= 1 && !hasFledMap(target)) {
      if (distance(unit, target) > STATS[unit.type].range) {
        moveToward(unit, target, dt);
        return null;
      }
      face(unit, target);
      return canHit(unit, target) ? target : null;
    }
    unit.order = { kind: 'idle' };
  }
  let nearest: Unit | null = null;
  for (const enemy of units) {
    if (enemy.side === unit.side || !canHit(unit, enemy)) continue;
    if (!nearest || distance(unit, enemy) < distance(unit, nearest)) nearest = enemy;
  }
  if (nearest) face(unit, nearest);
  return nearest;
}

function canHit(unit: Unit, target: Unit): boolean {
  const d = distance(unit, target);
  return d <= STATS[unit.type].range && d >= STATS[unit.type].minRange;
}

function face(unit: Unit, target: Point) {
  unit.heading = Math.atan2(target.x - unit.x, target.z - unit.z);
}

function moveToward(unit: Unit, target: Point, dt: number): boolean {
  const remaining = distance(unit, target);
  const stride = STATS[unit.type].speed * dt;
  if (remaining <= stride) {
    unit.x = target.x;
    unit.z = target.z;
    return true;
  }
  face(unit, target);
  unit.x += ((target.x - unit.x) / remaining) * stride;
  unit.z += ((target.z - unit.z) / remaining) * stride;
  return false;
}

function clampToMap(p: Point): Point {
  return {
    x: Math.max(-MAP.halfWidth, Math.min(MAP.halfWidth, p.x)),
    z: Math.max(-MAP.halfDepth, Math.min(MAP.halfDepth, p.z)),
  };
}

const hasFledMap = (u: Unit) => u.routing && Math.abs(u.x) >= MAP.halfWidth;

/** Pushes overlapping friendly units apart so an army cannot stack on one spot. */
function separate(units: Unit[]) {
  for (let i = 0; i < units.length; i++) {
    for (let j = i + 1; j < units.length; j++) {
      const a = units[i], b = units[j];
      if (a.side !== b.side || a.routing || b.routing) continue;
      const gap = distance(a, b);
      if (gap >= UNIT_SPACING) continue;
      const push = Math.min(0.2, (UNIT_SPACING - gap) / 2);
      const dx = gap > 0 ? (a.x - b.x) / gap : 0;
      const dz = gap > 0 ? (a.z - b.z) / gap : 1;
      Object.assign(a, clampToMap({ x: a.x + dx * push, z: a.z + dz * push }));
      Object.assign(b, clampToMap({ x: b.x - dx * push, z: b.z - dz * push }));
    }
  }
}

function updateVictory(battle: Battle, dt: number) {
  const fighting = (side: Side) => battle.units.filter((u) => u.side === side && !u.routing);
  const onHill = (u: Unit) => distance(u, HILL) <= HILL.radius;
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
