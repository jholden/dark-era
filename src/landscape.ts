// The forest clearing: rolling ground, swaying grass, trees and rocks.
import * as THREE from 'three';
import { mergeVertices } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { wind } from './flags';
import type { FogOfWar } from './fog';
import { HILL, MAP, TREES, distance, randomFrom, woodsDepth } from './map';
import { hoop, limb, merge, paint, turned, type V3 } from './shapes';

const HILL_HEIGHT = 5.5;
const GRASS_TUFTS = 15000;

export function groundHeight(x: number, z: number): number {
  const t = Math.min(1, distance({ x, z }, HILL) / (HILL.radius * 1.9));
  const rolling = Math.sin(x * 0.07 + 1) * Math.cos(z * 0.09) * 0.5 + Math.sin(x * 0.17 + z * 0.13) * 0.16;
  return HILL_HEIGHT * (1 - t * t * (3 - 2 * t)) + rolling;
}

const SWAY = `uniform float windTime; uniform vec2 windDirection;`;
const swayUniforms = { windTime: wind.time, windDirection: wind.direction };
const sway = (stiffness: string, amount: number) => `
  vec3 root = instanceMatrix[3].xyz;
  float gust = sin(windTime * 1.7 - dot(root.xz, windDirection) * 0.22) * 0.5 + 0.65 + sin(windTime * 4.1 + root.x * 1.3) * 0.12;
  float bendBy = ${stiffness} * gust * ${amount.toFixed(3)};
  // The tuft is turned at random, so undo its turn to lean downwind.
  vec2 lean = vec2(dot(instanceMatrix[0].xz, windDirection), dot(instanceMatrix[2].xz, windDirection));
  transformed.xz += lean * bendBy;`;

export function buildLandscape(fog: FogOfWar): { group: THREE.Group; ground: THREE.Mesh; grass: THREE.Object3D } {
  const group = new THREE.Group();
  const ground = buildGround(fog);
  const grass = buildGrass(fog);
  group.add(ground, buildHillMarker(), grass, ...buildTrees(fog), buildRocks(fog));
  return { group, ground, grass };
}

function buildGround(fog: FogOfWar): THREE.Mesh {
  const geometry = new THREE.PlaneGeometry(MAP.halfWidth * 2 + 60, MAP.halfDepth * 2 + 60, 240, 180).rotateX(-Math.PI / 2);
  const position = geometry.attributes.position;
  const colors: number[] = [];
  const meadow = new THREE.Color(0x66753a), dry = new THREE.Color(0x8b8648), soil = new THREE.Color(0x4a3f2a), mixed = new THREE.Color();
  for (let i = 0; i < position.count; i++) {
    const x = position.getX(i), z = position.getZ(i);
    position.setY(i, groundHeight(x, z));
    const patch = 0.5 + 0.5 * Math.sin(x * 0.11 + Math.sin(z * 0.17) * 1.7) * Math.cos(z * 0.13 + x * 0.04);
    mixed.copy(meadow).lerp(dry, patch * 0.65).lerp(soil, THREE.MathUtils.smoothstep(woodsDepth({ x, z }), 0.95, 1.1) * 0.85);
    colors.push(mixed.r, mixed.g, mixed.b);
  }
  geometry.setAttribute('color', new THREE.Float32BufferAttribute(colors, 3));
  geometry.computeVertexNormals();
  const material = fog.apply(new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.95 }), {
    color: `
      float grain = noise(vField.xz * 0.6) * 0.45 + noise(vField.xz * 2.7) * 0.3 + noise(vField.xz * 11.0) * 0.25;
      diffuseColor.rgb *= 0.72 + grain * 0.58;
      diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.19, 0.145, 0.085), smoothstep(0.62, 0.8, noise(vField.xz * 0.23 + 7.0) * 0.7 + grain * 0.35) * 0.55);`,
  });
  const ground = new THREE.Mesh(geometry, material);
  ground.receiveShadow = true;
  ground.renderOrder = -2;
  return ground;
}

/** The capture zone's ring, draped over the slope. */
function buildHillMarker(): THREE.Mesh {
  const geometry = new THREE.RingGeometry(HILL.radius - 0.11, HILL.radius, 120).rotateX(-Math.PI / 2).translate(HILL.x, 0, HILL.z);
  const position = geometry.attributes.position;
  for (let i = 0; i < position.count; i++) position.setY(i, groundHeight(position.getX(i), position.getZ(i)) + 0.06);
  const ring = new THREE.Mesh(geometry, new THREE.MeshBasicMaterial({ color: 0xc79a3c, depthTest: false, depthWrite: false }));
  ring.renderOrder = -1;
  return ring;
}

