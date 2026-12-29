// Small pictures of each kind of unit for the army slots.
import * as THREE from 'three';
import { sculptFigure, sculptGun } from './figures';
import type { Nation } from './protocol';
import type { SlotType } from './sim';

const cache = new Map<Nation, Record<SlotType, string>>();

export function portraits(nation: Nation): Record<SlotType, string> {
  const made = cache.get(nation);
  if (made) return made;
  const renderer = new THREE.WebGLRenderer({ alpha: true, antialias: true, preserveDrawingBuffer: true });
  renderer.setSize(220, 176, false);
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  const take = (geometry: THREE.BufferGeometry, looking: [number, number, number], away: number) => {
    const scene = new THREE.Scene();
    const sun = new THREE.DirectionalLight(0xffe6c0, 3.2);
    sun.position.set(-3, 5, 5);
    const model = new THREE.Mesh(geometry, new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.6 }));
    model.rotation.y = 0.55;
    scene.add(sun, new THREE.HemisphereLight(0xdfeaff, 0x5b5340, 1.7), model);
    const camera = new THREE.PerspectiveCamera(26, 220 / 176, 0.1, 50);
    camera.position.set(looking[0], looking[1] + away * 0.12, looking[2] + away);
    camera.lookAt(...looking);
    renderer.render(scene, camera);
    geometry.dispose();
    return `url(${renderer.domElement.toDataURL()})`;
  };
  const pictures = {
    infantry: take(sculptFigure(nation, 'infantry', 0), [0, 1.35, 0], 3.6),
    sabers: take(sculptFigure(nation, 'sabers', 0), [0.15, 1.7, 0], 6.6),
    lancers: take(sculptFigure(nation, 'lancers', 0), [0.15, 1.95, 0], 7.4),
    artillery: take(sculptGun(nation), [0, 0.65, 0], 5.6),
  };
  renderer.dispose();
  renderer.forceContextLoss();
  cache.set(nation, pictures);
  return pictures;
}
