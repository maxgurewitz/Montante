import { wayBack, type Kept } from "./kept";
import { offered, pair, type Happening, type Mate, type Room, type Scene, type Sheet, type Ux } from "./machine";

// What the page shows of a state, and of what it remembers: which menu, sheet or dialog, and every button
// with what it says to the machine when it is pressed. The page draws exactly
// this, and the checks press exactly these. The words for it are in words.ts.

export type WayId =
  | "action" | "new-run" | "together" | "main-menu" | "encyclopedia-open" | "settings-open" | "sound-toggle"
  | "waiting-back" | "return" | "resume" | "invite" | "find" | "companion" | "code-in" | "accept" | "ready" | "not-yet" | "send" | "retry" | "reload" | "choose"
  | "scene" | "entry" | "done" | "cancel" | "confirm-new";
// One way on from where the player is. The main one is what most people came
// for, and a link is for the few who need something else.
export interface Way { readonly id: WayId; readonly look?: "main" | "plain" | "link"; readonly says: Happening }

export type MenuId =
  // The title, with nothing to go on with, a checkpoint, or a whole run behind it.
  | "title" | "checkpoint" | "stopped"
  | "paused" | "paused-together" | "menu" | "leaving"
  | "fallen" | "both-fallen" | "fallen-together";
export type SheetId =
  | "choose" | "code" | "wrong-code" | "invited" | "companion" | "calling"
  | "inviting" | "sent" | "spelled" | "friend-left" | "finding" | "partner-left"
  | "here" | "mine" | "theirs" | "closing" | "away"
  // The server said no.
  | "busy" | "outdated" | "taken";

interface MenuLook { readonly is: MenuId; readonly ways: readonly Way[] }
export interface SheetLook {
  readonly is: SheetId;
  readonly ways: readonly Way[];
  // To tell somebody who can't open a link.
  readonly code?: string;
  // Where a link has led the page.
  readonly server?: string;
}
interface DialogLook { readonly is: "settings" | "scenes" | "replace" | "encyclopedia"; readonly ways: readonly Way[] }
// What the page is doing. Online, the fight goes on behind a pause.
export type Mode = "ready" | "menu" | "playing" | "paused" | "dying" | "dead";
export interface Look { readonly mode: Mode; readonly menu?: MenuLook; readonly sheet?: SheetLook; readonly dialog?: DialogLook }

const way = (id: WayId, says: Happening, look?: Way["look"]): Way => ({ id, look, says });

export function modeOf({ place }: Ux): Mode {
  switch (place.at) {
    case "title": return place.stopped ? "menu" : "ready";
    case "clearing": return "playing";
    case "fight": return place.menu === "closed" ? "playing" : "paused";
    case "fallen": return place.over ? "dead" : "dying";
  }
}
export function look(ux: Ux, kept: Kept): Look {
  const { place } = ux;
  return { mode: modeOf(ux), menu: menu(ux, kept), sheet: place.at === "clearing" ? sheet(ux, place.sheet, kept) : undefined, dialog: dialog(ux) };
}

function menu(ux: Ux, kept: Kept): MenuLook | undefined {
  const { place, scene, can } = ux;
  const go = way("action", { k: "go" }, "main"), leave = way("main-menu", { k: "leave" }), fresh = way("new-run", { k: "new" });
  switch (place.at) {
    case "title": {
      // A study that a test page has picked is for one alone.
      const together = scene ? [] : [way("together", { k: "together" })];
      return place.stopped ? { is: "stopped", ways: [go, fresh, ...together] } : offered(ux, kept) ? { is: "checkpoint", ways: [go, fresh, ...together] } : { is: "title", ways: [go, ...together] };
    }
    case "clearing": return undefined;
    case "fight":
      if (place.menu === "closed") return undefined;
      if (place.menu === "leaving") return { is: "leaving", ways: [go, leave] };
      if (place.room) return { is: "menu", ways: [go, leave] };
      if (scene === pair) return { is: "paused-together", ways: [go, leave] };
      return { is: "paused", ways: can.pick ? [go, fresh, leave] : [go, leave] };
    case "fallen":
      if (!place.over) return undefined;
      if (place.room) return { is: "fallen-together", ways: [leave] };
      return { is: scene === pair ? "both-fallen" : "fallen", ways: [go, leave] };
  }
}

