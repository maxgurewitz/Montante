import { pair, type Happening, type Room, type Scene, type Sheet, type Ux } from "./machine";

// What the page shows of a state: which menu, sheet or dialog, and every button
// with what it says to the machine when it is pressed. The page draws exactly
// this, and the checks press exactly these. The words for it are in words.ts.

export type WayId =
  | "action" | "new-run" | "main-menu" | "encyclopedia-open" | "settings-open" | "sound-toggle"
  | "waiting-back" | "return" | "resume" | "invite" | "find" | "companion" | "code-in" | "accept" | "ready" | "not-yet" | "send" | "retry" | "reload" | "choose"
  | "scene" | "entry" | "done" | "cancel" | "confirm-new";
// One way on from where the player is. The main one is what most people came
// for, and a link is for the few who need something else.
export interface Way { readonly id: WayId; readonly look?: "main" | "plain" | "link"; readonly says: Happening }

export type MenuId =
  // The title, with nothing to go on with, a checkpoint, or a whole run behind it.
  | "title" | "checkpoint" | "stopped"
  | "paused" | "paused-together" | "menu" | "leaving"
  | "fallen" | "both-fallen";
export type SheetId =
  | "choose" | "code" | "wrong-code" | "invited" | "companion"
  // The room is called, and hasn't answered for a while.
  | "calling" | "slow"
  | "inviting" | "sent" | "spelled" | "friend-left" | "finding" | "partner-left"
  | "here" | "mine" | "theirs" | "closing" | "away"
  // Something came to nothing.
  | "busy" | "older" | "outdated" | "run-over" | "my-invite-over" | "invite-over" | "taken";

interface MenuLook {
  readonly is: MenuId;
  readonly ways: readonly Way[];
  // Playing again was asked for, and somebody else has to answer.
  readonly waiting: boolean;
}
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
    case "title": return place.run?.whole ? "menu" : "ready";
    case "clearing": return "playing";
    case "fight": return place.menu === "closed" ? "playing" : "paused";
    case "fallen": return place.over ? "dead" : "dying";
  }
}
export function look(ux: Ux): Look {
  const { place } = ux;
  return { mode: modeOf(ux), menu: menu(ux), sheet: place.at === "clearing" ? sheet(ux, place.sheet) : undefined, dialog: dialog(ux) };
}

function menu({ place, room, scene, can }: Ux): MenuLook | undefined {
  const go = way("action", { k: "go" }, "main"), leave = way("main-menu", { k: "leave" }), fresh = way("new-run", { k: "new" });
  switch (place.at) {
    case "title":
      if (!place.run) return { is: "title", ways: [go], waiting: false };
      return { is: place.run.whole ? "stopped" : "checkpoint", ways: [go, fresh], waiting: false };
    case "clearing": return undefined;
    case "fight":
      if (place.menu === "closed") return undefined;
      if (place.menu === "leaving") return { is: "leaving", ways: [go, leave], waiting: false };
      if (room) return { is: "menu", ways: [go, leave], waiting: false };
      if (scene === pair) return { is: "paused-together", ways: [go, leave], waiting: false };
      return { is: "paused", ways: can.pick ? [go, fresh, leave] : [go, leave], waiting: false };
    case "fallen":
      if (!place.over) return undefined;
      return { is: scene === pair ? "both-fallen" : "fallen", ways: [go, leave], waiting: !!room && (room.again || room.line !== "there") };
  }
}

function sheet({ can, room }: Ux, now: Sheet): SheetLook {
  const instead = way("invite", { k: "invite" }, "main"), chooseElse = way("choose", { k: "choose" });
  switch (now.at) {
    case "companion": return { is: "companion", ways: [] };
    case "code": return { is: now.unknown ? "wrong-code" : "code", ways: [] };
    case "invited": return { is: "invited", ways: [way("accept", { k: "accept" }, "main")], server: can.stranger };
    case "room": return room ? inRoom(room) : { is: "calling", ways: [] };
    case "choose": return {
      is: "choose", server: can.stranger, ways: [
        ...(now.back ? [way("return", { k: "return" })] : []),
        ...(now.saved ? [way("resume", { k: "resume" })] : []),
        ...(can.online ? [way("invite", { k: "invite" }), way("find", { k: "find" })] : []),
        way("companion", { k: "companion" }),
        ...(can.online ? [way("code-in", { k: "code" }, "link")] : []),
      ],
    };
    case "over":
      if (now.why === "busy") return { is: "busy", ways: [way("retry", { k: "retry" }, "main"), chooseElse] };
      if (now.why === "version") return { is: now.guest || now.begun ? "older" : "outdated", ways: [way("reload", { k: "reload" }, "main"), chooseElse] };
      if (now.begun) return { is: "run-over", ways: [instead, chooseElse] };
      return { is: now.why === "full" ? "taken" : now.guest ? "invite-over" : "my-invite-over", ways: [instead, chooseElse] };
  }
}
function inRoom({ who, line, mate, mine, theirs, sent, spelled, code }: Room): SheetLook {
  const withCompanion = way("companion", { k: "companion" });
  if (line !== "there") return line === "calling" ? { is: "calling", ways: [] } : { is: "slow", ways: [withCompanion] };
  const ready = way("ready", { k: "ready", on: true }, "main"), notYet = way("not-yet", { k: "ready", on: false }, "plain");
  if (mate === "away") return { is: "away", ways: [mine ? notYet : ready] };
  if (mate === "here") {
    if (mine) return theirs ? { is: "closing", ways: [] } : { is: "mine", ways: [notYet] };
    return { is: theirs ? "theirs" : "here", ways: [ready] };
  }
  if (who === "partner") return { is: mate === "left" ? "partner-left" : "finding", ways: [way("invite", { k: "invite" }), withCompanion] };
  if (spelled) return { is: "spelled", ways: [], code };
  const send = way("send", { k: "send" }, sent ? "plain" : "main");
  return { is: sent ? "sent" : mate === "left" ? "friend-left" : "inviting", ways: [send], code };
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
  return [...preferences(), ...(menu.waiting ? menu.ways.filter(({ id }) => id !== "action") : menu.ways)];
}
