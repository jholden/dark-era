// Draws and animates every man, horse, gun and flag. The fallen stay where they drop.
import * as THREE from 'three';
import { BALL, ammunitionChest, DEATH_POSES, FIGURE_POSES, FLAG_HEIGHT, FLAG_TILT, FLAG_TOP, LOOKS, SADDLE, WHEELS, WHEEL_RADIUS, isRider, packIn, sculptFigure, sculptGun, sculptInSteps, sculptHorse, sculptWheel, type FigureKind, type FigurePose, type Part } from './figures';
import { flagsOf, WHITE_FLAG, flagOf, makeFlagMesh, wind } from './flags';
import type { FogOfWar } from './fog';
import { HORSE_WEIGHTS, collapse, leap, ride, type Motion } from './horse';
import { dentAt, floorHeight, groundHeight, horseRoom, isOpen, selectionRing, wallTop } from './landscape';
import { MAP } from './map';
import { POSES, type Nation, type Pose, type Recruit, type Sighting } from './protocol';
import { withDetail } from './shapes';
import { simplified } from './simplify';
import { Torches } from './torches';
import { GUN_WORK, JUMP, MUSICIANS, SLOT_TYPES, STATS, carriesTorch, isMounted, isMusketeer, type Side, type UnitType, type Work } from './sim';

const CAPACITY = 210; // men who share one look
const FEW = 110;
const LEAP = { speed: 5.5, height: 0.35 }; // how fast a horse has to go to leap over a hole, and how high it does
const SHADED = 900; // men with a shadow at their feet
const PARRY_SECONDS = 0.4;
/** How far a man throws himself forward as he strikes, so that his weapon lands. A saber is short, so its rider has to come closest. */
const LUNGE = 0.12, INTO_BLOW = { lance: 0.16, saber: 0.26 };
/** What men do while they stand around. Meant to be barely noticeable: the angles are in radians, and `breath` is a share of his height. */
const IDLE = { after: 3, often: 0.35, look: 0.4, sway: 0.009, breath: 0.0025 };
const TORCH_DIES = 1.5; // seconds after its bearer falls
const FAR_DETAIL = 0.42;
const GRAVITY = 13;
const BODY_LENGTH = 1.75;
const SETTLE_SECONDS = 3;
const RUNAWAY = { chance: 0.4, speed: 9, seconds: 20 };
const FLINCH = { reach: 6, seconds: 0.7, bow: 0.28, crouch: 0.4 };
const TRIPPED_BOW = 0.75;
const HORSE_FALL_SECONDS = 1.1;
const HORSE_LIES_SECONDS = 2.5; // before it starts to sink
const HORSE_SINKS_SECONDS = 12;
const BLENDED = FIGURE_POSES.length - 1;
const poseSlot = (pose: (typeof FIGURE_POSES)[number]) => FIGURE_POSES.indexOf(pose) - 1; // -1 is the base pose
const LEFT = poseSlot('strideLeft'), RIGHT = poseSlot('strideRight');
const DEATHS = DEATH_POSES.map(poseSlot);
const READY = poseSlot('ready'), AIM = poseSlot('aim'), KICK = poseSlot('kick'), CHEER = poseSlot('cheer');
const KICK_SECONDS = 0.45;
/** Loading a musket: bite the cartridge, pour, then ram it home. Times are in seconds from the start. */
const BITE = poseSlot('bite'), POUR = poseSlot('reload'), RAM_UP = poseSlot('ramUp'), RAM_DOWN = poseSlot('ramDown');
const STRIKE = poseSlot('strike');
const KNEEL = poseSlot('kneel'), KNEEL_AIM = poseSlot('kneelAim');
/** Poses with the musket held out in both hands. On the way there from the shoulder, or back, he takes it across his chest first, so his hands can move along it. */
/** Three ways of walking, and every man keeps his own: how often he steps and how far, how much he bobs, rocks from side to side and leans forward, and how stiffly his legs swing (1 is loose). */
const WALKS = [
  { cadence: 1, reach: 1, bob: 0.035, rock: 0.012, lean: 0, swing: 1 }, // steady
  { cadence: 0.86, reach: 1.16, bob: 0.055, rock: 0.05, lean: -0.015, swing: 1.15 }, // long, rolling strides
  { cadence: 1.18, reach: 0.85, bob: 0.02, rock: 0.02, lean: 0.06, swing: 0.6 }, // short, brisk and stiff
];
/** Flag bearers and gunners walk steadily, because they have their hands full. */
const walkOf = ({ id, role }: Recruit) => WALKS[role === 'flag' || role === 'crew' ? 0 : Math.floor(((id * 0.618) % 1) * WALKS.length)];
/** How far down a sapper's pickaxe is while he works, from 0 to 1: a slow lift and a quick blow, each man in his own time. */
const digBlow = ({ recruit: { id } }: Figure) => { const t = (wind.time.value * (0.62 + (id % 7) * 0.02) + id * 0.37) % 1; return t < 0.6 ? 1 - THREE.MathUtils.smoothstep(t, 0.1, 0.6) : THREE.MathUtils.smoothstep(t, 0.72, 0.84); };
const CHOPS = 10; // in place of a glance: he has an axe in his hands, whatever tool he carries
const MARCH = poseSlot('march');
/** How far a man at a wall goes down toward his knee, in each pose. */
/** How much of that he does in each pose. */
const LEAN: Record<number, number> = { [MARCH]: 0.4, [READY]: 0.8, [AIM]: 1 };
const STEP = { up: 0.2, most: 0.34, reach: 1.25 }; // behind a wall that stands higher than he does: how far he steps up, and then tips his musket, which rests this far ahead
const LEVEL = { barrel: 1.45, kneels: 0.44, clear: 0.035 }; // how high a man of ordinary size holds his musket when he aims, how much lower on one knee, and half its thickness
/** How far a man has to go down on his knee for his musket to lie exactly on the wall before him. */
function bendAtWall(x: number, z: number, heading: number, size: number): number {
  const top = wallTop({ x, z }, heading);
  return top === null ? 0.5 : Math.max(0, Math.min(1, (LEVEL.barrel * size - (top + LEVEL.clear - groundHeight(x, z))) / (LEVEL.kneels * size)));
}
/** How much he has to rise for his musket to clear the top of it, if he stands lower down the slope. */
function stepAtWall(x: number, z: number, heading: number, size: number): number {
  const top = wallTop({ x, z }, heading);
  return top === null ? 0 : THREE.MathUtils.clamp(top + LEVEL.clear - groundHeight(x, z) - LEVEL.barrel * size, 0, STEP.most);
}
const LEAP_OVER = { high: 1.1, pitch: 0.3 }; // a fence
const DUCKS = 0.3; // under the frame of a door
const LEVELED = [AIM, KICK, KNEEL, KNEEL_AIM, STRIKE, poseSlot('charge')];
const HALFWAY = 0.2;
/** Crewmen at work borrow poses of the musket drill, which they never do themselves. See RAMMER in figures.ts. */
const CHARGING = poseSlot('charge');
const CREW_WORK: Partial<Record<Pose, number>> = { door: poseSlot('reload'), haul: READY, lift: AIM, wheel: BITE, trail: KICK, fetch: AIM, carry: KNEEL, load: KNEEL_AIM, wait: RAM_UP, ears: CHARGING };
const HANDS_ON_GUN: Partial<Record<Pose, Work['task']>> = { wheel: 'wheel', trail: 'trail', haul: 'haul', lift: 'lift', fetch: 'fetch', load: 'load', wait: 'wait', reload: 'ram' };
/** Three ways of loading a musket, and every man keeps his own: seconds until he pours the powder and until he rams it down, how long one stroke of the rod takes, and how far he bends to look down the barrel and to push. */
const LOADS = [
  { pour: 0.75, ram: 1.4, stroke: 0.62, peer: 0, push: 0.02 }, // by the book
  { pour: 1.05, ram: 1.95, stroke: 0.88, peer: 0.1, push: 0.09 }, // careful, with a few hard strokes
  { pour: 0.48, ram: 0.95, stroke: 0.4, peer: 0.03, push: 0.035 }, // hurried, with many short ones
];
/** Someone who loads faster than an infantryman does every part of it faster. Gunners all ram alike. */
const OWN_LOADS = new Map((['infantry', 'riflemen', 'mercenaries'] as UnitType[]).map((type) => [type, LOADS.map(({ pour, ram, stroke, peer, push }) => { const share = STATS[type].reload / STATS.infantry.reload; return { pour: pour * share, ram: ram * share, stroke: stroke * Math.min(1.15, share), peer, push }; })]));
const loadOf = ({ id, role, type }: Recruit) => (role === 'crew' ? LOADS : OWN_LOADS.get(type) ?? LOADS)[role === 'crew' ? 0 : Math.floor(((id * 0.414) % 1) * LOADS.length)];
const HAIR_COLORS = [0x1c1512, 0x3a2416, 0x5a3a20, 0x8a5a2c, 0xa8803f, 0x8c3f1c, 0x77706a].map((c) => new THREE.Color(c));
const SKIN_TONES = [1.06, 1, 0.97, 0.9, 0.82, 1.03, 0.62];

