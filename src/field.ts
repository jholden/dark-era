// The battlefield on screen: camera, light, and finding who is under the mouse.
import * as THREE from 'three';
import { RoomEnvironment } from 'three/examples/jsm/environments/RoomEnvironment.js';
import { Army, type Blow, type Detail, type Figure, onGun } from './army';
import { blow, turnWind } from './flags';
import { FogOfWar } from './fog';
import { Shine } from './shine';
import { buildLandscape, planned, drawTrees, groundHeight, letFall, driftFalling, scar, setGround, showWorks, toppleTrees, addFinery, type Landscape, swingDoors } from './landscape';
import { lightOf, type Light } from './light';
import { buildMist } from './mist';
import type { MapId } from './battlefields';
import { MAP, TREE, TREE_CLICK, WALL_CLICK, groundOf, type Ground, type Mark, type Point } from './map';
import type { BattleView, Nation, Recruit } from './protocol';
import { GUN_CREW, JUMP, SHELL, carriesTorch, isMounted, isMusketeer, type Outcome, type Side, type UnitType } from './sim';
import { clarity, stormKind } from './weather';
import { Smoke } from './smoke';
import { shootTree, showChopping } from './treewounds';
import { Winter } from './winter';
import { saveMemory, upload } from './lean';
import { Sound } from './sound';

const FIELD_OF_VIEW = 40;
const NEAREST = 8, FARTHEST = 85;
const CLOSE_UP = 19; // nearer than this, figures are drawn in more detail
const RAINCLOUD = new THREE.Color(0x59646b), BLIZZARD = new THREE.Color(0xbac5d1), SANDSTORM = new THREE.Color(0xb98f58);
const THUNDER_AFTER = 1.1; // seconds behind the lightning
/** For people who asked their computer for less motion: no flashes. */
const STILL = matchMedia('(prefers-reduced-motion: reduce)').matches;
const HAZE = 0.5; // how much of the distance fades away
const NOBODY = new Set<number>();
const BLADE_LANDS = 0.2; // seconds after a man starts to strike
/** What is worth painting: a moment's length, how close together it has to happen, how much, and how much more than the last sketch. `wait` gives the smoke a few frames to spread. */
const SKETCH = { moment: 1.5, reach: 13, least: 8, better: 1.2, every: 5, wait: 14, away: 15, up: 3.4 };
const EDGE = 12;
const TURN_SPEED = 1.5; // radians a second
/** How fast time runs behind the menus. */
export const SLOW_MOTION = 0.09;
/** A camera move behind the menus: from the first of each pair to the second. */
export interface ScenicShot { sky: keyof typeof SKIES; from: Point; to: Point; zoom: [number, number]; turn: [number, number]; level: [number, number] }
const FANFARE_SECONDS = 10; // the bands wait for it to end
const SALUTE = { from: 3.5, until: 15 }; // when the victors fire into the air
/** On automatic, these are tried in order until the game runs smoothly on this computer. */
const QUALITY = [
  { sharpness: 1.75, shadows: true, grass: true, shine: true, simple: false, potato: false },
  { sharpness: 1, shadows: true, grass: true, shine: false, simple: false, potato: false },
  { sharpness: 1, shadows: false, grass: false, shine: false, simple: true, potato: false },
  { sharpness: 0.5, shadows: false, grass: false, shine: false, simple: true, potato: true }, // for computers that can't even manage low
];
export type Graphics = 'auto' | 'high' | 'medium' | 'low' | 'potato';
const BEAMS = 1; // how thick the sunbeams are on a clear day
const HEARTH_EVERY = 0.5; // seconds between puffs from a chimney
const TOO_SLOW = 1 / 32; // seconds per frame

/** A see-through disc that lies on the ground, brightest along its edge. */
function buildAim() {
  const RINGS = 9, AROUND = 56, round: number[] = [], colors: number[] = [], index: number[] = [];
  for (let r = 0; r <= RINGS; r++) for (let a = 0; a < AROUND; a++) {
    const out = r === RINGS ? 1 : r === RINGS - 1 ? 0.965 : (r / (RINGS - 1)) * 0.96, turn = (a / AROUND) * Math.PI * 2;
    round.push(Math.cos(turn) * out, Math.sin(turn) * out);
    colors.push(1, 0.55, 0.2, r >= RINGS - 1 ? 0.9 : 0.16);
    if (r < RINGS) { const b = (a + 1) % AROUND, i = r * AROUND; index.push(i + a, i + b, i + AROUND + a, i + b, i + AROUND + b, i + AROUND + a); }
  }
  const disc = new THREE.BufferGeometry().setIndex(index).setAttribute('position', new THREE.Float32BufferAttribute(new Float32Array((round.length / 2) * 3), 3)).setAttribute('color', new THREE.Float32BufferAttribute(colors, 4));
  const mesh = new THREE.Mesh(disc, new THREE.MeshBasicMaterial({ vertexColors: true, transparent: true, depthWrite: false, side: THREE.DoubleSide, polygonOffset: true, polygonOffsetFactor: -4, polygonOffsetUnits: -4 }));
  Object.assign(mesh, { visible: false, frustumCulled: false, renderOrder: 3, userData: { round } });
  return mesh;
}

export class Field {
  readonly sound = new Sound();
  private readonly renderer: THREE.WebGLRenderer;
  private readonly scene = new THREE.Scene();
  private readonly camera = new THREE.PerspectiveCamera(FIELD_OF_VIEW, 1, 0.5, 400);
  private readonly fog = new FogOfWar();
  private readonly army = new Army(this.fog);
  private readonly smoke = new Smoke();
  private readonly winter = new Winter(this.fog);
  private readonly shine = new Shine();
  private readonly sun = new THREE.DirectionalLight(0xffe3b8, 3.1);
  private readonly sky = new THREE.HemisphereLight();
  private readonly landscapes = new Map<Ground, Landscape>();
  ground!: Ground;
  private landscape!: Landscape;
  private randomMap: Ground | null = null;
  private side: Side = 'west';
  private scenic: ScenicShot | null = null;
  /** How far through the camera move the title screen is, from 0 to 1. */
  scenicProgress = 0;
  private clock = 0; // runs slowly behind the menus
  private light!: Light;
  private night = false;
  private storm = { now: 0, goal: 0 };
  private shaking = 0; // how hard the camera trembles now
  private lightning = { next: 0, since: Infinity };
  private turned = 0; // how far the player has turned the camera
  private finale: { seconds: number; nextShot: number; winner: Outcome } | null = null;
  private nextSculpt = 0;
  private readonly skies = new Map<keyof typeof SKIES, THREE.Texture>();
  private mist = new THREE.Color();
  private readonly background = new THREE.Color(); // the mist, as the weather colors it
  private automatic = true;
  private readonly raycaster = new THREE.Raycaster();
  private focus: Point = { x: 0, z: 0 };
  private zoom = 30;
  private quality = 0;
  private frames = { count: 0, seconds: 0 };
  private zoomGoal = 30;
  private nextHearth = 0;
  private wasOver = new THREE.Vector3(); // the middle of the view a frame ago
  spectating = false; // he watches a battle again, and sees both armies
  tempo = 1; // how fast time goes
  private lookout: Side | 'everywhere' | null = null; // whose view the fog should show, if it needs redoing

