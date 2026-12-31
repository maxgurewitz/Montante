// Everything around the game for somebody who plays alone, or beside the AI
// companion. `pnpm verify` runs it once for each of these pages.
import { blurs, companion, escapes, falls, hides, homeIsNear, keeps, loads, noServerIsCalled, nobodyFightsUnseen, nothingOverAFight, opened, press, reload, settles,
  somethingToPress, spoils, visit, wakes, type World } from "./world";
import type { Address, Can } from "../../src/ux/machine";

// "studies": a test page without a server. "game": the page that everybody
// plays on. "land": a page whose address asks for certain land.
type Page = "studies" | "game" | "land";
const page: string = "studies";
const is = (name: Page) => page === name;

const can = (): Can => ({ pick: !is("game"), begins: undefined, pinned: is("land"), online: { is: "no", why: "serverless" }, device: { is: "computer" } });
// Only a test page opens on the clearing. The others have the Chimera.
type To = "the game" | "a scene" | "an entry";
const address = (to: To): Address => ({ scene: to === "a scene" ? is("game") ? "chimera" : "co-op" : undefined, invite: undefined, entry: to === "an entry" ? "leap" : undefined });

let w: World = opened(can(), address("the game"));

// ---- What can happen, in any order
export const playerPresses = (button: 0 | 1 | 2 | 3 | 4 | 5 | 6 | 7) => { w = press(w, button); };
export const playerPressesEscape = () => { w = escapes(w); };
export const playerReloads = () => { w = reload(w); };
export const playerComesBackLater = (to: To) => { w = visit(w, address(to)); };
export const pageIsLoaded = () => { w = loads(w); };
export const pageIsHidden = (hidden: boolean) => { w = hides(w, hidden); };
export const pageLosesFocus = () => { w = blurs(w); };
export const gameIsKept = () => { w = keeps(w); };
export const keptGameIsSpoiled = (checkpoint: boolean) => { w = spoils(w, checkpoint); };
export const fighterFalls = (seen: boolean) => { w = falls(w, seen); };
export const fallIsOver = () => { w = settles(w); };
export const nightIsOver = () => { w = wakes(w); };
export const companionArrives = () => { w = companion(w); };

// ---- What must always be true
export const noStepBreaksAPromise = () => w.broken === "";
export const thereIsSomethingToPress = () => somethingToPress(w);
export const theTitleIsNear = () => homeIsNear(w);
export const noDialogLiesOverAFight = () => nothingOverAFight(w);
export const nobodyIsHitUnseen = () => nobodyFightsUnseen(w);
export const noServerIsNeeded = () => noServerIsCalled(w);
