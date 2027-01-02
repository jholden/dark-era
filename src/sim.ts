// Battle rules for individual soldiers. No networking or drawing here.
// Randomness comes from the battle's own seed, so a battle can be replayed exactly.
import { CLEAR, STORM, clarity, stormAt, stormKind, type NightEyes, type Weather } from './weather';
import { formationSlots, type Formation, type Slot } from './formation';
import type { MapId } from './battlefields';
import { BANK, DOOR, TREE_CLICK, WALL_CLICK, RIVER, MAP, clampToMap, distance, groundOf, lookouts, randomFrom, type Ground, type Point, type Mark, type Post, type Tree } from './map';

export type Side = 'west' | 'east';
export const SLOT_TYPES = ['infantry', 'riflemen', 'mercenaries', 'sabers', 'lancers', 'artillery', 'mortars', 'sappers', 'band'] as const;
export type SlotType = (typeof SLOT_TYPES)[number];
export type UnitType = SlotType | 'general'; // the general's own party: himself, his bodyguard and his banner
export const MUSICIANS = ['drummer', 'bugler', 'hornist', 'trumpeter'] as const;
export type Role = 'soldier' | 'flag' | 'crew' | 'gun' | 'leader' | 'guard' | (typeof MUSICIANS)[number];
/** What fills each of a player's slots. */
export type Loadout = (SlotType | null)[];
export type Drill = 'march' | 'ready' | 'aim';

export interface Soldier extends Point {
  id: number;
  side: Side;
  type: UnitType;
  role: Role;
  regiment: number;
  seat: number; // which general of his side he belongs to: 0, or 1 for the second of a pair
  banner: number; // which of his army's flags his regiment follows
  height: number; // 1 is average
  pace: number; // 1 is average
  heading: number;
  hp: number;
  formation: Formation;
  rank: number;
  goal: (Point & { heading: number }) | null;
  onward: { goal: Point & { heading: number }; by: number } | null; // where he marches next, once his regiment has changed formation on the way or time is up
  chase: number | null; // regiment being charged
  attacking: boolean; // on foot, advancing to attack: he takes on enemies he meets on the way
  charging: boolean; // running at the enemy with bayonet, lance or sword
  sweep: number; // how sharply a horseman's charge curves, and to which side: positive when he swings out to his right, 0 when he goes straight
  route: { to: Point; next: Point; until: number } | null; // the way he is taking around something, so he needn't look again at every step
  arriving: boolean; // still marching in out of the mist, from beyond the edge of the map
  through: (Point & { until: number }) | null; // a horseman breaking through the enemy: the spot behind them where he pulls up and turns
  momentum: number; // seconds spent charging, which makes the first blow count
  task: 'haul' | 'lift' | 'wheel' | 'trail' | 'fetch' | 'carry' | 'load' | 'wait' | 'ram' | 'ears' | null; // what a crewman's hands are doing at his gun
  mans: number | null; // the cannon he is running to, to take the place of its fallen crew
  serves: number | null; // the gun a crewman works, or the general a guard protects
  drill: Drill;
  wanted: Drill;
  stageLeft: number;
  fireIn: number | null; // seconds until he pulls the trigger, once ordered to fire
  atWill: boolean;
  loaded: boolean;
  reloadLeft: number; // seconds until he has finished loading, once he has begun
  strikeLeft: number;
  striking: number; // seconds left of the strike animation
  post: Point | null; // the spot he stands on, so he can step back after letting someone pass
  glance: number; // how far he has turned from his front, to look at someone passing
  stumble: number; // seconds left of tripping over his feet and catching up again
  fatigue: number; // from 0 to 1
  digs: Labor | null; // what a sapper is working on
  house: number | null; // the house he goes into or holds, by its place among the buildings of the map
  within: number | null; // the house he is in
  window: number | null; // the one he stands at
  station: number | null; // the window he was told to keep
  doorway: { house: number; out: boolean; ahead: number | null } | null; // the door he is going through, and how far outside it he is; null until he has reached it
  shutting: boolean; // the door behind him
  bombard: Point | null; // the spot on a city wall that a gun is breaking down
  firedAt: number; // when he last did, because at night the flash gives him away
  heard: { at: number; changes: Partial<Soldier> } | null; // an order that he is about to act on
}

/** Something sappers build or tear down, shared by everyone who works on it. `left` is how many seconds one man would still need. */
export interface Labor { at: Point; left: number; mark: Mark; bill?: Bill; tree?: Tree }
/** Everything that one order builds. It is paid for once, when its first part is done. */
interface Bill { paid: boolean; parts: Labor[] }
/** What a house has been through: how far the enemy is with breaking in, in seconds of one man's work, and how many cannonballs have hit it. */
interface Held { breakIn: number; hits: number; door: number; busy: number; last: number | null } // `door` is how far it is open, from 0 to 1, `busy` until when nobody else can go through, and `last` who came in last and shuts it
export interface Regiment { id: number; side: Side; seat: number; type: UnitType; size: number; morale: number; routing: boolean; calmFor: number; lostFlag: boolean; steady: boolean; works: number } // `works` is how much more a legion of sappers has the tools and timber to build

/** Orders that carry no details. */
export const PLAIN_ORDERS = ['stop', 'face', 'ready', 'aim', 'fire', 'reload', 'charge', 'reinforce', 'draw', 'agree', 'refuse'] as const; // `draw` offers one, and the last two answer the enemy's
export type Command =
  | { kind: 'move'; x: number; z: number }
  | { kind: 'attack'; regiment: number }
  | { kind: 'bombard'; x: number; z: number } // breaks down a city wall there
  | { kind: 'man'; x: number; z: number } // foot soldiers line the low wall there
  | { kind: 'enter'; x: number; z: number } // foot soldiers go into the house there
  | { kind: 'break' | 'bridge' | 'chop'; x: number; z: number } // sappers break down the wall there, or lay a bridge over the river
  | { kind: 'dig'; x: number; z: number; heading: number; stakes: boolean } // sappers throw up an earth wall there, with its ditch on that side, or plant a row of stakes that point that way
  | { kind: 'window'; window: number } // one man in a house keeps to that window
  | { kind: 'crew'; gun: number } // foot soldiers take over a cannon that has lost its men
  | { kind: 'form'; formation: Formation }
  | { kind: 'atWill'; on: boolean }
  | { kind: (typeof PLAIN_ORDERS)[number] };

export interface Shot { from: number; kind: 'musket' | 'cannon' | 'canister' | 'shell'; x: number; z: number; heading: number; reach: number }
export interface Events { shots: Shot[]; deaths: number[]; clashes: Point[]; flags: { by: number; from: number }[]; marks: Mark[]; kills: { by: number; of: number }[]; parries: number[]; crews: number[]; blasts: Point[] } // flags: who took one up, and which fallen man had it

/** An offer of a draw, and when it was made. `next` is when one may be offered again, and `ends` when the battle is over because both agreed. */
export interface Draw { offer: { side: Side; at: number } | null; next: number; ends: number | null }
/** Who won, if anyone did. */
export type Outcome = Side | 'draw';
/** A legion on its way into battle, and the seat of its general. */
export interface Posted { type: SlotType; seat: number; banner: number }
export interface Battle {
  weather: Weather;
  night: boolean;
  wind: { bearing: number; next: number; shiftsAt: number };
  draw: Draw;
  shells: (Point & { at: number; by: number })[]; // in the air, and when and where they come down
  surrender: { side: Side; at: number; reason: string } | null; // `at` is when it ends the battle
  firstBanner: number;
  casualties: Record<Side, number>;
  soldiers: Soldier[];
  lastId: number; // of the newest soldier, so nobody ever gets the number of a dead man
  crowd: Grid; // where everyone was when this step began
  fallenFlags: (Point & { from: number; regiment: number; at: number })[]; // lying on the ground, and when someone notices
  regiments: Map<number, Regiment>;
  houses: Map<number, Held>; // those that men have been in
  /** Ids of the enemies each side can see right now. */
  seen: Record<Side, Set<number>>;
  ground: Ground;
  /** Legions each side has still to call in. */
  reserves: Record<Side, Posted[]>;
  countdown: number; // seconds until the horn sounds and the armies may move
  time: number; // seconds fought
  leaders: Record<Side, Soldier[]>; // one for each general, by his seat
  oneNation: Record<Side, boolean>; // whether both generals of a side come from the same nation, and so draw on the same flags
  absent: Record<Side, boolean[]>; // generals who gave up or left, though their teammate fights on
  winner: Outcome | null;
  reason: string;
  random: () => number;
}

export const SLOTS = 8;
export const PAIR_SLOTS = 4; // for each of two generals who share a side
export const TEST_SLOTS = 13, TEST_PAIR_SLOTS = 7; // in the testing setting
/** Every nation has at least this many different flags of each kind, and no two legions may ever carry the same. */
export const FLAGS_OF_A_KIND = 9;
export const RESERVE_SLOTS = 1; // legions that can be called in later
export const COUNTDOWN_SECONDS = 5;
export const LEADER_HP = 12;
/** Where each army starts from: opposite corners of the map. */
export const CORNER: Record<Side, Point> = { west: { x: -MAP.halfWidth, z: -MAP.halfDepth }, east: { x: MAP.halfWidth, z: MAP.halfDepth } };
const MIST_DEPTH = 6; // how far beyond the corner reinforcements start
const CORNER_DISTANCE = Math.hypot(MAP.halfWidth, MAP.halfDepth);
export const TICK = 0.1;
export const RELOAD_SECONDS = 4;
export const DRILL_SECONDS = 0.7; // to go from marching to ready, and from ready to aim

// Distances are in map units (a man is about 1.8 tall), speeds in units per second.
export const STATS = {
  infantry: { men: 24, hp: 1, speed: 2.4, range: 28, minRange: 0, reload: RELOAD_SECONDS, spacing: 0.95, reach: 1.7, strike: 1.4 },
  mercenaries: { men: 12, hp: 2, speed: 2.9, range: 28, minRange: 0, reload: 2.4, spacing: 1.05, reach: 1.8, strike: 1.1 },
  riflemen: { men: 16, hp: 1, speed: 2.6, range: 42, minRange: 0, reload: 6.5, spacing: 0.95, reach: 1.6, strike: 1.5 },
  sabers: { men: 12, hp: 2, speed: 6.5, range: 0, minRange: 0, reload: 0, spacing: 2.1, reach: 2.4, strike: 0.9 },
  lancers: { men: 12, hp: 2, speed: 6.8, range: 0, minRange: 0, reload: 0, spacing: 2.1, reach: 3.4, strike: 1.5 },
  artillery: { men: 8, hp: 1, speed: 1.9, range: 65, minRange: 0, reload: 6, spacing: 1, reach: 1.5, strike: 1.4 },
  mortars: { men: 8, hp: 1, speed: 1.2, range: 60, minRange: 18, reload: 10, spacing: 1, reach: 1.5, strike: 1.4 },
  sappers: { men: 8, hp: 1, speed: 2.5, range: 0, minRange: 0, reload: 0, spacing: 1, reach: 1.7, strike: 1.4 },
  band: { men: 8, hp: 1, speed: 2.4, range: 0, minRange: 0, reload: 0, spacing: 1.3, reach: 1.5, strike: 1.4 },
  general: { men: 8, hp: 3, speed: 6.8, range: 0, minRange: 0, reload: 0, spacing: 2.2, reach: 2.4, strike: 1 },
} satisfies Record<UnitType, object>;
/** Men on foot with muskets or rifles, who can drill, fire and form square. */
type Musketeer = 'infantry' | 'riflemen' | 'mercenaries';
export const isMusketeer = (type: UnitType): type is Musketeer => type === 'infantry' || type === 'riflemen' || type === 'mercenaries';
/** Legions that serve guns: cannons, or mortars that lob shells over whatever is in the way. */
export const isBattery = (type: UnitType) => type === 'artillery' || type === 'mortars';
export const isMounted = (type: UnitType) => type === 'sabers' || type === 'lancers' || type === 'general';

/** A band lifts everyone on its side within earshot. Two bands don't add up. */
export const BAND_REACH = 24;
const BAND_LEAST_MEN = 3; // fewer than this can't keep playing
const BAND_MARCH = 1.2; // marching speed on foot
const BAND_STEADY = 0.6; // share of the usual morale lost when a man falls
const VETERAN_NERVE = 0.6; // and of what anything costs mercenaries, who have seen it all before
const nerve = (r: { type: UnitType }) => (r.type === 'mercenaries' ? VETERAN_NERVE : 1);
const BAND_LOADING = 0.9; // share of the usual time to reload, in step with the drums
const BAND_RECOVERY = 2; // how much faster morale returns
const BAND_CHEER = 0.8; // morale gained each second, even in the thick of it
/** Morale lost when a flag bearer falls: by his own legion, and by every other. */
const FLAG_LOST = { own: 35, others: 7 };
/** Mercenaries know how to hide in the woods: they are seen from this share of the usual distance, but never less than `least`, until they charge, or for a while after they shoot. */
const HIDING = { share: 0.5, least: 0.3, shown: 4 };
const FLASH_SEEN = 1.5; // seconds that a shot at night gives a man away
const TRIUMPH = 55; // morale shared out when an enemy falls to a legion of one man, and less for larger ones
const GUNS_PER_BATTERY = 2;
const GUN_SPACING = 6;
const FIRING_ARC = Math.PI / 3; // to each side of straight ahead
/** Chance to hit at arm's length, and the share of it lost at the longest range. */
const MARKSMANSHIP: Record<Musketeer, { hit: number; lost: number }> = { infantry: { hit: 0.5, lost: 0.45 }, riflemen: { hit: 0.74, lost: 0.35 }, mercenaries: { hit: 0.55, lost: 0.45 } };
const PICKAXE = { onFoot: 0.2, mounted: 0.12 }; // sappers are workmen first
const BAYONET = { infantry: { onFoot: 0.25, mounted: 0.2 }, riflemen: { onFoot: 0.18, mounted: 0.14 }, mercenaries: { onFoot: 0.45, mounted: 0.36 } };
const FORMATION_SPEED: Record<Formation, number> = { line: 1, column: 1.2, square: 0.45, skirmish: 1.1 };
const SPREAD_OUT = 0.6; // share of shots that still hit a man in a skirmish line
const RIDDEN_DOWN = 1.5; // how much better horsemen strike men with no comrades beside them
/** High ground: how much each unit of height above the enemy helps, and the limits. */
const HIGH_SHOT = { perRise: 0.08, least: 0.65, most: 1.45 };
const HIGH_BLOW = { perRise: 0.06, least: 0.75, most: 1.35 };
const CLIMB = { cost: 1, least: 0.5, most: 1.12 }; // marching speed on a slope
/** Craters: how deep one has to be to matter, the share of shots that still hit a man in one, and how they slow everyone down. */
const CRATER = { deep: 0.2, cover: 0.7, foot: 0.92, horse: 0.8, gun: 0.55, full: 0.55 }; // speeds are for one `full` meters deep, and shallower ones slow less
/** Riders look this far ahead for holes, and swing around them by one of these angles, the smallest that will do. A gallop carries them over anything shallower than `leap`. */
const AROUND_HOLES = { looks: [1.6, 3, 4.4], swings: [0.3, 0.55, 0.8], leap: 0.7, least: 0.15 };
const BOMBARD = { reach: 46, near: 5.5 }; // from how far guns batter a city wall, and how close to it an order must point
const WALL_POST = 5; // men sent this close behind a city wall take their places along it
const RAMPART_COVER = 0.3; // share of shots that hit a man on a city wall
const SPLINTERS = { reach: 2.6, hit: 0.3 }; // what stones do to men right behind a city wall that is hit
const WALL_COVER = 0.4; // share of shots that still hit a man behind a stone wall
const ELBOW_ROOM = { foot: 0.5, horse: 1.3, gun: 1.3 }; // how far men keep from a building or wall
/** Trees in the way of a cannon: the chance that each one stops a ball, and the share of a tin of musket balls that gets past each one. */
const TIMBER = { stops: 0.6, lets: 0.5 };
/** Close up, cannon fire a tin of musket balls that spreads out like a fan. */
const CANISTER = { reach: 24, spread: 0.24, hit: 0.6, lostWithRange: 0.55 };
const WOODS_COVER = 0.6; // share of shots that still hit a man among the trees
/** Speed while crossing a marsh. */
const SOFT_GROUND = { marsh: { foot: 0.6, horse: 0.4, gun: 0.3 } };
const WOODS_RIDING = 0.55, WOODS_HAULING = 0.6; // speed of horses and guns among the trees
/** Small human failings. All of them are mild, and both armies have the same. */
const MISFIRE = { dry: 0.03, snow: 0.06 }; // chance that a musket only clicks
const LOADING_PACE = { least: 0.87, spread: 0.26 }; // quick and slow hands
/** Below this morale a legion fights worse, the lower the more. The rest is what it has lost when none is left: small shares, so that one bad volley doesn't decide a battle. */
const SHAKEN = { below: 60, loading: 0.25, aim: 0.25, blows: 0.25, charge: 0.15 };
const SWAY = 0.1; // how much a marching line bends
const STUMBLE = { chance: 0.0004, badGround: 2, steep: 0.9, down: 0.7, catchUp: 2, hurry: 1.3 }; // chance each second on foot
const TIRED = { after: 15, rested: 30, speed: 0.18, aim: 0.18 }; // seconds, then the share lost when worn out
const FLAG_RAISED = { notice: 4, reach: 25, morale: 15 }; // the legion's heart lifts when its flag flies again
/** Almost every legion fights to the last man. A rare one runs, once its heart is gone and only this share of it is left. */
const MAY_BREAK = { chance: 0.05, left: 0.25 };
const RALLY_MORALE = 45;
const RALLY_DISTANCE = 30;
const CHARGE_SPEED = { foot: 1.6, horse: 1.35 };
const FLEEING_SPEED = 1.9;
const FULL_TILT = 0.7; // seconds of running before a charge hits at full force
/** Horsemen don't stop to fight. They ride through the enemy, pull up some way behind him, turn and come again. */
const SHOCK = {
  from: 6, beyond: 13, spread: 7, // where a rider commits himself, and how far past the enemy he goes
  strike: 0.48, impact: 1, lance: 1.05, // seconds between blows on the way through, and how much harder they land
  trample: 0.75, // how close a man has to be to be knocked off his feet
  dread: 0.5, // morale each man knocked down costs his legion
  saberOnHorse: 1.35, lanceOnHorse: 0.95, // against other horsemen, where a long lance is clumsy
  slowest: 0.45, // speed when he has just turned, before he is at a gallop again
};
const GUARD_ZONE = 11; // bodyguards take on anyone this close to their general
/** Survival: how near an enemy comes before men with no other orders fight him on their own. */
const SURVIVAL = { foot: 8, horse: 16 };
const LINE_WIDTH = 104; // a longer line than this wouldn't fit on the map, so it folds into another rank
const DRILL_ORDER: Drill[] = ['march', 'ready', 'aim'];

