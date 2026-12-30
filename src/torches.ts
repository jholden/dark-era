// Torches for battles by night. A soldier needs both hands for his musket, so his is strapped to the back of his pack.
import * as THREE from 'three';
import { wind } from './flags';
import type { FogOfWar } from './fog';
import type { Point } from './map';
import { limb, merge, pad, type V3 } from './shapes';

const MOST = 140;
const FOOT: V3 = [0.12, 1.1, -0.284], TOP: V3 = [0.16, 1.76, -0.3]; // it rests against the flap of the pack
const HIP = 0.9; // what he bends at
const sway = new THREE.Quaternion(), SIDEWAYS = new THREE.Vector3(1, 0, 0), UP = new THREE.Vector3(0, 1, 0);

export class Torches {
  readonly group = new THREE.Group();
  private readonly poles: THREE.InstancedMesh;
  private readonly flames: THREE.InstancedMesh;
  /** Where one is burning now. */
  readonly burning: Point[] = [];
  private used = 0;
  private readonly bent = new THREE.Matrix4();
  private readonly step = new THREE.Matrix4();
  private readonly at = new THREE.Vector3();
  private readonly lean = new THREE.Vector3();
  private readonly turn = new THREE.Quaternion();
  private readonly size = new THREE.Vector3();

  constructor(fog: FogOfWar) {
    const between = (t: number): V3 => [0, 1, 2].map((i) => FOOT[i] + (TOP[i] - FOOT[i]) * t) as V3;
    const wood = limb([FOOT, between(0.86)], [0.014, 0.018], 0x4a3424, { sides: 6, rings: 2 }), rags = limb([between(0.78), between(0.9), TOP], [0.024, 0.044, 0.03], 0x1b1512, { sides: 7, rings: 5 });
    // A leather cup holds its foot, and two straps go around it and into the pack.
    const cup = limb([[0.119, 1.085, -0.276], [0.124, 1.17, -0.28]], [0.026, 0.024], 0x2a1b12, { sides: 7, rings: 2 }), straps = [1.24, 1.34].map((y) => pad([0.12 + (y - 1.1) * 0.06, y, -0.279], [0.058, 0.024, 0.045], 0x2a1b12));
    this.poles = new THREE.InstancedMesh(merge([wood, rags, cup, ...straps]), fog.apply(new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.9 })), MOST);
    // A bright heart inside an orange flame.
    const outer = limb([[0, -0.05, 0], [0, 0.06, 0], [0, 0.2, 0], [0, 0.4, 0]], [0.035, 0.085, 0.055, 0.002], 0xff7a1c, { sides: 7, rings: 8 }), hearts = [-1, 1].map((s) => limb([[0, -0.04, 0], [0, 0.07, s * 0.03], [0, 0.22, s * 0.045]], [0.03, 0.075, 0.002], 0xffe9a0, { sides: 7, rings: 6 }));
    this.flames = new THREE.InstancedMesh(merge([outer, ...hearts]), new THREE.MeshBasicMaterial({ vertexColors: true, toneMapped: false }), MOST);
    for (const mesh of [this.poles, this.flames]) { mesh.frustumCulled = false; mesh.count = 0; this.group.add(mesh); }
  }

  begin() { this.used = 0; this.burning.length = 0; }
  /** `body` is where the man is drawn. The rest is how far his pack has turned, leaned forward and sunk with him. */
  place(body: THREE.Matrix4, id: number, { lean, twist, drop }: { lean: number; twist: number; drop: number }, lit: boolean) {
    if (this.used === MOST) return;
    this.bent.makeTranslation(0, HIP - drop, 0).multiply(this.step.makeRotationX(lean)).multiply(this.step.makeRotationY(twist)).multiply(this.step.makeTranslation(0, -HIP, 0)).premultiply(body);
    this.poles.setMatrixAt(this.used, this.bent);
    this.at.fromArray(TOP).applyMatrix4(this.bent);
    // Flames always rise, blown over a little by the wind, and no two flicker together.
    const t = wind.time.value * 9 + id * 2.7, flicker = 1 + 0.16 * Math.sin(t) + 0.1 * Math.sin(t * 2.3 + 1);
    this.lean.set(wind.direction.value.x * 0.35, 1, wind.direction.value.y * 0.35).normalize();
    this.turn.setFromUnitVectors(UP, this.lean).multiply(sway.setFromAxisAngle(SIDEWAYS, 0.12 * Math.sin(t * 0.7)));
    this.flames.setMatrixAt(this.used++, this.bent.compose(this.at, this.turn, lit ? this.size.set(1.1, flicker * 1.1, 1.1) : this.size.set(0, 0, 0)));
  }
  end() {
    for (const mesh of [this.poles, this.flames]) { mesh.count = this.used; mesh.instanceMatrix.needsUpdate = true; }
  }
}
