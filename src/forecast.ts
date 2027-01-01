import { seasonOf, type SeasonName } from "./season";
import { isBossWave, waveHour } from "./waves";

// Weather comes about once in a season. The seed says what comes, in which wave
// and when, so everyone who has the same game sees the same sky.
export const weatherNames = ["shower", "storm", "fog", "wind", "squall"] as const;
export type WeatherName = typeof weatherNames[number];
const anyHour = [0, 24] as const;
// How likely each is in its season, and the hours at which its wave may begin.
// A sun shower needs the sun, and fog the cool of the morning.
export const climate: Record<WeatherName, { season: SeasonName; chance: number; hours: readonly [number, number] }> = {
  shower: { season: "spring", chance: .7, hours: [5.5, 16] },
  storm: { season: "summer", chance: .5, hours: anyHour },
  fog: { season: "autumn", chance: .4, hours: [5.5, 10.6] },
  wind: { season: "autumn", chance: .6, hours: anyHour },
  squall: { season: "winter", chance: .4, hours: anyHour },
};
// The seconds into the wave at which the first of it can be seen.
export const soonest = 10, latest = 20;

// From 0 up to 1, always the same for these three.
function chanceOf(seed: number, year: number, salt: number) {
  let h = Math.imul(seed ^ 0x3c6ef372, 0x9e3779b1) + Math.imul(year + 1, 0xc2b2ae35) + Math.imul(salt + 1, 0x27d4eb2f) | 0;
  h = Math.imul(h ^ h >>> 15, 0x85ebca6b);
  h = Math.imul(h ^ h >>> 13, 0xc2b2ae35);
  return ((h ^ h >>> 16) >>> 0) / 4294967296;
}

export interface Forecast { kind: WeatherName; after: number }
// What comes in this wave, if anything. The first wave shows the land as it is,
// and nothing disturbs a boss. Two kinds in one season have a clear wave
// between them.
export function forecast(seed: number, wave: number): Forecast | undefined {
  if (wave < 2 || isBossWave(wave)) return;
  const part = Math.floor((wave - 1) / 5), season = seasonOf(seed, wave), taken: { at: number; kind: WeatherName; after: number }[] = [];
  for (const [i, kind] of weatherNames.entries()) {
    const { season: own, chance, hours: [from, until] } = climate[kind], roll = (salt: number) => chanceOf(seed, part, 3 * i + salt);
    if (own !== season || roll(0) >= chance) continue;
    const free = [1, 2, 3, 4].map(n => 5 * part + n).filter(at => {
      const hour = waveHour(at) % 24;
      return at > 1 && hour >= from && hour <= until && taken.every(other => Math.abs(other.at - at) > 1);
    });
    if (free.length) taken.push({ kind, at: free[Math.floor(roll(1) * free.length)], after: soonest + (latest - soonest) * roll(2) });
  }
  const found = taken.find(({ at }) => at === wave);
  return found && { kind: found.kind, after: found.after };
}
