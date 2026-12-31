// The finishing touches of the highest graphics: sunbeams, soft shade where things meet, water that mirrors the banks, a glow around whatever is brightest, and richer colors.
import * as THREE from 'three';
import { RIVER } from './map';
import { wind } from './flags';

const VERTEX = 'varying vec2 vAt; void main() { vAt = uv; gl_Position = vec4(position.xy, 0.0, 1.0); }';
/** What every step needs to find out where in the world a point of the picture lies. */
const WORLD = `
  uniform sampler2D depths; uniform mat4 unproject; uniform mat4 project; uniform vec3 eye;
  vec3 worldAt(vec2 at, float depth) { vec4 p = unproject * vec4(vec3(at, depth) * 2.0 - 1.0, 1.0); return p.xyz / p.w; }
  float hash(vec2 p) { return fract(sin(dot(p, vec2(12.9898, 78.233))) * 43758.5453); }
  float noise(vec2 p) { vec2 i = floor(p), f = fract(p); f = f * f * (3.0 - 2.0 * f); return mix(mix(hash(i), hash(i + vec2(1, 0)), f.x), mix(hash(i + vec2(0, 1)), hash(i + vec2(1, 1)), f.x), f.y); }`;
type Uniforms = Record<string, THREE.IUniform>;
const pass = (fragmentShader: string, uniforms: Uniforms) => new THREE.ShaderMaterial({ vertexShader: VERTEX, fragmentShader: `varying vec2 vAt; uniform sampler2D picture; ${fragmentShader}`, uniforms: { picture: { value: null }, ...uniforms }, depthTest: false, depthWrite: false, blending: THREE.NoBlending });

/** The light of the scene, for the beams and the water. `beams` is how thick they are. */
export interface Shining { sun: THREE.DirectionalLight; beams: number; sky: THREE.Color; river: boolean }

