import { romans } from "../romans";
import type { Kept, Run } from "./kept";
import type { MenuId, SheetId, Way, WayId } from "./look";
import { midway, offered, type Room, type Ux } from "./machine";

// Every word that the page says around the game. Which screen it is, and what
// can be pressed there, is decided in look.ts.
const title = "Montante", together = "The run begins when you're both ready.";

export interface Tally { readonly wave: number; readonly kills: number }
const standing = ({ wave, kills }: Run | Tally) => `Wave ${romans(wave ?? 1)} · ${kills ?? 0} slain`;

// The title, and the menu over a run. `now` is how the run on the screen stands.
export function menuWords(is: MenuId, ux: Ux, kept: Kept, now: Tally): { heading: string; line: string; go: string; leave: string; fresh: string } {
  const say = (heading: string, line: string, go: string, leave = "Main menu", fresh = "New game") => ({ heading, line, go, leave, fresh });
  switch (is) {
    case "title": return say(title, "", "New game");
    case "checkpoint": return say(title, standing(offered(ux, kept) ?? now), "Continue");
    case "stopped": return say(title, standing(now), "Continue");
    case "paused": return say(title + " paused", standing(now), "Resume game", "Main menu", "Restart scenario");
    case "paused-together": return say("Paused", standing(now), "Resume", "Leave the run");
    case "menu": return say("Menu", "The fight goes on while this is open.", "Resume", "Leave the run");
    case "leaving": return say(`Leave your ${ux.room?.who ?? "companion"}?`, "You can come back for as long as they fight on.", "Stay", "Leave");
    case "fallen": return say(title, standing(now), "Play again?");
    case "both-fallen": case "fallen-together": return say("You have both fallen", standing(now), "Play again?", "Choose someone else");
  }
}

// What stands below the clearing: a question or some news.
export function sheetWords(is: SheetId, { room, can }: Ux): { title: string; note?: string } {
  const who = room?.who ?? "friend";
  switch (is) {
    case "choose": return { title: "Who fights beside you?", note: can.trouble && troubles[can.trouble] };
    case "code": return { title: "Enter your friend's code" };
    case "wrong-code": return { title: "Enter your friend's code", note: "No game has that code. Check the letters, or ask your friend for a new one." };
    case "invited": return { title: "You're invited", note: "A friend wants you to fight beside them." };
    case "companion": return { title: "The run begins", note: "Your companion walks in, and the ring closes." };
    case "calling": return { title: calling(room), note: can.udp ? "If this takes more than a moment, your network may block the kind of connection that it needs."
      : "This can take a minute if nobody has played for a while. If it takes longer, check your connection." };
    case "inviting": return { title: "Waiting for your friend", note: "The invite leads them here. Your place is kept while you send it." };
    case "sent": return { title: room?.sent === "shared" ? "Invite sent" : "Invite link copied",
      note: (room?.sent === "shared" ? "" : "Paste it to your friend. ") + "It goes on working, even if you leave this page." };
    case "spelled": return { title: "Send your friend this link", note: can.link + (room?.code ?? "") };
    case "friend-left": return { title: "Your friend has left", note: "You can invite them again, or somebody else." };
    case "finding": return { title: "Looking for a partner", note: "Nobody else is looking right now. The first to come along will walk in here." };
    case "partner-left": return { title: "Your partner has left", note: "The next one to come along will walk in here." };
    case "here": return { title: `Your ${who} is here`, note: together };
    case "mine": return { title: "You're ready", note: `Waiting for your ${who}…` };
    case "theirs": return { title: `Your ${who} is ready`, note: "Press Ready to close the ring and begin." };
    case "closing": return { title: "The run begins", note: "The ring closes, and the gifts come up." };
    case "away": return { title: `Your ${who} has stepped away`, note: "Give them a moment. " + together };
    case "busy": return { title: "Every place is taken", note: "Too many games are being played right now. Try again in a few minutes." };
    case "outdated": return { title: "The game has changed", note: `This page or your ${who}'s is from before that. Reload both to play together.` };
    case "taken": return { title: "This place is taken", note: "Two others are there already." };
  }
}
const troubles = {
  "too old": "This browser can't play online yet. The newest Chrome, Edge, Firefox or Safari can.",
  garbled: "This link is damaged or incomplete, so it leads to no server. Ask for it again.",
  serverless: "This page doesn't know a server for playing with others yet.",
};
// Nobody has answered yet, or the line has dropped.
function calling(room: Room | undefined) {
  if (room?.begun) return "Going back to your run…";
  if (room?.code) return "Walking to the clearing…";
  return room?.who === "partner" ? "Looking for a partner…" : "Making room for your friend…";
}

// What stands on a button of a sheet.
export function wayWords({ id }: Way, is: SheetId, { can, room }: Ux, { pair, seat }: Kept): { label: string; small?: string } {
  const instead = is !== "choose";
  switch (id) {
    case "return": return { label: "Go back to your run", small: `Your place is kept while your ${seat?.who ?? "friend"} fights on` };
    case "resume": return { label: "Go on with the AI", small: pair?.wave ? `Wave ${romans(pair.wave)}, ${pair.kills ?? 0} slain` : "Where you left off" };
    case "companion": return instead ? { label: "Fight with the AI instead" } : { label: "Fight with the AI", small: pair ? "Starts a new run" : "Starts straight away" };
    case "find": return { label: "Find a partner", small: "Meet whoever else is looking" };
    case "invite": return instead ? { label: is === "taken" ? "Invite them instead" : "Invite a friend instead" } : { label: "Invite a friend", small: "They tap your link and walk in" };
    case "send": return { label: can.shares ? room?.sent ? "Send it again" : "Send the invite" : room?.sent ? "Copy the link again" : "Copy the invite link" };
    default: return { label: labels[id] ?? id };
  }
}
const labels: Partial<Record<WayId, string>> = {
  "code-in": "I have a code", accept: "Join them", ready: "Ready", "not-yet": "Not yet", choose: "Choose someone else", retry: "Try again", reload: "Reload this page",
};

// What it would cost to go on.
export function dialogWords(ux: Ux, { solo, pair, seat }: Kept, now: Tally): { heading: string; line: string; confirm: string } | undefined {
  if (ux.dialog?.is !== "replace") return undefined;
  const { plan } = ux.dialog, on = (run: Run | Tally | undefined) => run?.wave ? ` on wave ${romans(run.wave)}` : "";
  switch (plan.does) {
    case "start": return { heading: "Replace current game?", confirm: "Replace and start",
      line: `Starting ${plan.named ? `the ${plan.named} fixture` : "a new game"} will overwrite your current run${on(!midway(ux) || !plan.scene && ux.scene && solo ? solo : now)}.` };
    case "companion": return { heading: "Start a new run?", confirm: "Start anew", line: `It will overwrite the one that you left with the AI${on(pair)}.` };
    case "call": return { heading: "Give up your run?", confirm: "Give it up", line: `Your place beside your ${seat?.who ?? "friend"} is still kept. You can't go back to it if you play with somebody else.` };
  }
}
export function soundWords(sound: Ux["sound"]) {
  return { on: "Sound on", off: "Sound off", "music waits": "Play music", "sound waits": "Play sound" }[sound];
}
// The name on the browser's tab says it too, for somebody who looks at another one.
export function tabWords({ place, room, hidden }: Ux) {
  if (hidden && room && place.at === "fight") return "The fight goes on – " + title;
  if (place.at !== "clearing" || room?.mate !== "here") return title;
  return `Your ${room.who} is ${room.theirs ? "ready" : "here"} – ${title}`;
}
