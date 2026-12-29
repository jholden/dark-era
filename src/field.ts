// The battlefield on screen: camera, light, and finding who is under the mouse.
import * as THREE from 'three';
import { RoomEnvironment } from 'three/examples/jsm/environments/RoomEnvironment.js';
import { Army, type Figure } from './army';
import { wind } from './flags';
import { FogOfWar } from './fog';
import { buildLandscape, groundHeight } from './landscape';
import { HILL, MAP, type Point } from './map';
import type { BattleView, Nation } from './protocol';
import type { Side } from './sim';
import { Smoke } from './smoke';
import { Sound } from './sound';

const FIELD_OF_VIEW = 40;
const NEAREST = 8, FARTHEST = 85;
const CLOSE_UP = 24; // nearer than this, figures are drawn in full detail
const EDGE = 12;
/** Tried in order until the game runs smoothly on this computer. */
const QUALITY = [
  { sharpness: 1.75, shadows: true, grass: true },
  { sharpness: 1, shadows: true, grass: true },
  { sharpness: 1, shadows: false, grass: false },
];
const TOO_SLOW = 1 / 32; // seconds per frame

export class Field {
  readonly sound = new Sound();
  private readonly renderer: THREE.WebGLRenderer;
  private readonly scene = new THREE.Scene();
  private readonly camera = new THREE.PerspectiveCamera(FIELD_OF_VIEW, 1, 0.5, 400);
  private readonly fog = new FogOfWar();
  private readonly army = new Army(this.fog);
  private readonly smoke = new Smoke();
  private readonly sun = new THREE.DirectionalLight(0xffe3b8, 3.1);
  private readonly ground: THREE.Mesh;
  private readonly grass: THREE.Object3D;
  private readonly raycaster = new THREE.Raycaster();
  private focus: Point = { ...HILL };
  private zoom = 30;
  private quality = 0;
  private frames = { count: 0, seconds: 0 };
  private zoomGoal = 30;
  private lookout: Side | 'everywhere' | null = null; // whose view the fog should show, if it needs redoing

  /** `adapt` lets the game lower its quality on slow computers. */
  constructor(canvas: HTMLCanvasElement, private readonly adapt = true) {
    this.renderer = new THREE.WebGLRenderer({ canvas, antialias: true, powerPreference: 'high-performance' });
    this.renderer.shadowMap.enabled = true;
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = 1.02;
    this.scene.background = new THREE.Color(0x10140f);
    const studio = new THREE.PMREMGenerator(this.renderer);
    this.scene.environment = studio.fromScene(new RoomEnvironment(), 0.04).texture;
    this.scene.environmentIntensity = 0.28; // a gentle sheen on brass and leather
    this.scene.add(new THREE.HemisphereLight(0xcfe0ff, 0x5d5a38, 1.25));
    this.sun.castShadow = true;
    this.sun.shadow.mapSize.set(2048, 2048);
    this.sun.shadow.normalBias = 0.05;
    this.sun.shadow.radius = 3;
    const { group, ground, grass } = buildLandscape(this.fog);
    this.ground = ground;
    this.grass = grass;
    this.scene.add(this.sun, this.sun.target, group, this.army.group, this.smoke.group);
    addEventListener('resize', () => this.resize());
    this.resize();
    this.clear();
  }

  private resize() {
    this.renderer.setPixelRatio(Math.min(devicePixelRatio, QUALITY[this.quality].sharpness));
    this.renderer.setSize(innerWidth, innerHeight, false);
    this.camera.aspect = innerWidth / innerHeight;
    this.camera.updateProjectionMatrix();
  }

  private keepSmooth(frameSeconds: number) {
    if (!this.adapt || document.hidden || frameSeconds > 1.5) return;
    this.frames.count++;
    this.frames.seconds += frameSeconds;
    if (this.frames.seconds < 3) return;
    const slow = this.frames.seconds / this.frames.count > TOO_SLOW;
    this.frames = { count: 0, seconds: 0 };
    if (!slow || this.quality === QUALITY.length - 1) return;
    this.quality++;
    this.sun.castShadow = QUALITY[this.quality].shadows;
    this.grass.visible = QUALITY[this.quality].grass;
    this.resize();
  }

