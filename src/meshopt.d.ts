declare module 'three/examples/jsm/libs/meshopt_simplifier.module.js' {
  export const MeshoptSimplifier: {
    ready: Promise<void>;
    /** Returns the new index and how far the shape moved. */
    simplify(index: Uint32Array, positions: Float32Array, stride: number, targetIndexCount: number, targetError: number): [Uint32Array, number];
  };
}
