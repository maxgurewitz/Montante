import * as T from "three";
import type { Livery } from "./livery";

export const seatColors: Record<Livery, string> = { midnight: "#8fc4f2", bone: "#f0c16f" };
const el = (id: string) => document.getElementById(id)!;

export type PartnerState = { name: string; health: number; down: boolean; revival: number; away?: boolean; livery: Livery };

// The partner's vitality under the local fighter's bar, and an arrow at the
// edge of the screen when they are out of view.
export class PartnerMarker {
  private readonly vitals = el("partner-vitals");
  private readonly marker = el("partner-marker");
  private readonly at = new T.Vector3();
  private text = "";
  update(partner: (PartnerState & { position: T.Vector3 }) | undefined, camera: T.PerspectiveCamera, width: number, height: number) {
    this.vitals.hidden = !partner;
    if (!partner) { this.marker.hidden = true; return; }
    const { health, down, revival, away } = partner;
    const share = down ? revival : health / 100;
    for (const node of [this.vitals, this.marker]) {
      node.dataset.state = away ? "away" : down ? "down" : "up";
      node.style.setProperty("--partner", seatColors[partner.livery]);
      node.style.setProperty("--partner-fill", String(share));
    }
    const text = partner.name + (away ? " · reconnecting…" : down ? " is down" : "");
    if (text !== this.text) this.vitals.firstElementChild!.textContent = this.text = text;
    this.at.copy(partner.position).y += .9;
    this.at.project(camera);
    // Behind the lens the projection flips. Point the other way.
    const behind = this.at.z > 1;
    let x = this.at.x * (behind ? -1 : 1), y = this.at.y * (behind ? -1 : 1);
    const outside = behind || Math.abs(x) > .96 || Math.abs(y) > .94;
    this.marker.hidden = !outside;
    if (!outside) return;
    if (behind && Math.max(Math.abs(x), Math.abs(y)) < 1) { const m = 1 / Math.max(.01, Math.hypot(x, y)); x *= m * 2; y *= m * 2; }
    const px = x * width / 2, py = -y * height / 2;
    const margin = 46, top = 74, bottom = 92;
    const fit = Math.min((width / 2 - margin) / Math.max(1, Math.abs(px)), (height / 2 - (py < 0 ? top : bottom)) / Math.max(1, Math.abs(py)));
    this.marker.style.left = width / 2 + px * fit + "px";
    this.marker.style.top = height / 2 + py * fit + "px";
    this.marker.style.setProperty("--bearing", Math.atan2(px, -py) + "rad");
  }
}

export type Place = { name: string; livery: Livery; note: string } | undefined;

// How this player is looking for a partner. online is false until a room
// server is known, and then the choices that need one stay out of sight.
export type Search = { online: boolean; state: "idle" | "calling" | "inviting" | "finding" | "together"; code?: string; seconds?: number };

// Two places beside the clearing. The world keeps running behind the panel,
// so a fighter can walk around while they wait.
export class WaitingRoom {
  private readonly panel = el("waiting-room");
  private readonly begin = el("waiting-begin") as HTMLButtonElement;
  private readonly companion = el("waiting-companion") as HTMLButtonElement;
  private readonly invite = el("waiting-invite") as HTMLButtonElement;
  private readonly find = el("waiting-find") as HTMLButtonElement;
  private readonly code = el("waiting-code");
  private readonly copy = el("waiting-copy") as HTMLButtonElement;
  private readonly join = el("waiting-join") as HTMLFormElement;
  private readonly word = el("waiting-word");
  constructor(actions: { companion(): void; begin(): void; leave(): void; invite(): void; find(): void; join(code: string): void; share(): Promise<string> }, server?: string) {
    const where = el("waiting-server");
    where.hidden = !server;
    where.textContent = "Server: " + server;
    const press = (button: HTMLButtonElement, act: () => void) => { button.onclick = () => { button.blur(); this.say(""); act(); }; };
    press(this.companion, actions.companion);
    press(this.begin, actions.begin);
    press(this.invite, actions.invite);
    press(this.find, actions.find);
    press(el("waiting-leave") as HTMLButtonElement, actions.leave);
    press(this.copy, () => { void actions.share().then(done => { this.copy.textContent = done; }); });
    // Typing a code must not walk the fighter around.
    this.join.onkeydown = this.join.onkeyup = e => e.stopPropagation();
    this.join.onsubmit = e => {
      e.preventDefault();
      const input = this.join.querySelector("input")!, code = input.value.trim().toUpperCase();
      if (code.length !== 5) { this.say("A game code has five letters."); return; }
      input.value = ""; input.blur();
      this.say("");
      actions.join(code);
    };
  }
  show(open: boolean) { this.panel.hidden = !open; if (open) this.say(""); }
  get open() { return !this.panel.hidden; }
  say(text: string) { this.word.textContent = text; this.word.hidden = !text; }
  update(places: [Place, Place], ready: boolean, search: Search = { online: false, state: "idle" }) {
    const { online, state } = search, alone = !places[1], late = state === "finding" && (search.seconds ?? 0) >= 20;
    const looking = state === "inviting" ? "Send this code to a friend" : state === "calling" ? "Opening a room…"
      : state === "finding" ? late ? "Nobody yet. Keep waiting, or bring the AI companion" : "Looking for another player…"
      : "Choose who fights beside you";
    places.forEach((place, i) => {
      const card = el("place-" + (i + 1));
      card.dataset.taken = String(!!place);
      card.style.setProperty("--partner", seatColors[place?.livery ?? "bone"]);
      card.querySelector("strong")!.textContent = place?.name ?? "Open place";
      card.querySelector("span")!.textContent = place?.note ?? looking;
    });
    this.companion.hidden = !alone || !(state === "idle" || late);
    this.invite.hidden = this.find.hidden = !online || !alone || state !== "idle";
    this.join.hidden = !online || !alone || state !== "idle";
    this.code.hidden = !alone || state !== "inviting" || !search.code;
    const shown = this.code.firstElementChild as HTMLOutputElement;
    if (search.code && shown.value !== search.code) { shown.value = search.code; this.copy.textContent = "Copy link"; }
    this.begin.disabled = !ready;
  }
}
