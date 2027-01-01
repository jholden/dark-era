// What each battlefield is made of. Everything is laid out the same seen from either army's corner, so the ground is fair. Only the maps with an `uneven` are not.
import { distance, randomFrom, type Point } from './map';

/** A hill, or a ridge if it is stretched. `turn` is the direction of its long side. */
export interface Hill extends Point { radius: number; height: number; stretch?: number; turn?: number }
export interface Oval extends Point { halfWidth: number; halfDepth: number }
/** A house and a barn in a yard with a low stone wall around it. `turn` is its heading, `yard` its layout, and `look` picks its colors. */
export interface Farm extends Point { turn: number; yard?: number; look?: number }
/** Something solid that nobody can walk through. */
export interface Block extends Point { halfWidth: number; halfDepth: number; turn: number; low?: boolean } // `low` ones, horses jump over
/** Shots can't pass through a building either. `look` picks its colors and shape, which don't matter in a fight. */
export interface Building extends Block { kind: 'house' | 'barn' | 'church' | 'mill' | 'tower' | 'pyramid'; look: number; storeys?: number; blind?: (2 | 3)[] } // `blind` are its walls without windows, because another house stands against them
/** A dry stone wall, or a bank of earth thrown up by soldiers. Both give cover, and cannonballs break both. A rampart is a city wall: too high to shoot or see over, except from the bank behind it, and it takes several hits to breach. */
export interface Wall { from: Point; to: Point; earth?: boolean; rampart?: boolean; parapet?: boolean; stakes?: boolean } // a parapet is made of smooth blocks, and `stakes` only keep men and horses out: they give no cover
/** A map where one side has a stronghold to defend, with a `gate` into it. Each side has a place of its own to start from. */
export interface Uneven { defender: 'west' | 'east'; gate: Point; starts: Record<'west' | 'east', { at: Point; heading: number }>; plan?: Plan }
/** What a computer does on an uneven map: the `holder` waits at his posts for so many seconds, and the other side comes by these ways, some legions on each. Guns of both sides have posts. */
export interface Plan { holder: 'west' | 'east'; until: number; foot: Point[]; horse: Point[]; guns: Record<'west' | 'east', Point[]>; ways: Point[][] }
/** A walled city. `ring` is the line of its walls, and `heart` a place inside them. */
export interface Siege { heart: Point; ring: Point[] }
/** A flat mountaintop that runs off the east side of the map. `edge` goes around it from north to south, `cliffs` are where nobody can climb, and ramps lead up through the gaps between them. A ramp is a line of places with their heights. */
export interface Mountain { height: number; edge: Point[]; cliffs: Point[][]; ramps: { line: (Point & { up: number })[]; half: number }[] }
/** A river through the middle, too deep to wade. Each bridge is this far along it from the middle, and sappers can build more. */
export interface River { bend: number; bridges: number[] }
/** A great bridge from corner to corner, over water on both sides. `half` its width, and `wider` within `middle` of its middle. */
export interface Span { half: number; wider: number; middle: number }
export interface MapSpec {
  name: string; about: string; clearing: Oval; snowy: boolean; desert?: boolean; seed: number; treeSpacing: number; relief: number;
  ice?: Oval; river?: River; hills: Hill[]; farms: Farm[]; buildings: Building[]; walls: Wall[]; copses: Oval[]; marshes: Oval[];
  roads: Point[][]; // only for looks
  props?: (Point & { kind: 'cart' | 'loadedCart' | 'barrel'; turn: number })[];
  uneven?: Uneven;
  town?: boolean; // paved all over
  span?: Span;
  rows?: Block[]; // what the houses of a town add up to where they stand side by side, which is quicker to find a way around
  siege?: Siege;
  mountain?: Mountain;
}

/** The line that is equally far from both armies' corners, and the way from one army to the other. */
export const ACROSS = { x: 0.5547, z: -0.8321 }, FORWARD = { x: 0.8321, z: 0.5547 };
const spot = (across: number, forward: number): Point => ({ x: ACROSS.x * across + FORWARD.x * forward, z: ACROSS.z * across + FORWARD.z * forward });
const ALONG_THE_MIDDLE = Math.atan2(-ACROSS.z, ACROSS.x), TOWARD_THE_ENEMY = Math.atan2(-FORWARD.z, FORWARD.x);
/** A thing and its twin on the opposite side of the map. */
const twins = <T extends Point>(thing: T): T[] => [thing, { ...thing, x: -thing.x, z: -thing.z, ...('turn' in thing ? { turn: (thing.turn as number) + Math.PI } : {}) }];
const oval = (halfWidth: number, halfDepth: number, at: Point = { x: 0, z: 0 }): Oval => ({ ...at, halfWidth, halfDepth });

