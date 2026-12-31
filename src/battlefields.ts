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
export interface Building extends Block { kind: 'house' | 'barn' | 'church' | 'mill' | 'tower' | 'pyramid'; look: number }
/** A dry stone wall, or a bank of earth thrown up by soldiers. Both give cover, and cannonballs break both. A rampart is a city wall: too high to shoot or see over, except from the bank behind it, and it takes several hits to breach. */
export interface Wall { from: Point; to: Point; earth?: boolean; rampart?: boolean }
/** A map where one side has a stronghold to defend, with a `gate` into it. Each side has a place of its own to start from. */
export interface Uneven { defender: 'west' | 'east'; gate: Point; starts: Record<'west' | 'east', { at: Point; heading: number }>; plan?: Plan }
/** What a computer does on an uneven map: the `holder` waits at his posts for so many seconds, and the other side comes by these ways, some legions on each. Guns of both sides have posts. */
export interface Plan { holder: 'west' | 'east'; until: number; foot: Point[]; horse: Point[]; guns: Record<'west' | 'east', Point[]>; ways: Point[][] }
/** A walled city. `ring` is the line of its walls, and `heart` a place inside them. */
export interface Siege { heart: Point; ring: Point[] }
/** A flat mountaintop that runs off the east side of the map. `edge` goes around it from north to south, `cliffs` are where nobody can climb, and ramps lead up through the gaps between them. A ramp is a line of places with their heights. */
export interface Mountain { height: number; edge: Point[]; cliffs: Point[][]; ramps: { line: (Point & { up: number })[]; half: number }[] }
/** A river through the middle. It can only be crossed at a bridge or by wading a ford, placed this far along it from the middle. */
export interface River { bend: number; crossings: { at: number; kind: 'bridge' | 'ford' }[] }
export interface MapSpec {
  name: string; about: string; clearing: Oval; snowy: boolean; desert?: boolean; seed: number; treeSpacing: number; relief: number;
  ice?: Oval; river?: River; hills: Hill[]; farms: Farm[]; buildings: Building[]; walls: Wall[]; copses: Oval[]; marshes: Oval[];
  roads: Point[][]; // only for looks
  uneven?: Uneven;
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

export const MAP_IDS = ['forest', 'snow', 'lake', 'river', 'ridge', 'village', 'redoubt', 'causeway', 'pass', 'stronghold', 'retreat', 'siege', 'fort', 'bridgehead', 'trail', 'swamp', 'desert', 'random'] as const;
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

/** The walled city: its walls run from one edge of the map to the other, with a tower at every bend and one gate. */
const siege = ((): Pick<MapSpec, 'uneven' | 'siege' | 'walls' | 'buildings' | 'roads'> => {
  const gate = { x: 21, z: 0 }, upper = [[21, 4.6], [21, 19], [29, 40], [36, 66]].map(([x, z]) => ({ x, z })), lower = upper.map(({ x, z }) => ({ x, z: -z }));
  const along = (line: Point[]): Wall[] => line.slice(1).map((to, i) => ({ from: line[i], to, rampart: true }));
  const houses: [number, number, number, number, number, Building['kind']][] = [
    [36, 13, 3.4, 2.4, 0.05, 'house'], [38, 23, 4, 2.6, -0.04, 'house'], [49, 23.5, 4.4, 2.6, 0.03, 'house'], [76, 24, 4.2, 2.7, -0.05, 'house'], [85.5, 17, 2.6, 3.8, 0.04, 'house'],
    [42, 34, 3.6, 2.5, 0.12, 'house'], [53, 35, 4.6, 2.5, -0.06, 'barn'], [65, 35.5, 3.6, 2.4, 0.08, 'house'], [77, 35, 4, 2.6, 0, 'house'],
    [48, 46, 3.4, 2.4, -0.1, 'house'], [60, 47, 4.2, 2.6, 0.06, 'house'], [72, 46.5, 3.8, 2.5, 0.02, 'barn'], [83, 47, 3.4, 2.4, -0.08, 'house'],
  ];
  return {
    siege: { heart: { x: 66, z: 0 }, ring: [...lower.slice().reverse(), ...upper] },
    uneven: { defender: 'east', gate, starts: { west: { at: { x: -50, z: 0 }, heading: Math.PI / 2 }, east: { at: { x: 50, z: 0 }, heading: -Math.PI / 2 } } },
    walls: [...along(upper), ...along(lower)],
    buildings: [
      ...[...upper.slice(0, 3), ...lower.slice(0, 3)].map((p, i): Building => ({ ...p, halfWidth: 2, halfDepth: 2, turn: 0, kind: 'tower', look: i % 3 === 0 ? 1 : 0 })),
      { x: 64, z: 24, halfWidth: 6.4, halfDepth: 2.9, turn: 0, kind: 'church', look: 0 },
      // Both halves of the city have the same streets, but different houses.
      ...houses.flatMap(([x, z, halfWidth, halfDepth, turn, kind], i) => [1, -1].map((half): Building => ({ x, z: z * half, halfWidth, halfDepth, turn: turn * half, kind, look: i * 2 + (half > 0 ? 3 : 10) }))),
      { x: 63, z: -24, halfWidth: 4.6, halfDepth: 2.8, turn: 0.04, kind: 'house', look: 7 },
    ],
    roads: [[[-100, -4], [-80, 3], [-62, 0], [-44, -7], [-30, 3], [-12, 1], [21, 0], [46, 0], [100, 0]].map(([x, z]) => ({ x, z })), [[30, -52], [28, 0], [30, 52]].map(([x, z]) => ({ x: x + 14, z }))],
  };
})();
/** The mountain fort: a road winds up to its gate, and a goat path that horses and cannons can't take leads up behind it. */
const fort = ((): Pick<MapSpec, 'uneven' | 'mountain' | 'walls' | 'buildings' | 'roads'> => {
  const line = (...places: [number, number][]): Point[] => places.map(([x, z]) => ({ x, z })), ramp = (...places: [number, number, number][]) => places.map(([x, z, up]) => ({ x, z, up }));
  const north = line([125, -34], [96, -34], [76.85, -32.5]), northwest = line([75.15, -32.4], [60, -31], [44, -24], [35, -5], [35, 2.5]), south = line([35, 13.5], [36, 17], [46, 28], [62, 33], [96, 34], [125, 34]);
  const road: [number, number, number][] = [[-8, -18, 0], [12, -19, 2.4], [22, -6, 5.6], [25, 6, 8], [39, 8, 11]], goats: [number, number, number][] = [[64, -53, 0], [75, -45, 4.5], [76, -31, 11]];
  const besideRoad = [
    line([7.7, -12.5], [15.8, -2.5], [18.4, 9.5], [23, 14.2], [35, 15.5]), line([19.3, -21.5], [29, -8.5], [31.2, -1], [35, 2.5]),
    line([69.1, -44.7], [71.4, -43], [72.2, -32.3]), line([73.5, -50.7], [78.6, -46.8], [79.7, -32.5]),
  ];
  const onFoot = (places: [number, number, number][]) => places.map(([x, z]) => ({ x, z }));
  return {
    uneven: { defender: 'east', gate: { x: 35, z: 8 }, starts: { west: { at: { x: -50, z: 0 }, heading: Math.PI / 2 }, east: { at: { x: 49, z: 4 }, heading: -Math.PI / 2 } } },
    mountain: { height: 11, edge: [...north, ...northwest, ...south], cliffs: [north, northwest, south, ...besideRoad], ramps: [{ line: ramp(...road), half: 5 }, { line: ramp(...goats), half: 1.8 }] },
    walls: [[47.5, -21, 40, -4.5], [40, -4.5, 40, -1.2], [40, 17.2, 49, 25.5]].map(([x, z, x2, z2]) => ({ from: { x, z }, to: { x: x2, z: z2 } })),
    buildings: [
      ...[1, 15].map((z, look): Building => ({ x: 40, z, halfWidth: 2, halfDepth: 2, turn: 0, kind: 'tower', look })),
      { x: 82, z: 24, halfWidth: 4.4, halfDepth: 2.6, turn: 0.05, kind: 'house', look: 8 }, { x: 70, z: 26, halfWidth: 4, halfDepth: 2.5, turn: -0.06, kind: 'barn', look: 3 }, { x: 86, z: -24, halfWidth: 3.6, halfDepth: 2.4, turn: 0.1, kind: 'house', look: 13 },
    ],
    roads: [[...line([-100, -3], [-66, 2], [-34, -8]), ...onFoot(road), ...line([52, 7], [100, 4])], [...line([30, -58], [48, -58]), ...onFoot(goats), { x: 76, z: -24 }]],
  };
})();
const places = (...list: [number, number][]): Point[] => list.map(([x, z]) => ({ x, z }));
const EAST = Math.PI / 2, WEST = -Math.PI / 2;
/** A village behind a river, with a narrow bridge in front of it and a ford far upstream. */
const bridgehead = ((): Pick<MapSpec, 'uneven' | 'river' | 'walls' | 'buildings' | 'hills' | 'copses' | 'roads'> => {
  const spots = (...list: [number, number][]) => list.map(([across, forward]) => spot(across, forward)), heading = Math.atan2(FORWARD.x, FORWARD.z);
  const houses: [number, number, number, number, number, Building['kind']][] = [
    [-13, 17, 3.6, 2.4, 0.04, 'house'], [12, 17, 3.4, 2.4, -0.05, 'house'], [-24, 19, 3.2, 2.3, 0.1, 'house'], [23, 19, 4.2, 2.6, -0.08, 'barn'],
    [-14, 28, 6.4, 2.9, 0, 'church'], [12, 27, 3.8, 2.5, 0.06, 'house'], [24, 30, 3.2, 2.3, -0.2, 'house'], [-28, 30, 4, 2.5, 0.25, 'barn'],
  ];
  return {
    river: { bend: 3, crossings: [{ at: 0, kind: 'bridge' }, { at: 40, kind: 'ford' }] },
    uneven: {
      defender: 'east', gate: spot(0, 6), starts: { west: { at: spot(0, -44), heading }, east: { at: spot(0, 40), heading: heading + Math.PI } },
      plan: {
        holder: 'east', until: 240, foot: spots([-13, 11], [13, 12], [0, 22], [34, 14], [-26, 12]), horse: spots([34, 26], [0, 34]),
        guns: { west: spots([-20, -24], [16, -24]), east: spots([5, 27], [-4, 28]) }, ways: [spots([0, -9], [0, 14]), spots([40, -12], [40, 12], [20, 24])],
      },
    },
    walls: ([[-20, 8.5, -7, 8.5], [7, 9.5, 20, 9.5], [30, 11, 36, 10]] as const).map(([a, f, a2, f2]) => ({ from: spot(a, f), to: spot(a2, f2) })),
    buildings: houses.map(([across, forward, halfWidth, halfDepth, crooked, kind], i) => ({ ...spot(across, forward), halfWidth, halfDepth, turn: ALONG_THE_MIDDLE + crooked, kind, look: i * 3 + 1 })),
    hills: [{ ...spot(-20, -25), radius: 14, height: 5 }], copses: [oval(9, 6, spot(37, -22)), oval(6, 5, spot(-36, -16))],
    roads: [spots([40, -4], [36, -14], [20, -34], [0, -44]), spots([40, 4], [34, 18], [18, 23], [0, 23])],
  };
})();
/** A line so far to the left of another one, or to its right if `off` is negative. */
const alongside = (line: Point[], off: number): Point[] => line.map((p, i) => {
  const before = line[Math.max(0, i - 1)], after = line[Math.min(line.length - 1, i + 1)], turnOf = (a: Point, b: Point) => Math.atan2(b.z - a.z, b.x - a.x);
  const from = turnOf(i ? before : p, i ? p : after), to = turnOf(i < line.length - 1 ? p : before, i < line.length - 1 ? after : p), half = Math.atan2(Math.sin(to - from), Math.cos(to - from)) / 2, reach = off / Math.cos(half);
  return { x: p.x + Math.sin(from + half) * reach, z: p.z - Math.cos(from + half) * reach };
});
/** A long trail that winds up a snowy mountainside to a pass, and a goat path farther along that only men on foot can climb. */
const trail = ((): Pick<MapSpec, 'uneven' | 'mountain' | 'walls' | 'buildings' | 'roads'> => {
  const climb: [number, number, number][] = [[-38, -30, 0], [-20, -29, 1.6], [-6, -17, 3.6], [-1, 2, 5.8], [8, 18, 7.8], [24, 22, 9.6], [42, 11, 12]];
  const goats: [number, number, number][] = [[64, 53, 0], [75, 45, 4.8], [76, 31, 12]];
  const line = (from: [number, number, number][]) => from.map(([x, z]) => ({ x, z })), ramp = (from: [number, number, number][]) => from.map(([x, z, up]) => ({ x, z, up })), way = line(climb);
  const north = places([125, -44], [96, -42], [70, -40], [52, -33], [41, -18], [37.5, 4]), southwest = places([41, 20.5], [48, 28], [60, 31], [75.15, 32.4]), southeast = places([76.85, 32.5], [96, 34], [125, 34]);
  // Too steep to leave the trail once it is well above the plain, until it reaches the top.
  const side = (off: number, end: Point) => [...alongside(way, off).slice(1, -1), end];
  return {
    uneven: {
      defender: 'east', gate: { x: 38, z: 13 }, starts: { west: { at: { x: -56, z: -6 }, heading: EAST }, east: { at: { x: 54, z: 4 }, heading: WEST } },
      plan: {
        holder: 'east', until: 260, foot: places([44, -3], [45, 20], [50, 9], [47, -16], [73, 24]), horse: places([64, -10], [64, 14]),
        guns: { west: places([-30, 4], [-26, 22]), east: places([43, 3], [46, 24]) }, ways: [[...way.slice(1), { x: 52, z: 8 }], [...way.slice(1), { x: 52, z: 8 }], places([20, 50], [62, 53], [75, 45], [76, 24])],
      },
    },
    mountain: { height: 12, edge: [...north, ...southwest, ...southeast], cliffs: [north, southwest, southeast, side(6.6, north.at(-1)!), side(-6.6, southwest[0]), places([69.1, 44.7], [71.4, 43], [72.2, 32.3]), places([73.5, 50.7], [78.6, 46.8], [79.7, 32.5])], ramps: [{ line: ramp(climb), half: 6 }, { line: ramp(goats), half: 1.8 }] },
    walls: [[46, -12, 43.5, -4], [47, 14, 49, 20]].map(([x, z, x2, z2]) => ({ from: { x, z }, to: { x: x2, z: z2 } })),
    buildings: [{ x: 74, z: -22, halfWidth: 6.4, halfDepth: 2.9, turn: 0.08, kind: 'church', look: 0 }, { x: 80, z: 12, halfWidth: 4.4, halfDepth: 2.6, turn: -0.1, kind: 'house', look: 8 }, { x: 78, z: -4, halfWidth: 4, halfDepth: 2.5, turn: 1.4, kind: 'barn', look: 3 }],
    roads: [[...places([-100, -12], [-66, -16]), ...way, ...places([60, 4], [100, 2])], [...places([-20, 44], [20, 50]), ...line(goats), { x: 72, z: 12 }]],
  };
})();
/** An earth fort on dry ground behind a great marsh, with two dry paths through it. */
const swamp: Pick<MapSpec, 'uneven' | 'marshes' | 'hills' | 'walls' | 'buildings' | 'copses' | 'roads'> = {
  uneven: {
    defender: 'east', gate: { x: 28, z: 0 }, starts: { west: { at: { x: -48, z: 0 }, heading: EAST }, east: { at: { x: 40, z: 0 }, heading: WEST } },
    plan: {
      holder: 'east', until: 240, foot: places([31, 0], [37, 17], [37, -17], [42, 7], [42, -8]), horse: places([52, -22], [52, 22]),
      guns: { west: places([-17, -9], [-17, 9]), east: places([37, -6], [37, 6]) }, ways: [places([-20, -21], [4, -21], [26, -20], [44, -14]), places([-20, 21], [4, 21], [26, 20], [44, 14])],
    },
  },
  marshes: [[4, 0, 21, 15], [4, -44, 23, 18], [4, 44, 23, 18], [26, -47, 16, 15], [27, 46, 16, 14], [-14, -46, 13, 14], [-15, 47, 12, 13]].map(([x, z, halfWidth, halfDepth]) => ({ x, z, halfWidth, halfDepth })),
  hills: [{ x: 50, z: 0, radius: 30, height: 3 }],
  walls: [[28, -9, 28, 9], [28, 9, 32, 13], [28, -9, 32, -13], [38, 23, 48, 26], [38, -23, 48, -26], [48, 26, 60, 24], [48, -26, 60, -24]].map(([x, z, x2, z2]) => ({ from: { x, z }, to: { x: x2, z: z2 }, earth: true })),
  buildings: [{ x: 68, z: 29, halfWidth: 4, halfDepth: 2.5, turn: 0.1, kind: 'barn', look: 6 }, { x: 69, z: -29, halfWidth: 3.6, halfDepth: 2.4, turn: -0.08, kind: 'house', look: 17 }],
  copses: [{ x: -38, z: -38, halfWidth: 9, halfDepth: 7 }],
  roads: [1, -1].map((side) => places([-100, 2 * side], [-60, 3 * side], [-34, 14 * side], [-20, 21 * side], [4, 20.5 * side], [26, 20 * side], [38, 15 * side], [60, 3 * side], [100, 0])),
};
export const MAPS: Record<Exclude<MapId, 'random'>, MapSpec> = {
  siege: {
    ...plain, ...siege, name: 'Siege of the city', about: 'Unfair on purpose. Storm a walled city out of the forest, or hold it. Right-click a wall with cannons selected to break through', clearing: { x: 46, z: 0, halfWidth: 70, halfDepth: 118 }, seed: 1811, treeSpacing: 4.9, relief: 0.6,
    hills: [{ x: -13, z: -30, radius: 13, height: 3.4 }, { x: -11, z: 33, radius: 12, height: 2.8 }], copses: [{ x: 1, z: 46, halfWidth: 8, halfDepth: 6 }, { x: -2, z: -48, halfWidth: 8, halfDepth: 6 }],
  },
  fort: {
    ...plain, ...fort, name: 'The mountain fort', about: 'Unfair on purpose. One steep road leads up to the fort. Behind it, in the north, is a goat path that only men on foot can climb', clearing: { x: 24, z: 0, halfWidth: 104, halfDepth: 74 }, seed: 1809, treeSpacing: 4.8, relief: 0.5,
    hills: [{ x: -16, z: 34, radius: 14, height: 4 }], farms: [{ x: -30, z: -34, turn: 0.3, yard: 1, look: 5 }], copses: [{ x: 20, z: -48, halfWidth: 26, halfDepth: 7 }, { x: 16, z: 46, halfWidth: 13, halfDepth: 8 }],
  },
  bridgehead: { ...plain, ...bridgehead, name: 'The bridgehead', about: 'Unfair on purpose. Take a village behind a river, over one narrow bridge or a ford far off to the side', clearing: oval(78, 52), seed: 1813, relief: 0.6 },
  trail: {
    ...plain, ...trail, name: 'The snowy trail', about: 'Unfair on purpose. Fight your way up one long, winding trail to the pass, or hold the top. Men on foot can also climb a goat path in the south', clearing: { x: 24, z: 0, halfWidth: 104, halfDepth: 74 }, snowy: true, seed: 1800, treeSpacing: 3.9, relief: 0.6,
    hills: [{ x: -36, z: 26, radius: 14, height: 4 }], farms: [{ x: -46, z: 42, turn: 0.2, yard: 1, look: 12 }],
    copses: [{ x: -20, z: -7, halfWidth: 7, halfDepth: 9 }, { x: 20, z: -8, halfWidth: 12, halfDepth: 13 }, { x: 14, z: -46, halfWidth: 24, halfDepth: 8 }, { x: 26, z: 41, halfWidth: 18, halfDepth: 6 }, { x: 68, z: -32, halfWidth: 14, halfDepth: 4 }],
  },
  swamp: { ...plain, ...swamp, name: 'The swamp fort', about: 'Unfair on purpose. Two dry paths lead through a great marsh to an earth fort. Everywhere else is slow going', clearing: oval(88, 60), seed: 1814, relief: 0.4 },
  desert: {
    ...plain, name: 'The pyramids', about: 'Open sand between two pyramids, with dunes, mud-brick villages and a grove of palms', clearing: oval(210, 160), desert: true, seed: 1798, treeSpacing: 2.6, relief: 0.9,
    hills: [...twins({ ...spot(7, 25), radius: 12, height: 5, stretch: 2.3, turn: ALONG_THE_MIDDLE + 0.25 }), ...twins({ ...spot(-24, -9), radius: 9, height: 3.2, stretch: 1.8, turn: ALONG_THE_MIDDLE - 0.4 })],
    copses: [oval(8, 6.5), ...twins(oval(5, 4, spot(-40, 25)))],
    buildings: ([[46, 0, 10, 10, 0.12, 'pyramid'], [-25, 17, 3.6, 2.6, 0.05, 'house'], [-33, 14, 3, 2.6, -0.12, 'house'], [-28, 25, 4, 2.8, 0.2, 'house'], [-19, 25, 2.8, 2.4, -0.05, 'house']] as const).flatMap(([across, forward, halfWidth, halfDepth, crooked, kind], i) => twins({ ...spot(across, forward), halfWidth, halfDepth, turn: ALONG_THE_MIDDLE + crooked, kind, look: i * 3 })).map((b, i): Building => ({ ...b, look: b.look + i })),
    walls: wallsAt(false, [-36, 8.5, -28, 9], [-24, 9.5, -16, 11], [-14, 16, -14, 24]),
    roads: roads([-10, 0], [-12, 13], [-22, 21], [-12, 38], [0, 60], [0, 100]),
  },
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
    ...plain, name: 'River crossing', about: 'Hold the bridge, or wade the fords', clearing: oval(78, 52), seed: 1809,
    river: { bend: 5, crossings: [{ at: -31, kind: 'ford' }, { at: 0, kind: 'bridge' }, { at: 31, kind: 'ford' }] },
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
  redoubt: {
    ...plain, name: 'The great redoubt', about: 'Storm the earth fort on the hill, or hold it with cannons', clearing: oval(78, 52), seed: 1812,
    hills: [{ x: 0, z: 0, radius: 23, height: 6 }, ...twins({ ...spot(38, 10), radius: 13, height: 4.5 })],
    // A ring open to the sides and with a gap toward each army, and an arrowhead of earth on either flank.
    walls: wallsAt(true, [-11, 3, -7.5, 9], [-7.5, 9, -2.4, 11], [2.4, 11, 7.5, 9], [7.5, 9, 11, 3], [32, 8, 38, 3.5], [38, 3.5, 44, 8]),
    copses: twins(oval(8, 7, spot(-34, 16))), marshes: twins(oval(7, 6, spot(-19, 27))), roads: roads([0, 14], [3, 26], [-2, 46], [0, 100]),
  },
  causeway: {
    ...plain, name: 'The marsh bridges', about: 'Two narrow bridges, with swamp on both sides', clearing: oval(78, 52), seed: 1796,
    river: { bend: 4, crossings: [{ at: -25, kind: 'bridge' }, { at: 25, kind: 'bridge' }] },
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
    river: { bend: -6, crossings: [{ at: -13, kind: 'bridge' }, { at: 13, kind: 'bridge' }, { at: 42, kind: 'ford' }, { at: -42, kind: 'ford' }] },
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
    const side = between(24, 36), middle = chance(0.5) ? 'bridge' : 'ford';
    spec.river = { bend: between(-7, 7), crossings: [{ at: -side, kind: middle === 'bridge' ? 'ford' : 'bridge' }, { at: 0, kind: middle }, { at: side, kind: middle === 'bridge' ? 'ford' : 'bridge' }] };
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
