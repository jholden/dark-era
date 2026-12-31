// The time of day and weather of every battlefield.
import type { MapId, MapSpec } from './battlefields';

export interface Light {
  sun: number; sunlight: number; from: [number, number, number]; // where the sun stands, seen from the middle of the view
  sky: number; bounce: number; daylight: number; // light from above, and what the ground throws back
  mist: number; // also the color of everything far away
  clouds: { cover: number; shade: number }; // how much of the ground they darken, and how much light gets through
  lamps?: boolean; // lit windows
}
const FAIR = { cover: 0.54, shade: 0.66 };
const LIGHTS: Record<Exclude<MapId, 'random'>, Light> = {
  forest: { sun: 0xffc684, sunlight: 4, from: [-62, 40, 22], sky: 0xc3d3ee, bounce: 0x5f5230, daylight: 0.95, mist: 0xaea588, clouds: FAIR }, // golden morning
  snow: { sun: 0xe8efff, sunlight: 2.3, from: [-44, 46, -28], sky: 0xa3c0f4, bounce: 0x7b8fb2, daylight: 1.1, mist: 0xadbccf, clouds: FAIR }, // pale and cold
  lake: { sun: 0xffa27c, sunlight: 3.3, from: [-68, 27, -20], sky: 0xc2a8dc, bounce: 0x877c9c, daylight: 1, mist: 0xc9a5ab, clouds: FAIR }, // sunset on the ice
  river: { sun: 0xfff2da, sunlight: 3.7, from: [-30, 76, 24], sky: 0xbddaff, bounce: 0x5f6238, daylight: 1.15, mist: 0x9db0aa, clouds: FAIR }, // midday
  ridge: { sun: 0xeee2c4, sunlight: 3, from: [-60, 42, 20], sky: 0x8a9fbc, bounce: 0x41443a, daylight: 0.85, mist: 0x737f87, clouds: { cover: 0.66, shade: 0.4 } }, // sun breaking through a storm
  village: { sun: 0xff9c58, sunlight: 3.4, from: [-68, 27, 30], sky: 0x8fa3dc, bounce: 0x4f3f30, daylight: 0.85, mist: 0xa98c78, clouds: FAIR, lamps: true }, // warm evening
  redoubt: { sun: 0xffd9a0, sunlight: 3.8, from: [-60, 46, 26], sky: 0xb9cbe6, bounce: 0x5d5232, daylight: 1, mist: 0xa79f8a, clouds: { cover: 0.58, shade: 0.58 } }, // late summer, hazy
  causeway: { sun: 0xf3ecc8, sunlight: 3, from: [-52, 44, -18], sky: 0xb4c8cc, bounce: 0x56603f, daylight: 1.1, mist: 0x9fada2, clouds: { cover: 0.6, shade: 0.62 } }, // damp and misty
  pass: { sun: 0xfff0d2, sunlight: 4, from: [-46, 62, 34], sky: 0xa9ccff, bounce: 0x6b5c3c, daylight: 1.05, mist: 0x9aabb8, clouds: FAIR }, // clear mountain air
  stronghold: { sun: 0xffe3b4, sunlight: 3.4, from: [-54, 50, 24], sky: 0xadc0d8, bounce: 0x565a38, daylight: 1, mist: 0x98a096, clouds: { cover: 0.62, shade: 0.55 } }, // the morning after rain
  siege: { sun: 0xffc98e, sunlight: 3.7, from: [-64, 40, 26], sky: 0xb4c4e4, bounce: 0x5f5236, daylight: 1, mist: 0xaea18a, clouds: { cover: 0.58, shade: 0.58 }, lamps: true }, // late afternoon, smoke in the air
  fort: { sun: 0xffd8a8, sunlight: 3.9, from: [-58, 44, 34], sky: 0xa8c6f2, bounce: 0x655a42, daylight: 1.02, mist: 0xa3acb4, clouds: { cover: 0.56, shade: 0.6 }, lamps: true }, // late light on the rock
  bridgehead: { sun: 0xffb978, sunlight: 3.6, from: [-66, 34, 24], sky: 0xb0bfe2, bounce: 0x5a5034, daylight: 0.98, mist: 0xb0a48e, clouds: FAIR, lamps: true }, // early morning on the river
  trail: { sun: 0xffd2b4, sunlight: 2.9, from: [-58, 34, 30], sky: 0xa0b6ea, bounce: 0x7a86a4, daylight: 1.05, mist: 0xb4b9c9, clouds: { cover: 0.58, shade: 0.68 } }, // a low winter sun on the mountain
  desert: { sun: 0xffdca8, sunlight: 3.1, from: [-52, 58, 26], sky: 0xb4cdf0, bounce: 0x8f7044, daylight: 1.05, mist: 0xd2b88c, clouds: { cover: 0.36, shade: 0.8 } }, // hot, with dust in the air
  swamp: { sun: 0xe6e2b4, sunlight: 2.7, from: [-54, 42, -22], sky: 0xa2b8b4, bounce: 0x4d573a, daylight: 1, mist: 0x8d9c8c, clouds: { cover: 0.64, shade: 0.55 } }, // gray and damp
  retreat: { sun: 0xdfe8ff, sunlight: 2, from: [-60, 34, -26], sky: 0x9db7e6, bounce: 0x74859f, daylight: 1.1, mist: 0xa5b3c4, clouds: { cover: 0.62, shade: 0.7 } }, // bitter cold
};

/** Moonlight, from wherever the sun would stand. */
const moonlit = (day: Light, snowy: boolean): Light => ({ ...day, sun: 0xa9c2ff, sunlight: 0.26, sky: 0x46597f, bounce: snowy ? 0x1c2434 : 0x0c0f14, daylight: snowy ? 0.15 : 0.12, mist: 0x04060b, lamps: true });

/** Random maps borrow the light of one that has the same weather. */
export function lightOf(id: MapId, spec: MapSpec, night = false): Light {
  if (night) return moonlit(lightOf(id, spec), spec.snowy);
  if (id !== 'random') return LIGHTS[id];
  const like = spec.snowy ? (['snow', 'lake'] as const) : (['forest', 'river', 'ridge', 'village'] as const);
  return LIGHTS[like[spec.seed % like.length]];
}
