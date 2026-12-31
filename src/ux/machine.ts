import { given, placeBehind, seated, stepped, wayBack, type Kept, type Run, type RunKind, type Sent, type Ticket, type Who } from "./kept";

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
  // The address asks for certain land, so a run from other land doesn't come up.
  readonly pinned: boolean;
}

export type Refusal = "unknown" | "full" | "busy" | "version";
type Want = "invite" | "find" | "join" | "return";

// What stands below the clearing.
export type Sheet =
  | { readonly at: "choose"; readonly back?: Ticket; readonly saved?: Run }
  | { readonly at: "code"; readonly unknown: boolean }
  | { readonly at: "invited" }
  // The AI companion walks in.
  | { readonly at: "companion" }
  // The room says the rest.
  | { readonly at: "room" }
  // Something came to nothing. It says why, and how to go on.
  | { readonly at: "over"; readonly why: Refusal; readonly want: Want; readonly who: Who; readonly guest: boolean; readonly begun: boolean; readonly ticket?: Ticket; readonly code?: string };

export type Place =
  // A whole run stands behind the title, stopped.
  | { readonly at: "title"; readonly run?: Run }
  | { readonly at: "clearing"; readonly sheet: Sheet }
  // After a night in the grass the player only watches at first.
  | { readonly at: "fight"; readonly menu: "closed" | "open" | "leaving"; readonly night: boolean }
  // The camera still follows the fall until it is over. After one that nobody
  // saw there is no night to come.
  | { readonly at: "fallen"; readonly over: boolean; readonly seen: boolean };

export type Dialog =
  | { readonly is: "settings" }
  | { readonly is: "scenes" }
  // Starting this scene costs a run: the one on the screen, or one that is kept.
  | { readonly is: "replace"; readonly scene: Scene; readonly named?: string; readonly kept?: Run }
  | { readonly is: "encyclopedia"; readonly entry?: string };

// The room that this page calls or sits in, and what is known of it.
export interface Room {
  readonly want: Want;
  readonly who: Who;
  readonly code?: string;
  readonly token?: string;
  readonly seat?: 0 | 1;
  // A server that sleeps takes a while to answer.
  readonly line: "calling" | "asleep" | "unreachable" | "there";
  // The room's game has been on the screen.
  readonly been: boolean;
  readonly begun: boolean;
  readonly sent?: Sent;
  // The link itself, for a browser that can neither share nor copy it.
  readonly spelled?: string;
  // The code was typed in, so that is where a wrong one leads back to.
  readonly typed: boolean;
  // Somebody else's invite led here.
  readonly guest: boolean;
  // Who else is here. Nobody has looked yet if it says nothing.
  readonly mate?: "none" | "here" | "away" | "left";
  readonly mine: boolean;
  readonly theirs: boolean;
  // After both have fallen: who wants to play again.
  readonly again: boolean;
  readonly theirAgain: boolean;
  // The run began while nobody looked at the page.
  readonly unseen: boolean;
}