  constructor(canvas: HTMLCanvasElement, map: MapId) {
    this.renderer = new THREE.WebGLRenderer({ canvas, antialias: true, powerPreference: 'high-performance' });
    saveMemory(this.renderer);
    this.startingQuality = this.judge();
    this.quality = this.startingQuality;
    this.renderer.shadowMap.enabled = true;
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = 1.02;
    const studio = new THREE.PMREMGenerator(this.renderer);
    this.scene.environment = studio.fromScene(new RoomEnvironment(), 0.04).texture;
    this.sun.castShadow = true;
    this.sun.shadow.mapSize.set(2048, 2048);
    this.sun.shadow.normalBias = 0.05;
    this.sun.shadow.radius = 3;
    this.scene.add(this.sky, this.sun, this.sun.target, this.army.group, this.smoke.group, this.winter.prints, buildMist(this.fog), this.aim);
    this.setMap(map);
    addEventListener('resize', () => this.resize());
    this.resize();
    this.clear();
  }

  setMap(id: MapId, seed?: number, night = false) {
    const plan = groundOf(id, seed);
    this.night = night;
    this.army.night = night;
    this.light = lightOf(id, plan.spec, night);
    this.scene.environmentIntensity = night ? 0.05 : 0.36; // a gentle sheen on brass and leather
    this.smoke.daylight = night ? 0.14 : 1;
    const lamps = this.light.lamps ?? false;
    let landscape = this.landscapes.get(plan);
    if (landscape && (landscape.scarred || landscape.lamps !== lamps)) { this.discard(plan); landscape = undefined; } // every battle starts on whole ground
    if (!landscape) {
      landscape = buildLandscape(this.fog, plan.fresh(), lamps);
      this.landscapes.set(plan, landscape);
      if (id === 'random') this.forgetRandomMap(plan);
      this.scene.add(landscape.group);
    }
    this.ground = landscape.ground;
    setGround(this.ground);
    this.fog.setGround(this.ground);
    this.landscape = landscape;
    this.treesDrawn = null;
    for (const each of this.landscapes.values()) each.group.visible = each === landscape;
    this.sky.color.set(this.light.sky);
    this.sky.groundColor.set(this.light.bounce);
    this.mist = new THREE.Color(this.light.mist);
    this.showSky();
    this.applyQuality();
  }

  /** Random maps are never seen twice, so the last one makes room for the new. */
  private forgetRandomMap(keep: Ground) {
    if (this.randomMap && this.randomMap !== keep) this.discard(this.randomMap);
    this.randomMap = keep;
  }
  private discard(plan: Ground) {
    const old = this.landscapes.get(plan);
    if (!old) return;
    old.group.removeFromParent();
    old.group.traverse((part) => { if (part instanceof THREE.Mesh) { part.geometry.dispose(); (part.material as THREE.Material).dispose(); } });
    old.falling.geometry.dispose();
    old.falling.material.dispose();
    this.landscapes.delete(plan);
  }
  private leaveMark(mark: Mark) {
    if (this.scenic) return; // the battles behind the menus come round again
    scar(this.landscape, mark);
    this.army.settleAgain(mark, mark.radius * 1.5);
    if (mark.raised) {
      const { from, to } = mark.raised;
      for (const t of [0.15, 0.5, 0.85]) { const x = from.x + (to.x - from.x) * t, z = from.z + (to.z - from.z) * t; this.smoke.dust(new THREE.Vector3(x, groundHeight(x, z) + 0.5, z), 5); }
    }
    if (mark.felled) this.sound.timber(mark.x, mark.z);
    const planks = mark.planks ?? (mark.bridge && mark);
    if (planks) {
      for (let i = -1; i <= 1; i++) this.smoke.dust(new THREE.Vector3(planks.x + i, groundHeight(planks.x, planks.z) + 0.3, planks.z + i), 4);
      this.sound.rubble(planks.x, planks.z);
    }
    if (mark.battered) {
      for (let i = 0; i < 4; i++) this.smoke.dust(new THREE.Vector3(mark.x + (Math.random() - 0.5) * 3, groundHeight(mark.x, mark.z) + 1 + i, mark.z + (Math.random() - 0.5) * 3), 8);
      this.sound.rubble(mark.x, mark.z);
    }
    if (mark.breach) {
      for (let i = 0; i < 3; i++) this.smoke.dust(new THREE.Vector3(mark.breach.x, groundHeight(mark.breach.x, mark.breach.z) + 0.3 * i, mark.breach.z), 8);
      this.sound.rubble(mark.breach.x, mark.breach.z);
    }
  }

  setGraphics(graphics: Graphics) {
    this.automatic = graphics === 'auto';
    this.quality = { auto: this.startingQuality, high: 0, medium: 1, low: 2, potato: 3 }[graphics];
    this.frames = { count: 0, seconds: 0 };
    this.applyQuality();
  }
  private applyQuality() {
    const { shadows, shine } = QUALITY[this.quality], sharp = shine ? 4096 : 2048;
    this.fog.mirrors.value = Number(shine);
    this.sun.castShadow = shadows;
    if (this.sun.shadow.mapSize.x !== sharp) { this.sun.shadow.mapSize.set(sharp, sharp); this.sun.shadow.map?.dispose(); this.sun.shadow.map = null; }
    this.landscape.grass.visible = QUALITY[this.quality].grass;
    this.smoke.thin = this.army.stiff = QUALITY[this.quality].potato;
    this.winter.prints.visible = !QUALITY[this.quality].potato;
    this.treesDrawn = null;
    this.showFinery();
    this.resize();
  }

  private showFinery() {
    const { shine } = QUALITY[this.quality];
    if (shine) addFinery(this.landscape, this.fog);
    for (const mesh of this.landscape.group.children) if (mesh.userData.finery) mesh.visible = shine;
  }
  private resize() {
    this.renderer.setPixelRatio(Math.min(devicePixelRatio, QUALITY[this.quality].sharpness));
    this.renderer.setSize(innerWidth, innerHeight, false);
    this.camera.aspect = innerWidth / innerHeight;
    this.camera.updateProjectionMatrix();
  }

  /** No graphics card is helping, usually because the browser has been told not to use it. Everything will be slow. */
  withoutGraphicsCard = false;
  private startingQuality = 0;
  /** Guesses from the name of the graphics card where to begin. If that is too much, it goes lower by itself. */
  private judge(): number {
    const gl = this.renderer.getContext(), info = gl.getExtension('WEBGL_debug_renderer_info');
    const name = String(gl.getParameter(info ? info.UNMASKED_RENDERER_WEBGL : gl.RENDERER));
    this.withoutGraphicsCard = /swiftshader|llvmpipe|basic render|software/i.test(name);
    return this.withoutGraphicsCard ? QUALITY.length - 1 : /intel|uhd|iris/i.test(name) ? 1 : 0;
  }
  private keepSmooth(frameSeconds: number) {
    if (!this.automatic || document.hidden || frameSeconds > 1.5) return;
    this.frames.count++;
    this.frames.seconds += frameSeconds;
    if (this.frames.seconds < 3) return;
    const slow = this.frames.seconds / this.frames.count > TOO_SLOW;
    this.frames = { count: 0, seconds: 0 };
    if (!slow || this.quality === QUALITY.length - 1) return;
    this.quality++;
    this.applyQuality();
  }

