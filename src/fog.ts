// Fog of war on the ground, grass, trees and fallen men, plus see-through leaves above your own troops.
import * as THREE from 'three';
import { wind } from './flags';
import { MAP, distance, lookouts, type Ground, type Point } from './map';

const COLUMNS = 128, ROWS = 88;
const MARGIN = 10; // the picture reaches a little past the map edge
const WIDTH = (MAP.halfWidth + MARGIN) * 2, DEPTH = (MAP.halfDepth + MARGIN) * 2;
const SOFT_EDGE = 7;
const LEAF_WINDOW = 5;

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
          ${extra.figure ? 'attribute float finish; attribute vec4 person; varying float vShine;' : ''}`)
        .replace('#include <begin_vertex>', `#include <begin_vertex>\n${extra.vertex ?? ''}
          ${extra.figure ? `
          vShine = finish > 1.5 && finish < 2.5 ? 1.0 : 0.0;
          if (finish > 0.5 && finish < 1.5) vColor.rgb = person.rgb;
          if (finish > 2.5) vColor.rgb *= person.a;` : ''}`)
        .replace('#include <project_vertex>', `#include <project_vertex>
          vec4 fieldPosition = vec4(transformed, 1.0);
          #ifdef USE_INSTANCING
            fieldPosition = instanceMatrix * fieldPosition;
          #endif
          vField = (modelMatrix * fieldPosition).xyz;`);
      shader.fragmentShader = shader.fragmentShader
        .replace('#include <common>', `#include <common>
          varying vec3 vField; uniform sampler2D fogMap; uniform vec2 fogSize; uniform float windTime; uniform vec2 windDirection;
          ${extra.figure ? 'varying float vShine;' : ''} ${extra.declareFragment ?? ''}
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
          ${extra.color ?? ''}`)
        .replace('#include <roughnessmap_fragment>', `#include <roughnessmap_fragment>\n${extra.figure ? 'roughnessFactor = mix(roughnessFactor, 0.27, vShine);' : ''}`)
        .replace('#include <metalnessmap_fragment>', `#include <metalnessmap_fragment>\n${extra.figure ? 'metalnessFactor = mix(metalnessFactor, 0.72, vShine);' : ''}`)
        .replace('#include <normal_fragment_maps>', `#include <normal_fragment_maps>\n${extra.relief ?? ''}`)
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
