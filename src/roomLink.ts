import { messagesFromRoom, writeToRoom, type Bytes, type FromRoom, type Hello, type ToRoom } from "./wire";

// Where a room server lives. One on this computer signs its own certificate,
// and says at /rooms.json which one to trust. Of any other, whoever shares the
// link has to say it: `cert` is the certificate's fingerprint.
export interface Host { readonly url: string; readonly local: boolean; readonly cert?: string }
// The server that a link names, as "address:port" and perhaps a fingerprint.
export function hostNamed(server: string, cert?: string | null): Host | undefined {
  if (/^http:\/\/(localhost|127\.0\.0\.1|\[::1\])(:\d+)?\/?$/.test(server)) return { url: new URL(server).origin, local: true };
  if (!/^([a-z0-9-]+(\.[a-z0-9-]+)*|\[[0-9a-f:]+\]):\d{1,5}$/i.test(server) || !URL.canParse("https://" + server)) return;
  // A fingerprint that lost its end on the way here would only fail later.
  if (cert && !/^[\w-]{43}$/.test(cert)) return;
  return { url: new URL("https://" + server).origin, local: false, ...(cert && { cert }) };
}
// Not every browser speaks QUIC to a page yet, and there is no other way in.
export const canPlayOnline = "WebTransport" in globalThis;

export type Ticket = { server: string; code: string; token: string };
const key = "montante-room", tabKey = "montante-room-tab";
const read = (store: Storage, name: string): Ticket | undefined => {
  const t = JSON.parse(store.getItem(name) ?? "null");
  return t && [t.server, t.code, t.token].every(s => typeof s === "string") ? t : undefined;
};
// The token is the only proof of who holds a place, so only the server that
// gave it may see it again. This tab's own ticket comes first, so two tabs can
// sit in different rooms.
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
      sessionStorage.removeItem(tabKey);
      if (read(localStorage, key)?.token === ticket.token) localStorage.removeItem(key);
    } catch { /* Optional storage. */ }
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
// Browsers are still changing over from one way to write packets to the other.
type Packets = Omit<WebTransportDatagramDuplexStream, "writable"> & { writable?: WritableStream<Uint8Array>; createWritable?(): WritableStream<Uint8Array> };
// What crossed one line, for checks that wait until all of it has arrived.
export interface Tally { sent: { packets: number; bytes: number }; heard: { packets: number; bytes: number } }
interface Line {
  transport?: WebTransport;
  stream?: WritableStreamDefaultWriter<Uint8Array>;
  packets?: WritableStreamDefaultWriter<Uint8Array>;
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
  constructor(private readonly host: Host, public ticket: Ticket | undefined, private readonly on: Handlers) { void this.dial(); }

  private async dial() {
    if (this.closed || this.asleep) return;
    const line: Line = this.line = { tally: { sent: { packets: 0, bytes: 0 }, heard: { packets: 0, bytes: 0 } } };
    this.quiet = 0;
    try {
      const { url, options } = await address(this.host);
      if (line !== this.line) return;
      const transport = line.transport = new WebTransport(url, { congestionControl: "low-latency", ...options });
      const over = () => { if (line === this.line) this.drop(); };
      transport.closed.then(over, over);
      await transport.ready;
      const { readable, writable } = await transport.createBidirectionalStream(), packets = transport.datagrams as unknown as Packets;
      if (line !== this.line) { transport.close(); return; }
      line.stream = writable.getWriter();
      line.packets = (packets.createWritable?.() ?? packets.writable!).getWriter();
      // A slow frame may let a few packets pile up. One that waited longer than
      // this to leave is of no use to anyone.
      packets.incomingHighWaterMark = 64;
      packets.outgoingMaxAge = 100;
      this.post(this.on.hello(this.ticket));
      void this.listen(line, packets.readable.getReader(), piece => {
        line.tally.heard.packets++;
        if (this.up) this.on.packet(piece);
      });
      const messages = messagesFromRoom();
      await this.listen(line, readable.getReader(), piece => {
        line.tally.heard.bytes += piece.length;
        for (const m of messages.take(piece)) this.hear(m);
      });
      over();
    } catch { if (line === this.line) this.drop(); }
  }
  private async listen(line: Line, from: ReadableStreamDefaultReader<Uint8Array>, take: (piece: Uint8Array) => void) {
    for (;;) {
      const { value, done } = await from.read().catch(() => ({ value: undefined, done: true }));
      if (done || line !== this.line) return;
      this.quiet = 0;
      take(value!);
    }
  }
  private hear(m: FromRoom) {
    if (m.k === "refused" && !this.up) { if (m.why !== "busy") tickets.forget(this.ticket); this.close(); }
    if (m.k === "seat") {
      this.attempts = 0;
      this.ticket = { server: this.host.url, code: m.code, token: m.token };
      tickets.save(this.ticket);
      if (!this.up) { this.up = true; this.on.line(true); }
    }
    this.on.message(m);
  }

  private hangUp() {
    const transport = this.line?.transport;
    this.line = undefined;
    try { transport?.close(); } catch { /* It never got as far as a line. */ }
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
    if (!line?.stream) return;
    line.tally.sent.bytes += bytes.length;
    line.stream.write(bytes).catch(() => { /* The line is gone, and says so itself. */ });
  }
  send(message: ToRoom) { if (this.up) this.post(message); }
  sendPacket(bytes: Bytes) {
    const { line } = this;
    if (!this.up || !line?.packets) return;
    line.tally.sent.packets++;
    line.packets.write(bytes).catch(() => { /* Another follows in a moment. */ });
  }
  // Leaves for good. Hanging up without leaving keeps the seat.
  leave() {
    this.send({ k: "leave" });
    tickets.forget(this.ticket);
    const transport = this.up ? this.line?.transport : undefined;
    // The room hangs up once it has heard. Give it a moment.
    if (transport) { this.line = undefined; setTimeout(() => { try { transport.close(); } catch { /* Already gone. */ } }, 1000); }
    this.close();
  }
  close() {
    this.closed = true; this.up = false;
    clearInterval(this.watch);
    clearTimeout(this.retry);
    this.hangUp();
  }
}

async function address({ url, local, cert }: Host): Promise<{ url: string; options?: WebTransportOptions }> {
  if (!local) return { url: new URL("/play", url).href, options: trusting(cert) };
  const { port, hash } = await (await fetch(url + "/rooms.json", { cache: "no-store" })).json() as { port: number; hash?: string };
  const { hostname } = new URL(url), name = hostname === "localhost" ? "127.0.0.1" : hostname;
  return { url: `https://${name}:${port}/play`, options: trusting(hash) };
}
// Fingerprints are written so that they fit in a link as they are.
const trusting = (hash?: string): WebTransportOptions | undefined => hash ? { serverCertificateHashes: [{ algorithm: "sha-256",
  value: Uint8Array.from(atob(hash.replaceAll("-", "+").replaceAll("_", "/")), c => c.charCodeAt(0)) }] } : undefined;
