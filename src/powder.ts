// The powder smoke that hides men from each other. Every shot adds to it, and it drifts downwind and thins out.
import { distance, type Point } from './map';

export interface Cloud extends Point { thick: number } // about one for each musket fired into it
export const SMOKE = { musket: 1, cannon: 5, merge: 3.5, reach: 4.5, halfLife: 8, drift: 0.8, dims: 0.048, near: 10 };

export function addSmoke(clouds: Cloud[], at: Point, thick: number) {
  const cloud = clouds.find((c) => distance(c, at) < SMOKE.merge);
  if (cloud) cloud.thick += thick;
  else clouds.push({ x: at.x, z: at.z, thick });
}
/** Returns what is left of it a moment later. */
export function driftSmoke(clouds: Cloud[], bearing: number, dt: number): Cloud[] {
  const left = 0.5 ** (dt / SMOKE.halfLife);
  for (const c of clouds) { c.x += Math.cos(bearing) * SMOKE.drift * dt; c.z += Math.sin(bearing) * SMOKE.drift * dt; c.thick *= left; }
  return clouds.filter((c) => c.thick > 0.3);
}
/** Share of the usual distance that a man at `a` can see toward `b`. */
export function sightThrough(clouds: Cloud[], a: Point, b: Point): number {
  const dx = b.x - a.x, dz = b.z - a.z, length = dx * dx + dz * dz || 1;
  let smoke = 0;
  for (const c of clouds) {
    const t = Math.max(0, Math.min(1, ((c.x - a.x) * dx + (c.z - a.z) * dz) / length)), x = a.x + dx * t - c.x, z = a.z + dz * t - c.z;
    smoke += c.thick * Math.max(0, 1 - (x * x + z * z) / SMOKE.reach ** 2);
  }
  return 1 / (1 + smoke * SMOKE.dims);
}
