import { wayBack, type Kept, type Run, type RunKind, type Ticket } from "../../src/ux/kept";
import { look, pressable, type Way } from "../../src/ux/look";
import { addressOf, asleep, open, pair, step, type Address, type Can, type Deed, type Happening, type Refusal, type Ux } from "../../src/ux/machine";

// Everything outside the state machine, for the checks beside this file: the
// room server, a partner, bad lines, reloads and closed tabs. The machine
// itself is the one that the game runs on. Nothing of it is repeated here.

// ---- The rooms, as the server keeps them
export interface Room {
  readonly run: "waiting" | "fighting" | "fallen";
  // This player's place, for as long as the server keeps it.
  readonly token?: string;
  readonly seat: 0 | 1;
  readonly ready: boolean;
  readonly asks: boolean;
  readonly mate: "none" | "here" | "away";
  readonly mateReady: boolean;
  readonly mateAsks: boolean;
  // Another run has begun there since the page last heard of it.
  readonly anew: boolean;
  // How this player came by it, to tell whether the page is honest about it.
  readonly came: "invited" | "found" | "joined";
}
export interface World {
  // The page, and what its browser remembers.
  readonly ux: Ux;
  readonly kept: Kept;
  // A friend's invite leads to HORSE. RAVEN is for the rooms that this player
  // opens or finds.
  readonly HORSE?: Room;
  readonly RAVEN?: Room;
  // How many rooms besides the friend's this check has names for.
  readonly names: 0 | 1;
  // Only what has to do with places in rooms.
  readonly brief: boolean;
  // The page's line: not there, a place was given, or the room's game is here.
  readonly line: "none" | "seated" | "there";
  // The room whose game this browser has a copy of.
  readonly copy?: string;
  // The last run for two that this player was in, and never gave up.
  readonly owed?: string;
  // A clearing of this player's own that somebody else in it has kept going. It
  // is that friend's from now on.
  readonly passed?: string;
  // The kept run that was just put on the screen. It may still turn out to be spoiled.
  readonly stands?: RunKind;
  // The first promise that a step has broken.
  readonly broken: string;
}

const friends = (): Room => ({ run: "waiting", token: undefined, seat: 1, ready: false, asks: false, mate: "here", mateReady: false, mateAsks: false, anew: false, came: "joined" });
const nothing = (): Kept => ({ solo: undefined, pair: undefined, tab: undefined, last: undefined, parted: undefined });
const halfway = (): Run => ({ whole: true, wave: 3, kills: 9 });
export const opened = (can: Can, address: Address, names: World["names"] = 0, brief = false): World => ({
  ux: open(can, address), kept: nothing(), HORSE: address.invite ? friends() : undefined, RAVEN: undefined, names, brief,
  line: "none", copy: undefined, owed: undefined, passed: undefined, stands: undefined, broken: "",
});

const roomAt = (w: World, code: string | undefined): Room | undefined => code === "HORSE" ? w.HORSE : code === "RAVEN" ? w.RAVEN : undefined;
function put(w: World, code: string, room: Room | undefined): World {
  switch (code) {
    case "HORSE": return { ...w, HORSE: room };
    case "RAVEN": return { ...w, RAVEN: room };
    default: return w;
  }
}
// The room that the page is in, if the server agrees.
export function mine(w: World): Room | undefined {
  const { room } = w.ux, held = roomAt(w, room?.code);
  return room?.token && held?.token === room.token ? held : undefined;
}
const change = (w: World, what: Partial<Room>): World => {
  const room = mine(w);
  return room ? put(w, w.ux.room?.code ?? "", { ...room, ...what }) : w;
};

