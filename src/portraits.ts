// Small pictures of each kind of unit for the army slots.
import * as THREE from 'three';
import { SADDLE, WHEELS, sculptFigure, sculptGun, sculptHorse, sculptWheel } from './figures';
import type { Nation } from './protocol';
import type { SlotType } from './sim';

const cache = new Map<Nation, Record<SlotType, string>>();

export function portraits(nation: Nation): Record<SlotType, string> {
  const made = cache.get(nation);
  if (made) return made;
  const renderer = new THREE.WebGLRenderer({ alpha: true, antialias: true, preserveDrawingBuffer: true });
  renderer.setSize(220, 176, false);
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  const take = (parts: THREE.BufferGeometry[], looking: [number, number, number], away: number) => {
    const scene = new THREE.Scene();
    const sun = new THREE.DirectionalLight(0xffe6c0, 3.2);
    sun.position.set(-3, 5, 5);
    const model = new THREE.Group();
    for (const part of parts) model.add(new THREE.Mesh(part, new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.6 })));
    model.rotation.y = 0.55;
    scene.add(sun, new THREE.HemisphereLight(0xdfeaff, 0x5b5340, 1.7), model);
    const camera = new THREE.PerspectiveCamera(26, 220 / 176, 0.1, 50);
    camera.position.set(looking[0], looking[1] + away * 0.12, looking[2] + away);
    camera.lookAt(...looking);
    renderer.render(scene, camera);
    for (const part of parts) part.dispose();
    return `url(${renderer.domElement.toDataURL()})`;
  };
  const mounted = (kind: 'sabers' | 'lancers') => {
    const rider = sculptFigure(nation, kind);
    // Moving the rider means moving every one of his poses.
    for (const shape of [rider.attributes.position, ...rider.morphAttributes.position!]) {
      for (let i = 0; i < shape.count; i++) shape.setY(i, shape.getY(i) + SADDLE);
    }
    return [rider, sculptHorse(nation, kind)];
  };
  const pictures = {
    infantry: take([sculptFigure(nation, 'infantry')], [0, 1.35, 0], 3.6),
    riflemen: take([sculptFigure(nation, 'rifleman')], [0, 1.35, 0], 3.6),
    mercenaries: take([sculptFigure(nation, 'mercenary')], [0, 1.35, 0], 3.6),
    sappers: take([sculptFigure(nation, 'sapper')], [0, 1.35, 0], 3.6),
    sabers: take(mounted('sabers'), [0.15, 1.7, 0], 6.6),
    lancers: take(mounted('lancers'), [0.15, 1.95, 0], 7.4),
    band: take([sculptFigure(nation, 'drummer')], [0, 1.25, 0], 4.2),
    mortars: take([sculptGun(nation, true), ...WHEELS.map((at) => sculptWheel(nation).translate(...at))], [0, 0.75, 0], 5.6),
    artillery: take([sculptGun(nation), ...WHEELS.map((at) => sculptWheel(nation).translate(...at))], [0, 0.65, 0], 5.6),
  };
  renderer.dispose();
  renderer.forceContextLoss();
  cache.set(nation, pictures);
  return pictures;
}

/** The general of a nation on foot, in full length, to stand beside his painting. */
export function standingGeneral(nation: Nation): string {
  const renderer = new THREE.WebGLRenderer({ alpha: true, antialias: true, preserveDrawingBuffer: true }), wide = 620, high = 1100;
  renderer.setSize(wide, high, false);
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  const scene = new THREE.Scene(), man = new THREE.Mesh(sculptFigure(nation, 'leader', 0, 'dismounted'), new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.6 }));
  man.rotation.y = -0.42; // half turned toward the painting on his right
  const lamp = new THREE.DirectionalLight(0xffdcae, 3.4), camera = new THREE.PerspectiveCamera(20, wide / high, 0.1, 50);
  lamp.position.set(-3, 5, 5);
  scene.add(lamp, new THREE.HemisphereLight(0xffe9cc, 0x4a3020, 1.3), man);
  camera.position.set(0, 1.3, 7);
  camera.lookAt(0, 1.13, 0);
  renderer.render(scene, camera);
  const picture = renderer.domElement.toDataURL();
  man.geometry.dispose();
  renderer.dispose();
  renderer.forceContextLoss();
  return picture;
}
