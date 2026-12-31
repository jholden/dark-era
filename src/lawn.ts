// What only the highest graphics draw: a carpet of grass and standing wheat around the camera, and trees and bushes with leaves of their own.
import * as THREE from 'three';
import { wind } from './flags';
import { FIELD, type Land } from './cover';
import type { FogOfWar } from './fog';
import { RIVER, randomFrom, type Ground } from './map';

const WHEAT = 9000; // tufts to a field
const LAWN = { wide: 58, tufts: 44000, blades: 5 }; // it follows the camera, and is this many meters across
export interface Lawn { meshes: THREE.Mesh[]; follow(x: number, z: number): void; regrow(): void }

/** `surface` is the land itself, a grid of `columns` by `rows`. The grass takes its height and its color from there, so it melts into it. */
export function buildLawn(fog: FogOfWar, ground: Ground, surface: THREE.Mesh, columns: number, rows: number, width: number, depth: number, plowed: Land): Lawn {
  const { position, color, cover } = surface.geometry.attributes as Record<string, THREE.BufferAttribute>, half = THREE.DataUtils.toHalfFloat;
  const land = new Uint16Array(position.count * 4), growth = new Uint8Array(position.count * 4), thick = new Float32Array(position.count);
  for (let i = 0; i < position.count; i++) {
    const p = { x: position.getX(i), z: position.getZ(i) };
    const wet = ground.toRiver(p) < RIVER.half + 0.9 || ground.marshDepth(p) < 1, built = ground.toBuilding(p) < 0.5 || ground.toWall(p) < 0.35;
    thick[i] = wet || built ? 0 : ground.woodsDepth(p) > 1 ? 0.4 : 1;
  }
  const landMap = new THREE.DataTexture(land, columns + 1, rows + 1, THREE.RGBAFormat, THREE.HalfFloatType), growthMap = new THREE.DataTexture(growth, columns + 1, rows + 1);
  for (const map of [landMap, growthMap]) map.magFilter = map.minFilter = THREE.LinearFilter;
  const regrow = () => {
    for (let i = 0; i < position.count; i++) {
      land.set([half(color.getX(i)), half(color.getY(i)), half(color.getZ(i)), half(position.getY(i))], i * 4);
      const road = cover.getX(i), field = cover.getY(i);
      growth.set([255 * thick[i] * (1 - THREE.MathUtils.smoothstep(road, 0.15, 0.5)) * (Math.abs(field) > 0.3 ? 0 : 1), field < 0 ? Math.min(255, -field * 255) : 0], i * 4);
    }
    landMap.needsUpdate = growthMap.needsUpdate = true;
  };
  regrow();

  const random = randomFrom(19), corners: number[] = [], roots: number[] = [], faces: number[] = [];
  for (let b = 0; b < LAWN.blades; b++) {
    const a = b * 2.4, out = 0.04 + b * 0.035, turn = b * 1.9, wide = 0.011, tall = 0.7 + ((b * 3) % 5) * 0.09, first = corners.length / 3;
    for (const [up, side] of [[0, -1], [0, 1], [0.55, -0.8], [0.55, 0.8], [1, 0]]) { corners.push(Math.cos(turn) * side * wide, up * tall, Math.sin(turn) * side * wide); roots.push(Math.cos(a) * out, Math.sin(a) * out); }
    faces.push(...[0, 1, 2, 1, 3, 2, 2, 3, 4].map((v) => first + v));
  }
  const tuft = new THREE.InstancedBufferGeometry();
  tuft.setAttribute('position', new THREE.Float32BufferAttribute(corners, 3));
  tuft.setAttribute('normal', new THREE.Float32BufferAttribute(corners.map((_, i) => (i % 3 === 1 ? 1 : 0)), 3)); // lit like the ground
  tuft.setAttribute('root', new THREE.Float32BufferAttribute(roots, 2));
  tuft.setAttribute('spot', new THREE.InstancedBufferAttribute(new Float32Array(LAWN.tufts * 4).map(() => random()), 4));
  tuft.setIndex(faces);
  tuft.instanceCount = LAWN.tufts;
  const middle = { value: new THREE.Vector2() };
  /** Grass follows the camera around. Wheat stands where it was sown. */
  const grow = (sown: boolean, shape: THREE.BufferGeometry) => { const mesh = new THREE.Mesh(shape, fog.apply(new THREE.MeshStandardMaterial({ roughness: 0.85, side: THREE.DoubleSide }), {
    uniforms: { landMap: { value: landMap }, growthMap: { value: growthMap }, middle, windTime: wind.time, windDirection: wind.direction },
    declare: 'attribute vec2 root; attribute vec4 spot; uniform sampler2D landMap; uniform sampler2D growthMap; uniform vec2 middle; varying vec3 vTint;', declareFragment: 'varying vec3 vTint;', litFromAbove: true,
    vertex: `
${sown ? 'vec2 off = vec2(0.0), at = spot.xy + root;' : `vec2 off = (fract(spot.xy - middle / ${LAWN.wide.toFixed(1)}) - 0.5) * ${LAWN.wide.toFixed(1)}, at = middle + off + root;`}
      vec2 onMap = (at / vec2(${width.toFixed(1)}, ${depth.toFixed(1)}) + 0.5) * vec2(${columns}.0, ${rows}.0); onMap = (onMap + 0.5) / vec2(${columns + 1}.0, ${rows + 1}.0);
      vec4 below = texture2D(landMap, onMap); vec2 grows = texture2D(growthMap, onMap).rg;
      float wheat = step(0.35, grows.g), patchy = 0.62 + 0.38 * sin(at.x * 0.31 + sin(at.y * 0.23) * 2.0) * sin(at.y * 0.37 + 1.3);
      float size = ${sown ? 'wheat * (0.85 + 0.25 * spot.w)' : `step(spot.z, grows.r * (0.55 + 0.45 * patchy)) * (0.15 + 0.22 * spot.w * patchy + 0.06 * patchy)`};
      size *= 1.0 - smoothstep(0.4, 0.5, length(off) / ${LAWN.wide.toFixed(1)});
      float up = position.y, a = spot.w * 6.28; mat2 around = mat2(cos(a), -sin(a), sin(a), cos(a));
      float gust = sin(windTime * 1.7 - dot(at, windDirection) * 0.22) * 0.5 + 0.65 + sin(windTime * 4.1 + at.x * 1.3 + spot.z * 5.0) * 0.18;
      vec2 lean = windDirection * gust * 0.22 + (spot.zw - 0.5) * 0.7;
      transformed = vec3(at.x, below.a - 0.02, at.y) + vec3((around * position.xz) * step(0.001, size) + lean * up * up * size, 0.0).xzy;
      transformed.y += up * size;
      vec3 grass = below.rgb * mix(vec3(0.5), vec3(1.6, 1.65, 1.25), up) * (0.85 + 0.35 * spot.z);
      vTint = mix(grass, mix(vec3(0.2, 0.13, 0.04), vec3(0.66, 0.47, 0.17), up) * (0.8 + 0.4 * spot.z), wheat);`,
    color: 'diffuseColor.rgb = vTint;',
  }));
  mesh.receiveShadow = true;
  mesh.frustumCulled = false;
  return mesh; };
  const wheat: number[] = [];
  for (const { x, z, turn, wheat: ripe } of plowed.fields) if (ripe) for (let i = 0; i < WHEAT; i++) {
    const a = (random() * 2 - 1) * FIELD.halfWidth, b = (random() * 2 - 1) * FIELD.halfDepth, row = Math.round(b / 0.24) * 0.24 + (random() - 0.5) * 0.09; // sown in rows
    wheat.push(x + a * Math.cos(turn) + row * Math.sin(turn), z - a * Math.sin(turn) + row * Math.cos(turn), random(), random());
  }
  const ears = tuft.clone() as THREE.InstancedBufferGeometry;
  ears.setAttribute('spot', new THREE.InstancedBufferAttribute(new Float32Array(wheat), 4));
  ears.instanceCount = wheat.length / 4;
  return { meshes: [grow(false, tuft), ...(wheat.length ? [grow(true, ears)] : [])], regrow, follow: (x, z) => middle.value.set(x, z) };
}