export const otherSide = (side: Side): Side => (side === 'west' ? 'east' : 'west');
export const hasGun = (s: Soldier) => s.role === 'gun' || (isMusketeer(s.type) && s.role === 'soldier');

const fitsSlots = (value: unknown, slots: number): value is Loadout =>
  Array.isArray(value) && value.length === slots && value.every((slot) => slot === null || SLOT_TYPES.includes(slot));
export const isValidLoadout = (value: unknown, slots = SLOTS): value is Loadout => fitsSlots(value, slots) && value.some((slot) => slot !== null);
/** Whether another legion of this type would still get a flag of its own. */
export const hasFlagLeft = (army: Loadout, type: SlotType) => army.filter((slot) => slot !== null && bannerKind(slot) === bannerKind(type)).length < FLAGS_OF_A_KIND;
/** Whether every legion of an army, with its reserves, gets a flag of its own. */
export const hasEnoughFlags = (army: Loadout) => army.every((slot, i) => slot === null || hasFlagLeft(army.slice(0, i), slot));
/** Reserves may be left empty. */
export const areValidReserves = (value: unknown, slots = RESERVE_SLOTS): value is Loadout => fitsSlots(value, slots);

// --- Setting up

const DEPLOYMENT: { types: SlotType[]; abreast: number; width: number; depth: number }[] = [
  { types: ['infantry', 'riflemen', 'mercenaries', 'sappers'], abreast: 5, width: 5.6, depth: 8.5 },
  { types: ['sabers', 'lancers'], abreast: 3, width: 10.5, depth: 9.5 },
  { types: ['artillery', 'mortars', 'band'], abreast: 3, width: 13, depth: 5 },
];

/** Every battle starts from a different flag. */
export const firstBanner = (seed: number) => seed % 997;
export function emptyBattle(seed = 1, map: MapId = 'forest', mapSeed?: number): Battle {
  const bearing = (seed * 2.4) % (Math.PI * 2);
  return {
    night: false, wind: { bearing, next: bearing, shiftsAt: 25 }, draw: { offer: null, next: 0, ends: null }, surrender: null, shells: [],
    weather: CLEAR, firstBanner: firstBanner(seed), casualties: { west: 0, east: 0 }, soldiers: [], lastId: 0, crowd: new Grid([]), fallenFlags: [], regiments: new Map(), houses: new Map(), seen: { west: new Set(), east: new Set() }, ground: groundOf(map, mapSeed).fresh(),
    reserves: { west: [], east: [] }, countdown: 0, time: 0, leaders: { west: [], east: [] }, oneNation: { west: false, east: false }, absent: { west: [], east: [] }, winner: null, reason: '', random: randomFrom(seed),
  };
}

/** Which flag each slot of an army and its reserves gets, counting on from `first`. The second general of a pair counts backward, so two armies of one nation never share a flag. */
export const dealFlags = (slots: Loadout, first: number, seat: number): number[] => slots.map((type, i) => {
  const before = type ? slots.slice(0, i).filter((slot) => slot !== null && bannerKind(slot) === bannerKind(type)).length : 0;
  return first + (seat ? FLAGS_OF_A_KIND - 1 - before : before);
});
/** The legions of every army of a side. `after` are the armies whose flags have been dealt already. */
const post = (armies: Loadout[], first: number, after: Loadout[] = []): Posted[] => armies.flatMap((slots, seat) => {
  const before = after[seat] ?? [], banners = dealFlags([...before, ...slots], first, seat).slice(before.length);
  return slots.flatMap((type, i) => (type ? [{ type, seat, banner: banners[i] }] : []));
});
/** Each side has the army of one general, or of two. */
export function createBattle(loadouts: Record<Side, Loadout[]>, seed = 1, map: MapId = 'forest', reserves?: Record<Side, Loadout[]>, mapSeed?: number, oneNation?: Record<Side, boolean>): Battle {
  const battle = emptyBattle(seed, map, mapSeed);
  battle.countdown = COUNTDOWN_SECONDS;
  if (oneNation) battle.oneNation = oneNation;
  battle.ground.chart([[ELBOW_ROOM.foot, false], [ELBOW_ROOM.horse, true], [ELBOW_ROOM.gun, false]]);
  for (const side of ['west', 'east'] as const) {
    const { back, home, toCorner, edge, heading } = deploy(battle, side, post(loadouts[side], battle.firstBanner));
    const behind = Math.min(back + 3, edge - 9);
    battle.leaders[side] = loadouts[side].map((_, seat) => {
      const aside = (seat - (loadouts[side].length - 1) / 2) * 14;
      return addRegiment(battle, side, 'general', home.x + toCorner.x * behind + Math.cos(heading) * aside, home.z + toCorner.z * behind - Math.sin(heading) * aside, heading, 'line', seat)[0];
    });
    // A nation has only one flag for its generals, so the second of a pair rides without.
    if (battle.oneNation[side]) battle.soldiers = battle.soldiers.filter((s) => !(s.side === side && s.seat === 1 && s.type === 'general' && s.role === 'flag'));
    if (reserves) battle.reserves[side] = post(reserves[side], battle.firstBanner, loadouts[side]);
  }
  updateSight(battle);
  return battle;
}

const FARTHEST_START = 72; // from the middle, where no forest comes before it
const SPAN_START = 50; // on the great bridge, which is too narrow for the usual rows
/** Draws up legions in columns in their side's own corner of the forest, facing the middle of the map. */
function deploy(battle: Battle, side: Side, slots: Posted[]) {
  // On an uneven map each side has a place of its own to start from. `toCorner` is then the way to its edge of the map.
  const start = battle.ground.spec.uneven?.starts[side], heading = start?.heading ?? headingTo(CORNER[side], { x: 0, z: 0 });
  const toCorner = start ? { x: -Math.sin(heading), z: -Math.cos(heading) } : { x: CORNER[side].x / CORNER_DISTANCE, z: CORNER[side].z / CORNER_DISTANCE };
  const home = start?.at ?? { x: 0, z: 0 }, edge = start ? MAP.halfWidth - Math.abs(home.x) : CORNER_DISTANCE;
  // A very large army forms up wider where there is room, and otherwise farther forward.
  const wider = start && slots.length > SLOTS ? 2 : 0, { span } = battle.ground.spec;
  let back = 0;
  const men: Soldier[] = [];
  while (!start && back < (span ? SPAN_START : FARTHEST_START) && battle.ground.forestDepth({ x: toCorner.x * back, z: toCorner.z * back }) < 1.08) back++;
  if (slots.length > SLOTS) {
    const deep = DEPLOYMENT.reduce((sum, { types, abreast, depth }) => sum + Math.ceil(slots.filter(({ type }) => types.includes(type)).length / (abreast + wider)) * depth, 0);
    back = Math.min(back, edge - 14 - deep);
  }
  // Columns side by side: infantry in front, then horsemen, then guns and the band.
  for (const { types, abreast: usual, width, depth } of DEPLOYMENT) {
    const legions = slots.filter(({ type }) => types.includes(type)), abreast = span ? Math.max(1, Math.floor((span.half * 2 - 4) / width)) : usual + wider; // in order of seat, so each general's stand together
    for (let i = 0; i < legions.length; i += abreast) {
      const row = legions.slice(i, i + abreast);
      row.forEach(({ type, seat, banner }, k) => {
        const aside = (k - (row.length - 1) / 2) * width;
        men.push(...addRegiment(battle, side, type, home.x + toCorner.x * back + Math.cos(heading) * aside, home.z + toCorner.z * back - Math.sin(heading) * aside, heading, 'column', seat, banner));
      });
      back += depth;
    }
  }
  for (const s of men) Object.assign(s, clampToMap(s));
  return { back, home, toCorner, edge, heading, men };
}
/** Fresh legions come out of the mist beyond their corner and march to where an army first draws up. */
function marchIn(battle: Battle, side: Side, slots: Posted[]) {
  if (!slots.length) return;
  const { home, toCorner, edge, men } = deploy(battle, side, slots);
  const nearest = Math.min(...men.map((s) => (s.x - home.x) * toCorner.x + (s.z - home.z) * toCorner.z));
  const away = edge + MIST_DEPTH - nearest;
  for (const s of men) {
    s.goal = { x: s.x, z: s.z, heading: s.heading };
    s.arriving = true;
    s.x += toCorner.x * away;
    s.z += toCorner.z * away;
  }
}

/** Kinds of troops with flags of their own. Gunners and bandsmen follow the infantry's. */
export type BannerKind = Exclude<UnitType, 'artillery' | 'mortars' | 'sappers' | 'band'>;
export const bannerKind = (type: UnitType): BannerKind => (type === 'artillery' || type === 'mortars' || type === 'sappers' || type === 'band' ? 'infantry' : type);

export function addRegiment(
  battle: Battle, side: Side, type: UnitType, x: number, z: number, heading = side === 'west' ? Math.PI / 2 : -Math.PI / 2,
  formation: Formation = 'line', seat = 0, dealt?: number,
): Soldier[] {
  const id = battle.regiments.size + 1;
  const size = STATS[type].men + 1;
  // Counting on from a different flag every battle, so no two regiments ever carry the same.
  const banner = dealt ?? battle.firstBanner + [...battle.regiments.values()].filter((r) => r.side === side && (battle.oneNation[side] || r.seat === seat) && bannerKind(r.type) === bannerKind(type)).length;
  battle.regiments.set(id, { id, side, seat, type, size, morale: 100, routing: false, calmFor: 99, lostFlag: false, steady: battle.random() > MAY_BREAK.chance, works: type === 'sappers' ? SAPPERS.works : 0 });
  const roles: Role[] = [
    ...Array.from({ length: isBattery(type) ? GUNS_PER_BATTERY : 0 }, (): Role => 'gun'),
    ...(type === 'general' ? ['leader' as const] : []),
    ...Array.from({ length: STATS[type].men }, (): Role => (isBattery(type) ? 'crew' : type === 'general' ? 'guard' : 'soldier')).map((role, i) => (type === 'band' ? MUSICIANS[i % MUSICIANS.length] : role)),
    'flag',
  ];
  const men = roles.map((role): Soldier => ({
    id: ++battle.lastId,
    side, type, role, regiment: id, seat, banner, x, z, heading,
    height: role === 'gun' || role === 'crew' ? 1 : // gunners all fit their gun
      0.91 + battle.random() * 0.18,
    pace: role === 'gun' ? 1 : 0.88 + battle.random() * 0.24,
    hp: role === 'leader' ? LEADER_HP : STATS[type].hp, formation: 'line', rank: 0, house: null, within: null, window: null, station: null, doorway: null, shutting: false, bombard: null, digs: null, goal: null, onward: null, chase: null, attacking: false, charging: false, sweep: 0, route: null, arriving: false, through: null, momentum: 0, mans: null, serves: null, task: null,
    drill: 'march', wanted: 'march', stageLeft: 0, fireIn: null, atWill: false,
    loaded: true, reloadLeft: 0, strikeLeft: 0, striking: 0, post: null, glance: 0, stumble: 0, fatigue: 0, firedAt: -Infinity, heard: null,
  }));
  const guns = men.filter((s) => s.role === 'gun');
  men.filter((s) => s.role === 'crew').forEach((s, i) => { s.serves = guns[i % guns.length].id; });
  if (type === 'general') for (const s of men.slice(1)) s.serves = men[0].id;
  battle.soldiers.push(...men);
  arrange(men, { x, z }, heading, formation);
  for (const s of men) {
    if (s.goal) { s.x = s.goal.x; s.z = s.goal.z; s.heading = s.goal.heading; s.goal = null; }
  }
  attend(battle, true);
  // Nobody starts inside a tree.
  for (const s of men) {
    const tree = battle.ground.trunkAt(s);
    if (!tree) continue;
    const away = headingTo(tree, s);
    s.x = tree.x + Math.sin(away) * 0.9;
    s.z = tree.z + Math.cos(away) * 0.9;
  }
  return men;
}

// --- Commands

/** Orders that bring men out of a house. Until then they hold it and fire at will. */
const CALLS_OUT = new Set<Command['kind']>(['move', 'attack', 'charge', 'man', 'enter', 'crew']);
/** Carries out a command at once for the listed soldiers, skipping any this side may not command. */
export function command(battle: Battle, side: Side, ids: number[], order: Command, seats = ALL_SEATS) {
  if (battle.winner) return;
  if (order.kind === 'reinforce') {
    if (battle.countdown > 0) return;
    const called = battle.reserves[side].filter(({ seat }) => seats.includes(seat));
    battle.reserves[side] = battle.reserves[side].filter(({ seat }) => !seats.includes(seat));
    marchIn(battle, side, called);
    return;
  }
  const wanted = new Set(ids);
  const men = battle.soldiers.filter((s) => wanted.has(s.id) && s.side === side && seats.includes(s.seat) && !s.arriving && !isRouting(battle, s) && (s.house === null || order.kind === 'window' || CALLS_OUT.has(order.kind)));
  if (men.length === 0) return;

  const attackers = withoutGeneral(men);
  if (order.kind === 'attack') {
    const target = battle.soldiers.filter((s) => s.regiment === order.regiment && battle.seen[side].has(s.id));
    if (target.length) attack(battle, attackers, order.regiment, middle(target));
  } else if (order.kind === 'window') {
    keepWindow(battle, men[0], order.window);
  } else if (order.kind === 'crew') {
    sendCrew(battle, men, order.gun);
  } else if (order.kind === 'bombard') {
    bombard(battle, men, order);
  } else if (order.kind === 'move') {
    march(battle, men, order);
  } else if (order.kind === 'form' && order.formation === 'line') {
    // Everyone selected joins one line, whatever regiment he belongs to.
    const enemy = nearestSeen(battle, side, middle(men));
    const heading = enemy ? headingTo(middle(men), enemy) : averageHeading(men);
    if (reformOnTheMarch(battle, men, (at, way) => formLine(men, at, way))) return;
    release(men);
    formLine(men, middle(men), heading);
  } else if (order.kind === 'form') {
    for (const group of byRegiment(men)) {
      const enemy = nearestSeen(battle, side, middle(group));
      const heading = enemy ? headingTo(middle(group), enemy) : group[0].heading;
      // A square is formed where they stand: it is for when horsemen are nearly there.
      if (order.formation !== 'square' && reformOnTheMarch(battle, group, (at, way) => arrange(group, at, way, order.formation))) continue;
      release(group);
      arrange(group, middle(group), heading, order.formation);
    }
  } else if (order.kind === 'charge') {
    chargeNearest(battle, side, attackers);
  } else if (order.kind === 'stop') {
    release(men);
  } else if (order.kind === 'face') {
    faceEnemy(battle, side, men);
  } else if (order.kind === 'dig') {
    digIn(battle, men, order);
  } else if (order.kind === 'man') {
    lineWalls(battle, side, men, order);
  } else if (order.kind === 'enter') {
    enterHouse(battle, side, men, order);
  } else if (order.kind === 'break') {
    breakWall(battle, men, order);
  } else if (order.kind === 'bridge') {
    bridgeRiver(battle, men, order);
  } else if (order.kind === 'chop') {
    chopTrees(battle, men, order);
  } else if (order.kind === 'atWill') {
    for (const s of men) if (hasGun(s)) s.atWill = order.on;
  } else if (order.kind !== 'draw' && order.kind !== 'agree' && order.kind !== 'refuse') {
    drill(battle, men.filter(hasGun), order.kind);
  }
}

/** Marching men change formation a few steps ahead, then carry on to where they were going. False if they weren't going anywhere. */
const REFORM = { nearest: 6, farthest: 40, hurry: 1.3, linger: 0.5, mounted: 1.5, there: 1.2, patience: 20 };
function reformOnTheMarch(battle: Battle, men: Soldier[], form: (at: Point, heading: number) => void): boolean {
  const bound = men.flatMap((s) => { const goal = s.onward?.goal ?? s.goal; return goal && s.chase === null ? [{ s, goal }] : []; });
  const leading = men.filter((s) => s.role !== 'crew' && s.role !== 'guard'); // the others go wherever their gun or their general does
  if (!bound.length || bound.length < leading.length / 3) return false;
  const here = middle(bound.map(({ s }) => s)), there = middle(bound.map(({ goal }) => goal)), left = distance(here, there);
  if (left < 4) return false;
  const heading = Math.atan2(bound.reduce((sum, { goal }) => sum + Math.sin(goal.heading), 0), bound.reduce((sum, { goal }) => sum + Math.cos(goal.heading), 0));
  const attacking = men.filter((s) => s.attacking), way = { x: (there.x - here.x) / left, z: (there.z - here.z) / left };
  release(men);
  for (const s of attacking) s.attacking = true;
  form(here, heading);
  // They change while they walk. The place for it is so far ahead that the men with the longest way can just make it, and nobody has to turn back.
  const places = men.flatMap((s) => (s.goal && s.role !== 'flag' ? [{ onward: (s.goal.x - s.x) * way.x + (s.goal.z - s.z) * way.z, aside: (s.goal.x - s.x) * way.z - (s.goal.z - s.z) * way.x }] : []));
  let ahead = REFORM.nearest;
  while (ahead < REFORM.farthest && places.some(({ onward, aside }) => ahead + onward < ahead * REFORM.linger || Math.hypot(ahead + onward, aside) > ahead * REFORM.hurry)) ahead++;
  if (isMounted(men[0].type)) ahead *= REFORM.mounted; // horses need room to turn
  const shift = (goal: NonNullable<Soldier['goal']>, by: number) => ({ ...clampToMap({ x: goal.x + way.x * by, z: goal.z + way.z * by }), heading: goal.heading });
  for (const s of men) if (s.goal) {
    const last = shift(s.goal, left);
    if (ahead > left * 0.7) { s.goal = last; continue; } // they are nearly there anyway
    s.onward = { goal: last, by: battle.time + REFORM.patience };
    s.goal = shift(s.goal, ahead);
  }
  return true;
}
/** Sends each regiment on its way again once most of its men have found their places. */
function marchOn(battle: Battle) {
  for (const group of byRegiment(battle.soldiers.filter((s) => s.onward))) {
    const left = group.reduce((sum, s) => sum + (s.goal ? distance(s, s.goal) : 0), 0) / group.length;
    if (left > REFORM.there && battle.time < group[0].onward!.by) continue; // and on without a stop
    for (const s of group) { s.goal = s.onward!.goal; s.onward = null; }
  }
}

