import { WaitingRoom } from "./coopView";
import { edition } from "./gameCopy";
import { idle } from "./rules/input";
import { RoomLink, type Ticket, tickets } from "./roomLink";
import { type Kept, roomStore } from "./roomStore";
import { builtFor, type Host, hostNamed, speaks } from "./roomTransport";
import { Away, type Seat } from "./rules/schema";
import { runStore } from "./runStore";
import { layShared, type Screen, SharedSession } from "./session";
import { devFixtures, query } from "./study";
import type { Show } from "./view/show";
import { type Bytes, type Copy, type FromRoom, type Hello, packCopy, protocol, readDown, type Refusal, unpackCopy } from "./wire";

const game = document.getElementById("game")!;
const primaryTouch = matchMedia("(pointer: coarse)");
// Where rooms live. A page served by the room server names it in a meta tag.
// Only a test page takes a link's word for it. It could lead to a stranger, so
// the panel says where it leads.
const asked = devFixtures ? query.get("server") : null, named = asked ? hostNamed(asked, query.get("cert"), query.get("transport")) : undefined;
const rooms: Host | undefined = (() => {
  if (asked) return named;
  if (document.querySelector('meta[name="montante-rooms"]')) return { url: location.origin, local: true, transport: builtFor };
  const url = import.meta.env.VITE_ROOMS_URL as string | undefined;
  return url ? { url, local: false, transport: builtFor } : undefined;
})();
const host = rooms && speaks(rooms.transport) ? rooms : undefined;
const refusals: Record<Refusal, string> = {
  full: "That game already has two players.", unknown: "That game has ended.", busy: "Every room is taken. Try again in a few minutes.",
  version: "The two pages are different editions of the game. Reload both to play together.",
};
const tooOld = "This browser can't play online yet. The newest Chrome, Edge, Firefox or Safari can.";
const garbled = "This link is damaged or incomplete, so it leads to no server. Ask for it again.";
const unreachable = host?.transport === "websocket" ? "The room can't be reached. Check your connection and try again."
  : "The room can't be reached. Some networks block the kind of connection that it needs.";
// Free hosts, which take only WebSockets, put a server to sleep while nobody plays.
const waking = "The server may be asleep, as nobody has played for a while. Waking it can take a minute.", wakesWithin = 90;
// How long the room may take to pass on that somebody wants to play again.
const answersWithin = 3;
// How long to look for somebody before the panel changes its advice.
const lateAfter = 20;

interface Stage {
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
  // Which room the session's game belongs to, and whether it has been on the screen.
  private room = "";
  private shown = false;
  // The room said to start from a copy. These are the parts so far.
  private awaited?: Extract<FromRoom, { k: "start" }>;
  private parts: Bytes[] = [];
  private searching = false;
  private since = 0;
  // What the panel last showed, to notice when it no longer holds.
  private told = "";
  // An invite link is followed once. After that the player chooses for themselves.
  private followed = false;
  private readonly invitedTo = query.get("join")?.toUpperCase();

  constructor(private readonly show: Show, private readonly screen: Screen, private readonly stage: Stage) {
    this.panel = new WaitingRoom({
      companion: () => {
        const settled = !!this.session;
        this.leave();
        if (settled) stage.part();
        stage.enlist();
        this.refresh();
      },
      begin: () => { if (this.link) this.link.send({ k: "begin" }); else stage.begin(); },
      leave: () => stage.leave(),
      invite: () => this.join("invite"),
      find: () => this.join("find"),
      join: code => this.join("join", code),
      share: () => this.share(),
    }, named && !named.local ? new URL(named.url).host : undefined);
  }
  // True from the first call to a room until the player leaves it.
  get online() { return !!this.link; }
  get invited() { return !!host && !!this.invitedTo && !this.followed; }
  get partnerName() { return this.link ? "Your partner" : "Companion"; }
  // This browser is in a shared run and has lost the room.
  get offline() { return !!this.link && !!this.session && !this.link.up; }
  // How a shared run could go on from the title.
  get again() { return host && tickets.load(host) ? "Rejoin" as const : runStore.best("pair") ? "Continue" as const : undefined; }

