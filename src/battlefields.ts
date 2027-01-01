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
export interface Building extends Block { kind: 'house' | 'barn' | 'church' | 'hall' | 'mill' | 'tower' | 'pyramid'; look: number; storeys?: number; blind?: (2 | 3)[]; fine?: boolean; gabled?: boolean; paint?: number } // `fine` ones are of stone and plaster, without timbers, and `gabled` ones turn the end of their roof to the street. `blind` are its walls without windows, because another house stands against them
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
  props?: (Point & { kind: 'cart' | 'loadedCart' | 'barrel' | 'stall' | 'fountain' | 'obelisk'; turn: number })[];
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

export const MAP_IDS = ['forest', 'snow', 'lake', 'river', 'ridge', 'village', 'city', 'redoubt', 'causeway', 'pass', 'stronghold', 'retreat', 'desert', 'plains', 'dunes', 'snowfields', 'random'] as const;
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

/** How the houses of a row look: crooked timbered ones, fine ones of stone and plaster, or a bit of both. Half their width and depth, and how many have only one floor or two. */
const STYLES = { old: { half: 2.9, depth: 3.4, low: 0.12, middling: 0.4 }, plain: { half: 3.9, depth: 3.1, low: 0, middling: 0.3 }, fine: { half: 4.3, depth: 3.3, low: 0, middling: 0 } };
const PAINTS = [0xd9b66a, 0xc98f72, 0xe6dcc4, 0xa9b3a0, 0xb7a9a0, 0xd8c3a5, 0x9fabb5, 0xcfa98f]; // ochre, rose, cream, sage and so on
/** Nothing but city. Seen from either army, a crooked old town lies on the left, with a market, and a newer one on the right, with a courtyard and a chapel square. In the middle is the great square with a church, and a town hall on each side of it.
 * The two halves have the same streets and the same houses to fight over, but no two houses need look alike. */