/** What an order can change about a man. */
const ORDERED = ['house', 'bombard', 'digs', 'goal', 'onward', 'chase', 'attacking', 'charging', 'sweep', 'through', 'momentum', 'mans', 'serves', 'heading', 'formation', 'rank', 'drill', 'wanted', 'fireIn', 'atWill', 'reloadLeft'] as const;
/** Seconds until men act on an order: it spreads outward from the flag, everyone has his own reflexes, and a few are half asleep. */
const REACTION = { least: 0.05, perMeter: 0.025, farthest: 0.5, reflexes: 0.4, dozing: 0.07, dozes: 0.6 };

/** Gives a command the way men really hear one: each acts on it a moment later, not all at once. */
const ALL_SEATS = [0, 1];
/** Whether this general still leads his own army. */
const isLeading = (battle: Battle, side: Side, seat: number) => battle.leaders[side][seat]?.hp > 0 && !battle.absent[side][seat];
/** Whose men a general commands: his own, and those of a teammate who has fallen or left. A general who has fallen commands nobody. */
export function commandedBy(battle: Battle, side: Side, seat: number): number[] {
  if (!isLeading(battle, side, seat)) return [];
  return battle.leaders[side].map((_, i) => i).filter((i) => i === seat || !isLeading(battle, side, i));
}
/** A general gives up or leaves. Returns false if nobody on his side is left to take over his army. */
export function leaveArmy(battle: Battle, side: Side, seat: number): boolean {
  if (!battle.leaders[side].some((_, i) => i !== seat && isLeading(battle, side, i))) return false;
  battle.absent[side][seat] = true;
  return true;
}
/** `seats` are the generals whose men may be ordered. */
export function giveOrder(battle: Battle, side: Side, ids: number[], order: Command, seats = ALL_SEATS) {
  if (battle.surrender) return;
  if (order.kind === 'draw' || order.kind === 'agree' || order.kind === 'refuse') return parley(battle, side, order.kind);
  if (atPeace(battle) && HOSTILE.has(order.kind)) return;
  const wanted = new Set(ids), men = battle.soldiers.filter((s) => wanted.has(s.id) && s.side === side && seats.includes(s.seat));
  const before = men.map((s) => Object.fromEntries(ORDERED.map((key) => [key, s[key]])) as Partial<Soldier>);
  // A new order builds on the last one, even for those who haven't acted on that yet.
  for (const s of men) Object.assign(s, s.heard?.changes);
  command(battle, side, ids, order, seats);
  const flags = new Map(men.filter((s) => s.role === 'flag').map((s) => [s.regiment, s]));
  men.forEach((s, i) => {
    const changes = Object.fromEntries(ORDERED.filter((key) => s[key] !== before[i][key]).map((key) => [key, s[key]])) as Partial<Soldier>;
    Object.assign(s, before[i]);
    // Everyone already has his finger on the trigger, and a volley has a raggedness of its own.
    const wait = order.kind === 'fire' ? 0 : reaction(battle, s, flags.get(s.regiment));
    s.heard = Object.keys(changes).length ? { at: Math.min(s.heard?.at ?? Infinity, battle.time + wait), changes } : null;
    if (!wait) actOnOrder(battle, s);
  });
}
function reaction(battle: Battle, s: Soldier, flag: Soldier | undefined): number {
  const carried = flag ? Math.min(REACTION.farthest, distance(s, flag) * REACTION.perMeter) : 0;
  return REACTION.least + carried + battle.random() * REACTION.reflexes + (battle.random() < REACTION.dozing ? REACTION.dozes : 0);
}
function actOnOrder(battle: Battle, s: Soldier) {
  if (!s.heard || battle.time < s.heard.at) return;
  if (!isRouting(battle, s)) {
    Object.assign(s, s.heard.changes);
    if (s.wanted === 'march') { s.drill = 'march'; s.fireIn = null; }
  }
  s.heard = null;
}

/** The general only joins an attack when his party is ordered to on its own, never by accident with the whole army. */
function withoutGeneral(men: Soldier[]): Soldier[] {
  const army = men.filter((s) => s.type !== 'general');
  return army.length ? army : men;
}

/** The musket drill: ready, aim, fire, reload. Steps can't be skipped. */
function drill(battle: Battle, men: Soldier[], step: 'ready' | 'aim' | 'fire' | 'reload') {
  if (step === 'ready') {
    for (const group of byRegiment(men)) {
      const enemy = nearestSeen(battle, group[0].side, middle(group));
      for (const s of group) {
        s.goal = null;
        s.onward = null;
        s.bombard = null;
        s.wanted = 'ready';
        s.fireIn = null;
        s.atWill = false; // you are giving the orders now
        // Turn toward the enemy, except in a square, where each man guards his own side.
        if (enemy && s.formation !== 'square') s.heading = headingTo(s, s.role === 'gun' ? enemy : offsetFrom(enemy, s, middle(group)));
      }
    }
  } else if (step === 'reload') {
    for (const s of men) {
      if (s.loaded || s.reloadLeft > 0) continue;
      s.goal = null;
      s.onward = null;
      s.wanted = 'ready';
      s.reloadLeft = loadingTime(battle, s);
    }
  } else if (step === 'aim') {
    for (const s of men) if (s.wanted === 'ready') s.wanted = 'aim';
  } else {
    for (const s of men) if (s.wanted === 'aim') s.fireIn ??= battle.random() * 0.5; // a volley is never perfectly together
  }
}

const offsetFrom = (target: Point, s: Point, center: Point) => ({ x: target.x + s.x - center.x, z: target.z + s.z - center.z });

function release(men: Soldier[]) {
  for (const s of men) {
    s.goal = null; s.onward = null; s.house = null; s.bombard = null; s.digs = null; s.chase = null; s.attacking = false; s.charging = false; s.sweep = 0; s.through = null; s.momentum = 0; s.mans = null; s.wanted = 'march'; s.drill = 'march'; s.fireIn = null;
  }
}

/** Batteries come within reach of a city wall and batter one spot until it falls. */
function bombard(battle: Battle, men: Soldier[], at: Point) {
  const { ground } = battle;
  for (const group of byRegiment(men.filter((s) => s.type === 'mortars'))) {
    const from = middle(group), away = distance(from, at) || 1, reach = Math.max(STATS.mortars.minRange + 4, Math.min(STATS.mortars.range - 4, away));
    release(group);
    if (away !== reach) formLine(group, { x: at.x + ((from.x - at.x) * reach) / away, z: at.z + ((from.z - at.z) * reach) / away }, headingTo(from, at));
    for (const s of group) if (s.role === 'gun') s.bombard = { x: at.x, z: at.z };
  }
  if (!ground.spec.siege || ground.toRampart(at) > BOMBARD.near) return;
  at = ground.onWall(at, 0); // exactly on the wall, wherever near it the order pointed
  for (const group of byRegiment(men.filter((s) => s.type === 'artillery'))) {
    const guns = group.filter((s) => s.role === 'gun');
    if (!guns.length) continue;
    const from = middle(guns), away = distance(from, at);
    release(group);
    if (away > BOMBARD.reach) formLine(group, { x: at.x + ((from.x - at.x) * BOMBARD.reach) / away, z: at.z + ((from.z - at.z) * BOMBARD.reach) / away }, headingTo(from, at));
    for (const gun of guns) gun.bombard = { x: at.x, z: at.z };
  }
}

/** Every legion turns where it stands toward the enemy nearest to it, in the formation it already has. */
function faceEnemy(battle: Battle, side: Side, men: Soldier[]) {
  for (const group of byRegiment(men)) {
    const at = middle(group), enemy = nearestSeen(battle, side, at), willing = group.map((s) => s.atWill);
    if (!enemy || holdsSquare(group[0])) continue; // a square faces every way already
    release(group);
    arrange(group, at, headingTo(at, enemy), group[0].formation);
    group.forEach((s, i) => { s.atWill = willing[i]; });
  }
}

const WALL_REACH = 24; // how far men go to find a wall
const RESTED_AIM = 1.2; // a musket resting on a wall doesn't waver
/** Every legion on foot spreads out along the low walls around the one it is sent to, on the side away from the enemy. At a farmyard it stays on the side where it is, in or out. Those who find no room stand behind the others. */
function lineWalls(battle: Battle, side: Side, men: Soldier[], at: Point) {
  const ordered = new Set(men), taken: Point[] = battle.soldiers.filter((s) => s.side === side && !ordered.has(s)).map((s) => s.goal ?? s);
  for (const group of byRegiment(men.filter((s) => isMusketeer(s.type)))) {
    const way = headingTo(middle(group), at), beyond = { x: at.x + Math.sin(way) * 40, z: at.z + Math.cos(way) * 40 }, farm = battle.ground.yardAt(at), inside = farm && group.filter((s) => battle.ground.yardAt(s, -0.3) === farm).length > group.length / 2;
    const free = battle.ground.wallPlaces(at, WALL_REACH, nearestSeen(battle, side, at) ?? beyond, inside).filter((spot) => taken.every((t) => distance(t, spot) > 0.6)).sort((a, b) => distance(a, at) - distance(b, at));
    const soldiers = group.filter((s) => s.role === 'soldier'), front = free.slice(0, soldiers.length);
    if (!front.length) continue; // no wall here
    const willing = group.map((s) => s.atWill);
    release(group);
    const waiting = new Set(soldiers);
    const post = (spot: Point & { heading: number }, back: number, rank: number) => {
      const place = { x: spot.x - Math.sin(spot.heading) * back, z: spot.z - Math.cos(spot.heading) * back, heading: spot.heading }, man = closest(place, waiting);
      if (!man) return;
      waiting.delete(man);
      Object.assign(man, { goal: { ...clampToMap(place), heading: place.heading }, formation: 'line', rank, wanted: 'ready' } satisfies Partial<Soldier>);
      taken.push(place);
    };
    for (let rank = 0; waiting.size; rank++) for (const spot of front) post(spot, rank * 1.3, rank);
    const center = middle(front), out = averageHeading(soldiers.map((s) => ({ ...s, heading: s.goal!.heading })));
    for (const flag of group.filter((s) => s.role === 'flag')) sendTo(flag, center, out, { ahead: -FLAG_BEHIND.line - 1.3 * Math.floor((soldiers.length - 1) / front.length), side: 0, turn: 0, rank: 1 }, 'line');
    group.forEach((s, i) => { s.atWill = willing[i]; });
  }
}

/** Sappers throw up a bank of earth in a few parts next to each other, with a ditch in front of it. They also hack holes in walls and bridge rivers. Times are for one man; a full legion shares the work. */
const SAPPERS = { works: 4, bankTime: 35, stakesTime: 24, ditch: { radius: 1.35, depth: 0.55 }, wallTime: 97, cityTime: 320, bridgeTime: 245, close: 7 };
const canBuild = (battle: Battle, group: Soldier[]) => battle.regiments.get(group[0].regiment)!.works > 0;
/** One legion builds a wall or a row of stakes, the nearest that still has the tools for it. */
function digIn(battle: Battle, men: Soldier[], order: Point & { heading: number; stakes: boolean }) {
  const group = byRegiment(men.filter((s) => s.type === 'sappers')).filter((legion) => canBuild(battle, legion)).sort((a, b) => distance(middle(a), order) - distance(middle(b), order))[0];
  const site = battle.ground.bankSite(order, order.heading);
  if (!group || !isRoomy(site)) return;
  const { heading, stakes } = order, back = stakes ? 1.4 : 1.25, right = { x: Math.cos(heading), z: -Math.sin(heading) }, bill: Bill = { paid: false, parts: [] };
  const place = (aside: number): Point => ({ x: order.x - Math.sin(heading) * back + right.x * aside, z: order.z - Math.cos(heading) * back + right.z * aside }); // just behind the wall
  const parts = site.map(({ from, to, ditch, fits }): Labor | null => fits ? { at: middle([from, to]), left: stakes ? SAPPERS.stakesTime : SAPPERS.bankTime, bill, mark: { ...ditch, ...(stakes ? { radius: 0, depth: 0 } : SAPPERS.ditch), breach: null, raised: stakes ? { from, to, stakes } : { from, to, earth: true } } } : null);
  bill.parts.push(...parts.filter((part) => part !== null));
  release(group);
  const workers = group.filter((s) => s.role !== 'flag').sort((a, b) => (a.x - b.x) * right.x + (a.z - b.z) * right.z);
  workers.forEach((s, i) => {
    const along = (i + 0.5) / workers.length;
    Object.assign(s, { goal: { ...clampToMap(place((along - 0.5) * BANK.long)), heading }, formation: 'line', rank: 0, digs: parts[Math.floor(along * BANK.parts)] } satisfies Partial<Soldier>);
  });
  for (const flag of group.filter((s) => s.role === 'flag')) sendTo(flag, place(0), heading, { ahead: -FLAG_BEHIND.line, side: 0, turn: 0, rank: 1 }, 'line');
}
/** Whether most of an earth wall fits where it is planned. */
export const isRoomy = (site: { fits: boolean }[]) => site.filter(({ fits }) => fits).length > site.length / 2;
function breakWall(battle: Battle, men: Soldier[], order: Point) {
  for (const group of byRegiment(men.filter((s) => s.type === 'sappers'))) {
    const at = middle(group), wall = battle.ground.nearestWall(order, WALL_CLICK);
    if (!wall) continue;
    const { x, z, rampart } = wall, heading = headingTo(at, wall), off = rampart ? 2.4 : 1.2;
    const job: Labor = { at: { x, z }, left: rampart ? SAPPERS.cityTime : SAPPERS.wallTime, mark: { x, z, radius: rampart ? 3.6 : 0, depth: rampart ? 0.3 : 0, breach: { x, z } } };
    release(group);
    group.filter((s) => s.role !== 'flag').forEach((s, i) => {
      sendTo(s, wall, heading, { ahead: -off - Math.floor(i / 5) * 1.2, side: ((i % 5) - 2) * 1.05, turn: 0, rank: Math.floor(i / 5) }, 'line');
      s.digs = job;
    });
    for (const flag of group.filter((s) => s.role === 'flag')) sendTo(flag, wall, heading, { ahead: -off - 6, side: 0, turn: 0, rank: 1 }, 'line');
  }
}
/** Sappers fell a tree for its timber, which is enough to build one more thing, and go on with the next until they can carry no more. So many men work on each, all on one side of it, and it falls away from them. */
const FELLING = { crew: 4, time: 200, off: 1.35, apart: 0.95, reach: 14 };
const isChopped = (battle: Battle) => (tree: Tree) => battle.soldiers.some((s) => s.digs?.tree === tree);
function chopTrees(battle: Battle, men: Soldier[], order: Point) {
  for (const group of byRegiment(men.filter((s) => s.type === 'sappers'))) {
    if (!battle.ground.treeNear(order, TREE_CLICK)) return;
    release(group);
    const choppers = group.filter((s) => s.role !== 'flag'), heading = headingTo(middle(group), order);
    for (let i = 0; i < choppers.length; i += FELLING.crew) {
      const crew = choppers.slice(i, i + FELLING.crew), tree = battle.ground.treeNear(order, FELLING.reach, isChopped(battle));
      if (tree) fell(battle, crew, tree);
      else crew.forEach((s, k) => sendTo(s, order, heading, { ahead: -4, side: (k - 1.5) * 1.1, turn: 0, rank: 1 }, 'line'));
    }
    for (const flag of group.filter((s) => s.role === 'flag')) sendTo(flag, order, heading, { ahead: -6, side: 0, turn: 0, rank: 1 }, 'line');
  }
}
function fell(battle: Battle, crew: Soldier[], tree: Tree) {
  const { x, z } = tree, heading = headingTo(middle(crew), tree), aside = (s: Soldier) => s.x * Math.cos(heading) - s.z * Math.sin(heading);
  const job: Labor = { at: { x, z }, left: FELLING.time, tree, mark: { x, z, radius: 0, depth: 0, breach: null, felled: { heading } } };
  [...crew].sort((a, b) => aside(b) - aside(a)).forEach((s, i) => {
    const way = heading + Math.PI + (i - (crew.length - 1) / 2) * FELLING.apart, spot = clampToMap({ x: x + Math.sin(way) * FELLING.off, z: z + Math.cos(way) * FELLING.off });
    Object.assign(s, { goal: { ...spot, heading: headingTo(spot, tree) }, formation: 'line', rank: 0, digs: job } satisfies Partial<Soldier>);
  });
}
function bridgeRiver(battle: Battle, men: Soldier[], order: Point) {
  for (const group of byRegiment(men.filter((s) => s.type === 'sappers'))) {
    const site = canBuild(battle, group) && battle.ground.bridgeSite(order, middle(group));
    if (!site) continue;
    const { from, to, bank } = site, at = middle([from, to]), heading = headingTo(bank, at);
    const job: Labor = { at: bank, left: SAPPERS.bridgeTime, bill: { paid: false, parts: [] }, mark: { ...at, radius: 0, depth: 0, breach: null, bridge: { from, to } } };
    release(group);
    group.filter((s) => s.role !== 'flag').forEach((s, i) => {
      sendTo(s, bank, heading, { ahead: -Math.floor(i / 5) * 1.2, side: ((i % 5) - 2) * 1.05, turn: 0, rank: Math.floor(i / 5) }, 'line');
      s.digs = job;
    });
    for (const flag of group.filter((s) => s.role === 'flag')) sendTo(flag, bank, heading, { ahead: -6, side: 0, turn: 0, rank: 1 }, 'line');
  }
}
/** The doors that stand open, and how far. */
export const openDoors = (battle: Battle) => [...battle.houses].filter(([, { door }]) => door > 0).map(([house, { door }]): [number, number] => [house, Math.round(door * 100) / 100]);
/** Everything sappers are building right now, with how much of it is done. */
export function worksOf(battle: Battle): { bridge: boolean; stakes: boolean; from: Point; to: Point; ditch: Point; done: number }[] {
  return [...new Set(battle.soldiers.flatMap((s) => (s.digs && s.digs.left > 0 && (s.digs.mark.raised || s.digs.mark.bridge) ? [s.digs] : [])))].flatMap(({ mark, left }) => {
    const { raised, bridge } = mark, done = 1 - left / (bridge ? SAPPERS.bridgeTime : raised!.stakes ? SAPPERS.stakesTime : SAPPERS.bankTime), { from, to } = (bridge ?? raised)!;
    return done > 0.02 ? [{ bridge: !!bridge, stakes: !!raised?.stakes, from, to, ditch: { x: mark.x, z: mark.z }, done: Math.round(done * 50) / 50 }] : [];
  });
}
/** Every tree that sappers are chopping, on which side of it each of them stands, and how much of the work is done. */
export const choppedTrees = (battle: Battle) => [...new Set(battle.soldiers.flatMap((s) => (s.digs?.tree && s.digs.left > 0 && s.digs.left < FELLING.time ? [s.digs] : [])))]
  .map((job) => ({ job, ways: battle.soldiers.filter((s) => s.digs === job && !s.goal).map((s) => Math.round(headingTo(job.at, s) * 100) / 100) }))
  .map(({ job: { tree, left }, ways }) => ({ x: tree!.x, z: tree!.z, ways, done: Math.round((1 - left / FELLING.time) * 50) / 50 }));
