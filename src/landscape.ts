// Draws the battlefields: rolling or frozen ground, swaying grass, trees, rocks and falling snow.
import * as THREE from 'three';
import { mergeVertices } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { wind } from './flags';
import type { FogOfWar } from './fog';
import { MAP, groundOf, randomFrom, type Ground } from './map';
import { hoop, limb, merge, paint, turned, type V3 } from './shapes';

const GRASS_TUFTS = 15000;
const DRY_TUFTS = 3500; // what pokes through the snow

let current = groundOf('forest');
export const groundHeight = (x: number, z: number) => current.height(x, z);
export const setGround = (ground: Ground) => { current = ground; };

const sway = (stiffness: string, amount: number) => `
  vec3 root = instanceMatrix[3].xyz;
  float gust = sin(windTime * 1.7 - dot(root.xz, windDirection) * 0.22) * 0.5 + 0.65 + sin(windTime * 4.1 + root.x * 1.3) * 0.12;
  float bendBy = ${stiffness} * gust * ${amount.toFixed(3)};
  // The tuft is turned at random, so undo its turn to lean downwind.
  vec2 lean = vec2(dot(instanceMatrix[0].xz, windDirection), dot(instanceMatrix[2].xz, windDirection));
  transformed.xz += lean * bendBy;`;

export interface Landscape { group: THREE.Group; surface: THREE.Mesh; grass: THREE.Object3D; snowfall: THREE.Points | null }
export function buildLandscape(fog: FogOfWar, ground: Ground): Landscape {
  setGround(ground);
  const group = new THREE.Group();
  const surface = buildSurface(fog, ground);
  const grass = buildGrass(fog, ground);
  const snowfall = ground.spec.snowy ? buildSnowfall() : null;
  group.add(surface, grass, ...buildTrees(fog, ground), buildRocks(fog, ground), ...(snowfall ? [snowfall] : []));
  return { group, surface, grass, snowfall };
}

/** Bumps the surface by a noise pattern, so low sun picks out every tuft and drift. */
const bumps = (pattern: string, strength: number) => `
  { vec2 e = vec2(0.14, 0.0); vec2 q = vField.xz;
    #define BUMP(p) (${pattern})
    float dx = BUMP(q + e.xy) - BUMP(q - e.xy), dz = BUMP(q + e.yx) - BUMP(q - e.yx);
    normal = normalize(normal - (viewMatrix * vec4(dx, 0.0, dz, 0.0)).xyz * ${strength.toFixed(2)}); }`;

