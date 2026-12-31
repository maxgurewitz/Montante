import { seatIn, wayBack, type Kept, type Run, type RunKind, type Who } from "./kept";

// Everything around the game is one state machine: the title, the clearing, the
// menus, the dialogs, the invites and the way back into a run. The page runs on
// it, and tests/ux checks this same file against everything that players,
// partners, servers and bad lines can do.
//
//   what happened  ->  step  ->  what is now, what to remember, what to do
//
// Nothing in here looks at the clock, the page or the network. What the player
// sees of a state is in look.ts, and desk.ts carries out what is to be done.

// ---- The state
// Without a name it is the ordinary game.
export type Scene = string | undefined;
export const pair = "co-op";

// What this page can do. It doesn't change while the page is open.
export interface Can {
  // A test page lets the player pick what to play.
  readonly pick: boolean;
  // There is a server for rooms, and this browser can talk to it.
  readonly online: boolean;
  // Why there isn't.
  readonly trouble?: "garbled" | "serverless" | "too old";
  // Where a link has led the page. It could be to a stranger.
  readonly stranger?: string;
  // The scene in the address, if the title's button leads straight to it.
  readonly begins?: string;
  // Rooms are reached over UDP, which some networks block.
  readonly udp: boolean;
  // A phone. It stops a hidden page.
  readonly touch: boolean;
  // It can hand a link to another app. Elsewhere the link is copied.
  readonly shares: boolean;
  // An invite, up to its code.
  readonly link: string;
  // The address asks for certain land, so a run from other land doesn't come up.
  readonly pinned: boolean;
}

export type Refusal = "unknown" | "full" | "busy" | "version";
export type Want = "invite" | "find" | "link" | "code";

// What stands below the clearing.
export type Sheet =
  | { readonly at: "choose" }
  | { readonly at: "code"; readonly unknown: boolean }
  | { readonly at: "invited" }
  // The AI companion walks in.
  | { readonly at: "companion" }
  // The room says the rest.
  | { readonly at: "room" };

export type Place =
  // A whole run may stand behind the title, stopped.
  | { readonly at: "title"; readonly stopped: boolean }
  | { readonly at: "clearing"; readonly sheet: Sheet }
  // After a night in the grass the player only watches at first.
  | { readonly at: "fight"; readonly menu: "closed" | "open" | "leaving"; readonly night: boolean }
  // The camera still follows the fall until it is over. After one that nobody
  // saw there is no night to come, and none after a fall together.
  | { readonly at: "fallen"; readonly over: boolean; readonly night: boolean };

// What waits for the player's word, as it would cost them a run.
export type Plan =
  | { readonly does: "start"; readonly scene: Scene; readonly named?: string }
  | { readonly does: "companion" }
  | { readonly does: "call"; readonly who: Who; readonly code?: string; readonly typed: boolean };
export type Dialog =
  | { readonly is: "settings" }
  | { readonly is: "scenes" }
  | { readonly is: "replace"; readonly plan: Plan }
  | { readonly is: "encyclopedia"; readonly entry?: string };

// The room that this page calls or sits in, and what is known of it.
export interface Room {
  readonly who: Who;
  // A new room has none until the server has named it.
  readonly code?: string;
  // The code was typed in, and could be wrong.
  readonly typed: boolean;
  readonly begun: boolean;
  // The page hears the room, and has its game. If not, it is calling, and it
  // makes no difference why.
  readonly there: boolean;
  // The server said no, and nobody is calling any more.
  readonly refused?: "full" | "busy" | "version";
  // Who else is there. Nobody has looked yet if it says nothing.
  readonly mate?: "none" | "here" | "away" | "left";
  readonly mine: boolean;
  readonly theirs: boolean;
  // How the invite left this page. A browser that can neither share nor copy
  // it spells it out.
  readonly sent?: Sent;
}
export type Sent = "shared" | "copied" | "spelled";

export interface Ux {
  readonly can: Can;
  readonly boot: "loading" | "ready";
  readonly scene: Scene;
  readonly place: Place;
  readonly dialog?: Dialog;
  readonly room?: Room;
  // The code in the address, until the player has answered the invite.
  readonly invite?: string;
  // The entry of the encyclopedia that the address asks for.
  readonly entry?: string;
  readonly hidden: boolean;
  // A browser may hold back the music, or all sound, until something is pressed.
  readonly sound: "on" | "off" | "music waits" | "sound waits";
}

