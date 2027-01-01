import { wayBack, type Kept, type Run, type RunKind } from "../../src/ux/kept";
import { look, pressable, type Way } from "../../src/ux/look";
import { addressOf, aimOf, asleep, callOf, codeOf, open, pair, step, whoOf, type Address, type Can, type Company, type Deed, type Happening, type Refusal, type Sent, type Ux } from "../../src/ux/machine";

// Everything outside the state machine, for the checks beside this file: the
// room server, a partner, bad lines, reloads and closed tabs. The machine
// itself is the one that the game runs on. Nothing of it is repeated here.

// ---- The rooms, as the server keeps them
export interface Room {
  readonly run: "waiting" | "fighting" | "fallen";
  // The server keeps a place here for this player's browser.
  readonly mine: boolean;
  readonly ready: boolean;
  readonly mate: "none" | "here" | "away";
  readonly mateReady: boolean;
}
export interface World {
  // The page, and what its browser remembers.
  readonly ux: Ux;
  readonly kept: Kept;
  // A friend's invite leads to HORSE. RAVEN is for the rooms that this player
  // opens or finds.
  readonly HORSE?: Room;
  readonly RAVEN?: Room;
  // The page's line: not there, a place was given, or the room's game is here.
  readonly line: "none" | "seated" | "there";
  // The room whose run this browser has a copy of.
  readonly copy?: string;
  // The kept run that was just put on the screen. It may still turn out to be spoiled.
  readonly stands?: RunKind;
  // The first promise that a step has broken.
  readonly broken: string;
}

const alone = (): Room => ({ run: "waiting", mine: true, ready: false, mate: "none", mateReady: false });
const friends = (): Room => ({ run: "waiting", mine: false, ready: false, mate: "here", mateReady: false });
const halfway = (): Run => ({ whole: true, wave: 3, kills: 9 });
// A page looks at its address anew each time it opens. The title leads straight
// to a scene in it, unless that is a mere study.
const openAt = (can: Can, address: Address): Ux => open({ ...can, begins: address.scene === "chimera" ? address.scene : undefined }, address);
export const opened = (can: Can, address: Address): World => ({
  ux: openAt(can, address), kept: { solo: undefined, pair: undefined, seat: undefined }, HORSE: address.invite ? friends() : undefined, RAVEN: undefined,
  line: "none", copy: undefined, stands: undefined, broken: "",
});

const roomAt = (w: World, code: string | undefined): Room | undefined => code === "HORSE" ? w.HORSE : code === "RAVEN" ? w.RAVEN : undefined;
function put(w: World, code: string, room: Room | undefined): World {
  switch (code) {
    case "HORSE": return { ...w, HORSE: room };
    case "RAVEN": return { ...w, RAVEN: room };
    default: return w;
  }
}
// The room that the page calls or is in, and the one that it hears.
const nameOf = (ux: Ux): string | undefined => { const call = callOf(ux); return call && codeOf(call); };
export const mine = (w: World): Room | undefined => w.line === "none" ? undefined : roomAt(w, nameOf(w.ux));
const change = (w: World, what: Partial<Room>): World => {
  const code = nameOf(w.ux), room = roomAt(w, code);
  return code && room ? put(w, code, { ...room, ...what }) : w;
};

