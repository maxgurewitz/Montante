import { type Sheet, WaitingRoom, type Way } from "./coopView";
import { edition } from "./gameCopy";
import { idle } from "./rules/input";
import { type About, RoomLink, type Ticket, tickets } from "./roomLink";
import { type Kept, roomStore } from "./roomStore";
import { builtFor, type Host, hostNamed, speaks } from "./roomTransport";
import { isHere } from "./rules/fighter";
import { isAttending } from "./rules/presence";
import { Ready, type Seat } from "./rules/schema";
import { runStore, type Waiting } from "./runStore";
import { layShared, type Screen, SharedSession } from "./session";
import { devFixtures, query } from "./study";
import { romans } from "./view/hud";
import type { Show } from "./view/show";
import { type Bytes, type Copy, type FromRoom, type Hello, packCopy, protocol, readDown, type Refusal, unpackCopy } from "./wire";

const game = document.getElementById("game")!;
const primaryTouch = matchMedia("(pointer: coarse)");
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
const host = rooms && speaks(rooms.transport) ? rooms : undefined;
const stranger = named && !named.local ? new URL(named.url).host : undefined;
// A phone has a list of apps to send a link with. Elsewhere it is copied.
const shares = primaryTouch.matches && !!navigator.share;
// How often a hidden page looks after its game, in seconds.
const heartbeat = .5;
const tooOld = "This browser can't play online yet. The newest Chrome, Edge, Firefox or Safari can.";
const garbled = "This link is damaged or incomplete, so it leads to no server. Ask for it again.";
const serverless = "This page doesn't know a server for playing with others yet.";
const unreachable = host?.transport === "websocket" ? "The server can't be reached. Check your connection. I'll keep trying."
  : "The server can't be reached. Some networks block the kind of connection that it needs. I'll keep trying.";
// Free hosts, which take only WebSockets, put a server to sleep while nobody plays.
const waking = "The server may have been asleep, as nobody has played for a while. Waking it can take a minute.", wakesWithin = 90;
// How long somebody waits for an answer before the page says why, in seconds.
const patientFor = 4;
// How long the room may take to pass on that somebody wants to play again, or
// that the run has begun.
const answersWithin = 3;
// A server that was looked at this recently is still awake.
const staysAwake = 600;
const together = "The run begins when you're both ready.";
const title = document.title;

// Where the player is in the clearing while no room holds them.
type Page =
  // What there is to go back to is looked up once, when the page comes up.
  | { at: "choose"; left?: { run?: Ticket; saved?: Waiting } }
  | { at: "code"; note?: string }
  | { at: "invited" }
  // Something came to nothing. It says why, and how to go on.
  | { at: "over"; title: string; note: string; ways: readonly Way[] };

interface Stage {
  // The land of the run that is about to begin.
  seed(): number;
  // The companion steps in, and the two set off on this machine alone.
  enlist(): void;
  // Go on with the run that this player and the companion left.
  resume(): void;
  // Says in the game that this player is ready, or not yet.
  ready(on: boolean): void;
  // The clearing is empty again, but for this player.
  clear(): void;
  // The run is over for them. They stand in a clearing, to choose anew.
  gather(): void;
  // Back to the title.
  leave(): void;
  // The room's game is here. `moved` is true when it isn't the one, or the
  // place in it, that was on the screen a moment ago.
  arrive(session: SharedSession, moved: boolean): void;
  // A hidden page has no frames. This much time has passed all the same.
  tick(seconds: number): void;
  // The partner has come.
  chime(): void;
}

// The second player: how they are found, who they are and what the room says
// about them. The room's game arrives here and is played by a SharedSession.
export class Party {
  private readonly panel = new WaitingRoom(() => this.back());
  private page: Page = { at: "choose" };
  private link?: RoomLink;
  private session?: SharedSession;
  // Which room the session's game belongs to, and whether it has been on the screen.
  private room = "";
  private shown = false;
  // The room said to start from a copy. These are the parts so far.
  private awaited?: Extract<FromRoom, { k: "start" }>;
  private parts: Bytes[] = [];
  // What this player asked the room for, and when. Nobody has answered since.
  private want: Hello["want"] = "invite";
  private since = 0;
  // The room knows that the run has begun, or was told so at this time.
  private running = false;
  private toldAt = -Infinity;
  // Who else has been here in this room: they stand here, or came and left.
  private met = false;
  private deserted = false;
  // The link itself, for a browser that can neither share nor copy it.
  private spelled?: string;
  // An invite link is followed once. After that the player chooses for themselves.
  private followed = false;
  private readonly invitedTo = query.get("join")?.toUpperCase();