// ---- What can happen
export type Happening =
  // The player
  | { readonly k: "go" } | { readonly k: "new" } | { readonly k: "leave" } | { readonly k: "back" }
  | { readonly k: "settings" } | { readonly k: "encyclopedia" } | { readonly k: "turn"; readonly entry: string } | { readonly k: "sound" }
  | { readonly k: "pick"; readonly scene: Scene; readonly named?: string } | { readonly k: "replace" } | { readonly k: "close" }
  | { readonly k: "invite" } | { readonly k: "find" } | { readonly k: "companion" } | { readonly k: "resume" } | { readonly k: "return" }
  | { readonly k: "code" } | { readonly k: "enter"; readonly code: string } | { readonly k: "accept" } | { readonly k: "choose" }
  | { readonly k: "ready"; readonly on: boolean } | { readonly k: "send" } | { readonly k: "retry" } | { readonly k: "reload" }
  // The page
  | { readonly k: "loaded" } | { readonly k: "shown" }
  | { readonly k: "hidden"; readonly on: boolean } | { readonly k: "blurred" }
  | { readonly k: "heard"; readonly sound: Ux["sound"] }
  | { readonly k: "sent"; readonly code: string; readonly how: Sent }
  // The run on this machine. A kept game may turn out to be spoiled.
  | { readonly k: "fell"; readonly seen: boolean } | { readonly k: "settled" } | { readonly k: "woke" } | { readonly k: "spoiled"; readonly kind: RunKind }
  // The room
  | { readonly k: "seat"; readonly code: string }
  | { readonly k: "contact"; readonly on: boolean }
  | { readonly k: "refused"; readonly why: Refusal }
  // The same place was opened in another tab. The latest one has it.
  | { readonly k: "elsewhere" }
  // The run has begun, or it is over and everyone stands in the clearing again.
  | { readonly k: "begun" } | { readonly k: "gathered" }
  | { readonly k: "company"; readonly mate: "none" | "here" | "away"; readonly mine: boolean; readonly theirs: boolean };

// ---- What is to be done, in this order
export type Deed =
  // The land around the fighter: another, or the same with nobody on it.
  | { readonly k: "lay"; readonly land: "new" | "same" }
  | { readonly k: "begin" } | { readonly k: "night" } | { readonly k: "enlist" }
  // Go on with a kept run: exactly as it was left but stopped, or from its checkpoint.
  | { readonly k: "stand"; readonly kind: RunKind } | { readonly k: "resume"; readonly kind: RunKind }
  | { readonly k: "ready"; readonly on: boolean }
  // Look at the server, as somebody may want it soon.
  | { readonly k: "rouse" }
  // Call the room, as it is described now, for as long as it takes.
  | { readonly k: "call" }
  // The room keeps their place, if a run has begun, or gives it away.
  | { readonly k: "hang up"; readonly leave: boolean }
  | { readonly k: "share"; readonly code: string } | { readonly k: "chime" }
  | { readonly k: "sound"; readonly to: "on" | "off" } | { readonly k: "reload" };

export interface Next { readonly ux: Ux; readonly kept: Kept; readonly does: readonly Deed[] }

// ---- Opening a page
export interface Address { readonly scene?: string; readonly invite?: string; readonly entry?: string }
export function open(can: Can, { scene, invite, entry }: Address): Ux {
  return {
    can, boot: "loading", scene, place: { at: "title", stopped: false }, dialog: undefined, room: undefined,
    invite, entry, hidden: false, sound: "on",
  };
}
// Reloading the page brings the same thing back. The address of a room is also
// its invite, so a typed code is not in it until the server knows such a room.
export function addressOf({ can, scene, invite, entry, dialog, room }: Ux): Address {
  return { scene: can.pick ? scene : undefined, invite: !room ? invite : room.typed ? undefined : room.code, entry: dialog?.is === "encyclopedia" ? dialog.entry : entry };
}

// ---- Asking about a state
export const campaign = (scene: Scene) => !scene || scene === pair;
export const kindOf = (scene: Scene): RunKind => scene === pair ? "pair" : "solo";
// The title offers to go on from this checkpoint, and shows its land.
export const offered = ({ place, scene, can }: Ux, { solo }: Kept): Run | undefined => place.at === "title" && !place.stopped && !scene && !can.pinned ? solo : undefined;
// A whole run is there, though stopped. Something else would replace it.
export const midway = ({ place }: Ux) => place.at === "title" ? place.stopped : place.at === "fight" && place.menu !== "closed";
// On a computer the player may wait for somebody in another tab. A phone soon
// stops a hidden page, and nobody should fight unseen. The room then keeps the
// place, and protects the fighter.
export const asleep = ({ hidden, room, place, can }: Ux) => hidden && !!room && (place.at !== "clearing" || can.touch);
// What to ask the server for. It gives everyone their own place, whatever they
// ask for, as long as it has the room.
export const wantOf = ({ who, code, typed }: Room): Want => who === "partner" ? "find" : !code ? "invite" : typed ? "code" : "link";