/** A sapper who has reached his place swings his tool. Whoever strikes the last blow finishes the work for everyone. */
function labor(battle: Battle, s: Soldier, job: Labor, dt: number, events: Events) {
  if (distance(s, job.at) > SAPPERS.close) { s.digs = null; return; }
  if (job.left <= 0) { // his part is done, so he helps with the nearest one that isn't
    const next = closest(job.at, (job.bill?.parts ?? []).filter(({ left }) => left > 0).map((part) => ({ ...part.at, part })));
    if (next) s.goal = { x: s.x + next.x - job.at.x, z: s.z + next.z - job.at.z, heading: s.heading };
    s.digs = next?.part ?? null;
    return;
  }
  s.post = null;
  job.left -= dt;
  if (job.left > 0) return;
  if (job.bill && !job.bill.paid) { job.bill.paid = true; battle.regiments.get(s.regiment)!.works--; }
  battle.ground.scar(job.mark);
  events.marks.push(job.mark);
  if (!job.tree) return;
  const legion = battle.regiments.get(s.regiment)!, crew = battle.soldiers.filter((m) => m.digs === job);
  legion.works = Math.min(SAPPERS.works, legion.works + 1);
  for (const m of crew) m.digs = null;
  const next = legion.works < SAPPERS.works && battle.ground.treeNear(job.at, FELLING.reach, isChopped(battle));
  if (next) fell(battle, crew, next);
}

/** A house gives good cover, but only a few men fit in, and cannons and crowds at the door drive them out. `force` is how many seconds one man would need to break in. */
const HOUSE = { reach: 26, cover: 0.32, sideways: 1.35, force: 85, sapper: 4, crowd: 1.8, lingers: 0.7, turns: 0.45, ruined: 6, splinters: 0.5, driven: 12 };
/** The nearest men with muskets go in by the front door, one for each window. Flag bearers and generals stay outside. */
function enterHouse(battle: Battle, side: Side, men: Soldier[], at: Point) {
  const { ground } = battle, house = ground.houseNear(at, HOUSE.reach);
  if (house === null || (battle.houses.get(house)?.hits ?? 0) >= HOUSE.ruined || battle.soldiers.some((s) => s.within === house && s.side !== side)) return;
  const door = ground.doorOf(ground.buildings[house]), room = ground.postsIn(ground.buildings[house]).length - battle.soldiers.filter((s) => s.house === house && !men.includes(s)).length;
  const going = men.filter((s) => s.role === 'soldier' && isMusketeer(s.type)).sort((a, b) => distance(a, door) - distance(b, door)).slice(0, Math.max(0, room));
  const staying = going.filter((s) => s.within === house);
  release(going.filter((s) => !staying.includes(s)));
  for (const s of going) { s.house = house; if (!staying.includes(s)) Object.assign(s, { goal: { ...door, heading: headingTo(s, door) }, formation: 'line', rank: 0 } satisfies Partial<Soldier>); }
}
const heldAt = (battle: Battle, house: number): Held => battle.houses.get(house) ?? battle.houses.set(house, { breakIn: 0, hits: 0, door: 0, busy: 0, last: null }).get(house)!;
/** Men go through a front door one after another. The first pushes it open, and the last one in shuts it. */
const DOORWAY = { near: 1.8, pace: 1.7, swing: 0.8, turn: 0.45, inside: -1.9, waits: -2.1, arm: 0.46, shuts: [1.1, 0.55] }; // `arm` is how far from it he can push it, and `shuts` where he stands behind it to shut it: from its hinge, and from its boards
/** Takes a man in by the door, or out when he has been called away. Returns whether that is all he does now. */
function useDoor(battle: Battle, s: Soldier, dt: number): boolean {
  const house = s.doorway?.house ?? s.within ?? s.house, { ground } = battle;
  if (house === null || (s.within !== null && s.house === s.within)) return false;
  if (isRouting(battle, s)) { s.doorway = null; if (s.within === null) s.house = null; return false; }
  const building = ground.buildings[house], front = ground.doorOf(building), held = heldAt(battle, house), isLost = held.hits >= HOUSE.ruined || battle.soldiers.some((m) => m.within === house && m.side !== s.side);
  if (!s.doorway) {
    const leaves = s.within !== null, away = distance(s, front);
    if (!leaves) {
      if (isLost || (!s.goal && away > 4)) { s.house = s.goal = null; return false; }
      if (s.goal && away > DOORWAY.near) return false; // still on his way
    }
    if (battle.time < held.busy) { // he waits for his turn, unless someone attacks him
      if (leaves) return true;
      if (battle.crowd.within(s, 3.5).some((m) => m.side !== s.side)) return false;
      s.heading = headingTo(s, front);
      return true;
    }
    held.busy = battle.time + DOORWAY.turn + (held.door < 1 ? DOORWAY.swing : 0);
    s.doorway = { house, out: leaves, ahead: leaves ? DOORWAY.waits : null };
    s.within = s.window = s.station = s.post = null;
    s.shutting = false;
  }
  const way = s.doorway, step = DOORWAY.pace * dt;
  way.out = s.house !== house || isLost;
  if (way.ahead === null) { // the last step to the door
    const left = distance(s, front);
    if (way.out) { s.doorway = null; return false; }
    s.heading = headingTo(s, front);
    if (left > step) { s.x += Math.sin(s.heading) * step; s.z += Math.cos(s.heading) * step; return true; }
    way.ahead = 0.9;
  }
  if (way.out) {
    if (held.door < 1 && way.ahead < 0) held.door = Math.min(1, held.door + dt / DOORWAY.swing);
    else way.ahead += step;
    if (way.ahead >= 0.9) { s.doorway = null; if (isLost) s.house = null; return false; }
  } else {
    // He gives it a push at arm's length, and waits until it is out of his way.
    if (held.door < 1 && way.ahead <= DOORWAY.arm) held.door = Math.min(1, held.door + dt / DOORWAY.swing);
    else way.ahead = Math.max(held.door < 1 ? DOORWAY.arm : DOORWAY.inside, way.ahead - step);
    if (way.ahead <= DOORWAY.inside) { Object.assign(s, { within: house, goal: null, doorway: null } satisfies Partial<Soldier>); held.last = s.id; return true; }
  }
  Object.assign(s, { ...ground.atDoor(building, way.ahead), heading: building.turn + (way.out ? 0 : Math.PI) } satisfies Partial<Soldier>);
  return true;
}
/** Whether a man is inside a house. One who loses his nerve is out by the shortest way. */
function isIndoors(battle: Battle, s: Soldier): boolean {
  if (s.within === null) return false;
  if (!isRouting(battle, s)) return true;
  Object.assign(s, { ...battle.ground.outside(s, 0.6), within: null, window: null, station: null, post: null, house: null, shutting: false } satisfies Partial<Soldier>);
  return false;
}
/** He shoots from a window, steps back to load, and lets the next man have it. */
/** One man in a house goes to a window and keeps to it. Whoever has it takes his. */
function keepWindow(battle: Battle, man: Soldier | undefined, window: number) {
  if (!man || man.within === null || !battle.ground.postsIn(battle.ground.buildings[man.within])[window]) return;
  const left = man.station ?? man.window;
  for (const s of battle.soldiers) if (s !== man && s.within === man.within && (s.window === window || s.station === window)) s.station = s.window = left;
  man.station = man.window = window;
}
function holdHouse(battle: Battle, s: Soldier, dt: number, wound: (s: Soldier) => void, events: Events) {
  const { ground } = battle, building = ground.buildings[s.within!], posts = ground.postsIn(building), held = heldAt(battle, s.within!);
  s.shutting = held.last === s.id && held.door > 0 && !battle.soldiers.some((m) => m.doorway?.house === s.within || (m.house === s.within && m.within === null));
  if (s.shutting) {
    // He stands behind the door and pushes it shut.
    held.door = Math.max(0, held.door - dt / DOORWAY.swing);
    const angle = held.door * DOOR.opens, sin = Math.sin(angle), cos = Math.cos(angle), [along, behind] = DOORWAY.shuts;
    Object.assign(s, { ...ground.atDoor(building, -DOOR.deep - along * sin - behind * cos, -DOOR.half + along * cos - behind * sin), heading: building.turn + angle, window: null } satisfies Partial<Soldier>);
    return;
  }
  const sees = (post: Post) => findTarget(battle, { ...s, ...post });
  if (!s.loaded || s.reloadLeft > 0) { if (battle.time - (s.firedAt ?? 0) > HOUSE.lingers) s.window = null; }
  else if (s.station !== null) s.window = s.station;
  else if (s.window === null || battle.random() < dt * 0.8) {
    const free = posts.map((_, i) => i).filter((i) => i === s.window || !battle.soldiers.some((m) => m.within === s.within && (m.window === i || m.station === i)));
    if (s.window === null || !sees(posts[s.window])) {
      const best = free.map((i) => ({ i, foe: sees(posts[i]) })).filter(({ foe }) => foe).sort((a, b) => distance(posts[a.i], a.foe!) - distance(posts[b.i], b.foe!))[0];
      s.window = best?.i ?? s.window ?? (free.length ? free[Math.floor(battle.random() * free.length)] : null);
    }
  }
  const post = s.window === null ? null : posts[s.window];
  Object.assign(s, post ? { x: post.x, z: post.z, heading: post.heading } : ground.roomIn(building, (s.id * 0.37) % 1));
  if (s.loaded && !post) { s.drill = s.wanted = 'ready'; return; }
  const target = post && sees(post), willing = s.atWill;
  s.atWill = true; // nobody can shout orders through a wall
  if (s.wanted === 'march') s.wanted = 'ready';
  workGun(battle, s, dt, wound, events);
  s.atWill = willing;
  // He can't turn so far that his musket would go through the wall.
  if (target) { const off = headingTo(s, target) - post.heading; s.heading = post.heading + Math.max(-HOUSE.turns, Math.min(HOUSE.turns, Math.atan2(Math.sin(off), Math.cos(off)))); }
}
/** Whether the house he is in hides a man from someone: he is away from the windows, or his is on another side. */
function isHidden(battle: Battle, from: Point, at: Soldier): boolean {
  if (at.within === null) return false;
  const post = at.window === null ? null : battle.ground.postsIn(battle.ground.buildings[at.within])[at.window], off = post && headingTo(at, from) - post.heading;
  return off === null || Math.abs(Math.atan2(Math.sin(off), Math.cos(off))) > HOUSE.sideways;
}
/** Enemies who crowd around a house break in the doors, sappers fastest of all. */
function stormHouses(battle: Battle, dt: number) {
  for (const [house, held] of battle.houses) {
    const garrison = battle.soldiers.filter((s) => s.within === house);
    if (!garrison.length) { held.breakIn = 0; continue; }
    if (!garrison.some((s) => s.id === held.last)) held.last = garrison[0].id; // someone has to shut the door
    const crowd = battle.soldiers.filter((s) => s.side !== garrison[0].side && s.role === 'soldier' && !isMounted(s.type) && s.within === null && !isRouting(battle, s) && battle.ground.toHouse(house, s) < HOUSE.crowd).reduce((sum, s) => sum + (s.type === 'sappers' ? HOUSE.sapper : 1), 0);
    held.breakIn = Math.max(0, held.breakIn + (atPeace(battle) ? 0 : crowd > garrison.length * 0.7 ? crowd : -20) * dt);
    if (held.breakIn > HOUSE.force) driveOut(battle, garrison);
  }
}
function driveOut(battle: Battle, garrison: Soldier[]) {
  release(garrison);
  for (const s of garrison) Object.assign(s, { ...battle.ground.outside(s, 0.6), within: null, window: null, station: null, post: null, shutting: false } satisfies Partial<Soldier>);
  for (const s of garrison) s.stumble = battle.random() * 0.8;
  for (const id of new Set(garrison.map((s) => s.regiment))) battle.regiments.get(id)!.morale -= HOUSE.driven;
}
/** A cannonball or shell that hits a house with men in it. After a few of them the house is a ruin, and nobody can stay. */
function batter(battle: Battle, at: Point, force: number, wound: (s: Soldier) => void, events: Events) {
  for (const [house, held] of battle.houses) {
    const garrison = battle.soldiers.filter((s) => s.within === house);
    if (!garrison.length || battle.ground.toHouse(house, at) > 0.8) continue;
    held.hits += force;
    if (battle.random() < HOUSE.splinters) { const hit = garrison[Math.floor(battle.random() * garrison.length)]; wound(hit); wound(hit); }
    events.marks.push({ x: at.x, z: at.z, radius: 0, depth: 0, breach: null, battered: true });
    if (held.hits >= HOUSE.ruined) driveOut(battle, garrison);
  }
}

/** Whether he rests his musket on a wall. */
const isLeaning = (battle: Battle, s: Soldier) => isMusketeer(s.type) && s.role === 'soldier' && !s.goal && s.chase === null && battle.ground.isLeaning(s, s.heading);

const FACES_WITHIN = 45; // men who march to a spot this near an enemy they can see end up facing him, whichever way they came
function march(battle: Battle, men: Soldier[], to: Point) {
  const from = middle(men), enemy = nearestSeen(battle, men[0].side, to);
  const turned = distance(from, to) > 3, front = enemy && distance(enemy, to) < FACES_WITHIN && distance(enemy, to) > 1 ? headingTo(to, enemy) : turned ? headingTo(from, to) : null;
  const inLine = men.filter((s) => s.formation === 'line');
  const others = men.filter((s) => s.formation !== 'line');
  release(men);
  if (inLine.length) {
    const target = clampToMap(others.length ? offsetFrom(to, middle(inLine), from) : to);
    const { ground } = battle;
    if (ground.spec.siege && ground.isInCity(target) && ground.toRampart(target) < WALL_POST) {
      // Defenders man the wall: they line up along the bank behind it, looking out.
      formLine(inLine, target, ground.onWall(target, 2).heading);
      for (const s of inLine) if (s.goal && ground.toRampart(s.goal) < WALL_POST + 6) s.goal = ground.onWall(s.goal, s.role === 'gun' ? 3 : 1.75 + (s.role === 'flag' ? 3 : s.rank * 1.1));
    } else formLine(inLine, target, front ?? averageHeading(inLine));
  }
  for (const group of byRegiment(others)) {
    // Squares and columns keep their places relative to each other.
    const target = clampToMap(offsetFrom(to, middle(group), from));
    arrange(group, target, front ?? group[0].heading, group[0].formation);
  }
}

function attack(battle: Battle, everyone: Soldier[], regiment: number, target: Point) {
  const men = everyone.filter((s) => !carriesFlag(s) || everyone.some((m) => m.regiment === s.regiment && m !== s)); // no flag goes in alone
  startCharge(battle, men.filter((s) => isMounted(s.type) || s.type === 'mercenaries' || s.type === 'sappers'), regiment); // with the sword, the lance or the bayonet
  for (const type of ['infantry', 'riflemen', 'artillery', 'mortars'] as const) {
    const group = men.filter((s) => s.type === type);
    if (!group.length) continue;
    const center = middle(group);
    const reach = STATS[type].range * 0.65;
    const d = distance(center, target);
    const stand = d > reach
      ? { x: target.x + ((center.x - target.x) / d) * reach, z: target.z + ((center.z - target.z) / d) * reach }
      : center;
    release(group);
    formLine(group, stand, headingTo(center, target));
    for (const s of group) { s.attacking = true; s.atWill = hasGun(s); } // and open fire once there
  }
}

/** Each regiment runs at the enemy nearest to it. */
function chargeNearest(battle: Battle, side: Side, men: Soldier[]) {
  for (const group of byRegiment(men.filter((s) => !isBattery(s.type) && s.type !== 'band'))) {
    const enemy = nearestSeen(battle, side, middle(group));
    if (enemy) startCharge(battle, group, enemy.regiment);
  }
}
function startCharge(battle: Battle, men: Soldier[], regiment: number) {
  release(men);
  for (const riders of byRegiment(men.filter((s) => isMounted(s.type)))) { const sweep = sweepOf(battle, riders, regiment); for (const s of riders) s.sweep = sweep; }
  for (const s of men) {
    s.chase = regiment;
    s.charging = true;
    // A general who charges takes his own guards with him, but not a fallen teammate's; guards sent alone leave him.
    if (s.role === 'guard' || (s.role === 'flag' && s.type === 'general')) s.serves = men.find((m) => m.role === 'leader' && m.regiment === s.regiment)?.id ?? null;
  }
}

