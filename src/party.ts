import { edition } from "./gameCopy";
import { idle } from "./rules/input";
import { RoomLink } from "./roomLink";
import { type Kept, roomStore } from "./roomStore";
import { builtFor, type Host, hostNamed, speaks } from "./roomTransport";
import { isHere } from "./rules/fighter";
import { isAttending } from "./rules/presence";
import { Ready, type Seat } from "./rules/schema";
import { layShared, type Screen, SharedSession } from "./session";
import { devFixtures, query } from "./study";
import type { Desk } from "./ux/desk";
import { asleep, callOf, codeOf, pair, whoOf, type Company, type Device, type Mate, type Online, type Sent, type Ux } from "./ux/machine";
import { browserFor } from "./ux/shelf";
import { inviteTo } from "./ux/words";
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
const link = new URL(location.pathname, location.href);
// The game itself takes an invite for what it is.
if (devFixtures) link.searchParams.set("fixture", pair);
if (named) for (const key of ["server", "transport", "cert"]) if (query.has(key)) link.searchParams.set(key, query.get(key)!);
link.searchParams.set("join", "");
// What this page can do about a second player.
export const reach: Online = host
  ? { is: "yes", over: host.transport === "websocket" ? "tcp" : "udp", link: link.href, stranger: named && !named.local ? new URL(named.url).host : undefined }
  : { is: "no", why: asked && !named ? "garbled" : !rooms ? "serverless" : "too old" };
export const device: Device = matchMedia("(pointer: coarse)").matches ? { is: "phone", shares: !!navigator.share } : { is: "computer" };
// How often a hidden page looks after its game, in seconds.
const heartbeat = .5;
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

function differs(now: Company, known: Mate | undefined): boolean {
  switch (now.is) {
    case "nobody": return known?.is !== "nobody";
    case "away": return known?.is !== "away" || known.mine !== now.mine;
    case "here": return known?.is !== "here" || known.mine !== now.mine || known.theirs !== now.theirs;
  }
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
  // The room said to start from a copy. These are the parts so far.
  private awaited?: Extract<FromRoom, { k: "start" }>;
  private parts: Bytes[] = [];

  constructor(private readonly show: Show, private readonly screen: Screen, private readonly desk: Desk, private readonly stage: Stage) {
    // The same place, opened in another tab, is that tab's from now on. Two
    // pages that both call back would throw each other out forever.
    this.tabs.onmessage = ({ data }) => { if (this.code && data === this.code) this.desk.tell({ k: "elsewhere" }); };
  }
  private readonly tabs = new BroadcastChannel("montante-rooms");
  // True from the first call to a room until the player leaves it.
  get online() { return !!callOf(this.desk.ux); }
  get code() { const call = callOf(this.desk.ux); return call && codeOf(call); }
  get partnerName() { const call = callOf(this.desk.ux); return call ? "Your " + whoOf(call) : "Companion"; }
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
  call() {
    if (!host) return;
    this.link = new RoomLink(host, {
      // Asked anew for each line, as the room has a name by then, and the run
      // may have gone on.
      hello: () => {
        const call = callOf(this.desk.ux)!, code = codeOf(call);
        return { k: "hello", protocol, edition, want: call.want, seed: this.stage.seed(), me: browserFor(host.url), code, holds: code ? this.best(code)?.holds : undefined };
      },
      message: m => this.hear(m), packet: bytes => this.session?.hear(readDown(bytes)), dropped: () => this.report(),
    });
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
    this.link = this.session = this.awaited = undefined;
    this.parts = [];
    this.shown = false;
  }
  async share(code: string) {
    if (reach.is === "no") return;
    const url = inviteTo(reach, code), shares = device.is === "phone" && device.shares;
    let how: Sent = shares ? "shared" : "copied";
    try {
      if (shares) await navigator.share({ title: "Montante", text: "Fight beside me in Montante", url });
      else await navigator.clipboard.writeText(url);
    } catch (error) {
      // They closed the list of apps again.
      if (error instanceof DOMException && error.name === "AbortError") return;
      how = "spelled";
    }
    this.desk.tell({ k: "sent", code, how });
  }

  // ---- Nobody looks at the page
  private slept = false;
  watch(ux: Ux) {
    const sleeps = asleep(ux);
    if (sleeps !== this.slept) this.sleep(this.slept = sleeps);
    this.beat(ux.hidden && !!callOf(ux) && !sleeps);
  }
  sleep(on: boolean) {
    if (on) this.session?.keep();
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
    const { link, session, desk } = this, { place } = desk.ux;
    if (!link || !this.online) return;
    if (!link.up || !session?.ready) { if (place.at === "clearing" && place.sheet.at === "room") desk.tell({ k: "dropped" }); return; }
    // Only what the room has decided counts here. A guess may be taken back.
    if (session.stage !== "waiting") { if (place.at === "clearing") desk.tell({ k: "begun" }); return; }
    const now = this.company(), known = place.at === "clearing" && place.sheet.at === "room" ? place.sheet.mate : undefined;
    if (differs(now, known)) desk.tell({ k: "company", mate: now });
  }
  // The partner is noticed in the game itself, as the room says no word of it.
  private company(): Company {
    const { me, mate } = this.show, mine = !!me && Ready.has(me);
    if (!mate || !isHere(mate.f)) return { is: "nobody" };
    return isAttending(mate.f) ? { is: "here", mine, theirs: Ready.has(mate.f) } : { is: "away", mine };
  }

  // The best game to go on from without anyone's help. What is in memory is
  // never older than what was put away.
  private best(room: string): Kept | undefined {
    const holds = this.room === room ? this.session?.holds : undefined;
    // In the clearing there is nothing to bring back yet.
    if (holds) return holds.progress ? { holds, state: this.session!.copy().state } : undefined;
    return roomStore.best(room);
  }

  private hear(m: FromRoom) {
    switch (m.k) {
      case "seat":
        // After a dropped line it is the same place, and the same session.
        if (this.room !== m.code || this.session?.seat !== m.seat) this.sit(m.code, m.seat);
        // What to play from here on is still to come.
        this.session!.wait();
        this.desk.tell({ k: "seat", code: m.code });
        this.tabs.postMessage(m.code);
        break;
      case "start": this.start(m); break;
      case "give": this.give(m); break;
      case "part": this.take(m); break;
      case "refused":
        this.session?.keep();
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
      keep: (copy, about) => { if (about.progress) roomStore.keep(room, copy, about); },
      saved: save => roomStore.save(room, seat, save),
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
