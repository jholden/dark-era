// Turns a picture of the battle into an old oil painting.
import * as THREE from 'three';

const WIDTH = 1500, HEIGHT = 940;
const VERTEX = 'varying vec2 vAt; void main() { vAt = uv; gl_Position = vec4(position.xy, 0.0, 1.0); }';
/** Every spot takes the color of the calmest of eight slices around it, which leaves flat dabs of paint with crisp edges. */
const DABS = `
  varying vec2 vAt; uniform sampler2D picture; uniform vec2 dot1;
  void main() {
    vec4 slices[8]; vec3 squares[8];
    for (int i = 0; i < 8; i++) { slices[i] = vec4(0.0); squares[i] = vec3(0.0); }
    for (int y = -6; y <= 6; y++) for (int x = -6; x <= 6; x++) {
      vec2 off = vec2(x, y); float far = dot(off, off);
      if (far > 40.0) continue;
      vec3 c = texture2D(picture, vAt + off * dot1).rgb;
      int slice = int(mod(floor((atan(off.y, off.x) + 3.14159) / 0.7854), 8.0));
      float w = exp(-far * 0.035);
      for (int i = 0; i < 8; i++) if (i == slice || far < 1.0) { slices[i] += vec4(c * w, w); squares[i] += c * c * w; }
    }
    vec4 sum = vec4(0.0);
    for (int i = 0; i < 8; i++) {
      vec3 mean = slices[i].rgb / slices[i].a, spread = abs(squares[i] / slices[i].a - mean * mean);
      float w = 1.0 / (1.0 + pow(900.0 * (spread.r + spread.g + spread.b), 4.0));
      sum += vec4(mean * w, w);
    }
    gl_FragColor = vec4(sum.rgb / max(sum.a, 1e-9), 1.0);
  }`;
/** Bristle marks that follow the shapes, then canvas, cracks and two centuries of yellowed varnish. */
const FINISH = `
  varying vec2 vAt; uniform sampler2D picture; uniform vec2 dot1;
  float hash(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
  float noise(vec2 p) { vec2 i = floor(p), f = fract(p); f = f * f * (3.0 - 2.0 * f); return mix(mix(hash(i), hash(i + vec2(1, 0)), f.x), mix(hash(i + vec2(0, 1)), hash(i + vec2(1, 1)), f.x), f.y); }
  float gray(vec2 at) { return dot(texture2D(picture, at).rgb, vec3(0.3, 0.59, 0.11)); }
  float paint(vec2 at) {
    vec2 e = dot1 * 3.0;
    vec2 slope = vec2(gray(at + vec2(e.x, 0.0)) - gray(at - vec2(e.x, 0.0)), gray(at + vec2(0.0, e.y)) - gray(at - vec2(0.0, e.y)));
    float turn = noise(at / dot1 * 0.012) * 5.0;
    vec2 along = normalize(mix(vec2(cos(turn), sin(turn)), vec2(-slope.y, slope.x) * 12.0, smoothstep(0.01, 0.06, length(slope))) + 1e-5);
    float thick = 0.0;
    for (int i = -7; i <= 7; i++) thick += noise(at / dot1 * 0.55 + along * float(i) * 0.8);
    return thick / 15.0 + gray(at) * 0.35;
  }
  float cracks(vec2 p) {
    vec2 cell = floor(p); float first = 9.0, second = 9.0;
    for (int y = -1; y <= 1; y++) for (int x = -1; x <= 1; x++) { vec2 c = cell + vec2(x, y); float d = distance(p, c + vec2(hash(c), hash(c + 7.3))); if (d < first) { second = first; first = d; } else second = min(second, d); }
    return 1.0 - smoothstep(0.0, 0.035, second - first);
  }
  void main() {
    vec2 at = vAt / dot1; vec3 c = texture2D(picture, vAt).rgb;
    float here = paint(vAt), light = (here - paint(vAt + dot1 * vec2(1.2, -1.2))) * 5.0;
    float weave = sin(at.x * 1.9) * sin(at.y * 1.9);
    float g = dot(c, vec3(0.3, 0.59, 0.11));
    c = mix(vec3(g), c, 0.86);
    c = mix(c, c * c * (3.0 - 2.0 * c), 0.45);          // deeper shadows
    c = c * vec3(1.06, 0.97, 0.76) + vec3(0.035, 0.022, 0.0); // varnish
    c *= 1.0 + clamp(light, -0.28, 0.28) + weave * 0.022;
    c *= 1.0 - 0.3 * cracks(at * 0.021 + noise(at * 0.03)) * smoothstep(0.35, 0.7, noise(at * 0.006 + 4.0));
    vec2 edge = vAt - 0.5; c *= 1.0 - 1.15 * dot(edge, edge);
    gl_FragColor = vec4(c, 1.0);
  }`;

/** Paints the middle of `sketch` onto `canvas`. */
export function paintBattle(sketch: HTMLCanvasElement, canvas: HTMLCanvasElement) {
  // The part of the sketch that has the shape of the painting.
  const cut = Math.min(sketch.width / WIDTH, sketch.height / HEIGHT), w = WIDTH * cut, h = HEIGHT * cut;
  const prepared = Object.assign(document.createElement('canvas'), { width: WIDTH, height: HEIGHT });
  prepared.getContext('2d')!.drawImage(sketch, (sketch.width - w) / 2, (sketch.height - h) / 2, w, h, 0, 0, WIDTH, HEIGHT);
  const renderer = new THREE.WebGLRenderer(), picture = new THREE.CanvasTexture(prepared), dabs = new THREE.WebGLRenderTarget(WIDTH, HEIGHT, { depthBuffer: false });
  renderer.setPixelRatio(1);
  renderer.setSize(WIDTH, HEIGHT, false);
  picture.generateMipmaps = false;
  picture.minFilter = THREE.LinearFilter;
  const camera = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1), sheet = new THREE.Mesh<THREE.PlaneGeometry, THREE.ShaderMaterial>(new THREE.PlaneGeometry(2, 2));
  sheet.frustumCulled = false;
  const pass = (fragmentShader: string, from: THREE.Texture, to: THREE.WebGLRenderTarget | null) => {
    sheet.material = new THREE.ShaderMaterial({ vertexShader: VERTEX, fragmentShader, uniforms: { picture: { value: from }, dot1: { value: new THREE.Vector2(1 / WIDTH, 1 / HEIGHT) } }, depthTest: false });
    renderer.setRenderTarget(to);
    renderer.render(sheet, camera);
    sheet.material.dispose();
  };
  pass(DABS, picture, dabs);
  pass(FINISH, dabs.texture, null);
  Object.assign(canvas, { width: WIDTH, height: HEIGHT });
  canvas.getContext('2d')!.drawImage(renderer.domElement, 0, 0);
  picture.dispose();
  dabs.dispose();
  sheet.geometry.dispose();
  renderer.dispose();
  renderer.forceContextLoss(); // browsers allow only a few at once
}
