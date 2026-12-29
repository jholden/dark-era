// Lighter versions of models, for when they are too small on screen for anyone to see the difference.
import * as THREE from 'three';
import { mergeVertices } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { MeshoptSimplifier } from 'three/examples/jsm/libs/meshopt_simplifier.module.js';

await MeshoptSimplifier.ready;

/**
 * The same model with at most about this many triangles. It shares its corners with the original, so every pose still fits.
 * `plain` lights all poses like the first, which costs the graphics card half as much.
 */
export function simplified(model: THREE.BufferGeometry, triangles: number, plain = false): THREE.BufferGeometry {
  if (!model.index) model = mergeVertices(model);
  if (model.index!.count <= triangles * 3) return model;
  const [index] = MeshoptSimplifier.simplify(new Uint32Array(model.index!.array), new Float32Array(model.attributes.position.array), 3, Math.floor(triangles) * 3, 0.05);
  const light = new THREE.BufferGeometry();
  for (const [name, attribute] of Object.entries(model.attributes)) light.setAttribute(name, attribute);
  light.setIndex(new THREE.BufferAttribute(index, 1));
  if (model.morphAttributes.position) light.morphAttributes.position = model.morphAttributes.position;
  if (model.morphAttributes.normal && !plain) light.morphAttributes.normal = model.morphAttributes.normal;
  light.morphTargetsRelative = model.morphTargetsRelative;
  return light;
}