  /** What the camera looks at, and how. */
  get viewpoint() { return { ...this.focus, turned: this.turned, zoom: this.zoomGoal }; }
  lookAt(p: Point, zoom?: number) {
    this.focus = { x: p.x, z: p.z };
    if (zoom) this.zoom = this.zoomGoal = zoom;
  }
  /** Follows a slow camera move, for the title screen, or gives the camera back. */
  setScenic(shot: ScenicShot | null) {
    this.scenic = shot;
    this.scenicProgress = 0;
    this.sound.quiet = shot !== null;
    this.showSky();
  }
  /** Sculpts a nation's army little by little, before it is needed. */
  prepare(nation: Nation, types?: UnitType[]) { this.army.prepare(nation, types); }
  sculptOne(): boolean { return this.army.sculptOne(); }
  /** Gets everything ready that a battle might show, one thing at a time, so nothing has to be loaded in the middle of it. Yields how much is done, from 0 to 1. */
  *load(coming: { nation: Nation; types: UnitType[] }[]): Generator<number> {
    let done = 0;
    const share = (most: number) => (done += (most - done) * 0.04); // how many there are isn't known yet
    const armies = coming.map(({ nation, types }) => ({ nation, types: [...types, 'general' as const] }));
    this.army.forgetUnmade();
    for (const { nation, types } of armies) this.army.prepare(nation, types);
    while (this.army.sculptOne()) yield share(0.6);
    const { simple, potato } = QUALITY[this.quality], details: Detail[] = simple ? ['lowNear', 'lowFar'] : potato ? ['lowFar'] : ['near', 'far'];
    for (const geometry of this.army.toLoad(armies, details)) { upload(this.renderer, geometry); yield share(0.9); }
    for (const { nation } of armies) for (const flag of this.army.paintFlags(nation)) { this.renderer.initTexture(flag); yield share(0.98); }
    this.renderer.compile(this.scene, this.camera);
    yield 1;
  }
  /** Moves the men and smoke on without drawing them. */
  catchUp(dt: number) {
    this.landBlows(dt);
    this.army.animate(dt, NOBODY, 'near', null, null);
    this.smoke.animate(dt, this.renderer.domElement.height, FIELD_OF_VIEW);
  }
  private struck: { id: number; blow: Blow | null; cries: boolean; left: number }[] = [];
  /** Men hit by a blade fall when the swing reaches them, not when it starts. */
  private landBlows(dt: number) {
    for (const hit of this.struck) if ((hit.left -= dt) <= 0) this.fell(hit);
    this.struck = this.struck.filter((hit) => hit.left > 0);
  }
  private fell({ id, blow, cries }: { id: number; blow: Blow | null; cries: boolean }) {
    const fallen = this.army.kill(id, blow);
    if (fallen) this.sound.fall(fallen.x, fallen.z, cries);
  }
  /** The end of the battle: the camera circles a general while the victors cheer and the beaten run, or both armies rest after a draw. */
  celebrate(winner: Outcome, side: Side) {
    this.finale = { seconds: 0, nextShot: SALUTE.from, winner };
    this.army.victor = winner === 'draw' ? null : winner;
    const generals = [...this.army.figures.values()].filter((f) => f.recruit.side === side && f.recruit.role === 'leader').sort((a, b) => Number(b.recruit.seat === this.army.seat) - Number(a.recruit.seat === this.army.seat));
    const general = generals.find((f) => f.deadFor === null) ?? generals[0];
    if (general) this.focus = { x: general.x, z: general.z };
    if (winner === side && general && !this.sketch.canvas) this.drawSketch(general); // won almost without a fight: paint the general among his men
    this.zoomGoal = 17;
    if (winner === side) this.sound.victory();
  }
  private salute(finale: NonNullable<Field['finale']>, dt: number) {
    finale.seconds += dt;
    if (finale.seconds < finale.nextShot || finale.seconds > SALUTE.until) return;
    finale.nextShot = finale.seconds + 0.12 + Math.random() * 0.4;
    const armed = this.living().filter((f) => f.recruit.side === finale.winner && (f.recruit.role === 'gun' || (isMusketeer(f.recruit.type) && f.recruit.role === 'soldier')));
    const f = armed[Math.floor(Math.random() * armed.length)];
    if (!f) return;
    const cannon = f.recruit.role === 'gun';
    this.smoke.shot(new THREE.Vector3(f.x + Math.sin(f.heading) * 1.3, f.y + (cannon ? 1.08 : 3), f.z + Math.cos(f.heading) * 1.3), f.heading, cannon);
    if (cannon) { this.army.fired(f.recruit.id); this.sound.gunshot('cannon', f.x, f.z); } else this.sound.gunshot('musket', f.x, f.z);
  }
  /** A cannon jolts the camera only when it fires close to where you look. */
  private feelCannon(x: number, z: number) { this.shake(0.55 * Math.max(0, 1 - Math.hypot(x - this.focus.x, z - this.focus.z) / 32) * Math.min(1, 30 / this.zoom)); }
  private shake(strength: number) { if (!STILL && !this.scenic) this.shaking = Math.max(this.shaking, strength); }
  /** Trembles after thunder, and leans in the wind while a storm blows. It moves with the zoom, so it looks the same from any height. */
  private tremble(dt: number) {
    this.shaking *= Math.exp(-dt * 3.2);
    if (STILL || this.scenic) return;
    const t = this.clock, gust = this.storm.now * 0.0016, jolt = this.shaking * 0.004;
    const aside = Math.sin(t * 0.9) * gust * 2 + Math.sin(t * 2.3 + 1) * gust + Math.sin(t * 41) * jolt, up = Math.sin(t * 1.3 + 2) * gust + Math.sin(t * 47 + 1) * jolt;
    this.camera.rotateY(aside);
    this.camera.rotateX(up);
  }
  /** Clouds roll in, everything gets wet, and lightning strikes somewhere out of sight. */
  private weather(dt: number) {
    const { storm, lightning, light } = this, { snowy, desert } = this.ground.spec, dry = snowy || !!desert;
    storm.now += (storm.goal - storm.now) * (1 - Math.exp(-dt * 1.5));
    if (storm.now < 0.001) storm.now = 0;
    this.fog.wet.value = dry ? 0 : storm.now;
    letFall(this.landscape.falling, storm.now);
    this.sound.setWeather(this.scenic ? 0 : storm.now, dry);
    if (this.scenic) return;
    lightning.since += dt;
    if (!dry && storm.now > 0.6 && this.clock > lightning.next) {
      if (lightning.next > 0) { lightning.since = 0; this.sound.thunder(THUNDER_AFTER); setTimeout(() => this.shake(0.8), THUNDER_AFTER * 1000); }
      lightning.next = this.clock + 14 + Math.random() * 26;
    }
    const flash = STILL ? 0 : Math.exp(-lightning.since * 5) * (lightning.since < 1.5 ? 1 : 0);
    this.sun.intensity = light.sunlight * (1 - 0.72 * storm.now);
    this.sky.intensity = light.daylight * (1 - 0.12 * storm.now) + flash * 1.6;
    this.fog.setClouds({ cover: light.clouds.cover + 0.25 * storm.now, shade: light.clouds.shade });
    this.background.copy(this.mist).lerp(snowy ? BLIZZARD : desert ? SANDSTORM : RAINCLOUD, storm.now * (this.night ? 0.1 : 0.8));
    this.scene.background = this.background;
    this.fog.setMist(this.background);
  }
  private showSky() {
    const sky = this.scenic && SKIES[this.scenic.sky];
    this.sun.color.set(sky ? sky.sun : this.light.sun);
    this.sun.intensity = sky ? sky.sunlight : this.light.sunlight;
    this.sky.intensity = sky ? sky.daylight : this.light.daylight;
    this.fog.setClouds(this.light.clouds);
    this.winter.tint(!!this.ground.spec.desert);
    this.scene.background = sky ? this.paintSky(this.scenic!.sky) : this.mist;
    this.fog.setMist(sky ? new THREE.Color(sky.horizon) : this.mist);
  }
  private paintSky(name: keyof typeof SKIES): THREE.Texture {
    let painted = this.skies.get(name);
    if (!painted) this.skies.set(name, painted = skyTexture(SKIES[name]));
    return painted;
  }
  zoomBy(wheelDelta: number) {
    this.zoomGoal = THREE.MathUtils.clamp(this.zoomGoal * Math.exp(wheelDelta * 0.0012), NEAREST, FARTHEST);
  }