export const MAP_IDS = ['forest', 'snow', 'lake', 'river', 'ridge', 'village', 'city', 'redoubt', 'causeway', 'pass', 'stronghold', 'retreat', 'desert', 'bridge', 'random'] as const;
export type MapId = (typeof MAP_IDS)[number];
const plain = { snowy: false, treeSpacing: 4.6, relief: 1, hills: [], farms: [], buildings: [], walls: [], copses: [], marshes: [], roads: [] };
/** A road and its twin, through these places across and forward from the middle. */
const roads = (...places: [number, number][]): Point[][] => [1, -1].map((side) => places.map(([across, forward]) => spot(across * side, forward * side)));

/** A pair of windmills, usually on hilltops. */
const mills = (at: Point, look = 0): Building[] => twins({ ...at, halfWidth: 2.3, halfDepth: 2.3, turn: 0.6, kind: 'mill' as const, look }).map((mill, i) => ({ ...mill, look: look + i }));
/** Walls through these places across and forward from the middle, and their twins. */
const wallsAt = (earth: boolean, ...lines: [number, number, number, number][]): Wall[] => lines.flatMap(([a, f, a2, f2]) => [1, -1].map((side): Wall => ({ from: spot(a * side, f * side), to: spot(a2 * side, f2 * side), earth })));
/** A chapel in a walled churchyard, open at both ends. */
const chapel = {
  buildings: [{ x: 0, z: 0, halfWidth: 5, halfDepth: 2.4, turn: ALONG_THE_MIDDLE, kind: 'church' as const, look: 1 }],
  walls: ([[-11, -7, -2, -7.6], [2, -7.6, 10, -7], [-11.5, -5, -12, 5]] as const).flatMap(([a, f, a2, f2]) => [1, -1].map((side): Wall => ({ from: spot(a * side, f * side), to: spot(a2 * side, f2 * side) }))),
};

/** Houses of a village, across and forward from its church, with half their size and how crooked they stand. Their twins make up the other half. */
const HOUSES: [number, number, number, number, number, Building['kind']][] = [
  [-12, -12, 4, 2.5, 0, 'house'], [-2, -12.5, 3.2, 2.3, 0.06, 'house'], [8, -11.5, 4.4, 2.6, -0.06, 'house'], // around the square
  [18, -9, 2.6, 3.6, 0.05, 'house'], [21, 2, 2.5, 3.4, -0.08, 'house'],
  [-20, -20.5, 3.4, 2.3, 0.3, 'house'], [-7, -22, 4.2, 2.5, -0.1, 'barn'], [5, -23, 3, 2.2, 0.15, 'house'], [17, -21, 3.7, 2.4, -0.25, 'house'], // the back lanes
  [32, -4, 4.2, 2.6, 0.9, 'barn'], [30, -16, 2.9, 2.2, 0.4, 'house'],
];
/** Garden walls, from and to. */
const GARDENS: [number, number, number, number][] = [[-15, -27.5, -2, -28], [9.5, -27.5, 22, -26.5], [24.5, -11, 25, -20], [37.5, -9, 38, 3]];
const village = {
  buildings: [
    { x: 0, z: 0, halfWidth: 6.4, halfDepth: 2.9, turn: ALONG_THE_MIDDLE, kind: 'church', look: 0 },
    ...HOUSES.flatMap(([across, forward, halfWidth, halfDepth, crooked, kind]) => twins({ ...spot(across, forward), halfWidth, halfDepth, turn: ALONG_THE_MIDDLE + crooked, kind, look: 0 })),
  ].map((building, look) => ({ ...building, look })) as Building[],
  roads: [
    ...roads([-16, -6.2], [0, -5.8], [12, -6], [15.5, 0], [12, 6]), ...roads([2.3, -6], [2.6, -17], [-1, -20], [-1, -34], [4, -52], [0, -100]), // around the square and out to each army
    ...roads([14, -4], [19.5, -3.4], [26, 1.5], [33, 6.5], [60, 9], [100, 4]),
  ],
  walls: GARDENS.flatMap(([a, f, a2, f2]) => [1, -1].map((side): Wall => ({ from: spot(a * side, f * side), to: spot(a2 * side, f2 * side) }))),
};