export interface Ux {
  readonly can: Can;
  readonly boot: "loading" | "ready";
  readonly scene: Scene;
  readonly place: Place;
  readonly dialog?: Dialog;
  readonly room?: Room;
  // The code of the invite in the address, for as long as it is there.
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
  | { readonly k: "sent"; readonly code: string; readonly how: Sent } | { readonly k: "spelled"; readonly code: string; readonly url: string }
  // The run on this machine. A kept game may turn out to be spoiled.
  | { readonly k: "fell"; readonly seen: boolean } | { readonly k: "settled" } | { readonly k: "woke" } | { readonly k: "spoiled"; readonly kind: RunKind }
  // The room
  | { readonly k: "seat"; readonly code: string; readonly token: string; readonly seat: 0 | 1 }
  | { readonly k: "line"; readonly is: Room["line"] }
  | { readonly k: "refused"; readonly why: Refusal }
  // The same place was opened in another tab. The latest one has it.
  | { readonly k: "elsewhere" }
  // The run on the screen has begun, or it is another one than a moment ago.
  | { readonly k: "begun" }
  | { readonly k: "company"; readonly mate: "none" | "here" | "away"; readonly mine: boolean; readonly theirs: boolean }
  | { readonly k: "again"; readonly mine: boolean; readonly theirs: boolean };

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
  | { readonly k: "call"; readonly want: Want; readonly code?: string; readonly token?: string }
  // The place is kept for them, or it isn't.
  | { readonly k: "hang up"; readonly leave: boolean }
  // Nobody will go back to the game that was kept from a room.
  | { readonly k: "drop copy" }
  | { readonly k: "again" } | { readonly k: "share"; readonly code: string } | { readonly k: "chime" }
  | { readonly k: "sound"; readonly to: "on" | "off" } | { readonly k: "reload" };

export interface Next { readonly ux: Ux; readonly kept: Kept; readonly does: readonly Deed[] }

// ---- Opening a page
export interface Address { readonly scene?: string; readonly invite?: string; readonly entry?: string }
export function open(can: Can, { scene, invite, entry }: Address): Ux {
  return {
    can, boot: "loading", scene, place: { at: "title", run: undefined }, dialog: undefined, room: undefined,
    invite, entry, hidden: false, sound: "on",
  };
}
// Reloading the page brings the same thing back.
export function addressOf({ can, scene, invite, entry, dialog }: Ux): Address {
  return { scene: can.pick ? scene : undefined, invite, entry: dialog?.is === "encyclopedia" ? dialog.entry : entry };
}

// ---- Asking about a state
export const campaign = (scene: Scene) => !scene || scene === pair;
export const kindOf = (scene: Scene): RunKind => scene === pair ? "pair" : "solo";
// A whole run is there, though stopped. Something else would replace it.
const midway = ({ place }: Ux) => place.at === "title" ? !!place.run?.whole : place.at === "fight" && place.menu !== "closed";
// On a computer the player may wait for somebody in another tab. A phone soon
// stops a hidden page, and nobody should fight unseen. The room then keeps the
// place, and protects the fighter.
export const asleep = ({ hidden, room, place, can }: Ux) => hidden && !!room && (place.at !== "clearing" || can.touch);
const ticketOf = ({ code, token, who, sent, guest, begun }: Room): Ticket | undefined =>
  code && token ? { code, token, who, sent, guest, begun } : undefined;

// ---- One step
export function step(ux: Ux, now: Happening, kept: Kept): Next {
  const { place, dialog, room } = ux, stay: Next = { ux, kept, does: [] };
  // While something lies over the page, or before it is there, nothing under it
  // can be pressed.
  const covered = !!dialog || ux.boot !== "ready";
  switch (now.k) {
    case "loaded": return loaded(ux, kept);
    case "shown": return ux.boot === "loading" ? on(stay, { boot: "ready" }) : stay;
    case "reload": return { ux, kept, does: [{ k: "reload" }] };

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
    case "replace": return dialog?.is === "replace" ? start({ ...ux, dialog: undefined }, kept, dialog.scene) : stay;
    case "sound": {
      if (ux.boot !== "ready") return stay;
      const to = ux.sound === "on" ? "off" : "on";
      return { ux: { ...ux, sound: to }, kept, does: [{ k: "sound", to }] };
    }
    case "heard": return on(stay, { sound: now.sound });

    // The clearing
    case "invite": return call(ux, kept, "invite");
    case "find": return call(ux, kept, "find");
    case "companion": {
      if (place.at !== "clearing") return stay;
      const next = quit(ux, kept);
      // It costs the run that waits with the companion, so the player should
      // see that there is one.
      if (kept.pair && place.sheet.at !== "choose") return choices(next.ux, next.kept, next.does);
      return { ux: { ...answered(next.ux), place: { at: "clearing", sheet: { at: "companion" } } }, kept: { ...next.kept, pair: undefined }, does: [...next.does, { k: "enlist" }] };
    }
    case "resume": return place.at === "clearing" && place.sheet.at === "choose" ? resume(ux, kept, "pair") : stay;
    case "return": return place.at === "clearing" && place.sheet.at === "choose" && place.sheet.back ? call(ux, kept, "return", place.sheet.back) : stay;
    case "code": return place.at === "clearing" ? on(stay, { place: { at: "clearing", sheet: { at: "code", unknown: false } } }) : stay;
    case "enter": return place.at === "clearing" && place.sheet.at === "code" ? follow(ux, kept, now.code, true) : stay;
    case "accept": return ux.invite && place.at === "clearing" && place.sheet.at === "invited" ? follow(ux, kept, ux.invite, false) : stay;
    case "choose": {
      if (place.at !== "clearing" || place.sheet.at !== "over") return stay;
      const { ticket } = place.sheet;
      // The room still keeps the place that the page was too old for. It is
      // there for whoever follows the invite again, but a reload stays here.
      return choices(ux, ticket ? { ...kept, tab: undefined } : kept);
    }
    case "retry": return place.at === "clearing" && place.sheet.at === "over" ? call(ux, kept, place.sheet.want, place.sheet.ticket, place.sheet.code, false, place.sheet.guest) : stay;
    case "ready": return room ? { ux, kept, does: [{ k: "ready", on: now.on }] } : stay;
    case "send": return room?.code ? { ux, kept, does: [{ k: "share", code: room.code }] } : stay;
    // The run may have begun while the list of apps was open.
    case "sent": return room?.code === now.code && !room.begun ? note(ux, kept, { ...room, sent: now.how }) : stay;
    case "spelled": return room?.code === now.code && !room.begun ? on(stay, { room: { ...room, spelled: now.url } }) : stay;

    // The page itself
    case "hidden": {
      const next = { ...ux, hidden: now.on, room: room && !now.on ? { ...room, unseen: false } : room };
      return now.on ? unwatched(next, kept) : { ux: next, kept, does: [] };
    }
    case "blurred": return unwatched(ux, kept);

    // The run
    case "fell": {
      // There is no night together, only another run that both have to ask for.
      const next = { ...ux, place: { at: "fallen" as const, over: !now.seen, seen: now.seen && !room } };
      return { ux: next, kept: campaign(ux.scene) && !room ? without(kept, kindOf(ux.scene)) : kept, does: [] };
    }
    case "settled": return place.at === "fallen" ? on(stay, { place: { at: "fallen", over: true, seen: place.seen } }) : stay;
    case "woke": return place.at === "fight" ? on(stay, { place: { at: "fight", menu: place.menu, night: false } }) : stay;
    case "spoiled": return spoiled(ux, kept, now.kind);

    // The room
    case "seat": {
      if (!room) return stay;
      // From here on it is the ticket that leads back, and no longer the link.
      return note({ ...ux, invite: undefined }, kept, { ...room, code: now.code, token: now.token, seat: now.seat, typed: false });
    }
    case "line": {
      if (!room) return stay;
      // After a fall, who is there and who asks for another run is told anew
      // once the room can be heard again.
      const there = now.is === "there", mate = there || place.at === "clearing" ? room.mate : undefined;
      return on(stay, { room: { ...room, line: now.is, been: room.been || there, mate, again: there && room.again, theirAgain: there && room.theirAgain } });
    }
    case "refused": return refused(ux, kept, now.why);
    case "elsewhere": {
      if (!room) return stay;
      return choices({ ...ux, room: undefined }, { ...kept, tab: undefined }, [{ k: "hang up", leave: false }, { k: "lay", land: place.at === "clearing" ? "same" : "new" }]);
    }
    case "begun": return begun(ux, kept);
    case "company": return company(ux, kept, now.mate, now.mine, now.theirs);
    case "again": return room ? on(stay, { room: { ...room, again: now.mine, theirAgain: now.theirs } }) : stay;
  }
}

const on = ({ kept, ux, does }: Next, change: Partial<Ux>): Next => ({ ux: { ...ux, ...change }, kept, does });
const without = (kept: Kept, kind: RunKind): Kept => kind === "solo" ? { ...kept, solo: undefined } : { ...kept, pair: undefined };
const fighting = (): Place => ({ at: "fight", menu: "closed", night: false });

// ---- Starting
// An invitation or a place in a room comes before the run that was left here,
// and leads straight to the clearing.
function loaded(ux: Ux, kept: Kept): Next {
  const { scene, entry } = ux;
  if (scene === pair && (interrupted(ux, kept) || invited(ux))) return gather({ ...ux, entry: undefined }, kept);
  const run = ux.can.pinned ? undefined : scene === pair ? kept.pair : scene ? undefined : kept.solo, whole = !!run?.whole;
  const place: Place = { at: "title", run: scene && !whole ? undefined : run };
  return { ux: { ...ux, place, entry: undefined, dialog: entry ? { is: "encyclopedia", entry } : undefined }, kept, does: whole ? [{ k: "stand", kind: kindOf(scene) }] : [] };
}
function go(ux: Ux, kept: Kept): Next {
  const { place, room, scene, can } = ux;
  switch (place.at) {
    case "title":
      if (place.run?.whole) return { ux: { ...ux, place: fighting() }, kept, does: [] };
      if (scene && scene === can.begins) return start(ux, kept, scene);
      if (place.run) return resume(ux, kept, "solo");
      return askForNew(ux, kept);
    case "fight": return place.menu === "closed" ? { ux, kept, does: [] } : { ux: { ...ux, place: { at: "fight", menu: "closed", night: place.night } }, kept, does: [] };
    case "fallen":
      if (!place.over) return { ux, kept, does: [] };
      // The room has to hear of it, and once is enough.
      if (room) return room.again || room.line !== "there" ? { ux, kept, does: [] } : { ux: { ...ux, room: { ...room, again: true } }, kept, does: [{ k: "again" }] };
      if (campaign(scene) && place.seen) return { ux: { ...ux, place: { at: "fight", menu: "closed", night: true } }, kept, does: [{ k: "night" }] };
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
  const waits = !scene && ux.scene ? kept.solo : undefined;
  if (!waits && !midway(ux) && (scene || !kept.solo)) return start(ux, kept, scene);
  return { ux: { ...ux, dialog: { is: "replace", scene, named, kept: waits ?? (midway(ux) ? undefined : kept.solo) } }, kept, does: [] };
}
function start(ux: Ux, kept: Kept, scene: Scene): Next {
  const { place } = ux, waits = place.at === "title" && !place.run;
  // The title already shows the land of the run that is about to begin.
  const does: Deed[] = !waits ? [{ k: "lay", land: "new" }] : scene !== ux.scene ? [{ k: "lay", land: "same" }] : [];
  const next = { ...ux, scene, place: fighting(), invite: scene === pair ? ux.invite : undefined };
  // Two fighters gather in the clearing first.
  if (scene === pair) return after(does, gather(next, kept));
  return { ux: next, kept: scene ? kept : without(kept, "solo"), does: [...does, { k: "begin" }] };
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
  if (ux.place.at === "title") return { ux: { ...ux, place: { at: "title", run: kind === "solo" ? run : undefined } }, kept, does: [{ k: "lay", land: "same" }] };
  if (run) return { ux: { ...ux, place: fighting() }, kept, does: [{ k: "lay", land: "same" }, { k: "resume", kind }] };
  return choices(ux, kept, [{ k: "lay", land: "same" }]);
}
const after = (does: readonly Deed[], next: Next): Next => ({ ...next, does: [...does, ...next.does] });

// ---- One step back, and out
function back(ux: Ux, kept: Kept): Next {
  const { place, room, scene } = ux;
  switch (place.at) {
    case "title": return { ux, kept, does: [] };
    case "clearing": {
      if (room || place.sheet.at === "companion") {
        const next = quit(ux, kept);
        return choices(next.ux, next.kept, [...next.does, { k: "lay", land: "same" }]);
      }
      if (place.sheet.at !== "choose") return choices(ux, kept);
      return { ux: { ...ux, place: { at: "title", run: undefined } }, kept, does: [{ k: "lay", land: "same" }] };
    }
    case "fight": return { ux: { ...ux, place: { at: "fight", menu: place.menu === "open" ? "closed" : "open", night: place.night } }, kept, does: [] };
    case "fallen": return place.over && scene === pair ? leave(ux, kept) : { ux, kept, does: [] };
  }
}
// Out of the run: to the title, or for a run for two to the clearing.
function leave(ux: Ux, kept: Kept): Next {
  const { place, scene } = ux;
  if (place.at !== "fight" && place.at !== "fallen") return { ux, kept, does: [] };
  if (scene === pair) {
    const out = stepOut(ux, kept);
    return after([...out.does, { k: "lay", land: "new" }], gather(out.ux, out.kept));
  }
  if (place.at === "fight") return { ux: { ...ux, place: { at: "title", run: { whole: true } } }, kept, does: [] };
  return { ux: { ...ux, place: { at: "title", run: undefined } }, kept, does: [{ k: "lay", land: "new" }] };
}
// While the run goes on, the player's place in it is kept.
function stepOut(ux: Ux, kept: Kept): Next {
  const { room, place } = ux;
  if (!room) return { ux, kept, does: [] };
  return place.at === "fight" ? hangUp(ux, kept, true) : hangUp(ux, kept, false);
}
// Leaves the room for good, unless it holds a run.
const quit = (ux: Ux, kept: Kept): Next => ux.room ? hangUp(ux, kept, ux.room.begun) : { ux, kept, does: [] };
function hangUp(ux: Ux, kept: Kept, keep: boolean): Next {
  const room = ux.room!, ticket = ticketOf(room), next = { ...ux, room: undefined };
  if (keep) return { ux: next, kept: ticket ? stepped(kept, ticket) : kept, does: [{ k: "hang up", leave: false }] };
  // On a line that is down the room doesn't hear of it, and goes on keeping
  // their place. Whoever follows the same invite again has to come back to it.
  const unheard = room.line !== "there" && !room.begun && kept.last?.token === room.token;
  return { ux: next, kept: unheard ? { ...kept, tab: undefined } : given(kept, room.token), does: room.begun ? [{ k: "hang up", leave: true }, { k: "drop copy" }] : [{ k: "hang up", leave: true }] };
}

// ---- The clearing
// This same tab was in a room a moment ago.
const interrupted = ({ can, invite }: Ux, { tab }: Kept) => can.online && !!tab && (!invite || tab.code === invite);
const invited = ({ can, invite }: Ux) => can.online && !!invite;
// An invite link is followed once, and after that the player chooses for
// themselves. A reload shouldn't follow it again either.
const answered = (ux: Ux): Ux => ({ ...ux, invite: undefined });

function gather(ux: Ux, kept: Kept): Next {
  const rouse: Deed[] = ux.can.online ? [{ k: "rouse" }] : [];
  if (interrupted(ux, kept)) return after(rouse, call({ ...ux, place: { at: "clearing", sheet: { at: "room" } } }, kept, "return", kept.tab));
  if (invited(ux)) return { ux: { ...ux, place: { at: "clearing", sheet: { at: "invited" } } }, kept, does: rouse };
  return choices(ux, kept, rouse);
}
function choices(ux: Ux, kept: Kept, does: readonly Deed[] = []): Next {
  const sheet: Sheet = { at: "choose", back: ux.can.online ? wayBack(kept) : undefined, saved: kept.pair };
  return { ux: { ...answered(ux), place: { at: "clearing", sheet } }, kept, does };
}
// Where a friend's invite leads. The player may have a place there already.
function follow(ux: Ux, kept: Kept, code: string, typed: boolean): Next {
  const own = placeBehind(code, kept);
  return own ? call(ux, kept, "return", own) : call(ux, kept, "join", undefined, code, typed);
}
function call(ux: Ux, kept: Kept, want: Want, ticket?: Ticket, code?: string, typed = false, guest = want === "join"): Next {
  if (!ux.can.online || ux.place.at !== "clearing") return { ux, kept, does: [] };
  const left = quit(ux, kept), next = want === "join" ? left.ux : answered(left.ux);
  const room: Room = {
    want, who: ticket?.who ?? (want === "find" ? "partner" : "friend"), code: ticket?.code ?? code, token: ticket?.token, seat: undefined,
    line: "calling", been: false, begun: !!ticket?.begun, sent: ticket?.sent, spelled: undefined, typed,
    guest: ticket ? !!ticket.guest : guest, mate: undefined, mine: false, theirs: false, again: false, theirAgain: false, unseen: false,
  };
  const copy: Deed[] = ticket || wayBack(left.kept) ? [] : [{ k: "drop copy" }];
  return { ux: { ...next, room, place: { at: "clearing", sheet: { at: "room" } } }, kept: left.kept,
    does: [...left.does, ...copy, { k: "call", want, code: room.code, token: room.token }] };
}
// Something about the room that the player should be told even after a reload.
function note(ux: Ux, kept: Kept, room: Room): Next {
  const ticket = ticketOf(room);
  return { ux: { ...ux, room }, kept: ticket ? seated(kept, ticket) : kept, does: [] };
}
function company(ux: Ux, kept: Kept, mate: "none" | "here" | "away", mine: boolean, theirs: boolean): Next {
  const { room, place } = ux;
  if (!room) return { ux, kept, does: [] };
  if (place.at !== "clearing") return { ux: { ...ux, room: { ...room, mate, mine: false, theirs: false } }, kept, does: [] };
  if (mate === "none" && (room.mate === "here" || room.mate === "away")) {
    // They were here, and went. Whoever is invited next hasn't heard of it yet.
    return note(ux, kept, { ...room, mate: "left", mine, theirs: false, sent: undefined, spelled: undefined });
  }
  const news: Room = { ...room, mate: mate === "none" && room.mate === "left" ? "left" : mate, mine, theirs };
  // Whoever walks in to somebody already knows that they are there.
  const chimes = mate === "here" && room.mate !== "here" && (room.seat === 0 || !!room.mate);
  return { ux: { ...ux, room: news }, kept, does: chimes ? [{ k: "chime" }] : [] };
}
// The rules begin a run by themselves, once both are ready.
function begun(ux: Ux, kept: Kept): Next {
  const { place, room, hidden } = ux;
  // Nothing may lie over it, as it won't wait.
  const next: Ux = { ...ux, place: fighting(), dialog: undefined };
  if (!room) return { ux: next, kept, does: [] };
  const unseen = hidden && place.at === "clearing";
  // Whatever belonged to the clearing is over: who was there and ready, and the invite.
  return after(unseen ? [{ k: "chime" }] : [], note(next, kept, {
    ...room, begun: true, want: "return", unseen: room.unseen || unseen, mate: undefined, mine: false, theirs: false, sent: undefined, spelled: undefined, again: false, theirAgain: false,
  }));
}

// ---- Something came to nothing
function refused(ux: Ux, kept: Kept, why: Refusal): Next {
  const { room, place } = ux;
  if (!room) return { ux, kept, does: [] };
  const { who, begun, code, been, typed, guest } = room, ticket = ticketOf(room), want = ticket ? "return" : room.want;
  const land: Deed[] = place.at !== "clearing" ? [{ k: "lay", land: "new" }] : been ? [{ k: "lay", land: "same" }] : [];
  const out: Ux = { ...ux, room: undefined, place: { at: "clearing", sheet: { at: "room" } } }, left = given(kept, room.token);
  if (why === "unknown" && !begun) {
    // Their place in the clearing has run out, but not what they came for:
    // whoever was found or invited may still be there, or come.
    if (ticket && who === "partner") return after(land, call(out, left, "find"));
    if (ticket && code) return after(land, call(out, left, "join", undefined, code, false, guest));
    if (typed) return { ux: { ...out, place: { at: "clearing", sheet: { at: "code", unknown: true } } }, kept: left, does: land };
  }
  // The place itself is still theirs if only the page or the server is in the way.
  const holds = why === "busy" || why === "version", sheet: Sheet = { at: "over", why, want, who, guest, begun, ticket: holds ? ticket : undefined, code };
  // A reload brings the newest page, which should lead to the same place.
  const invite = why === "version" && want === "join" ? code : ux.invite;
  return { ux: { ...out, invite, place: { at: "clearing", sheet } }, kept: !holds ? left : ticket && why === "version" ? seated(kept, ticket) : kept, does: land };
}

// Nobody looks at the page. A run on this machine waits.
function unwatched(ux: Ux, kept: Kept): Next {
  const { place, room } = ux;
  if (room || place.at !== "fight" || place.menu !== "closed") return { ux, kept, does: [] };
  return { ux: { ...ux, place: { at: "fight", menu: "open", night: place.night } }, kept, does: [] };
}