export interface Figure {
  recruit: Recruit;
  nation: Nation;
  squad: Squad;
  slot: number; // his place among those of his squad drawn now, or -1
  mix: number; // decides his looks
  x: number; y: number; z: number; heading: number; // as drawn, gliding toward the latest news
  toX: number; toZ: number; toHeading: number;
  pose: Pose;
  routing: boolean;
  atWill: boolean;
  kneeling: boolean; // in the front rank of a square
  step: number; // how much higher he stands at a wall that is too high for him, and how far he tips his musket up
  leaning: number; // how far he bends his knees at a wall, from 0 to 1, until his musket lies on top of it
  fence: number | null; // how far ahead of his horse one is, below 0 behind it
  atDoor: boolean; // the front door of a house: he goes through it, opens it or shuts it
  ducks: boolean; // under its frame
  floor: 0 | 1 | null; // of the house he is in
  unseen: boolean; // away from its windows
  covering: boolean; // in the rank behind it, musket leveled
  visible: boolean;
  weights: Float32Array;
  horse: { weights: Float32Array; motion: Motion; dent: number; lean: number } | null;
  flagTurn: number; // which way his flag streams
  stride: number;
  speed: number;
  deadFor: number | null;
  parry: number; // seconds left of knocking a blow aside
  struck: boolean; // a blade is about to land on him
  fall: Fall | null;
  horseAt: { x: number; z: number } | null; // where his horse went down
  runaway: Runaway | null; // his horse, if it galloped off without him
  settled: boolean;
  recoil: number; // from 0 to 1, how far a gun's barrel has slid back
  grip: number; // from 0 to 1, how firmly a crewman has taken hold of his gun
  rolled: number; // how far a gun has rolled forward
  loading: number; // seconds since he began to reload
  slope: { pitch: number; roll: number }; // how a gun tilts with the ground under it
  lifted: number; // from 0 to 1, how far the crew has a gun's trail off the ground
  kick: number; // seconds left of a musket's kick
  ducking: number; // seconds left of flinching from a cannonball
  idle: number; // seconds he has stood with nothing to do
  glance: number; // how far he has turned his head
  ball: Ball | null; // the cannonball he is loading
  emptyHanded: boolean; // he has put it in, though he still stands there
  bow: number; // how far he is bent forward, tripping or ducking
  flag: { mesh: THREE.InstancedMesh; slot: number } | null;
}
/** The blow that killed a man: which way it pushed him, and how hard it threw him up. */
export interface Blow { x: number; z: number; up: number; blade?: boolean }
/** `held` is how long he has had it, `rolls` how long ago it left his hands, and `from` where it was then. */
interface Ball { held: number; atGun: number; rolls: number; from: THREE.Vector3 }
interface Runaway { x: number; z: number; heading: number; speed: number; seconds: number; gone: boolean }
/** A body tumbling under its own weight. */
interface Fall {
  x: number; z: number; // which way he topples
  vx: number; vz: number; vy: number; lift: number; // his slide along the ground and height above it
  tilt: number; tiltSpeed: number; // from standing (0) to flat (a quarter turn)
  roll: number; rollSpeed: number; // turning about his own length
  limbs: number[]; // how much of each death pose he ends in
  flail: number; // makes his limbs move differently from the next man's
  side: number; // which side his horse goes down on
}
function startFall(f: { heading: number; recruit: Recruit }, blow: Blow | null, mounted: boolean): Fall {
  const random = (from: number, to: number) => from + Math.random() * (to - from);
  // Mostly the way he was pushed, but knees buckle and men spin, so it can end up anywhere.
  const angle = blow ? Math.atan2(blow.x, blow.z) + random(-1, 1) * random(0.3, 1.5) : random(0, Math.PI * 2);
  const force = blow ? Math.hypot(blow.x, blow.z) : random(0.3, 1.1);
  const side = Math.random() < 0.5 ? -1 : 1;
  const thrown = mounted ? random(1.7, 2.8) * side : 0; // clear of the horse, which goes down the other way
  const limbs = DEATH_POSES.map(() => Math.random() ** 3);
  const total = limbs.reduce((sum, w) => sum + w, 0);
  return {
    x: Math.sin(angle), z: Math.cos(angle),
    vx: Math.sin(angle) * force + Math.cos(f.heading) * thrown, vz: Math.cos(angle) * force - Math.sin(f.heading) * thrown,
    vy: (blow?.up ?? 0) + (mounted ? 1.4 : 0), lift: mounted ? SADDLE * f.recruit.height : 0,
    tilt: 0.04, tiltSpeed: random(0.3, 1.5) + force * 0.35,
    roll: 0, rollSpeed: random(-3.2, 3.2) * (1 + (blow?.up ?? 0) * 0.35),
    limbs: limbs.map((w) => w / total), flail: random(0, 100), side,
  };
}
/** A horse that lost its rider gallops off, swerving around whatever is in its way, until it has left the field. */
function bolt(horse: Runaway, dt: number) {
  horse.seconds += dt;
  horse.speed += (RUNAWAY.speed - horse.speed) * (1 - Math.exp(-dt * 1.5));
  const ahead = (far: number) => ({ x: horse.x + Math.sin(horse.heading) * far, z: horse.z + Math.cos(horse.heading) * far });
  if (!isOpen(ahead(2.5))) horse.heading += dt * 5;
  const next = ahead(horse.speed * dt);
  if (isOpen(next)) { horse.x = next.x; horse.z = next.z; }
  if (horse.seconds > RUNAWAY.seconds || Math.abs(horse.x) > MAP.halfWidth || Math.abs(horse.z) > MAP.halfDepth) horse.gone = true;
}
function tumble(f: Figure, fall: Fall, dt: number) {
  f.x += fall.vx * dt;
  f.z += fall.vz * dt;
  fall.vy -= GRAVITY * dt;
  fall.lift += fall.vy * dt;
  const grounded = fall.lift <= 0;
  if (grounded) {
    fall.lift = 0;
    fall.vy = fall.vy < -2.5 ? -fall.vy * 0.28 : 0; // a hard landing bounces
    const grip = Math.exp(-dt * (2 + fall.tilt * 2.6)); // he slides less the more of him touches the ground
    fall.vx *= grip;
    fall.vz *= grip;
  }
  fall.roll += fall.rollSpeed * dt;
  fall.rollSpeed *= Math.exp(-dt * (grounded ? 3.2 : 0.4));
  // Toppling like a felled tree: slow at first, then faster, until he lies along the slope.
  fall.tiltSpeed += (GRAVITY / BODY_LENGTH) * Math.sin(Math.min(fall.tilt, Math.PI / 2)) * dt;
  fall.tilt += fall.tiltSpeed * dt;
  const head = groundHeight(f.x + fall.x * BODY_LENGTH, f.z + fall.z * BODY_LENGTH);
  const flat = Math.PI / 2 + Math.atan2(groundHeight(f.x, f.z) - head, BODY_LENGTH);
  if (fall.tilt > flat) {
    fall.tilt = flat;
    fall.tiltSpeed = fall.tiltSpeed > 1.2 ? -fall.tiltSpeed * 0.2 : 0;
  }
}
/** A white flag swings from side to side in a long, flat eight. How far its pole tips, in tilts, and how fast it goes sideways. */
const WAVING = { sideways: 1.9, forward: 0.7, pace: 3.3, trails: 1.6 }; // `trails` is how much the cloth lags behind its pole, against the wind
function wavedPole(id: number) {
  const t = wind.time.value * WAVING.pace * (0.9 + (id % 5) * 0.05) + id * 1.7;
  return { sideways: Math.sin(t) * WAVING.sideways, forward: Math.sin(t * 2) * WAVING.forward, speed: Math.cos(t) };
}
/** How much of each tilt a flag bearer has: a little to one side, and a little forward or back. */
function tiltOf(id: number, pose: number): number {
  const sideways = Math.sin(id * 12.9898) * 0.75, forward = Math.sin(id * 78.233) * 0.6;
  return Math.max(0, pose === READY ? sideways : pose === AIM ? -sideways : pose === POUR ? forward : pose === KICK ? -forward : 0);
}
/** The pose to go to next: the one wanted, or 'ready' while his hands still have to change places. */
/** A gunner's hands go up to his ears and down again in front of him, or his arms would seem to fold up. */
function byWayOfChest(f: Figure, wanted: number): number {
  if (wanted === CHARGING) return f.weights[CHARGING] < 0.05 && f.weights[POUR] < 0.75 ? POUR : CHARGING;
  return f.weights[CHARGING] > 0.2 ? POUR : wanted;
}
function byWayOfReady(f: Figure, wanted: number): number {
  if (f.deadFor !== null) return wanted;
  let shouldered = 1, leveled = 0;
  f.weights.forEach((w, i) => { if (i !== LEFT && i !== RIGHT) shouldered -= w; if (LEVELED.includes(i)) leveled += w; });
  return (LEVELED.includes(wanted) && shouldered > HALFWAY) || (wanted < 0 && leveled > HALFWAY) ? READY : wanted;
}
const AT_REST: Pose[] = ['march', 'ready', 'empty'];
const MOST_BALLS = 400, HOLDS_AT_GUN = 0.5, ROLLS_IN = 0.55; // seconds until he lets go of a ball at the muzzle, and until it is down the barrel
const CHEST = { side: 1.5, ahead: 0.43, high: 0.52 }; // where it stands, beside and ahead of the gun
const INTO_CANNON = [[1.045, 1.16], [1.02, 0.5]], INTO_MORTAR = [[1.4, 0.43], [1.12, 0.19]]; // height and distance ahead: the mouth of the barrel, and deep inside
const GUN_STANDS = { ahead: 2, side: 0.8, most: 0.35 }; // how far around a gun the ground is felt, and how much it may tilt
const tilt = (rise: number, across: number) => THREE.MathUtils.clamp(Math.atan2(rise, across), -GUN_STANDS.most, GUN_STANDS.most);
const gunFacing = new THREE.Quaternion(), gunTip = new THREE.Quaternion(), atGun = new THREE.Vector3();
/** Which way a gun stands on its slope. Gives the same object every time. */
const gunTurn = ({ heading, slope }: Figure) => gunFacing.setFromAxisAngle(UP, heading).multiply(gunTip.setFromAxisAngle(SIDEWAYS, slope.pitch)).multiply(gunTip.setFromAxisAngle(FORWARD, slope.roll));
/** A place beside, above and ahead of a gun, as it stands on its slope. */
export const onGun = (gun: Figure, side: number, up: number, ahead: number, to: THREE.Vector3) => { const at = to.set(side, up, ahead).applyQuaternion(gunTurn(gun)); at.x += gun.x; at.y += gun.y; at.z += gun.z; return at; };
/** How far the ground falls away where a sapper digs, as an angle. */
const slopeAhead = ({ x, z, heading }: Figure) => THREE.MathUtils.clamp(Math.atan2(groundHeight(x, z) - groundHeight(x + Math.sin(heading) * 1.1, z + Math.cos(heading) * 1.1), 1.1), -0.25, 0.35);
const TRAIL_UP = 0.2; // how far a gun tips when its crew lifts the trail
function loadingStep(f: Figure): number {
  const { pour, ram } = loadOf(f.recruit);
  return f.recruit.role === 'crew' || f.loading > ram ? RAM_UP : f.loading > pour ? POUR : BITE;
}
/** Where the ramrod is while he rams: 1 with it drawn up, 0 with it all the way down. */
const rodUp = (f: Figure) => { const { ram, stroke } = loadOf(f.recruit); return 0.5 + 0.5 * Math.cos(((f.loading - ram) / stroke) * Math.PI * 2); };
/** How far a man bends over his musket while he loads it. */
function loadingBow(f: Figure): number {
  if (f.pose !== 'reload' || f.kick > 0 || f.recruit.role === 'crew' || f.flag) return 0;
  const { peer, push } = loadOf(f.recruit), step = loadingStep(f);
  return step === POUR ? peer : step === RAM_UP ? push * (1 - rodUp(f)) : 0;
}
/** The beaten army throws itself toward its own edge of the map. */
function runHome(f: Figure, dt: number) {
  const home = f.recruit.side === 'west' ? -1 : 1;
  f.toX += home * (f.horse ? 9 : 4.4) * dt;
  f.toHeading = (home * Math.PI) / 2;
  f.pose = 'march';
  f.routing = true;
  if (Math.abs(f.x) > MAP.halfWidth) f.visible = false;
}
type Kind = FigureKind | 'gun';
const kindOf = (recruit: Recruit): Kind => (recruit.role === 'gun' ? 'gun' : recruit.role === 'crew' ? 'crew'
      : recruit.role === 'drummer' || recruit.role === 'bugler' || recruit.role === 'hornist' || recruit.role === 'trumpeter' ? recruit.role
      : recruit.role === 'leader' || recruit.role === 'guard' ? recruit.role
      : recruit.role === 'flag' ? (isMounted(recruit.type) ? 'cavalryFlag' : 'infantryFlag')
      : recruit.type === 'sabers' || recruit.type === 'lancers' ? recruit.type : recruit.type === 'mercenaries' ? 'mercenary' : recruit.type === 'riflemen' ? 'rifleman' : recruit.type === 'sappers' ? 'sapper' : 'infantry');
