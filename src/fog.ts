// Fog of war on the ground, grass, trees and fallen men, plus see-through leaves above your own troops.
import * as THREE from 'three';
import { wind } from './flags';
import { MAP, distance, lookouts, type Ground, type Point } from './map';

const COLUMNS = 128, ROWS = 88;
const MARGIN = 10; // the picture reaches a little past the map edge
const WIDTH = (MAP.halfWidth + MARGIN) * 2, DEPTH = (MAP.halfDepth + MARGIN) * 2;
const SOFT_EDGE = 7;
const LEAF_WINDOW = 5;

/** Fading, grime, mud on the legs, and shadow where the body folds in on itself. */
const WORN_CLOTH = `
  float mottled = noise(vBody.xy * 9.0 + vBody.z * 5.0 + vWear * 30.0) * 0.6 + noise(vBody.zy * 23.0 + vWear * 50.0) * 0.4;
  diffuseColor.rgb *= mix(1.0, 0.78 + mottled * 0.36, vCloth);
  float weave = noise(vBody.xy * 260.0) * noise(vBody.zy * 260.0);
  diffuseColor.rgb *= mix(1.0, 0.9 + weave * 0.36, vCloth * smoothstep(16.0, 5.0, length(vField - cameraPosition)));
  float mud = smoothstep(0.62, 0.05, vBody.y + (mottled - 0.5) * 0.5) * (0.25 + 0.6 * vWear) * vCloth;
  diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.13, 0.095, 0.06), mud);
  float armpit = bell((abs(vBody.x) - 0.18) / 0.05) * bell((vBody.y - 1.2) / 0.15);
  float crotch = bell(vBody.x / 0.06) * bell((vBody.y - 0.78) / 0.12);
  float collar = bell((vBody.y - 1.525) / 0.03);
  diffuseColor.rgb *= 1.0 - 0.45 * max(max(armpit * vCloth, crotch * vCloth), collar);`;

/** Creases in the cloth, deepest at the elbows, waist and knees. They fade with distance, where they would only flicker. */
const CLOTH_FOLDS = `
  {
    float away = length(vViewPosition);
    float depth = vCloth * smoothstep(34.0, 9.0, away);
    if (depth > 0.01) {
      vec3 b = vBody + 0.02 * vWear;
      float bends = 0.55 + bell((b.y - 0.5) / 0.1) + 0.8 * bell((b.y - 1.02) / 0.09) + 0.6 * bell((b.y - 1.15) / 0.06) * step(0.17, abs(b.x));
      float warp = noise(b.xz * 14.0 + b.y * 6.0) * 0.35;
      float folds = abs(noise(vec2((b.x + b.z) * 7.0, b.y * 26.0 + warp * 9.0)) - 0.5) + 0.6 * abs(noise(vec2((b.x - b.z) * 12.0 + 7.0, b.y * 41.0 - warp * 12.0)) - 0.5);
      float h = folds * bends * depth * 0.022;
      vec3 sx = dFdx(-vViewPosition), sy = dFdy(-vViewPosition);
      vec3 r1 = cross(sy, normal), r2 = cross(normal, sx);
      float det = dot(sx, r1) * faceDirection;
      normal = normalize(abs(det) * normal - sign(det) * (dFdx(h) * r1 + dFdy(h) * r2));
    }
  }`;

export class FogOfWar {
  // Red: how visible a spot is. Green: whether your men stand there.
  private readonly pixels = new Uint8Array(COLUMNS * ROWS * 4);
  private readonly goal = new Float32Array(COLUMNS * ROWS * 2);
  private readonly shown = new Float32Array(COLUMNS * ROWS * 2);
  private readonly texture = new THREE.DataTexture(this.pixels, COLUMNS, ROWS);
  private readonly cells: (Point & { sight: number })[] = [];
  private readonly uniforms = {
    fogMap: { value: this.texture }, fogSize: { value: new THREE.Vector2(WIDTH, DEPTH) },
    windTime: wind.time, windDirection: wind.direction, // clouds drift with the wind too
  };

  constructor() {
    this.texture.magFilter = this.texture.minFilter = THREE.LinearFilter;
    for (let row = 0; row < ROWS; row++) for (let column = 0; column < COLUMNS; column++) {
      const p = { x: ((column + 0.5) / COLUMNS - 0.5) * WIDTH, z: ((row + 0.5) / ROWS - 0.5) * DEPTH };
      this.cells.push({ ...p, sight: 0 });
    }
  }

  setGround(ground: Ground) {
    for (const cell of this.cells) cell.sight = ground.sightTo(cell);
  }

  /** With no men given, the whole field is lit, as behind the menu. */
  look(men: Point[] | null) {
    const observers = men && lookouts(men);
    this.cells.forEach((cell, i) => {
      let near = Infinity;
      if (observers) for (const o of observers) near = Math.min(near, distance(o, cell));
      const offMap = Math.max(Math.abs(cell.x) - MAP.halfWidth, Math.abs(cell.z) - MAP.halfDepth, 0);
      const edge = 1 - offMap / MARGIN;
      this.goal[i * 2] = edge * (observers ? THREE.MathUtils.clamp((cell.sight - near) / SOFT_EDGE + 0.5, 0, 1) : 1);
      this.goal[i * 2 + 1] = THREE.MathUtils.clamp((LEAF_WINDOW - near) / 2, 0, 1);
    });
  }

