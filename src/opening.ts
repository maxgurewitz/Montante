import { nextWorldSeed } from "./worldSeed";
import { seasonOf } from "./year";

// What the title will show decides which picture it comes into focus from, so the
// page has to know before it shows anything. The build writes this into the head
// of index.html (see "opening" in vite.config.ts), and it must stay short.
//
//   head of the page   here      draws the seed  ──►  <html data-season data-seed>
//   its first picture  style.css the blurred land of that season
//   the game           main.ts   takes the seed, or the run that waits
//
// A friend's land is only known once the room has answered, and the fixtures have
// their own. Both begin with a picture that is of no season.
export function opening(search: string, shelf: Pick<Storage, "getItem"> | undefined) {
  const query = new URLSearchParams(search), pinned = query.get("seed");
  if (["join", "fixture", "boss"].some(key => query.has(key))) return {};
  const read = (key: string) => { try { return JSON.parse(shelf!.getItem(key)!) as { seed?: number; wave?: number; stage?: string } | null; } catch { return null; } };
  // The same runs as in runStore.ts. Should one turn out to be spoiled, the game
  // puts the season right as it lays the land.
  const save = read("montante-run"), waits = pinned || query.get("play") === "co-op" ? undefined : read("montante-run-now")?.seed ?? save?.seed;
  if (waits !== undefined) {
    const at = save?.seed === waits ? save : undefined;
    return { season: seasonOf(waits, at?.wave ?? 1, at?.stage === "reward") };
  }
  const seed = nextWorldSeed(pinned);
  return { seed, season: seasonOf(seed, 1) };
}