function buildGrass(fog: FogOfWar): THREE.InstancedMesh {
  const random = randomFrom(7);
  // Flat, curved blades: thousands of tufts have to stay cheap to draw.
  const corners: number[] = [], faces: number[] = [];
  for (let i = 0; i < 6; i++) {
    const a = i * 2.4, out = { x: Math.cos(a), z: Math.sin(a) }, h = 0.34 + (i % 4) * 0.09, first = corners.length / 3;
    for (const [up, reach, width] of [[-0.05, 0.05, 0.026], [0.6 * h, 0.1, 0.02], [h, 0.24, 0]]) {
      for (const side of width ? [-1, 1] : [0]) corners.push(out.x * reach - out.z * side * width, up, out.z * reach + out.x * side * width);
    }
    faces.push(...[0, 1, 2, 1, 3, 2, 2, 3, 4].map((v) => first + v));
  }
  const tuft = new THREE.BufferGeometry();
  tuft.setAttribute('position', new THREE.Float32BufferAttribute(corners, 3));
  tuft.setAttribute('normal', new THREE.Float32BufferAttribute(corners.map((_, i) => (i % 3 === 1 ? 1 : 0)), 3)); // lit like the ground
  tuft.setIndex(faces);
  const material = fog.apply(new THREE.MeshStandardMaterial({ roughness: 0.9, side: THREE.DoubleSide }), {
    declare: SWAY, uniforms: swayUniforms, vertex: sway('position.y * position.y', 0.75), litFromAbove: true,
    color: 'diffuseColor.rgb *= 0.75 + 0.5 * noise(vField.xz * 3.0);',
  });
  const mesh = new THREE.InstancedMesh(tuft, material, GRASS_TUFTS);
  const matrix = new THREE.Matrix4(), turn = new THREE.Quaternion(), up = new THREE.Vector3(0, 1, 0), color = new THREE.Color();
  for (let i = 0; i < GRASS_TUFTS;) {
    const x = (random() * 2 - 1) * MAP.halfWidth, z = (random() * 2 - 1) * MAP.halfDepth;
    const depth = woodsDepth({ x, z });
    // Thick in patches, thinner under the trees.
    if (random() > (depth > 1 ? 0.35 : 0.4 + 0.6 * Math.sin(x * 0.19 + 2) * Math.cos(z * 0.23))) continue;
    const s = 0.75 + random() * 0.8;
    matrix.compose(new THREE.Vector3(x, groundHeight(x, z), z), turn.setFromAxisAngle(up, random() * 6.28), new THREE.Vector3(s, s, s));
    mesh.setMatrixAt(i, matrix);
    mesh.setColorAt(i, color.setHSL(0.2 + random() * 0.055, 0.42 + random() * 0.14, 0.075 + random() * 0.055));
    i++;
  }
  mesh.receiveShadow = true;
  mesh.frustumCulled = false;
  return mesh;
}

/** A rounded, lumpy mass of leaves. */
function leafMass(at: V3, size: V3, seed: number, color: number): THREE.BufferGeometry {
  const raw = new THREE.IcosahedronGeometry(1, 4);
  raw.deleteAttribute('uv');
  raw.deleteAttribute('normal');
  const g = mergeVertices(raw);
  const p = g.attributes.position;
  for (let i = 0; i < p.count; i++) {
    const [x, y, z] = [p.getX(i), p.getY(i), p.getZ(i)];
    const lump = 1 + 0.13 * Math.sin(x * 5 + seed) * Math.sin(y * 5.5 + seed * 2) + 0.09 * Math.sin(z * 9 + seed * 3 + x * 4);
    p.setXYZ(i, x * lump * size[0] + at[0], y * lump * size[1] + at[1], z * lump * size[2] + at[2]);
  }
  g.computeVertexNormals();
  return paint(g, color);
}

