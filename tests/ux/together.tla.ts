// Everything around a run for two: the clearing, invites, a partner who comes
// and goes, and the way back. `pnpm verify` runs it twice, as a hidden page goes
// on calling its room on a computer, and is stopped on a phone.
import { adviceWorks, answer, arrive, begins, companion, coopIsOnTheTitle, enters, escapes, falls, forget, friend, gathers, hangs, hides, homeIsNear, honest, loads, loses, nobodyFightsUnseen,
  nothingOverAFight, opened, partner, press, reload, roomsAreForTwo, settles, shares, somethingToPress, takenOver, theWayBackLeadsThere, visit, type World } from "./world";
import type { Address, Can } from "../../src/ux/machine";

type Page = "computer" | "phone";
const page: string = "computer";
const is = (name: Page) => page === name;

const can = (): Can => ({ pick: false, begins: undefined, pinned: false, online: { is: "yes", over: "tcp", link: "", stranger: undefined }, device: is("phone") ? { is: "phone", shares: true } : { is: "computer" } });
type To = "the title" | "the clearing" | "the invite";
const address = (to: To): Address => ({ scene: to === "the title" ? undefined : "co-op", invite: to === "the invite" ? "HORSE" : undefined, entry: undefined });

let w: World = opened(can(), address("the invite"));

// ---- What can happen, in any order
export const playerPresses = (button: 0 | 1 | 2 | 3 | 4 | 5 | 6) => { w = press(w, button); };
export const playerPressesEscape = () => { w = escapes(w); };
export const playerTypes = (code: "HORSE" | "WRONG") => { w = enters(w, code); };
export const playerReloads = () => { w = reload(w); };
export const playerComesBackLater = (to: To) => { w = visit(w, address(to)); };
export const pageIsLoaded = () => { w = loads(w); };
export const pageIsHidden = (hidden: boolean) => { w = hides(w, hidden); };
export const placeIsOpenedElsewhere = () => { w = takenOver(w); };
export const inviteLeavesThePage = (how: "sent" | "spelled") => { w = shares(w, how === "spelled" ? how : is("phone") ? "shared" : "copied"); };
export const browserLosesItsCopy = () => { w = loses(w); };

export const serverAnswers = (how: "as usual" | "full" | "with somebody" | "too old") => { w = answer(w, how); };
export const gameArrives = () => { w = arrive(w); };
export const lineDrops = () => { w = hangs(w); };
export const serverForgets = (room: "HORSE" | "RAVEN") => { w = forget(w, room); };

export const partnerDoes = (what: "comes" | "goes" | "drops" | "is ready" | "isn't ready") => { w = partner(w, what); };
export const friendDoes = (what: "gives up" | "sets off with somebody else" | "opens it again") => { w = friend(w, what); };
export const runBegins = () => { w = begins(w); };
export const bothFall = () => { w = falls(w, true); };
export const fallIsOver = () => { w = settles(w); };
export const bothGather = (room: "HORSE" | "RAVEN") => { w = gathers(w, room); };
export const companionArrives = () => { w = companion(w); };

// ---- What must always be true
export const noStepBreaksAPromise = () => w.broken === "";
export const thereIsSomethingToPress = () => somethingToPress(w);
export const theTitleIsNear = () => homeIsNear(w);
export const coopIsThere = () => coopIsOnTheTitle(w);
export const noDialogLiesOverAFight = () => nothingOverAFight(w);
export const nobodyIsHitUnseen = () => nobodyFightsUnseen(w);
export const roomsAreOnlyForTwo = () => roomsAreForTwo(w);
export const theWayBackIsOffered = () => theWayBackLeadsThere(w);
export const thePageIsHonest = () => honest(w);
export const theAdviceWorks = () => adviceWorks(w);