  animate(dt: number) {
    const blend = 1 - Math.exp(-dt * 4);
    for (let i = 0; i < COLUMNS * ROWS; i++) {
      for (const channel of [0, 1]) {
        const at = i * 2 + channel;
        this.shown[at] += (this.goal[at] - this.shown[at]) * blend;
        this.pixels[i * 4 + channel] = this.shown[at] * 255;
      }
    }
    this.texture.needsUpdate = true;
  }

  /**
   * Makes a material darken in the fog and under passing clouds. The options add shader code: `vertex` moves points,
   * `color` changes the base color, `relief` runs once the surface direction is known, and `figure` tints and polishes men.
   */
  apply<T extends THREE.Material>(material: T, extra: { declare?: string; declareFragment?: string; vertex?: string; color?: string; relief?: string; figure?: boolean; leaves?: boolean; litFromAbove?: boolean; uniforms?: Record<string, THREE.IUniform> } = {}): T {
    // Three.js reuses compiled shaders unless told that these differ.
    material.customProgramCacheKey = () => JSON.stringify([extra.vertex, extra.color, extra.relief, extra.figure, extra.leaves, extra.litFromAbove]);
    material.onBeforeCompile = (shader) => {
      Object.assign(shader.uniforms, this.uniforms, extra.uniforms);
      shader.vertexShader = shader.vertexShader
        .replace('#include <common>', `#include <common>\nvarying vec3 vField;\nuniform float windTime; uniform vec2 windDirection;\n${extra.declare ?? ''}
          ${extra.figure ? 'attribute float finish; attribute vec4 person; varying float vShine; varying float vCloth; varying float vSkin; varying float vWear; varying vec3 vBody;' : ''}`)
        .replace('#include <begin_vertex>', `#include <begin_vertex>\n${extra.vertex ?? ''}
          ${extra.figure ? `
          vBody = position;
          vCloth = finish < 0.5 ? 1.0 : 0.0;
          vSkin = finish > 2.5 && finish < 3.5 ? 1.0 : 0.0;
          vWear = fract(sin(float(gl_InstanceID) * 12.9898) * 43758.5453);
          vShine = finish > 1.5 && finish < 2.5 ? 1.0 : 0.0;
          if (finish > 0.5 && finish < 1.5) vColor.rgb = person.rgb;
          if (vSkin > 0.5) vColor.rgb *= person.a;` : ''}`)
        .replace('#include <project_vertex>', `#include <project_vertex>
          vec4 fieldPosition = vec4(transformed, 1.0);
          #ifdef USE_INSTANCING
            fieldPosition = instanceMatrix * fieldPosition;
          #endif
          vField = (modelMatrix * fieldPosition).xyz;`);
      shader.fragmentShader = shader.fragmentShader
        .replace('#include <common>', `#include <common>
          varying vec3 vField; uniform sampler2D fogMap; uniform vec2 fogSize; uniform float windTime; uniform vec2 windDirection;
          ${extra.figure ? 'varying float vShine; varying float vCloth; varying float vSkin; varying float vWear; varying vec3 vBody;' : ''} ${extra.declareFragment ?? ''}
          float bell(float v) { return exp(-v * v); } // pow() of a negative number breaks on some graphics cards
          float hash(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
          float noise(vec2 p) {
            vec2 i = floor(p), f = fract(p); f = f * f * (3.0 - 2.0 * f);
            return mix(mix(hash(i), hash(i + vec2(1, 0)), f.x), mix(hash(i + vec2(0, 1)), hash(i + vec2(1, 1)), f.x), f.y);
          }`)
        .replace('#include <color_fragment>', `#include <color_fragment>
          ${extra.leaves ? `
          vec3 look = normalize(vField - cameraPosition);
          vec2 behind = vField.xz + look.xz / max(0.15, -look.y) * vField.y;
          float window = texture2D(fogMap, behind / fogSize + 0.5).g;
          if (hash(floor(gl_FragCoord.xy)) < window * 0.72) discard;` : ''}
          ${extra.figure ? WORN_CLOTH : ''}
          ${extra.color ?? ''}`)
        .replace('#include <roughnessmap_fragment>', `#include <roughnessmap_fragment>\n${extra.figure ? 'roughnessFactor = mix(mix(mix(0.58, 0.95, vCloth), 0.5, vSkin), 0.27, vShine);' : ''}`)
        .replace('#include <metalnessmap_fragment>', `#include <metalnessmap_fragment>\n${extra.figure ? 'metalnessFactor = mix(metalnessFactor, 0.72, vShine);' : ''}`)
        .replace('#include <normal_fragment_maps>', `#include <normal_fragment_maps>\n${extra.figure ? CLOTH_FOLDS : ''}\n${extra.relief ?? ''}`)
        // Thin blades would otherwise look black from behind.
        .replace('#include <normal_fragment_begin>', extra.litFromAbove ? 'vec3 normal = normalize(vNormal); vec3 nonPerturbedNormal = normal;' : '#include <normal_fragment_begin>')
        .replace('#include <opaque_fragment>', `
          float cloud = noise(vField.xz * 0.028 - windDirection * windTime * 0.05) * 0.7 + noise(vField.xz * 0.07 - windDirection * windTime * 0.08) * 0.3;
          outgoingLight *= mix(1.0, 0.66, smoothstep(0.46, 0.72, cloud));
          float lit = texture2D(fogMap, vField.xz / fogSize + 0.5).r;
          outgoingLight = mix(outgoingLight * vec3(0.16, 0.19, 0.25), outgoingLight, lit);
          #include <opaque_fragment>`);
    };
    return material;
  }
}
