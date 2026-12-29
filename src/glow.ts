// A soft glow around whatever is brightest: sun on snow, water and brass, muzzle flashes, lit windows.
import * as THREE from 'three';

const SHRINK = 4; // the glow is worked out at a quarter of the size, which also makes it soft
const VERTEX = 'varying vec2 vAt; void main() { vAt = uv; gl_Position = vec4(position.xy, 0.0, 1.0); }';
const pass = (fragmentShader: string, uniforms: Record<string, THREE.IUniform>, blending: THREE.Blending = THREE.NoBlending) =>
  new THREE.ShaderMaterial({ vertexShader: VERTEX, fragmentShader: `varying vec2 vAt; uniform sampler2D picture; ${fragmentShader}`, uniforms: { picture: { value: null }, ...uniforms }, depthTest: false, depthWrite: false, blending });

export class Glow {
  private readonly camera = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1);
  private readonly screen = new THREE.Mesh(new THREE.PlaneGeometry(2, 2));
  private readonly size = new THREE.Vector2();
  private picture = new THREE.FramebufferTexture(1, 1);
  private readonly small = [0, 1].map(() => new THREE.WebGLRenderTarget(1, 1, { depthBuffer: false }));
  private readonly pickBright = pass('void main() { vec3 c = texture2D(picture, vAt).rgb; float most = max(c.r, max(c.g, c.b)); gl_FragColor = vec4(c * smoothstep(0.72, 1.0, most), 1.0); }', {});
  private readonly blur = pass(`uniform vec2 stride;
    void main() {
      vec3 sum = texture2D(picture, vAt).rgb * 0.2;
      for (int i = 1; i <= 4; i++) { float w = i == 1 ? 0.16 : i == 2 ? 0.12 : i == 3 ? 0.08 : 0.04; vec2 off = stride * (float(i) * 1.6); sum += (texture2D(picture, vAt + off).rgb + texture2D(picture, vAt - off).rgb) * w; }
      gl_FragColor = vec4(sum, 1.0);
    }`, { stride: { value: new THREE.Vector2() } });
  private readonly add = pass('uniform float strength; void main() { gl_FragColor = vec4(texture2D(picture, vAt).rgb * strength, 1.0); }', { strength: { value: 0.3 } }, THREE.AdditiveBlending);

  constructor() { this.screen.frustumCulled = false; }

  /** Call right after the scene has been drawn. */
  draw(renderer: THREE.WebGLRenderer) {
    const size = renderer.getDrawingBufferSize(new THREE.Vector2());
    if (!size.equals(this.size)) {
      this.size.copy(size);
      this.picture.dispose();
      this.picture = new THREE.FramebufferTexture(size.x, size.y);
      this.picture.minFilter = this.picture.magFilter = THREE.LinearFilter;
      for (const target of this.small) target.setSize(Math.ceil(size.x / SHRINK), Math.ceil(size.y / SHRINK));
    }
    renderer.copyFramebufferToTexture(this.picture);
    const [a, b] = this.small, wide = SHRINK / size.x, high = SHRINK / size.y;
    this.run(renderer, this.pickBright, this.picture, a);
    for (const reach of [1, 2.4]) {
      this.blur.uniforms.stride.value.set(wide * reach, 0);
      this.run(renderer, this.blur, a.texture, b);
      this.blur.uniforms.stride.value.set(0, high * reach);
      this.run(renderer, this.blur, b.texture, a);
    }
    renderer.autoClear = false;
    this.run(renderer, this.add, a.texture, null);
    renderer.autoClear = true;
  }
  private run(renderer: THREE.WebGLRenderer, material: THREE.ShaderMaterial, from: THREE.Texture, to: THREE.WebGLRenderTarget | null) {
    material.uniforms.picture.value = from;
    this.screen.material = material;
    renderer.setRenderTarget(to);
    renderer.render(this.screen, this.camera);
    renderer.setRenderTarget(null);
  }
}