/** Horsemen don't ride straight at the muskets. They swing out toward the nearer flank and come in from the side. */
const SWEEP = { from: 20, angle: 0.85, look: 7 }; // how far off the enemy has to be, how far they swing out in radians, and how far ahead a rider looks for a clear way
/** How far a rider swings out while the enemy is this far away. It shrinks as he comes closer, which makes his way a part of a circle. */
const swing = (sweep: number, away: number) => Math.sign(sweep) * Math.asin(Math.min(Math.sin(SWEEP.angle), Math.abs(sweep) * away));
function sweepOf(battle: Battle, riders: Soldier[], regiment: number): number {
  const { ground } = battle, foes = battle.soldiers.filter((s) => s.regiment === regiment && s.role !== 'gun' && battle.seen[riders[0].side].has(s.id));
  if (!foes.length) return 0;
  const start = middle(riders), end = middle(foes), away = distance(start, end), off = headingTo(end, start) - averageHeading(foes);
  if (away < SWEEP.from || Math.cos(off) < 0) return 0; // too close, or already behind them
  const isOpen = (sweep: number) => {
    for (let at = start, i = 0; i < 40; i++) {
      const left = distance(at, end);
      if (left < SWEEP.look) return true;
      const heading = headingTo(at, end) + swing(sweep, left), next = { x: at.x + Math.sin(heading) * 4, z: at.z + Math.cos(heading) * 4 };
      if (distance(next, clampToMap(next)) > 0.1 || !ground.isClear(at, next, 1, true) || ground.inWoods(next)) return false;
      at = next;
    }
    return false;
  };
  if (!ground.isClear(start, end, 1, true)) return 0;
  const sharp = Math.sin(SWEEP.angle) / away, nearer = Math.sin(off) > 0 ? -sharp : sharp;
  return [nearer, -nearer].find(isOpen) ?? 0;
}

function averageHeading(men: Soldier[]): number {
  return Math.atan2(men.reduce((sum, s) => sum + Math.sin(s.heading), 0), men.reduce((sum, s) => sum + Math.cos(s.heading), 0));
}

/** One line, one man deep, shared by every regiment in the group. The band, horsemen, guns and the general line up behind. */
function formLine(men: Soldier[], center: Point, heading: number) {
  const right = { x: Math.cos(heading), z: -Math.sin(heading) };
  const across = (p: Point) => p.x * right.x + p.z * right.z;
  const leaders = men.filter((s) => s.role === 'leader');
  const party = new Set(leaders.map((s) => s.id));
  const guns = men.filter((s) => s.role === 'gun');
  const batteries = new Set(guns.map((g) => g.id));
  const attached = (s: Soldier) => s.serves !== null && (party.has(s.serves) || batteries.has(s.serves));
  const alone = men.filter((s) => s.role !== 'gun' && s.role !== 'leader' && !attached(s));
  // Anyone ordered away from his gun or his general leaves it.
  for (const s of alone) s.serves = null;
  const flags = alone.filter((s) => s.role === 'flag');
  const rows = [
    { men: alone.filter((s) => s.role !== 'flag' && s.type !== 'band' && !isMounted(s.type)), spacing: STATS.infantry.spacing },
    { men: alone.filter((s) => s.role !== 'flag' && s.type === 'band'), spacing: STATS.band.spacing },
    { men: alone.filter((s) => s.role !== 'flag' && isMounted(s.type)), spacing: STATS.sabers.spacing },
    { men: guns, spacing: GUN_SPACING },
    { men: leaders, spacing: 6 },
  ];
  let ahead = 0;
  for (const row of rows) {
    if (!row.men.length) continue;
    // Regiments stay together, and nobody crosses the line to reach his place.
    const ordered = byRegiment(row.men).sort((a, b) => across(middle(a)) - across(middle(b))).flatMap((group) => {
      return group.sort((a, b) => across(a) - across(b));
    });
    const files = Math.min(ordered.length, Math.floor(LINE_WIDTH / row.spacing));
    const ranks = Math.ceil(ordered.length / files);
    ordered.forEach((s, i) => {
      const file = Math.floor(i / ranks);
      const rank = i % ranks;
      sendTo(s, center, heading, { ahead: ahead - rank * 1.3, side: (file - (Math.ceil(ordered.length / ranks) - 1) / 2) * row.spacing, turn: 0, rank }, 'line');
    });
    // Each flag bearer stands safely behind the middle of his own. A battery's flag flies between its guns, or behind a single one.
    for (const flag of flags) {
      const own = row.men.filter((s) => s.regiment === flag.regiment);
      if (!own.length) continue;
      const back = row.men === guns ? (own.length % 2 ? 2.8 : 0) : (ranks - 1) * 1.3 + FLAG_BEHIND.line;
      sendTo(flag, center, heading, { ahead: ahead - back, side: across(middle(own.map((s) => s.goal!))) - across(center), turn: 0, rank: 1 }, 'line');
    }
    ahead -= row.men === rows[0].men ? 7 : 8;
  }
  for (const flag of flags) if (!flag.goal) sendTo(flag, center, heading, { ahead: 0, side: 0, turn: 0, rank: 1 }, 'line');

  // Slide the whole line back onto the map rather than bunching men at its edge.
  const goals = men.flatMap((s) => (s.goal ? [s.goal] : []));
  for (const [axis, limit] of [['x', MAP.halfWidth - 1], ['z', MAP.halfDepth - 1]] as const) {
    const low = Math.min(...goals.map((g) => g[axis])), high = Math.max(...goals.map((g) => g[axis]));
    const shift = high > limit ? limit - high : low < -limit ? -limit - low : 0;
    for (const g of goals) g[axis] += shift;
  }
  for (const g of goals) Object.assign(g, clampToMap(g));
}

/** Nobody stands exactly where the drill book says: how far off, in meters and radians. `rank` is how far whole ranks of a column drift aside. */
const UNEVEN: Record<Formation, { ahead: number; side: number; turn: number; rank: number }> = {
  line: { ahead: 0.17, side: 0.1, turn: 0.1, rank: 0 },
  column: { ahead: 0.3, side: 0.16, turn: 0.15, rank: 0.35 },
  square: { ahead: 0.07, side: 0.05, turn: 0.06, rank: 0 }, // a gap would let horsemen in
  skirmish: { ahead: 0.8, side: 0.45, turn: 0.35, rank: 0 },
};
/** From -1 to 1, always the same for the same numbers, so men don't shuffle when an order is repeated. */
const quirk = (a: number, b: number) => { const v = Math.sin(a * 12.9898 + b * 78.233) * 43758.5453; return (v - Math.floor(v)) * 2 - 1; };

function sendTo(s: Soldier, center: Point, heading: number, slot: Slot, formation: Formation) {
  const off = UNEVEN[formation], much = s.role === 'soldier' || s.type === 'band' ? (isMounted(s.type) ? 2 : 1) : 0; // guns and flags mark the place for the others
  const ahead = slot.ahead + quirk(s.id, 1) * off.ahead * much, side = slot.side + (quirk(s.id, 2) * off.side + quirk(s.regiment, slot.rank + 3) * off.rank) * much;
  s.goal = {
    x: center.x + Math.sin(heading) * ahead + Math.cos(heading) * side,
    z: center.z + Math.cos(heading) * ahead - Math.sin(heading) * side,
    heading: heading + slot.turn + quirk(s.id, 4) * off.turn * much,
  };
  s.formation = formation;
  s.rank = slot.rank;
}

/** How far behind the last man the flag flies, in meters. Columns and squares keep it in their middle instead, with men all around. */
const FLAG_BEHIND = { line: 2.5, skirmish: 7 };

/** Opens a gap in the middle of a formation for the flag, by moving the men beside it outward. */
function makeRoom(slots: Slot[], spacing: number) {
  const beside = slots.filter((slot) => Math.abs(slot.ahead) < spacing * 0.55);
  const gap = spacing - Math.min(...beside.map((slot) => Math.abs(slot.side)));
  if (gap > 0 && beside.length) for (const slot of beside) slot.side += slot.side < 0 ? -gap : gap;
}

/** Sends a group from one regiment to its places in a formation centered on `center`. */
function arrange(men: Soldier[], center: Point, heading: number, formation: Formation) {
  // Only foot soldiers form squares and columns of men; horses and guns line up instead.
  if (formation === 'line' || isBattery(men[0].type) || men[0].type === 'general' || (formation === 'square' && !isMusketeer(men[0].type))) {
    return formLine(men, center, heading);
  }
  const { spacing } = STATS[men[0].type];
  const waiting = new Set(men.filter((s) => s.role !== 'flag'));
  const flags = men.filter((s) => s.role === 'flag');
  const slots = formationSlots(waiting.size, formation, spacing);
  const behind = formation === 'skirmish' && slots.length ? Math.min(...slots.map((slot) => slot.ahead)) - FLAG_BEHIND.skirmish : 0;
  if (flags.length && !behind) makeRoom(slots, spacing);
  for (const slot of slots) {
    const spot = {
      x: center.x + Math.sin(heading) * slot.ahead + Math.cos(heading) * slot.side,
      z: center.z + Math.cos(heading) * slot.ahead - Math.sin(heading) * slot.side,
    };
    const man = closest(spot, waiting)!;
    waiting.delete(man);
    sendTo(man, center, heading, slot, formation);
  }
  for (const s of flags) sendTo(s, center, heading, { ahead: behind, side: 0, turn: 0, rank: 1 }, formation);
  for (const s of men) if (s.goal) Object.assign(s.goal, clampToMap(s.goal));
}

// --- Draws and surrender

const DRAW = { again: 60, ends: 6 }; // seconds after a refusal until he may ask again, and from a yes until the battle is over
const HOSTILE = new Set<Command['kind']>(['attack', 'bombard', 'fire', 'charge']);
/** Nobody fights any more once the generals have agreed on a draw, or an army has surrendered. */
export const atPeace = (battle: Battle) => battle.draw.ends !== null || battle.surrender !== null;
const SURRENDER_SECONDS = 8; // time to wave the white flags and read the letter
/** Everyone stops where he is. */
function standDown(battle: Battle) {
  release(battle.soldiers.filter((s) => !s.arriving));
  for (const s of battle.soldiers) s.heard = null;
}
/** Both armies stop where they are while the white flags go up. Then the battle is over. */
export function surrender(battle: Battle, side: Side, reason: string) {
  if (battle.winner || atPeace(battle)) return;
  if (battle.countdown > 0) return finish(battle, otherSide(side), reason);
  battle.surrender = { side, at: battle.time + SURRENDER_SECONDS, reason };
  standDown(battle);
}

/** Offers a draw, or answers the enemy's offer, which waits for as long as it takes. */
function parley(battle: Battle, side: Side, says: 'draw' | 'agree' | 'refuse') {
  const { draw, time } = battle;
  if (battle.winner || battle.countdown > 0 || atPeace(battle)) return;
  if (says === 'draw') { if (!draw.offer && time >= draw.next) draw.offer = { side, at: time }; return; }
  if (!draw.offer || draw.offer.side === side) return;
  draw.offer = null;
  draw.next = time + DRAW.again;
  if (says === 'refuse') return;
  draw.ends = time + DRAW.ends;
  standDown(battle);
}
const PEACE_GAP = 20;
/** Nobody may use the peace to walk up to the enemy. */
const closesIn = (s: Soldier, grid: Grid) => grid.within(s, PEACE_GAP).some((e) => e.side !== s.side && e.role !== 'gun' && distance(s.goal!, e) < distance(s, e));

// --- Advancing time

/** Every so often the wind picks a new direction and swings slowly round to it. */
function turnWind({ wind, time, random }: Battle, dt: number) {
  if (time > wind.shiftsAt) { wind.next += (random() - 0.5) * Math.PI * 1.4; wind.shiftsAt = time + 25 + random() * 40; }
  wind.bearing += (wind.next - wind.bearing) * (1 - Math.exp(-dt * 0.18));
}

export function step(battle: Battle, dt: number): Events {
  const events: Events = { shots: [], deaths: [], clashes: [], flags: [], marks: [], kills: [], parries: [], crews: [], blasts: [] };
  if (battle.winner) return events;
  if (battle.countdown > 0) {
    battle.countdown = Math.max(0, battle.countdown - dt);
    return events;
  }
  battle.time += dt;
  turnWind(battle, dt);
  if (battle.surrender && battle.time >= battle.surrender.at) { finish(battle, otherSide(battle.surrender.side), battle.surrender.reason); return events; }
  if (battle.draw.ends !== null && battle.time >= battle.draw.ends) { finish(battle, 'draw', DRAWN); return events; }
  const peace = atPeace(battle);
  const byId = new Map(battle.soldiers.map((s) => [s.id, s]));
  const grid = battle.crowd = new Grid(battle.soldiers.filter((s) => s.within === null));
  const wounds = new Map<Soldier, { hits: number; by: number }>(); // whoever hit him last gets the credit
  const woundBy = (by: Soldier) => (s: Soldier) => wounds.set(s, { hits: (wounds.get(s)?.hits ?? 0) + 1, by: by.id });

  updateMorale(battle, dt, playingBands(battle));
  attend(battle, false);
  marchOn(battle);
  const targets = enemiesByRegiment(battle);
  const bands = playingBands(battle);
  const flagSeekers = sendForFlags(battle), toGo = wayLeft(battle);
  for (const s of battle.soldiers) {
    if (s.arriving && Math.abs(s.x) < MAP.halfWidth - 2 && Math.abs(s.z) < MAP.halfDepth - 2) s.arriving = false;
    s.strikeLeft = Math.max(0, s.strikeLeft - dt);
    s.striking = Math.max(0, s.striking - dt);
    s.stumble = Math.max(0, s.stumble - dt);
    if (s.goal || s.charging) { s.post = null; s.glance = 0; }
    s.fatigue = Math.max(0, Math.min(1, s.fatigue + (s.charging ? dt / TIRED.after : -dt / TIRED.rested)));
    actOnOrder(battle, s);
    if (useDoor(battle, s, dt)) continue;
    if (isIndoors(battle, s)) { holdHouse(battle, s, dt, woundBy(s), events); continue; }
    if (isRouting(battle, s)) {
      if (s.role !== 'gun') walk(battle, s, { x: homeEdge(s.side), z: s.z }, dt, FLEEING_SPEED);
      continue;
    }
    if (isDown(s) && !s.chase && !s.goal) continue; // flat on his back
    if (!peace && melee(battle, s, grid, woundBy(s), events)) {
      if (!isMounted(s.type)) continue; // foot soldiers stand and fight
    }
    if (s.through) { breakThrough(battle, s, s.through, grid, dt); continue; }
    if (!peace && guardGeneral(battle, s, grid, dt)) continue;
    if (peace && s.goal && !s.arriving && closesIn(s, grid)) s.goal = null;
    if (s.mans !== null) { manGun(battle, s, byId.get(s.mans), dt, events); continue; }
    const flag = flagSeekers.get(s);
    if (flag) fetchFlag(battle, s, flag, dt, events);
    else if (s.chase !== null && carriesFlag(s)) hangBack(battle, s, targets, dt);
    else if (s.chase !== null) charge(battle, s, grid, targets, dt);
    else if (!peace && !carriesFlag(s) && (!s.goal || s.attacking) && survive(battle, s, grid, dt)) continue;
    else if (s.goal) {
      const shape = isMusketeer(s.type) ? FORMATION_SPEED[s.formation] : 1;
      const pull = s.role === 'gun' ? Math.max(0.2, crewOf(battle, s).length / 4) * inConvoy(battle, s) : 1;
      const music = !isMounted(s.type) && hearsBand(s, bands) ? BAND_MARCH : 1;
      // Neighbors drift together, so a marching line bends instead of falling apart.
      const sway = s.role === 'gun' || s.role === 'crew' ? 1 : 1 + SWAY * Math.sin(s.x * 0.3 + s.z * 0.21 + battle.time * 0.9 + s.regiment);
      if (walk(battle, s, s.goal, dt, shape * pull * music * sway * inStep(s, toGo.get(s.regiment)))) {
        s.heading = s.goal.heading;
        s.goal = null;
      }
    } else if (s.digs) {
      labor(battle, s, s.digs, dt, events);
    } else {
      standAside(battle, s, dt);
      if (hasGun(s)) workGun(battle, s, dt, woundBy(s), events);
    }
  }
  stormHouses(battle, dt);
  separate(battle, new Grid(battle.soldiers.filter((s) => s.within === null && !s.doorway)), dt);
  burstShells(battle, byId, woundBy, events);

  // Applied together, so neither side gains from being earlier in the list.
  for (const [s, { hits, by }] of wounds) {
    s.hp -= hits;
    if (s.hp > 0 || s.role === 'gun') continue;
    byId.delete(s.id);
    events.deaths.push(s.id);
    events.kills.push({ by, of: s.id });
    battle.casualties[s.side]++;
    const legion = battle.regiments.get(s.regiment)!;
    if (s.role === 'flag' && !legion.lostFlag) { // only the first time comes as a shock
      legion.lostFlag = true;
      for (const r of battle.regiments.values()) if (r.side === s.side && r.type !== 'general') r.morale -= (r.id === s.regiment ? FLAG_LOST.own : FLAG_LOST.others) * nerve(r);
    }
    if (s.role === 'flag') battle.fallenFlags.push({ x: s.x, z: s.z, from: s.id, regiment: s.regiment, at: battle.time + FLAG_RAISED.notice });
    if (legion.type === 'general') continue; // his guards never run
    legion.morale -= (145 / legion.size) * nerve(legion) * (hearsBand(s, bands) ? BAND_STEADY : 1);
    legion.calmFor = 0;
    hearten(battle, s);
  }
  battle.soldiers = battle.soldiers.filter((s) => byId.has(s.id) && !(s.role !== 'gun' && isRouting(battle, s) && Math.abs(s.x) >= MAP.halfWidth - 0.5));
  updateSight(battle);
  updateVictory(battle);
  return events;
}