const lookOf = (kind: Kind, mix: number, type?: UnitType) => (kind === 'gun' ? Number(type === 'mortars') : mix % LOOKS[kind]); // the other look of a gun is a mortar
/** The figures that make up each kind of regiment. */
const CASTS: Record<UnitType, Kind[]> = {
  infantry: ['infantry', 'infantryFlag'], riflemen: ['rifleman', 'infantryFlag'], mercenaries: ['mercenary', 'infantryFlag'], sabers: ['sabers', 'cavalryFlag'], lancers: ['lancers', 'cavalryFlag'], sappers: ['sapper', 'infantryFlag'],
  artillery: ['gun', 'crew', 'infantryFlag'], mortars: ['gun', 'crew', 'infantryFlag'], band: [...MUSICIANS, 'infantryFlag'], general: ['leader', 'guard', 'cavalryFlag'],
};
/** How finely men are drawn. The last two are for low graphics: close up, and from farther away. */
export type Detail = 'near' | 'far' | 'lowNear' | 'lowFar';
const LOW_NEAR = 2400, LOW_FAR = 850; // triangles
interface Model extends Record<Detail, THREE.BufferGeometry> { mesh: THREE.InstancedMesh }
interface Squad extends Model { person: THREE.InstancedBufferAttribute; glances: THREE.InstancedBufferAttribute; horse: Model | null; wheels: Model | null; drawn: Figure[]; painted: Figure[] }

export class Army {
  readonly group = new THREE.Group();
  readonly figures = new Map<number, Figure>();
  /** Leaves out the small movements of men who stand around. */
  stiff = false;
  /** Which of his side's generals the player is. */
  seat = 0;
  /** By night some of the men carry torches. */
  night = false;
  readonly torches: Torches;
  private readonly balls: THREE.InstancedMesh;
  private readonly chests: THREE.InstancedMesh;
  private readonly squads = new Map<string, Squad>();
  private readonly flags = new Map<string, { mesh: THREE.InstancedMesh; used: number }>();
  private readonly unmade: [Nation, Kind, number][] = [];
  /** Soft dark patches where feet and hooves meet the ground. */
  private readonly contact = new THREE.InstancedMesh(new THREE.PlaneGeometry(2, 2).rotateX(-Math.PI / 2), contactMaterial(), SHADED);
  private readonly rings = new THREE.InstancedMesh(selectionRing(), new THREE.MeshBasicMaterial({ depthTest: false, depthWrite: false }), 400);