function buildSurface(fog: FogOfWar, ground: Ground): THREE.Mesh {
  const { snowy } = ground.spec;
  const geometry = new THREE.PlaneGeometry(MAP.halfWidth * 2 + 60, MAP.halfDepth * 2 + 60, 280, 210).rotateX(-Math.PI / 2);
  const position = geometry.attributes.position;
  const colors: number[] = [], ice: number[] = [];
  const [open, patchy, woods] = snowy ? [0xc6d1de, 0xa9b8ca, 0x8f9db0] : [0x66753a, 0x8b8648, 0x4a3f2a];
  const meadow = new THREE.Color(open), dry = new THREE.Color(patchy), soil = new THREE.Color(woods), mixed = new THREE.Color();
  for (let i = 0; i < position.count; i++) {
    const x = position.getX(i), z = position.getZ(i), p = { x, z };
    const height = ground.height(x, z);
    position.setY(i, height);
    const patch = 0.5 + 0.5 * Math.sin(x * 0.11 + Math.sin(z * 0.17) * 1.7) * Math.cos(z * 0.13 + x * 0.04);
    mixed.copy(meadow).lerp(dry, patch * 0.65).lerp(soil, THREE.MathUtils.smoothstep(ground.woodsDepth(p), 0.95, 1.1) * 0.85);
    // Soft shade in hollows and under the trees.
    const around = (ground.height(x + 4, z) + ground.height(x - 4, z) + ground.height(x, z + 4) + ground.height(x, z - 4)) / 4;
    let light = THREE.MathUtils.clamp(1 - (around - height) * 1.5, 0.62, 1.16);
    for (const tree of ground.trees) {
      const d = Math.hypot(tree.x - x, tree.z - z) / (3.4 * tree.size);
      if (d < 1) light *= 0.56 + 0.44 * d * d;
    }
    light = Math.max(light, 0.34);
    colors.push(mixed.r * light, mixed.g * light, mixed.b * light);
    ice.push(1 - THREE.MathUtils.smoothstep(ground.iceDepth(p), 0.93, 1.01));
  }
  geometry.setAttribute('color', new THREE.Float32BufferAttribute(colors, 3));
  geometry.setAttribute('ice', new THREE.Float32BufferAttribute(ice, 1));
  geometry.computeVertexNormals();
  const grassy = `
    float grain = noise(vField.xz * 0.6) * 0.45 + noise(vField.xz * 2.7) * 0.3 + noise(vField.xz * 11.0) * 0.25;
    diffuseColor.rgb *= 0.66 + grain * 0.66;
    diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.19, 0.145, 0.085), smoothstep(0.62, 0.8, noise(vField.xz * 0.23 + 7.0) * 0.7 + grain * 0.35) * 0.55);`;
  const snowyColor = `
    float drift = noise(vField.xz * 0.35) * 0.6 + noise(vField.xz * 1.9) * 0.4;
    diffuseColor.rgb *= 0.84 + drift * 0.24;
    if (vIce > 0.01) {
      // Dark, deep ice with white cracks and wind-blown snow lying on it.
      vec2 w = vField.xz + 0.7 * vec2(noise(vField.xz * 0.5), noise(vField.xz * 0.5 + 9.0));
      float deep = noise(w * 0.12) * 0.6 + noise(w * 0.5) * 0.4;
      vec3 frozen = mix(vec3(0.03, 0.095, 0.14), vec3(0.13, 0.27, 0.34), deep);
      float crackA = abs(noise(w * 0.21 + 3.0) - 0.5), crackB = abs(noise(w * 0.47 + 21.0) - 0.5), crackC = abs(noise(w * 1.1 + 40.0) - 0.5);
      float cracks = (1.0 - smoothstep(0.0, 0.007, crackA)) * 0.8 + 0.35 * (1.0 - smoothstep(0.0, 0.008, crackB)) + 0.1 * (1.0 - smoothstep(0.0, 0.02, crackC));
      frozen = mix(frozen, vec3(0.75, 0.86, 0.92), clamp(cracks, 0.0, 1.0) * 0.8);
      float dusting = smoothstep(0.52, 0.74, noise(vField.xz * 0.16 + 5.0) * 0.65 + noise(vField.xz * vec2(0.5, 1.4)) * 0.35);
      bare = vIce * (1.0 - dusting);
      diffuseColor.rgb = mix(diffuseColor.rgb, frozen, bare);
    }`;
  const material = fog.apply(new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.95 }), snowy ? {
    declare: 'attribute float ice; varying float vIce;', vertex: 'vIce = ice;',
    declareFragment: 'varying float vIce; float bare = 0.0;', color: snowyColor,
    relief: `roughnessFactor = mix(roughnessFactor, 0.2, bare); if (bare < 0.5) ${bumps('noise(p * 0.8) * 0.75 + noise(p * 2.6) * 0.3', 0.7)}`,
  } : { color: grassy, relief: bumps('noise(p * 1.1) * 0.6 + noise(p * 3.7) * 0.4', 0.85) });
  const mesh = new THREE.Mesh(geometry, material);
  mesh.receiveShadow = true;
  mesh.renderOrder = -2;
  return mesh;
}

/** Flakes drift past the camera in a box that follows it. */
function buildSnowfall(): THREE.Points {
  const random = randomFrom(3);
  const flakes = Array.from({ length: 2600 * 3 }, () => random());
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.Float32BufferAttribute(flakes, 3));
  const material = new THREE.ShaderMaterial({
    transparent: true, depthWrite: false,
    uniforms: { windTime: wind.time, windDirection: wind.direction, focus: { value: new THREE.Vector3() }, box: { value: 60 }, pixels: { value: 800 } },
    vertexShader: `
      uniform float windTime; uniform vec2 windDirection; uniform vec3 focus; uniform float box; uniform float pixels; varying float vFade;
      void main() {
        float own = fract(position.x * 7.3 + position.y * 3.1);
        vec3 drift = vec3(windDirection.x * 2.4, -(1.7 + own * 1.3), windDirection.y * 2.4) * windTime;
        drift.xz += vec2(sin(windTime * 0.9 + own * 40.0), cos(windTime * 0.7 + own * 30.0)) * 0.5;
        vec3 p = (fract(position + (drift - focus) / box) - 0.5) * box + focus;
        vec4 view = viewMatrix * vec4(p, 1.0);
        gl_Position = projectionMatrix * view;
        gl_PointSize = max(1.4, (0.035 + own * 0.05) * pixels / -view.z);
        vFade = smoothstep(2.0, 6.0, -view.z);
      }`,
    fragmentShader: 'varying float vFade; void main() { gl_FragColor = vec4(1.0, 1.0, 1.0, 0.75 * vFade * smoothstep(0.5, 0.15, length(gl_PointCoord - 0.5))); }',
  });
  const points = new THREE.Points(geometry, material);
  points.frustumCulled = false;
  return points;
}