// ---- Telling the machine, and carrying out what it wants
export function tell(w: World, now: Happening): World {
  const next = step(w.ux, now, w.kept);
  let told: World = { ...w, ux: next.ux, kept: next.kept, stands: undefined, broken: w.broken || breach(w, now, next.ux, next.kept, next.does) };
  for (const deed of next.does) told = carry(told, deed, w.ux.room);
  // The page hangs up by itself while nobody looks at it.
  if (told.line === "none" || !asleep(told.ux)) return tidy(told);
  return tidy({ ...told, line: "none", ux: step(told.ux, { k: "line", is: "calling" }, told.kept).ux });
}
// A room that this player opened or found is no concern of theirs once nothing
// leads back to it. And of a room that the page isn't in, only what they will
// find on their way back matters. Whatever else may have changed there can still
// happen after the server has answered, and before the game arrives.
const tidy = (w: World): World => ({ ...w, HORSE: resting(w, "HORSE", w.HORSE), RAVEN: resting(w, "RAVEN", w.RAVEN), passed: w.passed && mentioned(w, w.passed) ? w.passed : undefined });
function resting(w: World, code: string, room: Room | undefined): Room | undefined {
  if (!room || code !== "HORSE" && !mentioned(w, code)) return undefined;
  if (w.ux.room?.code === code || w.kept.tab?.code === code) return room;
  return { ...room, run: room.run === "waiting" ? "waiting" : "fighting", ready: false, asks: false, mateReady: false, mateAsks: false, anew: false };
}
function carry(w: World, deed: Deed, from: Ux["room"]): World {
  switch (deed.k) {
    case "call": return { ...w, line: "none" };
    case "hang up": {
      // A word about leaving gets through only on a line that is up.
      const heard = deed.leave && w.line !== "none", code = from?.code ?? "", room = roomAt(w, code), gone = { ...w, line: "none" as const };
      const given = deed.leave && from?.token === w.owed ? { ...gone, owed: undefined } : gone;
      return heard && room && room.token === from?.token ? vacate(given, code, room) : given;
    }
    case "drop copy": return { ...w, copy: undefined };
    case "stand": return { ...w, stands: deed.kind };
    case "ready": return w.line === "there" ? change(w, { ready: deed.on }) : w;
    case "again": return w.line === "there" ? change(w, { asks: true }) : w;
    default: return w;
  }
}
// The player's place is free. Without anybody else the room ends.
const vacate = (w: World, code: string, room: Room): World => ({ ...put(w, code, vacated(room)), passed: code !== "HORSE" && room.mate === "here" ? code : w.passed });
const vacated = (room: Room): Room | undefined => room.mate === "here" ? { ...room, token: undefined, seat: 1, ready: false, asks: false, mateReady: false, mateAsks: false } : undefined;

// ---- What the server does
// Somebody still remembers this code or this token.
const names = (ticket: Ticket | undefined, word: string) => ticket?.code === word || ticket?.token === word;
function mentioned({ ux: { room, place, invite }, kept: { tab, last, parted } }: World, word: string): boolean {
  const sheet = place.at === "clearing" ? place.sheet : undefined;
  if (sheet?.at === "choose" && names(sheet.back, word) || sheet?.at === "over" && sheet.code === word) return true;
  return invite === word || room?.code === word || room?.token === word || names(tab, word) || names(last, word) || names(parted, word);
}
const newCode = (w: World): string | undefined => w.names && !w.RAVEN && !mentioned(w, "RAVEN") ? "RAVEN" : undefined;
// The browser remembers one place in a clearing and one in a run.
const holds = ({ kept: { tab, last, parted } }: World, token: string) => tab?.token === token || last?.token === token || parted?.token === token;
const newToken = (w: World, code: string) => mentioned(w, code + " 1") ? code + " 2" : code + " 1";

