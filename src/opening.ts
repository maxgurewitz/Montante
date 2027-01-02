import { edition } from "./edition";
import { nextWorldSeed } from "./worldSeed";
import { seasonOf, type SeasonName } from "./year";

interface Kept { seed?: number; wave?: number; stage?: string; played?: number; edition?: number; season?: SeasonName }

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
  const read = (key: string) => { try { return JSON.parse(shelf!.getItem(key)!) as Kept | null; } catch { return null; } };
  if (!pinned && query.get("play") !== "co-op") {
    // The same choice as in runStore.ts: the run as it was left, unless another
    // edition left it or there is a later checkpoint.
    const save = read("montante-run"), copy = read("montante-run-now");
    const left = copy?.edition === edition && !(save?.seed === copy.seed && save!.played! > copy.played!) ? copy : undefined, seed = (left ?? save)?.seed;
    if (seed !== undefined) {
      const at = save?.seed === seed ? save : undefined;
      return { season: left?.season ?? seasonOf(seed, at?.wave ?? 1, at?.stage === "reward") };
    }
  }
  const seed = nextWorldSeed(pinned);
  return { seed, season: seasonOf(seed, 1) };
}
