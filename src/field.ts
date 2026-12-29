// Draws the battlefield and converts between screen and map positions.
import * as THREE from 'three';
import { Regiment } from './regiment';
import { HILL, MAP, distance, type Point, type Shot, type Side, type Unit } from './sim';

const HILL_HEIGHT = 6;
const CAMERA_TILT = THREE.MathUtils.degToRad(56);
const PAN_SPEED = 45;
const EDGE = 12;
const SMOKE_SECONDS = 1.6;
const DEFAULT_ZOOM = 52;
const PICK_RADIUS_PX = 40;

function groundHeight(x: number, z: number): number {
  const t = Math.min(1, distance({ x, z }, HILL) / (HILL.radius * 1.6));
  return HILL_HEIGHT * (1 - t * t * (3 - 2 * t));
}

export class Field {
  private readonly renderer: THREE.WebGLRenderer;
  private readonly scene = new THREE.Scene();
  private readonly camera = new THREE.PerspectiveCamera(42, 1, 1, 400);
  private readonly ground: THREE.Mesh;
  private readonly regiments = new Map<number, Regiment>();
  private readonly smoke: { mesh: THREE.Mesh; age: number }[] = [];
  private readonly raycaster = new THREE.Raycaster();
  private focus: Point = { x: 0, z: 0 };
  private zoom = DEFAULT_ZOOM;

  constructor(canvas: HTMLCanvasElement) {
    this.renderer = new THREE.WebGLRenderer({ canvas, antialias: true });
    this.renderer.shadowMap.enabled = true;
    this.scene.background = new THREE.Color(0x1d2119);
    this.scene.add(new THREE.HemisphereLight(0xe8eeff, 0x55603c, 1.6));
    const sun = new THREE.DirectionalLight(0xffe2b0, 2.6);
    sun.position.set(-50, 70, 35);
    sun.castShadow = true;
    sun.shadow.mapSize.set(2048, 2048);
    Object.assign(sun.shadow.camera, { left: -90, right: 90, top: 70, bottom: -70, far: 220 });
    this.scene.add(sun);
    this.ground = this.buildTerrain();
    addEventListener('resize', () => this.resize());
    this.resize();
  }

