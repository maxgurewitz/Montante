import { dial, type Host, type Way } from "./roomTransport";
import { messagesFromRoom, writeToRoom, type Bytes, type FromRoom, type Hello, type ToRoom } from "./wire";

// What the player should be told about a place, once the page has forgotten.
export interface About {
  // A friend was invited or did the inviting. A partner was found.
  who?: "friend" | "partner";
  // How the invite left this page, if it has.
  sent?: "shared" | "copied";
  // The run has begun, so there is something to go back to.
  begun?: boolean;
}
export type Ticket = About & { server: string; code: string; token: string };
const key = "montante-room", tabKey = "montante-room-tab", keptKey = "montante-room-kept";
const read = (store: Storage, name: string): Ticket | undefined => {
  const t = JSON.parse(store.getItem(name) ?? "null");
  return t && [t.server, t.code, t.token].every(s => typeof s === "string") ? t : undefined;
};
// The token is the only proof of who holds a place, so only the server that
// gave it may see it again. This tab's own ticket comes first, so two tabs can
// sit in different rooms. A run that the player stepped out of has a ticket of
// its own, so that looking for somebody else doesn't lose it.
export const tickets = {
  load({ url }: Host): Ticket | undefined {
    try { return [read(sessionStorage, tabKey), read(localStorage, key)].find(ticket => ticket?.server === url); } catch { return undefined; }
  },
  save(ticket: Ticket) {
    const text = JSON.stringify(ticket);
    try { sessionStorage.setItem(tabKey, text); localStorage.setItem(key, text); } catch { /* Optional storage. */ }
  },
  forget(ticket: Ticket | undefined) {
    if (!ticket) return;
    try {
      if (read(sessionStorage, tabKey)?.token === ticket.token) sessionStorage.removeItem(tabKey);
      for (const name of [key, keptKey]) if (read(localStorage, name)?.token === ticket.token) localStorage.removeItem(name);
    } catch { /* Optional storage. */ }
  },
  // The player steps out of a run that goes on without them.
  keep(ticket: Ticket) {
    this.forget(ticket);
    try { localStorage.setItem(keptKey, JSON.stringify(ticket)); } catch { /* Optional storage. */ }
  },
  // The run that this player could go back to.
  back(host: Host): Ticket | undefined {
    try {
      const kept = read(localStorage, keptKey), last = this.load(host);
      return kept?.server === host.url ? kept : last?.begun ? last : undefined;
    } catch { return undefined; }
  },
  // True when this same tab was playing before it reloaded.
  resuming({ url }: Host) { try { return read(sessionStorage, tabKey)?.server === url; } catch { return false; } },
};

// The room sends sixty packets a second, and twice a second somebody looks if
// any came. After this many looks in vain the line is dead, whatever the
// network thinks. A new one takes longer. The clock would be a bad judge: a page
// that froze for a while has packets waiting, and a freeze is a single look.
const silence = 8, patience = 18;
interface Handlers {
  // What to say first. It is asked again for each new line, as the game may
  // have gone on since the last.
  hello(ticket: Ticket | undefined): Hello;
  message(m: FromRoom): void;
  packet(bytes: Uint8Array): void;
  // Called with false the moment the line drops, and true once it is back.
  line(up: boolean): void;
}
// What crossed one line, for checks that wait until all of it has arrived.
export interface Tally { sent: { packets: number; bytes: number }; heard: { packets: number; bytes: number } }
interface Line {
  // Set as soon as it is dialled, so that it can be given up.
  call?: { close(): void };
  // Set once somebody has answered.
  way?: Way;
  tally: Tally;
}

