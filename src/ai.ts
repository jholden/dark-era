// The computer commander. It only knows about enemies its men can see, and gives the same orders as a player.
import type { Formation } from './formation';
import { MAP, clampToMap, distance, type Point } from './map';
import {
  STATS, closest, command, hasGun, isMounted, isRouting, middle,
  type Battle, type Command, type Loadout, type Side, type Soldier, type UnitType,
} from './sim';

export const AI_LOADOUTS: Loadout[] = [
  ['infantry', 'infantry', 'infantry', 'infantry', 'sabers', 'lancers', 'artillery', 'infantry'],
  ['infantry', 'infantry', 'infantry', 'infantry', 'infantry', 'sabers', 'artillery', 'artillery'],
  ['infantry', 'infantry', 'infantry', 'infantry', 'sabers', 'sabers', 'lancers', 'lancers'],
];

const CAVALRY_THREAT = 26;
const WEAK_REGIMENT = 13;
const SUPPORT_DISTANCE = 40;
const BAYONET_DISTANCE = 21;
const DANGER = 24; // the general backs away from enemies this close
const PRIZE_DISTANCE = 45; // cavalry goes for a general it can see this near...
const OPENING_SECONDS = 75; // ...but only once the armies are properly engaged

interface Group { id: number; type: UnitType; men: Soldier[]; at: Point; formation: Formation }

/** Gives fresh orders to the whole army. Call about once a second. */
export function commandArmy(battle: Battle, side: Side) {
  const enemies = groups(battle, (s) => s.side !== side && battle.seen[side].has(s.id));
  const all = groups(battle, (s) => s.side === side);
  const army = all.filter((g) => g.type !== 'general');
  const infantry = army.filter((g) => g.type === 'infantry');
  const order = (group: Group, what: Command) => command(battle, side, group.men.map((s) => s.id), what);

  for (const group of army) {
    const give = (what: Command) => order(group, what);
    const target = pickTarget(battle, group, enemies, infantry);
    const moving = group.men.filter((s) => s.goal).length > group.men.length / 3;

    if (isMounted(group.type)) {
      if (target) { if (!group.men.some((s) => s.chase === target.id)) give({ kind: 'attack', regiment: target.id }); }
      else if (!moving) give({ kind: 'move', ...advancePoint(battle, side, group, army, infantry) });
      continue;
    }
    if (group.men.some((s) => s.charging)) continue;
    const cavalryNear = enemies.some((e) => isMounted(e.type) && distance(e.at, group.at) < CAVALRY_THREAT);
    const away = target ? distance(target.at, group.at) : Infinity;
    if (group.type === 'infantry' && cavalryNear !== (group.formation === 'square')) {
      give({ kind: 'form', formation: cavalryNear ? 'square' : 'line' });
    } else if (target && group.type === 'infantry' && away < BAYONET_DISTANCE && !cavalryNear && target.men.length < group.men.length * 0.8) {
      give({ kind: 'charge' });
    } else if (target && away <= STATS[group.type].range * 0.75) {
      // Halt an advance once in range, then work through the drill one step at a time.
      const guns = group.men.filter(hasGun);
      const most = (test: (s: Soldier) => boolean) => guns.filter(test).length > guns.length / 2;
      if (group.formation === 'square' && moving) continue;
      if (most((s) => s.wanted === 'march')) give({ kind: 'ready' });
      else if (most((s) => s.drill === 'aim')) give({ kind: 'fire' });
      else if (most((s) => s.wanted === 'ready' && s.reloadLeft === 0)) give({ kind: 'aim' });
    } else if (!moving) {
      if (target) give({ kind: 'attack', regiment: target.id });
      else give({ kind: 'move', ...advancePoint(battle, side, group, army, infantry) });
    }
  }

  const general = all.find((g) => g.type === 'general');
  if (general) commandGeneral(general, army, infantry, enemies, side, (what) => order(general, what));
}

/** The general follows behind his infantry and keeps out of reach. With no army left, he makes a last charge. */
function commandGeneral(general: Group, army: Group[], infantry: Group[], enemies: Group[], side: Side, give: (what: Command) => void) {
  const rearward = side === 'west' ? -1 : 1;
  const leader = general.men.find((s) => s.role === 'leader');
  if (!leader) return;
  const threat = nearest(leader, enemies);
  if (army.length === 0) {
    if (threat && leader.chase === null) give({ kind: 'charge' });
    else if (!threat && !leader.goal) give({ kind: 'move', x: -rearward * 40, z: 0 });
    return;
  }
  const front = middle((infantry.length ? infantry : army).map((g) => g.at));
  let post = clampToMap({ x: front.x + rearward * 24, z: front.z });
  if (threat && distance(threat.at, leader) < DANGER) {
    const d = Math.max(1, distance(threat.at, leader));
    post = clampToMap({ x: leader.x + ((leader.x - threat.at.x) / d) * 18, z: leader.z + ((leader.z - threat.at.z) / d) * 18 });
  }
  if (distance(leader, post) > 6 && (!leader.goal || distance(leader.goal, post) > 8)) give({ kind: 'move', ...post });
}

function pickTarget(battle: Battle, group: Group, enemies: Group[], infantry: Group[]): Group | null {
  if (!isMounted(group.type)) return nearest(group.at, enemies);
  const general = battle.time > OPENING_SECONDS || infantry.length === 0 ? enemies.find((e) => e.type === 'general') : undefined;
  if (general && distance(general.at, group.at) < PRIZE_DISTANCE) return general;
  // Cavalry leaves squares and strong infantry alone.
  return nearest(group.at, enemies.filter((e) =>
    e.type !== 'general' && (e.type !== 'infantry' || (e.formation !== 'square' && e.men.length < WEAK_REGIMENT)) &&
    (infantry.length === 0 || infantry.some((i) => distance(i.at, e.at) <= SUPPORT_DISTANCE))));
}

/** Where to go while no enemy is in sight: across the field in a broad front, then searching the edges. */
function advancePoint(battle: Battle, side: Side, group: Group, army: Group[], infantry: Group[]): Point {
  const ahead = side === 'west' ? 1 : -1;
  if (isMounted(group.type) && infantry.length) {
    const front = middle(infantry.map((g) => g.at));
    return clampToMap({ x: front.x - ahead * 8, z: front.z + (group.at.z > front.z ? 24 : -24) });
  }
  const peers = army.filter((g) => g.type === group.type);
  const place = (peers.indexOf(group) - (peers.length - 1) / 2) * 20;
  const search = [0, 0, -0.6, 0.6, 0][Math.floor(battle.time / 30) % 5];
  const depth = [0, 0.45, 0.7, 0.7, 0.85][Math.floor(battle.time / 30) % 5];
  return clampToMap({ x: ahead * MAP.halfWidth * depth - (group.type === 'artillery' ? ahead * 14 : 0), z: MAP.halfDepth * search + place });
}

function groups(battle: Battle, include: (s: Soldier) => boolean): Group[] {
  const men = new Map<number, Soldier[]>();
  for (const s of battle.soldiers) {
    if (!include(s) || isRouting(battle, s)) continue;
    const list = men.get(s.regiment);
    if (list) list.push(s);
    else men.set(s.regiment, [s]);
  }
  return [...men].filter(([, list]) => list.some((s) => s.role !== 'gun')).map(([id, list]) =>
    ({ id, type: list[0].type, men: list, at: middle(list), formation: list[0].formation }));
}

function nearest(from: Point, options: Group[]): Group | null {
  const at = closest(from, options.map((g) => g.at));
  return options.find((g) => g.at === at) ?? null;
}