  constructor(private readonly show: Show, private readonly screen: Screen, private readonly stage: Stage) {}
  // True from the first call to a room until the player leaves it.
  get online() { return !!this.link; }
  get who() { return this.link?.knows.who ?? "friend"; }
  get partnerName() { return this.link ? "Your " + this.who : "Companion"; }
  // This browser is in a shared run and has lost the room.
  get offline() { return !!this.link && !!this.session && !this.link.up; }
  // A link brought the player here, or this same tab was in a room a moment
  // ago. Either way they go straight to the clearing.
  private get invited() { return !!host && !!this.invitedTo && !this.followed; }
  get expected() { return this.invited || this.interrupted; }
  private get interrupted() {
    const ticket = host && tickets.resuming(host) ? tickets.load(host) : undefined;
    return !!ticket && (!this.invitedTo || ticket.code === this.invitedTo);
  }
  // How much of the picture the choices cover, while there are any.
  get covers() { return this.panel.open ? this.panel.covers : undefined; }

  // ---- The clearing before a run
  get waiting() { return this.panel.open; }
  private open() {
    if (this.panel.open) return;
    game.toggleAttribute("data-gathering", true);
    this.panel.show(true);
    this.rouse();
    if (this.link) return;
    if (this.interrupted) { this.followed = true; this.join("return", undefined, tickets.load(host!)); }
    else if (this.invited) this.page = { at: "invited" };
  }
  private close() {
    this.name(title);
    if (!this.panel.open) return;
    game.toggleAttribute("data-gathering", false);
    this.panel.show(false);
    this.page = { at: "choose" };
  }
  // Called each frame, with the game on the screen entered. `gathering` is true
  // in the clearing before a run.
  frame(gathering: boolean) {
    this.report();
    if (!gathering) { this.close(); return; }
    this.open();
    this.welcome();
    this.panel.update(this.sheet());
  }
  // The rules begin the run. The room only has to know that it did, so that
  // nobody else comes in and a place is kept for as long as the other one plays.
  private report() {
    const { link, session } = this;
    if (!link?.up || !session || this.running && link.knows.begun || (session.stage ?? "waiting") === "waiting") return;
    if (!link.knows.begun) link.note({ begun: true });
    if (this.running || performance.now() - this.toldAt < answersWithin * 1000) return;
    this.toldAt = performance.now();
    link.send({ k: "begin" });
  }
  // The partner is noticed in the game itself, as the room says no word of it.
  private welcome() {
    const { link, session, show: { mate } } = this, here = !!link && !!session?.ready && !!mate && isAttending(mate.f);
    if (here && !this.met) {
      // Whoever walks in to somebody already knows that they are there.
      if (session!.seat === 0 || this.deserted) this.stage.chime();
      this.deserted = false;
    }
    if (here) this.met = true;
    else if (link?.up && session?.ready && mate && isHere(mate.f)) this.met = false;
    this.name(!here ? title : `Your ${this.who} is ${Ready.has(mate!.f) ? "ready" : "here"} – ${title}`);
  }
  // The tab says it too, for somebody who looks at another one.
  private name(text: string) { if (document.title !== text) document.title = text; }

