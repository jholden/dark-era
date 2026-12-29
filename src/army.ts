// Draws and animates every man, horse, gun and flag. The fallen stay where they drop.
import * as THREE from 'three';
import { FIGURE_POSES, FLAG_TOP, sculptFigure, sculptGun, type FigureKind } from './figures';
import { FLAGS, makeFlagMesh, wind } from './flags';
import type { FogOfWar } from './fog';
import { groundHeight, selectionRing } from './landscape';
import { POSES, type Nation, type Pose, type Recruit, type Sighting } from './protocol';
import { withDetail } from './shapes';
import type { Side } from './sim';

const CAPACITY = 260; // men of one kind, per nation
const FAR_DETAIL = 0.42;
const FALL_SECONDS = 0.75;
const BLENDED = FIGURE_POSES.length - 1;
const poseSlot = (pose: (typeof FIGURE_POSES)[number]) => FIGURE_POSES.indexOf(pose) - 1; // -1 is the base pose
const LEFT = poseSlot('strideLeft'), RIGHT = poseSlot('strideRight'), FALLEN = poseSlot('fallen');

export interface Figure {
  recruit: Recruit;
  nation: Nation;
  squad: Squad;
  slot: number;
  x: number; y: number; z: number; heading: number; // as drawn, gliding toward the latest news
  toX: number; toZ: number; toHeading: number;
  pose: Pose;
  routing: boolean;
  atWill: boolean;
  visible: boolean;
  weights: Float32Array;
  stride: number;
  speed: number;
  deadFor: number | null;
  fallBack: number; // 1 falls backward, -1 forward
  settled: boolean;
  recoil: number;
  flag: { mesh: THREE.InstancedMesh; slot: number } | null;
}
type Kind = FigureKind | 'gun';
interface Squad { mesh: THREE.InstancedMesh; near: THREE.BufferGeometry; far: THREE.BufferGeometry; used: number }

export class Army {
  readonly group = new THREE.Group();
  readonly figures = new Map<number, Figure>();
  private readonly squads = new Map<string, Squad>();
  private readonly flags = new Map<string, { mesh: THREE.InstancedMesh; used: number }>();
  private readonly rings = new THREE.InstancedMesh(selectionRing(), new THREE.MeshBasicMaterial({ color: 0xa5dc86, depthTest: false, depthWrite: false }), 400);

  constructor(private readonly fog: FogOfWar) {
    for (const nation of ['france', 'britain'] as const) {
      for (const kind of ['infantry', 'infantryFlag', 'cavalry', 'cavalryFlag', 'crew', 'gun'] as const) this.muster(nation, kind);
      FLAGS[nation].forEach((design, i) => {
        const mesh = makeFlagMesh(design, 12);
        mesh.count = 0;
        this.flags.set(`${nation} ${i}`, { mesh, used: 0 });
        this.group.add(mesh);
      });
    }
    this.rings.renderOrder = -1; // after the ground, before the men, so it lies under their feet
    this.rings.frustumCulled = false;
    this.group.add(this.rings);
  }

