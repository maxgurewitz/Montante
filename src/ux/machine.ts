import { seatIn, wayBack, type Kept, type Run, type RunKind, type Seat, type Who } from "./kept";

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
// Without a name it is the ordinary game. A run for two is a scene of its own,
// in the clearing and after it. The title is never in it.
export type Scene = string | undefined;
export const pair = "co-op";

// What this page can do. It doesn't change while the page is open.
export interface Can {
  // A test page lets the player pick what to play.
  readonly pick: boolean;
  // The scene in the address, if the title's button leads straight to it.
  readonly begins?: string;
  // The address asks for certain land, so a run from other land doesn't come up.
  readonly pinned: boolean;
  readonly online: Online;
  readonly device: Device;
}
// Whether there is a server for rooms that this browser can talk to.
export type Online =
  | {
    readonly is: "yes";
    // Some networks block UDP.
    readonly over: "udp" | "tcp";
    // An invite, up to its code.
    readonly link: string;
    // Where a link has led the page. It could be to a stranger.
    readonly stranger?: string;
  }
  | { readonly is: "no"; readonly why: "garbled" | "serverless" | "too old" };
export type Device =
  | { readonly is: "computer" }
  // It stops a hidden page. Most can hand a link to another app, and elsewhere
  // the link is copied.
  | { readonly is: "phone"; readonly shares: boolean };

export type Refusal = "unknown" | "full" | "busy" | "version";

// What this page asks the server for. Whatever it is, everyone gets their own
// place back for as long as the server has the room.
export type Call =
  // A new room, for a friend.
  | { readonly want: "invite" }
  // The room that an invite leads to. It opens again if the server has forgotten it.
  | { readonly want: "link"; readonly code: string; readonly sent?: Sent }
  // One whose letters the player has typed. They could be wrong.
  | { readonly want: "code"; readonly code: string }
  // Somebody who is looking as well, or the one whom the player has found before.
  | { readonly want: "find"; readonly code?: string };
// How an invite left this page. A browser that can neither share nor copy it
// spells it out.
export type Sent = "shared" | "copied" | "spelled";
// A room that has given this player a place.
export interface Room { readonly who: Who; readonly code: string }
// Who else is there.
export type Mate =
  // Somebody was, and has left for good.
  | { readonly is: "nobody"; readonly left: boolean; readonly sent?: Sent }
  // Whether this player and the other are ready.
  | { readonly is: "here"; readonly mine: boolean; readonly theirs: boolean }
  // Their line has dropped.
  | { readonly is: "away"; readonly mine: boolean };

// What stands below the clearing.
export type Sheet =
  | { readonly at: "choose" }
  | { readonly at: "code"; readonly unknown: boolean }
  | { readonly at: "invited" }
  // The AI companion walks in.
  | { readonly at: "companion" }
  // The page can't hear the room, or not yet. It makes no difference why.
  | { readonly at: "calling"; readonly call: Call }
  // The server said no, and nobody is calling any more.
  | { readonly at: "refused"; readonly call: Call; readonly why: "full" | "busy" | "version" }
  | { readonly at: "room"; readonly room: Room; readonly mate: Mate };

export type Place =
  // A whole run may stand behind the title, stopped.
  | { readonly at: "title"; readonly stopped: boolean }
  | { readonly at: "clearing"; readonly sheet: Sheet }
  // On this machine alone. After a night in the grass the player only watches at first.
  | { readonly at: "fight"; readonly room?: undefined; readonly menu: "closed" | "open"; readonly night: boolean }
  // Beside somebody else. It goes on whether or not the page hears the room.
  | { readonly at: "fight"; readonly room: Room; readonly menu: "closed" | "open" | "leaving" }
  // The camera still follows the fall until it is over. After one that nobody
  // saw there is no night to come, and none after a fall together.
  | { readonly at: "fallen"; readonly room?: undefined; readonly over: boolean; readonly night: boolean }
  | { readonly at: "fallen"; readonly room: Room; readonly over: boolean };

// What waits for the player's word, as it would cost them a run.
export type Plan =
  | { readonly does: "start"; readonly scene: Scene; readonly named?: string }
  | { readonly does: "companion" }
  | { readonly does: "call"; readonly call: Call };