function treeModels(): { wood: THREE.BufferGeometry; leaves: THREE.BufferGeometry }[] {
  const trunk = (color: number, height: number, radius: number, branches: V3[]) => merge([
    limb([[0, -0.4, 0], [0.04, 0.5, 0.02], [-0.06, height * 0.55, 0.05], [0.03, height, 0]], [radius * 1.9, radius * 1.1, radius * 0.85, radius * 0.4], color, { sides: 9, rings: 12 }),
    ...branches.map(([x, y, z]) => limb([[0, y - 1.1, 0], [x * 0.5, y - 0.4, z * 0.5], [x, y, z]], [radius * 0.55, radius * 0.4, radius * 0.18], color, { sides: 6, rings: 5 })),
  ]);
  const crown = (color: number, masses: [V3, V3][]) => merge(masses.map(([at, size], i) => leafMass(at, size, i * 1.7 + color, color)));
  // Skirts of a fir tree, each with a drooping, uneven hem.
  const fir = merge(Array.from({ length: 6 }, (_, i) => {
    const y = 1.7 + i * 1.08, r = 1.95 - i * 0.3;
    const g = turned([[r * 0.35, y + 0.12], [r * 0.92, y - 0.32], [r, y - 0.26], [r * 0.62, y + 0.42], [r * 0.2, y + 1.3], [0.01, y + 1.75]], 0x2f4a30, { sides: 35, steps: 11 });
    const p = g.attributes.position;
    for (let v = 0; v < p.count; v++) {
      const a = Math.atan2(p.getZ(v), p.getX(v)), out = Math.hypot(p.getX(v), p.getZ(v)) / r;
      const k = 1 + 0.13 * out * Math.sin(a * 7 + i * 2);
      p.setXYZ(v, p.getX(v) * k, p.getY(v) - 0.12 * out * Math.cos(a * 7 + i * 2), p.getZ(v) * k);
    }
    g.computeVertexNormals();
    return g;
  }));
  return [
    { // oak
      wood: trunk(0x57432f, 4.2, 0.3, [[1.3, 4, 0.5], [-1.2, 4.2, 0.4], [0.2, 4.3, -1.3]]),
      leaves: crown(0x4a6b2c, [[[0, 6.1, 0], [1.9, 1.45, 1.9]], [[1.6, 4.9, 0.6], [1.45, 1.1, 1.4]], [[-1.5, 5.1, 0.6], [1.5, 1.15, 1.4]], [[0.2, 4.9, -1.6], [1.55, 1.1, 1.35]], [[0.3, 4.8, 1.6], [1.3, 1, 1.2]], [[-0.5, 7, -0.3], [1.2, 0.95, 1.2]]]),
    },
    { // birch
      wood: trunk(0xcfc8b8, 5.4, 0.17, [[0.8, 4.8, 0.3], [-0.7, 5.2, -0.4]]),
      leaves: crown(0x7d9440, [[[0, 7, 0], [1.15, 1.4, 1.15]], [[0.7, 5.6, 0.3], [1.05, 1.05, 1]], [[-0.7, 5.8, -0.35], [1.05, 1.1, 1]], [[0.05, 4.8, 0.55], [0.9, 0.8, 0.85]]]),
    },
    { wood: trunk(0x4a3526, 7.5, 0.22, []), leaves: fir },
  ];
}

function buildTrees(fog: FogOfWar): THREE.InstancedMesh[] {
  const random = randomFrom(11);
  const matrix = new THREE.Matrix4(), turn = new THREE.Quaternion(), up = new THREE.Vector3(0, 1, 0), color = new THREE.Color();
  return treeModels().flatMap((model, kind) => {
    const trees = TREES.filter((t) => t.kind === kind);
    const wood = new THREE.InstancedMesh(model.wood, fog.apply(new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.95 }), { color: 'diffuseColor.rgb *= 0.65 + 0.6 * noise(vec2(vField.x * 9.0 + vField.z * 9.0, vField.y * 2.5));' }), trees.length);
    const leaves = new THREE.InstancedMesh(model.leaves, fog.apply(new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.85 }), {
      declare: SWAY, uniforms: swayUniforms, leaves: true, vertex: sway('max(0.0, position.y - 2.0)', 0.028),
      color: `
        float leafy = noise(vField.xz * 5.0 + vField.y * 3.0) * 0.55 + noise(vField.zy * 11.0 + vField.x * 5.0) * 0.45;
        diffuseColor.rgb *= 0.5 + leafy * 0.95;`,
    }), trees.length);
    trees.forEach((tree, i) => {
      matrix.compose(new THREE.Vector3(tree.x, groundHeight(tree.x, tree.z), tree.z), turn.setFromAxisAngle(up, random() * 6.28), new THREE.Vector3(tree.size, tree.size * (0.9 + random() * 0.25), tree.size));
      wood.setMatrixAt(i, matrix);
      leaves.setMatrixAt(i, matrix);
      leaves.setColorAt(i, color.setHSL(0.17 + random() * 0.12, 0.25, 0.78 + random() * 0.2));
    });
    for (const mesh of [wood, leaves]) { mesh.castShadow = mesh.receiveShadow = true; mesh.frustumCulled = false; }
    return [wood, leaves];
  });
}

function buildRocks(fog: FogOfWar): THREE.InstancedMesh {
  const random = randomFrom(23);
  const mesh = new THREE.InstancedMesh(leafMass([0, 0, 0], [0.6, 0.4, 0.5], 4, 0x8a867b), fog.apply(new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.9 }), { color: 'diffuseColor.rgb *= 0.7 + 0.5 * noise(vField.xz * 6.0 + vField.y * 4.0);' }), 70);
  const matrix = new THREE.Matrix4(), turn = new THREE.Quaternion();
  for (let i = 0; i < mesh.count; i++) {
    const x = (random() * 2 - 1) * MAP.halfWidth, z = (random() * 2 - 1) * MAP.halfDepth, s = 0.3 + random() * 0.9;
    matrix.compose(new THREE.Vector3(x, groundHeight(x, z), z), turn.setFromEuler(new THREE.Euler(random(), random() * 6, random())), new THREE.Vector3(s, s, s));
    mesh.setMatrixAt(i, matrix);
  }
  mesh.castShadow = mesh.receiveShadow = true;
  mesh.frustumCulled = false;
  return mesh;
}

/** A thin ring to lay under a selected man. */
export const selectionRing = () => hoop([0, 0, 0], 0.5, 0.035, 0xffffff);