  private buildTerrain(): THREE.Mesh {
    const geometry = new THREE.PlaneGeometry(MAP.halfWidth * 2 + 10, MAP.halfDepth * 2 + 10, 150, 100).rotateX(-Math.PI / 2);
    const position = geometry.attributes.position;
    const colors: number[] = [];
    const color = new THREE.Color();
    for (let i = 0; i < position.count; i++) {
      const x = position.getX(i), z = position.getZ(i);
      position.setY(i, groundHeight(x, z));
      const mottle = Math.sin(x * 0.23 + Math.sin(z * 0.31) * 2) * Math.cos(z * 0.19 + x * 0.07);
      color.set(0x6f7d45).lerp(new THREE.Color(0x8f8a52), 0.5 + mottle * 0.5);
      colors.push(color.r, color.g, color.b);
    }
    geometry.setAttribute('color', new THREE.Float32BufferAttribute(colors, 3));
    geometry.computeVertexNormals();
    const ground = new THREE.Mesh(geometry, new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 1 }));
    ground.receiveShadow = true;
    ground.renderOrder = -2;

    // The capture zone: a ring draped over the slope, and a flag at the top.
    const ringGeometry = new THREE.RingGeometry(HILL.radius - 0.35, HILL.radius, 72).rotateX(-Math.PI / 2);
    const ringPosition = ringGeometry.attributes.position;
    for (let i = 0; i < ringPosition.count; i++) {
      ringPosition.setY(i, groundHeight(ringPosition.getX(i) + HILL.x, ringPosition.getZ(i) + HILL.z) + 0.2);
    }
    const ring = new THREE.Mesh(ringGeometry, new THREE.MeshBasicMaterial({ color: 0xd9a441 }));
    ring.position.set(HILL.x, 0, HILL.z);
    const pole = new THREE.Mesh(new THREE.CylinderGeometry(0.1, 0.1, 6), new THREE.MeshStandardMaterial({ color: 0x3b2a1c }));
    pole.position.set(HILL.x, HILL_HEIGHT + 3, HILL.z);
    const flag = new THREE.Mesh(new THREE.BoxGeometry(2.6, 1.6, 0.08), new THREE.MeshStandardMaterial({ color: 0xd9a441 }));
    flag.position.set(HILL.x + 1.35, HILL_HEIGHT + 5.1, HILL.z);
    pole.castShadow = flag.castShadow = true;
    this.scene.add(ground, ring, pole, flag);
    return ground;
  }

  private resize() {
    this.renderer.setPixelRatio(Math.min(devicePixelRatio, 2));
    this.renderer.setSize(innerWidth, innerHeight, false);
    this.camera.aspect = innerWidth / innerHeight;
    this.camera.updateProjectionMatrix();
  }

  lookAt(p: Point) { this.focus = { ...p }; }
  zoomBy(wheelDelta: number) {
    this.zoom = THREE.MathUtils.clamp(this.zoom * Math.exp(wheelDelta * 0.001), 25, 95);
  }

  setUnits(units: Unit[], coats: Record<Side, number>) {
    const alive = new Set(units.map((u) => u.id));
    for (const [id, regiment] of this.regiments) {
      if (alive.has(id)) continue;
      regiment.dispose();
      this.regiments.delete(id);
    }
    for (const unit of units) {
      const regiment = this.regiments.get(unit.id);
      if (regiment) regiment.unit = unit;
      else {
        const created = new Regiment(unit, coats[unit.side]);
        this.regiments.set(unit.id, created);
        this.scene.add(created.root);
      }
    }
  }

  showShots(shots: Shot[]) {
    for (const shot of shots) {
      const regiment = this.regiments.get(shot.from);
      if (!regiment || regiment.unit.type === 'cavalry') continue; // sabres don't smoke
      const { heading } = regiment.unit;
      const puffs = regiment.unit.type === 'artillery' ? [-1.4, 1.4] : [-2.2, -0.7, 0.7, 2.2];
      for (const across of puffs) {
        const mesh = new THREE.Mesh(smokeGeometry, new THREE.MeshBasicMaterial({ color: 0xe8e5dc, transparent: true, depthWrite: false }));
        mesh.position.copy(regiment.root.position);
        mesh.position.x += Math.sin(heading) * 2.6 + Math.cos(heading) * across;
        mesh.position.z += Math.cos(heading) * 2.6 - Math.sin(heading) * across;
        mesh.position.y += 1;
        this.scene.add(mesh);
        this.smoke.push({ mesh, age: 0 });
      }
    }
  }

  clear() { this.setUnits([], { attacker: 0, defender: 0 }); }

  render(dt: number, time: number, selected: Set<number>, pan: Point) {
    this.focus.x = THREE.MathUtils.clamp(this.focus.x + pan.x * PAN_SPEED * dt, -MAP.halfWidth, MAP.halfWidth);
    this.focus.z = THREE.MathUtils.clamp(this.focus.z + pan.z * PAN_SPEED * dt, -MAP.halfDepth, MAP.halfDepth);
    this.camera.position.set(
      this.focus.x, Math.sin(CAMERA_TILT) * this.zoom, this.focus.z + Math.cos(CAMERA_TILT) * this.zoom,
    );
    this.camera.lookAt(this.focus.x, 0, this.focus.z);
    this.camera.updateMatrixWorld();

    for (const [id, regiment] of this.regiments) {
      const { x, z } = regiment.root.position;
      regiment.update(dt, groundHeight(x, z), this.camera, selected.has(id), time);
    }
    for (let i = this.smoke.length - 1; i >= 0; i--) {
      const puff = this.smoke[i];
      puff.age += dt;
      const t = puff.age / SMOKE_SECONDS;
      const material = puff.mesh.material as THREE.MeshBasicMaterial;
      if (t >= 1) {
        material.dispose();
        puff.mesh.removeFromParent();
        this.smoke.splice(i, 1);
        continue;
      }
      puff.mesh.scale.setScalar(0.5 + t * 1.3);
      puff.mesh.position.y += dt * 0.8;
      material.opacity = 0.7 * (1 - t);
    }
    this.renderer.render(this.scene, this.camera);
  }

  /** The map position under a screen point, or null if it is off the map. */
  groundAt(screenX: number, screenY: number): Point | null {
    const ndc = new THREE.Vector2((screenX / innerWidth) * 2 - 1, 1 - (screenY / innerHeight) * 2);
    this.raycaster.setFromCamera(ndc, this.camera);
    const hit = this.raycaster.intersectObject(this.ground)[0];
    return hit ? { x: hit.point.x, z: hit.point.z } : null;
  }

  private screenPosition(regiment: Regiment) {
    const p = regiment.root.position.clone();
    p.y += 1;
    p.project(this.camera);
    return { x: ((p.x + 1) / 2) * innerWidth, y: ((1 - p.y) / 2) * innerHeight };
  }

  unitAt(screenX: number, screenY: number): Unit | null {
    let best: Unit | null = null;
    let bestDistance = PICK_RADIUS_PX * (DEFAULT_ZOOM / this.zoom);
    for (const regiment of this.regiments.values()) {
      const p = this.screenPosition(regiment);
      const d = Math.hypot(p.x - screenX, p.y - screenY);
      if (d < bestDistance) { best = regiment.unit; bestDistance = d; }
    }
    return best;
  }

  unitsInBox(left: number, top: number, right: number, bottom: number): Unit[] {
    return [...this.regiments.values()].filter((regiment) => {
      const p = this.screenPosition(regiment);
      return p.x >= left && p.x <= right && p.y >= top && p.y <= bottom;
    }).map((regiment) => regiment.unit);
  }
}

const smokeGeometry = new THREE.SphereGeometry(1, 10, 8);

/** Pan direction from the mouse resting at a screen edge. */
export function edgePan(mouse: { x: number; y: number }): Point {
  return {
    x: mouse.x <= EDGE ? -1 : mouse.x >= innerWidth - EDGE ? 1 : 0,
    z: mouse.y <= EDGE ? -1 : mouse.y >= innerHeight - EDGE ? 1 : 0,
  };
}