const city = ((): Pick<MapSpec, 'town' | 'buildings' | 'rows' | 'walls' | 'props'> => {
  const UP = 0, RIGHT = Math.PI / 2, DOWN = Math.PI, LEFT = -Math.PI / 2, random = randomFrom(1806);
  // Across and forward from the middle, where the front doors face, how long the row is, its style and how crooked it stands.
  const terraces: [number, number, number, number, keyof typeof STYLES, number?][] = [
    // the new town
    [20.3, 7.1, LEFT, 7.4, 'plain'], [40, 6.9, DOWN, 26, 'fine'], [40, 22.2, UP, 26, 'fine'], [30.2, 14.6, LEFT, 7.6, 'fine'], [61.4, 14.5, LEFT, 21, 'plain'],
    [70.9, 14.5, RIGHT, 21, 'plain'], [90, 7, DOWN, 19, 'fine'], [90, 20.5, UP, 19, 'plain'], [23.4, 37, LEFT, 16, 'fine'], [41.5, 33.2, DOWN, 23, 'plain'],
    [44, 43.4, UP, 18, 'fine'], [88, 37, LEFT, 17, 'plain'], [38, 55.4, DOWN, 22, 'plain'], [38, 67, UP, 22, 'plain'], [57.5, 62, LEFT, 20, 'fine'],
    [68, 62, RIGHT, 20, 'plain'],
    // the old town
    [-20.3, 7.1, RIGHT, 7.4, 'plain'], [-38, 6.8, DOWN, 19, 'old', 0.03], [-24.2, 20.5, LEFT, 13.5, 'old', 0.05], [-12.3, 33.4, DOWN, 12, 'old', -0.05], [-53.8, 14.4, RIGHT, 17, 'old', -0.06],
    [-63.4, 12.4, LEFT, 16, 'old', -0.04], [-79, 9, DOWN, 17, 'old', 0.1], [-79, 20, UP, 15, 'old', 0.07], [-38.5, 33.6, DOWN, 19, 'old', -0.07], [-29.5, 46.3, RIGHT, 12, 'old', 0.1],
    [-41.5, 46.8, LEFT, 12.5, 'old', 0.14], [-58, 33.6, RIGHT, 14, 'old', 0.2], [-73, 34, UP, 14, 'old', 0.22], [-57, 48.5, DOWN, 13, 'old', 0.12], [-33, 58.6, DOWN, 15, 'old', 0.06],
    [-50, 62, LEFT, 13, 'old', 0.1],
    // the outskirts, mostly past the edges of the map
    [107.5, 12.5, LEFT, 22, 'plain'], [17.5, 18.5, UP, 8.5, 'plain'], [120, 30.5, UP, 8.5, 'plain'], [100, 32, DOWN, 8.5, 'plain'], [10, 33.5, LEFT, 8.5, 'plain'], [115, 41, UP, 8.5, 'plain'],
    [100, 42.5, UP, 8.5, 'plain'], [115, 51.5, DOWN, 8.5, 'plain'], [80, 53, UP, 8.5, 'plain'], [95, 53, UP, 8.5, 'plain'], [110, 62, DOWN, 8.5, 'plain'], [80, 63.5, DOWN, 8.5, 'plain'],
    [95, 63.5, DOWN, 8.5, 'plain'], [-32.5, 69.5, DOWN, 15, 'plain', 0.08], [80, 74, DOWN, 8.5, 'plain'], [-47.5, 77, RIGHT, 8.5, 'plain', 0.08], [27.5, 78.5, UP, 8.5, 'plain'], [42.5, 78.5, UP, 8.5, 'plain'],
    [-32.5, 80, DOWN, 8.5, 'plain', 0.08], [57.5, 80, DOWN, 8.5, 'plain'], [72.5, 84.5, UP, 8.5, 'plain'], [27.5, 89, UP, 8.5, 'plain'], [42.5, 89, UP, 8.5, 'plain'], [-32.5, 90.5, UP, 22, 'plain', 0.08],
    [57.5, 90.5, UP, 8.5, 'plain'], [27.5, 99.5, DOWN, 8.5, 'plain'], [42.5, 99.5, DOWN, 8.5, 'plain'], [-30, 101, UP, 15, 'plain', 0.08], [27.5, 110, DOWN, 8.5, 'plain'],
  ];
  const rows = terraces.map(([across, forward, faces, long, style, crooked = 0]) => ({ ...spot(across, forward), turn: ALONG_THE_MIDDLE + faces + crooked, halfWidth: long / 2, halfDepth: STYLES[style].depth, style }));
  const houses = rows.flatMap(({ x, z, turn, halfWidth, halfDepth, style }) => {
    const { half, low, middling } = STYLES[style], count = Math.max(1, Math.round(halfWidth / half)), shares = Array.from({ length: count }, () => 0.88 + random() * 0.24), all = shares.reduce((sum, share) => sum + share, 0);
    let along = -halfWidth;
    return shares.flatMap((share, i) => {
      const mine = (share / all) * halfWidth, at = along + mine, pick = random();
      along += mine * 2;
      const house = { x: x + Math.cos(turn) * at, z: z - Math.sin(turn) * at, halfWidth: mine, halfDepth: halfDepth - ((i % 3) * 0.07), turn, kind: 'house' as const, storeys: pick < low ? 1 : pick < middling ? 2 : 3, blind: [...(i < count - 1 ? [2 as const] : []), ...(i ? [3 as const] : [])] };
      return twins(house).map((one): Building => {
        const look = Math.floor(random() * 420), isFine = style === 'fine' || (style === 'plain' && random() < 0.35);
        return { ...one, look: look + ([2, 6].includes(look % 7) ? 1 : 0), fine: isFine, gabled: style === 'old' && random() < 0.65, paint: isFine || random() < 0.4 ? PAINTS[Math.floor(random() * PAINTS.length)] : undefined }; // no straw roofs
      });
    });
  });
  const landmarks: Building[] = [
    { x: 0, z: 0, halfWidth: 7.4, halfDepth: 3.3, turn: ALONG_THE_MIDDLE, kind: 'church', look: 0 },
    ...twins({ ...spot(0, 21.3), halfWidth: 8, halfDepth: 3.7, turn: ALONG_THE_MIDDLE + DOWN, kind: 'hall' as const, look: 0 }).map((hall, look) => ({ ...hall, look })),
    ...twins({ ...spot(66, 38), halfWidth: 5, halfDepth: 2.4, turn: ALONG_THE_MIDDLE, kind: 'church' as const, look: 1 }),
  ];
  const STALLS = [[-42.5, 20, 0.1], [-38, 21, -0.05], [-33.5, 20.5, 0.15], [-40.5, 15.6, 3.1], [-35.5, 15.2, 3.2], [-12.5, 9.5, 0.2], [-8.5, 10.6, -0.1], [61, 43.5, 3.1], [65, 44, 3.2], [69, 43.6, 3]];
  /** Barrels stand in heaps, each with a few more around the first. */
  const BARRELS = [[-43.8, 16.5], [-31, 20], [-45.5, 23.5], [-36, 27.5], [-13.5, 6.5], [13.5, -4.5], [9.5, 17], [-9.6, 18], [36, 16.8], [48, 11.5], [55.5, 19], [58.5, 42], [73.5, 40], [-58.9, 19.8], [-58.3, 8.5], [-20, 27.2], [-47.5, 38], [-35.3, 47], [30, 40.5], [-22, 40], [52, 50.5], [27.8, 27.4], [76.5, 10], [-70, 14.5]];
  return {
    town: true,
    buildings: [...landmarks, ...houses],
    rows: [...landmarks, ...rows.filter(({ x, z }) => Math.abs(x) < 102 && Math.abs(z) < 72).flatMap(({ style, ...row }) => twins(row))],
    walls: wallsAt(false, [-45, 25.5, -38, 26.2], [59, 31.5, 64, 31.5], [68, 31.5, 73, 31.5]), // by the market and before the chapel
    props: [
      ...BARRELS.flatMap(([a, f], i) => [[0, 0], [0.68, 0.1], [0.25, 0.64], [-0.5, 0.52], [1.02, 0.72]].slice(0, 3 + (i % 3)).flatMap(([da, df]) => twins({ ...spot(a + da, f + df), turn: i, kind: 'barrel' as const }))),
      ...STALLS.flatMap(([a, f, turn]) => twins({ ...spot(a, f), turn: ALONG_THE_MIDDLE + turn, kind: 'stall' as const })),
      ...twins({ ...spot(11.6, 3), turn: ALONG_THE_MIDDLE, kind: 'fountain' as const }), ...twins({ ...spot(43, 14.6), turn: ALONG_THE_MIDDLE, kind: 'fountain' as const }), ...twins({ ...spot(0, 41), turn: ALONG_THE_MIDDLE, kind: 'obelisk' as const }),
      ...([[-31, 12.2, 1.2, 'loadedCart'], [50, 17.5, 0.5, 'cart'], [-48, 41.5, 2.2, 'cart'], [33, 50, 0.1, 'loadedCart'], [-68.5, 24, 0.7, 'cart']] as const).flatMap(([a, f, turn, kind]) => twins({ ...spot(a, f), turn, kind })),
    ],
  };
})();
export const MAPS: Record<Exclude<MapId, 'random'>, MapSpec> = {
  desert: {
    ...plain, name: 'The pyramids', about: 'Open sand between two pyramids, with dunes, mud-brick villages and a grove of palms', clearing: oval(210, 160), desert: true, seed: 1798, treeSpacing: 2.6, relief: 0.9,
    hills: [...twins({ ...spot(7, 25), radius: 12, height: 5, stretch: 2.3, turn: ALONG_THE_MIDDLE + 0.25 }), ...twins({ ...spot(-24, -9), radius: 9, height: 3.2, stretch: 1.8, turn: ALONG_THE_MIDDLE - 0.4 })],
    copses: [oval(8, 6.5), ...twins(oval(5, 4, spot(-40, 25)))],
    buildings: ([[46, 0, 10, 10, 0.12, 'pyramid'], [-25, 17, 3.6, 2.6, 0.05, 'house'], [-33, 14, 3, 2.6, -0.12, 'house'], [-28, 25, 4, 2.8, 0.2, 'house'], [-19, 25, 2.8, 2.4, -0.05, 'house']] as const).flatMap(([across, forward, halfWidth, halfDepth, crooked, kind], i) => twins({ ...spot(across, forward), halfWidth, halfDepth, turn: ALONG_THE_MIDDLE + crooked, kind, look: i * 3 })).map((b, i): Building => ({ ...b, look: b.look + i })),
    walls: wallsAt(false, [-36, 8.5, -28, 9], [-24, 9.5, -16, 11], [-14, 16, -14, 24]),
    roads: roads([-10, 0], [-12, 13], [-22, 21], [-12, 38], [0, 60], [0, 100]),
  },
  // Three open fields, with nothing on them at all. Only the folds of the land hide anyone.
  plains: {
    ...plain, name: 'The great plains', about: 'Grass as far as you can see. Long, low hills are the only place to hide', clearing: oval(210, 160), seed: 1811, relief: 1.2,
    hills: [...twins({ ...spot(4, 25), radius: 13, height: 4.2, stretch: 2.1, turn: ALONG_THE_MIDDLE + 0.12 }), ...twins({ ...spot(-45, 9), radius: 15, height: 5 }), ...twins({ ...spot(43, 27), radius: 13, height: 3.6, stretch: 1.5, turn: ALONG_THE_MIDDLE - 0.5 })],
  },
  dunes: {
    ...plain, name: 'The dunes', about: 'Nothing but sand. High dunes, one after the other, with an army behind any of them', clearing: oval(210, 160), desert: true, seed: 1799, relief: 1.3,
    hills: ([[0, 0, 9, 3.4, 2.4, 0.5], [-28, 11, 10, 5.4, 2, 0.25], [24, 16, 11, 6.2, 2.1, -0.2], [-6, 31, 10, 4.6, 2.5, 0.15], [-47, 24, 10, 4.4, 1.7, 0.6], [51, 3, 10, 5, 1.8, 0.35], [38, 38, 9, 3.8, 1.8, -0.35]] as const)
      .flatMap(([across, forward, radius, height, stretch, crooked], i) => { const dune = { ...spot(across, forward), radius, height, stretch, turn: ALONG_THE_MIDDLE + crooked }; return i ? twins(dune) : [dune]; }),
  },
  snowfields: {
    ...plain, name: 'The snowfields', about: 'Nothing but snow. In a blizzard, nobody sees who is coming', clearing: oval(210, 160), snowy: true, seed: 1814, relief: 1.1,
    hills: [...twins({ ...spot(16, 22), radius: 14, height: 4.4, stretch: 1.8, turn: ALONG_THE_MIDDLE - 0.25 }), ...twins({ ...spot(-20, 36), radius: 12, height: 3.6, stretch: 1.6, turn: ALONG_THE_MIDDLE + 0.3 }), ...twins({ ...spot(48, 8), radius: 14, height: 4.8 })],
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
  city: { ...plain, ...city, name: 'The city', about: 'Nothing but streets and houses: a crooked old town, a grand new one, and squares to fight over', clearing: oval(210, 160), seed: 1806, relief: 0.35 },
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

/** How often a random battlefield is bare land, which is then grass, sand or snow, each as often. */
const BARE = 0.5;
/** Makes up bare land: pairs of hills, or more and longer ones if they are dunes. */
function generateBare(seed: number, random: () => number): MapSpec {
  const between = (low: number, high: number) => low + random() * (high - low), kind = Math.floor(random() * 3), desert = kind === 1, hills: Hill[] = [], wind = between(-0.4, 0.4);
  for (let tries = 0, pairs = desert ? 6 : 4; tries < 200 && hills.length < pairs * 2; tries++) {
    const at = spot(between(-62, 62), between(4, 44)), radius = desert ? between(9, 11) : between(12, 15), stretch = desert ? between(1.7, 2.5) : between(1, 2.1), apart = radius * (desert ? 1.9 : 2.1);
    if (Math.abs(at.x) > MAP_EDGE.x || Math.abs(at.z) > MAP_EDGE.z || Math.hypot(at.x, at.z) * 2 < apart || hills.some((h) => distance(h, at) < apart)) continue;
    hills.push(...twins({ ...at, radius, stretch, height: desert ? between(3.8, 6.2) : between(3.4, 5.2), turn: ALONG_THE_MIDDLE + wind + between(-0.25, 0.25) }));
  }
  return { ...plain, ...RANDOM_MAP, clearing: oval(210, 160), snowy: kind === 2, desert, seed, relief: desert ? 1.3 : 1.15, hills };
}
const MAP_EDGE = { x: 78, z: 50 }; // how far out the middle of a hill may be
/** Makes up a battlefield. The same seed always gives the same one. */
export function generate(seed: number): MapSpec {
  const random = randomFrom(seed), between = (low: number, high: number) => low + random() * (high - low), chance = (p: number) => random() < p;
  if (chance(BARE)) return generateBare(seed, random);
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