// ---- Telling the machine, and carrying out what it wants
export function tell(w: World, now: Happening): World {
  const next = step(w.ux, now, w.kept), lost = wayBack(w.kept) && wayBack(next.kept)?.code !== w.kept.seat?.code;
  let told: World = { ...w, ux: next.ux, kept: next.kept, copy: lost ? undefined : w.copy, stands: undefined, broken: w.broken || breach(w, now, next.ux, next.kept, next.does) };
  for (const deed of next.does) told = carry(told, deed, nameOf(w.ux));
  // The page hangs up by itself while nobody looks at it.
  return tidy(told.line !== "none" && asleep(told.ux) ? cut(told) : told);
}
const cut = (w: World): World => ({ ...w, line: "none", ux: step(w.ux, { k: "dropped" }, w.kept).ux });
// A room that nothing leads back to is no concern of this player any more. And
// of a room that the page isn't in, only what they will find on their way back
// matters. The rest can still happen after the server has answered, and before
// the game arrives.
const tidy = (w: World): World => ({ ...w, HORSE: resting(w, "HORSE", w.HORSE), RAVEN: resting(w, "RAVEN", w.RAVEN) });
function resting(w: World, code: string, room: Room | undefined): Room | undefined {
  if (!room || code !== "HORSE" && !mentioned(w, code)) return undefined;
  return nameOf(w.ux) === code ? room : { ...room, ready: false, mateReady: false };
}
function mentioned({ ux, kept: { seat } }: World, code: string): boolean {
  const aim = aimOf(ux);
  return ux.invite === code || !!aim && codeOf(aim) === code || seat?.code === code;
}
function carry(w: World, deed: Deed, code: string | undefined): World {
  switch (deed.k) {
    case "call": return { ...w, line: "none" };
    case "hang up": {
      // A word about leaving gets through only on a line that is up.
      const room = roomAt(w, code), heard = deed.leave && w.line !== "none", gone = { ...w, line: "none" as const };
      return heard && code && room ? put(gone, code, room.run === "waiting" ? vacated(room) : { ...room, ready: false }) : gone;
    }
    case "stand": return { ...w, stands: deed.kind };
    case "ready": return w.line === "there" ? change(w, { ready: deed.on }) : w;
    default: return w;
  }
}
// The player's place is free. Without anybody else the room ends.
const vacated = (room: Room): Room | undefined => room.mate === "here" ? { ...room, mine: false, ready: false, mateReady: false } : undefined;

// ---- What the server does
const refuse = (w: World, why: Refusal): World => tell(w, { k: "refused", why });
const seat = (w: World, code: string, room: Room): World => tell({ ...put(w, code, { ...room, mine: true }), line: "seated" }, { k: "seat", code });
// The server answers the page's call. It may have no room for more games, know
// somebody else who is looking, or find this page older than itself or than
// the partner's.
export function answer(w: World, how: "as usual" | "full" | "with somebody" | "too old"): World {
  const { ux } = w, call = callOf(ux);
  if (!call || w.line !== "none" || asleep(ux) || ux.boot !== "ready") return w;
  const code = codeOf(call), { want } = call, held = roomAt(w, code), brings = !!code && w.copy === code;
  if (how === "too old") return refuse(w, "version");
  // Everyone gets their own place, whatever they ask for.
  if (code && held?.mine) return seat(w, code, held);
  if (code && held && (want !== "find" || brings)) return held.run === "waiting" ? seat(w, code, held) : refuse(w, "full");
  if (want === "code") return refuse(w, "unknown");
  if (how === "full") return refuse(w, "busy");
  // The room is gone. It opens again, and goes on with the run that somebody brings.
  if (code && (want === "link" || brings)) return seat(w, code, { ...alone(), run: brings ? "fighting" : "waiting", mate: brings ? "away" : "none" });
  // There is one more name to go round.
  if (w.RAVEN || mentioned(w, "RAVEN") && code !== "RAVEN") return w;
  return seat(w, "RAVEN", want === "find" && how === "with somebody" ? friends() : alone());
}
// The room's game is on the screen, or back on it.
export const arrive = (w: World): World => w.line === "seated" ? report({ ...w, line: "there" }) : w;
// What the page reads in the room's game.
function report(w: World): World {
  const room = mine(w), code = nameOf(w.ux);
  if (!room || !code || w.line !== "there") return w;
  if (room.run === "waiting") return tell(w, { k: "company", mate: seen(room) });
  const begun = w.ux.place.at === "clearing" ? tell(w, { k: "begun" }) : w, keeps = { ...begun, copy: code };
  return room.run === "fallen" && begun.ux.place.at !== "fallen" ? tell(keeps, { k: "fell", seen: false }) : keeps;
}
function seen({ mate, ready, mateReady }: Room): Company {
  switch (mate) {
    case "none": return { is: "nobody" };
    case "away": return { is: "away", mine: ready };
    case "here": return { is: "here", mine: ready, theirs: mateReady };
  }
}

export const hangs = (w: World): World => w.line === "none" ? w : tidy(cut(w));

// The same place is opened in another tab, which has it from now on.
export const takenOver = (w: World): World => w.line !== "none" ? tell({ ...w, line: "none" }, { k: "elsewhere" }) : w;