  lookAt(p: Point) { this.focus = { ...p }; }
  zoomBy(wheelDelta: number) {
    this.zoomGoal = THREE.MathUtils.clamp(this.zoomGoal * Math.exp(wheelDelta * 0.0012), NEAREST, FARTHEST);
  }

  clear() {
    this.army.clear();
    this.smoke.clear();
    this.lookout = null;
    this.fog.look(null);
  }

  /** Takes in the latest news from the server. */
  show(view: BattleView, side: Side, nations: Record<Side, Nation>) {
    for (const recruit of view.recruits) this.army.enlist(recruit, nations);
    const before = new Map(this.mine(side).map((f) => [f.recruit.id, f.pose]));
    this.army.report(view.men);
    this.lookout = view.winner ? 'everywhere' : side;

    for (const shot of view.shots) {
      const cannon = shot.kind === 'cannon';
      const shooter = this.army.figures.get(shot.from);
      const ahead = cannon ? 1.3 : 1.65;
      const muzzle = new THREE.Vector3(shot.x + Math.sin(shot.heading) * ahead, 0, shot.z + Math.cos(shot.heading) * ahead);
      muzzle.y = groundHeight(shot.x, shot.z) + (cannon ? 1.08 : 1.47 * (shooter?.recruit.height ?? 1));
      this.smoke.shot(muzzle, shot.heading, cannon);
      if (cannon) {
        const x = shot.x + Math.sin(shot.heading) * shot.reach, z = shot.z + Math.cos(shot.heading) * shot.reach;
        this.smoke.cannonball(muzzle, new THREE.Vector3(x, groundHeight(x, z) + 0.3, z));
        if (shooter) shooter.recoil = 0.9;
        this.sound.cannon(shot.x, shot.z);
      } else this.sound.musket(shot.x, shot.z);
    }
    for (const id of view.deaths) {
      const fallen = this.army.kill(id);
      if (fallen) this.sound.fall(fallen.x, fallen.z, fallen.recruit.type === 'cavalry');
    }
    for (const at of view.clashes) this.sound.clash(at.x, at.z);
    let clicks = 0;
    for (const f of this.mine(side)) {
      const last = before.get(f.recruit.id);
      if (!last || last === f.pose || clicks > 3) continue;
      if (f.pose === 'ready' || f.pose === 'aim') { this.sound.drill(f.x, f.z); clicks++; }
      if (f.pose === 'reload') { this.sound.ramrod(f.x, f.z); clicks++; }
    }
  }

  private living(): Figure[] { return [...this.army.figures.values()].filter((f) => f.visible && f.deadFor === null); }
  /** The men you can command now. */
  mine(side: Side): Figure[] { return this.living().filter((f) => f.recruit.side === side && !f.routing); }

