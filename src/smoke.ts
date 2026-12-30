// Powder smoke, muzzle flashes, dust and cannonballs.
import * as THREE from 'three';
import { wind } from './flags';
import { randomFrom } from './map';
import { SMOKE } from './powder';

const MOST = 2600;
const DRIFT = 2.4 * SMOKE.drift; // puffs slow down in the air by the first, so they settle at the same speed as the smoke men hide in
interface Puff { x: number; y: number; z: number; vx: number; vy: number; vz: number; age: number; life: number; from: number; to: number; shade: number; strength: number; seed: number; lift?: number }

export class Smoke {
  readonly group = new THREE.Group();
  private readonly puffs: Puff[] = [];
  private readonly places = new Float32Array(MOST * 3);
  private readonly looks = new Float32Array(MOST * 3); // size, opacity, shade (2 means flame)
  private readonly fates = new Float32Array(MOST * 2); // age from 0 to 1, and what makes each puff different
  private readonly geometry = new THREE.BufferGeometry();
  private readonly material: THREE.ShaderMaterial;
  private readonly balls: { mesh: THREE.Mesh; from: THREE.Vector3; to: THREE.Vector3; t: number; land: () => void; lob?: { seconds: number; high: number } }[] = [];

  /** How brightly the sky lights the smoke. */
  set daylight(light: number) { this.material.uniforms.daylight.value = light; }

  /** Draws only every third puff, a little larger to make up for it. How well men can see through the smoke stays the same. */
  thin = false;

  constructor() {
    this.geometry.setAttribute('position', new THREE.BufferAttribute(this.places, 3));
    this.geometry.setAttribute('look', new THREE.BufferAttribute(this.looks, 3));
    this.geometry.setAttribute('fate', new THREE.BufferAttribute(this.fates, 2));
    this.material = new THREE.ShaderMaterial({
      transparent: true, depthWrite: false,
      uniforms: { daylight: { value: 1 }, pixels: { value: 800 }, billows: { value: billowTexture() } },
      vertexShader: `
        attribute vec3 look; attribute vec2 fate; varying vec3 vLook; varying vec2 vFate; uniform float pixels;
        void main() {
          vLook = look; vFate = fate;
          vec4 view = modelViewMatrix * vec4(position, 1.0);
          gl_PointSize = look.x * pixels / -view.z; gl_Position = projectionMatrix * view;
        }`,
      // Each puff is a ball of layered noise that churns, thins from the edges and is lit from the upper left.
      fragmentShader: `
        varying vec3 vLook; varying vec2 vFate; uniform sampler2D billows; uniform float daylight;
        float thickness(vec2 p) {
          float turn = vFate.y * 6.28 + vFate.x * (vFate.y - 0.5) * 1.6;
          vec2 q = mat2(cos(turn), -sin(turn), sin(turn), cos(turn)) * p;
          vec2 home = vec2(vFate.y * 7.1, vFate.y * 3.7);
          float big = texture2D(billows, q * 0.13 + home + vFate.x * 0.035).r;
          float fine = texture2D(billows, q * 0.37 - home - vFate.x * 0.07).r;
          float ball = 1.0 - dot(p, p);
          return ball * 1.15 + (big - 0.5) * 1.5 + (fine - 0.5) * 0.65 - 0.12 - vFate.x * 0.42;
        }
        void main() {
          vec2 p = gl_PointCoord * 2.0 - 1.0;
          if (vLook.z > 1.5) {
            float flame = smoothstep(1.0, 0.0, length(p) + (texture2D(billows, p * 0.3 + vFate.y * 5.0).r - 0.5) * 0.9);
            gl_FragColor = vec4(mix(vec3(1.0, 0.38, 0.07), vec3(1.0, 0.96, 0.75), flame), flame * vLook.y);
            return;
          }
          float here = thickness(p);
          float edge = 1.0 - smoothstep(0.65, 1.0, length(p));
          float alpha = smoothstep(0.0, 0.75, here) * edge * vLook.y;
          if (alpha < 0.004) discard;
          float lit = clamp((here - thickness(p + vec2(-0.2, -0.24))) * 0.75 + 0.5, 0.0, 1.0);
          vec3 color = mix(vec3(0.43, 0.45, 0.5), vec3(1.0, 0.97, 0.91), lit) * vLook.z * daylight;
          gl_FragColor = vec4(color, alpha);
        }`,
    });
    const points = new THREE.Points(this.geometry, this.material);
    points.frustumCulled = false;
    this.group.add(points);
  }

  private add(puff: Omit<Puff, 'age' | 'seed'>) {
    if (this.thin && puff.shade < 2) {
      if (Math.random() > 1 / 3) return;
      puff = { ...puff, to: puff.to * 1.35 };
    }
    if (this.puffs.length < MOST) this.puffs.push({ ...puff, age: 0, seed: Math.random() });
  }