// ---- Everybody else
// A partner in the room that the page sits in, or that keeps its place.
export function partner(w: World, does: "comes" | "goes" | "drops" | "is ready" | "isn't ready"): World {
  const code = nameOf(w.ux), room = roomAt(w, code);
  if (!code || !room?.mine) return w;
  switch (does) {
    case "comes": return room.mate !== "here" ? report(change(w, { mate: "here" })) : w;
    case "drops": return room.mate === "here" ? report(change(w, { mate: "away", mateReady: false })) : w;
    case "goes": {
      if (room.mate === "none" || room.run !== "waiting") return w;
      // If the line is down just then, nobody is left.
      // Otherwise whoever stays waits in a new game.
      return w.line === "none" ? put(w, code, undefined) : report(change(w, { mate: "none", ready: false, mateReady: false }));
    }
    case "is ready": return room.mate === "here" && room.run === "waiting" ? report(change(w, { mateReady: true })) : w;
    case "isn't ready": return room.mateReady ? report(change(w, { mateReady: false })) : w;
  }
}
// The friend who sent the invite, while this player isn't there.
export function friend(w: World, does: "gives up" | "sets off with somebody else" | "opens it again"): World {
  const { HORSE: room } = w;
  switch (does) {
    case "gives up": return room && !room.mine ? { ...w, HORSE: undefined } : w;
    case "sets off with somebody else": return room && !room.mine ? { ...w, HORSE: { ...room, run: "fighting" } } : w;
    case "opens it again": return room ? w : { ...w, HORSE: friends() };
  }
}
// Nobody has been on this player's line for too long.
export function forget(w: World, code: "HORSE" | "RAVEN"): World {
  const room = roomAt(w, code);
  if (!room?.mine || w.line !== "none" && nameOf(w.ux) === code) return w;
  if (room.run === "waiting") return put(w, code, vacated(room));
  // In a run both places are kept, until nobody has been there for a while.
  return room.mate === "here" ? w : put(w, code, undefined);
}

// ---- The rules
export function begins(w: World): World {
  const room = mine(w);
  if (!room || room.run !== "waiting" || !room.ready || !room.mateReady || room.mate !== "here") return w;
  return report(change(w, { run: "fighting", ready: false, mateReady: false }));
}
export function falls(w: World, seen: boolean): World {
  const { place, hidden } = w.ux, held = roomAt(w, nameOf(w.ux));
  if (callOf(w.ux)) return !held?.mine || held.run !== "fighting" ? w : w.line === "there" ? tell(change(w, { run: "fallen" }), { k: "fell", seen }) : change(w, { run: "fallen" });
  return !hidden && place.at === "fight" && !place.room && place.menu === "closed" && !place.night ? tell(w, { k: "fell", seen }) : w;
}
// Some time after a fall together, whoever is still there stands in the
// clearing. The partner may have fallen alone while this player was away.
export function gathers(w: World, code: "HORSE" | "RAVEN"): World {
  const room = roomAt(w, code), here = w.line !== "none" && nameOf(w.ux) === code;
  if (!room?.mine || room.run !== "fallen" && (here || room.run !== "fighting" || room.mate !== "here")) return w;
  return report(put(w, code, { ...room, run: "waiting", ready: false, mateReady: false }));
}
// A hidden page draws nothing, so a run on this machine alone stands still.
const still = ({ ux }: World) => ux.hidden && !callOf(ux);
export const settles = (w: World): World => !still(w) && w.ux.place.at === "fallen" && !w.ux.place.over ? tell(w, { k: "settled" }) : w;
export const wakes = (w: World): World => !still(w) && w.ux.place.at === "fight" && !w.ux.place.room && w.ux.place.night ? tell(w, { k: "woke" }) : w;
export const companion = (w: World): World => !still(w) && w.ux.place.at === "clearing" && w.ux.place.sheet.at === "companion" ? tell(w, { k: "begun" }) : w;
// The game is kept every few seconds.
export function keeps(w: World): World {
  const { ux: { place, scene }, kept } = w;
  if (place.at !== "fight" || place.room || place.night) return w;
  return scene === pair ? { ...w, kept: { ...kept, pair: halfway() } } : scene ? w : { ...w, kept: { ...kept, solo: halfway() } };
}

