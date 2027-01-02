// The battles behind the menus, and pictures of their first moments in public/title. Each one is a real little battle, fought in slow motion while the camera drifts through it.
import { SLOW_MOTION, type Field, type ScenicShot } from './field';
import type { Formation } from './formation';
import type { MapId } from './battlefields';
import { poseOf, POSES, type Nation } from './protocol';
import { TICK, addRegiment, giveOrder, emptyBattle, isRouting, dutyOf, step, type Battle, type Events, type Side, type Soldier, type UnitType } from './sim';

type Plan = 'hold' | 'fire' | 'charge';
interface Scene { map: MapId; nations: Record<Side, Nation[]>; warmUp: number; cast: [Side, UnitType, number, number, Formation, Plan][]; shot: ScenicShot }

const SCENES: Scene[] = [
  { // Two lines trade volleys across a hilltop at dawn
    map: 'forest', nations: { west: ['france'], east: ['austria'] }, warmUp: 4,
    cast: [
      ['west', 'infantry', -10, -13, 'line', 'fire'], ['west', 'infantry', -10, 13, 'line', 'fire'], ['west', 'general', -21, 2, 'line', 'hold'],
      ['east', 'infantry', 9, -13, 'line', 'fire'], ['east', 'infantry', 9, 13, 'line', 'fire'],
    ],
    shot: { sky: 'dawn', from: { x: -9, z: -9 }, to: { x: -5, z: 6 }, zoom: [10, 14], turn: [-2.0, -2.7], level: [0.12, 0.2] },
  },
  { // French horsemen break against a British square, under a storm
    map: 'forest', nations: { west: ['france'], east: ['britain'] }, warmUp: 1.5,
    cast: [
      ['east', 'infantry', 20, 14, 'square', 'fire'], ['east', 'infantry', 34, 26, 'square', 'fire'],
      ['west', 'sabers', -4, 6, 'line', 'charge'], ['west', 'lancers', -8, 20, 'line', 'charge'], ['west', 'sabers', -16, 13, 'line', 'charge'],
    ],
    shot: { sky: 'storm', from: { x: 17, z: 15 }, to: { x: 13, z: 13 }, zoom: [18, 13], turn: [1.5, 0.5], level: [0.3, 0.16] },
  },
  { // Russian bayonets in the snow, 1812
    map: 'snow', nations: { west: ['france'], east: ['russia'] }, warmUp: 2,
    cast: [
      ['west', 'infantry', -10, 13, 'column', 'charge'], ['west', 'infantry', -10, 29, 'column', 'charge'], ['west', 'mercenaries', -15, 21, 'line', 'charge'],
      ['east', 'infantry', 9, 12, 'line', 'charge'], ['east', 'infantry', 9, 31, 'line', 'charge'], ['east', 'lancers', 22, 21, 'line', 'charge'],
    ],
    shot: { sky: 'dusk', from: { x: -1, z: 14 }, to: { x: 1, z: 26 }, zoom: [15, 10], turn: [0.3, 1.1], level: [0.26, 0.13] },
  },
  { // A Prussian battery fires on an advance
    map: 'forest', nations: { west: ['prussia'], east: ['france'] }, warmUp: 3,
    cast: [
      ['west', 'artillery', -24, 14, 'line', 'fire'], ['west', 'artillery', -24, 1, 'line', 'fire'], ['west', 'infantry', -28, -16, 'line', 'fire'], ['west', 'general', -35, 8, 'line', 'hold'],
      ['east', 'infantry', 8, 12, 'column', 'charge'], ['east', 'infantry', 10, 2, 'column', 'charge'], ['east', 'infantry', 8, -9, 'column', 'charge'],
    ],
    shot: { sky: 'dawn', from: { x: -23, z: 16 }, to: { x: -21, z: 3 }, zoom: [9, 13], turn: [-1.0, -1.9], level: [0.1, 0.22] },
  },
  { // Cavalry against cavalry on the frozen lake
    map: 'lake', nations: { west: ['austria'], east: ['russia'] }, warmUp: 1.2,
    cast: [
      ['west', 'lancers', -13, -8, 'line', 'charge'], ['west', 'sabers', -13, 10, 'line', 'charge'], ['west', 'sabers', -26, 0, 'line', 'charge'],
      ['east', 'sabers', 13, -9, 'line', 'charge'], ['east', 'lancers', 13, 9, 'line', 'charge'], ['east', 'sabers', 26, 2, 'line', 'charge'],
    ],
    shot: { sky: 'storm', from: { x: 1, z: 7 }, to: { x: -1, z: -5 }, zoom: [15, 11], turn: [0.2, -0.9], level: [0.24, 0.12] },
  },
];
const SCENE_SECONDS = 55, FADE_SECONDS = 1.8;
const SCENE_COUNT = SCENES.length;
/** The page itself picks the first scene, so its picture can show before the game has loaded. */
const firstScene = Number(document.documentElement.dataset.scene);
export const FIRST_MAP = SCENES[firstScene].map;
const ORDERS_EVERY = 3; // seconds of battle between fresh orders, so nobody stands idle