// ---- One step
export function step(ux: Ux, now: Happening, kept: Kept): Next {
  const { place, dialog, room } = ux, stay: Next = { ux, kept, does: [] };
  // While something lies over the page, or before it is there, nothing under it
  // can be pressed.
  const covered = !!dialog || ux.boot !== "ready", sheet = place.at === "clearing" && !covered ? place.sheet.at : undefined;
  switch (now.k) {
    case "loaded": return loaded(ux, kept);
    case "shown": return ux.boot === "loading" ? on(stay, { boot: "ready" }) : stay;
    case "reload": return covered ? stay : { ux, kept, does: [{ k: "reload" }] };

    // The title and the menus
    case "go": return covered ? stay : go(ux, kept);
    case "new": return covered ? stay : askForNew(ux, kept);
    case "leave":
      if (covered) return stay;
      if (place.at === "fight" && place.menu === "open" && room) return on(stay, { place: { at: "fight", menu: "leaving", night: place.night } });
      return leave(ux, kept);
    case "back":
      if (ux.boot !== "ready") return stay;
      return dialog ? on(stay, { dialog: undefined }) : back(ux, kept);

    // The dialogs
    case "settings": return covered ? stay : on(stay, { dialog: { is: "settings" } });
    case "encyclopedia": return covered ? stay : on(stay, { dialog: { is: "encyclopedia", entry: undefined } });
    case "turn": return dialog?.is === "encyclopedia" ? on(stay, { dialog: { is: "encyclopedia", entry: now.entry } }) : stay;
    case "close": return on(stay, { dialog: undefined });
    case "pick": return dialog?.is === "scenes" ? choose({ ...ux, dialog: undefined }, kept, now.scene, now.named) : stay;
    case "replace": return dialog?.is === "replace" ? carryOn({ ...ux, dialog: undefined }, kept, dialog.plan) : stay;
    case "sound": {
      if (ux.boot !== "ready") return stay;
      const to = ux.sound === "on" ? "off" : "on";
      return { ux: { ...ux, sound: to }, kept, does: [{ k: "sound", to }] };
    }
    case "heard": return on(stay, { sound: now.sound });

    // The clearing
    case "invite": return sheet ? call(ux, kept, "friend", undefined, false) : stay;
    case "find": return sheet ? call(ux, kept, "partner", undefined, false) : stay;
    case "return": return sheet === "choose" && wayBack(kept) ? call(ux, kept, kept.seat!.who, kept.seat!.code, false) : stay;
    case "accept": return sheet === "invited" && ux.invite ? call(ux, kept, "friend", ux.invite, false) : stay;
    case "enter": return sheet === "code" ? call(ux, kept, "friend", now.code, true) : stay;
    case "code": return sheet === "choose" ? on(stay, { place: { at: "clearing", sheet: { at: "code", unknown: false } } }) : stay;
    case "companion": {
      if (!sheet) return stay;
      return kept.pair ? on(stay, { dialog: { is: "replace", plan: { does: "companion" } } }) : enlist(ux, kept);
    }
    case "resume": return sheet === "choose" ? resume(ux, kept, "pair") : stay;
    case "choose": return sheet === "room" && room?.refused ? choices(quit(ux, kept)) : stay;
    case "retry": return sheet === "room" && room?.refused ? dial(stay, { ...room, refused: undefined }) : stay;
    case "ready": return sheet && room ? { ux, kept, does: [{ k: "ready", on: now.on }] } : stay;
    case "send": return sheet && room?.code ? { ux, kept, does: [{ k: "share", code: room.code }] } : stay;
    // The run may have begun while the list of apps was open.
    case "sent": return room?.code === now.code && !room.begun ? on(stay, { room: { ...room, sent: now.how } }) : stay;

    // The page itself
    case "hidden": return now.on ? unwatched({ ...ux, hidden: true }, kept) : on(stay, { hidden: false });
    case "blurred": return unwatched(ux, kept);

    // The run
    case "fell": {
      const next = { ...ux, place: { at: "fallen" as const, over: !now.seen, night: now.seen && !room } };
      return { ux: next, kept: campaign(ux.scene) && !room ? without(kept, kindOf(ux.scene)) : kept, does: [] };
    }
    case "settled": return place.at === "fallen" ? on(stay, { place: { at: "fallen", over: true, night: place.night } }) : stay;
    case "woke": return place.at === "fight" ? on(stay, { place: { at: "fight", menu: place.menu, night: false } }) : stay;
    case "spoiled": return spoiled(ux, kept, now.kind);

    // The room
    case "seat": {
      if (!room) return stay;
      const seated: Room = { ...room, code: now.code, typed: false };
      return { ux: { ...ux, room: seated }, kept: remember(kept, seated, room.begun), does: [] };
    }
    // Whoever was there may have gone by the time that the room is heard again.
    case "contact": return room ? on(stay, { room: { ...room, there: now.on, mate: now.on ? room.mate : "none", mine: false, theirs: false } }) : stay;
    case "refused": return refused(ux, kept, now.why);
    case "elsewhere": return room ? choices({ ux: { ...ux, room: undefined }, kept, does: [{ k: "hang up", leave: false }, { k: "lay", land: "same" }] }) : stay;
    case "begun": return begun(ux, kept);
    case "gathered": return room ? on({ ...stay, kept: remember(kept, room, false) }, { room: { ...room, begun: false, mate: undefined, mine: false, theirs: false }, place: { at: "clearing", sheet: { at: "room" } } }) : stay;
    case "company": return company(ux, kept, now.mate, now.mine, now.theirs);
  }
}