function refuse(w: World, why: Refusal): World {
  const { room } = w.ux, over = why === "unknown" && room?.token === w.owed;
  return tell({ ...w, owed: over ? undefined : w.owed }, { k: "refused", why });
}
function seat(w: World, code: string, room: Room): World {
  return tell({ ...put(w, code, room), line: "seated", owed: room.run === "waiting" ? w.owed : room.token }, { k: "seat", code, token: room.token!, seat: room.seat });
}
// The server answers the page's call. It may have no room for more games, know
// somebody else who is looking, or find this page older than itself or than
// the partner's.
export function answer(w: World, how: "as usual" | "full" | "with somebody" | "too old"): World {
  const { ux } = w, { room } = ux;
  if (!room || w.line !== "none" || asleep(ux) || ux.boot !== "ready") return w;
  const code = room.code ?? "", held = roomAt(w, room.code);
  // A place was given on this line already, so this is a call to get it back.
  if (room.token) {
    if (held?.token === room.token) return how === "too old" && held.mate === "here" ? refuse(w, "version") : seat(w, code, held);
    if (held || !room.begun || w.copy !== code) return refuse(w, "unknown");
    // The room was forgotten. It is opened again for the game that is kept here.
    if (how === "full") return refuse(w, "busy");
    return seat(w, code, { ...friends(), run: "fighting", token: room.token, seat: 0, mate: "none", came: code === "HORSE" ? "joined" : "invited" });
  }
  if (room.want === "join") {
    if (!held) return refuse(w, "unknown");
    if (held.token && holds(w, held.token)) return refuse({ ...w, broken: w.broken || "a player is kept out by their own place" }, "full");
    if (held.token || held.run !== "waiting") return refuse(w, "full");
    return how === "too old" ? refuse(w, "version") : seat(w, code, { ...held, token: newToken(w, code), seat: 1, came: "joined" });
  }
  if (how === "too old") return refuse(w, "version");
  if (how === "full") return refuse(w, "busy");
  const fresh = newCode(w), token = fresh && newToken(w, fresh);
  if (!fresh) return w;
  if (room.want === "find") return seat(w, fresh, how === "with somebody" ? { ...friends(), token, came: "found" } : { ...friends(), token, seat: 0, mate: "none", came: "found" });
  return seat(w, fresh, { ...friends(), token, seat: 0, mate: "none", came: "invited" });
}
// The room's game is on the screen, or back on it.
export function arrive(w: World): World {
  const room = mine(w);
  if (w.line !== "seated" || !room) return w;
  return report(tell({ ...w, line: "there" }, { k: "line", is: "there" }), true);
}
// What the page reads in the room's game.
function report(w: World, fresh: boolean): World {
  const room = mine(w), { place } = w.ux;
  if (!room || w.line !== "there") return w;
  if (room.run === "waiting") return greet(w, room);
  // In a fight the page has no eyes for who else is there.
  const running = { ...change(w, { anew: false }), copy: w.ux.room!.code, owed: room.token };
  if (room.run === "fighting") return fresh && (place.at !== "fight" || room.anew) ? tell(running, { k: "begun" }) : running;
  const known = place.at === "fallen" || place.at === "fight" && !room.anew ? running : tell(running, { k: "begun" });
  const fallen = place.at === "fallen" && !room.anew ? known : tell(known, { k: "fell", seen: false });
  return tell(greet(fallen, room), { k: "again", mine: room.asks, theirs: room.mateAsks });
}
const greet = (w: World, room: Room): World => tell(w, { k: "company", mate: room.mate, mine: room.ready, theirs: room.mateReady });
const news = (w: World, what: Partial<Room>): World => report(change(w, what), false);

export const hangs = (w: World): World => w.line === "none" ? w : tell({ ...w, line: "none" }, { k: "line", is: "calling" });
export const slow = (w: World, is: "asleep" | "unreachable"): World => w.line === "none" && w.ux.room?.line === "calling" && !asleep(w.ux) ? tell(w, { k: "line", is }) : w;

// The same place is opened in another tab, which has it from now on.
export const takenOver = (w: World): World => w.ux.room?.token ? tell({ ...w, line: "none" }, { k: "elsewhere" }) : w;

// ---- Everybody else
// A partner in the room that the page sits in, or that keeps its place.
export function partner(w: World, does: "comes" | "goes" | "drops" | "is ready" | "isn't ready" | "asks"): World {
  const room = mine(w);
  if (!room) return w;
  switch (does) {
    case "comes": return room.mate !== "here" && (room.run === "waiting" || room.mate === "away") ? news(w, { mate: "here" }) : w;
    case "drops": return room.mate === "here" ? news(w, { mate: "away" }) : w;
    case "goes": {
      if (room.mate === "none") return w;
      // Whoever stays in the clearing becomes the host. If the line is down
      // just then, nobody is left.
      if (room.run === "waiting" && w.line === "none") return put(w, w.ux.room!.code!, undefined);
      return news(w, { mate: "none", mateReady: false, mateAsks: false, seat: room.run === "waiting" ? 0 : room.seat });
    }
    case "is ready": return room.mate === "here" && room.run === "waiting" ? news(w, { mateReady: true }) : w;
    case "isn't ready": return room.mateReady && room.run === "waiting" ? news(w, { mateReady: false }) : w;
    case "asks": return room.mate === "here" && room.run === "fallen" ? news(w, { mateAsks: true }) : w;
  }
}
// The friend who sent the invite, while this player isn't there.
export const friend = (w: World, does: "gives up" | "sets off with somebody else"): World => {
  if (!w.HORSE || w.HORSE.token) return w;
  return { ...w, HORSE: does === "gives up" ? undefined : { ...w.HORSE, run: "fighting" } };
};
// Nobody has been on this player's line for too long.
export function forget(w: World, code: "HORSE" | "RAVEN"): World {
  const room = roomAt(w, code);
  if (!room?.token || w.line !== "none" && w.ux.room?.code === code) return w;
  if (room.run === "waiting") return vacate(w, code, room);
  return room.mate === "here" ? w : put(w, code, undefined);
}