  shot(at: THREE.Vector3, heading: number, cannon: boolean) {
    const fx = Math.sin(heading), fz = Math.cos(heading);
    const scale = cannon ? 2.4 : 1;
    this.add({ x: at.x + fx * 0.2, y: at.y, z: at.z + fz * 0.2, vx: fx * 2, vy: 0, vz: fz * 2, life: 0.09, from: 0.55 * scale, to: 0.9 * scale, shade: 2, strength: 1 });
    // First a fast jet from the muzzle, then slower rolling smoke that hangs and drifts.
    for (let i = 0; i < (cannon ? 22 : 7); i++) {
      const jet = i < (cannon ? 9 : 3);
      const push = (jet ? 7 + Math.random() * 7 : 1 + Math.random() * 3.6) * (cannon ? 1.7 : 1), stray = (Math.random() - 0.5) * (cannon ? 2.6 : 1);
      this.add({
        x: at.x + fx * 0.3, y: at.y, z: at.z + fz * 0.3, vx: fx * push + fz * stray, vy: 0.1 + Math.random() * 0.45, vz: fz * push - fx * stray,
        life: (jet ? 2 : 7) + Math.random() * 5 * (cannon ? 1.4 : 1), from: (jet ? 0.25 : 0.4) * scale, to: (jet ? 1.8 : 3.6) * (0.8 + Math.random() * 0.7) * scale,
        shade: 0.9 + Math.random() * 0.1, strength: jet ? 0.62 : 0.78,
      });
    }
    if (cannon) this.dust(new THREE.Vector3(at.x, at.y - 1, at.z), 8);
  }

  /** A thin gray column rises from a hearth. */
  chimney(at: THREE.Vector3) {
    this.add({ x: at.x + (Math.random() - 0.5) * 0.2, y: at.y, z: at.z + (Math.random() - 0.5) * 0.2, vx: 0, vy: 0.7, vz: 0, lift: 1.7, life: 4.5 + Math.random() * 3, from: 0.35, to: 1.9 + Math.random() * 0.8, shade: 0.72, strength: 0.34 });
  }

  /** Someone breathes out in the cold. Powder smoke goes first when there is a lot in the air. */
  breath(x: number, y: number, z: number, fx: number, fz: number, size: number) {
    if (this.thin || this.puffs.length > MOST * 0.6) return;
    for (let i = 0; i < 2; i++) this.add({ x, y, z, vx: fx * (0.5 + i * 0.45), vy: 0.12, vz: fz * (0.5 + i * 0.45), life: 1 + Math.random() * 0.6, from: 0.05 * size, to: (0.42 + Math.random() * 0.2) * size, shade: 1.15, strength: 0.6 });
  }

  dust(at: THREE.Vector3, amount: number) {
    for (let i = 0; i < amount; i++) {
      const a = Math.random() * 6.28, out = Math.random() * 2;
      this.add({ x: at.x, y: at.y + 0.1, z: at.z, vx: Math.cos(a) * out, vy: 1 + Math.random() * 2.5, vz: Math.sin(a) * out, life: 0.9 + Math.random(), from: 0.3, to: 1.4, shade: 0.42, strength: 0.4 });
    }
  }

  /** Earth thrown high into the air. */
  private dirt(at: THREE.Vector3) {
    this.dust(at, 10);
    for (let i = 0; i < 16; i++) {
      const a = Math.random() * 6.28, out = Math.random() * 1.8;
      this.add({ x: at.x, y: at.y + 0.2, z: at.z, vx: Math.cos(a) * out, vy: 4 + Math.random() * 7, vz: Math.sin(a) * out, life: 0.7 + Math.random() * 0.9, from: 0.35, to: 1.5, shade: 0.2, strength: 0.75 });
    }
  }
  /** `land` is called when it comes down. */
  cannonball(from: THREE.Vector3, to: THREE.Vector3, land: () => void) {
    const mesh = new THREE.Mesh(BALL, IRON);
    this.group.add(mesh);
    this.balls.push({ mesh, from, to, t: 0, land });
  }

  /** A shell that climbs high and comes down after so many seconds. What it does there is up to `burst`. */
  shell(from: THREE.Vector3, to: THREE.Vector3, seconds: number) {
    const mesh = new THREE.Mesh(BALL, IRON);
    mesh.scale.setScalar(1.5);
    this.group.add(mesh);
    this.balls.push({ mesh, from, to, t: 0, land: () => {}, lob: { seconds, high: 9 + from.distanceTo(to) * 0.24 } });
  }
  burst(at: THREE.Vector3) {
    for (let i = 0; i < 5; i++) this.add({ x: at.x + Math.random() - 0.5, y: at.y + 0.5 + Math.random() * 0.8, z: at.z + Math.random() - 0.5, vx: 0, vy: 2, vz: 0, life: 0.12 + Math.random() * 0.1, from: 1, to: 2.8, shade: 2, strength: 1 });
    for (let i = 0; i < 16; i++) {
      const a = Math.random() * 6.28, out = 2 + Math.random() * 5;
      this.add({ x: at.x, y: at.y + 0.5, z: at.z, vx: Math.cos(a) * out, vy: 1 + Math.random() * 3, vz: Math.sin(a) * out, life: 2.5 + Math.random() * 3, from: 0.6, to: 2.8 + Math.random() * 1.6, shade: 0.45 + Math.random() * 0.2, strength: 0.7 });
    }
    this.dirt(at);
  }

