// The year, without anything that is drawn: the page asks for it before the
// first picture (see opening.ts).
// The fall of a boss ends a season. The seed says in which one a run begins, so
// a quarter of the runs begin in each. Everyone who has the same game finds the
// same season.
export const seasonNames = ["spring", "summer", "autumn", "winter"] as const;
export type SeasonName = typeof seasonNames[number];
export const wavesPerSeason = 5;
export function seasonOf(seed: number, wave: number, bossFallen = false): SeasonName {
  let h = Math.imul(seed ^ 0x5ea50, 0x9e3779b1);
  h = Math.imul(h ^ h >>> 15, 0x85ebca6b);
  const first = (h ^ h >>> 13) >>> 30;
  return seasonNames[(first + Math.floor((wave - 1 + Number(bossFallen)) / wavesPerSeason)) % seasonNames.length];
}