/** The same crown, but with many small leaves standing out all over it. They are lit like the crown they belong to, which keeps the light soft. */
export function leafed(crown: THREE.BufferGeometry, count: number, long: number, wide: number, seed: number): THREE.BufferGeometry {
  const random = randomFrom(seed), { position, normal, color } = crown.attributes as Record<string, THREE.BufferAttribute>, index = crown.index!, a = new THREE.Vector3(), b = new THREE.Vector3(), c = new THREE.Vector3();
  const corner = (i: number, into: THREE.Vector3) => into.fromBufferAttribute(position, index.getX(i)), sums: number[] = [];
  let area = 0;
  for (let i = 0; i < index.count; i += 3) { corner(i, a); corner(i + 1, b); corner(i + 2, c); area += b.sub(a).cross(c.sub(a)).length(); sums.push(area); }
  const inner = new THREE.Vector3(), out = new THREE.Vector3(), positions = Array.from(position.array), normals = Array.from(normal.array), colors: number[] = Array.from(color.array).map((v) => v * 0.7), faces = Array.from(index.array);
  for (let i = 0; i < position.count; i++) { inner.fromBufferAttribute(position, i).addScaledVector(out.fromBufferAttribute(normal, i), -0.06); inner.toArray(positions, i * 3); } // the crown itself is only the dark inside now
  for (let n = 0; n < count; n++) {
    const goal = random() * area;
    let low = 0, high = sums.length - 1;
    while (low < high) { const mid = (low + high) >> 1; if (sums[mid] < goal) low = mid + 1; else high = mid; }
    let u = random(), v = random();
    if (u + v > 1) { u = 1 - u; v = 1 - v; }
    const [i, j, k] = [0, 1, 2].map((s) => index.getX(low * 3 + s)), mix = (from: THREE.BufferAttribute, into: THREE.Vector3) => into.fromBufferAttribute(from, i).multiplyScalar(1 - u - v).addScaledVector(b.fromBufferAttribute(from, j), u).addScaledVector(c.fromBufferAttribute(from, k), v);
    const at = mix(position, new THREE.Vector3()), up = mix(normal, new THREE.Vector3()).normalize(), shade = 0.8 + random() * 0.5, size = 0.7 + random() * 0.6;
    const way = new THREE.Vector3(random() - 0.5, random() - 0.75, random() - 0.5).normalize().addScaledVector(up, 0.35).normalize(), across = way.clone().cross(new THREE.Vector3(random() - 0.5, random() - 0.5, random() - 0.5)).normalize(), first = positions.length / 3;
    at.addScaledVector(up, (random() - 0.35) * long * 0.8);
    for (const [ahead, side] of [[-0.5, 0], [0, 0.5], [0.5, 0], [0, -0.5]]) {
      const p = at.clone().addScaledVector(way, ahead * long * size).addScaledVector(across, side * wide * size);
      positions.push(p.x, p.y, p.z);
      normals.push(up.x, up.y, up.z);
      colors.push(color.getX(i) * shade, color.getY(i) * shade, color.getZ(i) * shade * 0.9);
    }
    faces.push(first, first + 1, first + 2, first, first + 2, first + 3);
  }
  const made = new THREE.BufferGeometry();
  made.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  made.setAttribute('normal', new THREE.Float32BufferAttribute(normals, 3));
  made.setAttribute('color', new THREE.Float32BufferAttribute(colors, 3));
  made.setIndex(faces);
  return made;
}