export type Dialog =
  | { readonly is: "settings" }
  | { readonly is: "scenes" }
  | { readonly is: "replace"; readonly plan: Plan }
  | { readonly is: "encyclopedia"; readonly entry?: string };

export interface Ux {
  readonly can: Can;
  readonly boot: "loading" | "ready";
  readonly scene: Scene;
  readonly place: Place;
  readonly dialog?: Dialog;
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
  | { readonly k: "go" } | { readonly k: "new" } | { readonly k: "together" } | { readonly k: "leave" } | { readonly k: "back" }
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
  | { readonly k: "refused"; readonly why: Refusal }
  // The page doesn't hear the room any more, and calls again by itself.
  | { readonly k: "dropped" }
  // The same place was opened in another tab. The latest one has it.
  | { readonly k: "elsewhere" }
  // The run has begun, or has been found going on.
  | { readonly k: "begun" }
  // Everyone stands in the clearing, before a run or after one, and this is who
  // else is there.
  | { readonly k: "company"; readonly mate: Company };
export type Company = { readonly is: "nobody" } | Exclude<Mate, { is: "nobody" }>;

// ---- What is to be done, in this order
export type Deed =
  // The land around the fighter: another, the same with nobody on it, or the
  // one that the checkpoint on the title is from.
  | { readonly k: "lay"; readonly land: "new" | "same" | "kept" }
  | { readonly k: "begin" } | { readonly k: "night" } | { readonly k: "enlist" }
  // Go on with a kept run: exactly as it was left but stopped, or from its checkpoint.
  | { readonly k: "stand"; readonly kind: RunKind } | { readonly k: "resume"; readonly kind: RunKind }
  | { readonly k: "ready"; readonly on: boolean }
  // Look at the server, as somebody may want it soon.
  | { readonly k: "rouse" }
  // Call the room that the sheet names, for as long as it takes.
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
    can, boot: "loading", scene, place: { at: "title", stopped: false }, dialog: undefined,
    invite, entry, hidden: false, sound: "on",
  };
}
// Reloading the page brings the same thing back. The address of a room is also
// its invite, so a typed code is not in it until the server knows such a room.
export function addressOf(ux: Ux): Address {
  const { scene, invite, entry, dialog } = ux, call = aimOf(ux);
  return { scene, invite: !call ? invite : call.want === "code" ? undefined : codeOf(call), entry: dialog?.is === "encyclopedia" ? dialog.entry : entry };
}

// ---- Asking about a state
export const campaign = (scene: Scene) => !scene || scene === pair;
// The whole campaign as well, but on trial. It is never kept, so that it can't take
// the place of a run that is.
export const trial = "far-land-game";
export const kindOf = (scene: Scene): RunKind => scene === pair ? "pair" : "solo";
// The title offers to go on from this checkpoint, and shows its land.
export const offered = ({ place, scene, can }: Ux, { solo }: Kept): Run | undefined => place.at === "title" && !place.stopped && !scene && !can.pinned ? solo : undefined;
// A whole run is there, though stopped. Something else would replace it.
export const midway = ({ place }: Ux) => place.at === "title" ? place.stopped : place.at === "fight" && place.menu !== "closed";
// The room that the page calls, sits in or was refused.
export function aimOf({ place }: Ux): Call | undefined {
  switch (place.at) {
    case "title": return undefined;
    case "clearing": return place.sheet.at === "calling" || place.sheet.at === "refused" ? place.sheet.call : place.sheet.at === "room" ? callTo(place.sheet.room) : undefined;
    default: return place.room ? callTo(place.room) : undefined;
  }
}
// What to say to the server on every new line, for as long as there is one.
export const callOf = (ux: Ux): Call | undefined => ux.place.at === "clearing" && ux.place.sheet.at === "refused" ? undefined : aimOf(ux);
export const codeOf = (call: Call): string | undefined => call.want === "invite" ? undefined : call.code;
export const whoOf = (call: Call): Who => call.want === "find" ? "partner" : "friend";
const callTo = ({ who, code }: Room | Seat, sent?: Sent): Call => who === "partner" ? { want: "find", code } : { want: "link", code, sent };
// The call leads back into a run, and not to a clearing.
export const goesBack = (call: Call, kept: Kept): boolean => seatIn(kept, codeOf(call))?.begun === true;
// On a computer the player may wait for somebody in another tab. A phone soon
// stops a hidden page, and nobody should fight unseen. The room then keeps the
// place, and protects the fighter.
export const asleep = (ux: Ux) => ux.hidden && !!callOf(ux) && (ux.place.at !== "clearing" || ux.can.device.is === "phone");