  clear() {
    this.finale = null;
    this.spectating = false;
    this.tempo = 1;
    this.struck = [];
    this.action = [];
    this.sketch = { score: 0, at: 0, canvas: null };
    this.toSketch = null;
    this.storm = { now: 0, goal: 0 };
    this.turned = 0;
    this.army.clear();
    this.sound.stopBands();
    this.smoke.clear();
    this.winter.clear();
    this.lookout = null;
    this.fog.look(null);
  }

  /** Takes in the latest news from the server. */
  show(view: BattleView, side: Side, nations: Record<Side, Nation[]>, seat = 0) {
    this.side = side;
    this.army.seat = seat;
    this.commands = view.commands;
    for (const recruit of view.recruits) this.army.enlist(recruit, nations);
    for (const { by, from } of view.flags) this.army.raiseFlag(by, from, nations);
    for (const recruit of view.crews) this.army.joinCrew(recruit, nations);
    const before = new Map(this.mine(side).map((f) => [f.recruit.id, f.pose]));
    this.army.report(view.men);
    this.storm.goal = view.storm;
    if (view.surrendered) this.army.yield(view.surrendered);
    turnWind(view.wind);
    this.fog.clarity = clarity(stormKind(this.ground.spec), view.storm, this.night ? 'dark' : undefined);
    this.fog.torchClarity = clarity(stormKind(this.ground.spec), view.storm, this.night ? 'torch' : undefined);
    this.lookout = view.winner || this.spectating ? 'everywhere' : side;

    if (!view.winner && !this.spectating) this.watch(view);
    showWorks(this.landscape, view.works);
    showChopping(this.landscape, view.chopped);
    this.openDoors = view.doors;
    const marks = new Set(view.marks);
    for (const shot of view.shots) {
      const cannon = shot.kind !== 'musket';
      const shooter = this.army.figures.get(shot.from);
      const ahead = cannon ? 1.3 : 1.65;
      const muzzle = new THREE.Vector3(shot.x + Math.sin(shot.heading) * ahead, 0, shot.z + Math.cos(shot.heading) * ahead);
      muzzle.y = (shooter?.floor != null ? shooter.y : groundHeight(shot.x, shot.z)) + (cannon ? 1.08 : 1.47 * (shooter?.recruit.height ?? 1));
      if (cannon && shooter) onGun(shooter, 0, 1.08, ahead, muzzle);
      this.smoke.shot(muzzle, shot.heading, cannon);
      if (this.night && !STILL) this.fog.flash(muzzle, cannon ? 4 : 1.5);
      this.army.fired(shot.from);
      if (shot.kind === 'shell') {
        const x = shot.x + Math.sin(shot.heading) * shot.reach, z = shot.z + Math.cos(shot.heading) * shot.reach;
        this.smoke.shell(muzzle.setY(muzzle.y + 0.5), new THREE.Vector3(x, groundHeight(x, z) + 0.2, z), SHELL.flight);
        this.sound.gunshot('cannon', shot.x, shot.z);
        this.feelCannon(shot.x, shot.z);
      } else if (shot.kind === 'canister') {
        // Dozens of balls kick up the dirt in a fan.
        for (let i = 0; i < 14; i++) {
          const a = shot.heading + (Math.random() - 0.5) * 0.5, d = shot.reach * (0.35 + Math.random() * 0.75), x = shot.x + Math.sin(a) * d, z = shot.z + Math.cos(a) * d;
          this.smoke.dust(new THREE.Vector3(x, groundHeight(x, z), z), 2);
        }
        this.sound.gunshot('cannon', shot.x, shot.z);
        this.feelCannon(shot.x, shot.z);
      } else if (cannon) {
        const x = shot.x + Math.sin(shot.heading) * shot.reach, z = shot.z + Math.cos(shot.heading) * shot.reach;
        const mark = view.marks.find((m) => Math.hypot(m.x - x, m.z - z) < 1.5);
        if (mark) marks.delete(mark);
        this.army.flinch(x, z);
        this.feelCannon(shot.x, shot.z);
        const tree = this.ground.trees.find((t) => Math.hypot(t.x - x, t.z - z) < TREE.wide + 0.1);
        this.smoke.cannonball(muzzle, new THREE.Vector3(x, groundHeight(x, z) + (tree ? 1.4 : 0.3), z), () => { if (mark) this.leaveMark(mark); if (tree) { shootTree(this.landscape, tree, shot.heading); this.smoke.dust(new THREE.Vector3(x, groundHeight(x, z) + 1.3, z), 7); } });
        this.sound.gunshot('cannon', shot.x, shot.z);
      } else this.sound.gunshot(shooter?.recruit.type === 'riflemen' ? 'rifle' : 'musket', shot.x, shot.z);
    }
    for (const mark of marks) this.leaveMark(mark); // from guns out of sight
    for (const { x, z } of view.blasts) {
      const at = new THREE.Vector3(x, groundHeight(x, z) + 0.2, z);
      this.smoke.burst(at);
      if (this.night && !STILL) this.fog.flash(at, 5);
      this.sound.gunshot('cannon', x, z);
      this.feelCannon(x, z);
      this.army.flinch(x, z);
    }
    let cries = 0; // a few voices say enough when a whole rank goes down
    for (const id of view.deaths) {
      const f = this.army.figures.get(id), blow = f ? blowFrom(view, f) : null, hit = { id, blow, cries: cries++ < MOST_CRIES };
      if (f && blow?.blade) { f.struck = true; this.struck.push({ ...hit, left: BLADE_LANDS }); } else this.fell(hit);
    }
    for (const at of view.clashes) this.sound.clash(at.x, at.z);
    for (const id of view.parries) { const f = this.army.parry(id); if (f) this.sound.parry(f.x, f.z); }
    let clicks = 0;
    for (const f of this.mine(side)) {
      const last = before.get(f.recruit.id);
      if (!last || last === f.pose || clicks > 3) continue;
      if (f.pose === 'ready' || f.pose === 'aim') { this.sound.drill(f.x, f.z, f.pose); clicks++; }
      if (f.pose === 'reload') { this.sound.ramrod(f.x, f.z); clicks++; }
    }
  }