// One browser's line to its room. If it drops, it keeps calling back with the
// same private token until the room answers or says the game is over.
export class RoomLink {
  private line?: Line;
  private retry?: ReturnType<typeof setTimeout>;
  private attempts = 0;
  private quiet = 0;
  private readonly watch = setInterval(() => {
    // A dead network rarely says goodbye.
    if (this.line && ++this.quiet > (this.up ? silence : patience)) this.drop();
  }, 500);
  private closed = false;
  private asleep = false;
  up = false;
  constructor(private readonly host: Host, public ticket: Ticket | undefined, private readonly on: Handlers, private about: About = {}) { void this.dial(); }
  get knows(): Readonly<About> { return this.about; }
  note(news: About) {
    this.about = { ...this.about, ...news };
    if (!this.ticket || this.closed) return;
    this.ticket = { ...this.ticket, ...this.about };
    tickets.save(this.ticket);
  }

  private async dial() {
    if (this.closed || this.asleep) return;
    const line: Line = this.line = { tally: { sent: { packets: 0, bytes: 0 }, heard: { packets: 0, bytes: 0 } } };
    const mine = () => line === this.line, over = () => { if (mine()) this.drop(); }, messages = messagesFromRoom();
    this.quiet = 0;
    try {
      const way = await dial(this.host, {
        piece: bytes => {
          if (!mine()) return;
          this.quiet = 0;
          line.tally.heard.bytes += bytes.length;
          try { for (const m of messages.take(bytes)) this.hear(m); } catch { over(); }
        },
        packet: bytes => {
          if (!mine()) return;
          this.quiet = 0;
          line.tally.heard.packets++;
          if (this.up) this.on.packet(bytes);
        },
        over,
      }, call => { if (mine()) line.call = call; else call.close(); });
      if (!mine()) { way.close(); return; }
      line.way = way;
      this.post(this.on.hello(this.ticket));
    } catch { over(); }
  }
  private hear(m: FromRoom) {
    if (m.k === "refused" && !this.up) { if (m.why !== "busy") tickets.forget(this.ticket); this.close(); }
    if (m.k === "seat") {
      this.attempts = 0;
      this.ticket = { ...this.about, server: this.host.url, code: m.code, token: m.token };
      tickets.save(this.ticket);
      if (!this.up) { this.up = true; this.on.line(true); }
    }
    this.on.message(m);
  }

  private hangUp() {
    const call = this.line?.call;
    this.line = undefined;
    try { call?.close(); } catch { /* It never got as far as a line. */ }
  }
  private drop() {
    this.hangUp();
    if (this.up) { this.up = false; this.on.line(false); }
    if (this.closed || this.asleep) return;
    clearTimeout(this.retry);
    this.retry = setTimeout(() => { void this.dial(); }, Math.min(4000, 300 * 2 ** this.attempts++));
  }
  // A hidden tab stops drawing, so its fighter would stand helpless. Hang up
  // instead, and the room protects the fighter until the player looks back.
  sleep(on: boolean) {
    if (this.closed || on === this.asleep) return;
    this.asleep = on;
    clearTimeout(this.retry);
    if (on) this.drop();
    else { this.attempts = 0; void this.dial(); }
  }
  // How often it has called without an answer.
  get tries() { return this.attempts; }
  get tally() { return this.line?.tally; }

  private post(message: ToRoom) {
    const { line } = this, bytes = writeToRoom(message);
    if (!line?.way) return;
    line.tally.sent.bytes += bytes.length;
    line.way.say(bytes);
  }
  send(message: ToRoom) { if (this.up) this.post(message); }
  sendPacket(bytes: Bytes) {
    const { line } = this;
    if (this.up && line?.way?.packet(bytes)) line.tally.sent.packets++;
  }
  // Steps out, and keeps the seat for when the player comes back.
  park() {
    if (this.ticket) tickets.keep(this.ticket);
    this.close();
  }
  // Leaves for good.
  leave() {
    this.send({ k: "leave" });
    tickets.forget(this.ticket);
    const way = this.up ? this.line?.way : undefined;
    // The room hangs up once it has heard. Give it a moment.
    if (way) { this.line = undefined; setTimeout(() => { try { way.close(); } catch { /* Already gone. */ } }, 1000); }
    this.close();
  }
  close() {
    this.closed = true; this.up = false;
    clearInterval(this.watch);
    clearTimeout(this.retry);
    this.hangUp();
  }
}
