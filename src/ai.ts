// The computer commander. It only knows about enemies its men can see, and gives the same orders as a player.
import type { Formation } from './formation';
import type { Plan } from './battlefields';
import { MAP, clampToMap, distance, type Point } from './map';
import {
  CORNER, PAIR_SLOTS, SLOTS, STATS, commandedBy, atTruce, closest, crewOf, giveOrder, hasGun, armyMorale, isBattery, isMounted, isMusketeer, isRoomy, isRouting, middle,
  type Battle, type Command, type Loadout, type Side, type Soldier, type UnitType,
} from './sim';

export const AI_LOADOUTS: Loadout[] = [
  ['infantry', 'infantry', 'infantry', 'sappers', 'artillery', 'lancers', 'sabers', 'band'],
  ['infantry', 'infantry', 'artillery', 'sappers', 'infantry', 'sabers', 'band', 'riflemen'],
  ['infantry', 'infantry', 'infantry', 'mercenaries', 'sabers', 'lancers', 'artillery', 'band'],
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

const MORE: Loadout = ['infantry', 'riflemen', 'mercenaries', 'sabers', 'lancers']; // what a computer adds in the testing setting
const HALVES: Loadout[] = [['infantry', 'infantry', 'sabers', 'artillery'], ['infantry', 'riflemen', 'lancers', 'band'], ['infantry', 'mercenaries', 'sabers', 'riflemen']]; // for one of a pair
export function pickArmy(difficulty: Difficulty, slots = SLOTS): Loadout {
  const pick = (from: Loadout[]) => from[Math.floor(Math.random() * from.length)], army = slots <= PAIR_SLOTS ? pick(HALVES) : [...pick(AI_LOADOUTS), ...MORE].slice(0, slots);
  const { legions } = SKILLS[difficulty === 'idle' ? 'medium' : difficulty];
  return army.map((slot, i) => (i < Math.ceil((legions * army.length) / SLOTS) ? slot : null));
}
/** What the computer holds back to call in when the battle turns against it. */
export function pickReserves(difficulty: Difficulty, slots = 1): Loadout {
  return Array.from({ length: slots }, () => (difficulty === 'idle' ? null : Math.random() < 0.5 ? 'infantry' : 'sabers'));
}
/** Whether a computer of this difficulty makes a decision on this tick. */
export function thinksNow(difficulty: Difficulty, tick: number, tickSeconds: number): boolean {
  return difficulty !== 'idle' && tick % Math.round(SKILLS[difficulty].thinkEvery / tickSeconds) === 0;
}

const CALLS_RESERVES_BELOW = 0.6; // morale
const READS_FOR = 9; // a truce lapses 12 seconds after it is offered, so he answers after about 3
const TRUCE_BELOW = { agrees: 0.7, asks: 0.35 }; // morale: a computer that is winning won't stop
interface Group { id: number; type: UnitType; men: Soldier[]; at: Point; formation: Formation }

/** Gives fresh orders to the whole army. */
/** Where each computer last saw the enemy, so that it goes there when it loses sight of him. */
const lastSeen = new WeakMap<Battle, Partial<Record<Side, Point>>>();
const HOUSES = { near: 14, least: 22, hold: 60, spare: 10 }; // when a legion sends men into a house, and how close the enemy has to be for them to stay
/** Remembers the enemy's general if he is in sight, or else his largest legion. A place is forgotten once someone has looked there. */
function remember(battle: Battle, side: Side, enemies: Group[], army: Group[]) {
  const known = lastSeen.get(battle) ?? {};
  lastSeen.set(battle, known);
  if (enemies.length) known[side] = (enemies.find((e) => e.type === 'general') ?? enemies.reduce((a, b) => (b.men.length > a.men.length ? b : a))).at;
  else if (known[side] && army.some((g) => distance(g.at, known[side]!) < 14)) delete known[side];
}

/** With a `partner`, a human who shares his side, it leaves truces to him. */
export function commandArmy(battle: Battle, side: Side, difficulty: Difficulty = 'medium', seat = 0, partner = false) {
  if (difficulty === 'idle') return;
  const seats = commandedBy(battle, side, seat);
  if (!seats.length) return;
  const skill = SKILLS[difficulty], { offer, next } = battle.truce, spirit = armyMorale(battle, side);
  if (atTruce(battle)) return; // its men rest
  if (partner) { /* his friend decides */ } else if (offer && offer.side !== side) { if (battle.time > offer.until - READS_FOR) giveOrder(battle, side, [], { kind: spirit < TRUCE_BELOW.agrees ? 'truce' : 'refuse' }); }
  else if (spirit < TRUCE_BELOW.asks && !offer && battle.time >= next) giveOrder(battle, side, [], { kind: 'truce' });
  if (battle.reserves[side].some((legion) => seats.includes(legion.seat)) && spirit < CALLS_RESERVES_BELOW) giveOrder(battle, side, [], { kind: 'reinforce' }, seats);
  const enemies = groups(battle, (s) => s.side !== side && battle.seen[side].has(s.id));
  // Men in a house stay there as long as the enemy is close.
  const all = groups(battle, (s) => s.side === side && seats.includes(s.seat) && (s.house === null || !enemies.some((e) => distance(e.at, s) < HOUSES.hold)));
  const army = all.filter((g) => g.type !== 'general' && g.type !== 'band');
  remember(battle, side, enemies, army.length ? army : all);
  const infantry = army.filter((g) => isMusketeer(g.type));
  const order = (group: Group, what: Command) => giveOrder(battle, side, group.men.map((s) => s.id), what, seats);

  for (const group of army) {
    const give = (what: Command) => order(group, what);
    if (battle.ground.spec.siege && besiege(battle, side, group, army, enemies, give)) continue;
    if (battle.ground.spec.mountain && !battle.ground.spec.uneven?.plan && storm(battle, side, group, army, enemies, give)) continue;
    if (battle.ground.spec.uneven?.plan && keepTo(battle, battle.ground.spec.uneven.plan, side, group, army, enemies, give)) continue;
    if (group.type === 'sappers' && army.length > 1) { commandSappers(battle, side, group, army, enemies, infantry, give); continue; }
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
    // On the way to a fight, some men take a house that stands between them and the enemy.
    const house = target && skill.thinkEvery < 3 && isMusketeer(group.type) && group.men.length >= HOUSES.spare && away > HOUSES.least && away < HOUSES.hold ? battle.ground.houseNear(group.at, HOUSES.near) : null;
    if (house !== null && !battle.houses.has(house) && !battle.soldiers.some((s) => s.house === house)) {
      const { x, z } = battle.ground.buildings[house];
      if (distance(target!.at, { x, z }) > HOUSES.least) { give({ kind: 'enter', x, z }); continue; }
    }
    const guns = group.men.filter(hasGun);
    if (isMusketeer(group.type) && cavalryNear !== (group.formation === 'square')) {
      give({ kind: 'form', formation: cavalryNear ? 'square' : 'line' });
    } else if (target && skill.bayonets && isMusketeer(group.type) && group.type !== 'riflemen' && away < BAYONET_DISTANCE && !cavalryNear && target.men.length < group.men.length * 0.8) {
      give({ kind: 'charge' });
    } else if (target && away <= STATS[group.type].range * 0.75 && hasClearShot(battle, guns, target)) {
      // Halt an advance once in range, then work through the drill one step at a time.
      const most = (test: (s: Soldier) => boolean) => guns.length > 0 && guns.filter(test).length >= guns.length / 2; // half is enough, or the last two would wait for each other
      if (group.formation === 'square' && moving) continue;
      if (most((s) => s.wanted === 'march')) give({ kind: 'ready' });
      else if (most((s) => s.drill === 'aim')) give({ kind: 'fire' });
      else if (most((s) => !s.loaded && s.reloadLeft === 0)) give({ kind: 'reload' });
      else if (most((s) => s.wanted === 'ready' && s.loaded)) give({ kind: 'aim' });
    } else if (!moving) {
      const spot = group.type === 'artillery' && target && away < GUN_SPOT.worth ? clearSpot(battle, group, target, enemies) : null;
      if (spot) give({ kind: 'move', ...spot });
      else if (target && away <= STATS[group.type].range * 0.75) give({ kind: 'move', ...target.at }); // around whatever is in the way
      else if (target) {
        give({ kind: 'attack', regiment: target.id });
        give({ kind: 'atWill', on: false }); // it works through the drill itself, as fast as its skill allows
      } else give({ kind: 'move', ...advancePoint(battle, side, group, army, infantry) });
    }
  }

  // Foot soldiers take over cannons that stand without a crew, if nobody is about to overrun them.
  for (const gun of battle.soldiers.filter((s) => s.side === side && seats.includes(s.seat) && s.role === 'gun')) {
    if (crewOf(battle, gun).length >= 2 || enemies.some((e) => distance(e.at, gun) < NEW_CREW.safe)) continue;
    const helpers = nearest(gun, infantry.filter((g) => g.men.length >= NEW_CREW.spare));
    if (helpers && distance(helpers.at, gun) < NEW_CREW.reach) order(helpers, { kind: 'crew', gun: gun.id });
  }

  // Bands follow close behind the infantry, so the men can hear them.
  for (const band of all.filter((g) => g.type === 'band')) {
    if (!infantry.length) break;
    const front = middle(infantry.map((g) => g.at));
    const toHome = Math.max(1, distance(front, CORNER[side]));
    const post = { x: front.x + ((CORNER[side].x - front.x) / toHome) * 9, z: front.z + ((CORNER[side].z - front.z) / toHome) * 9 };
    if (distance(band.at, post) > 7 && !band.men.some((s) => s.goal)) order(band, { kind: 'move', ...post });
  }

  const general = all.find((g) => isLed(g));
  // A general whose army holds its ground stays behind it, until the enemy gets close.
  const { uneven } = battle.ground.spec;
  if (general && uneven?.plan) { if (uneven.plan.holder === side && army.length && battle.time < uneven.plan.until && !enemies.some((e) => distance(e.at, general.at) < DANGER)) return; }
  // A general in his stronghold stays there until the enemy is inside too.
  else   if (general && uneven?.defender === side && army.length && !enemies.some((e) => battle.ground.isInCity(e.at) || battle.ground.isAtop(e.at))) return;
  if (general) commandGeneral(battle, general, army, infantry, enemies, side, (what) => order(general, what));
}

const SIEGE = { camp: -17, storm: 260, oneHole: 115, sortie: 200, sally: 24, inside: 9, wallPosts: [[21, 12], [21, -12], [25, 30], [25, -30], [32, 52], [32, -52]] as [number, number][] };
/** Orders for a legion at a walled city. Returns false once it should simply fight, as on any other field. */
function besiege(battle: Battle, side: Side, group: Group, army: Group[], enemies: Group[], give: (what: Command) => void): boolean {
  const { ground } = battle, { defender, gate } = ground.spec.uneven!, moving = group.men.some((s) => s.goal && s.role !== 'crew');
  const near = nearest(group.at, enemies), isFoot = isMusketeer(group.type), peers = army.filter((g) => isMusketeer(g.type) === isFoot && g.type !== 'artillery' && isMounted(g.type) === isMounted(group.type)), place = peers.indexOf(group);
  if (side === defender) {
    if (enemies.some((e) => ground.isInCity(e.at) && distance(e.at, group.at) < 45)) return false; // they are in: everyone to the breach
    if (battle.time > SIEGE.sortie) return false; // the storm has failed: out of the gate and finish them
    if (isMounted(group.type)) return true; // the horsemen wait in the square
    const batteries = army.filter((g) => g.type === 'artillery');
    const [x, z] = isFoot ? SIEGE.wallPosts[place % SIEGE.wallPosts.length] : [35, batteries.indexOf(group) * 7];
    const post = isFoot ? ground.onWall({ x, z }, 2) : { x, z };
    if (distance(group.at, post) > 5) { if (!moving) give({ kind: 'move', x: post.x, z: post.z }); }
    else if (group.men.some((s) => hasGun(s) && !s.atWill)) give({ kind: 'atWill', on: true });
    return true;
  }
  if (ground.isInCity(group.at)) return false;
  if (near && distance(near.at, group.at) < SIEGE.sally && !ground.isInCity(near.at)) return false; // a sally
  const guns = army.filter((g) => g.type === 'artillery'), isOpen = ground.breaches.length > 1 || (ground.breaches.length === 1 && battle.time > SIEGE.oneHole);
  if (group.type === 'artillery') {
    // First one side of the gate, then the other.
    const half = guns.indexOf(group) % 2 ? -1 : 1, target = [half, -half].map((h) => ground.onWall({ x: gate.x, z: gate.z + h * 12 }, 0)).find((p) => ground.toRampart(p) < 1.5);
    if (!target) return false;
    if (!group.men.some((s) => s.bombard)) give({ kind: 'bombard', x: target.x, z: target.z });
    return true;
  }
  if (!isOpen && guns.length && battle.time < SIEGE.storm) { // wait out of musket range until the wall is down
    const camp = { x: SIEGE.camp - (isFoot ? 0 : 14), z: (place - (peers.length - 1) / 2) * 17 };
    if (distance(group.at, camp) > 9 && !moving) give({ kind: 'move', ...camp });
    return true;
  }
  // Storm the nearest way in, and form up again behind it.
  const way = closest(group.at, [...ground.breaches, gate])!, within = ground.onWall(way, SIEGE.inside);
  if (isFoot && group.formation !== 'column') give({ kind: 'form', formation: 'column' });
  if (!group.men.some((s) => s.goal && distance(s.goal, within) < 14)) give({ kind: 'move', x: within.x, z: within.z });
  return true;
}

const FORT = {
  camp: -14, storm: 55, cavalry: 120, sortie: 260, near: 22, shoot: 0.75, inside: 14, // where the attackers wait and until when, and when the defenders come down
  posts: [[44, -9], [47, 20], [50, 7], [56, -14], [58, 16], [60, 2]] as [number, number][], guns: [[44, 4], [44, 12]] as [number, number][], goats: [[8, -50], [66, -52], [77, -21]] as [number, number][],
};
/** Orders for a legion at the mountain fort. Returns false once it should simply fight. */
function storm(battle: Battle, side: Side, group: Group, army: Group[], enemies: Group[], give: (what: Command) => void): boolean {
  const { ground } = battle, { defender, gate } = ground.spec.uneven!, moving = group.men.some((s) => s.goal && s.role !== 'crew'), isFoot = isMusketeer(group.type), near = nearest(group.at, enemies);
  const peers = army.filter((g) => isMusketeer(g.type) === isFoot && isMounted(g.type) === isMounted(group.type)), place = peers.indexOf(group), go = ([x, z]: [number, number]) => { if (distance(group.at, { x, z }) > 5 && !moving) give({ kind: 'move', x, z }); };
  if (side === defender) {
    if (battle.time > FORT.sortie || enemies.some((e) => ground.isAtop(e.at)) || (near && distance(near.at, group.at) <= (isMounted(group.type) ? 0 : STATS[group.type].range * FORT.shoot))) return false;
    if (isFoot && group.formation !== 'line') give({ kind: 'form', formation: 'line' });
    else if (!isMounted(group.type)) go(isFoot ? FORT.posts[place % FORT.posts.length] : FORT.guns[place % FORT.guns.length]);
    return true;
  }
  if (group.type === 'artillery' || ground.isAtop(group.at) || (near && !ground.isAtop(near.at) && distance(near.at, group.at) < FORT.near)) return false;
  // One legion on foot slips through the woods to the goat path. The others wait below, then storm the gate.
  const sneaks = isFoot && peers.length > 2 && place === 0;
  if (!sneaks && battle.time < (isFoot ? FORT.storm : FORT.cavalry)) { go([FORT.camp - (isFoot ? 0 : 16), (place - (peers.length - 1) / 2) * 15]); return true; }
  if (isFoot && group.formation !== 'column') give({ kind: 'form', formation: 'column' });
  const [x, z] = sneaks ? FORT.goats.find(([x]) => group.at.x < x - 6) ?? FORT.goats.at(-1)! : [gate.x + FORT.inside, gate.z], to = { x, z };
  if (!group.men.some((s) => s.goal && distance(s.goal, to) < 12)) give({ kind: 'move', ...to });
  return true;
}

/** Orders for a legion on an uneven map with a plan. Returns false once it should simply fight. */
function keepTo(battle: Battle, plan: Plan, side: Side, group: Group, army: Group[], enemies: Group[], give: (what: Command) => void): boolean {
  if (battle.time > plan.until) return false;
  const near = nearest(group.at, enemies), away = near ? distance(near.at, group.at) : Infinity, isFoot = isMusketeer(group.type), isGun = isBattery(group.type);
  if (away <= (isMounted(group.type) ? 26 : STATS[group.type].range * 0.75)) return false;
  const peers = army.filter((g) => isMusketeer(g.type) === isFoot && isBattery(g.type) === isGun), place = peers.indexOf(group), moving = group.men.some((s) => s.goal && s.role !== 'crew');
  const go = (to: Point) => { if (distance(group.at, to) > 6 && !moving) give({ kind: 'move', x: to.x, z: to.z }); return true; };
  const pick = <T>(posts: T[]) => posts[place % posts.length];
  if (isGun) return go(pick(plan.guns[side]));
  if (side === plan.holder) return go(pick(isFoot ? plan.foot : plan.horse));
  if (!plan.ways.length) return false;
  // On to the last place along the way that is no farther off than it is from the one before.
  const way = pick(isFoot || !battle.ground.spec.mountain ? plan.ways : plan.ways.slice(0, 1)); // horses can't climb a goat path
  let next = 0;
  way.forEach((p, i) => { if (i && distance(group.at, p) < distance(way[i - 1], p) + 5) next = i; });
  if (!group.men.some((s) => s.goal && distance(s.goal, way[next]) < 14) && distance(group.at, way[next]) > 6) give({ kind: 'move', x: way[next].x, z: way[next].z });
  return true;
}

const SEARCH = [[0.6, 0.6], [0, 0], [-0.6, -0.6], [-0.6, 0.6], [0, 0], [0.6, -0.6]]; // parts of the field, from its middle to its edges
/** The general follows behind his infantry and keeps out of reach. With no army left, he makes a last charge. */
function commandGeneral(battle: Battle, general: Group, army: Group[], infantry: Group[], enemies: Group[], side: Side, give: (what: Command) => void) {
  const home = CORNER[side];
  const leader = general.men.find((s) => s.role === 'leader');
  if (!leader) return;
  const threat = nearest(leader, enemies);
  if (army.length === 0) {
    if (threat && leader.chase === null) give({ kind: 'charge' });
    else if (!threat && !leader.goal) {
      // To where he last saw the enemy, or else from one part of the field to the next until he finds him. The two sides go around differently, or they could chase each other forever.
      const known = lastSeen.get(battle)?.[side], [x, z] = SEARCH[Math.floor(battle.time / (side === 'west' ? 45 : 70)) % SEARCH.length];
      give({ kind: 'move', ...(known ?? { x: MAP.halfWidth * x, z: MAP.halfDepth * z }) });
    }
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

/** Whether enough of these men can shoot at the target without a building in the way, or for a cannon, a tree. */
const hasClearShot = (battle: Battle, guns: Soldier[], target: Group) => guns.filter((s) => isClearFrom(battle, s, target, s.type === 'artillery')).length >= guns.length / 3;
const isClearFrom = ({ ground }: Battle, p: Point, target: Group, trees: boolean) => !ground.isBlocked(p, target.at) && !(trees && ground.treesBetween(p, target.at).length);
/** Where a battery looks for a clear shot: so far around it, no closer to an enemy than `safe`, and only at a target within `worth`. */
const GUN_SPOT = { near: 8, far: 36, safe: 26, worth: 75 };
function clearSpot(battle: Battle, group: Group, target: Group, enemies: Group[]): Point | null {
  const { ground } = battle, spots: Point[] = [];
  for (let out = GUN_SPOT.near; out <= GUN_SPOT.far && !spots.length; out += 7) for (let i = 0; i < 12; i++) {
    const p = { x: group.at.x + Math.sin((i / 12) * Math.PI * 2) * out, z: group.at.z + Math.cos((i / 12) * Math.PI * 2) * out };
    if (distance(p, clampToMap(p)) > 0.1 || ground.outside(p, 2) !== p || ground.inWoods(p) || ground.marshDepth(p) < 1) continue;
    if (distance(p, target.at) > STATS.artillery.range * 0.72 || enemies.some((e) => distance(e.at, p) < GUN_SPOT.safe)) continue;
    if (isClearFrom(battle, p, target, true)) spots.push(p);
  }
  return closest(target.at, spots);
}

/** What a computer's sappers do: a second way over a river, stakes in front of its guns, and trees for more timber. Otherwise they keep behind the others. */
const TOILS = { danger: 20, calm: 45, bridges: 2, apart: 22, toRiver: 100, reach: 60, stakes: [7, 9.5, 5.5], guarded: 11, trees: 30 };
function commandSappers(battle: Battle, side: Side, group: Group, army: Group[], enemies: Group[], infantry: Group[], give: (what: Command) => void) {
  const { ground } = battle, left = battle.regiments.get(group.id)!.works, close = (p: Point, reach: number) => enemies.some((e) => distance(e.at, p) < reach);
  const home = CORNER[side], back = (from: Point, far: number) => { const d = distance(from, home) || 1; return clampToMap({ x: from.x + ((home.x - from.x) / d) * far, z: from.z + ((home.z - from.z) / d) * far }); };
  if (close(group.at, TOILS.danger)) { // nobody builds under their swords
    const away = back(group.at, 22);
    if (!group.men.some((s) => s.goal && !s.digs)) give({ kind: 'move', ...away });
    return;
  }
  if (group.men.some((s) => s.digs)) return;
  if (left > 0) {
    const crossings = ground.reaches.filter((r) => r.kind === 'bridge'), middles = crossings.map((r) => middle([r.from, r.to]));
    if (crossings.filter((r) => r.timber).length < TOILS.bridges) {
      const sites = ground.reaches.filter((r) => r.kind === 'deep').flatMap(({ from, to }) => [0.2, 0.5, 0.8].map((t) => ({ x: from.x + (to.x - from.x) * t, z: from.z + (to.z - from.z) * t })))
        .filter((p) => middles.every((m) => distance(m, p) > TOILS.apart) && distance(p, group.at) < TOILS.toRiver && !close(p, TOILS.calm * 0.7) && ground.bridgeSite(p, group.at));
      const site = closest(group.at, sites);
      if (site) return give({ kind: 'bridge', x: site.x, z: site.z });
    }
    for (const guns of army.filter((g) => g.type === 'artillery' && distance(g.at, group.at) < TOILS.reach && g.men.filter((s) => s.goal).length < 3)) {
      const enemy = nearest(guns.at, enemies)?.at ?? lastSeen.get(battle)?.[side];
      if (!enemy || distance(enemy, guns.at) < TOILS.calm * 0.6) continue;
      if (ground.walls.some((w) => w.stakes && distance(middle([w.from, w.to]), guns.at) < TOILS.guarded)) continue;
      const heading = Math.atan2(enemy.x - guns.at.x, enemy.z - guns.at.z);
      for (const ahead of TOILS.stakes) {
        const p = { x: guns.at.x + Math.sin(heading) * ahead, z: guns.at.z + Math.cos(heading) * ahead };
        if (isRoomy(ground.bankSite(p, heading))) return give({ kind: 'dig', ...p, heading, stakes: true });
      }
    }
  } else {
    const tree = !close(group.at, TOILS.calm) && ground.treeNear(group.at, TOILS.trees);
    if (tree) return give({ kind: 'chop', x: tree.x, z: tree.z });
  }
  const others = army.filter((g) => g.type === 'artillery').concat(infantry), lead = others[0];
  if (!lead) return;
  const post = back(lead.at, 9);
  if (distance(group.at, post) > 9 && !group.men.some((s) => s.goal)) give({ kind: 'move', ...post });
}

/** Whether a general rides with these men, and not just the guards of one who fell. */
const isLed = (group: Group) => group.men.some((s) => s.role === 'leader');
function pickTarget(battle: Battle, skill: Skill, group: Group, enemies: Group[], infantry: Group[]): Group | null {
  if (!isMounted(group.type)) return nearest(group.at, enemies);
  const general = battle.time > skill.huntsAfter || infantry.length === 0 ? enemies.find(isLed) : undefined;
  if (general && distance(general.at, group.at) < PRIZE_DISTANCE) return general;
  const reloading = (e: Group) => e.men.filter((s) => s.reloadLeft > 1).length > e.men.length / 2;
  // Cavalry leaves squares and strong infantry alone.
  return nearest(group.at, enemies.filter((e) =>
    e.type !== 'general' && (!isMusketeer(e.type) || (e.formation !== 'square' && (e.men.length < skill.preysOn || (skill.rushesReloaders && reloading(e))))) &&
    (infantry.length === 0 || infantry.some((i) => distance(i.at, e.at) <= SUPPORT_DISTANCE))));
}

/** Where to go while no enemy is in sight: across the field in a broad front, then searching the edges. */
const NEW_CREW = { safe: 30, reach: 35, spare: 10 };
const TAKES_HILL = 65, SEARCHES = 100; // seconds
function advancePoint(battle: Battle, side: Side, group: Group, army: Group[], infantry: Group[]): Point {
  const ahead = side === 'west' ? 1 : -1;
  if (isMounted(group.type) && infantry.length) {
    const front = middle(infantry.map((g) => g.at));
    return clampToMap({ x: front.x - ahead * 8, z: front.z + (group.at.z > front.z ? 24 : -24) });
  }
  const peers = army.filter((g) => g.type === group.type);
  const place = (peers.indexOf(group) - (peers.length - 1) / 2) * 20;
  // First take the nearest hill, or the middle where there is none, then the enemy's corner. If he isn't there, search the other corners and the middle, with time to walk to each.
  const [hill, ...others] = battle.ground.spec.hills;
  const height = !hill ? { x: 0, z: 0 } : others.reduce((best, h) => (distance(h, group.at) < distance(best, group.at) ? h : best), hill);
  if (battle.time < TAKES_HILL) return clampToMap({ x: height.x, z: height.z + place * 0.7 });
  const known = lastSeen.get(battle)?.[side];
  if (known) return clampToMap({ x: known.x, z: known.z + place * 0.5 });
  const [x, z] = [[0.8, 0.8], [0.75, -0.6], [-0.75, 0.6], [0, 0]][Math.floor((battle.time - TAKES_HILL) / SEARCHES) % 4];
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