  living(): Figure[] { return [...this.army.figures.values()].filter((f) => f.visible && f.deadFor === null); }
  /** The men you can command now. */
  leader(side: Side): Figure | undefined { return this.living().find((f) => f.recruit.side === side && f.recruit.role === 'leader' && (side !== this.side || f.recruit.seat === this.army.seat)); }
  /** The other general on the player's side, in a pair. */
  ally(): Figure | undefined { return this.living().find((f) => f.recruit.side === this.side && f.recruit.role === 'leader' && f.recruit.seat !== this.army.seat); }
  private openDoors: [number, number][] = [];
  private commands: number[] = [0]; // the seats on the player's side whose men he may order
  /** Whether a man is under the player's command, even if he is running away. */
  obeys({ side, seat }: Recruit): boolean { return side === this.side && this.commands.includes(seat); }
  mine(side: Side): Figure[] { return this.living().filter((f) => f.recruit.side === side && this.commands.includes(f.recruit.seat) && !f.routing); }

  render(dt: number, time: number, selected: Set<number>, pan: Point, spin = 0) {
    this.keepSmooth(dt);
    dt = Math.min(dt, 0.1);
    const pace = dt * (this.scenic ? SLOW_MOTION : this.tempo);
    this.clock += pace;
    this.landBlows(pace);
    blow(this.clock, pace);
    this.zoom += (this.zoomGoal - this.zoom) * (1 - Math.exp(-dt * 10));
    if (this.finale) {
      this.salute(this.finale, dt);
      pan = { x: 0, z: 0 };
      spin = 0;
    }
    this.turned += spin * TURN_SPEED * dt;
    // Right and back as the player sees them, whichever way the camera faces.
    const cos = Math.cos(this.turned), sin = Math.sin(this.turned);
    pan = { x: pan.x * cos + pan.z * sin, z: pan.z * cos - pan.x * sin };
    const speed = 12 + this.zoom * 0.75;
    this.focus.x = THREE.MathUtils.clamp(this.focus.x + pan.x * speed * dt, -MAP.halfWidth, MAP.halfWidth);
    this.focus.z = THREE.MathUtils.clamp(this.focus.z + pan.z * speed * dt, -MAP.halfDepth, MAP.halfDepth);
    // Lower the camera as it comes closer, to look along the ranks rather than down on hats.
    const tilt = THREE.MathUtils.degToRad(THREE.MathUtils.mapLinear(Math.sqrt(this.zoom), Math.sqrt(NEAREST), Math.sqrt(FARTHEST), 24, 60));
    if (this.scenic) {
      const { from, to, zoom } = this.scenic, along = this.scenicProgress;
      this.lookAt({ x: from.x + (to.x - from.x) * along, z: from.z + (to.z - from.z) * along }, zoom[0] + (zoom[1] - zoom[0]) * along);
    }
    const height = groundHeight(this.focus.x, this.focus.z) + 1;
    const settled = this.finale ? 1 - Math.exp(-this.finale.seconds * 0.8) : 0; // eases into the closing shot
    const along = this.scenicProgress, between = ([from, to]: [number, number]) => from + (to - from) * along;
    const level = this.scenic ? between(this.scenic.level) : tilt + (0.42 - tilt) * settled;
    const turn = this.scenic ? between(this.scenic.turn) : this.turned + (this.finale ? this.finale.seconds * 0.14 * settled : 0);
    this.camera.position.set(
      this.focus.x + Math.sin(turn) * Math.cos(level) * this.zoom, height + Math.sin(level) * this.zoom, this.focus.z + Math.cos(turn) * Math.cos(level) * this.zoom,
    );
    this.camera.position.y = Math.max(this.camera.position.y, groundHeight(this.camera.position.x, this.camera.position.z) + 0.9);
    this.camera.lookAt(this.focus.x, height, this.focus.z);
    // A blizzard swallows the distance: it starts closer, and little shows through.
    const white = this.ground.spec.snowy ? this.storm.now : 0;
    this.fog.setHaze(this.zoom * (1.05 - 0.75 * white), this.scenic ? 0 : HAZE + 0.35 * this.storm.now + 0.11 * white);
    this.weather(pace);
    this.tremble(dt);
    this.camera.updateMatrixWorld();
    this.aimSun();

    if (this.toSketch && this.toSketch.wait-- <= 0) { this.drawSketch(this.toSketch); this.toSketch = null; }

    // Several updates can arrive between two frames; the fog only needs the latest.
    if (this.lookout) this.fog.look(this.lookout === 'everywhere' ? null : this.living().filter((f) => f.recruit.side === this.lookout && f.recruit.role !== 'gun').map((f) => ({ x: f.toX, z: f.toZ, torch: this.night && carriesTorch(f.recruit) })));
    this.lookout = null;
    this.fog.animate(pace);
    if (time > this.nextSculpt) {
      this.army.sculptOne();
      this.nextSculpt = time + 0.25;
    }
    const detail = this.detail();
    if (detail !== this.treesDrawn) { this.treesDrawn = detail; drawTrees(this.landscape, this.foliage(detail)); }
    for (const f of this.living()) f.fence = f.horse && f.speed > 0.3 ? this.ground.fenceAhead(f, f.heading, JUMP.from) : null;
    swingDoors(this.landscape, this.openDoors, pace);
    toppleTrees(this.landscape, pace);
    this.army.animate(pace, this.scenic ? NOBODY : selected, detail, this.scenic ? null : this.side, this.view.setFromProjectionMatrix(this.sight.multiplyMatrices(this.camera.projectionMatrix, this.camera.matrixWorldInverse)));
    const { falling } = this.landscape, over = new THREE.Vector3(this.focus.x, height, this.focus.z);
    driftFalling(falling, new THREE.Vector3(over.x + sin * this.zoom * 0.35, height + this.zoom * 0.25, over.z + cos * this.zoom * 0.35), over.clone().sub(this.wasOver), Math.max(16, this.zoom * 1.3), this.storm.now, pace);
    this.wasOver = over;
    falling.material.uniforms.pixels.value = this.renderer.domElement.height;
    this.landscape.lawn?.follow(this.focus.x, this.focus.z);
    if (this.clock > this.nextHearth) {
      this.nextHearth = this.clock + HEARTH_EVERY;
      for (const at of this.landscape.chimneys) if (Math.hypot(at.x - this.focus.x, at.z - this.focus.z) < 25 + this.zoom * 1.3) this.smoke.chimney(at);
    }
    if (this.ground.spec.snowy || this.ground.spec.desert) this.winter.animate(this.living(), pace, this.ground, this.smoke, this.focus, this.zoom);
    this.smoke.animate(pace, this.renderer.domElement.height, FIELD_OF_VIEW);
    this.fog.setTorches(this.army.torches.burning);
    this.sound.ear = { ...this.focus, zoom: this.zoom, turned: this.turned };
    const walkers = this.living().filter((f) => f.speed > 1.2 && Math.hypot(f.x - this.focus.x, f.z - this.focus.z) < 40);
    this.sound.footsteps(walkers.map((f) => ({ id: f.recruit.id, x: f.x, z: f.z, mounted: isMounted(f.recruit.type), steps: f.horse ? Math.floor(f.horse.motion.cycle * 4) : Math.floor(f.stride / Math.PI) })));
    if (!this.night && !this.ground.spec.snowy && !this.ground.spec.desert && this.storm.now < 0.3) this.sound.birdsong(time);
    this.playBands();
    if (QUALITY[this.quality].shine) this.shine.draw(this.renderer, this.scene, this.camera, { sun: this.sun, sky: this.background, beams: BEAMS * Math.min(1, this.sun.intensity / 3) * (this.scenic ? 0.5 : 1) });
    else this.renderer.render(this.scene, this.camera);
  }