function buildGrass(fog: FogOfWar, ground: Ground): THREE.InstancedMesh {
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
    vertex: sway('position.y * position.y', 0.75), litFromAbove: true,
    color: 'diffuseColor.rgb *= 0.75 + 0.5 * noise(vField.xz * 3.0);',
  });
  const mesh = new THREE.InstancedMesh(tuft, material, ground.spec.snowy ? DRY_TUFTS : GRASS_TUFTS);
  const matrix = new THREE.Matrix4(), turn = new THREE.Quaternion(), up = new THREE.Vector3(0, 1, 0), color = new THREE.Color();
  for (let i = 0; i < mesh.count;) {
    const x = (random() * 2 - 1) * MAP.halfWidth, z = (random() * 2 - 1) * MAP.halfDepth;
    const depth = ground.woodsDepth({ x, z });
    if (ground.iceDepth({ x, z }) < 1.02) continue;
    // Thick in patches, thinner under the trees.
    if (random() > (depth > 1 ? 0.35 : 0.4 + 0.6 * Math.sin(x * 0.19 + 2) * Math.cos(z * 0.23))) continue;
    const s = 0.75 + random() * 0.8;
    matrix.compose(new THREE.Vector3(x, groundHeight(x, z), z), turn.setFromAxisAngle(up, random() * 6.28), new THREE.Vector3(s, s, s));
    mesh.setMatrixAt(i, matrix);
    if (ground.spec.snowy) mesh.setColorAt(i, color.setHSL(0.11 + random() * 0.03, 0.3, 0.2 + random() * 0.12));
    else mesh.setColorAt(i, color.setHSL(0.2 + random() * 0.055, 0.42 + random() * 0.14, 0.075 + random() * 0.055));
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

/** Settles snow on whatever faces the sky. */
const SNOW_CAPS = `
  float skyward = inverseTransformDirection(normal, viewMatrix).y;
  float settled = smoothstep(0.12, 0.55, skyward + (noise(vField.xz * 2.2 + vField.y) - 0.5) * 0.6);
  diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.83, 0.88, 0.94), settled * 0.94);`;

function buildTrees(fog: FogOfWar, ground: Ground): THREE.InstancedMesh[] {
  const random = randomFrom(11);
  const relief = ground.spec.snowy ? SNOW_CAPS : undefined;
  const matrix = new THREE.Matrix4(), turn = new THREE.Quaternion(), up = new THREE.Vector3(0, 1, 0), color = new THREE.Color();
  return treeModels().flatMap((model, kind) => {
    const trees = ground.trees.filter((t) => t.kind === kind);
    const wood = new THREE.InstancedMesh(model.wood, fog.apply(new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.95 }), { color: 'diffuseColor.rgb *= 0.65 + 0.6 * noise(vec2(vField.x * 9.0 + vField.z * 9.0, vField.y * 2.5));', relief }), trees.length);
    const leaves = new THREE.InstancedMesh(model.leaves, fog.apply(new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.85 }), {
      leaves: true, relief, vertex: sway('max(0.0, position.y - 2.0)', 0.028),
      color: `
        float leafy = noise(vField.xz * 5.0 + vField.y * 3.0) * 0.55 + noise(vField.zy * 11.0 + vField.x * 5.0) * 0.45;
        // Darker underneath and toward the trunk, like real foliage.
        diffuseColor.rgb *= (0.45 + leafy * 0.95) * smoothstep(-3.0, 6.0, vField.y);`,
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

function buildRocks(fog: FogOfWar, ground: Ground): THREE.InstancedMesh {
  const random = randomFrom(23);
  const mesh = new THREE.InstancedMesh(leafMass([0, 0, 0], [0.6, 0.4, 0.5], 4, 0x8a867b), fog.apply(new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.9 }), { color: 'diffuseColor.rgb *= 0.7 + 0.5 * noise(vField.xz * 6.0 + vField.y * 4.0);', relief: ground.spec.snowy ? SNOW_CAPS : undefined }), 70);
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