// ---- One step
export function step(ux: Ux, now: Happening, kept: Kept): Next {
  const { place, dialog } = ux, stay: Next = { ux, kept, does: [] };
  // While something lies over the page, or before it is there, nothing under it
  // can be pressed.
  const covered = !!dialog || ux.boot !== "ready", sheet = place.at === "clearing" && !covered ? place.sheet : undefined;
  switch (now.k) {
    case "loaded": return loaded(ux, kept);
    case "shown": return ux.boot === "loading" ? on(stay, { boot: "ready" }) : stay;
    case "reload": return covered ? stay : { ux, kept, does: [{ k: "reload" }] };

    // The title and the menus
    case "go": return covered ? stay : go(ux, kept);
    case "new": return covered ? stay : askForNew(ux, kept);
    case "together": return covered || place.at !== "title" || ux.scene ? stay : choose(ux, kept, pair, undefined);
    case "leave":
      if (covered) return stay;
      if (place.at === "fight" && place.room && place.menu === "open") return on(stay, { place: { at: "fight", room: place.room, menu: "leaving" } });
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
    case "invite": return sheet ? call(ux, kept, { want: "invite" }) : stay;
    case "find": return sheet ? call(ux, kept, { want: "find", code: undefined }) : stay;
    case "return": return sheet?.at === "choose" && wayBack(kept) ? call(ux, kept, callTo(wayBack(kept)!)) : stay;
    case "accept": return sheet?.at === "invited" && ux.invite ? call(ux, kept, { want: "link", code: ux.invite, sent: undefined }) : stay;
    case "enter": return sheet?.at === "code" ? call(ux, kept, { want: "code", code: now.code }) : stay;
    case "code": return sheet?.at === "choose" ? on(stay, { place: { at: "clearing", sheet: { at: "code", unknown: false } } }) : stay;
    case "companion": {
      if (!sheet) return stay;
      return kept.pair ? on(stay, { dialog: { is: "replace", plan: { does: "companion" } } }) : enlist(ux, kept);
    }
    case "resume": return sheet?.at === "choose" ? resume(ux, kept, "pair") : stay;
    case "choose": return sheet?.at === "refused" ? choices(quit(ux, kept)) : stay;
    case "retry": return sheet?.at === "refused" ? dial(stay, sheet.call) : stay;
    case "ready": return sheet?.at === "room" ? { ux, kept, does: [{ k: "ready", on: now.on }] } : stay;
    case "send": return sheet?.at === "room" ? { ux, kept, does: [{ k: "share", code: sheet.room.code }] } : stay;
    case "sent": return sent(ux, kept, now.code, now.how);

    // The page itself
    case "hidden": return now.on ? unwatched({ ...ux, hidden: true }, kept) : on(stay, { hidden: false });
    case "blurred": return unwatched(ux, kept);

    // The run
    case "fell": {
      const fallen: Place = place.at === "fight" && place.room ? { at: "fallen", room: place.room, over: !now.seen } : { at: "fallen", room: undefined, over: !now.seen, night: now.seen };
      return { ux: { ...ux, place: fallen }, kept: campaign(ux.scene) && !fallen.room ? without(kept, kindOf(ux.scene)) : kept, does: [] };
    }
    case "settled": return place.at === "fallen" ? on(stay, { place: { ...place, over: true } }) : stay;
    case "woke": return place.at === "fight" && !place.room ? on(stay, { place: { ...place, night: false } }) : stay;
    case "spoiled": return spoiled(ux, kept, now.kind);

    // The room
    case "seat": return seated(ux, kept, now.code);
    case "refused": return refused(ux, kept, now.why);
    case "dropped": {
      if (place.at !== "clearing" || place.sheet.at !== "room") return stay;
      const { room, mate } = place.sheet;
      return on(stay, { place: { at: "clearing", sheet: { at: "calling", call: callTo(room, mate.is === "nobody" ? mate.sent : undefined) } } });
    }
    case "elsewhere": return callOf(ux) ? choices({ ux, kept, does: [{ k: "hang up", leave: false }, { k: "lay", land: "same" }] }) : stay;
    case "begun": return begun(ux, kept);
    case "company": return company(ux, kept, now.mate);
  }
}