export class Shine {
  private readonly camera = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1);
  private readonly sheet = new THREE.Mesh(new THREE.PlaneGeometry(2, 2));
  private readonly size = new THREE.Vector2();
  private readonly scene = this.canvasLike();
  private readonly halves = [0, 1].map(() => new THREE.WebGLRenderTarget(1, 1, { depthBuffer: false, type: THREE.HalfFloatType }));
  private readonly quarters = [0, 1].map(() => new THREE.WebGLRenderTarget(1, 1, { depthBuffer: false }));
  private readonly world: Uniforms = { depths: { value: null }, unproject: { value: new THREE.Matrix4() }, project: { value: new THREE.Matrix4() }, eye: { value: new THREE.Vector3() } };

  /** How much light the sun sends through the air toward the eye (red), and how much daylight reaches corners (green). */
  private readonly air = pass(`${WORLD}
    uniform mediump sampler2DShadow shadows; uniform mat4 toShadow; uniform vec2 texel; uniform float beams;
    void main() {
      float depth = texture2D(depths, vAt).r, dither = hash(gl_FragCoord.xy);
      vec3 p = worldAt(vAt, min(depth, 0.99999)), way = p - eye;
      float far = min(length(way), 150.0), light = 0.0, thick = 0.0;
      way = normalize(way);
      if (beams > 0.0) {
        // Only the lowest part of the air holds enough haze to show a beam.
        float from = way.y < -0.01 ? max(0.0, (16.0 - eye.y) / way.y) : 0.0, step = max(0.0, far - from) / 22.0;
        for (int i = 0; i < 22; i++) {
          vec3 q = eye + way * (from + (float(i) + dither) * step);
          vec4 s = toShadow * vec4(q, 1.0);
          vec3 at = s.xyz / s.w;
          float haze = exp(-max(q.y, 0.0) / 6.5) * step;
          thick += haze;
          light += haze * (all(greaterThan(at, vec3(0.002))) && all(lessThan(at, vec3(0.998))) ? texture(shadows, vec3(at.xy, at.z - 0.0015)) : 1.0);
        }
        light = (1.0 - exp(-thick * 0.02)) * light / max(thick, 0.001);
      }
      float open = 1.0;
      if (depth < 0.99999) {
        vec3 normal = normalize(cross(dFdx(p), dFdy(p)));
        if (dot(normal, eye - p) < 0.0) normal = -normal;
        float away = length(p - eye), reach = clamp(26.0 / away, 0.4, 14.0) * 9.0, shut = 0.0;
        for (int i = 0; i < 12; i++) {
          float a = (float(i) + dither) * 2.39996, r = sqrt((float(i) + 0.5) / 12.0) * reach * 2.4;
          vec2 at = vAt + vec2(cos(a), sin(a)) * r * texel;
          vec3 to = worldAt(at, texture2D(depths, at).r) - p;
          float d = length(to);
          shut += max(0.0, dot(normal, to / max(d, 0.001)) - 0.12) * smoothstep(1.7, 0.2, d);
        }
        open = clamp(1.0 - shut / 12.0 * 2.6, 0.0, 1.0);
      }
      gl_FragColor = vec4(light, open, 0.0, 1.0);
    }`,
  { ...this.world, shadows: { value: null }, toShadow: { value: new THREE.Matrix4() }, texel: { value: new THREE.Vector2() }, beams: { value: 1 } });

  /** Smooths the grain out of that, without letting it run over edges. */
  private readonly settle = pass(`uniform sampler2D depths; uniform vec2 texel; uniform vec2 planes;
    float away(vec2 at) { float z = texture2D(depths, at).r * 2.0 - 1.0; return 2.0 * planes.x * planes.y / (planes.y + planes.x - z * (planes.y - planes.x)); }
    void main() {
      float here = away(vAt), total = 0.0; vec2 sum = vec2(0.0);
      for (int x = -2; x <= 2; x++) for (int y = -2; y <= 2; y++) {
        vec2 at = vAt + vec2(x, y) * texel; float w = exp(-abs(away(at) - here) * 14.0 / here * 1.6) + 0.001;
        sum += texture2D(picture, at).rg * w; total += w;
      }
      gl_FragColor = vec4(sum / total, 0.0, 1.0);
    }`, { depths: { value: null }, texel: { value: new THREE.Vector2() }, planes: { value: new THREE.Vector2() } });

  private readonly pickBright = pass('void main() { vec3 c = texture2D(picture, vAt).rgb; float most = max(c.r, max(c.g, c.b)); gl_FragColor = vec4(c * smoothstep(0.68, 1.0, most), 1.0); }', {});
  private readonly blur = pass(`uniform vec2 stride;
    void main() {
      vec3 sum = texture2D(picture, vAt).rgb * 0.2;
      for (int i = 1; i <= 4; i++) { float w = i == 1 ? 0.16 : i == 2 ? 0.12 : i == 3 ? 0.08 : 0.04; vec2 off = stride * (float(i) * 1.6); sum += (texture2D(picture, vAt + off).rgb + texture2D(picture, vAt - off).rgb) * w; }
      gl_FragColor = vec4(sum, 1.0);
    }`, { stride: { value: new THREE.Vector2() } });

  private readonly finish = pass(`${WORLD}
    uniform sampler2D air; uniform sampler2D glow; uniform vec3 sunColor; uniform vec3 sunWay; uniform vec3 sky; uniform float beams; uniform float river; uniform float time; uniform vec2 drift;
    /** What a mirror on the water would show: whatever stands on the banks, or the sky. */
    vec3 mirrored(vec3 p, vec3 way) {
      vec3 found = mix(sky, vec3(0.56, 0.72, 0.92), clamp(way.y * 1.3, 0.0, 1.0));
      float step = 0.35;
      for (int i = 0; i < 26; i++) {
        p += way * step; step *= 1.13;
        vec4 c = project * vec4(p, 1.0); vec3 at = c.xyz / c.w * 0.5 + 0.5;
        if (at.x < 0.0 || at.x > 1.0 || at.y < 0.0 || at.y > 1.0) break;
        vec3 there = worldAt(at.xy, texture2D(depths, at.xy).r);
        float behind = length(p - eye) - length(there - eye);
        if (behind > 0.0 && behind < step * 2.2 && there.y > ${(RIVER.water + 0.12).toFixed(2)}) { vec2 rim = smoothstep(0.0, 0.08, at.xy) * smoothstep(0.0, 0.08, 1.0 - at.xy); return mix(found, texture2D(picture, at.xy).rgb * 0.9, rim.x * rim.y); }
      }
      return found;
    }
    void main() {
      vec3 color = texture2D(picture, vAt).rgb;
      float depth = texture2D(depths, vAt).r;
      vec2 a = texture2D(air, vAt).rg;
      vec3 p = worldAt(vAt, min(depth, 0.99999)), look = normalize(p - eye);
      if (river > 0.5 && depth < 0.99999 && abs(p.y - ${RIVER.water.toFixed(2)}) < 0.035) {
        vec2 q = p.xz - drift * 0.6;
        vec3 up = normalize(vec3(noise(q * 1.7 + time * 0.5) + noise(q * 4.3 - time * 0.8) * 0.5 - 0.75, 9.0, noise(q * 1.7 + 40.0 - time * 0.4) + noise(q * 4.3 + 17.0 + time * 0.7) * 0.5 - 0.75));
        float shy = 0.24 + 0.76 * pow(1.0 - max(0.0, dot(-look, up)), 4.0);
        vec3 way = reflect(look, up); way.y = abs(way.y) + 0.02;
        color = mix(color * vec3(0.72, 0.86, 0.84), mirrored(p, normalize(way)), shy) + sunColor * pow(max(0.0, dot(normalize(way), sunWay)), 220.0) * 1.4;
        a.g = 1.0;
      }
      // Shade is cooler than sunlight.
      color *= mix(vec3(0.4, 0.44, 0.55), vec3(1.0), a.g);
      // Looking toward the sun, the haze glows.
      float toward = 0.5 + 0.5 * dot(look, sunWay);
      color += sunColor * a.r * beams * (0.34 + 0.85 * toward * toward) * (1.0 - color * 0.55);
      color += texture2D(glow, vAt).rgb * 0.42;
      // Deeper shadows, warmer light and fuller colors.
      float bright = dot(color, vec3(0.3, 0.59, 0.11));
      color = mix(vec3(bright), color, 1.16);
      color = mix(color, color * color * (3.0 - 2.0 * color), 0.5 * step(bright, 1.0));
      color *= mix(vec3(0.93, 0.98, 1.09), vec3(1.06, 1.01, 0.92), smoothstep(0.1, 0.75, bright));
      vec2 rim = vAt - 0.5;
      color *= 1.0 - 0.55 * dot(rim, rim);
      color += (hash(gl_FragCoord.xy) - 0.5) / 255.0; // or wide, smooth shades would show steps
      gl_FragColor = vec4(color, 1.0);
    }`, { ...this.world, air: { value: null }, glow: { value: null }, sunColor: { value: new THREE.Color() }, sunWay: { value: new THREE.Vector3() }, sky: { value: new THREE.Color() }, beams: { value: 1 }, river: { value: 0 }, time: wind.time, drift: wind.drift });

  constructor() { this.sheet.frustumCulled = false; }

  /** A picture that three.js draws into just as it would onto the screen, and that remembers how far away everything is. */
  private canvasLike(): THREE.WebGLRenderTarget {
    const target = new THREE.WebGLRenderTarget(1, 1, { samples: 4, colorSpace: THREE.SRGBColorSpace, internalFormat: 'RGBA8', depthTexture: new THREE.DepthTexture(1, 1, THREE.UnsignedIntType) });
    return Object.assign(target, { isXRRenderTarget: true }); // the only kind that gets the same colors as the screen
  }

  /** Draws the scene with everything on. */
  draw(renderer: THREE.WebGLRenderer, scene: THREE.Scene, camera: THREE.PerspectiveCamera, { sun, beams, sky, river }: Shining) {
    const size = renderer.getDrawingBufferSize(new THREE.Vector2());
    if (!size.equals(this.size)) {
      this.size.copy(size);
      this.scene.setSize(size.x, size.y);
      for (const half of this.halves) half.setSize(Math.ceil(size.x / 2), Math.ceil(size.y / 2));
      for (const quarter of this.quarters) quarter.setSize(Math.ceil(size.x / 4), Math.ceil(size.y / 4));
    }
    renderer.setRenderTarget(this.scene);
    renderer.render(scene, camera);
    const depths = this.scene.depthTexture, { world, air, settle, blur, finish } = this, [rough, smooth] = this.halves, [a, b] = this.quarters;
    world.depths.value = depths;
    world.project.value.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse);
    world.unproject.value.copy(world.project.value).invert();
    world.eye.value.setFromMatrixPosition(camera.matrixWorld);
    const shadows = sun.castShadow ? sun.shadow.map?.depthTexture ?? null : null;
    air.uniforms.shadows.value = shadows;
    air.uniforms.toShadow.value.copy(sun.shadow.matrix);
    air.uniforms.beams.value = shadows ? beams : 0;
    air.uniforms.texel.value.set(1 / size.x, 1 / size.y);
    this.run(renderer, air, null, rough);
    settle.uniforms.depths.value = depths;
    settle.uniforms.texel.value.set(2 / size.x, 2 / size.y);
    settle.uniforms.planes.value.set(camera.near, camera.far);
    this.run(renderer, settle, rough.texture, smooth);

    this.run(renderer, this.pickBright, this.scene.texture, a);
    for (const reach of [1, 2.6, 5]) {
      blur.uniforms.stride.value.set((4 / size.x) * reach, 0);
      this.run(renderer, blur, a.texture, b);
      blur.uniforms.stride.value.set(0, (4 / size.y) * reach);
      this.run(renderer, blur, b.texture, a);
    }
    const { uniforms } = finish;
    uniforms.air.value = smooth.texture;
    uniforms.glow.value = a.texture;
    uniforms.sunColor.value.copy(sun.color).convertLinearToSRGB();
    uniforms.sunWay.value.copy(sun.position).sub(sun.target.position).normalize();
    uniforms.sky.value.copy(sky).convertLinearToSRGB();
    uniforms.beams.value = shadows ? beams : 0;
    uniforms.river.value = Number(river);
    this.run(renderer, finish, this.scene.texture, null);
  }
  private run(renderer: THREE.WebGLRenderer, material: THREE.ShaderMaterial, from: THREE.Texture | null, to: THREE.WebGLRenderTarget | null) {
    material.uniforms.picture.value = from;
    this.sheet.material = material;
    renderer.setRenderTarget(to);
    renderer.render(this.sheet, this.camera);
    renderer.setRenderTarget(null);
  }
}
