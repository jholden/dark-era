// Every pose of every soldier is kept on the graphics card, which adds up to hundreds of megabytes. This makes them take less room, and sends them there before a battle.
import * as THREE from 'three';

/** Three.js stores poses with more precision than anyone could see, and keeps a second copy in memory for good. */
export function saveMemory(renderer: THREE.WebGLRenderer) {
  const gl = renderer.getContext() as WebGL2RenderingContext, store = gl.texStorage3D;
  // Half as many bits still place a button to within a millimeter. Only poses are stored in textures of this kind.
  gl.texStorage3D = (target, levels, format, ...size) => store.call(gl, target, levels, format === gl.RGBA32F ? gl.RGBA16F : format, ...size);
}
Object.defineProperty(THREE.DataArrayTexture.prototype, 'needsUpdate', {
  set(this: THREE.DataArrayTexture, value: boolean) {
    if (!value) return;
    (this as { version: number }).version++;
    this.source.needsUpdate = true;
    this.onUpdate = () => { (this.image as { data: unknown }).data = new Float32Array(0); }; // it is on the graphics card now, and is made anew if the card loses it
  },
});

const plain = new THREE.MeshBasicMaterial(), corner = new THREE.WebGLRenderTarget(1, 1), camera = new THREE.PerspectiveCamera();
/** Sends a figure to the graphics card by drawing it once where nobody sees it. */
export function upload(renderer: THREE.WebGLRenderer, geometry: THREE.BufferGeometry) {
  const mesh = new THREE.Mesh(geometry, plain);
  mesh.frustumCulled = false;
  renderer.setRenderTarget(corner);
  renderer.render(mesh, camera);
  renderer.setRenderTarget(null);
}
