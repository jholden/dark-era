// What snow and sand show: men and horses leave tracks in both, and in the cold their breath steams.
import * as THREE from 'three';
import type { Figure } from './army';
import type { FogOfWar } from './fog';
import { RIVER, type Ground } from './map';
import { groundHeight } from './landscape';
import { SADDLE } from './figures';
import type { Smoke } from './smoke';
import { isMounted } from './sim';

const MOST = 12000; // pairs of prints; after that, new ones take the place of the oldest
const APART = { foot: 1.46, horse: 1.15 }; // from one pair of prints to the next
const LOST = 4; // a man who has moved farther than this was out of sight, so nobody knows where he walked
const STEAMS = { near: 38, still: 3.6, marching: 1.9 }; // how close the camera has to be, and seconds between breaths

export class Winter {
  readonly prints: THREE.InstancedMesh;
  private next = 0;
  private walked = new WeakMap<Figure, { x: number; z: number; breath: number }>();

  constructor(fog: FogOfWar) {
    const print = (side: number) => new THREE.PlaneGeometry(0.17, 0.4).rotateX(-Math.PI / 2).translate(side * 0.11, 0, side * APART.foot / 4);
    const [left, right] = [print(-1), print(1)], pair = left.clone();
    for (const name of ['position', 'normal', 'uv']) {
      const [a, b] = [left, right].map((g) => g.getAttribute(name) as THREE.BufferAttribute);
      pair.setAttribute(name, new THREE.BufferAttribute(new Float32Array([...a.array, ...b.array]), a.itemSize));
    }
    const corners = [...left.index!.array];
    pair.setIndex([...corners, ...corners.map((i) => i + left.getAttribute('position').count)]);
    const material = fog.apply(new THREE.MeshStandardMaterial({ map: sole(), color: 0x8b97aa, roughness: 1, transparent: true, opacity: 0.42, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -3, polygonOffsetUnits: -3 }));
    this.prints = new THREE.InstancedMesh(pair, material, MOST);
    this.prints.count = 0;
    this.prints.frustumCulled = false;
    this.prints.receiveShadow = true;
  }

  clear() {
    this.prints.count = this.next = 0;
    this.walked = new WeakMap();
  }

  /** Tracks in sand are only a darker shade of it. */
  tint(desert: boolean) { (this.prints.material as THREE.MeshStandardMaterial).color.set(desert ? 0x8a6a40 : 0x8b97aa); }

  animate(men: Figure[], dt: number, ground: Ground, smoke: Smoke, focus: { x: number; z: number }, zoom: number) {
    for (const f of men) {
      if (!f.visible || Number.isNaN(f.x) || f.recruit.role === 'gun') continue;
      let last = this.walked.get(f);
      if (!last) this.walked.set(f, last = { x: f.x, z: f.z, breath: Math.random() * STEAMS.still });
      const mounted = isMounted(f.recruit.type), away = Math.hypot(f.x - last.x, f.z - last.z);
      if (away > (mounted ? APART.horse : APART.foot)) {
        if (away < LOST) this.tread(last, f, mounted, ground);
        last.x = f.x;
        last.z = f.z;
      }
      if (!ground.spec.snowy) continue;
      last.breath -= dt;
      if (last.breath > 0) continue;
      last.breath = (f.speed > 1 ? STEAMS.marching : STEAMS.still) * (0.8 + Math.random() * 0.4);
      if (zoom > STEAMS.near || Math.hypot(f.x - focus.x, f.z - focus.z) > STEAMS.near) continue;
      const tall = f.recruit.height, fx = Math.sin(f.heading), fz = Math.cos(f.heading);
      smoke.breath(f.x + fx * 0.2, f.y + (1.56 - (f.kneeling ? 0.55 : 0) + (mounted ? SADDLE : 0)) * tall, f.z + fz * 0.2, fx, fz, 1);
      if (mounted) smoke.breath(f.x + fx * 1.45, f.y + 1.55 * tall, f.z + fz * 1.45, fx, fz, 1.6);
    }
  }

  /** Presses a pair of prints into the snow halfway along a step, lying flat against the slope. */
  private tread(from: { x: number; z: number }, to: { x: number; z: number }, mounted: boolean, ground: Ground) {
    const x = (from.x + to.x) / 2, z = (from.z + to.z) / 2;
    if (ground.iceDepth({ x, z }) < 1.02 || ground.toRiver({ x, z }) < RIVER.half + 0.8) return;
    const long = Math.hypot(to.x - from.x, to.z - from.z), dx = (to.x - from.x) / long, dz = (to.z - from.z) / long;
    ahead.set(dx, (groundHeight(x + dx * 0.5, z + dz * 0.5) - groundHeight(x - dx * 0.5, z - dz * 0.5)), dz).normalize();
    aside.set(dz, (groundHeight(x + dz * 0.3, z - dx * 0.3) - groundHeight(x - dz * 0.3, z + dx * 0.3)) / 0.6, -dx).normalize();
    up.crossVectors(ahead, aside).normalize();
    matrix.makeBasis(aside, up, ahead).scale(mounted ? HOOVES : BOOTS).setPosition(x, groundHeight(x, z) + 0.035, z);
    this.prints.setMatrixAt(this.next, matrix);
    this.prints.instanceMatrix.addUpdateRange(this.next * 16, 16);
    this.prints.instanceMatrix.needsUpdate = true;
    this.prints.count = Math.max(this.prints.count, this.next + 1);
    this.next = (this.next + 1) % MOST;
  }
}
const ahead = new THREE.Vector3(), aside = new THREE.Vector3(), up = new THREE.Vector3(), matrix = new THREE.Matrix4();
const BOOTS = new THREE.Vector3(1, 1, 1), HOOVES = new THREE.Vector3(1.5, 1, 0.75);

/** The print of a boot, with soft edges. */
function sole(): THREE.CanvasTexture {
  const canvas = Object.assign(document.createElement('canvas'), { width: 32, height: 64 }), pen = canvas.getContext('2d')!;
  pen.fillStyle = '#fff';
  pen.filter = 'blur(2px)';
  for (const [y, w, h] of [[23, 9.5, 17], [50, 7.5, 8.5]]) { pen.beginPath(); pen.ellipse(16, y, w, h, 0, 0, 7); pen.fill(); }
  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  return texture;
}