  // ---- What the player can choose from
  private sheet(): Sheet {
    const { page, link, show: { mate } } = this;
    if (link) return this.roomSheet(link, mate);
    if (mate) return { id: "companion", title: "The run begins", note: "Your companion walks in, and the ring closes.", ways: [] };
    switch (page.at) {
      case "choose": return this.choices(page.left ??= { run: host && tickets.back(host), saved: runStore.best("pair") });
      case "code": return { id: "code", title: "Enter your friend's code", note: page.note, enter: code => this.join("join", code),
        ways: [] };
      case "invited": return { id: "invited", title: "You're invited", note: "A friend is waiting for you in the clearing.", server: stranger,
        ways: [{ id: "accept", label: "Join them", look: "main", go: () => this.accept() }] };
      case "over": return { id: "over", title: page.title, note: page.note, ways: page.ways };
    }
  }
  private choices({ run, saved }: { run?: Ticket; saved?: Waiting }): Sheet {
    const ways: Way[] = [];
    if (run) ways.push({ id: "return", label: "Go back to your run", small: `Your place is kept while your ${run.who ?? "friend"} fights on`,
      go: () => this.join("return", undefined, run) });
    if (saved) ways.push({ id: "resume", label: "Go on with the AI", small: saved.save ? `Wave ${romans(saved.save.wave)}, ${saved.save.kills} slain` : "Where you left off",
      go: () => this.stage.resume() });
    if (host) ways.push({ id: "invite", label: "Invite a friend", small: "They tap your link and walk in", go: () => this.join("invite") },
      { id: "find", label: "Find a partner", small: "Meet whoever else is looking", go: () => this.join("find") });
    ways.push(this.withCompanion("Fight with the AI", saved ? "Starts a new run" : "Starts straight away"));
    if (host) ways.push({ id: "code-in", label: "I have a code", look: "link", go: () => { this.page = { at: "code" }; } });
    return { id: "choose", title: "Who fights beside you?", ways, server: stranger,
      note: asked && !named ? garbled : !rooms ? serverless : !host ? tooOld : undefined };
  }
  private withCompanion(label: string, small?: string): Way {
    return { id: "companion", label, small, go: () => { this.quit(); this.stage.enlist(); } };
  }
  private roomSheet(link: RoomLink, mate: Show["mate"]): Sheet {
    const { who, session } = this, { sent } = link.knows, code = link.ticket?.code;
    if (!link.up || !session?.ready) return this.calling(link);
    const readyWay: Way = { id: "ready", label: "Ready", look: "main", go: () => this.stage.ready(true) };
    const notYet: Way = { id: "not-yet", label: "Not yet", look: "plain", go: () => this.stage.ready(false) };
    if (mate && isHere(mate.f)) {
      const mine = !!this.show.me && Ready.has(this.show.me), theirs = Ready.has(mate.f);
      if (!isAttending(mate.f)) return { id: "away", title: `Your ${who} has stepped away`, note: "Give them a moment. " + together, ways: [mine ? notYet : readyWay] };
      if (mine && theirs) return { id: "closing", title: "The run begins", note: "The ring closes, and the gifts come up.", ways: [] };
      if (mine) return { id: "mine", title: "You're ready", note: `Waiting for your ${who}…`, ways: [notYet] };
      if (theirs) return { id: "theirs", title: `Your ${who} is ready`, note: "Press Ready to close the ring and begin.", ways: [readyWay] };
      return { id: "here", title: `Your ${who} is here`, note: together, ways: [readyWay] };
    }
    if (who === "partner") return { id: "finding", title: this.deserted ? "Your partner has left" : "Looking for a partner",
      note: (this.deserted ? "" : "Nobody else is looking right now. ") + (this.deserted ? "The next one" : "The first") + " to come along will walk in here.",
      ways: [{ id: "invite", label: "Invite a friend instead", go: () => this.join("invite") }, this.withCompanion("Fight with the AI instead")] };
    const send: Way = { id: "send", look: sent ? "plain" : "main", go: () => { void this.share(); },
      label: shares ? sent ? "Send it again" : "Send the invite" : sent ? "Copy the link again" : "Copy the invite link" };
    if (this.spelled) return { id: "spelled", title: "Send your friend this link", note: this.spelled, ways: [], code };
    if (sent) return { id: "sent", title: sent === "shared" ? "Invite sent" : "Invite link copied", code, ways: [send],
      note: (sent === "shared" ? "" : "Paste it to your friend. ") + "It works for ten minutes, even if you leave this page." };
    return { id: "inviting", title: this.deserted ? "Your friend has left" : "Waiting for your friend", code, ways: [send],
      note: this.deserted ? "You can invite them again, or somebody else." : "Your place is kept while you send the invite." };
  }
  // Nobody has answered yet, or the line has dropped.
  private calling(link: RoomLink): Sheet {
    const { want } = this, waited = (performance.now() - this.since) / 1000, settled = this.shown;
    const asleep = host!.transport === "websocket" && !host!.local && navigator.onLine && waited < wakesWithin && !settled;
    const heading = link.knows.begun ? "Going back to your run…" : settled || want === "return" ? "Getting back to the clearing…"
      : want === "invite" ? "Making room for your friend…" : want === "find" ? "Looking for a partner…" : "Walking over to your friend…";
    const slow = !link.up && (waited > patientFor || link.tries > 1);
    return { id: "calling", title: heading, note: !slow ? undefined : asleep ? waking : unreachable,
      ways: slow ? [this.withCompanion("Fight with the AI instead")] : [] };
  }
  // One step back, from wherever they are.
  back() {
    if (this.link || this.show.mate) { this.quit(); this.stage.clear(); this.page = { at: "choose" }; }
    else if (this.page.at !== "choose") { this.dropInvite(); this.page = { at: "choose" }; }
    else this.stage.leave();
  }

