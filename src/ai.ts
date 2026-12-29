// The computer commander. It only knows about enemies its men can see, and gives the same orders as a player.
import type { Formation } from './formation';
import { HILL, distance, type Point } from './map';
import {
  STATS, closest, command, hasGun, isRouting, middle,
  type Battle, type Command, type Loadout, type Side, type Soldier, type UnitType,
} from './sim';

export const AI_LOADOUTS: Loadout[] = [
  { infantry: 5, cavalry: 2, artillery: 1 },
  { infantry: 6, cavalry: 0, artillery: 2 },
  { infantry: 5, cavalry: 3, artillery: 0 },
];

const CAVALRY_THREAT = 28;
const WEAK_REGIMENT = 13;
const DEFENDED_AREA = 45;
const IN_PLACE = 5;
const HELP_DISTANCE = 45; // defenders leave their post to support neighbors under attack this close
const SUPPORT_DISTANCE = 40;

interface Group { id: number; type: UnitType; men: Soldier[]; at: Point; formation: Formation }

/** Gives fresh orders to the whole army. Call about once a second. */
export function commandArmy(battle: Battle, side: Side) {
  const enemies = groups(battle, (s) => s.side !== side && battle.seen[side].has(s.id));
  const army = groups(battle, (s) => s.side === side);
  const infantry = army.filter((g) => g.type === 'infantry');

  for (const group of army) {
    const give = (order: Command) => command(battle, side, group.men.map((s) => s.id), order);
    const peers = army.filter((g) => g.type === group.type);
    const post = postFor(group.type, side, peers.indexOf(group) - (peers.length - 1) / 2, infantry);
    const target = pickTarget(group, side, enemies, infantry);
    const moving = group.men.filter((s) => s.goal).length > group.men.length / 3;

    if (group.type === 'cavalry') {
      if (target) give({ kind: 'attack', regiment: target.id });
      else if (!moving && distance(group.at, post) > IN_PLACE) give({ kind: 'move', ...post });
      continue;
    }
    const cavalryNear = enemies.some((e) => e.type === 'cavalry' && distance(e.at, group.at) < CAVALRY_THREAT);
    if (group.type === 'infantry' && cavalryNear !== (group.formation === 'square')) {
      give({ kind: 'form', formation: cavalryNear ? 'square' : 'line' });
    } else if (target && distance(target.at, group.at) <= STATS[group.type].range * (side === 'defender' ? 1.35 : 0.75)) {
      // Work through the drill one step at a time. Defenders take aim early and hold their fire until it counts.
      const inRange = distance(target.at, group.at) <= STATS[group.type].range * 0.8;
      const guns = group.men.filter(hasGun);
      const most = (test: (s: Soldier) => boolean) => guns.filter(test).length > guns.length / 2;
      if (group.formation === 'square' && moving) continue;
      if (most((s) => s.wanted === 'march')) give({ kind: 'ready' });
      else if (most((s) => s.drill === 'aim')) { if (inRange) give({ kind: 'fire' }); }
      else if (most((s) => s.wanted === 'ready' && s.reloadLeft === 0)) give({ kind: 'aim' });
    } else if (target && (side === 'attacker' || distance(target.at, group.at) < HELP_DISTANCE)) {
      if (!moving) give({ kind: 'attack', regiment: target.id });
    } else if (!moving && distance(group.at, post) > IN_PLACE) {
      give({ kind: 'move', ...post });
    }
  }
}

function pickTarget(group: Group, side: Side, enemies: Group[], infantry: Group[]): Group | null {
  if (group.type !== 'cavalry') return nearest(group.at, enemies);
  // Cavalry leaves squares and strong infantry alone.
  return nearest(group.at, enemies.filter((e) =>
    (e.type !== 'infantry' || (e.formation !== 'square' && e.men.length < WEAK_REGIMENT)) &&
    (side === 'defender'
      ? distance(e.at, HILL) <= DEFENDED_AREA
      : infantry.length === 0 || infantry.some((i) => distance(i.at, e.at) <= SUPPORT_DISTANCE))));
}

/** Where a regiment stands when it has nothing to attack. `place` counts from the middle of its line. */
function postFor(type: UnitType, side: Side, place: number, infantry: Group[]): Point {
  const z = HILL.z + place * 14;
  if (type === 'infantry') return { x: side === 'defender' ? HILL.x - 4 : HILL.x, z };
  if (side === 'defender') return { x: HILL.x + (type === 'cavalry' ? 10 : 18), z };
  if (infantry.length === 0) return { x: HILL.x, z };
  return { x: middle(infantry.map((g) => g.at)).x - 12, z };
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