const on = ({ kept, ux, does }: Next, change: Partial<Ux>): Next => ({ ux: { ...ux, ...change }, kept, does });
const after = (does: readonly Deed[], next: Next): Next => ({ ...next, does: [...does, ...next.does] });
const without = (kept: Kept, kind: RunKind): Kept => kind === "solo" ? { ...kept, solo: undefined } : { ...kept, pair: undefined };
const fighting = (): Place => ({ at: "fight", menu: "closed", night: false });

// ---- Starting
// An invite, or a place in a room, comes before the run that was left here, and
// leads straight to the clearing.
function loaded(ux: Ux, kept: Kept): Next {
  const { scene, entry, can } = ux;
  if (scene === pair && can.online && ux.invite) return gather({ ...ux, entry: undefined }, kept);
  const run = can.pinned || !campaign(scene) ? undefined : scene ? kept.pair : kept.solo, stopped = !!run?.whole;
  return { ux: { ...ux, place: { at: "title", stopped }, entry: undefined, dialog: entry ? { is: "encyclopedia", entry } : undefined }, kept, does: stopped ? [{ k: "stand", kind: kindOf(scene) }] : [] };
}
function go(ux: Ux, kept: Kept): Next {
  const { place, scene, can } = ux;
  switch (place.at) {
    case "title":
      if (place.stopped) return { ux: { ...ux, place: fighting() }, kept, does: [] };
      if (scene && scene === can.begins) return start(ux, kept, scene);
      return offered(ux, kept) ? resume(ux, kept, "solo") : askForNew(ux, kept);
    case "fight": return place.menu === "closed" ? { ux, kept, does: [] } : { ux: { ...ux, place: { at: "fight", menu: "closed", night: place.night } }, kept, does: [] };
    case "fallen":
      // Two who fell together gather by themselves.
      if (!place.over || ux.room) return { ux, kept, does: [] };
      if (campaign(scene) && place.night) return { ux: { ...ux, place: { at: "fight", menu: "closed", night: true } }, kept, does: [{ k: "night" }] };
      return askForNew(ux, kept);
    case "clearing": return { ux, kept, does: [] };
  }
}
function askForNew(ux: Ux, kept: Kept): Next {
  return ux.can.pick ? { ux: { ...ux, dialog: { is: "scenes" } }, kept, does: [] } : choose(ux, kept, ux.scene, undefined);
}
function choose(ux: Ux, kept: Kept, scene: Scene, named: string | undefined): Next {
  // A run with the companion waits in the clearing until another one begins.
  if (scene === pair && ux.scene === scene) return start(ux, kept, scene);
  // The ordinary game has room for a single run, wherever it was left.
  if (!midway(ux) && (scene || !kept.solo)) return start(ux, kept, scene);
  return { ux: { ...ux, dialog: { is: "replace", plan: { does: "start", scene, named } } }, kept, does: [] };
}
function start(ux: Ux, kept: Kept, scene: Scene): Next {
  const waits = ux.place.at === "title" && !ux.place.stopped && !offered(ux, kept);
  // The title already shows the land of the run that is about to begin.
  const does: Deed[] = !waits ? [{ k: "lay", land: "new" }] : scene !== ux.scene ? [{ k: "lay", land: "same" }] : [];
  // Two fighters gather in the clearing first.
  if (scene === pair) return after(does, gather({ ...ux, scene }, kept));
  return { ux: { ...ux, scene, place: fighting(), invite: undefined }, kept: scene ? kept : without(kept, "solo"), does: [...does, { k: "begin" }] };
}
function resume(ux: Ux, kept: Kept, kind: RunKind): Next {
  const run = kind === "pair" ? kept.pair : kept.solo;
  if (!run) return { ux, kept, does: [] };
  // It stands still until they have found themselves on the screen.
  if (run.whole) return { ux: { ...ux, place: { at: "fight", menu: "open", night: false } }, kept, does: [{ k: "stand", kind }] };
  return { ux: { ...ux, place: fighting() }, kept, does: [{ k: "resume", kind }] };
}
// The game that was kept can't be shown after all. The checkpoint is still there.
function spoiled(ux: Ux, kept: Kept, kind: RunKind): Next {
  const run = kind === "pair" ? kept.pair : kept.solo;
  if (ux.place.at === "title") return { ux: { ...ux, place: { at: "title", stopped: false } }, kept, does: [{ k: "lay", land: "same" }] };
  if (run) return { ux: { ...ux, place: fighting() }, kept, does: [{ k: "lay", land: "same" }, { k: "resume", kind }] };
  return choices({ ux, kept, does: [{ k: "lay", land: "same" }] });
}
// The player gives up a run for this.
function carryOn(ux: Ux, kept: Kept, plan: Plan): Next {
  switch (plan.does) {
    case "start": return start(ux, kept, plan.scene);
    case "companion": return enlist(ux, without(kept, "pair"));
    case "call": return call(ux, { ...kept, seat: undefined }, plan.who, plan.code, plan.typed);
  }
}