  constructor(private readonly fog: FogOfWar) {
    this.rings.renderOrder = -1; // after the ground, before the men, so it lies under their feet
    this.rings.frustumCulled = false;
    this.contact.frustumCulled = false;
    this.torches = new Torches(fog);
    this.balls = new THREE.InstancedMesh(new THREE.SphereGeometry(BALL.size, 14, 10), fog.apply(new THREE.MeshStandardMaterial({ color: 0x2b2b2f, roughness: 0.5, metalness: 0.4 })), MOST_BALLS);
    this.chests = new THREE.InstancedMesh(ammunitionChest(CHEST.high), fog.apply(new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.9 }), { color: 'diffuseColor.rgb *= 0.75 + 0.5 * noise(vField.xz * 9.0 + vField.y * 11.0);' }), 64);
    for (const mesh of [this.balls, this.chests]) { mesh.castShadow = mesh.receiveShadow = true; mesh.frustumCulled = false; }
    this.group.add(this.rings, this.contact, this.torches.group, this.balls, this.chests);
  }

  /** Puts a nation's figures first in line to be sculpted: all of them, or just what these regiments need. */
  prepare(nation: Nation, types: UnitType[] = [...SLOT_TYPES, 'general']) {
    const kinds = new Set(types.flatMap((type) => CASTS[type]));
    const wanted = [...kinds].flatMap((kind) => Array.from({ length: kind === 'gun' ? 2 : LOOKS[kind] }, (_, look): [Nation, Kind, number] => [nation, kind, look]));
    this.unmade.unshift(...wanted.filter((model) => !this.squads.has(model.join(' '))));
  }
  /** Forgets whatever still waits to be sculpted, like the armies of nations someone only looked at. */
  forgetUnmade() { this.unmade.length = 0; }
  /** Sculpting takes a moment, so it happens one figure at a time. Returns whether there was one to make. */
  sculptOne(): boolean {
    for (let next = this.unmade.shift(); next; next = this.unmade.shift()) {
      if (this.squads.has(next.join(' '))) continue;
      this.muster(...next);
      return true;
    }
    return false;
  }

  /** `made` holds the finished figure of a man who has taken on another job. */
  private muster(nation: Nation, kind: Kind, look: number, made?: { part: Part; near: THREE.BufferGeometry; far: THREE.BufferGeometry }): Squad {
    const capacity = kind === 'infantry' && !made ? CAPACITY : FEW;
    const person = new THREE.InstancedBufferAttribute(new Float32Array(capacity * 4).fill(1), 4);
    const glances = new THREE.InstancedBufferAttribute(new Float32Array(capacity), 1);
    const model = (sculpt: () => THREE.BufferGeometry, poses: number, looks = person, ready?: typeof made): Model => {
      const { near, far } = ready ?? { near: sculpt(), far: withDetail(FAR_DETAIL, sculpt) };
      near.setAttribute('person', looks);
      far.setAttribute('person', looks);
      if (looks === person) for (const g of [near, far]) g.setAttribute('glance', glances);
      const lowNear = simplified(far, LOW_NEAR), lowFar = simplified(far, LOW_FAR, true);
      const material = this.fog.apply(new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.7 }), { figure: true });
      const mesh = new THREE.InstancedMesh(far, material, looks.count);
      mesh.setColorAt(0, new THREE.Color(1, 1, 1));
      if (poses) mesh.setMorphAt(0, { morphTargetInfluences: new Array(poses).fill(0) } as unknown as THREE.Mesh);
      mesh.count = 0;
      mesh.visible = false;
      mesh.castShadow = mesh.receiveShadow = true;
      mesh.frustumCulled = false;
      this.group.add(mesh);
      return { mesh, near, far, lowNear, lowFar };
    };
    const squad: Squad = {
      ...model(() => (kind === 'gun' ? sculptGun(nation, look === 1) : sculptFigure(nation, kind, look)), kind === 'gun' ? 1 : BLENDED, person, made),
      horse: kind !== 'gun' && isRider(kind) ? model(() => sculptHorse(nation, kind, look), HORSE_WEIGHTS) : null,
      wheels: kind === 'gun' ? model(() => sculptWheel(nation), 0, new THREE.InstancedBufferAttribute(new Float32Array(capacity * WHEELS.length * 4).fill(1), 4)) : null,
      person, glances, drawn: [], painted: [],
    };
    this.squads.set([nation, kind, look, ...(made ? [made.part] : [])].join(' '), squad);
    return squad;
  }
  /** The figures these armies need at these levels of detail, to be sent to the graphics card before a battle. Everyone else's make room for them. */
  *toLoad(armies: { nation: Nation; types: UnitType[] }[], details: Detail[]): Generator<THREE.BufferGeometry> {
    const casts = new Map<Nation, Set<Kind>>();
    for (const { nation, types } of armies) casts.set(nation, new Set([...(casts.get(nation) ?? []), ...types.flatMap((type) => CASTS[type])])); // teammates may share a nation
    for (const [key, squad] of this.squads) {
      const [nation, kind] = key.split(' ') as [Nation, Kind], comes = casts.get(nation)?.has(kind);
      for (const model of [squad, squad.horse, squad.wheels]) if (model) for (const detail of ['near', 'far', 'lowNear', 'lowFar'] as const) {
        // A figure's levels of detail share some of their data, so they can only be thrown out together.
        if (!comes) model[detail].dispose(); else if (details.includes(detail)) yield model[detail];
      }
    }
  }
  /** Paints every flag a nation has, so none is painted in the middle of a battle. */
  *paintFlags(nation: Nation): Generator<THREE.Texture> {
    for (const flag of flagsOf(nation)) { const { map } = this.flagMesh(flag).mesh.material as THREE.MeshStandardMaterial; if (map) yield map; }
  }
  private *models(): Generator<Model> {
    for (const squad of this.squads.values()) {
      yield squad;
      if (squad.horse) yield squad.horse;
      if (squad.wheels) yield squad.wheels;
    }
  }

  /** Set once the battle is over: this side cheers and the other runs for home. */
  victor: Side | null = null;

  clear() {
    this.victor = null;
    this.yielding = null;
    this.figures.clear();
    for (const squad of this.squads.values()) squad.drawn = squad.painted = [];
    for (const { mesh } of this.models()) mesh.visible = (mesh.count = 0) > 0;
    for (const flag of this.flags.values()) { flag.used = flag.mesh.count = 0; flag.mesh.visible = false; }
  }

  // --- Taking up a fallen flag

  /** Figures of men with a new job, sculpted a little each frame while they are on their way to it. */
  private readonly making: { key: string; steps: Generator<void, void> }[] = [];
  /** The man nearest to a fallen flag will most likely take it up. */
  private expectBearer(from: Figure) {
    const near = [...this.figures.values()].filter((f) => f.deadFor === null && f.recruit.regiment === from.recruit.regiment && f.recruit.role === 'soldier');
    if (near.length) this.begin(near.reduce((a, b) => (Math.hypot(b.x - from.x, b.z - from.z) < Math.hypot(a.x - from.x, a.z - from.z) ? b : a)), 'bearer');
  }
  /** Starts on the figure of this man in his own uniform, doing another job. Returns the name it will have. */
  private begin(f: Figure, part: Part): string {
    const kind = kindOf(f.recruit) as FigureKind, look = lookOf(kind, f.mix), key = `${f.nation} ${kind} ${look} ${part}`;
    if (!this.squads.has(key) && !this.making.some((m) => m.key === key)) this.making.push({ key, steps: this.sculptSlowly([f.nation, kind, look], part) });
    return key;
  }
  private *sculptSlowly(model: [Nation, FigureKind, number], part: Part): Generator<void, void> {
    const made: THREE.BufferGeometry[] = [];
    for (const detail of [1, FAR_DETAIL]) {
      const steps = sculptInSteps(...model, part);
      for (;;) {
        const step = detail === 1 ? steps.next() : withDetail(detail, () => steps.next());
        if (step.done) { made.push(step.value); break; }
        yield;
      }
    }
    this.muster(...model, { part, near: made[0], far: made[1] });
  }
  /** Returns the figure of this man in his new job, finishing it on the spot if it isn't ready. */
  private dressedAs(f: Figure, part: Part): Squad {
    const key = this.begin(f, part), made = this.making.find((m) => m.key === key);
    while (!this.squads.has(key)) made!.steps.next();
    return this.squads.get(key)!;
  }

  enlist(recruit: Recruit, nations: Record<Side, Nation[]>, taken: Figure['flag'] = null, dressed?: Squad) {
    const nation = nations[recruit.side][recruit.seat], kind = kindOf(recruit);
    // Mix the looks unevenly, so no pattern shows along a line.
    const mix = Math.imul(recruit.id + 11, 2654435761) >>> 8;
    const look = lookOf(kind, mix, recruit.type), squad = dressed ?? this.squads.get([nation, kind, look].join(' ')) ?? this.muster(nation, kind, look);
    let flag = taken;
    if (flag) this.setFlying(flag, 1);
    else if (recruit.role === 'flag') {
      const design = this.flagMesh(flagOf(nation, recruit.type, recruit.banner));
      flag = { mesh: design.mesh, slot: design.used++ };
      design.mesh.count = design.used;
      design.mesh.visible = true;
      this.setFlying(flag, 1);
    }
    this.figures.set(recruit.id, {
      recruit, nation, squad, slot: -1, mix, flag, x: NaN, y: 0, z: 0, heading: 0, toX: 0, toZ: 0, toHeading: 0, pose: 'march',
      routing: false, atWill: false, kneeling: false, leaning: 0, step: 0, fence: null, atDoor: false, ducks: false, floor: null, unseen: false, covering: false, visible: false, weights: new Float32Array(BLENDED),
      horse: squad.horse && { weights: new Float32Array(HORSE_WEIGHTS), motion: { cycle: (recruit.id * 0.37) % 1, rise: 0, pitch: 0 }, dent: 0, lean: 0 }, flagTurn: NaN, stride: recruit.id * 1.7, speed: 0,
      deadFor: null, parry: 0, struck: false, fall: null, horseAt: null, settled: false, recoil: 0, grip: 0, rolled: 0, loading: 0, slope: { pitch: 0, roll: 0 }, lifted: 0, kick: 0, ducking: 0, ball: null, emptyHanded: false, idle: 0, glance: 0, bow: 0, runaway: null,
    });
  }

  /** A soldier takes the flag from the ground where its bearer fell, and carries it in his own uniform. */
  raiseFlag(by: number, from: number, nations: Record<Side, Nation[]>) {
    const man = this.figures.get(by), fallen = this.figures.get(from);
    if (!man || man.deadFor !== null || man.recruit.role === 'flag') return;
    this.reassign(man, { ...man.recruit, role: 'flag' }, 'bearer', nations, fallen?.flag);
    if (fallen) fallen.flag = null;
  }
  /** A foot soldier on his way to a cannon that has lost its crew, or already there. */
  joinCrew(recruit: Recruit, nations: Record<Side, Nation[]>) {
    const man = this.figures.get(recruit.id);
    if (!man || man.deadFor !== null || man.recruit.role === 'crew') return;
    if (recruit.role === 'crew') this.reassign(man, recruit, 'crewman', nations);
    else this.begin(man, 'crewman');
  }
  /** Gives a man a new job without moving him. */
  private reassign(man: Figure, recruit: Recruit, part: Part, nations: Record<Side, Nation[]>, flag?: Figure['flag']) {
    this.enlist(recruit, nations, flag, this.dressedAs(man, part));
    const { x, y, z, heading, toX, toZ, toHeading, stride, speed } = man;
    Object.assign(this.figures.get(recruit.id)!, { x, y, z, heading, toX, toZ, toHeading, stride, speed });
  }

  /** The fallen near a new crater sink or rise with the ground. */
  settleAgain(at: { x: number; z: number }, reach: number) {
    for (const f of this.figures.values()) if (f.settled && Math.hypot(f.x - at.x, f.z - at.z) < reach) f.settled = false;
  }

  /** Men on foot duck when a cannonball strikes close by. */
  flinch(x: number, z: number) {
    for (const f of this.figures.values()) {
      if (f.deadFor === null && !f.horse && f.recruit.role !== 'gun' && Math.hypot(f.x - x, f.z - z) < FLINCH.reach) f.ducking = FLINCH.seconds * (0.7 + Math.random() * 0.7);
    }
  }

  report(men: Sighting[]) {
    for (const figure of this.figures.values()) if (figure.deadFor === null && !figure.struck) figure.visible = false;
    for (const [id, atX, atZ, heading, pose, routing, atWill, duty] of men) {
      const f = this.figures.get(id)!, room = f.horse ? horseRoom({ x: atX, z: atZ }, heading) : 0, x = atX + Math.sin(heading) * room, z = atZ + Math.cos(heading) * room;
      if (Number.isNaN(f.x) || Math.hypot(f.x - x, f.z - z) > 8) { f.x = x; f.z = z; f.heading = heading; }
      if ((duty === 7 && f.floor !== null) || (duty === 9 && f.pose === 'door' && f.ducks)) { f.x = x; f.z = z; } // nobody sees how he gets to the door
      Object.assign(f, { toX: x, toZ: z, toHeading: heading, pose: POSES[pose], routing: routing === 1, atWill: atWill === 1, kneeling: duty === 1, covering: duty === 2, step: duty === 3 ? stepAtWall(x, z, heading, f.recruit.height) : 0, leaning: duty === 3 ? bendAtWall(x, z, heading, f.recruit.height) : 0, atDoor: duty >= 7, ducks: duty === 7, floor: duty === 5 ? 1 : duty === 4 || duty === 6 ? 0 : null, unseen: duty === 6, visible: true });
    }
  }

  /** He brings his musket up across his body. Returns where he stands. */
  parry(id: number): Figure | undefined {
    const f = this.figures.get(id);
    if (f) f.parry = PARRY_SECONDS;
    return f;
  }

  kill(id: number, blow: Blow | null): Figure | undefined {
    const figure = this.figures.get(id);
    if (!figure || Number.isNaN(figure.x)) return undefined;
    figure.deadFor = 0;
    if (figure.flag) this.expectBearer(figure);
    figure.fall = startFall(figure, blow, figure.squad.horse !== null);
    if (figure.horse && Math.random() < RUNAWAY.chance) {
      figure.runaway = { x: figure.x, z: figure.z, heading: figure.heading + (Math.random() - 0.5) * 3, speed: figure.speed, seconds: 0, gone: false };
    }
    figure.horseAt = { x: figure.x, z: figure.z };
    figure.visible = true;
    return figure;
  }

  /** Flags are painted when a regiment first brings them. */
  private flagMesh({ design, key }: ReturnType<typeof flagOf>) {
    let made = this.flags.get(key);
    if (!made) {
      this.flags.set(key, made = { mesh: makeFlagMesh(design, 24), used: 0 });
      this.fog.apply(made.mesh.material as THREE.Material); // flags darken in clouds, rain and fog like everything else
      made.mesh.visible = false; // until someone carries it
      this.group.add(made.mesh);
    }
    return made;
  }
  /** Gives a man a place in the picture, and paints it in his colors if someone else had it before. */
  private assign(f: Figure) {
    const { squad, recruit, mix } = f, slot = squad.drawn.length;
    squad.drawn.push(f);
    if (f.slot === slot && squad.painted[slot] === f) return;
    f.slot = slot;
    squad.painted[slot] = f;
    // Slightly different shades, so a rank doesn't look like copies.
    const shade = 0.86 + ((recruit.id * 37) % 23) / 100;
    for (const { mesh } of squad.horse ? [squad, squad.horse] : [squad]) {
      mesh.setColorAt(slot, tint.setRGB(shade, shade * (0.98 + ((recruit.id * 13) % 5) / 100), shade * 0.98));
      mesh.instanceColor!.needsUpdate = true;
    }
    const hair = HAIR_COLORS[(mix >> 5) % HAIR_COLORS.length];
    squad.person.setXYZW(slot, hair.r, hair.g, hair.b, SKIN_TONES[(mix >> 9) % SKIN_TONES.length]);
    squad.person.needsUpdate = true;
  }
  private yielding: { side: Side; seconds: number } | null = null;
  /** This army has given up: one after another, its bearers raise white flags. */
  yield(side: Side) { this.yielding ??= { side, seconds: 0 }; }
  private raiseWhite(f: Figure) {
    f.flag!.mesh.setMatrixAt(f.flag!.slot, NOWHERE);
    const white = this.flagMesh(WHITE_FLAG);
    f.flag = { mesh: white.mesh, slot: white.used++ };
    white.mesh.count = white.used;
    white.mesh.visible = true;
    this.setFlying(f.flag, 1);
  }
  private waves(f: Figure) { return this.yielding !== null && f.deadFor === null && f.flag?.mesh === this.flags.get(WHITE_FLAG.key)?.mesh; }
  private setFlying(flag: NonNullable<Figure['flag']>, amount: number) {
    const attribute = flag.mesh.geometry.getAttribute('flying') as THREE.InstancedBufferAttribute;
    attribute.setX(flag.slot, amount);
    attribute.needsUpdate = true;
  }

  /** Shows a man's weapon going off. */
  fired(id: number) {
    const f = this.figures.get(id);
    if (!f) return;
    if (f.recruit.role === 'gun') f.recoil = 1;
    else f.kick = KICK_SECONDS;
  }

  /** Only men inside `view` are drawn, or everyone if it is null. */
  animate(dt: number, selected: Set<number>, detail: Detail, side: Side | null, view: THREE.Frustum | null) {
    for (const model of this.models()) model.mesh.geometry = model[detail];
    for (const squad of this.squads.values()) squad.drawn = [];
    if (this.making[0]?.steps.next().done) this.making.shift();
    if (this.yielding) {
      this.yielding.seconds += dt;
      const { side: beaten, seconds } = this.yielding, white = this.flags.get(WHITE_FLAG.key)?.mesh;
      for (const f of this.figures.values()) if (f.flag && f.flag.mesh !== white && f.deadFor === null && f.recruit.side === beaten && seconds > 0.4 + (f.recruit.id % 9) * 0.2) this.raiseWhite(f);
    }
    let rings = 0, shaded = 0;
    this.balls.count = this.chests.count = 0;
    this.torches.begin();
    this.guns = [...this.figures.values()].filter((f) => f.recruit.role === 'gun' && f.deadFor === null);
    if (detail === 'near' || detail === 'lowNear') for (const gun of this.guns) this.placeChest(gun);
    this.taken.clear();
    for (const f of this.figures.values()) {
      if (!f.settled) this.move(f, dt);
      const shown = f.visible && !Number.isNaN(f.x) && (!view || inView(view, f));
      if (this.night && f.visible && !f.unseen && carriesTorch(f.recruit) && (f.deadFor ?? 0) < TORCH_DIES) this.torches.burning.push(f);
      if (shown) { this.assign(f); this.place(f); } else f.flag?.mesh.setMatrixAt(f.flag.slot, NOWHERE);
      if (!shown || !f.visible || f.deadFor !== null) continue;
      const mounted = isMounted(f.recruit.type);
      if (shaded < SHADED) {
        turn.setFromAxisAngle(UP, f.heading);
        const big = f.recruit.role === 'gun' ? 1.5 : mounted ? 0.95 : 0.42;
        this.contact.setMatrixAt(shaded++, matrix.compose(position.set(f.x, f.y + 0.05, f.z), turn, scale.set(big, 1, mounted ? big * 1.7 : big)));
      }
      const you = f.recruit.role === 'leader' && f.recruit.side === side && f.recruit.seat === this.seat;
      if ((you || selected.has(f.recruit.id)) && rings < 400) {
        const size = you ? 3 : f.recruit.role === 'gun' ? 2.6 : mounted ? 2 : 0.95;
        matrix.compose(position.set(f.x, f.y + 0.05, f.z), turn.identity(), scale.set(size, 1, size));
        this.rings.setColorAt(rings, you ? (selected.has(f.recruit.id) ? YOU_SELECTED : YOU) : SELECTED);
        this.rings.setMatrixAt(rings++, matrix);
      }
    }
    for (const squad of this.squads.values()) {
      squad.mesh.count = squad.drawn.length;
      squad.glances.needsUpdate = true;
      if (squad.horse) squad.horse.mesh.count = squad.drawn.length;
      if (squad.wheels) squad.wheels.mesh.count = squad.drawn.length * WHEELS.length;
    }
    this.torches.end();
    this.balls.instanceMatrix.needsUpdate = this.chests.instanceMatrix.needsUpdate = true;
    this.rings.count = rings;
    this.rings.instanceMatrix.needsUpdate = true;
    if (this.rings.instanceColor) this.rings.instanceColor.needsUpdate = true;
    this.contact.count = shaded;
    this.contact.instanceMatrix.needsUpdate = true;
    for (const { mesh } of this.models()) {
      mesh.visible = mesh.count > 0;
      if (!mesh.count) continue; // another nation's
      mesh.instanceMatrix.needsUpdate = true;
      if (mesh.morphTexture) mesh.morphTexture.needsUpdate = true;
    }
    for (const { mesh } of this.flags.values()) mesh.instanceMatrix.needsUpdate = true;
  }

  private move(f: Figure, dt: number) {
    const waves = this.waves(f);
    if (f.deadFor !== null) {
      f.deadFor += dt;
      const done = f.squad.horse ? HORSE_FALL_SECONDS + HORSE_LIES_SECONDS + HORSE_SINKS_SECONDS : 0;
      if (f.runaway) bolt(f.runaway, dt);
      if (f.deadFor > Math.max(done, SETTLE_SECONDS) + 0.4 && (!f.runaway || f.runaway.gone)) f.settled = true;
      if (f.fall && f.deadFor < SETTLE_SECONDS) for (let step = 0; step < 3; step++) tumble(f, f.fall, dt / 3);
    } else {
      if (this.victor && f.recruit.side !== this.victor && f.recruit.role !== 'gun' && !(f.flag && this.yielding)) runHome(f, dt); // whoever is to wave a white flag stays where he is
      const blend = f.floor === null ? 1 - Math.exp(-dt * 9) : 1; // nobody sees how a man gets from one window to the next
      const dx = (f.toX - f.x) * blend, dz = (f.toZ - f.z) * blend;
      f.x += dx;
      f.z += dz;
      f.rolled += dx * Math.sin(f.heading) + dz * Math.cos(f.heading);
      f.speed = f.floor === null ? f.speed + ((dt > 0 ? Math.hypot(dx, dz) / dt : 0) - f.speed) * Math.min(1, dt * 8) : 0;
      f.stride += (f.speed * dt * 4.3 * walkOf(f.recruit).cadence) / f.recruit.height;
      const off = f.toHeading - f.heading;
      f.heading += Math.atan2(Math.sin(off), Math.cos(off)) * (f.horse ? 1 - Math.exp(-dt * 4.5) : blend); // a horse needs a moment to come round
    }
    f.y = f.deadFor !== null || (f.floor === null && !f.atDoor) ? groundHeight(f.x, f.z) : floorHeight(f, f.floor ?? 0);
    if (f.horse && f.deadFor === null) {
      // A horse stands on four legs, so it bridges small holes, rides smoothly through larger ones, and at a gallop leaps over them.
      const { horse } = f, fx = Math.sin(f.heading) * 0.9, fz = Math.cos(f.heading) * 0.9, here = dentAt(f.x, f.z);
      const under = (dentAt(f.x + fx, f.z + fz) + dentAt(f.x - fx, f.z - fz)) / 2, dent = f.speed > LEAP.speed && here > 0.1 ? -LEAP.height * Math.min(1, here / 0.4) : under;
      horse.dent += (dent - horse.dent) * (1 - Math.exp(-dt * 7));
      horse.lean += (Math.atan2(groundHeight(f.x - fx, f.z - fz) - groundHeight(f.x + fx, f.z + fz), 1.8) - horse.lean) * (1 - Math.exp(-dt * 8));
      f.y += here - horse.dent;
    }
    const cheers = f.deadFor === null && f.recruit.side === this.victor && f.recruit.type !== 'band' && f.recruit.role !== 'gun';
    const waved = waves ? wavedPole(f.recruit.id) : null;
    const cheer = cheers ? Math.sin(wind.time.value * 6.5 + f.recruit.id * 1.9) : 0; // each man in his own time
    if (cheers && !f.horse) f.y += Math.max(0, cheer) * 0.14;
    f.recoil *= Math.exp(-dt * 2.6);
    if (f.recruit.role === 'crew') f.grip = HANDS_ON_GUN[f.pose] ? f.grip + (1 - f.grip) * (1 - Math.exp(-dt * 7)) : 0;
    this.carryBall(f, dt);
    f.kick = Math.max(0, f.kick - dt);
    f.parry = Math.max(0, f.parry - dt);
    f.ducking = Math.max(0, f.ducking - dt);
    f.bow += ((f.pose === 'stumble' ? TRIPPED_BOW : f.ducks ? DUCKS : f.ducking > 0 ? FLINCH.bow : loadingBow(f)) - f.bow) * (1 - Math.exp(-dt * 11));
    if (f.recruit.role === 'gun') {
      f.lifted += ((f.speed > 0.4 ? 1 : 0) - f.lifted) * (1 - Math.exp(-dt * 5));
      const sin = Math.sin(f.heading), cos = Math.cos(f.heading), { ahead, side } = GUN_STANDS, height = (x: number, z: number) => groundHeight(f.x + cos * x + sin * z, f.z - sin * x + cos * z), settles = 1 - Math.exp(-dt * 6);
      f.slope.pitch += (tilt(height(0, -ahead) - height(0, ahead), ahead * 2) - f.slope.pitch) * settles;
      f.slope.roll += (tilt(height(side, 0) - height(-side, 0), side * 2) - f.slope.roll) * settles;
    }

    this.idle(f, dt);
    if (f.horse) {
      if (f.deadFor === null) { ride(f.horse.motion, f.horse.weights, f.speed, dt, wind.time.value, f.recruit.id); if (f.fence !== null) leap(f.horse.motion, f.horse.weights, f.fence / JUMP.from, LEAP_OVER); }
      else if (f.runaway) ride(f.horse.motion, f.horse.weights, f.runaway.speed, dt, wind.time.value, f.recruit.id);
      else if (!f.settled) collapse(f.horse.weights, f.recruit.id, 1 - Math.exp(-dt * 5));
    }
    if (f.flag && f.deadFor === null) this.turnFlag(f, dt);
    const moving = f.deadFor === null && !f.horse ? Math.min(1, f.speed / 1.1) : 0;
    const gait = walkOf(f.recruit), step = Math.sin(f.stride), swing = Math.sign(step) * Math.abs(step) ** gait.swing * gait.reach * moving;
    // He holds his aim for a moment after firing, while the kick passes, before he starts to reload.
    f.loading = f.pose === 'reload' && f.kick === 0 ? f.loading + dt : 0;
    const wanted = f.parry > 0 && f.pose !== 'strike' && !f.kneeling ? READY : f.pose === 'load' && f.recruit.type === 'mortars' ? POUR : f.recruit.role === 'crew' && f.pose === 'charge' ? MARCH : CREW_WORK[f.pose] ?? (f.kneeling && (f.kick > 0 || f.pose === 'aim') ? KNEEL_AIM : f.kneeling && AT_REST.includes(f.pose) ? KNEEL : f.covering && AT_REST.includes(f.pose) ? AIM
      : f.kick > 0 ? AIM : f.pose === 'empty' ? READY : f.pose === 'reload' ? loadingStep(f) : poseSlot(f.pose as FigurePose));
    const musketeer = isMusketeer(f.recruit.type) && !f.flag, pose = musketeer && f.kick === 0 ? byWayOfReady(f, wanted) : f.recruit.role === 'crew' ? byWayOfChest(f, wanted) : wanted;
    const ramming = pose !== RAM_UP ? 0 : f.pose === 'wait' ? 1 : rodUp(f); // 1 with the rod drawn up
    const kicked = f.deadFor === null && f.kick > 0 ? Math.sin(Math.min(1, (KICK_SECONDS - f.kick) / 0.1) * Math.PI / 2) * (f.kick / KICK_SECONDS) : 0;
    // At a wall he bends his knees until his musket lies on top of it.
    const low = !f.leaning || f.deadFor !== null || f.speed > 0.4 ? 0 : f.leaning * (LEAN[pose] ?? 0), lowered = pose === AIM ? KNEEL_AIM : KNEEL;
    const crouch = f.ducking > 0 && musketeer && (pose === READY || pose === AIM) && f.speed < 0.4 ? FLINCH.crouch : 0;
    const blend = f.floor === null ? 1 - Math.exp(-dt * (musketeer ? 14 : 9)) : 1, works = f.pose === 'dig' || f.pose === 'chop', blow = works ? digBlow(f) : 0;
    for (let i = 0; i < BLENDED; i++) {
      if (f.fall) {
        // Limbs flail on the way down, then come to rest in his own mixture of poses.
        const which = DEATHS.indexOf(i), t = f.deadFor!;
        const flail = which < 0 ? 0 : Math.sin(t * (9 + which * 2.3) + f.fall.flail * (which + 1)) * 0.4 * Math.exp(-t * 2.4);
        const goal = which < 0 ? 0 : Math.max(0, f.fall.limbs[which] + flail);
        f.weights[i] += (goal - f.weights[i]) * (1 - Math.exp(-dt * 7));
      } else if (i === READY && f.recruit.type === 'band' && !f.routing) {
        // Drumsticks fly and the horns sway while the band plays.
        const pace = f.recruit.role === 'drummer' ? 13 : 2.2;
        f.weights[i] = 0.5 + 0.5 * Math.sin(wind.time.value * pace + (f.recruit.role === 'drummer' ? 0 : f.recruit.id));
      } else if (cheers) f.weights[i] += ((i === CHEER ? 0.6 + 0.4 * cheer : 0) - f.weights[i]) * blend;
      else if (works && f.deadFor === null && moving < 0.3) f.weights[i] = i === (f.pose === 'chop' ? RAM_UP : READY) ? 1 - blow : i === (f.pose === 'chop' ? RAM_DOWN : STRIKE) ? blow : f.weights[i] * (1 - blend);
      else if (waved && (i === READY || i === AIM || i === POUR || i === KICK)) f.weights[i] += (Math.max(0, i === READY ? waved.sideways : i === AIM ? -waved.sideways : i === POUR ? waved.forward : -waved.forward) - f.weights[i]) * blend;
      else if (i === LEFT) f.weights[i] = Math.max(0, swing);
      else if (i === RIGHT) f.weights[i] = Math.max(0, -swing);
      else if (f.kick > 0 && f.deadFor === null && !f.kneeling) f.weights[i] = i === KICK ? kicked * (1 - low) : i === AIM ? (1 - kicked) * (1 - low) : low && i === KNEEL_AIM ? low : 0;
      else {
        const goal = pose === RAM_UP ? (i === RAM_UP ? ramming : i === RAM_DOWN ? 1 - ramming : 0) : i === pose ? 1 - low : low && i === lowered ? low : f.flag ? tiltOf(f.recruit.id, i) : 0;
        f.weights[i] += (goal * (1 - crouch) + (i === KNEEL ? crouch : 0) - f.weights[i]) * (pose === RAM_UP ? 1 - Math.exp(-dt * 18) : blend);
      }
    }
  }

  private gunBeside(f: Figure): Figure | null {
    let best: Figure | null = null, nearest = 3;
    for (const gun of this.guns) {
      const d = Math.hypot(gun.x - f.x, gun.z - f.z);
      if (d < nearest) { best = gun; nearest = d; }
    }
    return best;
  }
  private guns: Figure[] = [];

  private place(f: Figure) {
    const { mesh, horse } = f.squad;
    const size = f.recruit.height;
    turn.setFromAxisAngle(UP, f.heading);
    position.set(f.x, f.y, f.z);
    if (f.weights[STRIKE] > 0.01 && f.deadFor === null && f.pose !== 'dig' && f.pose !== 'chop' && !f.horse) {
      const lunge = f.weights[STRIKE] * LUNGE;
      position.x += Math.sin(f.heading) * lunge; position.z += Math.cos(f.heading) * lunge;
    }
    if (f.recruit.role === 'gun') turn.copy(gunTurn(f));
    if (f.grip > 0.01 && f.deadFor === null) this.holdOntoGun(f);
    const raised = f.leaning || f.step ? f.step * (f.weights[AIM] + f.weights[READY] * 0.7) : 0;
    position.y += Math.min(raised, STEP.up);
    let fallen = 0;
    if (f.deadFor === null) {
      const moving = Math.min(1, f.speed / 1.5);
      position.y += f.horse ? f.horse.motion.rise : Math.abs(Math.cos(f.stride)) * moving * walkOf(f.recruit).bob;
      // A man leans into a run. A horse rocks with the gallop and tilts with the slope.
      const pitch = f.horse ? f.horse.motion.pitch + f.horse.lean : f.recruit.role === 'gun' ? f.lifted * TRAIL_UP : f.speed * 0.012 + f.bow + walkOf(f.recruit).lean * moving - Math.max(0, raised - STEP.up) / STEP.reach + (f.pose === 'dig' ? f.weights[STRIKE] * slopeAhead(f) : 0);
      turn.multiply(tip.setFromAxisAngle(SIDEWAYS, pitch));
      if (!f.horse && f.recruit.role !== 'gun') turn.multiply(tip.setFromAxisAngle(FORWARD, Math.sin(f.stride) * walkOf(f.recruit).rock * moving)); // his weight goes from one leg to the other
      scale.setScalar(size);
      if (f.idle > 0 && !f.horse && !f.flag) { // he breathes, and shifts his weight from one leg to the other
        const t = wind.time.value + f.recruit.id * 2.3, calm = Math.min(1, f.idle / IDLE.after);
        scale.y *= 1 + IDLE.breath * calm * Math.sin(t * 1.6);
        turn.multiply(tip.setFromAxisAngle(FORWARD, IDLE.sway * calm * Math.sin(t * 0.4)));
      }
      matrix.compose(position, turn, scale);
      if (f.squad.wheels) this.placeWheels(f, f.squad.wheels);
      if (horse) {
        horse.mesh.setMatrixAt(f.slot, matrix);
        matrix.multiply(IN_SADDLE);
        // The rider leans into his blow, and the horse stays where it is.
        if (f.weights[STRIKE] > 0.01) matrix.multiply(leaning.makeRotationX(f.weights[STRIKE] * (f.recruit.type === 'lancers' ? INTO_BLOW.lance : INTO_BLOW.saber)).premultiply(SEAT).multiply(FROM_SEAT));
      }
    } else {
      if (horse && f.runaway) this.placeRunaway(f, f.runaway, horse, size);
      else if (horse) this.placeFallenHorse(f, horse, size);
      const fall = f.fall!;
      fallen = Math.min(1, fall.tilt / (Math.PI / 2));
      turn.setFromAxisAngle(toppling.set(fall.z, 0, -fall.x), fall.tilt).multiply(tip.setFromAxisAngle(UP, f.heading + fall.roll));
      position.set(f.x, f.y + fall.lift + 0.16 * fallen, f.z);
      matrix.compose(position, turn, scale.setScalar(size));
    }
    if (f.unseen || (f.floor !== null && f.deadFor !== null)) matrix.scale(scale.setScalar(0)); // or something of him would stick out through a wall
    if (f.ball) this.holdBall(f, f.ball);
    mesh.setMatrixAt(f.slot, matrix);
    f.squad.glances.setX(f.slot, f.pose === 'chop' && f.deadFor === null ? CHOPS : f.glance);
    if (f.recruit.role === 'gun') { slid[0] = f.recoil; setPose(mesh, f.slot, slid); } else setPose(mesh, f.slot, f.weights);
    if (horse) setPose(horse.mesh, f.slot, f.horse!.weights);
    if (f.flag) this.placeFlag(f, f.flag, size, fallen);
    if (this.night && carriesTorch(f.recruit)) this.torches.place(matrix, f.recruit.id, packOf(f), (f.deadFor ?? 0) < TORCH_DIES);
  }

  /** A man with nothing to do turns his head now and then, each in his own time. */
  /** Keeps track of the ball in a gunner's hands. */
  private carryBall(f: Figure, dt: number) {
    const busy = f.pose === 'fetch' || f.pose === 'carry' || f.pose === 'load';
    if (f.deadFor !== null) { f.ball = null; return; }
    if (busy && !f.ball && !f.emptyHanded && (f.pose !== 'fetch' || f.weights[AIM] > 0.9)) { f.ball = { held: 0, atGun: 0, rolls: 0, from: new THREE.Vector3() }; f.emptyHanded = true; }
    if (!busy) f.emptyHanded = false;
    if (!f.ball) return;
    f.ball.held += dt;
    if (f.pose === 'load') f.ball.atGun += dt;
    if (f.ball.rolls || f.ball.atGun > HOLDS_AT_GUN || !busy) f.ball.rolls += Math.max(dt, 0.0001);
  }
  private idle(f: Figure, dt: number) {
    const { id, role, type } = f.recruit, resting = !this.stiff && f.deadFor === null && f.speed < 0.2 && f.pose === 'march' && !f.kneeling && !f.covering && !this.victor && role !== 'gun' && type !== 'band';
    f.idle = resting ? f.idle + dt : 0;
    const look = Math.floor((wind.time.value + id * 1.7) / (4 + (id % 5))), chance = Math.abs(Math.sin(look * 12.9898 + id * 78.233) * 43758.5453) % 1;
    const goal = f.idle > IDLE.after && chance < IDLE.often ? (chance / IDLE.often - 0.5) * 2 * IDLE.look : 0;
    f.glance += (goal - f.glance) * (1 - Math.exp(-dt * 2.5));
  }
  /** Puts a crewman exactly where his hands meet the gun as it is drawn right now, also while it rolls. */
  private holdOntoGun(f: Figure) {
    const gun = this.gunBeside(f), task = HANDS_ON_GUN[f.pose];
    if (!gun || !task) return;
    const sin = Math.sin(gun.heading), cos = Math.cos(gun.heading), beside = (f.x - gun.x) * cos - (f.z - gun.z) * sin;
    const work = GUN_WORK.filter((w) => w.task === task && (w.mortar === undefined || w.mortar === (gun.recruit.type === 'mortars'))).reduce((a, b) => (Math.abs(b.place[0] - beside) < Math.abs(a.place[0] - beside) ? b : a));
    const [side, ahead] = work.place;
    // He stands on the same slope as the gun, so his hands find it wherever it is.
    position.lerp(onGun(gun, side, 0, ahead, atGun), f.grip);
    turn.slerp(gunTurn(gun).multiply(tip.setFromAxisAngle(UP, work.turn)), f.grip);
  }

  /** Moves the ball he is loading: up from the pile, along in his hands, and then out of them down the barrel. */
  private holdBall(f: Figure, ball: Ball) {
    const gun = this.gunBeside(f);
    if (!gun) { f.ball = null; return; }
    this.taken.add(gun);
    if (!ball.rolls) {
      const w = [f.weights[AIM], f.weights[KNEEL], f.weights[KNEEL_AIM], f.weights[POUR]], total = w.reduce((sum, weight) => sum + weight, 0) || 1;
      ballAt.set(0, 0, 0);
      [BALL.inChest, BALL.carried, BALL.atMuzzle, BALL.overMortar].forEach((at, i) => ballAt.addScaledVector(inHands.fromArray(at), w[i] / total));
      ballAt.applyMatrix4(matrix);
      ball.from.copy(ballAt);
    } else {
      // Into the mouth of the barrel and on down it.
      const mortar = gun.recruit.type === 'mortars', t = ball.rolls / ROLLS_IN, [mouth, deep] = (mortar ? INTO_MORTAR : INTO_CANNON).map(([y, ahead]) => onGun(gun, 0, y, ahead, new THREE.Vector3()));
      if (t < 0.4) ballAt.lerpVectors(ball.from, mouth, THREE.MathUtils.smoothstep(t, 0, 0.4)); else ballAt.lerpVectors(mouth, deep, Math.min(1, (t - 0.4) / 0.6));
      if (t >= 1) { f.ball = null; return; }
    }
    this.putBall(ballAt);
  }
  private putBall(at: THREE.Vector3) { if (this.balls.count < MOST_BALLS) this.balls.setMatrixAt(this.balls.count++, ballMatrix.makeTranslation(at)); }
  /** An open chest of cannonballs beside every gun that stands still. One ball lies on top, unless a gunner has just taken it. */
  private placeChest(gun: Figure) {
    if (gun.speed > 0.15 || !gun.visible || Number.isNaN(gun.x)) return;
    const at = (side: number, ahead: number, up: number) => onGun(gun, CHEST.side + side, up, CHEST.ahead + ahead, ballAt);
    if (this.chests.count < this.chests.instanceMatrix.count) this.chests.setMatrixAt(this.chests.count++, ballMatrix.compose(at(0, 0, 0), gunTurn(gun), ONE));
    for (const side of [-0.16, 0, 0.16]) for (const ahead of [-0.08, 0.08]) this.putBall(at(side, ahead, CHEST.high - 0.045));
    if (!this.taken.has(gun)) this.putBall(at(0, 0, BALL.inChest[1]));
  }
  private readonly taken = new Set<Figure>(); // guns whose next ball is on its way

  /** Wheels turn as far as the gun rolls. */
  private placeWheels(f: Figure, wheels: Model) {
    tip.setFromAxisAngle(SIDEWAYS, f.rolled / WHEEL_RADIUS);
    WHEELS.forEach((at, i) => {
      wheels.mesh.setMatrixAt(f.slot * WHEELS.length + i, wheelMatrix.compose(wheelAt.fromArray(at), tip, ONE).premultiply(matrix));
    });
  }

  private placeRunaway(f: Figure, { x, z, heading, gone }: Runaway, horse: Model, size: number) {
    const { rise, pitch } = f.horse!.motion;
    turn.setFromAxisAngle(UP, heading).multiply(tip.setFromAxisAngle(SIDEWAYS, pitch));
    horse.mesh.setMatrixAt(f.slot, horseMatrix.compose(position.set(x, groundHeight(x, z) + rise, z), turn, scale.setScalar(gone ? 0 : size)));
  }

  /** The horse goes down on its side, lies a moment, then sinks slowly out of sight. */
  private placeFallenHorse(f: Figure, horse: Model, size: number) {
    const t = Math.min(1, f.deadFor! / HORSE_FALL_SECONDS);
    const sunk = THREE.MathUtils.clamp((f.deadFor! - HORSE_FALL_SECONDS - HORSE_LIES_SECONDS) / HORSE_SINKS_SECONDS, 0, 1);
    turn.setFromAxisAngle(UP, f.heading).multiply(tip.setFromAxisAngle(FORWARD, 1.45 * t * t * f.fall!.side));
    const { x, z } = f.horseAt!;
    position.set(x, groundHeight(x, z) + 0.3 * t * t - sunk * 1.6, z);
    horse.mesh.setMatrixAt(f.slot, horseMatrix.compose(position, turn, scale.setScalar(sunk < 1 ? size : 0)));
  }

  /** A flag hangs downwind at rest and streams out behind its bearer when he moves. */
  private turnFlag(f: Figure, dt: number) {
    const moving = Math.min(1, f.speed / 1.6);
    const waves = this.waves(f), swept = waves ? wavedPole(f.recruit.id).speed * WAVING.trails : 0;
    const x = wind.direction.value.x * (1 - moving) - Math.sin(f.heading) * moving * 1.2 - Math.cos(f.heading) * swept;
    const z = wind.direction.value.y * (1 - moving) - Math.cos(f.heading) * moving * 1.2 + Math.sin(f.heading) * swept;
    const goal = Math.atan2(-z, x);
    if (Number.isNaN(f.flagTurn)) f.flagTurn = goal;
    const off = goal - f.flagTurn;
    f.flagTurn += Math.atan2(Math.sin(off), Math.cos(off)) * (1 - Math.exp(-dt * (waves ? 7 : 3)));
  }

  private placeFlag(f: Figure, flag: NonNullable<Figure['flag']>, size: number, fallen: number) {
    // The cloth follows its pole, which each bearer holds at a slightly different angle.
    const sideways = (f.weights[READY] - f.weights[AIM]) * FLAG_TILT, forward = (f.weights[POUR] - f.weights[KICK]) * FLAG_TILT;
    position.fromArray(FLAG_TOP);
    position.x += sideways * FLAG_HEIGHT;
    position.z += forward * FLAG_HEIGHT;
    position.applyMatrix4(matrix);
    turn.setFromAxisAngle(UP, f.flagTurn);
    if (!fallen) turn.premultiply(tip.setFromUnitVectors(UP, toppling.set(sideways, 1, forward).normalize().applyAxisAngle(UP, f.heading)));
    if (fallen > 0) {
      turn.multiply(tip.setFromAxisAngle(SIDEWAYS, (-Math.PI / 2) * fallen));
      position.y = Math.max(position.y, groundHeight(position.x, position.z) + 0.1);
      this.setFlying(flag, 1 - fallen);
    }
    flag.mesh.setMatrixAt(flag.slot, flagMatrix.compose(position, turn, scale.setScalar(size)));
  }
}