  // --- The painting

  private action: (Point & { weight: number; at: number })[] = []; // what happened in the last moments
  private sketch: { score: number; at: number; canvas: HTMLCanvasElement | null } = { score: 0, at: 0, canvas: null };
  private toSketch: (Point & { wait: number }) | null = null;
  /** The most dramatic moment of the battle, as this player could see it. */
  get bestMoment(): HTMLCanvasElement | null { return this.sketch.canvas; }

  /** Looks for the thick of the fight. When it is fiercer than ever before, it is worth a sketch. */
  private watch({ time, shots, deaths, clashes, blasts }: BattleView) {
    const fallen = deaths.flatMap((id) => { const f = this.army.figures.get(id); return f && !Number.isNaN(f.x) ? [f] : []; });
    const add = (at: Point, weight: number) => this.action.push({ x: at.x, z: at.z, weight, at: time });
    for (const f of fallen) add(f, 3);
    for (const shot of shots) add(shot, shot.kind === 'musket' ? 1 : 4);
    for (const at of clashes) add(at, 2);
    for (const at of blasts) add(at, 5);
    this.action = this.action.filter((a) => time - a.at < SKETCH.moment);
    if (this.toSketch || time - this.sketch.at < SKETCH.every) return;
    let best: Point | null = null, score = Math.max(SKETCH.least, this.sketch.score * SKETCH.better);
    for (const a of this.action) {
      const sum = this.action.reduce((total, b) => total + (Math.hypot(a.x - b.x, a.z - b.z) < SKETCH.reach ? b.weight : 0), 0);
      if (sum > score) { score = sum; best = a; }
    }
    if (!best) return;
    this.sketch.score = score;
    this.sketch.at = time;
    this.toSketch = { x: best.x, z: best.z, wait: SKETCH.wait };
  }
  /** Draws one frame from beside the fight, low over the ground, and keeps a copy. The player never sees it, because his own view is drawn right over it. */
  private drawSketch(at: Point) {
    const near = this.living().filter((f) => Math.hypot(f.x - at.x, f.z - at.z) < 24), middle = (men: Figure[]) => ({ x: men.reduce((sum, f) => sum + f.x, 0) / men.length, z: men.reduce((sum, f) => sum + f.z, 0) / men.length });
    const west = near.filter((f) => f.recruit.side === 'west'), east = near.filter((f) => f.recruit.side === 'east');
    if (!near.length) return;
    // Both armies face each other across the picture.
    let facing = near[0].heading, focus: Point = at;
    if (west.length && east.length) { const a = middle(west), b = middle(east); facing = Math.atan2(b.x - a.x, b.z - a.z); focus = { x: (a.x + b.x + at.x) / 3, z: (a.z + b.z + at.z) / 3 }; }
    const place = (turn: number) => ({ x: focus.x + Math.sin(turn) * SKETCH.away, z: focus.z + Math.cos(turn) * SKETCH.away });
    const isClear = (turn: number) => { const from = place(turn); return [0.35, 0.5, 0.65, 0.8, 0.95].every((t) => { const p = { x: focus.x + (from.x - focus.x) * t, z: focus.z + (from.z - focus.z) * t }; return this.ground.outside(p, 1.2) === p && !this.ground.trees.some((tree) => Math.hypot(tree.x - p.x, tree.z - p.z) < 2.6); }); };
    const turns = [1.3, -1.3, 1.8, -1.8, 0.8, -0.8].map((off) => facing + off), turn = turns.find(isClear) ?? turns[0], from = place(turn);

    const kept = { focus: this.focus, zoom: this.zoom, turned: this.turned, position: this.camera.position.clone(), rotation: this.camera.quaternion.clone() };
    Object.assign(this, { focus, zoom: SKETCH.away, turned: turn });
    const height = groundHeight(focus.x, focus.z);
    this.camera.position.set(from.x, Math.max(height + SKETCH.up, groundHeight(from.x, from.z) + 1.6), from.z);
    this.camera.lookAt(focus.x, height + 1.5, focus.z);
    this.camera.updateMatrixWorld();
    this.aimSun();
    this.fog.setHaze(SKETCH.away * 1.5, HAZE);
    this.fog.setVeil(false);
    drawTrees(this.landscape, this.foliage('near'));
    this.treesDrawn = null;
    this.army.animate(0, NOBODY, QUALITY[this.quality].simple ? 'lowNear' : 'near', null, this.view.setFromProjectionMatrix(this.sight.multiplyMatrices(this.camera.projectionMatrix, this.camera.matrixWorldInverse)));
    this.renderer.render(this.scene, this.camera);
    const screen = this.renderer.domElement, scale = Math.min(1, 1500 / screen.width), canvas = this.sketch.canvas ?? document.createElement('canvas');
    Object.assign(canvas, { width: Math.round(screen.width * scale), height: Math.round(screen.height * scale) });
    canvas.getContext('2d')!.drawImage(screen, 0, 0, canvas.width, canvas.height);
    this.sketch.canvas = canvas;

    this.fog.setVeil(true);
    Object.assign(this, { focus: kept.focus, zoom: kept.zoom, turned: kept.turned });
    this.camera.position.copy(kept.position);
    this.camera.quaternion.copy(kept.rotation);
    this.camera.updateMatrixWorld();
    this.fog.setHaze(this.zoom * 1.05, HAZE + 0.35 * this.storm.now);
    this.aimSun();
  }