function sheet({ can: { online } }: Ux, now: Sheet, kept: Kept): SheetLook {
  const withCompanion = way("companion", { k: "companion" }), server = online.is === "yes" ? online.stranger : undefined;
  switch (now.at) {
    case "companion": return { is: "companion", ways: [] };
    case "code": return { is: now.unknown ? "wrong-code" : "code", ways: [] };
    case "invited": return { is: "invited", ways: [way("accept", { k: "accept" }, "main")], server };
    case "calling": return { is: "calling", ways: [withCompanion] };
    case "refused": return turnedAway(now.why);
    case "room": return inRoom(now.room, now.mate);
    case "choose": return online.is === "no" ? { is: "choose", ways: [...(kept.pair ? [way("resume", { k: "resume" })] : []), withCompanion] } : {
      is: "choose", server, ways: [
        ...(wayBack(kept) ? [way("return", { k: "return" })] : []),
        ...(kept.pair ? [way("resume", { k: "resume" })] : []),
        way("invite", { k: "invite" }), way("find", { k: "find" }), withCompanion, way("code-in", { k: "code" }, "link"),
      ],
    };
  }
}
function turnedAway(why: "busy" | "version" | "full"): SheetLook {
  const chooseElse = way("choose", { k: "choose" });
  switch (why) {
    case "busy": return { is: "busy", ways: [way("retry", { k: "retry" }, "main"), chooseElse] };
    case "version": return { is: "outdated", ways: [way("reload", { k: "reload" }, "main"), chooseElse] };
    case "full": return { is: "taken", ways: [way("invite", { k: "invite" }, "main"), chooseElse] };
  }
}
function inRoom({ who, code }: Room, mate: Mate): SheetLook {
  const ready = way("ready", { k: "ready", on: true }, "main"), notYet = way("not-yet", { k: "ready", on: false }, "plain");
  switch (mate.is) {
    case "away": return { is: "away", ways: [mate.mine ? notYet : ready] };
    case "here":
      if (mate.mine) return mate.theirs ? { is: "closing", ways: [] } : { is: "mine", ways: [notYet] };
      return { is: mate.theirs ? "theirs" : "here", ways: [ready] };
    case "nobody": {
      const { left, sent } = mate;
      if (who === "partner") return { is: left ? "partner-left" : "finding", ways: [way("invite", { k: "invite" }), way("companion", { k: "companion" })] };
      if (sent === "spelled") return { is: "spelled", ways: [], code };
      return { is: sent ? "sent" : left ? "friend-left" : "inviting", ways: [way("send", { k: "send" }, sent ? "plain" : "main")], code };
    }
  }
}

function dialog({ dialog: now }: Ux): DialogLook | undefined {
  if (!now) return undefined;
  switch (now.is) {
    case "settings": return { is: "settings", ways: [way("done", { k: "close" })] };
    case "encyclopedia": return { is: "encyclopedia", ways: [way("done", { k: "close" })] };
    case "scenes": return { is: "scenes", ways: [way("cancel", { k: "close" })] };
    case "replace": return { is: "replace", ways: [way("cancel", { k: "close" }), way("confirm-new", { k: "replace" })] };
  }
}

// ---- What can be pressed
// Escape and the pause button do the same as this, wherever they do anything.
const backWay = () => way("waiting-back", { k: "back" });
const pickWay = (scene: Scene, named?: string) => way("scene", { k: "pick", scene, named });
const turnWay = (entry: string) => way("entry", { k: "turn", entry });
export const preferences = () => [way("encyclopedia-open", { k: "encyclopedia" }), way("settings-open", { k: "settings" }), way("sound-toggle", { k: "sound" })];
// Everything on the page that can be pressed right now. A dialog keeps the rest
// from the player.
export function pressable({ menu, sheet, dialog }: Look, scenes: readonly Scene[], entries: readonly string[]): Way[] {
  if (dialog?.is === "scenes") return [...scenes.map(scene => pickWay(scene)), ...dialog.ways];
  if (dialog?.is === "encyclopedia") return [...entries.map(entry => turnWay(entry)), ...dialog.ways];
  if (dialog) return [...dialog.ways];
  if (sheet) return [...sheet.ways, backWay()];
  if (!menu) return [];
  return [...preferences(), ...menu.ways];
}