// The game that was kept can't be shown after all. Its checkpoint may be there.
export function spoils(w: World, checkpoint: boolean): World {
  const { stands, kept } = w, run: Run | undefined = checkpoint ? { ...halfway(), whole: false } : undefined;
  return stands ? tell({ ...w, kept: stands === "solo" ? { ...kept, solo: run } : { ...kept, pair: run } }, { k: "spoiled", kind: stands }) : w;
}

// The storage was full, or somebody has cleared it. The server may remember.
export const loses = (w: World): World => w.copy && w.line === "none" ? { ...w, copy: undefined } : w;

// ---- The page and the player
const shown = (w: World) => look(w.ux, w.kept);
// The other scenes, the pages of the encyclopedia, the settings and the sound
// have nothing to do with rooms. They have their turn in the check without a server.
const aside = ({ id }: Way) => id === "sound-toggle" || id === "settings-open";
export const ways = (w: World): readonly Way[] => w.ux.can.online.is === "yes" ? pressable(shown(w), [], []).filter(way => !aside(way)) : pressable(shown(w), [undefined, "jackal"], ["leap", "wheellock"]);
export const press = (w: World, i: number): World => {
  const way = ways(w)[i];
  if (!way || w.ux.hidden) return w;
  // The game takes a moment to say what came of it. Here it is there at once.
  return way.says.k === "reload" ? reload(w) : report(tell(w, way.says));
};
export const escapes = (w: World): World => w.ux.hidden ? w : tell(w, { k: "back" });
export const enters = (w: World, code: string): World => w.ux.hidden ? w : tell(w, { k: "enter", code });
export const loads = (w: World): World => w.ux.boot === "loading" ? tell(tell(w, { k: "loaded" }), { k: "shown" }) : w;
export const reload = (w: World): World => tidy({ ...w, ux: openAt(w.ux.can, addressOf(w.ux)), line: "none", stands: undefined });
// The tab is closed, and later the player opens the game anew.
export const visit = (w: World, address: Address): World => tidy({ ...w, ux: openAt(w.ux.can, address), line: "none", stands: undefined });
export const shares = (w: World, how: Sent): World => {
  const code = nameOf(w.ux), { place } = w.ux, sheet = place.at === "clearing" ? place.sheet : undefined;
  return code && sheet?.at === "room" && sheet.room.who === "friend" && !(sheet.mate.is === "nobody" && sheet.mate.sent) ? tell(w, { k: "sent", code, how }) : w;
};
export const blurs = (w: World): World => tell(w, { k: "blurred" });
// While nobody is called, a page that isn't looked at does the same with a
// server as without.
export const hides = (w: World, on: boolean): World => w.ux.hidden === on || on && w.ux.can.online.is === "yes" && !callOf(w.ux) ? w : tell(w, { k: "hidden", on });

// ---- What every step must keep to
function breach(w: World, now: Happening, ux: Ux, kept: Kept, does: readonly Deed[]): string {
  const own = wayBack(w.kept), back = wayBack(kept), { place } = w.ux, sheet = place.at === "clearing" ? place.sheet : undefined;
  // Nobody can go back to a run that is over: both have fallen, or the server
  // has let others have the place.
  const over = now.k === "company" || now.k === "refused" && now.why === "full" || now.k === "leave" && w.ux.place.at === "fallen" || now.k === "back" && w.ux.place.at === "fallen";
  if (now.k !== "replace") {
    if (w.kept.solo && !kept.solo && now.k !== "fell") return "a run is lost, and nobody asked";
    if (w.kept.pair && !kept.pair && now.k !== "fell") return "a run with the companion is lost, and nobody asked";
    if (own && back?.code !== own.code && !over) return "a run with somebody else is lost, and nobody asked";
  }
  if (now.k === "company" && now.mate.is === "here" && sheet && !(sheet.at === "room" && sheet.mate.is === "here") && !does.some(deed => deed.k === "chime")) return "somebody came, and it didn't chime";
  if (now.k === "back" && w.ux.dialog && w.ux.boot === "ready" && ux.place !== w.ux.place) return "back went further than the dialog";
  if (does.some(deed => deed.k === "call") && ux.scene !== pair) return "a run alone called the server";
  return "";
}