  clear() {
    this.puffs.length = 0;
    for (const ball of this.balls) ball.mesh.removeFromParent();
    this.balls.length = 0;
  }

  animate(dt: number, viewHeight: number, fieldOfView: number) {
    this.material.uniforms.pixels.value = viewHeight / (2 * Math.tan(THREE.MathUtils.degToRad(fieldOfView) / 2));
    const drift = wind.direction.value;
    for (let i = this.balls.length - 1; i >= 0; i--) {
      const ball = this.balls[i];
      ball.t += ball.lob ? dt / ball.lob.seconds : (dt * 190) / Math.max(10, ball.from.distanceTo(ball.to));
      ball.mesh.position.lerpVectors(ball.from, ball.to, Math.min(1, ball.t));
      ball.mesh.position.y += Math.sin(Math.min(1, ball.t) * Math.PI) * (ball.lob?.high ?? 1.6);
      if (ball.t < 1) continue;
      if (!ball.lob) this.dirt(ball.to);
      ball.land();
      ball.mesh.removeFromParent();
      this.balls.splice(i, 1);
    }
    // Far puffs first, so near ones cover them.
    this.puffs.sort((a, b) => a.z - b.z);
    let n = 0;
    for (let i = 0; i < this.puffs.length; i++) {
      const p = this.puffs[i];
      p.age += dt;
      if (p.age >= p.life) { this.puffs.splice(i--, 1); continue; }
      const slow = Math.exp(-dt * 2.4);
      p.vx = p.vx * slow + drift.x * dt * DRIFT; p.vz = p.vz * slow + drift.y * dt * DRIFT; p.vy = p.vy * slow + (p.lift ?? 0) * dt;
      p.x += p.vx * dt; p.y += p.vy * dt; p.z += p.vz * dt;
      const t = p.age / p.life;
      this.places.set([p.x, p.y, p.z], n * 3);
      this.looks.set([p.from + (p.to - p.from) * Math.sqrt(t), p.strength * (1 - t * t) * Math.min(1, p.age * 25 + 0.3), p.shade], n * 3);
      this.fates.set([t, p.seed], n * 2);
      n++;
    }
    this.geometry.setDrawRange(0, n);
    this.geometry.attributes.position.needsUpdate = this.geometry.attributes.look.needsUpdate = this.geometry.attributes.fate.needsUpdate = true;
  }
}
const BALL = new THREE.SphereGeometry(0.16, 12, 9);
const IRON = new THREE.MeshStandardMaterial({ color: 0x1b1b1d, roughness: 0.5 });

/** A repeating cloud pattern: several sizes of smooth noise added together. */
export function billowTexture(): THREE.DataTexture {
  const size = 256, pixels = new Uint8Array(size * size * 4);
  const random = randomFrom(99);
  const layers = [8, 16, 32, 64].map((cells) => ({ cells, values: Array.from({ length: cells * cells }, random) }));
  const smooth = (t: number) => t * t * (3 - 2 * t);
  for (let y = 0; y < size; y++) for (let x = 0; x < size; x++) {
    let sum = 0, weight = 0.5;
    for (const { cells, values } of layers) {
      const u = (x / size) * cells, v = (y / size) * cells;
      const x0 = Math.floor(u), y0 = Math.floor(v), fx = smooth(u - x0), fy = smooth(v - y0);
      const at = (i: number, j: number) => values[(j % cells) * cells + (i % cells)];
      const top = at(x0, y0) * (1 - fx) + at(x0 + 1, y0) * fx, bottom = at(x0, y0 + 1) * (1 - fx) + at(x0 + 1, y0 + 1) * fx;
      sum += (top * (1 - fy) + bottom * fy) * weight;
      weight /= 2;
    }
    pixels.fill((sum / 0.9375) * 255, (y * size + x) * 4, (y * size + x) * 4 + 3);
  }
  const texture = new THREE.DataTexture(pixels, size, size);
  texture.wrapS = texture.wrapT = THREE.RepeatWrapping;
  texture.magFilter = THREE.LinearFilter;
  texture.minFilter = THREE.LinearMipmapLinearFilter;
  texture.generateMipmaps = true;
  texture.needsUpdate = true;
  return texture;
}
