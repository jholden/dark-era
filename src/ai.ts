// The computer commander. It only knows about enemies its men can see, and gives the same orders as a player.
import type { Formation } from './formation';
import { MAP, clampToMap, distance, type Point } from './map';
import {
  CORNER, STATS, closest, giveOrder, hasGun, armyMorale, isMounted, isMusketeer, isRouting, middle,
  type Battle, type Command, type Loadout, type Side, type Soldier, type UnitType,
} from './sim';

export const AI_LOADOUTS: Loadout[] = [
  ['infantry', 'infantry', 'infantry', 'mercenaries', 'sabers', 'lancers', 'artillery', 'band'],
  ['infantry', 'infantry', 'infantry', 'infantry', 'band', 'sabers', 'artillery', 'riflemen'],
  ['infantry', 'infantry', 'infantry', 'infantry', 'sabers', 'sabers', 'lancers', 'lancers'],
];

const SUPPORT_DISTANCE = 40;
const BAYONET_DISTANCE = 21;
const DANGER = 24; // the general backs away from enemies this close
const PRIZE_DISTANCE = 45; // cavalry goes for a general it can see this near

export const DIFFICULTIES = ['easy', 'medium', 'hard', 'idle'] as const;
export type Difficulty = (typeof DIFFICULTIES)[number];
interface Skill {
  thinkEvery: number; // seconds between decisions
  legions: number; // how many of its eight slots it fills
  bayonets: boolean;
  squareAt: number; // forms square when cavalry comes this close; 0 for never
  preysOn: number; // cavalry attacks infantry regiments with fewer men than this
  rushesReloaders: boolean; // cavalry charges infantry caught reloading
  huntsAfter: number; // seconds before its cavalry goes for the enemy general
}
/** Harder computers think faster and use better tactics. None of them sees or does anything a player can't. */
const SKILLS: Record<Exclude<Difficulty, 'idle'>, Skill> = {
  easy: { thinkEvery: 3, legions: 5, bayonets: false, squareAt: 0, preysOn: 8, rushesReloaders: false, huntsAfter: Infinity },
  medium: { thinkEvery: 1, legions: 8, bayonets: true, squareAt: 26, preysOn: 13, rushesReloaders: false, huntsAfter: 110 },
  hard: { thinkEvery: 0.5, legions: 8, bayonets: true, squareAt: 32, preysOn: 16, rushesReloaders: true, huntsAfter: 70 },
};

export function pickArmy(difficulty: Difficulty): Loadout {
  const army = AI_LOADOUTS[Math.floor(Math.random() * AI_LOADOUTS.length)];
  const { legions } = SKILLS[difficulty === 'idle' ? 'medium' : difficulty];
  return army.map((slot, i) => (i < legions ? slot : null));
}
/** What the computer holds back to call in when the battle turns against it. */
export function pickReserves(difficulty: Difficulty): Loadout {
  if (difficulty === 'idle') return [null];
  return [Math.random() < 0.5 ? 'infantry' : 'sabers'];
}
/** Whether a computer of this difficulty makes a decision on this tick. */
export function thinksNow(difficulty: Difficulty, tick: number, tickSeconds: number): boolean {
  return difficulty !== 'idle' && tick % Math.round(SKILLS[difficulty].thinkEvery / tickSeconds) === 0;
}

const CALLS_RESERVES_BELOW = 0.6; // morale
interface Group { id: number; type: UnitType; men: Soldier[]; at: Point; formation: Formation }