  // ---- The panel beside the clearing
  get waiting() { return this.panel.open; }
  open() {
    if (this.panel.open) return;
    game.toggleAttribute("data-gathering", true);
    this.panel.show(true);
    this.refresh();
    if (this.invited) {
      this.followed = true;
      this.join("join", this.invitedTo);
    } else if (asked && !named) this.panel.say(garbled);
    else if (rooms && !host) this.panel.say(tooOld);
  }
  close() {
    if (!this.panel.open) return;
    game.toggleAttribute("data-gathering", false);
    this.panel.show(false);
  }
  // Called each frame while the panel is open.
  wait() {
    if (this.link && !this.link.up && this.link.tries > 0) {
      const asleep = host?.transport === "websocket" && !host.local && navigator.onLine && performance.now() - this.since < wakesWithin * 1000;
      if (asleep) this.panel.say(waking);
      else if (this.link.tries > 1) this.panel.say(unreachable);
    }
    // The partner comes and goes in the game itself, without a word from the room.
    if (this.news() !== this.told) this.refresh();
  }
  private news() {
    const { mate } = this.show, late = this.searching && performance.now() - this.since > lateAfter * 1000;
    return [!!mate, !!mate && Away.has(mate.f), mate?.view.livery, late].join();
  }
  private refresh() {
    if (!this.panel.open) return;
    this.told = this.news();
    const { show: { mine, mate }, link } = this, away = !!mate && Away.has(mate.f), clothes = (livery: string) => livery === "bone" ? "Green cape, amber fairy" : "Black cape, blue fairy";
    this.panel.update([{ name: "You", livery: mine.livery, note: clothes(mine.livery) },
      mate && { name: this.partnerName, livery: mate.view.livery, note: away ? "Reconnecting…" : clothes(mate.view.livery) }],
      !!mate && !away && (!link || link.up),
      { online: !!host, code: link?.ticket?.code, seconds: this.searching ? (performance.now() - this.since) / 1000 : 0,
        state: !link ? "idle" : mate ? "together" : !link.up ? "calling" : this.searching ? "finding" : "inviting" });
  }
  private async share() {
    const url = new URL(location.pathname, location.href);
    url.searchParams.set("fixture", "co-op");
    url.searchParams.set("join", this.link?.ticket?.code ?? "");
    if (named) for (const key of ["server", "transport", "cert"]) if (query.has(key)) url.searchParams.set(key, query.get(key)!);
    try {
      if (primaryTouch.matches && navigator.share) await navigator.share({ title: "Montante", url: url.href });
      else await navigator.clipboard.writeText(url.href);
      return "Copied";
    } catch { return "Copy link"; }
  }

  // ---- The line to the room
  private join(want: Hello["want"], code?: string, ticket?: Ticket) {
    if (!host) return;
    if (this.link) this.leave();
    if (!ticket) roomStore.forget();
    this.searching = want === "find";
    this.since = performance.now();
    const hello = (ticket?: Ticket): Hello => {
      const common = { k: "hello" as const, protocol, edition, seed: this.stage.seed() };
      return ticket ? { ...common, want: "return", code: ticket.code, token: ticket.token, holds: this.best(ticket.code)?.holds } : { ...common, want, code };
    };
    this.link = new RoomLink(host, ticket, { hello, message: m => this.hear(m), packet: bytes => this.session?.hear(readDown(bytes)),
      line: up => { if (up) this.panel.say(""); this.refresh(); } });
    this.refresh();
  }
  // Take up the seat that this browser still has a ticket for.
  rejoin() {
    const ticket = host && tickets.load(host);
    if (!ticket) return false;
    this.join("return", undefined, ticket);
    return true;
  }
  // This same tab was in a game a moment ago.
  get interrupted() { return !!host && tickets.resuming(host); }
  // ---- After both have fallen
  private askedAt = -Infinity;
  playAgain() {
    if (!this.link?.up || this.rematch.waiting) return;
    this.link.send({ k: "again" });
    this.askedAt = performance.now();
  }
  // Another run takes both players. What to tell this one meanwhile, and
  // whether there is nothing left for them to press.
  get rematch(): { note?: string; waiting: boolean } {
    const { session, link } = this;
    if (!session || !link) return { waiting: false };
    if (!link.up || !session.ready) return { note: "Reconnecting…", waiting: true };
    const { table, seat } = session, mine = table[seat], theirs = table[1 - seat];
    // The room takes a moment to answer. If it never does, they can ask again.
    const waiting = mine.asks || performance.now() - this.askedAt < answersWithin * 1000;
    if (theirs.away) return { note: waiting ? "Your partner's connection dropped. Waiting for them…" : "Your partner's connection dropped.", waiting };
    if (!theirs.here) return { note: waiting ? "Starting again…" : "Your partner has left.", waiting };
    if (theirs.asks) return { note: waiting ? "Starting again…" : "Your partner wants to play again.", waiting };
    return { note: waiting ? "Waiting for your partner to press Play again…" : undefined, waiting };
  }
  sleep(on: boolean) {
    if (on && this.link) this.session?.keep();
    this.link?.sleep(on);
  }
  leave() {
    if (this.link) roomStore.forget();
    this.link?.leave();
    this.hangUp();
  }
  private hangUp() {
    this.link = this.session = this.awaited = undefined;
    this.parts = [];
    this.searching = this.shown = false;
    this.askedAt = -Infinity;
  }