/** For each fallen flag, the man of its legion who goes to pick it up. Gunners and bandsmen have their hands full. */
function sendForFlags(battle: Battle): Map<Soldier, Battle['fallenFlags'][number]> {
  const seekers = new Map<Soldier, Battle['fallenFlags'][number]>();
  battle.fallenFlags = battle.fallenFlags.filter((flag) => !battle.regiments.get(flag.regiment)!.routing);
  for (const flag of battle.fallenFlags) {
    if (battle.time < flag.at) continue;
    const man = closest(flag, battle.soldiers.filter((s) => s.regiment === flag.regiment && s.role === 'soldier' && s.house === null && distance(s, flag) < FLAG_RAISED.reach));
    if (man) seekers.set(man, flag);
  }
  return seekers;
}
/** The nearest of these men who carry muskets run to a cannon to fill the gaps in its crew. */
function sendCrew(battle: Battle, men: Soldier[], id: number) {
  const gun = battle.soldiers.find((s) => s.id === id && s.role === 'gun' && s.side === men[0].side && s.seat === men[0].seat);
  if (!gun) return;
  const missing = GUN_CREW - crewOf(battle, gun).length - battle.soldiers.filter((s) => s.mans === id).length;
  const able = men.filter((s) => s.role === 'soldier' && isMusketeer(s.type) && s.mans === null).sort((a, b) => distance(a, gun) - distance(b, gun)).slice(0, Math.max(0, missing));
  release(able);
  for (const s of able) s.mans = id;
}
/** He runs to the cannon, and belongs to its battery once he gets there. */
function manGun(battle: Battle, s: Soldier, gun: Soldier | undefined, dt: number, events: Events) {
  if (!gun || crewOf(battle, gun).length >= GUN_CREW) { s.mans = null; return; }
  events.crews.push(s.id);
  if (distance(s, gun) > 2.2) { walk(battle, s, gun, dt, CHARGE_SPEED.foot); return; }
  release([s]);
  const battery = battle.regiments.get(gun.regiment)!;
  battery.routing = false;
  battery.morale = Math.max(battery.morale, 60);
  Object.assign(s, { role: 'crew', type: gun.type, regiment: gun.regiment, serves: gun.id, formation: 'line', rank: 0, atWill: false, loaded: true, reloadLeft: 0, height: 1, heard: null } satisfies Partial<Soldier>);
}

function fetchFlag(battle: Battle, s: Soldier, flag: Battle['fallenFlags'][number], dt: number, events: Events) {
  if (distance(s, flag) > 1.2 && !walk(battle, s, flag, dt, CHARGE_SPEED.foot)) return;
  battle.fallenFlags = battle.fallenFlags.filter((f) => f !== flag);
  Object.assign(s, { role: 'flag', drill: 'march', wanted: 'march', fireIn: null, atWill: false, loaded: true, reloadLeft: 0 } satisfies Partial<Soldier>);
  const regiment = battle.regiments.get(s.regiment)!;
  regiment.morale = Math.min(100, regiment.morale + FLAG_RAISED.morale);
  events.flags.push({ by: s.id, from: flag.from });
}

/** From 0 for a steady man to 1 for one whose legion has lost all heart. */
function fearOf(battle: Battle, s: Soldier): number {
  return Math.max(0, 1 - battle.regiments.get(s.regiment)!.morale / SHAKEN.below);
}

/** How long this man takes to load this time. */
function loadingTime(battle: Battle, s: Soldier): number {
  return STATS[s.type].reload * (LOADING_PACE.least + battle.random() * LOADING_PACE.spread) * (1 + SHAKEN.loading * fearOf(battle, s)) * (hearsBand(s, playingBands(battle)) ? BAND_LOADING : 1);
}

function workGun(battle: Battle, s: Soldier, dt: number, wound: (s: Soldier) => void, events: Events) {
  const crew = s.role === 'gun' ? crewOf(battle, s).filter((c) => distance(c, s) < 4).length : 0;
  if (s.role === 'gun' && crew < 2) return;

  if (s.bombard && s.type !== 'mortars' && battle.ground.toRampart(s.bombard) > 1.5) { s.bombard = null; s.atWill = true; } // it is down: now anyone behind it
  if (s.bombard) {
    s.wanted = 'aim';
    s.heading = headingTo(s, s.bombard);
    if (s.drill === 'aim' && distance(s, s.bombard) >= STATS[s.type].minRange) s.fireIn ??= battle.random() * 0.8;
  } else if (s.atWill) {
    if (findTarget(battle, s)) {
      s.wanted = 'aim';
      if (s.drill === 'aim') s.fireIn ??= battle.random() * 0.8;
    } else if (s.wanted === 'aim') s.wanted = 'ready';
  }
  // Behind a wall he levels his musket over it without being told, and waits for the order to fire.
  if (s.loaded && s.role === 'soldier' && !atPeace(battle) && isLeaning(battle, s)) s.wanted = 'aim';
  if (s.reloadLeft > 0) {
    s.reloadLeft = Math.max(0, s.reloadLeft - dt);
    s.loaded = s.reloadLeft === 0;
    return;
  }
  if (!s.loaded) {
    if (s.atWill || s.bombard) s.reloadLeft = loadingTime(battle, s); // otherwise he waits for the order
    return;
  }
  const now = DRILL_ORDER.indexOf(s.drill);
  if (DRILL_ORDER.indexOf(s.wanted) > now) {
    if (s.stageLeft <= 0) s.stageLeft = DRILL_SECONDS * (0.85 + battle.random() * 0.3);
    s.stageLeft -= dt;
    if (s.stageLeft <= 0) s.drill = DRILL_ORDER[now + 1];
    return;
  }
  if (atPeace(battle)) s.fireIn = null;
  if (s.drill !== 'aim' || s.fireIn === null) return;
  s.fireIn -= dt;
  if (s.fireIn > 0) return;
  if (s.role !== 'gun' && battle.random() < (battle.ground.spec.snowy ? MISFIRE.snow : MISFIRE.dry) + stormOn(battle).misfire * stormNow(battle)) {
    // Only a click. He is still loaded, and tries again with the next volley.
    s.fireIn = null;
    s.drill = s.wanted = 'ready';
    return;
  }

  const target = s.bombard ? null : findTarget(battle, s);
  if (target) s.heading = headingTo(s, target);
  s.firedAt = battle.time;
  if (s.type === 'mortars') lobShell(battle, s, target, events);
  else if (s.role === 'gun') fireCannon(battle, s, target, wound, events);
  else {
    const d = target ? distance(s, target) : STATS[s.type].range;
    const { hit, lost } = MARKSMANSHIP[s.type as Musketeer];
    if (target && battle.random() < hit * (1 - lost * (d / STATS[s.type].range)) * (1 - TIRED.aim * s.fatigue) * (s.within !== null || isLeaning(battle, s) ? RESTED_AIM : 1) * aimAt(battle, s, target)) wound(target);
    events.shots.push({ from: s.id, kind: 'musket', x: s.x, z: s.z, heading: s.heading, reach: d });
  }
  s.fireIn = null;
  s.drill = 'ready';
  s.wanted = 'ready';
  s.loaded = false;
}

/** How the ground changes a shot: better from above, worse at a man among the trees. */
function aimAt(battle: Battle, from: Soldier, at: Soldier): number {
  return fromAbove(battle, from, at, HIGH_SHOT) * (1 - SHAKEN.aim * fearOf(battle, from)) * (at.within === null ? 1 : HOUSE.cover) * (battle.ground.inWoods(at) ? WOODS_COVER : 1) * (at.formation === 'skirmish' ? SPREAD_OUT : 1) * (battle.ground.isOnWall(at) && battle.ground.isWalledOff(from, at) ? RAMPART_COVER : battle.ground.isBehindWall(at, from) ? WALL_COVER : battle.ground.craterDepth(at) > CRATER.deep || (battle.ground.isInHollow(at) && !battle.ground.isInHollow(from)) ? CRATER.cover : 1);
}
function fromAbove(battle: Battle, s: Soldier, enemy: Soldier, gain: typeof HIGH_SHOT): number {
  return Math.max(gain.least, Math.min(gain.most, 1 + (battle.ground.rise(s) - battle.ground.rise(enemy)) * gain.perRise));
}

/** Roundshot flies past the point of aim, so deep formations suffer most. */
/** `unseen`: how much wilder it lands where no enemy is in sight, since nobody can tell the crew how far off it was. */
export const SHELL = { flight: 2.4, reach: 3.2, hit: 0.38, spread: 2, spreadPerMeter: 0.07, unseen: 2.4, watched: 8 };
/** A mortar throws its shell high over walls, houses and woods. It takes a while to come down, and never quite where it should. */
function lobShell(battle: Battle, mortar: Soldier, target: Soldier | null, events: Events) {
  const aim = mortar.bombard ?? target ?? { x: mortar.x + Math.sin(mortar.heading) * STATS.mortars.range, z: mortar.z + Math.cos(mortar.heading) * STATS.mortars.range };
  const turn = battle.random() * Math.PI * 2, isWatched = battle.soldiers.some((s) => s.side !== mortar.side && battle.seen[mortar.side].has(s.id) && distance(s, aim) < SHELL.watched);
  const off = Math.sqrt(battle.random()) * (SHELL.spread + distance(mortar, aim) * SHELL.spreadPerMeter) * (isWatched ? 1 : SHELL.unseen);
  const down = { x: aim.x + Math.sin(turn) * off, z: aim.z + Math.cos(turn) * off };
  battle.shells.push({ ...down, at: battle.time + SHELL.flight, by: mortar.id });
  events.shots.push({ from: mortar.id, kind: 'shell', x: mortar.x, z: mortar.z, heading: headingTo(mortar, down), reach: distance(mortar, down) });
}
/** Shells that come down burst among everyone near, friend or enemy. */
function burstShells(battle: Battle, byId: Map<number, Soldier>, woundBy: (by: Soldier) => (s: Soldier) => void, events: Events) {
  for (const shell of battle.shells.filter(({ at }) => at <= battle.time)) {
    const mortar = byId.get(shell.by);
    events.blasts.push({ x: shell.x, z: shell.z });
    if (mortar) for (const s of battle.soldiers) {
      const away = distance(s, shell);
      if (s.role === 'gun' || away > SHELL.reach || battle.random() > SHELL.hit * (s.within === null ? 1 : HOUSE.cover) * (1 - 0.6 * (away / SHELL.reach) ** 2) * (battle.ground.craterDepth(s) > CRATER.deep ? CRATER.cover : 1)) continue;
      woundBy(mortar)(s);
      woundBy(mortar)(s);
    }
    batter(battle, shell, 0.5, mortar ? woundBy(mortar) : () => {}, events);
    const mark = battle.ground.spec.siege && battle.ground.toRampart(shell) < 3 ? null : battle.ground.strike(mortar ?? { x: shell.x - 1, z: shell.z }, shell, 0.8); // too light for a city wall
    if (mark) hitGround(battle, mark, mortar ? woundBy(mortar) : () => {}, events);
  }
  battle.shells = battle.shells.filter(({ at }) => at > battle.time);
}
function fireCannon(battle: Battle, gun: Soldier, target: Soldier | null, wound: (s: Soldier) => void, events: Events) {
  if (target && distance(gun, target) <= CANISTER.reach) return fireCanister(battle, gun, wound, events);
  const aim = target ? distance(gun, target) : STATS.artillery.range;
  const heading = gun.heading + (battle.random() - 0.5) * 0.045;
  const forward = { x: Math.sin(heading), z: Math.cos(heading) };
  // A city wall stops the ball, except the one the gun itself stands behind.
  const { ground } = battle, start = { x: gun.x + forward.x * 4, z: gun.z + forward.z * 4 };
  const stone = ground.spec.siege ? ground.wallHit(start, { x: gun.x + forward.x * (aim + 9), z: gun.z + forward.z * (aim + 9) }) : null, far = stone ? distance(gun, stone) : aim;
  const tree = ground.treesBetween(start, { x: gun.x + forward.x * far, z: gun.z + forward.z * far }).find(() => battle.random() < TIMBER.stops), reach = tree ? distance(gun, tree) : far;
  for (const s of battle.soldiers) {
    if (s.side === gun.side || s.role === 'gun') continue;
    if (stone && !tree && distance(s, stone) < SPLINTERS.reach && battle.random() < SPLINTERS.hit) { wound(s); continue; }
    const ahead = (s.x - gun.x) * forward.x + (s.z - gun.z) * forward.z;
    const aside = Math.abs((s.x - gun.x) * forward.z - (s.z - gun.z) * forward.x);
    if (ahead > reach - 1.5 && ahead < reach + (stone || tree ? 0 : 9) && aside < 1 && battle.random() < 0.65 * aimAt(battle, gun, s)) {
      wound(s);
      wound(s); // roundshot kills a horseman outright
    }
  }
  events.shots.push({ from: gun.id, kind: 'cannon', x: gun.x, z: gun.z, heading, reach });
  batter(battle, { x: gun.x + forward.x * reach, z: gun.z + forward.z * reach }, 1, wound, events);
  const mark = battle.ground.strike(gun, { x: gun.x + forward.x * reach, z: gun.z + forward.z * reach }, battle.random());
  if (mark) hitGround(battle, mark, wound, events);
}
/** Whoever stands on a timber bridge goes down with it. */
function hitGround(battle: Battle, mark: Mark, wound: (s: Soldier) => void, events: Events) {
  if (mark.planks?.sinks) for (const s of battle.soldiers) if (s.role !== 'gun' && distance(s, mark.planks) < RIVER.half + 0.5) { wound(s); wound(s); }
  battle.ground.scar(mark);
  events.marks.push(mark);
}

function fireCanister(battle: Battle, gun: Soldier, wound: (s: Soldier) => void, events: Events) {
  for (const s of battle.soldiers) {
    const d = distance(gun, s);
    if (s.side === gun.side || s.role === 'gun' || d > CANISTER.reach) continue;
    const off = headingTo(gun, s) - gun.heading;
    if (Math.abs(Math.atan2(Math.sin(off), Math.cos(off))) > CANISTER.spread || battle.ground.isBlocked(gun, s) || isHidden(battle, gun, s)) continue;
    if (battle.random() < CANISTER.hit * (1 - CANISTER.lostWithRange * (d / CANISTER.reach)) * TIMBER.lets ** battle.ground.treesBetween(gun, s).length * aimAt(battle, gun, s)) wound(s);
  }
  events.shots.push({ from: gun.id, kind: 'canister', x: gun.x, z: gun.z, heading: gun.heading, reach: CANISTER.reach });
}

const BEHIND_TREES = 20; // how much farther away a gunner would rather shoot than past a tree
function findTarget(battle: Battle, s: Soldier): Soldier | null {
  if (isMusketeer(s.type) && s.rank > 1) return null; // men behind the second rank have no clear shot
  const { range, minRange } = STATS[s.type], { ground } = battle;
  let best: Soldier | null = null;
  let bestDistance = s.type === 'artillery' ? range + BEHIND_TREES * 4 : range;
  for (const enemy of battle.soldiers) {
    if (enemy.side === s.side || enemy.role === 'gun' || !battle.seen[s.side].has(enemy.id)) continue;
    // Spread fire along the enemy line instead of everyone picking the same man.
    let d = distance(s, enemy) + ((enemy.id * 7 + s.id * 13) % 10) * 0.25;
    if (d >= bestDistance || d >= range || d < minRange) continue;
    const off = headingTo(s, enemy) - s.heading;
    if (Math.abs(Math.atan2(Math.sin(off), Math.cos(off))) > FIRING_ARC || (s.type !== 'mortars' && battle.ground.isBlocked(s, enemy)) || isHidden(battle, s, enemy)) continue;
    if (s.type === 'artillery') { d += ground.treesBetween(s, enemy).length * BEHIND_TREES; if (d >= bestDistance) continue; } // better a clear shot at someone farther away
    best = enemy;
    bestDistance = d;
  }
  return best;
}

/** Fights an enemy within arm's reach. Returns whether there was one. */
/** Half of the men with bayonets are good enough to knock a blow aside. It is only shown when the blow misses anyway, so it doesn't make them any harder to kill. */
const canParry = (s: Soldier) => s.role === 'soldier' && isMusketeer(s.type) && s.reloadLeft === 0 && (Math.imul(s.id, 2654435761) >>> 12) % 2 === 0;
function melee(battle: Battle, s: Soldier, grid: Grid, wound: (s: Soldier) => void, events: Events): boolean {
  if (s.role === 'gun') return false;
  const { reach, strike } = STATS[s.type];
  const [enemy, next] = grid.near(s, reach).filter((e) => e.side !== s.side && e.role !== 'gun' && !battle.ground.isWalledOff(s, e));
  if (!enemy) return false;
  if (s.strikeLeft > 0) return true;
  if (!s.through) s.heading = headingTo(s, enemy);
  s.strikeLeft = (s.through ? SHOCK.strike : strike) * (0.85 + battle.random() * 0.3);
  s.striking = 0.5;
  events.clashes.push({ x: s.x, z: s.z });
  // The first blow of a charge lands with the weight of the run behind it, above all a lance.
  const lance = s.type === 'lancers';
  const impact = s.through ? (isMounted(enemy.type) ? (lance ? SHOCK.lanceOnHorse : SHOCK.saberOnHorse) : lance ? SHOCK.lance : SHOCK.impact) : s.charging && s.momentum >= FULL_TILT ? (isMounted(enemy.type) ? (lance ? 2 : 2.1) : lance ? 2.6 : 1.8) : 1;
  const heart = 1 - SHAKEN.blows * fearOf(battle, s);
  if (battle.random() < meleeChance(battle, s, enemy) * impact * heart * fromAbove(battle, s, enemy, HIGH_BLOW)) wound(enemy);
  else if (canParry(enemy) && Math.cos(headingTo(enemy, s) - enemy.heading) > 0.3) events.parries.push(enemy.id); // he sees it coming
  // A lance at full tilt carries on into the man behind.
  if (impact > 1 && lance && next && !isMounted(next.type) && battle.random() < meleeChance(battle, s, next) * impact * heart) wound(next);
  if (!s.through) s.momentum = 0;
  return true;
}