// ---- One step back, and out
function back(ux: Ux, kept: Kept): Next {
  const { place, scene } = ux;
  switch (place.at) {
    case "title": return { ux, kept, does: [] };
    case "clearing":
      if (place.sheet.at === "companion") return choices({ ux, kept, does: [{ k: "lay", land: "same" }] });
      if (place.sheet.at !== "choose") return choices(quit(ux, kept));
      return { ux: { ...ux, place: { at: "title", stopped: false } }, kept, does: [{ k: "lay", land: "same" }] };
    case "fight": return { ux: { ...ux, place: { at: "fight", menu: place.menu === "open" ? "closed" : "open", night: place.night } }, kept, does: [] };
    case "fallen": return place.over && scene === pair ? leave(ux, kept) : { ux, kept, does: [] };
  }
}
// Out of the run: to the title, or for a run for two to the clearing.
function leave(ux: Ux, kept: Kept): Next {
  const { place, scene } = ux;
  if (place.at !== "fight" && place.at !== "fallen") return { ux, kept, does: [] };
  if (scene === pair) {
    const left = hangUp(ux, kept);
    return after([...left.does, { k: "lay", land: "new" }], gather(left.ux, left.kept));
  }
  return { ux: { ...ux, place: { at: "title", stopped: place.at === "fight" } }, kept, does: place.at === "fight" ? [] : [{ k: "lay", land: "new" }] };
}
// Out of the room, if there is one. While its run goes on, their place is kept.
function hangUp(ux: Ux, kept: Kept): Next {
  const { room, place } = ux;
  if (!room) return { ux, kept, does: [] };
  const goesOn = room.begun && place.at !== "fallen", own = seatIn(kept, room.code);
  return { ux: { ...ux, room: undefined }, kept: own && !goesOn ? { ...kept, seat: undefined } : kept, does: [{ k: "hang up", leave: !goesOn }] };
}
function quit(ux: Ux, kept: Kept): Next {
  const left = hangUp(ux, kept);
  return ux.room ? { ...left, does: [...left.does, { k: "lay", land: "same" }] } : left;
}