// ---- What must be true of every state
// Nobody is ever left without something to press.
export const somethingToPress = (w: World) => {
  const { ux } = w, { place } = ux;
  return ux.boot !== "ready" || place.at === "fight" && place.menu === "closed" || place.at === "fallen" && !place.over || ways(w).length > 0;
};
// The title is a few presses away, whatever the server does.
const homeward = ({ dialog, place }: Ux): Happening => dialog || place.at === "clearing" || place.at === "fight" && place.menu === "closed" ? { k: "back" }
  : place.at === "fallen" && !place.over ? { k: "settled" } : { k: "leave" };
interface At { readonly ux: Ux; readonly kept: Kept }
const isHome = ({ ux: { place, dialog } }: At) => place.at === "title" && !dialog;
const closer = (at: At): At => isHome(at) ? at : step(at.ux, homeward(at.ux), at.kept);
const twice = (at: At): At => closer(closer(at));
export const homeIsNear = ({ ux, kept }: World) => ux.boot !== "ready" || isHome(twice(twice(twice({ ux, kept }))));
// The title is the ordinary game's, and a second player is one press away. Only
// a study on a test page is for one alone.
export const coopIsOnTheTitle = (w: World) => {
  const { ux: { place, scene, dialog, boot, hidden } } = w;
  if (place.at !== "title" || boot !== "ready") return true;
  return scene !== pair && (!!scene || !!dialog || hidden || ways(w).some(way => way.says.k === "together"));
};
export const nothingOverAFight = ({ ux: { dialog, place } }: World) => !dialog || place.at !== "fight" || place.menu !== "closed";
// A run on this machine waits while nobody looks, and one online never does.
export const nobodyFightsUnseen = ({ ux: { hidden, place }, line }: World) => !hidden || place.at !== "fight" || (place.room ? line === "none" : place.menu !== "closed");
export const roomsAreForTwo = ({ ux }: World) => !aimOf(ux) || ux.scene === pair && ux.can.online.is === "yes";
export const noServerIsCalled = ({ ux }: World) => !aimOf(ux);
// Whoever left a run finds the way back among the choices, and it leads there.
export const theWayBackLeadsThere = ({ ux, kept }: World) => {
  const run = wayBack(kept);
  if (!run || ux.can.online.is === "no" || ux.place.at !== "clearing" || ux.place.sheet.at !== "choose") return true;
  const there = callOf(step({ ...ux, dialog: undefined }, { k: "return" }, kept).ux);
  return !!there && codeOf(there) === run.code && look(ux, kept).sheet!.ways.some(way => way.id === "return");
};
// What the page says is so.
export function honest(w: World): boolean {
  const room = mine(w), { line } = w;
  switch (shown(w).sheet?.is) {
    case "here": return !!room && room.mate === "here" && !room.ready && !room.mateReady;
    case "mine": return !!room && room.mate === "here" && room.ready && !room.mateReady;
    case "theirs": return !!room && room.mate === "here" && !room.ready && room.mateReady;
    case "closing": return !!room && room.mate === "here" && room.ready && room.mateReady;
    case "away": return !!room && room.mate === "away";
    case "inviting": case "sent": case "spelled": case "friend-left": case "finding": case "partner-left": return !!room && room.mate === "none";
    case "calling": return line !== "there";
    // "Two others are there already."
    case "taken": return line === "none";
    default: return true;
  }
}
// "Reload this page" and "Try again" lead to what the player wanted.
export function adviceWorks({ ux, kept }: World): boolean {
  const { place } = ux;
  if (place.at !== "clearing" || place.sheet.at !== "refused") return true;
  const { call, why } = place.sheet, code = codeOf(call);
  if (why === "busy") {
    const again = callOf(step({ ...ux, dialog: undefined }, { k: "retry" }, kept).ux);
    return !!again && codeOf(again) === code && whoOf(again) === whoOf(call);
  }
  // A code that was typed has to be typed again.
  if (why !== "version" || !code || call.want === "code") return true;
  const { ux: next } = step(open(ux.can, addressOf(ux)), { k: "loaded" }, kept), led = callOf(next);
  return !!led && codeOf(led) === code || next.invite === code && next.place.at === "clearing" && next.place.sheet.at === "invited";
}