export class TitleShow {
  private battle: Battle | null = null;
  private which = firstScene;
  private loading = 0; // counts attempts, so an abandoned one can tell
  private seconds = 0;
  private owed = 0; // battle time not yet played
  private introduced = false;
  private nextOrders = 0;

  constructor(private readonly field: Field, private readonly canvas: HTMLElement, private readonly picture: HTMLImageElement) {}

  /** Shows a still picture of the scene until its battle is ready to take over from it. */
  async begin() {
    const attempt = ++this.loading, scene = SCENES[this.which];
    this.battle = null;
    this.showPicture(this.which);
    this.canvas.style.opacity = '0';
    this.sculptCast(scene);
    // Between figures the page gets a moment, so the menu stays responsive.
    while (this.field.sculptOne()) await new Promise((resume) => setTimeout(resume));
    if (attempt !== this.loading) return;
    this.raiseCurtain(scene);
  }
  private raiseCurtain(scene: Scene) {
    const battle = emptyBattle(1805 + this.which, scene.map);
    this.battle = battle;
    this.seconds = this.owed = this.nextOrders = 0;
    this.introduced = false;
    for (const [side, type, x, z, formation] of scene.cast) addRegiment(battle, side, type, x, z, undefined, formation);
    step(battle, TICK); // so they catch sight of each other
    this.field.clear();
    this.field.setMap(scene.map);
    this.field.setScenic(scene.shot);
    // Fight for a moment behind the curtain, so there is smoke in the air when it rises.
    for (let t = 0; t < scene.warmUp; t += TICK) { this.fight(scene); this.field.catchUp(TICK); }
    this.canvas.style.opacity = '0';
    this.sculptCast(SCENES[(this.which + 1) % SCENE_COUNT]); // a little at a time, while this one plays
  }
  private showPicture(which: number) {
    const url = `/title/${which}.jpg`;
    if (!this.picture.src.endsWith(url)) this.picture.src = url;
  }
  private sculptCast(scene: Scene) {
    for (const [side, type] of scene.cast) this.field.prepare(scene.nations[side][0], [type]);
  }

  end() {
    this.loading++;
    this.battle = null;
    this.field.setScenic(null);
    this.canvas.style.opacity = '1';
  }

  /** Call every frame while the menus are open. */
  play(dt: number) {
    if (!this.battle) return;
    dt = Math.min(dt, 0.1);
    this.seconds += dt;
    if (this.seconds > SCENE_SECONDS) { this.which = (this.which + 1) % SCENE_COUNT; return void this.begin(); }
    if (this.seconds > SCENE_SECONDS / 2) this.showPicture((this.which + 1) % SCENE_COUNT); // hidden behind the battle until it fades
    this.canvas.style.opacity = String(Math.max(0, Math.min(1, this.seconds / FADE_SECONDS, (SCENE_SECONDS - this.seconds) / FADE_SECONDS)));
    this.field.scenicProgress = this.seconds / SCENE_SECONDS;
    for (this.owed += dt * SLOW_MOTION; this.owed >= TICK; this.owed -= TICK) this.fight(SCENES[this.which]);
  }

  private fight(scene: Scene) {
    const battle = this.battle!;
    if (battle.time >= this.nextOrders) {
      this.nextOrders = battle.time + ORDERS_EVERY;
      this.giveOrders(battle, scene);
    }
    this.show(battle, scene, step(battle, TICK));
  }

  private giveOrders(battle: Battle, scene: Scene) {
    scene.cast.forEach(([side, , , , , plan], i) => {
      const men = battle.soldiers.filter((s) => s.regiment === i + 1);
      const ids = (test: (s: Soldier) => boolean) => men.filter(test).map((s) => s.id);
      if (plan === 'fire') giveOrder(battle, side, ids(() => true), { kind: 'atWill', on: true });
      if (plan === 'charge') giveOrder(battle, side, ids((s) => s.chase === null), { kind: 'charge' });
    });
  }

  private show(battle: Battle, scene: Scene, events: Events) {
    this.field.show({
      recruits: this.introduced ? [] : battle.soldiers.map(({ id, side, type, role, regiment, seat, banner, height }) => ({ id, side, type, role, regiment, seat, banner, height })),
      commands: [0],
      men: battle.soldiers.map((s) => [s.id, s.x, s.z, s.heading + s.glance, POSES.indexOf(poseOf(s)), isRouting(battle, s) ? 1 : 0, 0, dutyOf(battle, s)]),
      ...events, kills: [], crews: [], wind: battle.wind.bearing, draw: { offer: null, ready: false, agreed: false }, surrendered: null, countdown: 0, time: battle.time, storm: 0, health: 1, morale: 1, works: [], chopped: [], doors: [], legions: [], casualties: { yours: 0, theirs: null }, reserves: 0, winner: 'west', reason: '',
    }, 'west', scene.nations);
    this.introduced = true;
  }
}