/** Nothing but city: tall houses, two and two, along streets that run on past the edges of the map. In the middle is a square with a church, and each army starts on a parade ground in its corner. */
const city = ((): Pick<MapSpec, 'town' | 'buildings' | 'rows' | 'walls'> => {
  const UP = 0, RIGHT = Math.PI / 2, DOWN = Math.PI, LEFT = -Math.PI / 2, HALF_WIDTH = 4.7, HALF_DEPTH = 3.1, EDGE = 24;
  const looks = Array.from({ length: 70 }, (_, i) => i * 3 + 1).filter((look) => look % 7 !== 2 && look % 7 !== 6); // two floors or more, and no straw roofs
  const columns = [-86.4, -62.4, -38.4, -14.4, 14.4, 38.4, 62.4, 86.4];
  const rows = ([[7.1, DOWN], [15.9, DOWN], [25.5, UP], [38.5, DOWN], [48.1, UP], [61.1, DOWN], [70.7, UP], [83.7, DOWN], [93.3, UP], [106.3, DOWN]] as const).flatMap(([forward, faces], i) => columns.flatMap((across) => {
    const inner = Math.abs(across) < 20, { x, z } = spot(across, forward);
    if ((inner && (i === 0 || forward > 44)) || (across === -38.4 && (i === 1 || i === 2)) || Math.abs(x) > 90 + EDGE || Math.abs(z) > 60 + EDGE) return []; // the squares, and what nobody would see
    return [{ across, forward, faces: i === 1 && !inner ? UP : faces, houses: [-HALF_WIDTH, HALF_WIDTH], halfWidth: HALF_WIDTH }];
  }));
  const beside = [[20.3, LEFT], [-20.3, RIGHT]].map(([across, faces]) => ({ across, forward: 7.1, faces, houses: [0], halfWidth: 3.7 })); // on either side of the great square
  const all = [...rows, ...beside].map((row) => ({ ...row, turn: ALONG_THE_MIDDLE + row.faces, at: spot(row.across, row.forward) }));
  const church: Building = { x: 0, z: 0, halfWidth: 7.4, halfDepth: 3.3, turn: ALONG_THE_MIDDLE, kind: 'church', look: 0 };
  return {
    town: true,
    buildings: [church, ...all.flatMap(({ turn, at, houses, halfWidth }, i) => houses.flatMap((along, k) => twins({
      x: at.x + Math.cos(turn) * along, z: at.z - Math.sin(turn) * along, halfWidth, halfDepth: HALF_DEPTH - ((i + k) % 3) * 0.07, turn, kind: 'house' as const, look: 0, storeys: (i * 2 + k) % 5 === 2 ? 2 : 3,
      blind: along ? [along > 0 ? 3 as const : 2 as const] : [],
    })))].map((building, i) => (i ? { ...building, look: looks[(i * 7) % looks.length] } : building)),
    rows: [church, ...all.filter(({ at }) => Math.abs(at.x) < 102 && Math.abs(at.z) < 72).flatMap(({ turn, at, houses, halfWidth }) => twins({ ...at, halfWidth: halfWidth * houses.length, halfDepth: HALF_DEPTH, turn }))],
    walls: wallsAt(false, [-31, 15, -36, 15], [-40, 15, -45, 15], [-34, 24, -43, 24]), // on the market squares
  };
})();
/** One long stone bridge, with a pair of towers toward each army and barricades across its wider middle. */
const SPAN: Span = { half: 14, wider: 20, middle: 15 };
const greatBridge: Pick<MapSpec, 'span' | 'buildings' | 'walls' | 'props'> = {
  span: SPAN,
  buildings: [-1, 1].flatMap((side) => twins({ ...spot(side * 12.2, 33), halfWidth: 2.1, halfDepth: 2.1, turn: ALONG_THE_MIDDLE, kind: 'tower' as const, look: 1 })),
  walls: [
    ...[-1, 1].flatMap((side) => [[14, 15, 14, 130], [14, 15, 20, 15], [20, 15, 20, 0]].flatMap(([a, f, a2, f2]) => wallsAt(false, [a * side - side * 0.35, f - (f === 15 && f2 === 15 ? 0.35 : 0), a2 * side - side * 0.35, f2 - (f2 === 15 ? 0.35 : 0)]))).map((wall) => ({ ...wall, parapet: true })),
    ...wallsAt(true, [-16.5, 8, -10.5, 8], [3, 10, 9, 10], [-4, 20, 2, 20]),
  ],
  props: [[12.5, 6.5, 0.4, 'loadedCart'], [-5, 4.5, 1.9, 'cart'], [-9.5, 26, 0.9, 'cart'], [8, 24.5, 0, 'barrel'], [8.7, 24.3, 0, 'barrel'], [-2.2, 9.5, 0, 'barrel']].flatMap(([a, f, turn, kind]) => twins({ ...spot(a as number, f as number), turn: turn as number, kind: kind as 'cart' })),
};
export const MAPS: Record<Exclude<MapId, 'random'>, MapSpec> = {
  desert: {
    ...plain, name: 'The pyramids', about: 'Open sand between two pyramids, with dunes, mud-brick villages and a grove of palms', clearing: oval(210, 160), desert: true, seed: 1798, treeSpacing: 2.6, relief: 0.9,
    hills: [...twins({ ...spot(7, 25), radius: 12, height: 5, stretch: 2.3, turn: ALONG_THE_MIDDLE + 0.25 }), ...twins({ ...spot(-24, -9), radius: 9, height: 3.2, stretch: 1.8, turn: ALONG_THE_MIDDLE - 0.4 })],
    copses: [oval(8, 6.5), ...twins(oval(5, 4, spot(-40, 25)))],
    buildings: ([[46, 0, 10, 10, 0.12, 'pyramid'], [-25, 17, 3.6, 2.6, 0.05, 'house'], [-33, 14, 3, 2.6, -0.12, 'house'], [-28, 25, 4, 2.8, 0.2, 'house'], [-19, 25, 2.8, 2.4, -0.05, 'house']] as const).flatMap(([across, forward, halfWidth, halfDepth, crooked, kind], i) => twins({ ...spot(across, forward), halfWidth, halfDepth, turn: ALONG_THE_MIDDLE + crooked, kind, look: i * 3 })).map((b, i): Building => ({ ...b, look: b.look + i })),
    walls: wallsAt(false, [-36, 8.5, -28, 9], [-24, 9.5, -16, 11], [-14, 16, -14, 24]),
    roads: roads([-10, 0], [-12, 13], [-22, 21], [-12, 38], [0, 60], [0, 100]),
  },
  bridge: { ...plain, ...greatBridge, name: 'The great bridge', about: 'One long stone bridge, with deep water on both sides. There is no way around the enemy', clearing: oval(210, 160), seed: 1807, relief: 0 },
  forest: {
    ...plain, name: 'Forest clearing', about: 'One big hill in the middle', clearing: oval(70, 45), seed: 1805,
    hills: [{ x: 0, z: 0, radius: 20, height: 6 }, ...twins({ x: -36, z: 21, radius: 15, height: 4.5 })], farms: [{ x: 20, z: -30, turn: 0.2, yard: 2, look: 7 }],
  },
  snow: {
    ...plain, name: 'Winter forest', about: 'A farm between two hills', clearing: oval(70, 45), snowy: true, seed: 1812,
    hills: twins({ x: -27, z: 14, radius: 20, height: 6 }), farms: [{ x: 0, z: 0, turn: 0.35 }],
  },
  lake: {
    ...plain, name: 'Frozen lake', about: 'Wide open ice, with nowhere to hide', clearing: oval(78, 52), ice: oval(44, 36), snowy: true, seed: 1807, treeSpacing: 5.4, relief: 0.7,
    hills: twins({ x: -55, z: 25, radius: 15, height: 5.5 }), farms: [{ x: 26, z: -39, turn: -0.15, yard: 1, look: 4 }],
  },
  river: {
    ...plain, name: 'River crossing', about: 'One bridge over deep water. Sappers can build more', clearing: oval(78, 52), seed: 1809,
    river: { bend: 5, bridges: [0] },
    hills: twins({ ...spot(-16, 30), radius: 15, height: 5.5 }), farms: twins({ ...spot(20, 22), turn: ALONG_THE_MIDDLE, yard: 1, look: 9 }), buildings: mills(spot(-16, 30)), copses: twins(oval(8, 7, spot(-37, 18))),
  },
  ridge: {
    ...plain, ...chapel, name: 'Twin ridges', about: 'Two long ridges, and a chapel in the valley between', clearing: oval(78, 52), seed: 1810,
    hills: twins({ ...spot(0, 27), radius: 13, height: 6.5, stretch: 2.3, turn: ALONG_THE_MIDDLE }),
    roads: roads([0, -4], [0, -9], [-3, -18], [2, -30], [-2, -50], [0, -100]),
    copses: twins(oval(9, 7, spot(41, 2))), marshes: twins(oval(8, 6, spot(24, 0))),
  },
  village: {
    ...plain, ...village, name: 'The village', about: 'Street fighting around a church and its square', clearing: oval(78, 51), seed: 1815,
    hills: twins({ ...spot(0, 45), radius: 13, height: 5, stretch: 1.4, turn: ALONG_THE_MIDDLE }), copses: twins(oval(7, 6, spot(-37, 17))),
  },
  city: { ...plain, ...city, name: 'The city', about: 'Nothing but streets and tall houses. Fight from corner to corner, around a great square', clearing: oval(210, 160), seed: 1806, relief: 0.35 },
  redoubt: {
    ...plain, name: 'The great redoubt', about: 'Storm the earth fort on the hill, or hold it with cannons', clearing: oval(78, 52), seed: 1812,
    hills: [{ x: 0, z: 0, radius: 23, height: 6 }, ...twins({ ...spot(38, 10), radius: 13, height: 4.5 })],
    // A ring open to the sides and with a gap toward each army, and an arrowhead of earth on either flank.
    walls: wallsAt(true, [-11, 3, -7.5, 9], [-7.5, 9, -2.4, 11], [2.4, 11, 7.5, 9], [7.5, 9, 11, 3], [32, 8, 38, 3.5], [38, 3.5, 44, 8]),
    copses: twins(oval(8, 7, spot(-34, 16))), marshes: twins(oval(7, 6, spot(-19, 27))), roads: roads([0, 14], [3, 26], [-2, 46], [0, 100]),
  },
  causeway: {
    ...plain, name: 'The marsh bridges', about: 'Two narrow bridges, with swamp on both sides', clearing: oval(78, 52), seed: 1796,
    river: { bend: 4, bridges: [-25, 25] },
    marshes: [...twins(oval(12, 8, spot(3, 14))), ...twins(oval(8, 7, spot(-44, 12)))],
    hills: twins({ ...spot(2, 36), radius: 14, height: 5.5 }), farms: twins({ ...spot(-30, 28), turn: ALONG_THE_MIDDLE, yard: 2, look: 22 }), copses: twins(oval(7, 6, spot(38, 24))),
    roads: roads([25, 0], [25, 14], [24, 30], [14, 56], [0, 100]),
  },
  pass: {
    ...plain, name: 'The narrow pass', about: 'Force the wall in the gorge, or climb the heights around it', clearing: oval(80, 53), seed: 1808,
    hills: twins({ ...spot(27, 0), radius: 17, height: 9, stretch: 1.5, turn: TOWARD_THE_ENEMY }), copses: [...twins(oval(8, 6, spot(26, 2))), ...twins(oval(6, 5, spot(-14, 34)))],
    walls: wallsAt(false, [2.2, 0, 9, 1]), roads: roads([0, 0], [1, 14], [-2, 32], [2, 54], [0, 100]),
  },
  stronghold: {
    ...plain, name: 'The walled farm', about: 'A farm like a fortress, between two long slopes', clearing: oval(78, 52), seed: 1815,
    farms: [{ x: 0, z: 0, turn: ALONG_THE_MIDDLE, look: 31 }], walls: wallsAt(false, [15, -8, 27, -8], [27, -8, 27, 2], [15, 7, 21, 7]),
    hills: twins({ ...spot(0, 35), radius: 12, height: 5.5, stretch: 2.6, turn: ALONG_THE_MIDDLE }), copses: twins(oval(9, 7, spot(-31, 5))),
  },
  retreat: {
    ...plain, name: 'The frozen crossing', about: 'Two bridges over an icy river, with guns on the heights', clearing: oval(78, 51), snowy: true, seed: 1813,
    river: { bend: -6, bridges: [-13, 13] },
    hills: twins({ ...spot(-22, 29), radius: 15, height: 6 }), farms: twins({ ...spot(26, 30), turn: ALONG_THE_MIDDLE + 0.3, yard: 1, look: 40 }), copses: twins(oval(7, 6, spot(46, 20))),
    walls: wallsAt(true, [-19, 17, -13, 14], [-7, 14, -1, 17]), roads: roads([13, 0], [12, 12], [6, 26], [2, 48], [0, 100]),
  },
};
export const RANDOM_MAP = { name: 'Random', about: 'A new battlefield every time' };