  // The best game to go on from without anyone's help. What is in memory is
  // never older than what was put away.
  private best(room: string): Kept | undefined {
    const holds = this.room === room ? this.session?.holds : undefined;
    return holds ? { holds, state: this.session!.copy().state } : roomStore.best(room);
  }

  private hear(m: FromRoom) {
    switch (m.k) {
      case "seat":
        // After a dropped line it is the same place, and the same session.
        if (this.room !== m.code || this.session?.seat !== m.seat) this.sit(m.code, m.seat);
        break;
      case "start": this.start(m); break;
      case "give": this.give(m); break;
      case "part": this.take(m); break;
      case "refused": this.refused(m.why); break;
    }
    this.refresh();
  }
  private sit(room: string, seat: Seat) {
    this.room = room;
    const session: SharedSession = this.session = new SharedSession(seat, this.screen, {
      packet: bytes => this.link?.sendPacket(bytes),
      report: (tick, hash, { seed, progress }) => this.link?.send({ k: "report", tick, hash, seed, progress }),
      arrive: moved => {
        this.stage.arrive(session, moved || !this.shown);
        this.shown = true;
      },
      keep: (copy, about) => { if (about.begun) roomStore.keep(room, copy, about); },
      saved: save => roomStore.save(room, save),
    });
    this.shown = false;
  }
  private start(m: Extract<FromRoom, { k: "start" }>) {
    const { session } = this;
    if (!session) return;
    this.awaited = undefined;
    this.parts = [];
    if (m.how === "copy") {
      session.wait();
      this.awaited = m;
      return;
    }
    const from = (state: Copy["state"]) => session.begin(m.epoch, { tick: m.tick, last: [idle(), idle()], state });
    const best = m.how === "yours" ? this.best(this.room) : undefined;
    // The partner left the clearing. Their fighter can't fade out of a new game.
    if (m.how === "fresh") this.shown = false;
    from(!best ? layShared(m.seed, session.seat) : "state" in best ? best.state : layShared(best.holds.seed, session.seat, best.save));
  }
  // The partner's browser needs the game. The room passes it on unread.
  private give({ epoch, tick }: Extract<FromRoom, { k: "give" }>) {
    const { session, link } = this;
    session?.copyFrom(tick, copy => { void packCopy(copy).then(bytes => link?.send({ k: "copy", epoch, bytes })); });
  }
  private take({ first, last, bytes }: Extract<FromRoom, { k: "part" }>) {
    const { awaited, session } = this;
    if (!awaited || !session) return;
    if (first) this.parts = [];
    this.parts.push(bytes);
    if (!last) return;
    void new Blob(this.parts).arrayBuffer().then((all: ArrayBuffer) => unpackCopy(new Uint8Array(all))).then(copy => {
      if (this.awaited !== awaited) return;
      this.awaited = undefined;
      this.parts = [];
      session.begin(awaited.epoch, copy);
      this.refresh();
    }).catch(() => { if (this.awaited === awaited) this.link?.send({ k: "lost" }); });
  }
  private refused(why: Refusal) {
    const settled = this.shown;
    this.hangUp();
    if (!this.panel.open) { this.stage.leave(refusals[why]); return; }
    if (settled) this.stage.part();
    this.panel.say(why === "unknown" && !settled ? "No game has that code. Check the letters and try again." : refusals[why]);
  }
}
