// Builds the 3D model of a regiment: a block of figures that thins out as men fall.
import * as THREE from 'three';
import { STATS, type Unit, type UnitType } from './sim';

interface Part { geometry: THREE.BufferGeometry; color: number | 'coat'; at: [number, number, number] }

const box = (x: number, y: number, z: number) => new THREE.BoxGeometry(x, y, z);
const barrel = new THREE.CylinderGeometry(0.16, 0.24, 2.2, 10).rotateX(Math.PI / 2);
const wheel = new THREE.CylinderGeometry(0.55, 0.55, 0.12, 14).rotateZ(Math.PI / 2);

// Models face +z.
const SOLDIER: Part[] = [
  { geometry: box(0.36, 0.5, 0.3), color: 0xe9e4d4, at: [0, 0.25, 0] },
  { geometry: box(0.46, 0.55, 0.34), color: 'coat', at: [0, 0.77, 0] },
  { geometry: box(0.26, 0.24, 0.26), color: 0xd9a987, at: [0, 1.16, 0] },
  { geometry: box(0.3, 0.3, 0.3), color: 0x1b1b1b, at: [0, 1.42, 0] },
];
const MUSKET: Part = { geometry: box(0.06, 0.06, 1.1), color: 0x3b2a1c, at: [0.26, 0.85, 0.4] };
const HORSEMAN: Part[] = [
  { geometry: box(0.5, 0.55, 1.5), color: 0x5a3a22, at: [0, 0.95, 0] },
  { geometry: box(0.3, 0.8, 0.35), color: 0x5a3a22, at: [0, 1.35, 0.8] },
  { geometry: box(0.4, 0.7, 1.2), color: 0x3b2616, at: [0, 0.35, 0] },
  ...SOLDIER.slice(1).map((p): Part => ({ ...p, at: [0, p.at[1] + 0.75, -0.1] })),
];
const CANNON: Part[] = [
  { geometry: barrel, color: 0xb08d45, at: [0, 0.8, 0.3] },
  { geometry: wheel, color: 0x4b3826, at: [-0.5, 0.55, 0] },
  { geometry: wheel, color: 0x4b3826, at: [0.5, 0.55, 0] },
  { geometry: box(0.3, 0.18, 1.9), color: 0x4b3826, at: [0, 0.45, -0.9] },
];

/** Rows of positions, ordered so that the rear ranks empty first. */
function ranks(files: number, rows: number, dx: number, dz: number, z0 = 0): THREE.Vector3[] {
  const slots: THREE.Vector3[] = [];
  for (let r = 0; r < rows; r++)
    for (let f = 0; f < files; f++)
      slots.push(new THREE.Vector3((f - (files - 1) / 2) * dx, 0, z0 - (r - (rows - 1) / 2) * dz));
  return slots;
}

const LAYOUT: Record<UnitType, { parts: Part[]; slots: THREE.Vector3[] }[]> = {
  infantry: [{ parts: [...SOLDIER, MUSKET], slots: ranks(9, 3, 0.62, 0.95) }],
  cavalry: [{ parts: HORSEMAN, slots: ranks(5, 2, 1.05, 2) }],
  artillery: [
    { parts: CANNON, slots: ranks(2, 1, 2.8, 0, 0.6) },
    { parts: SOLDIER, slots: ranks(5, 2, 1.1, 0.9, -1.6) },
  ],
};

export class Regiment {
  readonly root = new THREE.Group();
  private readonly figures = new THREE.Group();
  private readonly ring: THREE.Mesh<THREE.RingGeometry, THREE.MeshBasicMaterial>;
  private readonly bars = new THREE.Group();
  private readonly menBar: THREE.Mesh;
  private readonly moraleBar: THREE.Mesh;

  constructor(public unit: Unit, coat: number) {
    for (const { parts, slots } of LAYOUT[unit.type]) {
      for (const part of parts) {
        const material = new THREE.MeshStandardMaterial({ color: part.color === 'coat' ? coat : part.color, roughness: 0.85 });
        const mesh = new THREE.InstancedMesh(part.geometry, material, slots.length);
        const matrix = new THREE.Matrix4();
        slots.forEach((slot, i) => {
          mesh.setMatrixAt(i, matrix.makeTranslation(slot.x + part.at[0], part.at[1], slot.z + part.at[2]));
        });
        mesh.castShadow = true;
        mesh.userData.capacity = slots.length;
        this.figures.add(mesh);
      }
    }
    this.ring = new THREE.Mesh(
      new THREE.RingGeometry(3.3, 3.6, 40).rotateX(-Math.PI / 2),
      new THREE.MeshBasicMaterial({ color: 0xffffff, depthTest: false, depthWrite: false }),
    );
    // Drawn after the ground (-2) but before figures, so slopes never hide it.
    this.ring.renderOrder = -1;
    this.ring.position.y = 0.15;
    this.bars.position.y = 3.6;
    this.bars.add(bar(0x1b1b1b, 4.2, 0.95, 0));
    this.menBar = bar(0x7fc45a, 4, 0.36, 0.2);
    this.moraleBar = bar(0xe8c14d, 4, 0.3, -0.22);
    this.bars.add(this.menBar, this.moraleBar);
    this.root.add(this.figures, this.ring, this.bars);
    this.root.position.set(unit.x, 0, unit.z);
    this.figures.rotation.y = unit.heading;
  }

  update(dt: number, ground: number, camera: THREE.Camera, selected: boolean, time: number) {
    const { unit, root, figures } = this;
    // The server sends 10 updates a second; glide toward the latest one.
    const blend = 1 - Math.exp(-dt * 10);
    root.position.x += (unit.x - root.position.x) * blend;
    root.position.z += (unit.z - root.position.z) * blend;
    root.position.y = ground;
    const turn = unit.heading - figures.rotation.y;
    figures.rotation.y += Math.atan2(Math.sin(turn), Math.cos(turn)) * blend;

    const strength = unit.men / STATS[unit.type].men;
    for (const child of figures.children) {
      const mesh = child as THREE.InstancedMesh;
      mesh.count = Math.max(1, Math.ceil(mesh.userData.capacity * strength));
    }
    this.ring.visible = selected;
    this.bars.quaternion.copy(camera.quaternion);
    setBar(this.menBar, strength);
    setBar(this.moraleBar, unit.morale / 100);
    this.bars.visible = !unit.routing || time % 0.6 < 0.35; // bars blink while routing
  }

  dispose() {
    this.root.traverse((object) => {
      if (object instanceof THREE.InstancedMesh) object.dispose();
      if (object instanceof THREE.Mesh) (object.material as THREE.Material).dispose();
    });
    this.root.removeFromParent();
  }
}

const plane = new THREE.PlaneGeometry(1, 1);
function bar(color: number, width: number, height: number, y: number): THREE.Mesh {
  const mesh = new THREE.Mesh(plane, new THREE.MeshBasicMaterial({ color }));
  mesh.scale.set(width, height, 1);
  mesh.position.set(0, y, height < 0.9 ? 0.05 : 0);
  mesh.userData.width = width;
  return mesh;
}
function setBar(mesh: THREE.Mesh, fraction: number) {
  const width = mesh.userData.width as number;
  mesh.scale.x = Math.max(0.001, width * fraction);
  mesh.position.x = (width * (fraction - 1)) / 2;
}
