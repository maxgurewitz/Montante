import { romans } from "../romans";
import type { Run, Ticket } from "./kept";
import type { MenuId, SheetId, Way, WayId } from "./look";
import { type Room, type Ux } from "./machine";

// Every word that the page says around the game. Which screen it is, and what
// can be pressed there, is decided in look.ts.
const title = "Montante", ten = "ten minutes", together = "The run begins when you're both ready.";

export interface Tally { readonly wave: number; readonly kills: number }
const standing = ({ wave, kills }: Run | Tally) => `Wave ${romans(wave ?? 1)} · ${kills ?? 0} slain`;

// The title, and the menu over a run. `now` is how the run on the screen stands.
export function menuWords(is: MenuId, { place, room }: Ux, now: Tally): { heading: string; line: string; go: string; leave: string; fresh: string } {
  const who = room?.who ?? "companion", say = (heading: string, line: string, go: string, leave = "Main menu", fresh = "New game") => ({ heading, line, go, leave, fresh });
  switch (is) {
    case "title": return say(title, "", "New game");
    case "checkpoint": return say(title, place.at === "title" && place.run ? standing(place.run) : "", "Continue");
    case "stopped": return say(title, standing(now), "Continue");
    case "paused": return say(title + " paused", standing(now), "Resume game", "Main menu", "Restart scenario");
    case "paused-together": return say("Paused", standing(now), "Resume", "Leave the run");
    case "menu": return say("Menu", "The fight goes on while this is open.", "Resume", "Leave the run");
    case "leaving": return say(`Leave your ${who}?`, "You can come back for as long as they fight on.", "Stay", "Leave");
    case "fallen": return say(title, standing(now), "Play again?");
    case "both-fallen": return say("You have both fallen", room && rematch(room) || standing(now), "Play again?", "Choose someone else");
  }
}
// What to tell whoever wants to play again, or could.
function rematch({ who, line, mate, again, theirAgain }: Room): string | undefined {
  if (line !== "there") return "Reconnecting…";
  if (mate === "away") return again ? `Your ${who} has stepped away. Waiting for them…` : `Your ${who} has stepped away.`;
  if (mate !== "here") return again ? "Starting again…" : `Your ${who} has left.`;
  if (theirAgain) return again ? "Starting again…" : `Your ${who} wants to play again.`;
  return again ? `Waiting for your ${who} to press Play again…` : undefined;
}

