import { edition } from "./gameCopy";
import { idle } from "./rules/input";
import { RoomLink, type Seating } from "./roomLink";
import { type Kept, roomStore } from "./roomStore";
import { builtFor, type Host, hostNamed, speaks } from "./roomTransport";
import { isHere } from "./rules/fighter";
import { isAttending } from "./rules/presence";
import { Ready, type Seat } from "./rules/schema";
import { layShared, type Screen, SharedSession } from "./session";
import { devFixtures, query } from "./study";
import type { Desk } from "./ux/desk";
import { asleep, type Can, type Deed, type Room, type Ux } from "./ux/machine";
import type { Show } from "./view/show";
import { type Bytes, type Copy, type FromRoom, type Hello, packCopy, protocol, readDown, unpackCopy } from "./wire";

// Where rooms live. A page served by the room server names it in a meta tag.
// Only a test page takes a link's word for it. It could lead to a stranger, so
// the page says where it leads.
const asked = devFixtures ? query.get("server") : null, named = asked ? hostNamed(asked, query.get("cert"), query.get("transport")) : undefined;
const rooms: Host | undefined = (() => {
  if (asked) return named;
  if (document.querySelector('meta[name="montante-rooms"]')) return { url: location.origin, local: true, transport: builtFor };
  const url = import.meta.env.VITE_ROOMS_URL as string | undefined;
  return url ? { url, local: false, transport: builtFor } : undefined;
})();
export const host = rooms && speaks(rooms.transport) ? rooms : undefined;
const touch = matchMedia("(pointer: coarse)").matches;
// What this page can do about a second player.
export const reach: Pick<Can, "online" | "trouble" | "stranger" | "udp" | "touch" | "shares"> = {
  online: !!host, trouble: asked && !named ? "garbled" : !rooms ? "serverless" : !host ? "too old" : undefined,
  stranger: named && !named.local ? new URL(named.url).host : undefined, udp: host?.transport !== "websocket",
  touch, shares: touch && !!navigator.share,
};
// How often a hidden page looks after its game, in seconds.
const heartbeat = .5;
// Free hosts, which take only WebSockets, put a server to sleep while nobody
// plays. Waking up takes it no longer than this, in seconds.
const wakesWithin = 90;
// How long somebody waits for an answer before the page says why, in seconds.
const patientFor = 4;
// How long the room may take to pass on that somebody wants to play again, or
// that the run has begun.
const answersWithin = 3;
// A server that was looked at this recently is still awake.
const staysAwake = 600;

interface Stage {
  // The land of the run that is about to begin.
  seed(): number;
  // The room's game is here. `moved` is true when it isn't the one, or the
  // place in it, that was on the screen a moment ago. It says whether the
  // picture had to be set up anew.
  arrive(session: SharedSession, moved: boolean): boolean;
  // Both have fallen in it.
  fall(): void;
  // A hidden page has no frames. This much time has passed all the same.
  tick(seconds: number): void;
}

// The second player: the line to their room, and the room's game, which is
// played by a SharedSession. It tells the desk what it hears, in the words of
// the state machine, and does what the machine asks for.
export class Party {
  private link?: RoomLink;
  private session?: SharedSession;
  // Which room the session's game belongs to, and whether it has been on the screen.
  private room = "";
  private shown = false;
  // The run that the desk knows of.
  private run?: number;
  // The room said to start from a copy. These are the parts so far.
  private awaited?: Extract<FromRoom, { k: "start" }>;
  private parts: Bytes[] = [];
  // When this player called, or was last cut off.
  private since = 0;
  // The room knows that the run has begun, or was told so at this time.
  private running = false;
  private toldAt = -Infinity;
  private askedAt = -Infinity;

  constructor(private readonly show: Show, private readonly screen: Screen, private readonly desk: Desk, private readonly stage: Stage) {
    // The same place, opened in another tab, is that tab's from now on. Two
    // pages that both call back would throw each other out forever.
    this.tabs.onmessage = ({ data }) => { if (this.link?.place?.token === data) this.desk.tell({ k: "elsewhere" }); };
  }
  private readonly tabs = new BroadcastChannel("montante-rooms");
  // True from the first call to a room until the player leaves it.
  get online() { return !!this.desk.ux.room; }
  get partnerName() { const { room } = this.desk.ux; return room ? "Your " + room.who : "Companion"; }
  // This browser is in a shared run and has lost the room.
  get offline() { return !!this.link && !!this.session && !this.link.up; }