/** Makes up a battlefield. The same seed always gives the same one. */
export function generate(seed: number): MapSpec {
  const random = randomFrom(seed), between = (low: number, high: number) => low + random() * (high - low), chance = (p: number) => random() < p;
  const snowy = chance(0.35), clearing = oval(between(72, 80), between(47, 53));
  const spec: MapSpec = { ...plain, ...RANDOM_MAP, clearing, snowy, seed, treeSpacing: between(4.4, 5.6), relief: between(0.6, 1.1), hills: [], farms: [], buildings: [], copses: [], marshes: [] };
  if (!snowy && chance(0.5)) {
    const side = between(24, 36), bridges = chance(0.5) ? [0] : [-side, side];
    spec.river = { bend: between(-7, 7), bridges };
  }
  const taken: (Point & { reach: number })[] = [];
  const isFree = (p: Point, reach: number) => Math.hypot(p.x / clearing.halfWidth, p.z / clearing.halfDepth) < 0.86
    && taken.every((t) => distance(t, p) > t.reach + reach) && distance(p, { x: -p.x, z: -p.z }) > reach * 2
    && (!spec.river || Math.abs(p.x * FORWARD.x + p.z * FORWARD.z) > reach + 10);
  /** Finds room for a pair of something, or gives up if the map is full. */
  const place = (reach: number, build: (at: Point) => void) => {
    for (let tries = 0; tries < 40; tries++) {
      const at = { x: between(-1, 1) * clearing.halfWidth, z: between(-1, 1) * clearing.halfDepth };
      if (!isFree(at, reach)) continue;
      taken.push({ ...at, reach }, { x: -at.x, z: -at.z, reach });
      return build(at);
    }
  };
  // Something worth fighting over in the middle, unless the river is that already.
  if (!spec.river) {
    const prize = random();
    if (prize < 0.4) { spec.hills.push({ x: 0, z: 0, radius: between(16, 21), height: between(5, 7) }); taken.push({ x: 0, z: 0, reach: 18 }); }
    else if (prize < 0.75) { spec.farms.push({ x: 0, z: 0, turn: between(0, Math.PI), look: Math.floor(between(0, 60)) }); taken.push({ x: 0, z: 0, reach: 14 }); }
    else { spec.copses.push(oval(between(9, 14), between(8, 12))); taken.push({ x: 0, z: 0, reach: 14 }); }
  }
  for (let i = 0; i < (chance(0.5) ? 2 : 1); i++) {
    const radius = between(12, 16), stretch = chance(0.5) ? between(1.4, 2) : 1, turn = between(0, Math.PI);
    place(radius * (0.45 + stretch * 0.5), (at) => {
      spec.hills.push(...twins({ ...at, radius, stretch, turn, height: between(4.5, 6.5) }));
      if (chance(0.35)) spec.buildings.push(...mills(at, Math.floor(between(0, 9))));
    });
  }
  if (chance(0.7)) place(14, (at) => spec.farms.push(...twins({ ...at, turn: between(0, Math.PI), yard: Math.floor(between(0, 3)), look: Math.floor(between(0, 60)) })));
  for (let i = 0; i < (chance(0.5) ? 2 : 1); i++) {
    const size = oval(between(6, 11), between(6, 9));
    place(Math.max(size.halfWidth, size.halfDepth) + 1, (at) => spec.copses.push(...twins({ ...size, ...at })));
  }
  if (!snowy && chance(0.5)) {
    const size = oval(between(7, 10), between(6, 9));
    place(Math.max(size.halfWidth, size.halfDepth), (at) => spec.marshes.push(...twins({ ...size, ...at })));
  }
  return spec;
}
