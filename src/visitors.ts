// People of our own time who have come to see the painting, and take pictures of it with their phones.
import * as THREE from 'three';
import { ball, box, limb, merge, type V3 } from './shapes';

const pick = <T>(from: readonly T[]): T => from[Math.floor(Math.random() * from.length)];
const between = (low: number, high: number) => low + Math.random() * (high - low);
const SKINS = [0xf0c8a4, 0xe0ac84, 0xc68a5e, 0x9a6540, 0x6b4329, 0x4a2e1d], HAIRS = [0x1c1512, 0x3a2416, 0x6a4526, 0xa87c42, 0xd8bd84, 0x8d8a86, 0x7a2f1c];
const TOPS = [0x2f4f7a, 0x8a2f35, 0x3f6b4c, 0xd9d4c7, 0x1f2226, 0xc98f2e, 0x6c5a8e, 0x5b7f8f, 0xb8664a], LEGS = [0x27344a, 0x3b4c66, 0x1b1d21, 0x6a6152, 0x50565c], SHOES = [0xe9e6df, 0x1d1d1f, 0x8a3a30, 0x6b4a30];
type Pose = 'phone' | 'high' | 'arms' | 'pocket';

interface Visitor { body: THREE.Group; head: THREE.Mesh; phone: THREE.Object3D | null; turns: number; glances: number; goal: number; flashes: number }
/** One of them, standing at the origin and facing +z. His phone shows what it is pointed at. */
function visitor(pose: Pose, tall: number, screen: THREE.Texture): Visitor {
  const skin = pick(SKINS), hair = pick(HAIRS), top = pick(TOPS), legs = pick(LEGS), shoes = pick(SHOES), style = Math.floor(Math.random() * 6), long = Math.random() < 0.55, wide = between(0.92, 1.12), skirt = style === 1 && Math.random() < 0.6;
  const parts: THREE.BufferGeometry[] = [];
  for (const s of [-1, 1]) {
    const foot = s * 0.105, ahead = s * 0.03;
    parts.push(limb([[s * 0.075, 0.9, 0], [s * 0.088, 0.72, 0.008 + ahead * 0.5], [s * 0.1, 0.48, 0.015 + ahead], [foot, 0.08, ahead]], [0.072, 0.083, 0.064, skirt ? 0.045 : 0.058], skirt ? skin : legs, { sides: 12 }), limb([[foot, 0.045, ahead - 0.05], [foot * 1.05, 0.045, ahead + 0.08], [foot * 1.1, 0.035, ahead + 0.16]], [0.05, 0.05, 0.036], shoes, { sides: 10 }), box([foot * 1.04, 0.012, ahead + 0.05], [0.095, 0.024, 0.28], 0xded9cf));
  }
  if (skirt) parts.push(limb([[0, 1, 0], [0, 0.86, 0.004], [0, 0.7, 0.008], [0, 0.48, 0.01]], [0.16, 0.198, 0.22, 0.25], top, { sides: 20, flatten: 0.84, flatStart: true }));
  const hem = pick([0.86, 0.9, 0.78]);
  if (!skirt) parts.push(limb([[0, 0.99, 0], [0, 0.9, 0], [0, 0.82, 0.002]], [0.15, 0.162, 0.13], legs, { sides: 20, rings: 8, flatten: 0.7 }));
  parts.push(limb([[0, hem, 0], [0, 1.08, 0], [0, 1.3, 0.005], [0, 1.43, -0.005], [0, 1.47, -0.01]], [0.184 * wide, 0.166 * wide, 0.19, 0.14, 0.06], top, { sides: 22, rings: 18, flatten: 0.72, flatStart: true }));
  parts.push(limb([[0, 1.43, -0.01], [0, 1.54, 0.005]], [0.056, 0.05], skin, { sides: 12, rings: 4 }));
  if (style === 2) parts.push(ball([0, 1.41, -0.085], [0.115, 0.06, 0.045], top, 12)); // a hood
  if (style === 3) { // a backpack
    const pack = pick([0x24384a, 0x7a3b2a, 0x3d3f35]);
    parts.push(box([0, 1.2, -0.2], [0.29, 0.42, 0.15], pack), box([0, 1.1, -0.285], [0.2, 0.17, 0.04], pack), ...[-1, 1].map((s) => limb([[s * 0.11, 1.42, -0.1], [s * 0.12, 1.44, 0.03], [s * 0.125, 1.25, 0.135], [s * 0.12, 1.06, 0.02]], [0.018, 0.02, 0.02, 0.016], pack, { sides: 6 })));
  }
  // Two hands hold a phone before the face, one holds it high, or they rest.
  const hands: Record<Pose, [V3, V3]> = {
    phone: [[-0.05, 1.45, 0.38], [0.05, 1.45, 0.38]], high: [[-0.16, 1.8, 0.3], [0.24, 0.86, 0.06]], arms: [[0.11, 1.17, 0.17], [-0.11, 1.13, 0.18]], pocket: [[-0.215, 0.9, 0.05], [0.215, 0.9, 0.05]],
  };
  [-1, 1].forEach((s, i) => {
    const [x, y, z] = hands[pose][i], shoulder: V3 = [s * 0.19, 1.38, -0.005], resting = y < 1, crossed = pose === 'arms', elbow: V3 = crossed ? [s * 0.25, 1.13, 0.06] : resting ? [s * 0.25, 1.12, -0.04] : [(shoulder[0] + x) / 2 + s * 0.09, Math.min(shoulder[1], y) - (y > 1.6 ? 0.02 : 0.14), (shoulder[2] + z) / 2 + 0.02];
    const bare = style === 0, wrist = new THREE.Vector3(...elbow).lerp(new THREE.Vector3(x, y, z), 0.82).toArray() as V3;
    parts.push(limb([shoulder, new THREE.Vector3(...shoulder).lerp(new THREE.Vector3(...elbow), 0.5).toArray() as V3, elbow], [0.068, 0.056, 0.048], top, { sides: 11 }), limb([elbow, wrist], bare ? [0.041, 0.031] : [0.047, 0.036], bare ? skin : top, { sides: 10, rings: 6 }), ball([x, y, z], [0.037, 0.046, 0.033], skin, 9));
  });
  const head = [
    limb([[0, -0.078, 0.03], [0, -0.03, 0.016], [0, 0.03, 0.004]], [0.046, 0.067, 0.072], skin, { sides: 18, rings: 12 }), ball([0, 0.025, -0.008], [0.074, 0.1, 0.092], skin, 18), limb([[0, 0.024, 0.082], [0, -0.006, 0.096], [0, -0.016, 0.097]], [0.006, 0.0095, 0.0105], skin, { sides: 8, rings: 5 }),
    ...[-1, 1].flatMap((s) => [ball([s * 0.079, 0, -0.005], [0.011, 0.028, 0.018], skin, 7), ball([s * 0.03, 0.02, 0.083], [0.01, 0.0055, 0.006], 0x1d1713, 6)]),
  ];
  if (style === 4) head.push(ball([0, 0.06, -0.008], [0.086, 0.084, 0.101], top, 16), box([0, 0.055, 0.12], [0.12, 0.012, 0.09], top)); // a cap
  else if (Math.random() < 0.93) head.push(ball([0, 0.05, -0.02], [0.087, 0.093, 0.097], hair, 18));
  if (long) head.push(style === 5 ? ball([0, 0.12, -0.085], [0.045, 0.042, 0.042], hair, 10) : limb([[0, 0.06, -0.05], [0, -0.06, -0.085], [0, -0.2, -0.085]], [0.082, 0.088, 0.045], hair, { sides: 16, flatten: 0.6 }));
  const cloth = () => new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.82, transparent: true });
  const body = new THREE.Group(), torso = new THREE.Mesh(merge(parts), cloth()), top_ = new THREE.Mesh(merge(head), cloth());
  top_.position.set(0, 1.6, 0.008);
  body.add(torso, top_);
  let phone: THREE.Object3D | null = null;
  if (pose === 'phone' || pose === 'high') {
    phone = new THREE.Group();
    const flat = pose === 'phone' && Math.random() < 0.5, [w, h] = flat ? [0.155, 0.076] : [0.076, 0.155];
    const shell = new THREE.Mesh(new THREE.BoxGeometry(w, h, 0.009), new THREE.MeshStandardMaterial({ color: pick([0x17181a, 0xe6e3dc, 0x39485c, 0xb0545a]), roughness: 0.35, transparent: true })), glass = new THREE.Mesh(new THREE.PlaneGeometry(w - 0.008, h - 0.01).rotateY(Math.PI), new THREE.MeshBasicMaterial({ map: screen, color: 0xd8d8d8, transparent: true }));
    glass.position.z = -0.0055;
    phone.add(shell, glass);
    const [x, y, z] = pose === 'phone' ? [0, 1.5, 0.4] : [-0.16, 1.88, 0.31];
    phone.position.set(x, y, z);
    phone.rotation.x = pose === 'phone' ? -0.16 : 0.1;
    body.add(phone);
  }
  body.scale.setScalar(tall / 1.76);
  body.traverse((thing) => { if (thing instanceof THREE.Mesh) { thing.castShadow = thing.material.map === null || thing.material.map === undefined; thing.receiveShadow = true; } });
  return { body, head: top_, phone, turns: Math.random() * 10, glances: between(1, 6), goal: 0, flashes: between(1.5, 12) };
}

