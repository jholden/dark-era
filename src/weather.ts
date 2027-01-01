// Rain on green maps, blizzards on snowy ones and sandstorms in the desert. They roll in and pass while the battle goes on.

/** What the host asks for. A surprise can be anything, at any time. */
export const FORECASTS = ['surprise', 'clear', 'stormy'] as const;
export type Forecast = (typeof FORECASTS)[number];
/** When it starts and stops, in seconds of battle. */
export interface Weather { from: number; until: number }
export const CLEAR: Weather = { from: Infinity, until: Infinity };
const GATHERS = 14; // seconds to reach full strength, and to pass
/** How often a surprise is a storm, and how often that has begun before the battle does. */
const SURPRISE = { storm: 0.6, already: 0.3 };

export function forecastWeather(forecast: Forecast, random: () => number): Weather {
  if (forecast === 'stormy') return { from: -GATHERS, until: Infinity };
  if (forecast === 'clear' || random() > SURPRISE.storm) return CLEAR;
  const from = random() < SURPRISE.already ? -GATHERS : 20 + random() * 100;
  return { from, until: from + 80 + random() * 120 };
}

/** From 0 for a clear sky to 1 in the thick of it. */
export function stormAt({ from, until }: Weather, time: number): number {
  return Math.max(0, Math.min(1, (time - from) / GATHERS, (until - time) / GATHERS));
}

/** What a storm at full strength does to a battle. */
export const STORM = {
  rain: { misfire: 0.15, sight: 0.25, foot: 0.08, horse: 0.15, gun: 0.25 },
  snow: { misfire: 0.06, sight: 0.6, foot: 0.12, horse: 0.12, gun: 0.2 },
  sand: { misfire: 0.08, sight: 0.42, foot: 0.08, horse: 0.1, gun: 0.16 },
};
export const stormKind = ({ snowy, desert }: { snowy: boolean; desert?: boolean }): keyof typeof STORM => (snowy ? 'snow' : desert ? 'sand' : 'rain');
/** How far men see at night: in the `dark`, by the light of a `torch` they carry themselves, or when what they look at is `lit` by one. Snow helps a little. */
export type NightEyes = 'dark' | 'torch' | 'lit';
const NIGHT_SIGHT = { rain: { dark: 0.16, torch: 0.34, lit: 0.42 }, snow: { dark: 0.22, torch: 0.4, lit: 0.48 }, sand: { dark: 0.2, torch: 0.36, lit: 0.44 } };
const BLINDEST = 0.11; // even a blizzard at night leaves them this much
/** Share of the usual distance that men can see. */
export const clarity = (kind: keyof typeof STORM, storm: number, night?: NightEyes) => Math.max(BLINDEST, (1 - STORM[kind].sight * storm) * (night ? NIGHT_SIGHT[kind][night] : 1));
