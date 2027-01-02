import type { Difficulty } from './ai';
import type { MapId } from './battlefields';
import type { Forecast } from './weather';
import type { Point } from './map';
import { isDown, type Command, type Events, type Loadout, type Role, type Shot, type Outcome, type Side, type Soldier, type UnitType } from './sim';

export const NATIONS = {
  france: { name: 'France', color: '#2f57a8', language: 'fr' }, britain: { name: 'Britain', color: '#b3262a', language: 'en' }, prussia: { name: 'Prussia', color: '#33405c', language: 'de' },
  russia: { name: 'Russia', color: '#2f6b45', language: 'ru' }, austria: { name: 'Austria', color: '#c9b26a', language: 'de' },
};
export type Nation = keyof typeof NATIONS;

/** What never changes about a man. Sent once, the first time a player sees him. */
export interface Recruit { id: number; side: Side; type: UnitType; role: Role; regiment: number; seat: number; banner: number; height: number }

export const POSES = ['march', 'ready', 'aim', 'reload', 'empty', 'strike', 'charge', 'haul', 'lift', 'wheel', 'trail', 'fetch', 'carry', 'load', 'wait', 'ears', 'stumble', 'dig', 'chop', 'door'] as const;
export type Pose = (typeof POSES)[number];
/** id, x, z, heading, index into POSES, 1 if running away, 1 if firing at will, his duty in a square, at a wall or in a house (see dutyOf) */
export type Sighting = [number, number, number, number, number, number, number, number];

/** How many generals fight on each side. In a 2 v 1 the pair may be on either. */
export const MODES = { '1v1': '1 v 1', '2v1': '2 v 1', '2v2': '2 v 2' };
export type Mode = keyof typeof MODES;
export const NAME_LENGTH = 16;
/** A player's name as others see it, or '' if there is nothing left of what he typed. */
export const cleanName = (typed: unknown) => (typeof typed === 'string' ? [...typed.replace(/[\p{C}\s]+/gu, ' ').trim()].slice(0, NAME_LENGTH).join('').trim() : '');
/** A place in the lobby, and who has taken it. `name` is '' for computers and players without one. */
export interface Seat { side: Side; seat: number; who: 'you' | 'human' | 'computer' | 'empty'; name: string; nation: Nation | null; ready: boolean }
/** An army that is about to fight, and what kinds of troops it has, so they can be loaded. */
export interface Muster { side: Side; seat: number; name: string; nation: Nation; types: UnitType[] }

export interface BattleView {
  recruits: Recruit[];
  commands: number[]; // the seats on your side whose men you may order: yours, and those of a teammate who has fallen or left
  men: Sighting[]; // your side's men, and the enemies they can see
  shots: Shot[];
  deaths: number[];
  kills: number[]; // your men who took down an enemy they could see, once for each
  clashes: Point[];
  crews: Recruit[]; // foot soldiers who run to a cannon, and what they are now
  blasts: Point[]; // where shells burst
  parries: number[]; // men who knocked a blow aside
  flags: Events['flags'];
  marks: Events['marks']; // everywhere, so the ground is the same for both armies
  countdown: number;
  time: number;
  wind: number; // where it blows, as an angle
  draw: { offer: 'yours' | 'theirs' | null; ready: boolean; agreed: boolean }; // `ready`: whether you may offer one
  surrendered: Side | null; // whose white flags are going up
  storm: number; // how hard it rains or snows, from 0 to 1
  health: number; // your general's, from 0 to 1
  morale: number; // your army's, from 0 to 1
  works: { bridge: boolean; stakes: boolean; from: { x: number; z: number }; to: { x: number; z: number }; ditch: { x: number; z: number }; done: number }[]; // what sappers are building
  chopped: { x: number; z: number; ways: number[]; done: number }[]; // trees they are cutting down, and the side each man stands on
  doors: [house: number, open: number][]; // those that aren't shut, from 0 to 1
  legions: [id: number, morale: number, works: number][]; // your own, morale from 0 to 100, and how much more they can build
  reserves: number; // legions you can still call in
  casualties: { yours: number; theirs: number | null }; // theirs are only counted once the battle is over
  winner: Outcome | null;
  reason: string;
}

export type ClientMessage =
  | { type: 'chooseMap'; map: MapId }
  | { type: 'chooseWeather'; forecast: Forecast }
  | { type: 'chooseNight'; night: boolean }
  | { type: 'chooseTesting'; testing: boolean }
  | { type: 'chooseMode'; mode: Mode }
  | { type: 'takeSeat'; side: Side; seat: number }
  | { type: 'chooseNation'; nation: Nation }
  | { type: 'chooseName'; name: string }
  | { type: 'chooseRole'; role: 'attack' | 'defend' } // on maps with a city to storm
  | { type: 'unready' }
  | { type: 'addComputer'; difficulty: Difficulty }
  | { type: 'ready'; nation: Nation; loadout: Loadout; reserves: Loadout }
  | { type: 'loaded' } // everything the battle needs, so it may begin
  | { type: 'surrender' }
  | { type: 'command'; ids: number[]; command: Command }
  | { type: 'replay' } // asks for the whole battle, once it is over
  | { type: 'tutorial' } // a battle to learn from, alone
  | { type: 'leaveTutorial' }
  | { type: 'rematch' };

export type ServerMessage =
  | {
    type: 'lobby'; side: Side; flags: number; ready: boolean; nation: Nation; taken: Nation[]; mode: Mode; seats: Seat[]; slots: number; reserveSlots: number;
    difficulty: Difficulty | null; map: MapId; forecast: Forecast; night: boolean; testing: boolean; host: boolean; locked: boolean; // `locked` once someone is ready
  }
  | { type: 'start'; side: Side; seat: number; armies: Muster[]; map: MapId; mapSeed: number; night: boolean; lesson: boolean }
  | { type: 'state'; view: BattleView }
  | { type: 'replay'; part: string; last: boolean } // see `Recording`
  | { type: 'error'; message: string; fatal: boolean };

export function poseOf(s: Soldier): Pose {
  if (s.striking > 0) return 'strike';
  if (isDown(s)) return 'stumble';
  if (s.doorway?.ahead != null || s.shutting) return 'door';
  if (s.within !== null) return 'aim'; // in any other pose his musket would go through a wall, a windowsill or the ceiling; he loads out of sight
  if (s.charging) return 'charge';
  if (s.digs && !s.goal) return s.digs.tree ? 'chop' : 'dig';
  if (s.role === 'crew' && s.serves !== null && s.task) return s.task === 'ram' ? 'reload' : s.task;
  if (s.reloadLeft > 0 && !s.goal) return 'reload';
  if (!s.loaded && !s.goal) return 'empty'; // his gun is, and he waits for the order to reload
  return s.drill;
}