  // ---- What the machine asks for
  // Look at the server as soon as somebody may want it. If it sleeps, it is up
  // by the time that they have chosen.
  private rousedAt = -Infinity;
  rouse() {
    if (!host || host.local || host.transport !== "websocket" || performance.now() - this.rousedAt < staysAwake * 1000) return;
    this.rousedAt = performance.now();
    void fetch(new URL("/health", host.url), { mode: "no-cors", cache: "no-store" }).catch(() => { /* The line itself will say so. */ });
  }
  call({ want, code, token }: Extract<Deed, { k: "call" }>) {
    if (!host) return;
    this.since = performance.now();
    if (token) this.tabs.postMessage(token);
    const hello = (place?: Seating): Hello => {
      const common = { k: "hello" as const, protocol, edition, seed: this.stage.seed() };
      if (!place) return { ...common, want, code };
      // Only a run is worth going on with alone. A clearing where nobody came
      // would be opened again with a place kept for nobody.
      const holds = this.best(place.code)?.holds;
      return { ...common, want: "return", ...place, holds: holds?.begun ? holds : undefined };
    };
    this.link = new RoomLink(host, code && token ? { code, token } : undefined, { hello, message: m => this.hear(m), packet: bytes => this.session?.hear(readDown(bytes)),
      line: up => { if (!up) { this.since = performance.now(); this.desk.tell({ k: "line", is: "calling" }); } } });
    if (this.slept) this.link.sleep(true);
  }
  // Leaves for good, or only steps out, and the room keeps the place.
  hangUp(leave: boolean) {
    const { link, session } = this;
    if (leave) link?.leave();
    else { session?.keep(); link?.close(); }
    this.clear();
  }
  private clear() {
    this.link = this.session = this.awaited = this.run = undefined;
    this.parts = [];
    this.shown = this.running = false;
    this.askedAt = this.toldAt = -Infinity;
  }
  dropCopy() { roomStore.forget(); }
  playAgain() {
    this.link?.send({ k: "again" });
    this.askedAt = performance.now();
  }
  async share(code: string) {
    const url = new URL(location.pathname, location.href);
    url.searchParams.set("fixture", "co-op");
    url.searchParams.set("join", code);
    if (named) for (const key of ["server", "transport", "cert"]) if (query.has(key)) url.searchParams.set(key, query.get(key)!);
    try {
      if (reach.shares) await navigator.share({ title: "Montante", text: "Fight beside me in Montante", url: url.href });
      else await navigator.clipboard.writeText(url.href);
      this.desk.tell({ k: "sent", code, how: reach.shares ? "shared" : "copied" });
    } catch (error) {
      // They closed the list of apps again.
      if (error instanceof DOMException && error.name === "AbortError") return;
      this.desk.tell({ k: "spelled", code, url: url.href });
    }
  }

  // ---- Nobody looks at the page
  private slept = false;
  watch(ux: Ux) {
    const sleeps = asleep(ux);
    if (sleeps !== this.slept) this.sleep(this.slept = sleeps);
    this.beat(ux.hidden && !!ux.room && !sleeps);
  }
  sleep(on: boolean) {
    if (on) this.session?.keep();
    else this.since = performance.now();
    this.link?.sleep(on);
  }
  // On a computer the player may wait in another tab. A hidden page has no
  // frames, and its own timers all but stop, but those of a worker don't.
  private heart?: Worker;
  private beat(on: boolean) {
    if (on === !!this.heart) return;
    this.heart?.terminate();
    this.heart = undefined;
    if (!on) return;
    const source = URL.createObjectURL(new Blob([`setInterval(() => postMessage(0), ${heartbeat * 1000})`], { type: "text/javascript" }));
    this.heart = new Worker(source);
    URL.revokeObjectURL(source);
    this.heart.onmessage = () => this.stage.tick(heartbeat);
  }

