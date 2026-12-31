// Building blocks for smooth, rounded models.
import * as THREE from 'three';
import { mergeGeometries, mergeVertices } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { RoundedBoxGeometry } from 'three/examples/jsm/geometries/RoundedBoxGeometry.js';

export type V3 = [number, number, number];
let detail = 1;
/** Models sculpted inside `build` use this share of the usual number of polygons. */
export function withDetail<T>(share: number, build: () => T): T {
  detail = share;
  try { return build(); } finally { detail = 1; }
}
/** Whether small things such as buttons and fingers are worth sculpting. */
export const isDetailed = () => detail > 0.7;
export const fewer = (n: number, least: number) => Math.max(least, Math.round(n * detail));

export const vec = (v: V3) => new THREE.Vector3(...v);

/** Hair and skin are painted in these colors, then tinted for each man. Metals are polished. */
export const HAIR = 0x4a3020, SKIN = 0xd6a07c, LIPS = 0xa8604e, EYE = 0xe6dfd2, NAIL = 0xdfae92;
export const BRASS = 0xd8a93c, STEEL = 0xb9bec6, GUN_STEEL = 0x9a9894, BLADE = 0xdfe4ea, BRONZE = 0xc08f3a;
const finishOf = (color: number) => (color === HAIR ? 1 : [BRASS, STEEL, GUN_STEEL, BLADE, BRONZE].includes(color) ? 2 : [SKIN, LIPS, EYE, NAIL].includes(color) ? 3 : 0);

export function paint(geometry: THREE.BufferGeometry, color: number): THREE.BufferGeometry {
  let g = geometry;
  g.deleteAttribute('uv');
  if (!g.index) g = mergeVertices(g);
  const c = new THREE.Color(color);
  const colors = new Float32Array(g.attributes.position.count * 3);
  for (let i = 0; i < colors.length; i += 3) colors.set([c.r, c.g, c.b], i);
  g.setAttribute('color', new THREE.BufferAttribute(colors, 3));
  g.setAttribute('finish', new THREE.BufferAttribute(new Float32Array(g.attributes.position.count).fill(finishOf(color)), 1));
  return g;
}