  render(dt: number, time: number, selected: Set<number>, pan: Point) {
    this.keepSmooth(dt);
    dt = Math.min(dt, 0.1);
    wind.time.value = time;
    this.zoom += (this.zoomGoal - this.zoom) * (1 - Math.exp(-dt * 10));
    const speed = 12 + this.zoom * 0.75;
    this.focus.x = THREE.MathUtils.clamp(this.focus.x + pan.x * speed * dt, -MAP.halfWidth, MAP.halfWidth);
    this.focus.z = THREE.MathUtils.clamp(this.focus.z + pan.z * speed * dt, -MAP.halfDepth, MAP.halfDepth);
    // Lower the camera as it comes closer, to look along the ranks rather than down on hats.
    const tilt = THREE.MathUtils.degToRad(THREE.MathUtils.mapLinear(Math.sqrt(this.zoom), Math.sqrt(NEAREST), Math.sqrt(FARTHEST), 24, 60));
    const height = groundHeight(this.focus.x, this.focus.z) + 1;
    this.camera.position.set(this.focus.x, height + Math.sin(tilt) * this.zoom, this.focus.z + Math.cos(tilt) * this.zoom);
    this.camera.lookAt(this.focus.x, height, this.focus.z);
    this.camera.updateMatrixWorld();
    this.aimSun();

    // Several updates can arrive between two frames; the fog only needs the latest.
    if (this.lookout) this.fog.look(this.lookout === 'everywhere' ? null : this.living().filter((f) => f.recruit.side === this.lookout && f.recruit.role !== 'gun').map((f) => ({ x: f.toX, z: f.toZ })));
    this.lookout = null;
    this.fog.animate(dt);
    this.army.animate(dt, selected, this.zoom < CLOSE_UP);
    this.smoke.animate(dt, this.renderer.domElement.height, FIELD_OF_VIEW);
    this.sound.ear = { ...this.focus, zoom: this.zoom };
    const walkers = this.living().filter((f) => f.speed > 1.2 && Math.hypot(f.x - this.focus.x, f.z - this.focus.z) < 40);
    this.sound.footsteps(time, walkers.map((f) => ({ x: f.x, z: f.z, mounted: f.recruit.type === 'cavalry' })));
    this.renderer.render(this.scene, this.camera);
  }

  /** Keeps the sharp shadow area on what the camera sees. */
  private aimSun() {
    const reach = Math.min(95, 14 + this.zoom * 1.05);
    const step = (reach * 2) / 2048 * 8; // move in steps so shadow edges don't shimmer
    const x = Math.round(this.focus.x / step) * step, z = Math.round((this.focus.z - this.zoom * 0.12) / step) * step;
    this.sun.position.set(x - 48, 62, z + 26);
    this.sun.target.position.set(x, 0, z);
    const camera = this.sun.shadow.camera;
    Object.assign(camera, { left: -reach, right: reach, top: reach, bottom: -reach, near: 1, far: 190 });
    camera.updateProjectionMatrix();
  }

  /** The map position under a screen point, or null if it is off the map. */
  groundAt(screenX: number, screenY: number): Point | null {
    this.raycaster.setFromCamera(new THREE.Vector2((screenX / innerWidth) * 2 - 1, 1 - (screenY / innerHeight) * 2), this.camera);
    const hit = this.raycaster.intersectObject(this.ground)[0];
    return hit ? { x: hit.point.x, z: hit.point.z } : null;
  }

  private onScreen(f: Figure, up: number): { x: number; y: number } {
    const p = new THREE.Vector3(f.x, f.y + up, f.z).project(this.camera);
    return { x: ((p.x + 1) / 2) * innerWidth, y: ((1 - p.y) / 2) * innerHeight };
  }

  figureAt(screenX: number, screenY: number): Figure | null {
    const unit = innerHeight / (2 * Math.tan(THREE.MathUtils.degToRad(FIELD_OF_VIEW) / 2) * this.zoom); // pixels per map unit
    let best: Figure | null = null;
    let bestDistance = 1;
    for (const f of this.living()) {
      const big = f.recruit.type === 'cavalry' || f.recruit.role === 'gun';
      const p = this.onScreen(f, big ? 1.2 : 0.95);
      const d = Math.hypot(p.x - screenX, (p.y - screenY) * (big ? 1 : 0.65)) / Math.max(9, unit * (big ? 1.3 : 0.62));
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

/** Pan direction from the mouse resting at a screen edge. */
export function edgePan(mouse: { x: number; y: number }): Point {
  return {
    x: mouse.x <= EDGE ? -1 : mouse.x >= innerWidth - EDGE ? 1 : 0,
    z: mouse.y <= EDGE ? -1 : mouse.y >= innerHeight - EDGE ? 1 : 0,
  };
}