  // ---- Invites
  private async share() {
    const { link } = this, url = new URL(location.pathname, location.href);
    url.searchParams.set("fixture", "co-op");
    url.searchParams.set("join", link?.ticket?.code ?? "");
    if (named) for (const key of ["server", "transport", "cert"]) if (query.has(key)) url.searchParams.set(key, query.get(key)!);
    try {
      if (shares) await navigator.share({ title, text: "Fight beside me in Montante", url: url.href });
      else await navigator.clipboard.writeText(url.href);
      link?.note({ sent: shares ? "shared" : "copied" });
    } catch (error) {
      // They closed the list of apps again.
      if (error instanceof DOMException && error.name === "AbortError") return;
      this.spelled = url.href;
    }
  }
  // The link has done its work. A reload shouldn't follow it again.
  private dropInvite() {
    this.followed = true;
    const url = new URL(location.href);
    if (!url.searchParams.has("join")) return;
    url.searchParams.delete("join");
    history.replaceState(history.state, "", url);
  }
  private accept() {
    const code = this.invitedTo!, back = tickets.back(host!);
    this.followed = true;
    // It may be the invite to a run that they only stepped out of.
    if (back?.code === code) this.join("return", undefined, back);
    else this.join("join", code);
  }
  // Something came to nothing. Say what, and offer a way on.
  private over(why: Refusal, want: Hello["want"], { who = "friend", begun, code }: Partial<Ticket>) {
    const other: Way = { id: "choose", label: "Choose someone else", go: () => { this.dropInvite(); this.page = { at: "choose" }; } };
    const instead = (label: string): Way => ({ id: "invite", label, look: "main", go: () => { this.dropInvite(); this.join("invite"); } });
    const say = (title: string, note: string, ...ways: Way[]) => { this.page = { at: "over", title, note, ways: [...ways, other] }; };
    if (why === "busy") say("Every place is taken", "Too many games are being played right now. Try again in a few minutes.",
      { id: "retry", label: "Try again", look: "main", go: () => this.join(want, code) });
    else if (why === "version") say("Your pages don't match", want === "join" || begun ? "One of you has an older edition of the game. Reload both pages to play together."
      : "This page is older than the server. Reload it to play online.", { id: "reload", label: "Reload this page", look: "main", go: () => location.reload() });
    else if (begun) say("That run is over", `Your ${who} stopped playing, or you were both away for too long.`, instead("Invite a friend"));
    else if (want === "return" && who === "partner") this.join("find");
    else if (want === "return") say("Your invite has run out", "It lasts for ten minutes after you leave this page.", instead("Make a new invite"));
    else if (why === "full") say("This place is taken", "Your friend's run has begun, or somebody else came first.", instead("Invite them instead"));
    else if (this.page.at === "code") this.page = { at: "code", note: "No game has that code. Check the letters, or ask your friend for a new one." };
    else say("This invite has run out", "Your friend has left the clearing.", instead("Invite them instead"));
  }

