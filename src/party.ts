import { loadRun } from "./checkpoint";
import { WaitingRoom } from "./coopView";
import type { Input } from "./rules/input";
import { RoomLink, tickets, type Want } from "./roomLink";
import type { Seat } from "./rules/schema";
import { SharedSession, type Screen } from "./session";
import { devFixtures, query } from "./study";
import type { Company } from "./view/hud";
import type { Show } from "./view/show";
import { readFromRoom, writeInputs, type Bytes, type FromRoom } from "./wire";

const game = document.getElementById("game")!;
const primaryTouch = matchMedia("(pointer: coarse)");
// Where rooms live. A page served by the room server names it in a meta tag.
// A link may only point a test at this same computer, never at a stranger.
const server = (() => {
  const asked = devFixtures ? query.get("server") : undefined;
  if (asked && /^wss?:\/\/(localhost|127\.0\.0\.1|\[::1\])(:\d+)?(\/|$)/.test(asked)) return asked;
  if (document.querySelector('meta[name="montante-rooms"]')) return location.origin.replace(/^http/, "ws") + "/play";
  return (import.meta.env.VITE_ROOMS_URL as string | undefined) || undefined;
})();
const refusals = {
  full: "That game already has two players.", unknown: "That game has ended.", busy: "Every room is taken. Try again in a few minutes.",
  version: "This page is out of date. Reload it to play online.",
};
// How long to look for somebody before the panel changes its advice.
const lateAfter = 20;

interface Host {
  // The land of the run that is about to begin.
  seed(): number;
  // The companion steps in, and the two set off. Both on this machine alone.
  enlist(): void;
  begin(): void;
  // The player goes back to the title, perhaps because of this.
  leave(why?: string): void;
  // The room's game is here. `moved` is true when it isn't the one, or the
  // place in it, that was on the screen a moment ago.
  arrive(session: SharedSession, moved: boolean): void;
  // The room is gone, and the clearing goes on without it.
  part(): void;
}

// The second player: how they are found, who they are and what the room says
// about them. The room's game arrives here and is played by a SharedSession.
export class Party {
  private readonly panel: WaitingRoom;
  private link?: RoomLink;
  private session?: SharedSession;
  // Sits in a new place, but its game hasn't come yet.
  private next?: SharedSession;
  private searching = false;
  private since = 0;
  private late = false;
  // An invite link is followed once. After that the player chooses for themselves.
  private followed = false;
  private readonly invitedTo = query.get("join")?.toUpperCase();

  constructor(private readonly show: Show, private readonly screen: Screen, private readonly host: Host) {
    this.panel = new WaitingRoom({
      companion: () => {
        const settled = !!this.session;
        this.leave();
        if (settled) host.part();
        host.enlist();
        this.refresh();
      },
      begin: () => { if (this.link) this.link.send({ k: "begin" }); else host.begin(); },
      leave: () => host.leave(),
      invite: () => this.join({ want: "invite", seed: host.seed() }),
      find: () => this.join({ want: "find", seed: host.seed() }),
      join: code => this.join({ want: "join", code, seed: host.seed() }),
      share: () => this.share(),
    });
  }
  // True from the first call to a room until the player leaves it.
  get online() { return !!this.link; }
  get invited() { return !!server && !!this.invitedTo && !this.followed; }
  get company(): Company { return { name: this.link ? "Your partner" : "Companion", offline: !!this.session && !this.link?.up }; }
  // How a shared run could go on from the title.
  get again() { return server && tickets.load() ? "Rejoin" as const : loadRun("pair") ? "Continue" as const : undefined; }

  // ---- The panel beside the clearing
  get waiting() { return this.panel.open; }
  open() {
    if (this.panel.open) return;
    game.toggleAttribute("data-gathering", true);
    this.panel.show(true);
    this.refresh();
    if (this.invited) {
      this.followed = true;
      this.join({ want: "join", code: this.invitedTo!, seed: this.host.seed() });
    }
  }
  close() {
    if (!this.panel.open) return;
    game.toggleAttribute("data-gathering", false);
    this.panel.show(false);
  }
  // Called each frame while the panel is open.
  wait() {
    const late = this.searching && performance.now() - this.since > lateAfter * 1000;
    if (late !== this.late) { this.late = late; this.refresh(); }
  }
  private refresh() {
    if (!this.panel.open) return;
    const { show: { mine, mate }, link } = this, clothes = (livery: string) => livery === "bone" ? "Bone cloak, amber fairy" : "Midnight cloak, blue fairy";
    this.panel.update([{ name: "You", livery: mine.livery, note: clothes(mine.livery) },
      mate && { name: this.company.name, livery: mate.view.livery, note: mate.f.away ? "Reconnecting…" : clothes(mate.view.livery) }],
      !!mate && !mate.f.away && (!link || link.up),
      { online: !!server, code: link?.ticket?.code, seconds: this.searching ? (performance.now() - this.since) / 1000 : 0,
        state: !link ? "idle" : mate ? "together" : !link.up ? "calling" : this.searching ? "finding" : "inviting" });
  }
  private async share() {
    const url = new URL(location.pathname, location.href);
    url.searchParams.set("fixture", "co-op");
    url.searchParams.set("join", this.link?.ticket?.code ?? "");
    if (query.has("server")) url.searchParams.set("server", query.get("server")!);
    try {
      if (primaryTouch.matches && navigator.share) await navigator.share({ title: "Montante", url: url.href });
      else await navigator.clipboard.writeText(url.href);
      return "Copied";
    } catch { return "Copy link"; }
  }

  // ---- The line to the room
  private join(want: Want) {
    if (!server) return;
    if (this.link) this.leave();
    this.searching = want.want === "find";
    this.since = performance.now();
    this.late = false;
    this.link = new RoomLink(server, want, { message: m => this.hear(m), bytes: bytes => this.take(bytes), line: () => this.refresh() });
    this.refresh();
  }
  // Take up the seat that this browser still has a ticket for.
  rejoin() {
    const ticket = server && tickets.load();
    if (!ticket) return false;
    this.join({ want: "return", ticket, seed: this.host.seed() });
    return true;
  }
  // This same tab was in a game a moment ago.
  get interrupted() { return !!server && tickets.resuming; }
  playAgain() { this.link?.send({ k: "again" }); }
  sleep(on: boolean) { this.link?.sleep(on); }
  leave() { this.link?.leave(); this.hangUp(); }
  private hangUp() {
    this.link = this.session = this.next = undefined;
    this.searching = false;
  }

  private hear(m: FromRoom) {
    if (m.k === "seat") this.next = this.sit(m.seat);
    else if (m.k === "refused") this.refused(m.why);
    this.refresh();
  }
  private sit(seat: Seat) {
    return new SharedSession(seat, this.screen, (first: number, inputs: readonly Input[]) => this.link?.sendBytes(writeInputs(first, inputs)),
      () => this.link?.send({ k: "resync" }));
  }
  private take(bytes: Bytes) {
    const news = readFromRoom(bytes);
    if (!("state" in news)) { this.session?.hear(news.played); return; }
    const session = this.next ?? this.session;
    if (!session) return;
    session.begin(news.state, () => {
      this.host.arrive(session, session === this.next);
      this.session = session;
      this.next = undefined;
    });
    this.refresh();
  }
  private refused(why: keyof typeof refusals) {
    const settled = !!this.session;
    this.hangUp();
    if (!this.panel.open) { this.host.leave(refusals[why]); return; }
    if (settled) this.host.part();
    this.panel.say(why === "unknown" && !settled ? "No game has that code. Check the letters and try again." : refusals[why]);
  }
}