  private muster(nation: Nation, kind: Kind) {
    const sculpt = () => (kind === 'gun' ? sculptGun(nation) : sculptFigure(nation, kind));
    const near = sculpt(), far = withDetail(FAR_DETAIL, sculpt);
    const material = this.fog.apply(new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.68 }));
    const mesh = new THREE.InstancedMesh(far, material, kind === 'infantry' ? CAPACITY : 80);
    mesh.setColorAt(0, new THREE.Color(1, 1, 1));
    if (kind !== 'gun') mesh.setMorphAt(0, { morphTargetInfluences: new Array(BLENDED).fill(0) } as unknown as THREE.Mesh);
    mesh.count = 0;
    mesh.castShadow = mesh.receiveShadow = true;
    mesh.frustumCulled = false;
    this.group.add(mesh);
    this.squads.set(`${nation} ${kind}`, { mesh, near, far, used: 0 });
  }

  clear() {
    this.figures.clear();
    for (const squad of this.squads.values()) squad.used = squad.mesh.count = 0;
    for (const flag of this.flags.values()) flag.used = flag.mesh.count = 0;
  }

  enlist(recruit: Recruit, nations: Record<Side, Nation>) {
    const nation = nations[recruit.side];
    const kind: Kind = recruit.role === 'gun' ? 'gun' : recruit.role === 'crew' ? 'crew'
      : recruit.role === 'flag' ? (recruit.type === 'cavalry' ? 'cavalryFlag' : 'infantryFlag') : recruit.type === 'cavalry' ? 'cavalry' : 'infantry';
    const squad = this.squads.get(`${nation} ${kind}`)!;
    const slot = squad.used++;
    squad.mesh.count = squad.used;
    // Slightly different shades, so a rank doesn't look like copies.
    const shade = 0.86 + ((recruit.id * 37) % 23) / 100;
    squad.mesh.setColorAt(slot, new THREE.Color(shade, shade * (0.98 + ((recruit.id * 13) % 5) / 100), shade * 0.98));
    squad.mesh.instanceColor!.needsUpdate = true;
    let flag: Figure['flag'] = null;
    if (recruit.role === 'flag') {
      const design = this.flags.get(`${nation} ${recruit.regiment % FLAGS[nation].length}`)!;
      flag = { mesh: design.mesh, slot: design.used++ };
      design.mesh.count = design.used;
      this.setFlying(flag, 1);
    }
    this.figures.set(recruit.id, {
      recruit, nation, squad, slot, flag, x: NaN, y: 0, z: 0, heading: 0, toX: 0, toZ: 0, toHeading: 0, pose: 'march',
      routing: false, atWill: false, visible: false, weights: new Float32Array(BLENDED), stride: recruit.id * 1.7, speed: 0,
      deadFor: null, fallBack: recruit.id % 3 ? 1 : -1, settled: false, recoil: 0,
    });
  }

  report(men: Sighting[]) {
    for (const figure of this.figures.values()) if (figure.deadFor === null) figure.visible = false;
    for (const [id, x, z, heading, pose, routing, atWill] of men) {
      const f = this.figures.get(id)!;
      if (Number.isNaN(f.x) || Math.hypot(f.x - x, f.z - z) > 8) { f.x = x; f.z = z; f.heading = heading; }
      Object.assign(f, { toX: x, toZ: z, toHeading: heading, pose: POSES[pose], routing: routing === 1, atWill: atWill === 1, visible: true });
    }
  }

  kill(id: number): Figure | undefined {
    const figure = this.figures.get(id);
    if (!figure || Number.isNaN(figure.x)) return undefined;
    figure.deadFor = 0;
    figure.visible = true;
    return figure;
  }

  private setFlying(flag: NonNullable<Figure['flag']>, amount: number) {
    const attribute = flag.mesh.geometry.getAttribute('flying') as THREE.InstancedBufferAttribute;
    attribute.setX(flag.slot, amount);
    attribute.needsUpdate = true;
  }

  animate(dt: number, selected: Set<number>, closeUp: boolean) {
    for (const squad of this.squads.values()) squad.mesh.geometry = closeUp ? squad.near : squad.far;
    let rings = 0;
    for (const f of this.figures.values()) {
      if (f.settled) continue;
      this.move(f, dt);
      this.place(f);
      if (selected.has(f.recruit.id) && f.visible && f.deadFor === null && rings < 400) {
        const size = f.recruit.role === 'gun' ? 2.6 : f.recruit.type === 'cavalry' ? 2 : 0.95;
        matrix.compose(position.set(f.x, f.y + 0.05, f.z), turn.identity(), scale.set(size, 1, size));
        this.rings.setMatrixAt(rings++, matrix);
      }
    }
    this.rings.count = rings;
    this.rings.instanceMatrix.needsUpdate = true;
    for (const { mesh } of this.squads.values()) {
      mesh.instanceMatrix.needsUpdate = true;
      if (mesh.morphTexture) mesh.morphTexture.needsUpdate = true;
    }
    for (const { mesh } of this.flags.values()) mesh.instanceMatrix.needsUpdate = true;
  }

  private move(f: Figure, dt: number) {
    if (f.deadFor !== null) {
      f.deadFor += dt;
      if (f.deadFor > FALL_SECONDS + 0.4) f.settled = true;
    } else {
      const blend = 1 - Math.exp(-dt * 9);
      const dx = (f.toX - f.x) * blend, dz = (f.toZ - f.z) * blend;
      f.x += dx;
      f.z += dz;
      f.speed += ((dt > 0 ? Math.hypot(dx, dz) / dt : 0) - f.speed) * Math.min(1, dt * 8);
      f.stride += f.speed * dt * (f.recruit.type === 'cavalry' ? 1.5 : 3.1 / f.recruit.height);
      const off = f.toHeading - f.heading;
      f.heading += Math.atan2(Math.sin(off), Math.cos(off)) * blend;
    }
    f.y = groundHeight(f.x, f.z);
    f.recoil *= Math.exp(-dt * 5);

    const moving = f.deadFor === null ? Math.min(1, f.speed / 1.5) : 0;
    const swing = Math.sin(f.stride) * moving;
    const pose = f.deadFor === null ? poseSlot(f.pose) : FALLEN;
    const blend = 1 - Math.exp(-dt * 9);
    for (let i = 0; i < BLENDED; i++) {
      if (i === LEFT) f.weights[i] = Math.max(0, swing);
      else if (i === RIGHT) f.weights[i] = Math.max(0, -swing);
      else f.weights[i] += ((i === pose ? 1 : 0) - f.weights[i]) * blend;
    }
  }

  private place(f: Figure) {
    const { mesh } = f.squad;
    const mounted = f.recruit.type === 'cavalry';
    const size = f.recruit.height;
    if (!f.visible || Number.isNaN(f.x)) {
      matrix.makeScale(0, 0, 0);
      mesh.setMatrixAt(f.slot, matrix);
      f.flag?.mesh.setMatrixAt(f.flag.slot, matrix);
      return;
    }
    turn.setFromAxisAngle(UP, f.heading);
    position.set(f.x, f.y, f.z);
    if (f.recoil > 0.01) {
      position.x -= Math.sin(f.heading) * f.recoil;
      position.z -= Math.cos(f.heading) * f.recoil;
    }
    let fallen = 0;
    if (f.deadFor === null) {
      const moving = Math.min(1, f.speed / 1.5);
      position.y += Math.abs(Math.cos(f.stride)) * moving * (mounted ? 0.14 : 0.035);
      // Lean into a run, and rock with the gallop.
      const pitch = mounted ? Math.sin(f.stride + 0.8) * 0.05 * moving : f.speed * 0.012;
      turn.multiply(tip.setFromAxisAngle(SIDEWAYS, pitch));
    } else {
      const t = Math.min(1, f.deadFor / FALL_SECONDS);
      fallen = t * t * (1 + 0.12 * Math.sin(t * Math.PI)); // speeds up like a real fall
      const axis = mounted ? FORWARD : SIDEWAYS;
      const angle = (mounted ? 1.45 : -Math.PI / 2 * f.fallBack) * Math.min(1, fallen);
      turn.multiply(tip.setFromAxisAngle(axis, angle));
      position.y += (mounted ? 0.3 : 0.15) * Math.min(1, fallen);
    }
    matrix.compose(position, turn, scale.setScalar(size));
    mesh.setMatrixAt(f.slot, matrix);
    if (mesh.morphTexture) {
      const weights = mesh.morphTexture.source.data.data as unknown as Float32Array;
      const at = (BLENDED + 1) * f.slot;
      let total = 0;
      for (let i = 0; i < BLENDED; i++) { weights[at + 1 + i] = f.weights[i]; total += f.weights[i]; }
      weights[at] = 1 - total;
    }
    if (f.flag) this.placeFlag(f, f.flag, size, mounted, Math.min(1, fallen));
  }

  /** The cloth streams downwind whichever way its bearer faces. */
  private placeFlag(f: Figure, flag: NonNullable<Figure['flag']>, size: number, mounted: boolean, fallen: number) {
    position.fromArray(FLAG_TOP[mounted ? 'horse' : 'foot']).applyMatrix4(matrix);
    const { x, y } = wind.direction.value;
    turn.setFromAxisAngle(UP, Math.atan2(-y, x));
    if (fallen > 0) {
      turn.multiply(tip.setFromAxisAngle(SIDEWAYS, (-Math.PI / 2) * fallen));
      position.y = Math.max(position.y, groundHeight(position.x, position.z) + 0.1);
      this.setFlying(flag, 1 - fallen);
    }
    flag.mesh.setMatrixAt(flag.slot, flagMatrix.compose(position, turn, scale.setScalar(size)));
  }
}

const UP = new THREE.Vector3(0, 1, 0), SIDEWAYS = new THREE.Vector3(1, 0, 0), FORWARD = new THREE.Vector3(0, 0, 1);
const matrix = new THREE.Matrix4(), flagMatrix = new THREE.Matrix4();
const position = new THREE.Vector3(), scale = new THREE.Vector3();
const turn = new THREE.Quaternion(), tip = new THREE.Quaternion();