/** Gives fresh orders to the whole army. */
export function commandArmy(battle: Battle, side: Side, difficulty: Difficulty = 'medium') {
  if (difficulty === 'idle') return;
  const skill = SKILLS[difficulty];
  if (battle.reserves[side].length && armyMorale(battle, side) < CALLS_RESERVES_BELOW) giveOrder(battle, side, [], { kind: 'reinforce' });
  const enemies = groups(battle, (s) => s.side !== side && battle.seen[side].has(s.id));
  const all = groups(battle, (s) => s.side === side);
  const army = all.filter((g) => g.type !== 'general' && g.type !== 'band');
  const infantry = army.filter((g) => isMusketeer(g.type));
  const order = (group: Group, what: Command) => giveOrder(battle, side, group.men.map((s) => s.id), what);

  for (const group of army) {
    const give = (what: Command) => order(group, what);
    const target = pickTarget(battle, skill, group, enemies, infantry);
    const moving = group.men.filter((s) => s.goal).length > group.men.length / 3;

    if (isMounted(group.type)) {
      if (target) { if (!group.men.some((s) => s.chase === target.id)) give({ kind: 'attack', regiment: target.id }); }
      else if (!moving) give({ kind: 'move', ...advancePoint(battle, side, group, army, infantry) });
      continue;
    }
    if (group.men.some((s) => s.chase !== null)) continue;
    const cavalryNear = enemies.some((e) => isMounted(e.type) && distance(e.at, group.at) < skill.squareAt);
    const away = target ? distance(target.at, group.at) : Infinity;
    const guns = group.men.filter(hasGun);
    if (isMusketeer(group.type) && cavalryNear !== (group.formation === 'square')) {
      give({ kind: 'form', formation: cavalryNear ? 'square' : 'line' });
    } else if (target && skill.bayonets && isMusketeer(group.type) && group.type !== 'riflemen' && away < BAYONET_DISTANCE && !cavalryNear && target.men.length < group.men.length * 0.8) {
      give({ kind: 'charge' });
    } else if (target && away <= STATS[group.type].range * 0.75 && hasClearShot(battle, guns, target)) {
      // Halt an advance once in range, then work through the drill one step at a time.
      const most = (test: (s: Soldier) => boolean) => guns.filter(test).length > guns.length / 2;
      if (group.formation === 'square' && moving) continue;
      if (most((s) => s.wanted === 'march')) give({ kind: 'ready' });
      else if (most((s) => s.drill === 'aim')) give({ kind: 'fire' });
      else if (most((s) => !s.loaded && s.reloadLeft === 0)) give({ kind: 'reload' });
      else if (most((s) => s.wanted === 'ready' && s.loaded)) give({ kind: 'aim' });
    } else if (!moving) {
      if (target && away <= STATS[group.type].range * 0.75) give({ kind: 'move', ...target.at }); // around whatever is in the way
      else if (target) {
        give({ kind: 'attack', regiment: target.id });
        give({ kind: 'atWill', on: false }); // it works through the drill itself, as fast as its skill allows
      } else give({ kind: 'move', ...advancePoint(battle, side, group, army, infantry) });
    }
  }

  // Bands follow close behind the infantry, so the men can hear them.
  for (const band of all.filter((g) => g.type === 'band')) {
    if (!infantry.length) break;
    const front = middle(infantry.map((g) => g.at));
    const toHome = Math.max(1, distance(front, CORNER[side]));
    const post = { x: front.x + ((CORNER[side].x - front.x) / toHome) * 9, z: front.z + ((CORNER[side].z - front.z) / toHome) * 9 };
    if (distance(band.at, post) > 7 && !band.men.some((s) => s.goal)) order(band, { kind: 'move', ...post });
  }

  const general = all.find((g) => g.type === 'general');
  if (general) commandGeneral(general, army, infantry, enemies, side, (what) => order(general, what));
}

/** The general follows behind his infantry and keeps out of reach. With no army left, he makes a last charge. */
function commandGeneral(general: Group, army: Group[], infantry: Group[], enemies: Group[], side: Side, give: (what: Command) => void) {
  const home = CORNER[side];
  const leader = general.men.find((s) => s.role === 'leader');
  if (!leader) return;
  const threat = nearest(leader, enemies);
  if (army.length === 0) {
    if (threat && leader.chase === null) give({ kind: 'charge' });
    else if (!threat && !leader.goal) give({ kind: 'move', x: -home.x * 0.6, z: -home.z * 0.6 });
    return;
  }
  const front = middle((infantry.length ? infantry : army).map((g) => g.at));
  const toHome = Math.max(1, distance(front, home));
  const behind = Math.min(24, toHome);
  let post = clampToMap({ x: front.x + ((home.x - front.x) / toHome) * behind, z: front.z + ((home.z - front.z) / toHome) * behind });
  if (threat && distance(threat.at, leader) < DANGER) {
    const d = Math.max(1, distance(threat.at, leader));
    post = clampToMap({ x: leader.x + ((leader.x - threat.at.x) / d) * 18, z: leader.z + ((leader.z - threat.at.z) / d) * 18 });
  }
  if (distance(leader, post) > 6 && (!leader.goal || distance(leader.goal, post) > 8)) give({ kind: 'move', ...post });
}

/** Whether enough of these men can shoot at the target without a building in the way. */
const hasClearShot = (battle: Battle, guns: Soldier[], target: Group) => guns.filter((s) => !battle.ground.isBlocked(s, target.at)).length >= guns.length / 3;

function pickTarget(battle: Battle, skill: Skill, group: Group, enemies: Group[], infantry: Group[]): Group | null {
  if (!isMounted(group.type)) return nearest(group.at, enemies);
  const general = battle.time > skill.huntsAfter || infantry.length === 0 ? enemies.find((e) => e.type === 'general') : undefined;
  if (general && distance(general.at, group.at) < PRIZE_DISTANCE) return general;
  const reloading = (e: Group) => e.men.filter((s) => s.reloadLeft > 1).length > e.men.length / 2;
  // Cavalry leaves squares and strong infantry alone.
  return nearest(group.at, enemies.filter((e) =>
    e.type !== 'general' && (!isMusketeer(e.type) || (e.formation !== 'square' && (e.men.length < skill.preysOn || (skill.rushesReloaders && reloading(e))))) &&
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
  // First take the nearest hill, then the enemy's corner, then the other two.
  const [hill, ...others] = battle.ground.spec.hills;
  const height = others.reduce((best, h) => (distance(h, group.at) < distance(best, group.at) ? h : best), hill);
  if (battle.time < 65) return clampToMap({ x: height.x, z: height.z + place * 0.7 });
  const [x, z] = [[0, 0], [0.7, 0.7], [0.75, -0.6], [-0.75, 0.6], [0.8, 0.8]][Math.floor(battle.time / 65) % 5];
  return clampToMap({ x: ahead * MAP.halfWidth * x - (group.type === 'artillery' ? ahead * 14 : 0), z: ahead * MAP.halfDepth * z + place });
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
