// Everything around a run for two: the clearing, invites, a partner who comes
// and goes, and the way back. `pnpm verify` runs it once for each of the worlds
// below, as all of them at once would take days.
import { adviceWorks, answer, arrive, companion, enters, escapes, falls, forget, friend, hangs, hides, homeIsNear, honest, loads, loses, nobodyFightsUnseen,
  nothingOverAFight, opened, partner, press, reload, roomsAreForTwo, rules, runsAreKept, settles, shares, slow, somethingToPress, takenOver, theWayBackIsShown, visit, type World } from "./world";
import type { Address, Can } from "../../src/ux/machine";

// "invited" and "phone": a friend's invite, on a computer and on a phone.
// "hosting": this player opens or finds rooms of their own, one after another.
// "places": both at once, so that they can hold a place here and a run there.
// To keep that small enough, it leaves out what the others have looked into.
type Which = "invited" | "phone" | "hosting" | "places";
const which: Which = "invited";
const is = (name: Which) => which === name;

const can = (): Can => ({ pick: true, online: true, trouble: undefined, stranger: undefined, begins: "co-op", udp: false, touch: is("phone"), shares: false, pinned: false });
type To = "the clearing" | "the invite";
const address = (to: To): Address => ({ scene: "co-op", invite: to === "the invite" && !is("hosting") ? "HORSE" : undefined, entry: undefined });

let w: World = opened(can(), address("the invite"), is("hosting") || is("places") ? 1 : 0, is("places"));

// ---- What can happen, in any order
export const playerPresses = (button: 0 | 1 | 2 | 3 | 4 | 5 | 6) => { w = press(w, button); };
export const playerPressesEscape = () => { w = escapes(w); };
export const playerTypes = (code: "HORSE" | "WRONG") => { w = enters(w, code); };
export const playerReloads = () => { w = reload(w); };
export const playerComesBackLater = (to: To) => { w = visit(w, address(to)); };
export const pageIsLoaded = () => { w = loads(w); };
export const pageIsHidden = (hidden: boolean) => { if (!is("places")) w = hides(w, hidden); };
export const placeIsOpenedElsewhere = () => { w = takenOver(w); };
export const inviteLeavesThePage = (how: "copied" | "nowhere") => { if (!is("places")) w = shares(w, how); };
export const browserLosesItsCopy = () => { if (!is("places")) w = loses(w); };

export const serverAnswers = (how: "as usual" | "full" | "with somebody" | "too old") => { w = answer(w, how); };
export const gameArrives = () => { w = arrive(w); };
export const lineDrops = () => { w = hangs(w); };
export const nobodyAnswers = () => { if (!is("places")) w = slow(w, "unreachable"); };
export const serverForgets = (room: "HORSE" | "RAVEN") => { w = forget(w, room); };

export const partnerDoes = (what: "comes" | "goes" | "is ready") => { w = partner(w, what); };
export const partnerAlso = (what: "drops" | "asks") => { if (!is("places")) w = partner(w, what); };
export const friendSetsOffWithSomebodyElse = () => { w = friend(w, "sets off with somebody else"); };
export const friendGivesUp = () => { if (!is("places")) w = friend(w, "gives up"); };
export const runBegins = () => { w = rules(w); };
export const bothFall = () => { w = falls(w, true); };
export const fallIsOver = () => { w = settles(w); };
export const companionArrives = () => { w = companion(w); };

// ---- What must always be true
export const noStepBreaksAPromise = () => w.broken === "";
export const thereIsSomethingToPress = () => somethingToPress(w);
export const theTitleIsNear = () => homeIsNear(w);
export const noDialogLiesOverAFight = () => nothingOverAFight(w);
export const nobodyIsHitUnseen = () => nobodyFightsUnseen(w);
export const roomsAreOnlyForTwo = () => roomsAreForTwo(w);
export const runsAreNeverLost = () => runsAreKept(w);
export const theWayBackIsOffered = () => theWayBackIsShown(w);
export const thePageIsHonest = () => honest(w);
export const theAdviceWorks = () => adviceWorks(w);