const on = ({ kept, ux, does }: Next, change: Partial<Ux>): Next => ({ ux: { ...ux, ...change }, kept, does });
const after = (does: readonly Deed[], next: Next): Next => ({ ...next, does: [...does, ...next.does] });
const without = (kept: Kept, kind: RunKind): Kept => kind === "solo" ? { ...kept, solo: undefined } : { ...kept, pair: undefined };
const alone = (menu: "closed" | "open", night = false): Place => ({ at: "fight", room: undefined, menu, night });

// ---- Starting
function loaded(was: Ux, kept: Kept): Next {
  const { scene, entry, invite, can } = was, ux = { ...was, entry: undefined }, dialog: Dialog | undefined = entry ? { is: "encyclopedia", entry } : undefined;
  if (scene !== pair) {
    const stopped = waitsWhole(ux, kept);
    return { ux: { ...ux, place: { at: "title", stopped }, dialog }, kept, does: stopped ? [{ k: "stand", kind: "solo" }] : [] };
  }
  // An invite, or a place in a room, comes before the run that was left here.
  return !invite && !can.pinned && kept.pair?.whole ? on(resume(ux, kept, "pair"), { dialog }) : gather(ux, kept);
}
// The run of the ordinary game can stand behind the title, just as it was left.
const waitsWhole = ({ scene, can }: Ux, { solo }: Kept) => !scene && !can.pinned && !!solo?.whole;
// Back to the title of the ordinary game, and to whatever waits there.
function home(was: Ux, kept: Kept): Next {
  const ux: Ux = { ...was, scene: undefined, place: { at: "title", stopped: false } };
  if (waitsWhole(ux, kept)) return { ux: { ...ux, place: { at: "title", stopped: true } }, kept, does: [{ k: "stand", kind: "solo" }] };
  return { ux, kept, does: [{ k: "lay", land: offered(ux, kept) ? "kept" : "same" }] };
}
function go(ux: Ux, kept: Kept): Next {
  const { place, scene, can } = ux;
  switch (place.at) {
    case "title":
      if (place.stopped) return { ux: { ...ux, place: alone("closed") }, kept, does: [] };
      if (scene && scene === can.begins) return start(ux, kept, scene);
      return offered(ux, kept) ? resume(ux, kept, "solo") : askForNew(ux, kept);
    case "fight": return place.menu === "closed" ? { ux, kept, does: [] } : { ux: { ...ux, place: { ...place, menu: "closed" } }, kept, does: [] };
    case "fallen":
      // Two who fell together gather by themselves.
      if (!place.over || place.room) return { ux, kept, does: [] };
      if ((campaign(scene) || scene === trial) && place.night) return { ux: { ...ux, place: alone("closed", true) }, kept, does: [{ k: "night" }] };
      return askForNew(ux, kept);
    case "clearing": return { ux, kept, does: [] };
  }
}
function askForNew(ux: Ux, kept: Kept): Next {
  return ux.can.pick && ux.scene !== pair ? { ux: { ...ux, dialog: { is: "scenes" } }, kept, does: [] } : choose(ux, kept, ux.scene, undefined);
}
function choose(ux: Ux, kept: Kept, scene: Scene, named: string | undefined): Next {
  // A run with the companion waits in the clearing until another one begins, and
  // the one of the ordinary game waits behind the title.
  const waits = scene === pair && (ux.scene === pair || !ux.scene && !!kept.solo?.whole);
  // The ordinary game has room for a single run, wherever it was left.
  if (waits || !midway(ux) && (scene || !kept.solo)) return start(ux, kept, scene);
  return { ux: { ...ux, dialog: { is: "replace", plan: { does: "start", scene, named } } }, kept, does: [] };
}
function start(ux: Ux, kept: Kept, scene: Scene): Next {
  const waits = ux.place.at === "title" && !ux.place.stopped && !offered(ux, kept);
  // The title already shows the land of the run that is about to begin.
  const does: Deed[] = !waits ? [{ k: "lay", land: "new" }] : scene !== ux.scene ? [{ k: "lay", land: "same" }] : [];
  // Two fighters gather in the clearing first.
  if (scene === pair) return after(does, gather({ ...ux, scene }, kept));
  return { ux: { ...ux, scene, place: alone("closed"), invite: undefined }, kept: scene ? kept : without(kept, "solo"), does: [...does, { k: "begin" }] };
}
function resume(ux: Ux, kept: Kept, kind: RunKind): Next {
  const run = kind === "pair" ? kept.pair : kept.solo;
  if (!run) return { ux, kept, does: [] };
  // It stands still until they have found themselves on the screen.
  if (run.whole) return { ux: { ...ux, place: alone("open") }, kept, does: [{ k: "stand", kind }] };
  return { ux: { ...ux, place: alone("closed") }, kept, does: [{ k: "resume", kind }] };
}
// The game that was kept can't be shown after all. The checkpoint is still there.
function spoiled(ux: Ux, kept: Kept, kind: RunKind): Next {
  const run = kind === "pair" ? kept.pair : kept.solo;
  if (ux.place.at === "title") return { ux: { ...ux, place: { at: "title", stopped: false } }, kept, does: [{ k: "lay", land: "same" }] };
  if (run) return { ux: { ...ux, place: alone("closed") }, kept, does: [{ k: "lay", land: "same" }, { k: "resume", kind }] };
  return choices({ ux, kept, does: [{ k: "lay", land: "same" }] });
}
// The player gives up a run for this.
function carryOn(ux: Ux, kept: Kept, plan: Plan): Next {
  switch (plan.does) {
    case "start": return start(ux, kept, plan.scene);
    case "companion": return enlist(ux, without(kept, "pair"));
    case "call": return call(ux, { ...kept, seat: undefined }, plan.call);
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
      return home(ux, kept);
    case "fight": return { ux: { ...ux, place: { ...place, menu: place.menu === "open" ? "closed" : "open" } }, kept, does: [] };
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
  const { place } = ux, aim = aimOf(ux);
  if (!aim) return { ux, kept, does: [] };
  const goesOn = place.at === "fight" || place.at === "clearing" && goesBack(aim, kept);
  return { ux, kept: !goesOn && seatIn(kept, codeOf(aim)) ? { ...kept, seat: undefined } : kept, does: [{ k: "hang up", leave: !goesOn }] };
}
function quit(ux: Ux, kept: Kept): Next {
  const left = hangUp(ux, kept);
  return left.does.length ? { ...left, does: [...left.does, { k: "lay", land: "same" }] } : left;
}

// ---- The clearing
function gather(ux: Ux, kept: Kept): Next {
  const { can, invite } = ux, online = can.online.is === "yes", next: Next = { ux, kept, does: online ? [{ k: "rouse" }] : [] };
  if (!online || !invite) return choices(next);
  // This browser was there a moment ago.
  const seat = seatIn(kept, invite);
  if (seat) return after(next.does, call(ux, kept, callTo(seat)));
  return on(next, { place: { at: "clearing", sheet: { at: "invited" } } });
}
const choices = (next: Next): Next => on(next, { invite: undefined, place: { at: "clearing", sheet: { at: "choose" } } });
function enlist(ux: Ux, kept: Kept): Next {
  const left = quit(ux, kept);
  return { ux: { ...left.ux, invite: undefined, place: { at: "clearing", sheet: { at: "companion" } } }, kept: left.kept, does: [...left.does, { k: "enlist" }] };
}
// Only one run with somebody else is remembered, so another costs that one.
function call(ux: Ux, kept: Kept, to: Call): Next {
  const own = seatIn(kept, codeOf(to));
  if (wayBack(kept) && !own) return { ux: { ...ux, dialog: { is: "replace", plan: { does: "call", call: to } } }, kept, does: [] };
  return dial(quit(ux, kept), own ? callTo(own) : to);
}
const dial = (next: Next, to: Call): Next => on({ ...next, does: [...next.does, { k: "call" }] }, { invite: undefined, place: { at: "clearing", sheet: { at: "calling", call: to } } });

// This is where the player is now, and whether they could go back to a run there.
function remember(kept: Kept, { code, who }: Room, begun: boolean): Kept {
  const { seat } = kept;
  return seat && seat.code === code && seat.who === who && seat.begun === begun ? kept : { ...kept, seat: { code, who, begun } };
}
// The room that the page is in, or is about to hear.
function roomOf(ux: Ux): Room | undefined {
  const call = callOf(ux), code = call && codeOf(call);
  return call && code ? { who: whoOf(call), code } : undefined;
}
// The server has named the room, and what goes on in it is still to come.
function seated(ux: Ux, kept: Kept, code: string): Next {
  const { place } = ux, call = callOf(ux);
  if (!call) return { ux, kept, does: [] };
  const room: Room = { who: whoOf(call), code }, next: Next = { ux, kept: remember(kept, room, place.at !== "clearing" || goesBack(call, kept)), does: [] };
  return place.at === "clearing" && place.sheet.at === "calling" ? on(next, { place: { at: "clearing", sheet: { at: "calling", call: callTo(room, call.want === "link" ? call.sent : undefined) } } }) : next;
}
// The rules begin a run by themselves, once both are ready.
function begun(ux: Ux, kept: Kept): Next {
  const { place, hidden } = ux, room = roomOf(ux);
  // Nothing may lie over it, as it won't wait.
  const next: Ux = { ...ux, dialog: undefined, place: room ? { at: "fight", room, menu: "closed" } : alone("closed") };
  return { ux: next, kept: room ? remember(kept, room, true) : kept, does: room && hidden && place.at === "clearing" ? [{ k: "chime" }] : [] };
}
function company(ux: Ux, kept: Kept, now: Company): Next {
  const { place } = ux, room = roomOf(ux);
  if (!room) return { ux, kept, does: [] };
  const before = place.at === "clearing" ? place.sheet : undefined, known = before?.at === "room" ? before.mate : undefined;
  const mate: Mate = now.is !== "nobody" ? now : known?.is === "nobody" ? known
    // They were here, and went. Whoever is invited next hasn't heard of it yet.
    : { is: "nobody", left: !!known, sent: before?.at === "calling" && before.call.want === "link" ? before.call.sent : undefined };
  return { ux: { ...ux, place: { at: "clearing", sheet: { at: "room", room, mate } } }, kept: remember(kept, room, false), does: before && now.is === "here" && known?.is !== "here" ? [{ k: "chime" }] : [] };
}
// A list of apps can stay open for long. By then the friend may be there.
function sent(ux: Ux, kept: Kept, code: string, how: Sent): Next {
  const { place } = ux, sheet = place.at === "clearing" ? place.sheet : undefined, stay: Next = { ux, kept, does: [] };
  if (sheet?.at === "calling" && sheet.call.want === "link" && sheet.call.code === code) return on(stay, { place: { at: "clearing", sheet: { at: "calling", call: { ...sheet.call, sent: how } } } });
  if (sheet?.at === "room" && sheet.room.code === code && sheet.mate.is === "nobody") return on(stay, { place: { at: "clearing", sheet: { ...sheet, mate: { ...sheet.mate, sent: how } } } });
  return stay;
}
function refused(ux: Ux, kept: Kept, why: Refusal): Next {
  const call = callOf(ux);
  if (!call) return { ux, kept, does: [] };
  const own = seatIn(kept, codeOf(call)), left = own && why !== "busy" && why !== "version" ? { ...kept, seat: undefined } : kept, does: Deed[] = [{ k: "lay", land: "same" }];
  // The letters lead nowhere.
  if (why === "unknown") return { ux: { ...ux, place: { at: "clearing", sheet: { at: "code", unknown: true } } }, kept: left, does };
  return { ux: { ...ux, place: { at: "clearing", sheet: { at: "refused", call: call.want === "link" ? { ...call, sent: undefined } : call, why } } }, kept: left, does };
}

// Nobody looks at the page. A run on this machine waits.
function unwatched(ux: Ux, kept: Kept): Next {
  const { place } = ux;
  if (place.at !== "fight" || place.room || place.menu !== "closed") return { ux, kept, does: [] };
  return { ux: { ...ux, place: { ...place, menu: "open" } }, kept, does: [] };
}