/** A limb: a round tube through `points` whose thickness follows `radii`, with rounded ends. `flatStart` cuts the first end off square, like the top of a boot, and `hollowEnd` leaves the other end open like a cuff. */
export function limb(points: V3[], radii: number[], color: number, { sides = 9, rings = 10, flatten = 1, flatStart = false, hollowEnd = false } = {}): THREE.BufferGeometry {
  sides = fewer(sides, 4);
  rings = fewer(rings, 2);
  const curve = new THREE.CatmullRomCurve3(points.map(vec), false, 'centripetal');
  const positions: number[] = [];
  const index: number[] = [];
  const radiusAt = (t: number) => {
    const at = t * (radii.length - 1);
    const i = Math.min(radii.length - 2, Math.floor(at));
    const f = at - i;
    return radii[i] + (radii[i + 1] - radii[i]) * f * f * (3 - 2 * f);
  };
  // Extra rings at each end close the tube with a dome.
  const stations: { t: number; shrink: number; push: number }[] = [];
  for (const a of [0.02, 0.5, 0.85]) stations.push({ t: 0, shrink: a, push: flatStart ? 0 : -Math.sqrt(1 - a * a) });
  for (let i = 0; i <= rings; i++) stations.push({ t: i / rings, shrink: 1, push: 0 });
  for (const a of [0.85, 0.5, 0.02]) stations.push({ t: 1, shrink: a, push: hollowEnd ? (a === 0.85 ? 0 : -0.5) : Math.sqrt(1 - a * a) });

  let normal: THREE.Vector3 | null = null;
  for (const { t, shrink, push } of stations) {
    const tangent = curve.getTangent(t);
    if (!normal) {
      const helper = Math.abs(tangent.x) < 0.9 ? new THREE.Vector3(1, 0, 0) : new THREE.Vector3(0, 0, 1);
      normal = helper.addScaledVector(tangent, -helper.dot(tangent)).normalize();
    } else normal = normal.clone().addScaledVector(tangent, -normal.dot(tangent)).normalize();
    const binormal = tangent.clone().cross(normal);
    const radius = radiusAt(t);
    const center = curve.getPoint(t).addScaledVector(tangent, push * radius);
    for (let s = 0; s < sides; s++) {
      const angle = (s / sides) * Math.PI * 2;
      const p = center.clone()
        .addScaledVector(normal, Math.cos(angle) * radius * shrink)
        .addScaledVector(binormal, Math.sin(angle) * radius * shrink * flatten);
      positions.push(p.x, p.y, p.z);
    }
  }
  for (let r = 0; r < stations.length - 1; r++) for (let s = 0; s < sides; s++) {
    const a = r * sides + s, b = r * sides + ((s + 1) % sides);
    index.push(a, b, a + sides, b, b + sides, a + sides);
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  g.setIndex(index);
  g.computeVertexNormals();
  return paint(g, color);
}

/** A shape turned on a lathe. `profile` lists [radius, height] from bottom to top. */
export function turned(profile: [number, number][], color: number, { sides = 16, depth = 1, steps = 0 } = {}): THREE.BufferGeometry {
  sides = fewer(sides, 7);
  steps = steps && fewer(steps, 7);
  const points = profile.map(([r, y]) => new THREE.Vector2(r, y));
  const g = new THREE.LatheGeometry(steps ? new THREE.SplineCurve(points).getPoints(steps) : points, sides);
  return paint(g.scale(1, 1, depth), color);
}

export const box = (at: V3, size: V3, color: number) => paint(new THREE.BoxGeometry(...size).translate(...at), color);
export function ball(at: V3, size: V3, color: number, segments = 10): THREE.BufferGeometry {
  const n = fewer(segments, 4);
  return paint(new THREE.SphereGeometry(1, n + 2, n).scale(...size).translate(...at), color);
}
export function pad(at: V3, size: V3, color: number, tilt = 0): THREE.BufferGeometry {
  const radius = Math.min(...size) * 0.42;
  return paint(new RoundedBoxGeometry(...size, 2, radius).rotateX(tilt).translate(...at), color);
}
export function hoop(at: V3, radius: number, thickness: number, color: number, turn: V3 = [0, 0, 0], squash: V3 = [1, 1, 1], [round, sides] = [7, 22]): THREE.BufferGeometry {
  const g = new THREE.TorusGeometry(radius, thickness, fewer(round, Math.min(round, 4)), fewer(sides, Math.min(sides, 10))).rotateX(Math.PI / 2).scale(...squash);
  return paint(g.rotateX(turn[0]).rotateY(turn[1]).rotateZ(turn[2]).translate(...at), color);
}

/** Joint position for a two-part arm or leg that reaches from `from` to `to`, bending toward `pole`. */
export function bend(from: V3, to: V3, upper: number, lower: number, pole: V3): V3 {
  const a = vec(from);
  const reach = vec(to).sub(a);
  const d = Math.min(reach.length(), (upper + lower) * 0.999);
  const dir = reach.normalize();
  const along = (upper * upper - lower * lower + d * d) / (2 * d);
  const out = Math.sqrt(Math.max(0, upper * upper - along * along));
  const side = vec(pole);
  side.addScaledVector(dir, -side.dot(dir)).normalize();
  return a.addScaledVector(dir, along).addScaledVector(side, out).toArray() as V3;
}

export const merge = (parts: THREE.BufferGeometry[]) => mergeGeometries(parts)!;

/** Combines the same model in several poses, so the graphics card can blend between them. */
export function posable(poses: THREE.BufferGeometry[]): THREE.BufferGeometry {
  const [base, ...others] = poses;
  base.morphAttributes.position = others.map((g) => g.attributes.position as THREE.BufferAttribute);
  base.morphAttributes.normal = others.map((g) => g.attributes.normal as THREE.BufferAttribute);
  return base;
}