  // ---- What there is to tell
  // Called each frame, with the game on the screen entered.
  report() {
    const { link, session, desk } = this, { room } = desk.ux;
    if (!link || !room) return;
    const line = this.lineNow(link, room);
    if (line !== room.line) desk.tell({ k: "line", is: line });
    if (line !== "there" || !session) return;
    // Only what the room has decided counts here. A guess may be taken back.
    const { stage } = session, begun = stage !== "waiting";
    if (begun) this.tellRoom(link);
    if (begun && session.holds!.seed !== this.run) {
      this.run = session.holds!.seed;
      desk.tell({ k: "begun" });
    }
    if (stage !== "playing") this.reportCompany(session, begun);
  }
  private lineNow(link: RoomLink, { been }: Room): Room["line"] {
    if (link.up && this.session?.ready) return "there";
    const waited = (performance.now() - this.since) / 1000;
    if (link.up || waited <= patientFor && link.tries <= 1) return "calling";
    return host!.transport === "websocket" && !host!.local && navigator.onLine && waited < wakesWithin && !been ? "asleep" : "unreachable";
  }
  // The rules begin the run. The room only has to know that it did, so that
  // nobody else comes in and a place is kept for as long as the other one plays.
  private tellRoom(link: RoomLink) {
    if (this.running || performance.now() - this.toldAt < answersWithin * 1000) return;
    this.toldAt = performance.now();
    link.send({ k: "begin" });
  }
  private reportCompany(session: SharedSession, fallen: boolean) {
    const { desk, show: { me, mate } } = this, [mine, theirs] = [session.table[session.seat], session.table[1 - session.seat]];
    // The partner is noticed in the game itself, as the room says no word of it.
    const there = fallen ? theirs.away ? "away" : theirs.here ? "here" : "none" : !mate || !isHere(mate.f) ? "none" : isAttending(mate.f) ? "here" : "away";
    const ready = !!me && Ready.has(me), theirReady = !!mate && Ready.has(mate.f);
    const { room } = desk.ux;
    if (!room) return;
    if (there !== (room.mate === "left" ? "none" : room.mate) || ready !== room.mine || theirReady !== room.theirs) desk.tell({ k: "company", mate: there, mine: ready, theirs: theirReady });
    if (!fallen) return;
    // The room takes a moment to answer. If it never does, they can ask again.
    const again = mine.asks || performance.now() - this.askedAt < answersWithin * 1000;
    if (again !== desk.ux.room?.again || theirs.asks !== desk.ux.room.theirAgain) desk.tell({ k: "again", mine: again, theirs: theirs.asks });
  }

  // The best game to go on from without anyone's help. What is in memory is
  // never older than what was put away.
  private best(room: string): Kept | undefined {
    const holds = this.room === room ? this.session?.holds : undefined;
    return holds ? { holds, state: this.session!.copy().state } : roomStore.best(room);
  }

  private hear(m: FromRoom) {
    switch (m.k) {
      case "room": this.running = m.running; break;
      case "seat":
        // After a dropped line it is the same place, and the same session.
        if (this.room !== m.code || this.session?.seat !== m.seat) this.sit(m.code, m.seat);
        this.desk.tell({ k: "seat", code: m.code, token: m.token, seat: m.seat });
        break;
      case "start": this.start(m); break;
      case "give": this.give(m); break;
      case "part": this.take(m); break;
      case "refused":
        this.clear();
        this.desk.tell({ k: "refused", why: m.why });
        break;
    }
  }
  private sit(room: string, seat: Seat) {
    this.room = room;
    const session: SharedSession = this.session = new SharedSession(seat, this.screen, {
      packet: bytes => this.link?.sendPacket(bytes),
      report: (tick, hash, { seed, progress }) => this.link?.send({ k: "report", tick, hash, seed, progress }),
      arrive: moved => {
        const anew = this.stage.arrive(session, moved || !this.shown);
        this.shown = true;
        this.report();
        if (anew && session.stage === "falling") this.stage.fall();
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
    // Whoever was here left the clearing. Their fighter can't fade out of a new game.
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
    }).catch(() => { if (this.awaited === awaited) this.link?.send({ k: "lost" }); });
  }
}