// ---- The rules
export function rules(w: World): World {
  const room = mine(w);
  if (!room) return w;
  if (room.run === "waiting" && room.ready && room.mateReady && room.mate === "here" && w.line === "there")
    return begins(change(w, { run: "fighting", ready: false, mateReady: false }));
  if (room.run === "fallen" && (room.asks || room.mateAsks) && (room.mate === "none" || room.mateAsks) && (w.line !== "there" || room.asks))
    return begins(change(w, { run: "fighting", asks: false, mateAsks: false }));
  return w;
}
function begins(w: World): World {
  return w.line === "there" ? tell({ ...w, copy: w.ux.room!.code, owed: w.ux.room!.token }, { k: "begun" }) : change(w, { anew: true });
}
export function falls(w: World, seen: boolean): World {
  const room = mine(w);
  if (room) return room.run === "fighting" ? fallen(change(w, { run: "fallen" }), seen) : w;
  const { place } = w.ux;
  return !w.ux.room && !w.ux.hidden && place.at === "fight" && place.menu === "closed" && !place.night ? tell(w, { k: "fell", seen }) : w;
}
const fallen = (w: World, seen: boolean): World => w.line === "there" ? tell(w, { k: "fell", seen }) : w;
// A hidden page draws nothing, so a run on this machine alone stands still.
const still = ({ ux: { hidden, room } }: World) => hidden && !room;
export const settles = (w: World): World => !still(w) && w.ux.place.at === "fallen" && !w.ux.place.over ? tell(w, { k: "settled" }) : w;
export const wakes = (w: World): World => !still(w) && w.ux.place.at === "fight" && w.ux.place.night ? tell(w, { k: "woke" }) : w;
export const companion = (w: World): World => !still(w) && w.ux.place.at === "clearing" && w.ux.place.sheet.at === "companion" ? tell(w, { k: "begun" }) : w;
// The game is kept every few seconds.
export function keeps(w: World): World {
  const { ux: { place, room, scene }, kept } = w;
  if (place.at !== "fight" || place.night || room) return w;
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
// The other scenes, the pages of the encyclopedia, the settings and the sound
// have nothing to do with rooms. They have their turn in the check without a server.
const aside = ({ id }: Way, brief: boolean) => id === "sound-toggle" || id === "settings-open" || brief && (id === "encyclopedia-open" || id === "find" || id === "companion");
export const ways = ({ ux, brief }: World): readonly Way[] => ux.can.online ? pressable(look(ux), ["co-op"], []).filter(way => !aside(way, brief))
  : pressable(look(ux), [undefined, "co-op", "jackal"], ["leap", "wheellock"]);
export const press = (w: World, i: number): World => {
  const way = ways(w)[i];
  if (!way || w.ux.hidden) return w;
  // The game takes a moment to say what came of it. Here it is there at once.
  return way.says.k === "reload" ? reload(w) : report(tell(w, way.says), false);
};
export const escapes = (w: World): World => w.ux.hidden ? w : tell(w, { k: "back" });
export const enters = (w: World, code: string): World => w.ux.hidden ? w : tell(w, { k: "enter", code });
export const loads = (w: World): World => w.ux.boot === "loading" ? tell(tell(w, { k: "loaded" }), { k: "shown" }) : w;
export const reload = (w: World): World => tidy({ ...w, ux: open(w.ux.can, addressOf(w.ux)), line: "none", stands: undefined });
// The tab is closed, and later the player opens the game anew.
export const visit = (w: World, address: Address): World => tidy({ ...w, ux: open(w.ux.can, address), kept: { ...w.kept, tab: undefined }, line: "none", stands: undefined });
export const shares = (w: World, how: "copied" | "nowhere"): World => {
  const { room } = w.ux;
  if (!room?.code || room.sent || room.spelled || room.who !== "friend" || w.line !== "there") return w;
  return tell(w, how === "copied" ? { k: "sent", code: room.code, how } : { k: "spelled", code: room.code, url: "https://montante.example/" });
};
export const blurs = (w: World): World => tell(w, { k: "blurred" });
// While nobody is called, a page that isn't looked at does the same with a
// server as without.
export const hides = (w: World, on: boolean): World => w.ux.hidden === on || on && w.ux.can.online && !w.ux.room ? w : tell(w, { k: "hidden", on });

// ---- What every step must keep to
function breach(w: World, now: Happening, ux: Ux, kept: Kept, does: readonly Deed[]): string {
  const { room } = w.ux;
  if (w.kept.solo && !kept.solo && now.k !== "fell" && now.k !== "replace") return "a run is lost, and nobody asked";
  if (w.kept.pair && !kept.pair && now.k !== "fell" && now.k !== "companion") return "a run with the companion is lost, and nobody asked";
  if (now.k === "company" && room && now.mate === "here" && room.mate !== "here" && w.ux.place.at === "clearing" && (room.seat === 0 || !!room.mate) && !does.some(deed => deed.k === "chime"))
    return "somebody came, and it didn't chime";
  if (now.k === "back" && w.ux.dialog && w.ux.boot === "ready" && ux.place !== w.ux.place) return "back went further than the dialog";
  if (does.some(deed => deed.k === "call") && ux.scene !== pair) return "a run alone called the server";
  return "";
}

// ---- What must be true of every state
const sheetOf = ({ ux }: World) => look(ux).sheet?.is;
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
export const nothingOverAFight = ({ ux: { dialog, place } }: World) => !dialog || place.at !== "fight" || place.menu !== "closed";
// A run on this machine waits while nobody looks, and one online never does.
export const nobodyFightsUnseen = ({ ux: { hidden, place, room }, line }: World) => !hidden || place.at !== "fight" || (room ? line === "none" : place.menu !== "closed");
export const roomsAreForTwo = ({ ux: { room, scene, can } }: World) => !room || scene === pair && can.online;
// A run for two can be gone back to until the player gives it up, or it is gone.
export const runsAreKept = (w: World) => !w.owed || w.ux.room?.token === w.owed || holds(w, w.owed);
export const theWayBackIsShown = (w: World) => {
  const { ux: { place, can }, kept } = w;
  return place.at !== "clearing" || place.sheet.at !== "choose" || !can.online || place.sheet.back?.token === wayBack(kept)?.token;
};
// What the page says is so.
export function honest(w: World): boolean {
  const room = mine(w), { line, ux } = w, code = ux.place.at === "clearing" && ux.place.sheet.at === "over" ? ux.place.sheet.code : undefined;
  switch (sheetOf(w)) {
    case "here": return !!room && room.mate === "here" && !room.ready && !room.mateReady;
    case "mine": return !!room && room.mate === "here" && room.ready && !room.mateReady;
    case "theirs": return !!room && room.mate === "here" && !room.ready && room.mateReady;
    case "closing": return !!room && room.ready && room.mateReady;
    case "away": return !!room && room.mate === "away";
    case "inviting": case "sent": case "spelled": case "friend-left": return !!room && room.mate === "none" && room.came !== "found";
    case "finding": case "partner-left": return !!room && room.mate === "none" && room.came === "found";
    case "calling": case "slow": return line !== "there";
    // "Your invite has run out."
    case "my-invite-over": return code !== "HORSE";
    // "This invite has run out. Your friend has left the clearing."
    case "invite-over": return code === "HORSE" || code === w.passed;
    default: return true;
  }
}
// "Reload this page" and "Try again" lead to what the player wanted.
export function adviceWorks(w: World): boolean {
  const { ux, kept } = w, { place } = ux;
  if (place.at !== "clearing" || place.sheet.at !== "over") return true;
  const { why, want, code, begun } = place.sheet;
  if (why === "busy") {
    const again = step(ux, { k: "retry" }, kept).ux.room;
    return !!again && again.want === want && again.code === code && (want !== "return" || !!again.token);
  }
  if (why !== "version" || want !== "join" && !begun) return true;
  const { ux: next } = step(open(ux.can, addressOf(ux)), { k: "loaded" }, kept), sheet = next.place.at === "clearing" ? next.place.sheet.at : undefined;
  return sheet === "invited" && next.invite === code || next.room?.code === code && next.room?.want === "return";
}