const holdsSquare = (m: Soldier) => isMusketeer(m.type) && m.formation === 'square' && !m.goal && !m.charging;
/** His part in a square: 1 if he kneels in front with his bayonet out, 2 if he stands behind with his musket leveled over them, 0 if neither. */
export const squareDuty = (s: Soldier) => (holdsSquare(s) && s.role === 'soldier' ? (s.rank === 0 ? 1 : 2) : 0);
/** The same, or 3 for a man who leans on a wall, 4 or 5 for one at a window downstairs or upstairs, 6 for one deep inside a house, 7 for one who goes through its door, 8 for one who opens it and 9 for one who shuts it. */
export const dutyOf = (battle: Battle, s: Soldier) => (s.shutting ? 9 : s.doorway?.ahead != null ? (battle.houses.get(s.doorway.house)!.door < 1 ? 8 : 7) : s.within !== null ? (s.window === null ? 6 : 4 + battle.ground.postsIn(battle.ground.buildings[s.within])[s.window].floor) : squareDuty(s) || (isLeaning(battle, s) ? 3 : 0));
function meleeChance(battle: Battle, s: Soldier, enemy: Soldier): number {
  if (s.role === 'crew' || s.role === 'flag' || s.type === 'band') return 0.1;
  if (s.role === 'leader' || s.role === 'guard') return holdsSquare(enemy) ? 0.1 : isMounted(enemy.type) ? 0.27 : 0.45; // a little better than other horsemen
  if (isMounted(s.type)) {
    if (isRouting(battle, enemy)) return 0.95;
    if (holdsSquare(enemy)) return s.type === 'lancers' ? 0.045 : 0.08;
    const skill = s.type === 'sabers' ? 1 : 0.8;
    const exposed = isMusketeer(enemy.type) && enemy.formation === 'skirmish' ? RIDDEN_DOWN : 1;
    return skill * exposed * (isMounted(enemy.type) ? (s.type === 'sabers' ? 0.33 : 0.25) : isBattery(enemy.type) ? 0.8 : 0.45);
  }
  const skill = s.type === 'sappers' ? PICKAXE : BAYONET[isMusketeer(s.type) ? s.type : 'infantry'];
  if (isMounted(enemy.type)) return holdsSquare(s) ? 0.55 : skill.mounted;
  return skill.onFoot;
}

/** The enemies each side can see, sorted by regiment, so chargers can find theirs quickly. */
function enemiesByRegiment(battle: Battle): Map<number, Soldier[]> {
  const found = new Map<number, Soldier[]>();
  for (const s of battle.soldiers) {
    if (s.role === 'gun' || !battle.seen[otherSide(s.side)].has(s.id)) continue;
    const list = found.get(s.regiment);
    if (list) list.push(s);
    else found.set(s.regiment, [s]);
  }
  return found;
}

/** Runs at the regiment he was sent against, but fights whoever is close once he is in the thick of it. */
/** The general's own standard goes wherever he does. */
const carriesFlag = (s: Soldier) => s.role === 'flag' && s.type !== 'general';
const HANG_BACK = { foot: 9, horse: 16 };
/** A flag bearer never charges. He follows behind his legion, on the side away from the enemy. */
function hangBack(battle: Battle, s: Soldier, targets: Map<number, Soldier[]>, dt: number) {
  const mates = battle.soldiers.filter((m) => m.regiment === s.regiment && m !== s), foes = targets.get(s.chase!) ?? [];
  if (!foes.length || mates.every((m) => m.chase === null && !m.through)) return release([s]);
  const at = middle(mates), away = headingTo(middle(foes), at), back = isMounted(s.type) ? HANG_BACK.horse : HANG_BACK.foot;
  const spot = clampToMap({ x: at.x + Math.sin(away) * back, z: at.z + Math.cos(away) * back });
  if (distance(s, spot) > 2) walk(battle, s, spot, dt, isMounted(s.type) ? CHARGE_SPEED.horse * 0.8 : CHARGE_SPEED.foot);
  else s.heading = away + Math.PI;
}
function charge(battle: Battle, s: Soldier, grid: Grid, targets: Map<number, Soldier[]>, dt: number) {
  const target = closest(s, targets.get(s.chase!) ?? []);
  // Horsemen ride past others to reach a distant target; men on foot can't.
  const inTheThick = !target || !isMounted(s.type) || distance(s, target) <= SURVIVAL.horse;
  const foe = (inTheThick && threatTo(battle, s, grid)) || target;
  if (foe) runAt(battle, s, foe, dt);
  else {
    release([s]);
    // The last rider to find nobody left calls the others together.
    const mates = battle.soldiers.filter((m) => m.regiment === s.regiment);
    if (isMounted(s.type) && mates.every((m) => carriesFlag(m) || (m.chase === null && !m.through))) { release(mates); arrange(mates, middle(mates), s.heading, 'line'); }
  }
}

/** With no orders to follow, a man fights any enemy who comes close. Returns whether he did. */
function survive(battle: Battle, s: Soldier, grid: Grid, dt: number): boolean {
  // A loaded man taking aim holds his fire until told, and a square never breaks ranks.
  const foe = s.drill === 'aim' || holdsSquare(s) ? null : threatTo(battle, s, grid);
  s.charging = foe !== null;
  if (foe) runAt(battle, s, foe, dt);
  else s.momentum = 0;
  return foe !== null;
}

/** The nearest enemy close enough to be a danger. Only fighting men look for one, and horses won't face a square. */
function threatTo(battle: Battle, s: Soldier, grid: Grid): Soldier | null {
  if (s.role !== 'soldier') return null;
  const mounted = isMounted(s.type);
  return closest(s, grid.within(s, mounted ? SURVIVAL.horse : SURVIVAL.foot).filter((e) =>
    e.side !== s.side && e.role !== 'gun' && battle.seen[s.side].has(e.id) && !isRouting(battle, e) && !(mounted && holdsSquare(e)) && !battle.ground.isWalledOff(s, e)));
}

function runAt(battle: Battle, s: Soldier, target: Soldier, dt: number) {
  const mounted = isMounted(s.type), away = distance(s, target);
  if (mounted && away < SHOCK.from && !holdsSquare(target) && !isRouting(battle, target)) {
    const past = (SHOCK.beyond + battle.random() * SHOCK.spread) / (away || 1);
    s.through = { ...clampToMap({ x: target.x + (target.x - s.x) * past, z: target.z + (target.z - s.z) * past }), until: battle.time + 4 };
    s.sweep = 0; // he comes back the straight way
    return breakThrough(battle, s, s.through, null, dt);
  }
  if (away <= STATS[s.type].reach * 0.8) return;
  s.momentum += dt;
  walk(battle, s, s.sweep ? alongSweep(battle, s, target, away) : target, dt, (mounted ? CHARGE_SPEED.horse * gallop(s) : CHARGE_SPEED.foot) * (1 - SHAKEN.charge * fearOf(battle, s)));
}
/** The next stretch of a curved charge, or straight at the enemy if something is in the way. */
function alongSweep(battle: Battle, s: Soldier, target: Soldier, away: number): Point {
  const heading = headingTo(s, target) + swing(s.sweep, away), next = clampToMap({ x: s.x + Math.sin(heading) * SWEEP.look, z: s.z + Math.cos(heading) * SWEEP.look });
  return away > SWEEP.look && battle.ground.isClear(s, next, 1, true) ? next : target;
}
/** A horse takes a moment to get up to speed. */
const gallop = (s: Soldier) => SHOCK.slowest + (1 - SHOCK.slowest) * Math.min(1, s.momentum / FULL_TILT);

/** Rides on to the far side of the enemy, knocking down whoever is in the way. Only a square makes the horse shy away. */
function breakThrough(battle: Battle, s: Soldier, to: NonNullable<Soldier['through']>, grid: Grid | null, dt: number) {
  s.charging = true;
  s.momentum += dt;
  for (const e of grid?.within(s, SHOCK.trample) ?? []) {
    if (e.side === s.side || e.role === 'gun' || isMounted(e.type) || e.stumble > 0) continue;
    if (holdsSquare(e)) { s.through = null; s.momentum = 0; return; }
    e.stumble = STUMBLE.down + STUMBLE.catchUp;
    battle.regiments.get(e.regiment)!.morale -= SHOCK.dread * nerve(e);
  }
  if (walk(battle, s, to, dt, CHARGE_SPEED.horse * gallop(s)) || battle.time > to.until) {
    s.through = null;
    s.momentum = 0; // he has to turn and gather speed again
  }
}

/** Bodyguards ride at anyone who threatens their general. Returns whether this man did. */
function guardGeneral(battle: Battle, s: Soldier, grid: Grid, dt: number): boolean {
  if (s.role !== 'guard' || s.serves === null) return false;
  const leader = battle.leaders[s.side][s.seat];
  if (!leader || leader.hp <= 0) return false;
  const threat = closest(leader, grid.within(leader, GUARD_ZONE).filter((e) => e.side !== s.side && e.role !== 'gun'));
  if (!threat) return false;
  if (distance(s, threat) > STATS.general.reach * 0.8) walk(battle, s, threat, dt, 1.6);
  return true;
}

/** How much men hurry for each meter that they are behind the rest of their legion, and wait for each that they are ahead. A flag bearer keeps closest to the others. */
const TOGETHER = { flag: { perMeter: 0.4, least: 0.15, most: 1.3 }, man: { perMeter: 0.14, least: 0.6, most: 1.45 } };
/** How far each legion still has to go, on average. */
function wayLeft(battle: Battle): Map<number, number> {
  const legions = new Map<number, { left: number; men: number }>();
  for (const s of battle.soldiers) {
    if (s.role === 'crew' || s.type === 'general' || s.chase !== null || s.within !== null) continue;
    const legion = legions.get(s.regiment) ?? { left: 0, men: 0 };
    legion.left += s.goal ? distance(s, s.goal) : 0;
    legion.men++;
    legions.set(s.regiment, legion);
  }
  return new Map([...legions].map(([id, { left, men }]) => [id, left / men]));
}
/** A man slows down or hurries so that he has as far to go as the rest of his legion. Guns roll at their own pace. */
function inStep(s: Soldier, left: number | undefined): number {
  if (left === undefined || s.type === 'general' || s.arriving || s.role === 'gun' || s.role === 'crew') return 1;
  const { perMeter, least, most } = s.role === 'flag' ? TOGETHER.flag : TOGETHER.man;
  return Math.max(least, Math.min(most, 1 + (distance(s, s.goal!) - left) * perMeter));
}

/** Crews keep their hands on their gun, and guards keep their places around their general. */
function attend(battle: Battle, instantly: boolean) {
  for (const post of battle.soldiers) {
    if (post.role !== 'gun' && post.role !== 'leader') continue;
    if (post.chase !== null) continue; // everyone charges together
    const isGun = post.role === 'gun', hauling = isGun && post.goal !== null;
    crewOf(battle, post).forEach((s, i) => {
      const work = isGun ? (hauling ? HAULING : drillOf(post))[i] : null;
      const [side, ahead] = work?.place ?? (isGun ? SPARE_HANDS[i % SPARE_HANDS.length] : GUARD_PLACES[i % GUARD_PLACES.length]);
      const heading = post.heading + (work?.turn ?? 0);
      const place = {
        x: post.x + Math.sin(post.heading) * ahead + Math.cos(post.heading) * side,
        z: post.z + Math.cos(post.heading) * ahead - Math.sin(post.heading) * side,
      };
      const away = distance(s, place);
      if (instantly || (isGun && away <= 0.15)) Object.assign(s, place, { heading, goal: null });
      else s.goal = away > (isGun ? 0.15 : 0.8) ? { ...place, heading } : null;
      s.task = work && away < (hauling ? 0.9 : 0.2) ? work.task : work?.task === 'load' ? 'carry' : null;
    });
  }
}
/** Where each of a gun's crew works, sideways and ahead of it, and which way he turns from the way it points. */
export interface Work { place: [number, number]; turn: number; task: NonNullable<Soldier['task']>; mortar?: boolean }
const IN = Math.PI / 2;
const STANDING_BY: Work[] = [
  { place: [-1.12, 0], turn: IN, task: 'wheel' }, { place: [1.12, 0], turn: -IN, task: 'wheel' },
  { place: [-0.64, -1.15], turn: IN, task: 'trail' }, { place: [0.64, -1.15], turn: -IN, task: 'trail' },
];
/** One man brings the ball and pushes it into the muzzle while another waits with the rammer. A mortar is loaded from above, and needs no ramming. */
/** He keeps his rammer clear of the muzzle until the ball is in. */
const WAITING: Work = { place: [-0.2, 3.1], turn: Math.PI, task: 'wait' };
const RAMMING: Work = { place: [-0.2, 2.5], turn: Math.PI, task: 'ram' }, WITH_BALL: Work = { place: [0.52, 1.34], turn: -IN, task: 'load', mortar: false }, WITH_SHELL: Work = { place: [0.42, 0.95], turn: Math.atan2(-0.42, -0.53), task: 'load', mortar: true };
/** He takes the ball out of a chest beside the wheel first. */
const FROM_CHEST: Work = { place: [1.5, 0], turn: 0, task: 'fetch' };
const FETCHING: Work[] = [WAITING, FROM_CHEST, ...STANDING_BY.slice(2)], FETCHING_SHELL: Work[] = [STANDING_BY[0], FROM_CHEST, ...STANDING_BY.slice(2)];
const BALL_IN: Work[] = [WAITING, WITH_BALL, ...STANDING_BY.slice(2)], SHELL_IN: Work[] = [STANDING_BY[0], WITH_SHELL, ...STANDING_BY.slice(2)];
/** Just before the shot three of them step back and cover their ears, and the last man fires the gun. */
const FIRING: Work[] = [{ place: [-1.55, -0.45], turn: 0.35, task: 'ears' }, { place: [1.55, -0.45], turn: -0.35, task: 'ears' }, { place: [-1.05, -1.55], turn: 0.25, task: 'ears' }, STANDING_BY[3]];
/** Then he rams it down while the others steady the gun. */
const LOADING: Work[] = [RAMMING, ...STANDING_BY.slice(1)];
/** What the crew of a gun that stands still is busy with, by how much of the loading is left. */
function drillOf(gun: Soldier): Work[] {
  const left = gun.reloadLeft / STATS[gun.type].reload;
  if ((gun.loaded && gun.wanted === 'aim') || left > 0.93) return FIRING;
  if (gun.type === 'mortars') return left > 0.85 ? FETCHING_SHELL : left > 0.6 ? SHELL_IN : STANDING_BY;
  return left <= 0 ? STANDING_BY : left > 0.81 ? FETCHING : left > 0.54 ? BALL_IN : LOADING;
}
/** Two men push at the wheels and two lift the bar across the trail. */
const HAULING: Work[] = [
  { place: [-0.62, -0.95], turn: 0, task: 'haul' }, { place: [0.62, -0.95], turn: 0, task: 'haul' },
  { place: [-0.33, -2.05], turn: 0, task: 'lift' }, { place: [0.33, -2.05], turn: 0, task: 'lift' },
];
/** Every place around a gun where somebody has his hands on it. */
export const GUN_WORK: readonly Work[] = [...STANDING_BY, WAITING, RAMMING, FROM_CHEST, WITH_BALL, WITH_SHELL, ...HAULING];
/** Anyone more than four waits nearby. */
const SPARE_HANDS = [[-2.4, -1], [2.4, -1], [-2.4, -2.6], [2.4, -2.6]];
/** Sideways and ahead. The last guard's place is the banner's. */
const GUARD_PLACES = [[-2, 2.4], [2, 2.4], [-3.1, -0.3], [3.1, -0.3], [-2.2, -3], [2.2, -3], [0, 4.2], [0, -5.6], [0, -3.2]];
export const GUN_CREW = 4;
export const crewOf = (battle: Battle, post: Soldier) =>
  battle.soldiers.filter((s) => s.serves === post.id && !isRouting(battle, s));

// --- Movement helpers

/** How the ground changes a man's speed: slower uphill, a little faster down, and trees hold up horses and guns. */
function going(battle: Battle, s: Soldier, to: Point, remaining: number): number {
  const { ground } = battle;
  const reach = Math.min(1, remaining) / (remaining || 1);
  const climb = ground.rise({ x: s.x + (to.x - s.x) * reach, z: s.z + (to.z - s.z) * reach }) - ground.rise(s);
  const slope = Math.max(CLIMB.least, Math.min(CLIMB.most, 1 - climb * CLIMB.cost));
  const slowed = isMounted(s.type) ? WOODS_RIDING : s.role === 'gun' ? WOODS_HAULING : 1;
  const footing = ground.footing(s);
  const soft = footing ? SOFT_GROUND[footing][isMounted(s.type) ? 'horse' : s.role === 'gun' ? 'gun' : 'foot'] : 1;
  const beaten = 1 - stormOn(battle)[isMounted(s.type) ? 'horse' : s.role === 'gun' ? 'gun' : 'foot'] * stormNow(battle);
  const depth = ground.craterDepth(s), leaps = isMounted(s.type) && s.momentum >= FULL_TILT && depth < AROUND_HOLES.leap;
  const rough = depth <= 0 || leaps ? 1 : 1 - (1 - CRATER[isMounted(s.type) ? 'horse' : s.role === 'gun' ? 'gun' : 'foot']) * Math.min(1, depth / CRATER.full);
  return slope * soft * beaten * rough * (slowed < 1 && ground.inWoods(s) ? slowed : 1);
}

