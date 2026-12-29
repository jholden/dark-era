// What people have done to the land: roads, plowed fields and trampled yards. It only changes how the ground looks.
import { FORWARD } from './battlefields';
import { MAP, distance, distanceToLine, type Ground, type Point } from './map';

const ROAD = { half: 1.5, soft: 1.3 };
const FIELD = { halfWidth: 10, halfDepth: 6.5, away: 18.5 };
/** `wheat` fields are ripe, the others are freshly plowed. */
interface Field extends Point { turn: number; wheat: boolean }
/** From 0 to 1, how much of a road or a field there is, and which way the field's furrows run. */
export interface Cover { road: number; field: number; wheat: boolean; turn: number }

export class Land {
  private readonly roads: { from: Point; to: Point }[] = [];
  private readonly fields: Field[] = [];

  constructor(private readonly ground: Ground) {
    const { farms, river, roads } = ground.spec;
    for (const road of roads) this.pave(road);
    if (river?.crossings.some((c) => c.at === 0 && c.kind === 'bridge')) {
      for (const side of [-1, 1]) this.pave([[0, 0], [side * 14, 0], [side * 34, side * 3], [side * 58, side * -2], [side * 100, 0]].map(([forward, across]) => ({ x: FORWARD.x * forward - FORWARD.z * across, z: FORWARD.z * forward + FORWARD.x * across })));
    }
    farms.forEach((farm, i) => {
      const at = (x: number, z: number): Point => ({ x: farm.x + x * Math.cos(farm.turn) + z * Math.sin(farm.turn), z: farm.z - x * Math.sin(farm.turn) + z * Math.cos(farm.turn) });
      // A track leaves through the gate that faces away from the middle. A farm in the very middle has one on both sides.
      const central = distance(farm, { x: 0, z: 0 }) < 1;
      const outward = (p: Point) => Math.hypot(p.x, p.z);
      const gates = [at(0, 1), at(0, -1), at(1, 0), at(-1, 0)].sort((a, b) => outward(b) - outward(a));
      for (const gate of central ? [at(1, 0), at(-1, 0)] : gates.slice(0, 1)) {
        const dx = gate.x - farm.x, dz = gate.z - farm.z;
        this.pave([0, 14, 30, 55, 120].map((d, k) => ({ x: farm.x + dx * d - dz * [0, 0, 3, 1, -8][k], z: farm.z + dz * d + dx * [0, 0, 3, 1, -8][k] })));
      }
      const places = [at(0, FIELD.away), at(0, -FIELD.away), at(FIELD.away + 6, 0), at(-FIELD.away - 6, 0)];
      places.filter((p) => this.isFarmland(p, farm.turn)).slice(0, 2).forEach((p, k) => this.fields.push({ ...p, turn: farm.turn, wheat: !central && (i + k) % 2 === 0 }));
    });
  }

  private pave(points: Point[]) { for (let i = 1; i < points.length; i++) this.roads.push({ from: points[i - 1], to: points[i] }); }
  /** Whether a field here would lie on open, level ground. */
  private isFarmland(at: Point, turn: number): boolean {
    const { ground } = this;
    return [-1, 0, 1].every((i) => [-1, 0, 1].every((k) => {
      const x = i * FIELD.halfWidth, z = k * FIELD.halfDepth, p = { x: at.x + x * Math.cos(turn) + z * Math.sin(turn), z: at.z - x * Math.sin(turn) + z * Math.cos(turn) };
      return ground.woodsDepth(p) < 0.97 && ground.toRiver(p) > 8 && ground.iceDepth(p) > 1.15 && ground.marshDepth(p) > 1.2 && ground.rise(p) < 1.5 && ground.toBuilding(p) > 2
        && Math.abs(p.x) < MAP.halfWidth && Math.abs(p.z) < MAP.halfDepth && this.roads.every((r) => distanceToLine(p, r.from, r.to) > 1);
    }));
  }

  at(p: Point): Cover {
    const { ground } = this;
    const near = (d: number, half: number, soft: number) => Math.max(0, Math.min(1, 1 - (d - half) / soft));
    let road = this.roads.reduce((most, { from, to }) => Math.max(most, near(distanceToLine(p, from, to), ROAD.half, ROAD.soft)), 0);
    // Feet and hooves wear the grass away around doors and in yards.
    road = Math.max(road, 0.75 * near(ground.toBuilding(p), 0.9, 2.2));
    for (const farm of ground.spec.farms) road = Math.max(road, 0.62 * near(distance(farm, p), 4, 4.5));
    road *= Math.min(1, Math.max(0, (ground.iceDepth(p) - 1) * 6)) * near(-ground.toRiver(p), -4.4, 1);
    let best: Cover = { road, field: 0, wheat: false, turn: 0 };
    for (const field of this.fields) {
      const dx = p.x - field.x, dz = p.z - field.z, cos = Math.cos(field.turn), sin = Math.sin(field.turn);
      const amount = near(Math.abs(dx * cos - dz * sin), FIELD.halfWidth, 1) * near(Math.abs(dx * sin + dz * cos), FIELD.halfDepth, 1);
      if (amount > best.field) best = { road, field: amount, wheat: field.wheat, turn: field.turn };
    }
    return best;
  }
}
