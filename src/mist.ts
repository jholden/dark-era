// Banks of mist that roll around the edge of the battlefield, so the world fades out instead of stopping.
import * as THREE from 'three';
import { wind } from './flags';
import type { FogOfWar } from './fog';
import { MAP, randomFrom } from './map';
import { billowTexture } from './smoke';

const BANKS = 190;

export function buildMist(fog: FogOfWar): THREE.Mesh {
  const random = randomFrom(41);
  const places: number[] = [], looks: number[] = [];
  for (let i = 0; i < BANKS; i++) {
    // Walk around the border, dropping each bank a little way outside it.
    const width = MAP.halfWidth * 2, depth = MAP.halfDepth * 2;
    let along = ((i + random()) / BANKS) * (width + depth) * 2;
    const out = 3 + random() * 22;
    let x: number, z: number;
    if (along < width) [x, z] = [along - MAP.halfWidth, -MAP.halfDepth - out];
    else if ((along -= width) < depth) [x, z] = [MAP.halfWidth + out, along - MAP.halfDepth];
    else if ((along -= depth) < width) [x, z] = [MAP.halfWidth - along, MAP.halfDepth + out];
    else [x, z] = [-MAP.halfWidth - out, MAP.halfDepth - (along - width)];
    places.push(x, 1 + random() * 5, z);
    looks.push(15 + random() * 14, random()); // size, and what makes it different
  }
  const geometry = new THREE.InstancedBufferGeometry();
  geometry.setAttribute('position', new THREE.Float32BufferAttribute([-1, -1, 0, 1, -1, 0, 1, 1, 0, -1, 1, 0], 3));
  geometry.setIndex([0, 1, 2, 0, 2, 3]);
  geometry.setAttribute('place', new THREE.InstancedBufferAttribute(new Float32Array(places), 3));
  geometry.setAttribute('look', new THREE.InstancedBufferAttribute(new Float32Array(looks), 2));
  geometry.instanceCount = BANKS;
  const material = new THREE.ShaderMaterial({
    transparent: true, depthWrite: false,
    uniforms: { mistColor: fog.mistColor, windTime: wind.time, billows: { value: billowTexture() } },
    vertexShader: `
      attribute vec3 place; attribute vec2 look; uniform float windTime; varying vec2 vAt; varying float vOwn;
      void main() {
        vAt = position.xy; vOwn = look.y;
        vec3 p = place;
        p.xz += 3.0 * vec2(sin(windTime * 0.07 + look.y * 40.0), cos(windTime * 0.06 + look.y * 70.0));
        vec4 view = viewMatrix * vec4(p, 1.0);
        view.xy += position.xy * look.x * vec2(1.0, 0.55);
        gl_Position = projectionMatrix * view;
      }`,
    fragmentShader: `
      uniform vec3 mistColor; uniform float windTime; uniform sampler2D billows; varying vec2 vAt; varying float vOwn;
      void main() {
        float roll = texture2D(billows, vAt * 0.11 + vec2(vOwn * 7.0 + windTime * 0.004, vOwn * 3.0)).r * 0.65
                   + texture2D(billows, vAt * 0.27 - vec2(windTime * 0.007, vOwn * 5.0)).r * 0.35;
        float soft = 1.0 - smoothstep(0.1, 1.0, length(vAt));
        gl_FragColor = vec4(mistColor, clamp(soft * (0.25 + roll * 0.95), 0.0, 1.0) * 0.6);
      }`,
  });
  const mesh = new THREE.Mesh(geometry, material);
  mesh.frustumCulled = false;
  mesh.renderOrder = 2;
  return mesh;
}
