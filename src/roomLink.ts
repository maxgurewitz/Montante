import { dial, type Host, type Way } from "./roomTransport";
import { messagesFromRoom, writeToRoom, type Bytes, type FromRoom, type Hello, type ToRoom } from "./wire";

// A place in a room. The token is the only proof of whose it is.
export interface Seating { readonly code: string; readonly token: string }

// The room sends sixty packets a second, and twice a second somebody looks if
// any came. After this many looks in vain the line is dead, whatever the
// network thinks. A new one takes longer. The clock would be a bad judge: a page
// that froze for a while has packets waiting, and a freeze is a single look.
const silence = 8, patience = 18;
interface Handlers {
  // What to say first. It is asked again for each new line, as the game may
  // have gone on since the last.
  hello(place: Seating | undefined): Hello;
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
  constructor(private readonly host: Host, public place: Seating | undefined, private readonly on: Handlers) { void this.dial(); }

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
      this.post(this.on.hello(this.place));
    } catch { over(); }
  }
  private hear(m: FromRoom) {
    if (m.k === "refused" && !this.up) this.close();
    if (m.k === "seat") {
      this.attempts = 0;
      this.place = { code: m.code, token: m.token };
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
  // Leaves for good.
  leave() {
    this.send({ k: "leave" });
    const way = this.up ? this.line?.way : undefined;
    // The room hangs up once it has heard. Give it a moment.
    if (way) { this.line = undefined; setTimeout(() => { try { way.close(); } catch { /* Already gone. */ } }, 1000); }
    this.close();
  }
  // Hangs up. The room keeps the seat for when the player comes back.
  close() {
    this.closed = true; this.up = false;
    clearInterval(this.watch);
    clearTimeout(this.retry);
    this.hangUp();
  }
}
