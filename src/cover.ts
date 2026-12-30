// What people have done to the land: roads, plowed fields and trampled yards. It only changes how the ground looks.
import { MAP, distance, type Ground, type Point } from './map';

const ROAD = { half: 1.5, soft: 1.3 };
const FIELD = { halfWidth: 10, halfDepth: 6.5, away: 18.5 };
/** `wheat` fields are ripe, the others are freshly plowed. */
interface Field extends Point { turn: number; wheat: boolean }
/** From 0 to 1, how much of a road or a field there is, and which way the field's furrows run. */
export interface Cover { road: number; field: number; wheat: boolean; turn: number }

export class Land {
  readonly fields: Field[] = [];

  constructor(private readonly ground: Ground) {
    ground.spec.farms.forEach((farm, i) => {
      const central = distance(farm, { x: 0, z: 0 }) < 1;
      const at = (x: number, z: number): Point => ({ x: farm.x + x * Math.cos(farm.turn) + z * Math.sin(farm.turn), z: farm.z - x * Math.sin(farm.turn) + z * Math.cos(farm.turn) });
      const places = [at(0, FIELD.away), at(0, -FIELD.away), at(FIELD.away + 6, 0), at(-FIELD.away - 6, 0)];
      places.filter((p) => this.isFarmland(p, farm.turn)).slice(0, 2).forEach((p, k) => this.fields.push({ ...p, turn: farm.turn, wheat: !central && (i + k) % 2 === 0 }));
    });
  }

  /** Where fence panels go around a field, as the field sees them: both long sides and one end. The last value tells whether a panel runs along the field. */
  edgeOf(field: Field): [x: number, z: number, along: boolean][] {
    const w = FIELD.halfWidth + 0.9, d = FIELD.halfDepth + 0.9, end = field.x > 0 ? 1 : -1, panels = (half: number) => Array.from({ length: Math.floor((half * 2) / 2.5) }, (_, i) => -half + 1.25 + i * 2.5);
    return [...[-1, 1].flatMap((side) => panels(w).map((x): [number, number, boolean] => [x, side * d, true])), ...panels(d).map((z): [number, number, boolean] => [end * w, z, false])];
  }

  /** Whether a field here would lie on open, level ground. */
  private isFarmland(at: Point, turn: number): boolean {
    const { ground } = this;
    return [-1, 0, 1].every((i) => [-1, 0, 1].every((k) => {
      const x = i * FIELD.halfWidth, z = k * FIELD.halfDepth, p = { x: at.x + x * Math.cos(turn) + z * Math.sin(turn), z: at.z - x * Math.sin(turn) + z * Math.cos(turn) };
      return ground.woodsDepth(p) < 0.97 && ground.toRiver(p) > 8 && ground.iceDepth(p) > 1.15 && ground.marshDepth(p) > 1.2 && ground.rise(p) < 1.5 && ground.hollowDepth(p) < 0.1 && ground.toBuilding(p) > 2
        && Math.abs(p.x) < MAP.halfWidth && Math.abs(p.z) < MAP.halfDepth && ground.toRoad(p) > 1;
    }));
  }

  at(p: Point): Cover {
    const { ground } = this;
    const near = (d: number, half: number, soft: number) => Math.max(0, Math.min(1, 1 - (d - half) / soft));
    let road = near(ground.toRoad(p), ROAD.half, ROAD.soft);
    // Feet and hooves wear the grass away around doors and in yards.
    road = Math.max(road, 0.75 * near(ground.toBuilding(p), 0.9, 2.2));
    if (ground.isInCity(p)) road = Math.max(road, 0.6); // trodden bare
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
