import { parse, protocol, type Bytes, type FromRoom, type ToRoom } from "./wire";

export type Ticket = { server: string; code: string; token: string };
const key = "montante-room", tabKey = "montante-room-tab";
const read = (store: Storage, name: string): Ticket | undefined => {
  const t = JSON.parse(store.getItem(name) ?? "null");
  return t && [t.server, t.code, t.token].every(s => typeof s === "string") ? t : undefined;
};
// The token is the only proof of who holds a place. This tab's own ticket
// comes first, so two tabs can sit in different rooms.
export const tickets = {
  load(): Ticket | undefined {
    try { return read(sessionStorage, tabKey) ?? read(localStorage, key); } catch { return undefined; }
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
  get resuming() { try { return !!read(sessionStorage, tabKey); } catch { return false; } },
};

export type Want = { want: "invite" | "find"; seed: number } | { want: "join"; code: string; seed: number } | { want: "return"; ticket: Ticket; seed: number };
const silence = 9000;
type Handlers = {
  message(m: FromRoom): void;
  // The game itself: what counted in a tick, or the whole state.
  bytes(bytes: Bytes): void;
  // Called with false the moment the line drops, and true once it is back.
  line(up: boolean): void;
};

// One browser's line to its room. If it drops, it keeps calling back with the
// same private token until the room answers or says the game is over.
export class RoomLink {
  private socket?: WebSocket;
  private retry?: ReturnType<typeof setTimeout>;
  private attempts = 0;
  private heardAt = 0;
  private readonly watch = setInterval(() => {
    // A dead network rarely says goodbye. The room is never quiet for this long.
    if (this.up && performance.now() - this.heardAt > silence) { const socket = this.socket; this.drop(); socket?.close(); }
  }, 1000);
  private closed = false;
  private asleep = false;
  up = false;
  ticket?: Ticket;
  constructor(private readonly server: string, private readonly want: Want, private readonly on: Handlers) {
    if (want.want === "return") this.ticket = want.ticket;
    this.dial();
  }
  private dial() {
    if (this.closed || this.asleep) return;
    let socket: WebSocket;
    try { socket = new WebSocket(this.server); } catch { this.again(); return; }
    this.socket = socket;
    socket.binaryType = "arraybuffer";
    socket.onopen = () => {
      const { want, ticket } = this;
      this.post(ticket ? { k: "hello", protocol, want: "return", code: ticket.code, token: ticket.token, seed: want.seed }
        : { k: "hello", protocol, want: want.want, code: want.want === "join" ? want.code : undefined, seed: want.seed });
    };
    socket.onmessage = event => {
      if (socket !== this.socket) return;
      if (typeof event.data !== "string") {
        this.heardAt = performance.now();
        if (this.up) this.on.bytes(new Uint8Array(event.data as ArrayBuffer));
        return;
      }
      const message = parse<FromRoom>(event.data);
      if (!message) return;
      this.heardAt = performance.now();
      if (message.k === "tick") { this.post({ k: "tick" }); return; }
      if (message.k === "refused" && !this.up) { if (message.why !== "busy") tickets.forget(this.ticket); this.close(); }
      if (message.k === "seat") {
        this.attempts = 0;
        this.ticket = { server: this.server, code: message.code, token: message.token };
        tickets.save(this.ticket);
        if (!this.up) { this.up = true; this.on.line(true); }
      }
      this.on.message(message);
    };
    socket.onclose = () => { if (socket === this.socket) this.drop(); };
  }
  private drop() {
    this.socket = undefined;
    if (this.up) { this.up = false; this.on.line(false); }
    this.again();
  }
  private again() {
    if (this.closed || this.asleep) return;
    clearTimeout(this.retry);
    this.retry = setTimeout(() => this.dial(), Math.min(4000, 300 * 2 ** this.attempts++));
  }
  // A hidden tab stops drawing, so its fighter would stand helpless. Hang up
  // instead, and the room protects the fighter until the player looks back.
  sleep(on: boolean) {
    if (this.closed || on === this.asleep) return;
    this.asleep = on;
    clearTimeout(this.retry);
    if (on) { const socket = this.socket; this.drop(); socket?.close(); }
    else { this.attempts = 0; this.dial(); }
  }
  get tries() { return this.attempts; }
  private post(message: ToRoom) { if (this.socket?.readyState === 1) this.socket.send(JSON.stringify(message)); }
  send(message: ToRoom) { if (this.up) this.post(message); }
  sendBytes(bytes: Bytes) { if (this.up && this.socket?.readyState === 1) this.socket.send(bytes as Uint8Array<ArrayBuffer>); }
  // Leaves for good. Hanging up without leaving keeps the seat.
  leave() { this.send({ k: "leave" }); tickets.forget(this.ticket); this.close(); }
  close() {
    this.closed = true; this.up = false;
    clearInterval(this.watch);
    clearTimeout(this.retry);
    const socket = this.socket;
    this.socket = undefined;
    socket?.close();
  }
}
