// Powder smoke, muzzle flashes, dust and cannonballs.
import * as THREE from 'three';
import { wind } from './flags';

const MOST = 2600;
interface Puff { x: number; y: number; z: number; vx: number; vy: number; vz: number; age: number; life: number; from: number; to: number; shade: number; strength: number }

export class Smoke {
  readonly group = new THREE.Group();
  private readonly puffs: Puff[] = [];
  private readonly places = new Float32Array(MOST * 3);
  private readonly looks = new Float32Array(MOST * 3); // size, opacity, shade (2 means flame)
  private readonly geometry = new THREE.BufferGeometry();
  private readonly material: THREE.ShaderMaterial;
  private readonly balls: { mesh: THREE.Mesh; from: THREE.Vector3; to: THREE.Vector3; t: number }[] = [];

  constructor() {
    this.geometry.setAttribute('position', new THREE.BufferAttribute(this.places, 3));
    this.geometry.setAttribute('look', new THREE.BufferAttribute(this.looks, 3));
    this.material = new THREE.ShaderMaterial({
      transparent: true, depthWrite: false,
      uniforms: { pixels: { value: 800 } },
      vertexShader: `
        attribute vec3 look; varying vec3 vLook; varying float vSeed; uniform float pixels;
        void main() {
          vLook = look; vSeed = fract(position.x * 3.1 + position.z * 1.7);
          vec4 view = modelViewMatrix * vec4(position, 1.0);
          gl_PointSize = look.x * pixels / -view.z; gl_Position = projectionMatrix * view;
        }`,
      fragmentShader: `
        varying vec3 vLook; varying float vSeed;
        void main() {
          vec2 p = gl_PointCoord * 2.0 - 1.0;
          float a = atan(p.y, p.x);
          float r = length(p) * (1.0 + 0.12 * sin(a * 3.0 + vSeed * 20.0) + 0.08 * sin(a * 7.0 + vSeed * 50.0));
          float body = smoothstep(1.0, 0.1, r);
          vec3 color = vLook.z > 1.5 ? mix(vec3(1.0, 0.45, 0.1), vec3(1.0, 0.95, 0.7), body)
                                     : vec3(vLook.z) * (0.86 + 0.2 * smoothstep(0.7, -0.8, p.y));
          gl_FragColor = vec4(color, body * vLook.y);
        }`,
    });
    const points = new THREE.Points(this.geometry, this.material);
    points.frustumCulled = false;
    this.group.add(points);
  }

  private add(puff: Omit<Puff, 'age'>) { if (this.puffs.length < MOST) this.puffs.push({ ...puff, age: 0 }); }

  shot(at: THREE.Vector3, heading: number, cannon: boolean) {
    const fx = Math.sin(heading), fz = Math.cos(heading);
    const scale = cannon ? 2.4 : 1;
    this.add({ x: at.x + fx * 0.2, y: at.y, z: at.z + fz * 0.2, vx: fx * 2, vy: 0, vz: fz * 2, life: 0.09, from: 0.55 * scale, to: 0.9 * scale, shade: 2, strength: 1 });
    for (let i = 0; i < (cannon ? 18 : 6); i++) {
      const push = (1 + Math.random() * 3.4) * (cannon ? 2 : 1), stray = (Math.random() - 0.5) * (cannon ? 2.4 : 0.9);
      this.add({
        x: at.x + fx * 0.3, y: at.y, z: at.z + fz * 0.3, vx: fx * push + fz * stray, vy: 0.15 + Math.random() * 0.5, vz: fz * push - fx * stray,
        life: 2.6 + Math.random() * 2.8 * (cannon ? 1.4 : 1), from: 0.3 * scale, to: (2.1 + Math.random() * 1.7) * scale, shade: 0.86 + Math.random() * 0.1, strength: 0.5,
      });
    }
  }

  dust(at: THREE.Vector3, amount: number) {
    for (let i = 0; i < amount; i++) {
      const a = Math.random() * 6.28, out = Math.random() * 2;
      this.add({ x: at.x, y: at.y + 0.1, z: at.z, vx: Math.cos(a) * out, vy: 1 + Math.random() * 2.5, vz: Math.sin(a) * out, life: 0.9 + Math.random(), from: 0.3, to: 1.4, shade: 0.42, strength: 0.4 });
    }
  }

  cannonball(from: THREE.Vector3, to: THREE.Vector3) {
    const mesh = new THREE.Mesh(BALL, IRON);
    this.group.add(mesh);
    this.balls.push({ mesh, from, to, t: 0 });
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
      ball.t += (dt * 190) / Math.max(10, ball.from.distanceTo(ball.to));
      ball.mesh.position.lerpVectors(ball.from, ball.to, Math.min(1, ball.t));
      ball.mesh.position.y += Math.sin(Math.min(1, ball.t) * Math.PI) * 1.6;
      if (ball.t < 1) continue;
      this.dust(ball.to, 12);
      ball.mesh.removeFromParent();
      this.balls.splice(i, 1);
    }
    let n = 0;
    for (let i = this.puffs.length - 1; i >= 0; i--) {
      const p = this.puffs[i];
      p.age += dt;
      if (p.age >= p.life) { this.puffs[i] = this.puffs[this.puffs.length - 1]; this.puffs.pop(); continue; }
      const slow = Math.exp(-dt * 1.9);
      p.vx = p.vx * slow + drift.x * dt * 0.9; p.vz = p.vz * slow + drift.y * dt * 0.9; p.vy *= slow;
      p.x += p.vx * dt; p.y += p.vy * dt; p.z += p.vz * dt;
      const t = p.age / p.life;
      this.places.set([p.x, p.y, p.z], n * 3);
      this.looks.set([p.from + (p.to - p.from) * Math.sqrt(t), p.strength * (1 - t) * Math.min(1, p.age * 25 + 0.3), p.shade], n * 3);
      n++;
    }
    this.geometry.setDrawRange(0, n);
    this.geometry.attributes.position.needsUpdate = this.geometry.attributes.look.needsUpdate = true;
  }
}
const BALL = new THREE.SphereGeometry(0.16, 12, 9);
const IRON = new THREE.MeshStandardMaterial({ color: 0x1b1b1d, roughness: 0.5 });