// ---- The clearing
function gather(ux: Ux, kept: Kept): Next {
  const { can, invite } = ux, next: Next = { ux, kept, does: can.online ? [{ k: "rouse" }] : [] };
  if (!can.online || !invite) return choices(next);
  // This browser was there a moment ago.
  if (seatIn(kept, invite)) return after(next.does, call(ux, kept, "friend", invite, false));
  return on(next, { place: { at: "clearing", sheet: { at: "invited" } } });
}
const choices = (next: Next): Next => on(next, { invite: undefined, place: { at: "clearing", sheet: { at: "choose" } } });
function enlist(ux: Ux, kept: Kept): Next {
  const left = quit(ux, kept);
  return { ux: { ...left.ux, invite: undefined, place: { at: "clearing", sheet: { at: "companion" } } }, kept: left.kept, does: [...left.does, { k: "enlist" }] };
}
// Only one run with somebody else is remembered, so another costs that one.
function call(ux: Ux, kept: Kept, who: Who, code: string | undefined, typed: boolean): Next {
  const own = seatIn(kept, code);
  if (wayBack(kept) && !own) return { ux: { ...ux, dialog: { is: "replace", plan: { does: "call", who, code, typed } } }, kept, does: [] };
  return dial(quit(ux, kept), calling(own ? own.who : who, code, typed && !own, !!own?.begun));
}
const calling = (who: Who, code: string | undefined, typed: boolean, begun: boolean, refused?: Room["refused"]): Room =>
  ({ who, code, typed, begun, there: false, refused, mate: undefined, mine: false, theirs: false, sent: undefined });
const dial = (next: Next, room: Room): Next => on({ ...next, does: [...next.does, { k: "call" }] }, { room, invite: undefined, place: { at: "clearing", sheet: { at: "room" } } });

// This is where the player is now, and whether they could go back to a run there.
const remember = (kept: Kept, { code, who }: Room, begun: boolean): Kept => code ? { ...kept, seat: { code, who, begun } } : kept;
// The rules begin a run by themselves, once both are ready.
function begun(ux: Ux, kept: Kept): Next {
  const { place, room, hidden } = ux;
  // Nothing may lie over it, as it won't wait.
  const next: Ux = { ...ux, place: fighting(), dialog: undefined };
  if (!room) return { ux: next, kept, does: [] };
  // Whatever belonged to the clearing is over: who was there and ready, and the invite.
  const chimes: Deed[] = hidden && place.at === "clearing" ? [{ k: "chime" }] : [];
  return { ux: { ...next, room: { ...room, begun: true, mate: undefined, mine: false, theirs: false, sent: undefined } }, kept: remember(kept, room, true), does: chimes };
}
function company(ux: Ux, kept: Kept, mate: "none" | "here" | "away", mine: boolean, theirs: boolean): Next {
  const { room, place } = ux, before = room?.mate;
  if (!room || place.at !== "clearing") return { ux, kept, does: [] };
  // They were here, and went. Whoever is invited next hasn't heard of it yet.
  if (mate === "none" && before && before !== "none") return { ux: { ...ux, room: { ...room, mate: "left", mine, theirs: false, sent: before === "left" ? room.sent : undefined } }, kept, does: [] };
  // Whoever walks in to somebody can see that they are there.
  return { ux: { ...ux, room: { ...room, mate, mine, theirs } }, kept, does: mate === "here" && before && before !== "here" ? [{ k: "chime" }] : [] };
}
function refused(ux: Ux, kept: Kept, why: Refusal): Next {
  const { room } = ux;
  if (!room) return { ux, kept, does: [] };
  const own = seatIn(kept, room.code), left = own && why !== "busy" && why !== "version" ? { ...kept, seat: undefined } : kept, does: Deed[] = [{ k: "lay", land: "same" }];
  // The letters lead nowhere.
  if (why === "unknown") return { ux: { ...ux, room: undefined, place: { at: "clearing", sheet: { at: "code", unknown: true } } }, kept: left, does };
  return { ux: { ...ux, room: calling(room.who, room.code, room.typed, room.begun, why), place: { at: "clearing", sheet: { at: "room" } } }, kept: left, does };
}

// Nobody looks at the page. A run on this machine waits.
function unwatched(ux: Ux, kept: Kept): Next {
  const { place, room } = ux;
  if (room || place.at !== "fight" || place.menu !== "closed") return { ux, kept, does: [] };
  return { ux: { ...ux, place: { at: "fight", menu: "open", night: place.night } }, kept, does: [] };
}