/** Where they may stand, seen from the middle of the painting: to the side, and out from the wall. The middle stays free, except for the short ones. */
const PLACES: { x: number; z: number; low?: boolean }[] = [
  { x: -2.35, z: 1.95 }, { x: 2.3, z: 1.95 }, { x: -3.05, z: 2.25 }, { x: 3, z: 2.2 }, { x: -2.6, z: 2.75 }, { x: 2.55, z: 2.8 }, { x: -3.6, z: 1.9 }, { x: 3.7, z: 1.85 }, { x: 4.4, z: 2.5 }, { x: -1.35, z: 1.85, low: true }, { x: 1.3, z: 1.85, low: true }, { x: 0.15, z: 1.8, low: true },
];
/** Fills the room with a few people, or a crowd. Returns what moves them. */
export function inviteVisitors(scene: THREE.Scene, screen: THREE.Texture, center: { x: number; y: number }, wall: number): (dt: number, camera: THREE.Camera) => void {
  const places = [...PLACES].sort(() => Math.random() - 0.5).slice(0, 4 + Math.floor(Math.random() * (PLACES.length - 3)));
  const flash = new THREE.PointLight(0xf2f6ff, 0, 5);
  scene.add(flash);
  const people = places.map(({ x, z, low }) => {
    const pose: Pose = low ? pick(['phone', 'phone', 'pocket']) : pick(['phone', 'phone', 'phone', 'high', 'arms', 'pocket']), one = visitor(pose, low ? between(1.12, 1.28) : between(1.58, 1.84), screen);
    one.body.position.set(center.x + x + between(-0.12, 0.12), 0, wall + z + between(-0.1, 0.1));
    one.turns = Math.atan2(center.x - one.body.position.x, wall - one.body.position.z);
    one.body.rotation.y = one.turns + between(-0.12, 0.12);
    scene.add(one.body);
    return one;
  });
  let time = 0, lit = 0;
  return (dt, camera) => {
    time += dt;
    lit = Math.max(0, lit - dt * 7);
    flash.intensity = lit * 7;
    people.forEach((one, i) => {
      if (time > one.glances) { one.goal = Math.random() < 0.55 ? 0 : between(-0.75, 0.75); one.glances = time + between(1.5, 6); } // at the painting, or at someone beside him
      one.head.rotation.y += (one.goal - one.head.rotation.y) * (1 - Math.exp(-dt * 3));
      one.head.rotation.x = -0.14 + Math.sin(time * 0.6 + i * 2) * 0.02;
      one.body.rotation.z = Math.sin(time * 0.5 + i * 1.7) * 0.008;
      if (one.phone && time > one.flashes) { lit = 1; one.phone.getWorldPosition(flash.position); flash.position.z -= 0.12; one.flashes = time + between(5, 16); }
      // Whoever stands between you and the painting fades away as you step closer.
      const ahead = camera.position.z - one.body.position.z, clear = THREE.MathUtils.smoothstep(ahead, 1, 2.1);
      one.body.visible = clear > 0.01;
      if (one.body.visible) one.body.traverse((thing) => { if (thing instanceof THREE.Mesh) thing.material.opacity = clear; });
    });
  };
}