  private foliage(detail: Detail) { return detail === 'lowFar' ? 'distant' : QUALITY[this.quality].shine ? 'lush' : 'near'; }
  private treesDrawn: Detail | null = null;
  private readonly view = new THREE.Frustum();
  private readonly sight = new THREE.Matrix4();
  private detail(): Detail {
    const near = this.zoom < CLOSE_UP && !QUALITY[this.quality].potato;
    return QUALITY[this.quality].simple ? (near ? 'lowNear' : 'lowFar') : near ? 'near' : 'far';
  }
  private playBands() {
    const bands = new Map<number, Figure[]>();
    // On the title screen the menu music plays instead, and a victory opens with its own fanfare.
    if (!this.scenic && !(this.finale && this.finale.seconds < FANFARE_SECONDS)) for (const f of this.living()) {
      if (f.recruit.type === 'band' && f.recruit.role !== 'flag' && !f.routing) bands.set(f.recruit.regiment, [...(bands.get(f.recruit.regiment) ?? []), f]);
    }
    this.sound.playBands([...bands.values()].map((men) => ({
      nation: men[0].nation, x: men[0].x, z: men[0].z, drums: men.some((f) => f.recruit.role === 'drummer'), brass: men.some((f) => f.recruit.role !== 'drummer'),
    })));
  }

  /** Keeps the sharp shadow area on what the camera sees. */
  private aimSun() {
    const reach = Math.min(95, 14 + this.zoom * 1.05);
    const step = (reach * 2) / this.sun.shadow.mapSize.x * 8; // move in steps so shadow edges don't shimmer
    const x = Math.round((this.focus.x - Math.sin(this.turned) * this.zoom * 0.12) / step) * step, z = Math.round((this.focus.z - Math.cos(this.turned) * this.zoom * 0.12) / step) * step;
    // The title screen has the sun low and across from the camera, so the figures stand out against the sky.
    if (this.scenic) this.sun.position.set(x - Math.sin(this.scenic.turn[0] + 1.15) * 82, 34, z - Math.cos(this.scenic.turn[0] + 1.15) * 82);
    else this.sun.position.set(x + this.light.from[0], this.light.from[1], z + this.light.from[2]);
    this.sun.target.position.set(x, 0, z);
    const camera = this.sun.shadow.camera;
    Object.assign(camera, { left: -reach, right: reach, top: reach, bottom: -reach, near: 1, far: 190 });
    camera.updateProjectionMatrix();
  }

  private readonly aim = buildAim();
  /** Shows where shells may come down, `wide` around a place, or nothing. It is paler if the mortars have to walk there first. */
  showAim(at: Point | null, wide = 0, inRange = true) {
    this.aim.visible = at !== null;
    if (!at) return;
    const { position } = this.aim.geometry.attributes;
    for (let i = 0; i < position.count; i++) {
      const [x, z] = [at.x + this.aim.userData.round[i * 2] * wide, at.z + this.aim.userData.round[i * 2 + 1] * wide];
      position.setXYZ(i, x, groundHeight(x, z) + 0.14, z);
    }
    position.needsUpdate = true;
    this.aim.material.opacity = inRange ? 1 : 0.45;
  }
  private plan: { shown: THREE.Group; key: string } | null = null;
  /** Shows what sappers would build, or nothing. It is only made anew when it moves. */
  showPlan(site: Parameters<typeof planned> | null) {
    const key = JSON.stringify(site);
    if (key === (this.plan?.key ?? 'null')) return;
    if (this.plan) { this.scene.remove(this.plan.shown); for (const mesh of this.plan.shown.children) (mesh as THREE.Mesh).geometry.dispose(); }
    this.plan = site && { shown: planned(...site), key };
    if (this.plan) this.scene.add(this.plan.shown);
  }
  /** The nearest enemy anyone of yours can see from here. */
  nearestEnemy(side: Side, p: Point): Figure | undefined {
    const away = (f: Figure) => Math.hypot(f.x - p.x, f.z - p.z);
    return this.living().filter((f) => f.recruit.side !== side && f.recruit.role !== 'gun').sort((a, b) => away(a) - away(b))[0];
  }

  /** The map position under a screen point, or null if it is off the map. */
  groundAt(screenX: number, screenY: number): Point | null {
    this.raycaster.setFromCamera(new THREE.Vector2((screenX / innerWidth) * 2 - 1, 1 - (screenY / innerHeight) * 2), this.camera);
    const hit = this.raycaster.intersectObject(this.landscape.surface)[0];
    return hit ? { x: hit.point.x, z: hit.point.z } : null;
  }

  /** The first thing that `find` recognizes along the line of sight, from `high` above the ground down to it. */
  private under<T>(screenX: number, screenY: number, high: number, find: (p: Point) => T | null): T | null {
    const down = this.groundAt(screenX, screenY), from = this.camera.position;
    if (!down) return null;
    const low = groundHeight(down.x, down.z), t0 = high / Math.max(high, from.y - low), far = Math.hypot(down.x - from.x, down.z - from.z);
    for (let back = Math.min(t0 * far, 16); back >= 0; back -= 0.2) {
      const t = 1 - back / far, found = find({ x: from.x + (down.x - from.x) * t, z: from.z + (down.z - from.z) * t });
      if (found !== null) return found;
    }
    return find(down);
  }
  /** The house under the pointer, by its middle. */
  houseAt(screenX: number, screenY: number): Point | null {
    const house = this.under(screenX, screenY, 6, (p) => this.ground.houseNear(p, 0));
    return house === null ? null : this.ground.buildings[house];
  }
  /** Everyone in the house under the pointer, from any window of it. */
  garrisonAt(screenX: number, screenY: number): Figure[] { return this.garrison(this.holdAt(screenX, screenY)); }
  /** Which house is under the pointer, or under the man in one of its windows. */
  holdAt(screenX: number, screenY: number): number | null {
    const man = this.figureAt(screenX, screenY);
    return man ? (man.floor === null ? null : this.ground.houseNear(man, 0)) : this.under(screenX, screenY, 6, (p) => this.ground.houseNear(p, 0));
  }
  private garrison(house: number | null): Figure[] {
    const inHouse = (f: Figure) => (f.floor === null ? null : this.ground.houseNear(f, 0));
    return house === null ? [] : this.living().filter((f) => inHouse(f) === house);
  }
  /** The low wall under the pointer, or the city wall. */
  wallAt(screenX: number, screenY: number): (Point & { rampart: boolean; stakes: boolean }) | null {
    const wallNear = (rampart: boolean) => (p: Point) => { const wall = this.ground.nearestWall(p, WALL_CLICK); return wall?.rampart === rampart ? wall : null; };
    return this.under(screenX, screenY, 1, wallNear(false)) ?? this.under(screenX, screenY, 4, wallNear(true));
  }

  /** The tree he points at, by the foot of its trunk or a little higher. */
  treeAt(screenX: number, screenY: number): Point | null { return this.under(screenX, screenY, 1.5, (p) => this.ground.treeNear(p, TREE_CLICK)); }