/** His pack moves with the same mixture of poses as he does. */
const PACK_IN = FIGURE_POSES.slice(1).map(packIn);
function packOf({ weights }: Figure) {
  const sum = { lean: 0, twist: 0, drop: 0 };
  PACK_IN.forEach(({ lean, twist, drop }, i) => { sum.lean += lean * weights[i]; sum.twist += twist * weights[i]; sum.drop += drop * weights[i]; });
  return sum;
}
const sphere = new THREE.Sphere(), tint = new THREE.Color();
/** Whether any of him, his horse or his shadow could be on screen. */
function inView(view: THREE.Frustum, f: Figure): boolean {
  const at = f.runaway && !f.runaway.gone ? f.runaway : f;
  return [f, at].some(({ x, z }) => view.intersectsSphere(sphere.set(position.set(x, f.y + 1.5, z), f.flag ? 6.5 : 5.5)));
}
const ballAt = new THREE.Vector3(), inHands = new THREE.Vector3(), ballMatrix = new THREE.Matrix4();
const slid = new Float32Array(1);
function setPose(mesh: THREE.InstancedMesh, slot: number, pose: Float32Array) {
  if (!mesh.morphTexture) return;
  const weights = mesh.morphTexture.source.data.data as unknown as Float32Array;
  const at = (pose.length + 1) * slot;
  let total = 0;
  for (let i = 0; i < pose.length; i++) { weights[at + 1 + i] = pose[i]; total += pose[i]; }
  weights[at] = 1 - total;
}
const SELECTED = new THREE.Color(0xa5dc86), YOU = new THREE.Color(0xe8b23c), YOU_SELECTED = new THREE.Color(0xfff0a8);
function contactMaterial() {
  return new THREE.ShaderMaterial({
    transparent: true, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -2,
    vertexShader: 'varying vec2 vAt; void main() { vAt = position.xz; gl_Position = projectionMatrix * modelViewMatrix * instanceMatrix * vec4(position, 1.0); }',
    fragmentShader: 'varying vec2 vAt; void main() { gl_FragColor = vec4(0.04, 0.05, 0.08, 0.42 * smoothstep(1.0, 0.1, length(vAt))); }',
  });
}
const UP = new THREE.Vector3(0, 1, 0), SIDEWAYS = new THREE.Vector3(1, 0, 0), FORWARD = new THREE.Vector3(0, 0, 1);
const NOWHERE = new THREE.Matrix4().makeScale(0, 0, 0);
const matrix = new THREE.Matrix4(), flagMatrix = new THREE.Matrix4(), horseMatrix = new THREE.Matrix4();
const wheelMatrix = new THREE.Matrix4(), wheelAt = new THREE.Vector3(), ONE = new THREE.Vector3(1, 1, 1);
const IN_SADDLE = new THREE.Matrix4().makeTranslation(0, SADDLE, 0), leaning = new THREE.Matrix4();
const SEAT = new THREE.Matrix4().makeTranslation(0, 0.9, 0), FROM_SEAT = SEAT.clone().invert(); // where a rider bends at the hips
const position = new THREE.Vector3(), scale = new THREE.Vector3();
const toppling = new THREE.Vector3();
const turn = new THREE.Quaternion(), tip = new THREE.Quaternion();
