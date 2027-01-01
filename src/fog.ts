// Fog of war on the ground, grass, trees and fallen men.
import * as THREE from 'three';
import { wind } from './flags';
import { MAP, distance, lookouts, type Ground, type Point } from './map';

const COLUMNS = 128, ROWS = 88;
const MARGIN = 10; // the picture reaches a little past the map edge
const WIDTH = (MAP.halfWidth + MARGIN) * 2, DEPTH = (MAP.halfDepth + MARGIN) * 2;
const SOFT_EDGE = 7;
const TORCH_REACH = 8.5;
const FLASHES = 8; // muzzle flashes that can light up the night at once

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
  // How visible each spot is, kept in the red channel, and how brightly torches light it, in the green.
  private readonly pixels = new Uint8Array(COLUMNS * ROWS * 4);
  private readonly goal = new Float32Array(COLUMNS * ROWS);
  private readonly shown = new Float32Array(COLUMNS * ROWS);
  private readonly texture = new THREE.DataTexture(this.pixels, COLUMNS, ROWS);
  private readonly cells: (Point & { sight: number; open: boolean })[] = [];
  private ground: Ground | null = null;
  /** The color everything fades to at the border, as it appears on screen. */
  readonly mistColor = { value: new THREE.Color() };
  /** How soaked everything is, from 0 to 1. */
  readonly wet = { value: 0 };
  /** Share of the usual distance that men can see through the weather. */
  clarity = 1;
  /** The same for men who carry a torch. */
  torchClarity = 1;
  /** 1 while water leaves a mark in the picture for its mirror image to be added later. */
  readonly mirrors = { value: 0 };
  private readonly uniforms = {
    wet: this.wet,
    mistColor: this.mistColor, mapEdge: { value: new THREE.Vector2(MAP.halfWidth, MAP.halfDepth) },
    fogMap: { value: this.texture }, fogSize: { value: new THREE.Vector2(WIDTH, DEPTH) },
    flashes: { value: Array.from({ length: FLASHES }, () => new THREE.Vector4(0, 0, 0, 0)) }, flashing: { value: 0 },
    veil: { value: 1 }, mirrors: this.mirrors, hazeFrom: { value: 0 }, hazeMost: { value: 0 },
    clouds: { value: new THREE.Vector2(0.54, 0.66) },
    windTime: wind.time, windDirection: wind.direction, windDrift: wind.drift, // clouds drift with the wind too
  };

  constructor() {
    this.texture.magFilter = this.texture.minFilter = THREE.LinearFilter;
    for (let row = 0; row < ROWS; row++) for (let column = 0; column < COLUMNS; column++) {
      const p = { x: ((column + 0.5) / COLUMNS - 0.5) * WIDTH, z: ((row + 0.5) / ROWS - 0.5) * DEPTH };
      this.cells.push({ ...p, sight: 0, open: true });
    }
  }

  setGround(ground: Ground) {
    this.ground = ground;
    for (const cell of this.cells) {
      cell.sight = ground.sightTo(cell);
      cell.open = !ground.inWoods(cell);
    }
  }

  /** `color` is what the sky behind the mist shows. */
  setMist(color: THREE.Color) {
    this.mistColor.value.copy(color).convertLinearToSRGB(); // it is mixed in after the picture is converted for the screen
  }

  /** Things fade toward the color of the mist, up to `most`, the farther they are beyond a distance from the camera. */
  setHaze(from: number, most: number) { this.uniforms.hazeFrom.value = from; this.uniforms.hazeMost.value = most; }
  /** Whether ground that nobody watches is darkened. */
  setVeil(on: boolean) { this.uniforms.veil.value = on ? 1 : 0; }
  setClouds({ cover, shade }: { cover: number; shade: number }) { this.uniforms.clouds.value.set(cover, shade); }

  /** With no men given, the whole field is lit, as behind the menu. */
  look(men: (Point & { torch: boolean })[] | null) {
    const observers = men && [true, false].flatMap((torch) => lookouts(men.filter((m) => m.torch === torch)).map((o) => ({ ...o, outlook: this.ground?.outlook(o) ?? 0, clarity: torch ? this.torchClarity : this.clarity })));
    this.cells.forEach((cell, i) => {
      let clear = -Infinity; // how far inside the sight of whoever sees it best
      if (observers) for (const o of observers) clear = Math.max(clear, (cell.sight + (cell.open ? o.outlook : 0)) * o.clarity - distance(o, cell));
      this.goal[i] = (observers ? THREE.MathUtils.clamp(clear / SOFT_EDGE + 0.5, 0, 1) : 1);
    });
  }

  private readonly torchlight = new Float32Array(COLUMNS * ROWS);
  /** Spreads the light of these torches over the ground around them. */
  setTorches(torches: Point[]) {
    if (!torches.length && !this.anyTorches) return;
    this.anyTorches = torches.length > 0;
    this.torchlight.fill(0);
    const wide = WIDTH / COLUMNS, deep = DEPTH / ROWS;
    for (const { x, z } of torches) {
      const flicker = 0.92 + 0.08 * Math.sin(wind.time.value * 8 + x * 3), column = (x / WIDTH + 0.5) * COLUMNS - 0.5, row = (z / DEPTH + 0.5) * ROWS - 0.5;
      for (let r = Math.max(0, Math.ceil(row - TORCH_REACH / deep)); r <= Math.min(ROWS - 1, row + TORCH_REACH / deep); r++) {
        for (let c = Math.max(0, Math.ceil(column - TORCH_REACH / wide)); c <= Math.min(COLUMNS - 1, column + TORCH_REACH / wide); c++) {
          const away = Math.hypot((c - column) * wide, (r - row) * deep) / TORCH_REACH;
          if (away < 1) this.torchlight[r * COLUMNS + c] += (1 - away * away) ** 2 * flicker;
        }
      }
    }
    for (let i = 0; i < COLUMNS * ROWS; i++) this.pixels[i * 4 + 1] = 255 * (1 - Math.exp(-0.7 * this.torchlight[i])); // many together don't blind anyone
  }
  private anyTorches = false;
  private latest = 0;
  /** A shot lights up the men and the ground around it for a moment. */
  flash(at: THREE.Vector3, strength: number) {
    this.latest = (this.latest + 1) % FLASHES;
    this.uniforms.flashes.value[this.latest].set(at.x, at.y, at.z, strength);
  }

  animate(dt: number) {
    let most = 0;
    for (const flash of this.uniforms.flashes.value) { flash.w = flash.w < 0.02 ? 0 : flash.w * Math.exp(-dt * 9); most = Math.max(most, flash.w); }
    this.uniforms.flashing.value = most;
    const blend = 1 - Math.exp(-dt * 4);
    for (let i = 0; i < COLUMNS * ROWS; i++) {
      this.shown[i] += (this.goal[i] - this.shown[i]) * blend;
      this.pixels[i * 4] = this.shown[i] * 255;
    }
    this.texture.needsUpdate = true;
  }

  /**
   * Makes a material darken in the fog and under passing clouds. The options add shader code: `vertex` moves points,
   * `color` changes the base color, `relief` runs once the surface direction is known, and `figure` tints and polishes men.
   */
  apply<T extends THREE.Material>(material: T, extra: { declare?: string; declareFragment?: string; vertex?: string; color?: string; relief?: string; figure?: boolean; litFromAbove?: boolean; mirror?: boolean; uniforms?: Record<string, THREE.IUniform> } = {}): T {
    // Three.js reuses compiled shaders unless told that these differ.
    // A material that already changes its shader, like the waving flags, keeps doing so.
    const earlier = Object.hasOwn(material, 'onBeforeCompile') ? material.onBeforeCompile : null, name = earlier ? material.customProgramCacheKey() : '';
    material.customProgramCacheKey = () => name + JSON.stringify([extra.vertex, extra.color, extra.relief, extra.figure, extra.litFromAbove, extra.mirror]);
    material.onBeforeCompile = (shader, renderer) => {
      earlier?.call(material, shader, renderer);
      const wind = shader.vertexShader.includes('uniform float windTime') ? '' : 'uniform float windTime; uniform vec2 windDirection;';
      Object.assign(shader.uniforms, this.uniforms, extra.uniforms);
      shader.vertexShader = shader.vertexShader
        .replace('#include <common>', `#include <common>\nvarying vec3 vField;\n${wind}\n${extra.declare ?? ''}
          ${extra.figure ? 'attribute float finish; attribute vec4 person; attribute float glance; varying float vShine; varying float vCloth; varying float vSkin; varying float vWear; varying vec3 vBody;' : ''}`)
        .replace('#include <begin_vertex>', `#include <begin_vertex>\n${extra.vertex ?? ''}
          ${extra.figure ? `
          float part = mod(finish, 16.0);
          vBody = position;
          vCloth = part < 0.5 ? 1.0 : 0.0;
          vSkin = part > 2.5 && part < 3.5 ? 1.0 : 0.0;
          vWear = fract(sin(float(gl_InstanceID) * 12.9898) * 43758.5453);
          vShine = part > 1.5 && part < 2.5 ? 1.0 : 0.0;
          if (part > 0.5 && part < 1.5) vColor.rgb = person.rgb;
          if (vSkin > 0.5) vColor.rgb *= person.a;` : ''}`)
        // Heads, marked in `finish`, turn to look around. So are the tools that sappers change when they chop a tree, which `glance` tells by being far too large.
        .replace('#include <morphnormal_vertex>', `#include <morphnormal_vertex>
          ${extra.figure ? 'bool chops = glance > 5.0; float look = mod(finish, 32.0) > 8.0 && !chops ? glance : 0.0; mat2 looking = mat2(cos(look), -sin(look), sin(look), cos(look)); objectNormal.xz = looking * objectNormal.xz;' : ''}`)
        .replace('#include <project_vertex>', `${extra.figure ? 'transformed.xz = looking * transformed.xz; if (chops ? finish > 31.0 && finish < 63.0 : finish > 63.0) transformed = vec3(0.0);' : ''}
          #include <project_vertex>
          vec4 fieldPosition = vec4(transformed, 1.0);
          #ifdef USE_INSTANCING
            fieldPosition = instanceMatrix * fieldPosition;
          #endif
          vField = (modelMatrix * fieldPosition).xyz;`);
      shader.fragmentShader = shader.fragmentShader
        .replace('#include <common>', `#include <common>
          varying vec3 vField; uniform sampler2D fogMap; uniform vec2 fogSize; uniform float veil; uniform float mirrors; uniform vec2 windDrift; uniform vec3 mistColor; uniform vec2 mapEdge; uniform vec2 clouds; uniform float hazeFrom; uniform float hazeMost; uniform float wet; uniform vec4 flashes[${FLASHES}]; uniform float flashing;
          ${extra.figure ? 'varying float vShine; varying float vCloth; varying float vSkin; varying float vWear; varying vec3 vBody;' : ''} ${extra.declareFragment ?? ''}
          float bell(float v) { return exp(-v * v); } // pow() of a negative number breaks on some graphics cards
          float hash(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
          float noise(vec2 p) {
            vec2 i = floor(p), f = fract(p); f = f * f * (3.0 - 2.0 * f);
            return mix(mix(hash(i), hash(i + vec2(1, 0)), f.x), mix(hash(i + vec2(0, 1)), hash(i + vec2(1, 1)), f.x), f.y);
          }`)
        .replace('#include <color_fragment>', `#include <color_fragment>
          ${extra.figure ? WORN_CLOTH : ''}
          ${extra.color ?? ''}
          diffuseColor.rgb *= 1.0 - 0.25 * wet;`)
        .replace('#include <roughnessmap_fragment>', `#include <roughnessmap_fragment>\n${extra.figure ? 'roughnessFactor = mix(mix(mix(0.58, 0.95, vCloth), 0.5, vSkin), 0.27, vShine);' : ''}`)
        .replace('#include <metalnessmap_fragment>', `#include <metalnessmap_fragment>\n${extra.figure ? 'metalnessFactor = mix(metalnessFactor, 0.72, vShine);' : ''}`)
        .replace('#include <normal_fragment_maps>', `#include <normal_fragment_maps>\n${extra.figure ? CLOTH_FOLDS : ''}\n${extra.relief ?? ''}`)
        // Thin blades would otherwise look black from behind.
        .replace('#include <normal_fragment_begin>', extra.litFromAbove ? 'vec3 normal = normalize(vNormal); vec3 nonPerturbedNormal = normal;' : '#include <normal_fragment_begin>')
        .replace('#include <opaque_fragment>', `
          float cloud = noise(vField.xz * 0.028 - windDrift * 0.05) * 0.7 + noise(vField.xz * 0.07 - windDrift * 0.08) * 0.3;
          outgoingLight *= mix(1.0, clouds.y, smoothstep(1.0 - clouds.x, 1.26 - clouds.x, cloud));
          vec2 field = texture2D(fogMap, vField.xz / fogSize + 0.5).rg;
          float lit = mix(1.0, field.r, veil);
          outgoingLight = mix(outgoingLight * vec3(0.16, 0.19, 0.25), outgoingLight, lit) + diffuseColor.rgb * vec3(1.0, 0.56, 0.24) * field.g * 1.35;
          if (flashing > 0.0) for (int i = 0; i < ${FLASHES}; i++) { vec3 to = flashes[i].xyz - vField; outgoingLight += diffuseColor.rgb * vec3(1.0, 0.6, 0.27) * flashes[i].w / (1.0 + dot(to, to) * 0.12); }
          #include <opaque_fragment>`)
        // The mist goes on last, so it matches the sky behind it exactly.
        .replace('#include <colorspace_fragment>', `#include <colorspace_fragment>
          float beyond = length(max(abs(vField.xz) - mapEdge + 4.0, 0.0));
          beyond += (noise(vField.xz * 0.07 - windDrift * 0.12) - 0.5) * 9.0 * smoothstep(0.0, 6.0, beyond);
          gl_FragColor.rgb = mix(gl_FragColor.rgb, mistColor, hazeMost * (1.0 - exp(-max(length(vField - cameraPosition) - hazeFrom, 0.0) / 55.0)));
          gl_FragColor.rgb = mix(gl_FragColor.rgb, mistColor, smoothstep(0.0, 23.0, beyond));
          ${extra.mirror ? 'gl_FragColor.a = 1.0 - 0.5 * mirrors * (1.0 - smoothstep(0.0, 8.0, beyond));' : ''}`);
    };
    return material;
  }
}