  private onScreen(f: Figure, up: number): { x: number; y: number } {
    const p = new THREE.Vector3(f.x, f.y + up, f.z).project(this.camera);
    return { x: ((p.x + 1) / 2) * innerWidth, y: ((1 - p.y) / 2) * innerHeight };
  }

  /** The corners of the ground in view, for the war map. */
  viewCorners(): Point[] {
    return [[-1, 1], [1, 1], [1, -1], [-1, -1]].map(([x, y]) => {
      const way = new THREE.Vector3(x, y, 0.5).unproject(this.camera).sub(this.camera.position).normalize();
      const far = way.y < -0.05 ? Math.min(160, this.camera.position.y / -way.y) : 160;
      return { x: this.camera.position.x + way.x * far, z: this.camera.position.z + way.z * far };
    });
  }
  /** Where on the screen a word over someone's head goes, or null if he isn't in view. */
  overHead(of: Figure | undefined): { x: number; y: number } | null {
    const at = of && this.onScreen(of, 3.6);
    return at && at.x > 0 && at.x < innerWidth && at.y > 0 && at.y < innerHeight ? at : null;
  }

  /** Whether any enemy is in sight to charge at. */
  seesEnemies(side: Side): boolean { return this.living().some((f) => f.recruit.side !== side && f.recruit.role !== 'gun'); }

  /** A side's flag bearers among these men. */
  figure(id: number): Figure | undefined { return this.army.figures.get(id); }
  /** Whether this is a cannon with gaps in its crew. */
  needsCrew(gun: Figure): boolean {
    return gun.recruit.role === 'gun' && this.living().filter((f) => f.recruit.role === 'crew' && f.recruit.regiment === gun.recruit.regiment && Math.hypot(f.x - gun.x, f.z - gun.z) < 4).length < GUN_CREW;
  }
  flagsAmong(ids: number[], side: Side): Recruit[] {
    return ids.map((id) => this.army.figures.get(id)?.recruit).filter((r) => r?.side === side && r.role === 'flag').map((r) => r!);
  }

  figureAt(screenX: number, screenY: number): Figure | null {
    const unit = innerHeight / (2 * Math.tan(THREE.MathUtils.degToRad(FIELD_OF_VIEW) / 2) * this.zoom); // pixels per map unit
    let best: Figure | null = null;
    let bestDistance = 1;
    for (const f of this.living()) {
      const big = isMounted(f.recruit.type) || f.recruit.role === 'gun';
      const p = this.onScreen(f, big ? 1.2 : 0.95);
      let d = Math.hypot(p.x - screenX, (p.y - screenY) * (big ? 1 : 0.65)) / Math.max(9, unit * (big ? 1.3 : 0.62));
      if (f.recruit.role === 'flag') { // clicking on his flag counts too
        const cloth = this.onScreen(f, isMounted(f.recruit.type) ? 3.9 : 3.1);
        d = Math.min(d, Math.hypot(cloth.x - screenX, cloth.y - screenY) / Math.max(12, unit * 1.1));
      }
      if (d < bestDistance) { best = f; bestDistance = d; }
    }
    return best;
  }

  inBox(side: Side, left: number, top: number, right: number, bottom: number): Figure[] {
    return this.mine(side).filter((f) => {
      const p = this.onScreen(f, 0.8);
      return p.x >= left && p.x <= right && p.y >= top && p.y <= bottom;
    });
  }
}

const MOST_CRIES = 4; // at the same moment
/** Works out what killed a man from the shots and blows of the same moment. */
function blowFrom(view: BattleView, f: Figure): Blow | null {
  for (const blast of view.blasts) { // thrown away from where the shell burst
    const dx = f.x - blast.x, dz = f.z - blast.z, d = Math.hypot(dx, dz) || 0.1;
    if (d < SHELL.reach + 1) return { x: (dx / d) * (2 + Math.random() * 3), z: (dz / d) * (2 + Math.random() * 3), up: 3 + Math.random() * 3 };
  }
  for (const shot of view.shots) {
    const fx = Math.sin(shot.heading), fz = Math.cos(shot.heading);
    const ahead = (f.x - shot.x) * fx + (f.z - shot.z) * fz;
    const aside = Math.abs((f.x - shot.x) * fz - (f.z - shot.z) * fx);
    if (ahead < 0 || aside > (shot.kind === 'canister' ? 1 + ahead * 0.26 : 1.8)) continue;
    if (shot.kind === 'canister' && ahead < shot.reach) return { x: fx * (2 + Math.random() * 3), z: fz * (2 + Math.random() * 3), up: 0.8 + Math.random() * 1.6 };
    if (shot.kind === 'cannon' && Math.abs(ahead - shot.reach) < 11) return { x: fx * (3 + Math.random() * 4), z: fz * (3 + Math.random() * 4), up: 2.5 + Math.random() * 3.5 };
    if (shot.kind === 'musket' && Math.abs(ahead - shot.reach) < 2.5) return { x: fx * 1.3, z: fz * 1.3, up: 0 };
  }
  for (const clash of view.clashes) {
    const dx = f.x - clash.x, dz = f.z - clash.z, d = Math.hypot(dx, dz);
    if (d > 0.1 && d < 4) return { x: (dx / d) * 1.6, z: (dz / d) * 1.6, up: 0.4, blade: true };
  }
  return null;
}

interface Sky { bands: [number, string][]; horizon: string; sun: number; sunlight: number; daylight: number }
const SKIES = {
  dawn: { bands: [[0, '#1a2233'], [0.16, '#4a3a4a'], [0.27, '#a85a3c']], horizon: '#eba65a', sun: 0xff9a4a, sunlight: 5.6, daylight: 1.35 },
  storm: { bands: [[0, '#1b2128'], [0.18, '#333c45'], [0.3, '#5f6a70']], horizon: '#939d9c', sun: 0xdfe6ea, sunlight: 4.2, daylight: 1.7 },
  dusk: { bands: [[0, '#141a2c'], [0.16, '#33304c'], [0.28, '#7d4a5c']], horizon: '#c98a7c', sun: 0xffa07a, sunlight: 4.6, daylight: 1.35 },
} satisfies Record<string, Sky>;
function skyTexture({ bands, horizon }: Sky): THREE.Texture {
  const canvas = Object.assign(document.createElement('canvas'), { width: 4, height: 512 });
  const pen = canvas.getContext('2d')!;
  const sky = pen.createLinearGradient(0, 0, 0, 512);
  for (const [at, color] of [...bands, [0.4, horizon], [1, horizon]] as const) sky.addColorStop(at, color);
  pen.fillStyle = sky;
  pen.fillRect(0, 0, 4, 512);
  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  return texture;
}

/** Pan direction from the mouse resting at a screen edge. */
export function edgePan(mouse: { x: number; y: number }): Point {
  return {
    x: mouse.x <= EDGE ? -1 : mouse.x >= innerWidth - EDGE ? 1 : 0,
    z: mouse.y <= EDGE ? -1 : mouse.y >= innerHeight - EDGE ? 1 : 0,
  };
}