  // ---- The line to the room
  // Look at the server as soon as somebody may want it. If it sleeps, it is up
  // by the time that they have chosen.
  private rousedAt = -Infinity;
  private rouse() {
    if (!host || host.local || host.transport !== "websocket" || performance.now() - this.rousedAt < staysAwake * 1000) return;
    this.rousedAt = performance.now();
    void fetch(new URL("/health", host.url), { mode: "no-cors", cache: "no-store" }).catch(() => { /* The line itself will say so. */ });
  }
  private join(want: Hello["want"], code?: string, ticket?: Ticket) {
    if (!host) return;
    this.quit();
    if (want !== "join") this.dropInvite();
    const back = tickets.back(host);
    if (!ticket && !back) roomStore.forget();
    this.want = want;
    this.since = performance.now();
    const hello = (ticket?: Ticket): Hello => {
      const common = { k: "hello" as const, protocol, edition, seed: this.stage.seed() };
      if (!ticket) return { ...common, want, code };
      // Only a run is worth going on with alone. A clearing where nobody came
      // would be opened again with a place kept for nobody.
      const holds = this.best(ticket.code)?.holds;
      return { ...common, want: "return", code: ticket.code, token: ticket.token, holds: holds?.begun ? holds : undefined };
    };
    const about: About = ticket ? { who: ticket.who, sent: ticket.sent, begun: ticket.begun } : { who: want === "find" ? "partner" : "friend" };
    this.link = new RoomLink(host, ticket, { hello, message: m => this.hear(m), packet: bytes => this.session?.hear(readDown(bytes)),
      line: up => { if (!up) this.since = performance.now(); } }, about);
  }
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
    const { session, link, who } = this;
    if (!session || !link) return { waiting: false };
    if (!link.up || !session.ready) return { note: "Reconnecting…", waiting: true };
    const { table, seat } = session, mine = table[seat], theirs = table[1 - seat];
    // The room takes a moment to answer. If it never does, they can ask again.
    const waiting = mine.asks || performance.now() - this.askedAt < answersWithin * 1000;
    if (theirs.away) return { note: waiting ? `Your ${who} has stepped away. Waiting for them…` : `Your ${who} has stepped away.`, waiting };
    if (!theirs.here) return { note: waiting ? "Starting again…" : `Your ${who} has left.`, waiting };
    if (theirs.asks) return { note: waiting ? "Starting again…" : `Your ${who} wants to play again.`, waiting };
    return { note: waiting ? `Waiting for your ${who} to press Play again…` : undefined, waiting };
  }

  // ---- Stepping out
  // Nobody looks at the page, or somebody does again.
  sleep(on: boolean) {
    this.heart?.terminate();
    this.heart = undefined;
    if (on && this.link && this.panel.open && !primaryTouch.matches) { this.beat(); return; }
    if (on && this.link) this.session?.keep();
    this.link?.sleep(on);
  }
  // On a computer the player may wait in another tab. A hidden page has no
  // frames, and its own timers all but stop, but those of a worker don't. A
  // phone soon stops the whole page, so there the room keeps the place instead.
  private heart?: Worker;
  private beat() {
    const source = URL.createObjectURL(new Blob([`setInterval(() => postMessage(0), ${heartbeat * 1000})`], { type: "text/javascript" }));
    this.heart = new Worker(source);
    URL.revokeObjectURL(source);
    this.heart.onmessage = () => {
      this.stage.tick(heartbeat);
      if (this.panel.open || !document.hidden) return;
      // The run has begun without them. Protect their fighter until they look.
      this.sleep(true);
      this.stage.chime();
      this.name("The run has begun – " + title);
    };
  }
  // The player leaves this run for the clearing. While it goes on, their place
  // in it is kept.
  stepOut() {
    if (this.link && this.session?.stage === "playing") {
      this.session.keep();
      this.link.park();
      this.hangUp();
    } else this.leave();
  }
  // Leaves the room for good, unless it holds a run.
  private quit() {
    if (!this.link) return;
    if (this.link.knows.begun) { this.link.park(); this.hangUp(); } else this.leave();
  }
  private leave() {
    if (this.link?.knows.begun) roomStore.forget();
    this.link?.leave();
    this.hangUp();
  }
  private hangUp() {
    this.link = this.session = this.awaited = this.spelled = undefined;
    this.parts = [];
    this.shown = this.running = this.met = this.deserted = false;
    this.askedAt = this.toldAt = -Infinity;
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
        break;
      case "start": this.start(m); break;
      case "give": this.give(m); break;
      case "part": this.take(m); break;
      case "refused": this.refused(m.why); break;
    }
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
    if (m.how === "fresh") {
      this.shown = false;
      if (this.met) {
        this.met = false;
        this.deserted = true;
        this.link?.note({ sent: undefined });
        this.spelled = undefined;
      }
    }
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
  private refused(why: Refusal) {
    const { want, shown, link, panel } = this, ticket = { ...link?.ticket, ...link?.knows };
    this.hangUp();
    if (!panel.open) this.stage.gather();
    else if (shown) this.stage.clear();
    this.over(why, want, ticket);
  }
}