/** Where a man heads first on his way to `end`. Finding a way takes thought, so he keeps to it for a moment. */
function nextStop(battle: Battle, s: Soldier, end: Point, room: number): Point {
  const { route } = s;
  if (route && battle.time < route.until && distance(route.to, end) < 1.5 && distance(route.next, s) > 0.4) return route.next;
  const next = battle.ground.wayAround(s, end, room, isMounted(s.type));
  s.route = next === end ? null : { to: end, next, until: battle.time + 0.8 + (s.id % 5) * 0.1 };
  return next;
}
/** Men look a little way ahead and step around comrades, instead of walking into them. */
const SIDESTEP = { ahead: 2.6, aheadRiding: 5.5, gap: 0.2, turn: 0.75, near: 1.6 }; // `turn` is how sharply, `near` how close to his place he stops bothering
const bulk = (s: Soldier) => (s.role === 'gun' ? 1 : isMounted(s.type) ? 0.8 : 0.38);
/** How far a man turns from `heading`, in radians, to pass the comrades in front of him. */
function sidestep(battle: Battle, s: Soldier, heading: number): number {
  const sight = isMounted(s.type) ? SIDESTEP.aheadRiding : SIDESTEP.ahead, fx = Math.sin(heading), fz = Math.cos(heading);
  let turn = 0;
  for (const b of battle.crowd.within(s, sight)) {
    if (b === s || b.side !== s.side || b.serves === s.id || s.serves === b.id) continue;
    if ((b.goal || b.charging) && Math.cos(b.heading - heading) > 0.3) continue; // going the same way
    const dx = b.x - s.x, dz = b.z - s.z, ahead = dx * fx + dz * fz, aside = dx * fz - dz * fx, room = bulk(s) + bulk(b) + SIDESTEP.gap;
    if (ahead <= 0 || Math.abs(aside) >= room) continue;
    const way = Math.abs(aside) < 0.05 ? 1 : Math.sign(aside); // straight ahead: everyone keeps to the same side
    turn -= way * (1 - Math.abs(aside) / room) * (1 - ahead / sight) * 1.8;
  }
  return Math.max(-SIDESTEP.turn, Math.min(SIDESTEP.turn, turn));
}
/** A man at rest makes room for comrades marching past, then steps back to his spot. Nobody does in a square, or while taking aim. */
const STAND_ASIDE = { reach: 2.4, step: 1.5, most: 0.9, turn: 1.5, turnSpeed: 4.5 }; // `turn` is how far he looks around, in radians
function standAside(battle: Battle, s: Soldier, dt: number) {
  if (s.role === 'gun' || s.serves !== null || standsFast(s) || holdsSquare(s) || s.drill === 'aim') return;
  const post = s.post ??= { x: s.x, z: s.z };
  let x = 0, z = 0, passing = false, passer: Soldier | null = null;
  for (const m of battle.crowd.within(s, isMounted(s.type) ? STAND_ASIDE.reach * 1.6 : STAND_ASIDE.reach)) {
    if (m === s || m.side !== s.side || !(m.goal || m.charging) || m.serves !== null) continue;
    const fx = Math.sin(m.heading), fz = Math.cos(m.heading), dx = s.x - m.x, dz = s.z - m.z, ahead = dx * fx + dz * fz, aside = dx * fz - dz * fx;
    if (ahead < -0.6 || Math.abs(aside) > bulk(m) + bulk(s) + 0.3) continue;
    passing = true;
    if (!passer || distance(s, m) < distance(s, passer)) passer = m;
    const way = Math.abs(aside) < 0.05 ? 1 : Math.sign(aside);
    x += fz * way;
    z -= fx * way;
  }
  // He turns to look at whoever is passing, unless he is standing ready to fight. His place in the line keeps its front.
  const toward = passer && s.drill === 'march' ? headingTo(s, passer) - s.heading : 0;
  const look = Math.max(-STAND_ASIDE.turn, Math.min(STAND_ASIDE.turn, Math.atan2(Math.sin(toward), Math.cos(toward))));
  s.glance += Math.max(-STAND_ASIDE.turnSpeed * dt, Math.min(STAND_ASIDE.turnSpeed * dt, look - s.glance));
  const off = distance(s, post), length = Math.hypot(x, z);
  if (passing && length > 0.01 && off < STAND_ASIDE.most) { s.x += (x / length) * STAND_ASIDE.step * dt; s.z += (z / length) * STAND_ASIDE.step * dt; }
  else if (!passing && off > 0.05) {
    const back = Math.min(1, (STAND_ASIDE.step * dt) / off);
    s.x += (post.x - s.x) * back;
    s.z += (post.z - s.z) * back;
  }
}
const elbowRoom = (s: Soldier) => (s.role === 'gun' ? ELBOW_ROOM.gun : isMounted(s.type) ? ELBOW_ROOM.horse : ELBOW_ROOM.foot);
/** Whether he has tripped and isn't back on his feet yet. */
export const isDown = (s: Soldier) => s.stumble > STUMBLE.catchUp;
/** Takes a man one step toward `place`, around anything in his way. Returns whether he has arrived. */
/** How far a rider turns aside to keep his horse out of a hole ahead. Zero if there is none, or no better way. */
function aroundHoles(battle: Battle, s: Soldier, remaining: number): number {
  const { ground } = battle;
  const worst = (turn: number) => Math.max(...AROUND_HOLES.looks.map((d) => (d > remaining ? 0 : ground.craterDepth({ x: s.x + Math.sin(s.heading + turn) * d, z: s.z + Math.cos(s.heading + turn) * d }))));
  let best = 0, least = worst(0);
  if (least < AROUND_HOLES.least) return 0;
  const first = s.id % 2 ? 1 : -1; // half of them prefer the left, so a troop parts around a hole
  for (const swing of AROUND_HOLES.swings) for (const way of [first, -first]) {
    const depth = worst(swing * way), ahead = { x: s.x + Math.sin(s.heading + swing * way) * 2, z: s.z + Math.cos(s.heading + swing * way) * 2 };
    if (depth >= least - 0.1 || ground.outside(ahead, elbowRoom(s), true) !== ahead || ground.trunkAt(ahead)) continue;
    best = swing * way;
    least = depth;
    if (least < AROUND_HOLES.least) return best;
  }
  return best;
}
export const JUMP = { from: 3, speed: 5.5 }; // how far from a fence a horse takes off and lands, and how fast it goes at least
function walk(battle: Battle, s: Soldier, place: Point, dt: number, multiplier: number): boolean {
  if (isDown(s)) return false;
  const room = elbowRoom(s), end = battle.ground.outside(place, room), to = nextStop(battle, s, end, room);
  const remaining = distance(s, to);
  const ease = going(battle, s, to, remaining), hurry = s.stumble > 0 ? STUMBLE.hurry : 1;
  let stride = STATS[s.role === 'crew' ? 'infantry' : s.type].speed * s.pace * multiplier * ease * hurry * (1 - TIRED.speed * s.fatigue) * dt;
  if (isMounted(s.type) && battle.ground.fenceAhead(s, s.heading, JUMP.from) !== null) stride = Math.max(stride, JUMP.speed * dt); // he spurs his horse over it
  if (!isMounted(s.type) && !isBattery(s.type) && s.stumble === 0 && battle.random() < STUMBLE.chance * (ease < STUMBLE.steep ? STUMBLE.badGround : 1) * dt) s.stumble = STUMBLE.down + STUMBLE.catchUp;
  if (remaining <= stride) {
    s.x = to.x;
    s.z = to.z;
    return to === end;
  }
  s.heading = headingTo(s, to);
  if (s.role !== 'gun' && s.role !== 'crew' && remaining > SIDESTEP.near) s.heading += sidestep(battle, s, s.heading);
  if (isMounted(s.type) && remaining > 3) s.heading += aroundHoles(battle, s, remaining);
  s.x += Math.sin(s.heading) * stride;
  s.z += Math.cos(s.heading) * stride;
  const tree = battle.ground.trunkAt(s);
  if (tree) {
    if (to === end && distance(tree, to) < 1.2) return true; // his place is where the tree stands: close enough
    // Slide around the trunk, always to the same side so he can't get stuck.
    const away = headingTo(tree, s) + 0.45;
    s.x = tree.x + Math.sin(away) * 0.85;
    s.z = tree.z + Math.cos(away) * 0.85;
  }
  return false;
}

/** Guns on the march never roll into each other. `gap` is how close behind another one a gun waits, creeping on so that they can't all wait for each other, `apart` is the room each needs, and `shove` how far a step to the side it takes at most. */
const CONVOY = { gap: 3.8, creep: 0.12, apart: 2.7, shove: 0.9, around: 0.6, near: 0.6 };
/** Share of its pace that a gun keeps while another one is right in front of it. */
function inConvoy(battle: Battle, gun: Soldier): number {
  const isAhead = (of: Soldier, other: Soldier) => Math.cos(headingTo(of, other) - of.heading) > 0.35;
  const waits = battle.crowd.within(gun, CONVOY.gap).some((b) => b !== gun && b.role === 'gun' && b.side === gun.side && b.goal !== null && isAhead(gun, b) && (!isAhead(b, gun) || b.id < gun.id));
  return waits ? CONVOY.creep : 1;
}
/** Steers guns on the march away from others that are too close, and around those that stand still. */
function partGuns(guns: Soldier[], dt: number) {
  for (const gun of guns) {
    if (!gun.goal || distance(gun, gun.goal) < CONVOY.near) continue;
    for (const b of guns) {
      const gap = distance(gun, b);
      if (b === gun || gap >= CONVOY.apart) continue;
      const way = headingTo(b, gun) + CONVOY.around, push = CONVOY.shove * dt * Math.min(1, (CONVOY.apart - gap) * 1.5);
      Object.assign(gun, keptOnMap(gun, { x: gun.x + Math.sin(way) * push, z: gun.z + Math.cos(way) * push }));
    }
  }
}
const keptOnMap = (s: Soldier, p: Point) => (s.arriving ? p : clampToMap(p));
/** Nobody shoves a cannon aside, or a flag bearer who has taken his place. */
const standsFast = (s: Soldier) => s.role === 'gun' || (s.role === 'flag' && !s.goal && s.chase === null);
/** A horse at a gallop isn't held up by men on foot, unless they stand in a square. */
const ridesOver = (rider: Soldier, man: Soldier) => rider.through !== null && rider.side !== man.side && !isMounted(man.type) && man.role !== 'gun' && !holdsSquare(man);
/** Keeps bodies from overlapping. */
function separate(battle: Battle, grid: Grid, dt: number) {
  // The crowd can't push anyone through a wall of a house.
  const outside = battle.soldiers.filter((s) => s.within === null && !s.doorway);
  partGuns(outside.filter((s) => s.role === 'gun'), dt);
  for (const s of outside) { const { x, z } = battle.ground.outside(s, elbowRoom(s), isMounted(s.type)); s.x = x; s.z = z; }
  for (const a of outside) {
    for (const b of grid.near(a, 2)) {
      if (b.id <= a.id || (a.role === 'gun' && b.serves === a.id) || (b.role === 'gun' && a.serves === b.id)) continue;
      const room = bulk(a) + bulk(b);
      const gap = distance(a, b);
      if (gap >= room) continue;
      if (ridesOver(a, b) || ridesOver(b, a)) continue;
      const push = Math.min(0.15, (room - gap) / 2);
      const dx = gap > 0 ? (a.x - b.x) / gap : 1;
      const dz = gap > 0 ? (a.z - b.z) / gap : 0;
      if (!standsFast(a)) Object.assign(a, keptOnMap(a, { x: a.x + dx * push, z: a.z + dz * push }));
      if (!standsFast(b)) Object.assign(b, keptOnMap(b, { x: b.x - dx * push, z: b.z - dz * push }));
    }
  }
}

const CELL = 3.5;
/** Finds neighbors without comparing every pair of men. */
class Grid {
  private readonly cells = new Map<number, Soldier[]>();
  constructor(soldiers: Soldier[]) {
    for (const s of soldiers) {
      const key = this.key(Math.floor(s.x / CELL), Math.floor(s.z / CELL));
      const cell = this.cells.get(key);
      if (cell) cell.push(s);
      else this.cells.set(key, [s]);
    }
  }
  private key(cx: number, cz: number) { return cx * 1000 + cz; }
  /** Everyone within a larger radius, in no order. */
  within(p: Point, radius: number): Soldier[] {
    const found: Soldier[] = [];
    const cells = Math.ceil(radius / CELL), cx = Math.floor(p.x / CELL), cz = Math.floor(p.z / CELL);
    for (let x = cx - cells; x <= cx + cells; x++) for (let z = cz - cells; z <= cz + cells; z++) {
      for (const s of this.cells.get(this.key(x, z)) ?? []) if (distance(s, p) <= radius) found.push(s);
    }
    return found;
  }
  /** Works for radii up to 3.5. Nearest first. */
  near(p: Point, radius: number): Soldier[] {
    const found: Soldier[] = [];
    const cx = Math.floor(p.x / CELL), cz = Math.floor(p.z / CELL);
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
const homeEdge = (side: Side) => (side === 'west' ? -MAP.halfWidth : MAP.halfWidth);

// --- Morale, sight and victory

/** How hard it rains or snows now, from 0 to 1, and what that does here. */
export const stormNow = (battle: Battle) => stormAt(battle.weather, battle.time);
const stormOn = (battle: Battle) => STORM[stormKind(battle.ground.spec)];

export const isRouting = (battle: Battle, s: Soldier) => battle.regiments.get(s.regiment)!.routing;

/** The enemies nearest to a man who falls take heart from it. */
function hearten(battle: Battle, fallen: Soldier) {
  const foe = closest(fallen, battle.soldiers.filter((s) => s.side !== fallen.side && s.role !== 'gun' && !isRouting(battle, s)));
  const regiment = foe && battle.regiments.get(foe.regiment)!;
  if (regiment) regiment.morale = Math.min(100, regiment.morale + TRIUMPH / regiment.size);
}

/** The spirit of a whole army from 0 to 1. Legions that are destroyed or running count for nothing. */
export function armyMorale(battle: Battle, side: Side): number {
  const standing = new Set(battle.soldiers.map((s) => s.regiment));
  const legions = [...battle.regiments.values()].filter((r) => r.side === side && r.type !== 'general');
  const size = legions.reduce((sum, r) => sum + r.size, 0);
  return size ? legions.reduce((sum, r) => sum + (r.routing || !standing.has(r.id) ? 0 : r.morale * r.size), 0) / size / 100 : 1;
}

/** Where each band is playing. */
function playingBands(battle: Battle): (Point & { side: Side })[] {
  return byRegiment(battle.soldiers.filter((s) => s.type === 'band' && s.role !== 'flag' && !isRouting(battle, s)))
    .filter((band) => band.length >= BAND_LEAST_MEN).map((band) => ({ ...middle(band), side: band[0].side }));
}
const hearsBand = (s: Soldier, bands: (Point & { side: Side })[]) => bands.some((b) => b.side === s.side && distance(b, s) <= BAND_REACH);

function updateMorale(battle: Battle, dt: number, bands: (Point & { side: Side })[]) {
  const listening = new Set(bands.length ? battle.soldiers.filter((s) => hearsBand(s, bands)).map((s) => s.regiment) : []);
  for (const regiment of battle.regiments.values()) {
    if (regiment.type === 'general') continue;
    regiment.calmFor += dt;
    if (regiment.calmFor > 6) regiment.morale = Math.min(100, regiment.morale + 3 * dt * (listening.has(regiment.id) ? BAND_RECOVERY : 1));
    if (listening.has(regiment.id)) regiment.morale = Math.min(100, regiment.morale + BAND_CHEER * dt);
    regiment.morale = Math.max(0, regiment.morale);
    if (!regiment.routing && regiment.morale === 0 && !regiment.steady) {
      const men = battle.soldiers.filter((s) => s.regiment === regiment.id);
      if (men.length > regiment.size * MAY_BREAK.left) continue;
      regiment.routing = true;
      release(men);
      for (const s of men) { s.serves = null; s.atWill = false; }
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

const TORCH_EVERY = 5, TORCH_GLOW = 9; // one foot soldier in so many carries a torch at night, and it lights up everyone this near
export const carriesTorch = ({ id, role, type }: Pick<Soldier, 'id' | 'role' | 'type'>) => role === 'soldier' && isMusketeer(type) && id % TORCH_EVERY === 0;
function updateSight(battle: Battle) {
  const { ground, night } = battle, eyes = (by?: NightEyes) => clarity(stormKind(ground.spec), stormNow(battle), by), byDay = eyes(), dark = eyes('dark'), torch = eyes('torch'), lit = eyes('lit');
  const bearers = night ? battle.soldiers.filter(carriesTorch) : [], glows = lookouts(bearers);
  for (const side of ['west', 'east'] as const) {
    const observers = lookouts(battle.soldiers.filter((s) => s.side === side && s.role !== 'gun')), withTorch = lookouts(bearers.filter((s) => s.side === side));
    battle.seen[side] = new Set(battle.soldiers.filter((s) => {
      if (s.side === side) return false;
      const quiet = battle.time - s.firedAt, flashed = !night || quiet < FLASH_SEEN, isLit = !flashed && glows.some((t) => distance(t, s) < TORCH_GLOW), light = flashed ? byDay : isLit ? lit : dark;
      const hides = s.type === 'mercenaries' && !s.charging && quiet > HIDING.shown && ground.inWoods(s);
      // `plain`: how easily he is seen. In the dark, a man with a torch sees farther than the others.
      const share = (of: number) => (hides ? Math.max(Math.min(of, HIDING.least), of * HIDING.share) : of), plain = share(light);
      return ground.isSeen(s, observers, plain) || (!flashed && !isLit && ground.isSeen(s, withTorch, share(torch)));
    }).map((s) => s.id));
  }
}

/** A side loses the moment its general falls. */
function updateVictory(battle: Battle) {
  // A side is beaten once it has no general left to lead it.
  const fallen = (side: Side) => battle.leaders[side].length > 0 && battle.leaders[side].every((_, seat) => !isLeading(battle, side, seat));
  const strength = (side: Side) => battle.soldiers.filter((s) => s.side === side).length, defeat = (side: Side) => (battle.leaders[side].length > 1 ? 'Both generals have fallen.' : 'The general has fallen.');
  if (fallen('west') && fallen('east')) {
    finish(battle, strength('west') >= strength('east') ? 'west' : 'east', 'Every general fell. The larger army holds the field.');
  } else if (fallen('west')) finish(battle, 'east', defeat('west'));
  else if (fallen('east')) finish(battle, 'west', defeat('east'));
}

export const DRAWN = 'The generals have agreed on a draw.';
export function finish(battle: Battle, winner: Outcome, reason: string) {
  battle.winner = winner;
  battle.reason = reason;
}