// What stands below the clearing: a question or some news.
export function sheetWords(is: SheetId, { room, place, can }: Ux): { title: string; note?: string } {
  const sheet = place.at === "clearing" ? place.sheet : undefined, who = room?.who ?? (sheet?.at === "over" ? sheet.who : "friend");
  switch (is) {
    case "choose": return { title: "Who fights beside you?", note: can.trouble && troubles[can.trouble] };
    case "code": return { title: "Enter your friend's code" };
    case "wrong-code": return { title: "Enter your friend's code", note: "No game has that code. Check the letters, or ask your friend for a new one." };
    case "invited": return { title: "You're invited", note: "A friend is waiting for you in the clearing." };
    case "companion": return { title: "The run begins", note: "Your companion walks in, and the ring closes." };
    case "calling": return { title: calling(room) };
    case "slow": return { title: calling(room), note: room?.line === "asleep" ? "The server may have been asleep, as nobody has played for a while. Waking it can take a minute."
      : `The server can't be reached. ${can.udp ? "Some networks block the kind of connection that it needs." : "Check your connection."} I'll keep trying.` };
    case "inviting": return { title: "Waiting for your friend", note: "Your place is kept while you send the invite." };
    case "sent": return { title: room?.sent === "shared" ? "Invite sent" : "Invite link copied",
      note: (room?.sent === "shared" ? "" : "Paste it to your friend. ") + `It works for ${ten}, even if you leave this page.` };
    case "spelled": return { title: "Send your friend this link", note: room?.spelled };
    case "friend-left": return { title: "Your friend has left", note: "You can invite them again, or somebody else." };
    case "finding": return { title: "Looking for a partner", note: "Nobody else is looking right now. The first to come along will walk in here." };
    case "partner-left": return { title: "Your partner has left", note: "The next one to come along will walk in here." };
    case "here": return { title: `Your ${who} is here`, note: together };
    case "mine": return { title: "You're ready", note: `Waiting for your ${who}…` };
    case "theirs": return { title: `Your ${who} is ready`, note: "Press Ready to close the ring and begin." };
    case "closing": return { title: "The run begins", note: "The ring closes, and the gifts come up." };
    case "away": return { title: `Your ${who} has stepped away`, note: "Give them a moment. " + together };
    case "busy": return { title: "Every place is taken", note: "Too many games are being played right now. Try again in a few minutes." };
    case "older": return { title: "Your pages don't match", note: "One of you has an older edition of the game. Reload both pages to play together." };
    case "outdated": return { title: "Your pages don't match", note: "This page is older than the server. Reload it to play online." };
    case "run-over": return { title: "That run is over", note: `Your ${who} stopped playing, or you were both away for too long.` };
    case "my-invite-over": return { title: "Your invite has run out", note: `It lasts for ${ten} after you leave this page.` };
    case "invite-over": return { title: "This invite has run out", note: "Your friend has left the clearing." };
    case "taken": return { title: "This place is taken", note: "Your friend's run has begun, or somebody else came first." };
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
  if (room?.been || room?.want === "return") return "Getting back to the clearing…";
  return room?.want === "invite" ? "Making room for your friend…" : room?.want === "find" ? "Looking for a partner…" : "Walking over to your friend…";
}

// What stands on a button of a sheet.
export function wayWords({ id }: Way, is: SheetId, { can, place, room }: Ux): { label: string; small?: string } {
  const sheet = place.at === "clearing" ? place.sheet : undefined, { back, saved }: { back?: Ticket; saved?: Run } = sheet?.at === "choose" ? sheet : {};
  const instead = is !== "choose";
  switch (id) {
    case "return": return { label: "Go back to your run", small: `Your place is kept while your ${back?.who ?? "friend"} fights on` };
    case "resume": return { label: "Go on with the AI", small: saved?.wave ? `Wave ${romans(saved.wave)}, ${saved.kills ?? 0} slain` : "Where you left off" };
    case "companion": return instead ? { label: "Fight with the AI instead" } : { label: "Fight with the AI", small: saved ? "Starts a new run" : "Starts straight away" };
    case "find": return { label: "Find a partner", small: "Meet whoever else is looking" };
    case "invite":
      if (!instead) return { label: "Invite a friend", small: "They tap your link and walk in" };
      return { label: is === "finding" || is === "partner-left" ? "Invite a friend instead" : is === "run-over" ? "Invite a friend" : is === "my-invite-over" ? "Make a new invite" : "Invite them instead" };
    case "send": return { label: can.shares ? room?.sent ? "Send it again" : "Send the invite" : room?.sent ? "Copy the link again" : "Copy the invite link" };
    default: return { label: labels[id] ?? id };
  }
}
const labels: Partial<Record<WayId, string>> = {
  "code-in": "I have a code", accept: "Join them", ready: "Ready", "not-yet": "Not yet", choose: "Choose someone else", retry: "Try again", reload: "Reload this page",
};

export function dialogWords({ dialog }: Ux, now: Tally): string | undefined {
  if (dialog?.is !== "replace") return undefined;
  const { kept, named } = dialog, wave = kept ? kept.wave : now.wave;
  return `Starting ${named ? `the ${named} fixture` : "a new game"} will overwrite your current run${wave ? ` on wave ${romans(wave)}` : ""}.`;
}
export function soundWords(sound: Ux["sound"]) {
  return { on: "Sound on", off: "Sound off", "music waits": "Play music", "sound waits": "Play sound" }[sound];
}
// The name on the browser's tab says it too, for somebody who looks at another one.
export function tabWords({ place, room, hidden }: Ux) {
  if (!room) return title;
  if (hidden && room.unseen) return "The run has begun – " + title;
  if (place.at !== "clearing" || room.line !== "there" || room.mate !== "here") return title;
  return `Your ${room.who} is ${room.theirs ? "ready" : "here"} – ${title}`;
}
