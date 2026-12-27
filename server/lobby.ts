import "../src/rules/stableMath";
import type { Checkpoint } from "../src/checkpoint";
import { Block, type Game } from "../src/rules/ecs";
import { buildRigs } from "../src/rules/rigs";
import type { Seat } from "../src/rules/schema";
import { parse, protocol, type Bytes, type FromRoom, type Presence, type ToRoom } from "../src/wire";
import { Match } from "./room";

// Who is in which room. All games lie side by side in one block of memory,
// and one loop plays them all. Nothing here touches sockets, disks or the
// real clock, so tests can drive it.
export type Conn = { send(data: string | Bytes): void; close(): void };
// A room as it is written to disk between waves.
export type RoomFile = { code: string; tokens: [string, string]; save: Checkpoint; keptAt: number };
export type Keeper = { write(file: RoomFile): void; remove(code: string): void };

type Place = { token: string; conn?: Conn; presence: Presence; since: number; heardAt: number };
type Room = {
  code: string; seed: number; phase: "gathering" | "running"; open: boolean; places: [Place?, Place?];
  match?: Match; save?: Checkpoint; emptyAt?: number;
};
export type Limits = { rooms: number; graceMs: number; emptyMs: number; silentMs: number; keepMs: number };
// One core carries about this many games at once when all of them are fighting.
export const limits: Limits = { rooms: 20, graceMs: 60_000, emptyMs: 600_000, silentMs: 15_000, keepMs: 3 * 86_400_000 };

// Build every skeleton before the first room opens, so that none of them has to
// stop for one later.
export function warmUp() { for (const _ of buildRigs()); }

// No vowels, so a code never spells anything, and none that sound or look alike.
const letters = "BCDFGHJKLMNPQRSTVWXZ";
const seats: readonly Seat[] = [0, 1];
const other = (seat: Seat): Seat => seat ? 0 : 1;
const random = (n: number) => crypto.getRandomValues(new Uint32Array(1))[0] % n;

export class Lobby {
  private askedAt = 0;
  private readonly rooms = new Map<string, Room>();
  private readonly held = new Map<Conn, { room: Room; seat: Seat }>();
  private readonly free: Game[];
  constructor(private readonly keeper: Keeper, private readonly now: () => number, private readonly limits_: Limits = limits,
      files: RoomFile[] = []) {
    this.free = [...new Block(limits_.rooms).games];
    for (const { code, tokens, save, keptAt } of files) {
      if (save?.version !== 1 || !save.partner || now() - keptAt > limits_.keepMs) { keeper.remove(code); continue; }
      const place = (token: string): Place | undefined => token ? { token, presence: "away", since: now(), heardAt: now() } : undefined;
      this.rooms.set(code, { code, seed: save.seed, phase: "running", open: false, places: [place(tokens[0]), place(tokens[1])], save });
    }
  }
  get status() {
    const rooms = [...this.rooms.values()];
    return { rooms: rooms.length, playing: rooms.filter(r => r.match).length, players: this.held.size };
  }
  // What a room holds right now, for tests to compare with a browser.
  matchOf(code: string) { return this.rooms.get(code)?.match; }
  get codes() { return [...this.rooms.keys()]; }

  private code() {
    for (;;) {
      const code = Array.from({ length: 5 }, () => letters[random(letters.length)]).join("");
      if (!this.rooms.has(code)) return code;
    }
  }
  private send(conn: Conn | undefined, m: FromRoom) { conn?.send(JSON.stringify(m)); }
  private announce(room: Room) {
    const presence = (seat: Seat): Presence => room.places[seat]?.presence ?? "open";
    for (const place of room.places) this.send(place?.conn, { k: "room", phase: room.phase, seats: [presence(0), presence(1)] });
  }

  // ---- What a browser says
  hear(conn: Conn, data: string | Bytes) {
    const held = this.held.get(conn);
    if (typeof data !== "string") {
      if (!held) return;
      held.room.places[held.seat]!.heardAt = this.now();
      held.room.match?.hear(held.seat, data);
      return;
    }
    const m = parse<ToRoom>(data);
    if (!m) return;
    if (!held) { if (m.k === "hello") this.hello(conn, m); return; }
    const { room, seat } = held;
    room.places[seat]!.heardAt = this.now();
    switch (m.k) {
      case "begin": this.begin(room); return;
      case "resync": room.match?.tell(seat); return;
      case "again": this.again(room); return;
      case "leave": this.leave(conn, room, seat); return;
    }
  }

  private hello(conn: Conn, m: Extract<ToRoom, { k: "hello" }>) {
    const refuse = (why: "full" | "unknown" | "busy" | "version") => this.send(conn, { k: "refused", why });
    if (m.protocol !== protocol) return refuse("version");
    if (m.want === "return" || m.want === "join") {
      const room = this.rooms.get(String(m.code).toUpperCase());
      if (!room) return refuse("unknown");
      if (m.want === "return") {
        const seat = seats.find(s => !!m.token && room.places[s]?.token === m.token);
        return seat === undefined ? refuse("unknown") : this.comeBack(conn, room, seat, refuse);
      }
      return room.places[1] || room.phase === "running" ? refuse("full") : this.sit(conn, room, 1);
    }
    if (m.want === "find") {
      for (const room of this.rooms.values())
        if (room.open && room.phase === "gathering" && !room.places[1] && room.places[0]?.presence === "here") return this.sit(conn, room, 1);
    }
    const game = this.free.pop();
    if (!game) return refuse("busy");
    const seed = Number.isInteger(m.seed) ? m.seed | 0 : random(2 ** 31);
    const room: Room = { code: this.code(), seed, phase: "gathering", open: m.want === "find", places: [undefined, undefined] };
    room.match = new Match(game, seed, 1);
    this.rooms.set(room.code, room);
    this.sit(conn, room, 0);
  }
  private sit(conn: Conn, room: Room, seat: Seat) {
    room.places[seat] = { token: crypto.randomUUID(), conn, presence: "here", since: this.now(), heardAt: this.now() };
    if (seat) room.match!.join();
    this.welcome(conn, room, seat);
    this.announce(room);
  }
  // Tell them which seat is theirs, then send the game as it stands.
  private welcome(conn: Conn, room: Room, seat: Seat) {
    room.emptyAt = undefined;
    this.held.set(conn, { room, seat });
    this.send(conn, { k: "seat", protocol, code: room.code, token: room.places[seat]!.token, seat });
    room.match!.connect(seat, bytes => conn.send(bytes));
  }
  private comeBack(conn: Conn, room: Room, seat: Seat, refuse: (why: "busy" | "unknown") => void) {
    const place = room.places[seat]!;
    // The same place opened twice, or a line that has not noticed it is dead. The newest one wins.
    if (place.conn) { const old = place.conn; this.held.delete(old); this.hangUp(room, seat); old.close(); }
    if (!room.match) {
      if (!room.save) return refuse("unknown");
      const game = this.free.pop();
      if (!game) return refuse("busy");
      this.open(room, new Match(game, room.seed, 2, room.save));
      // Whoever comes back first waits for the other as if the line had just dropped.
      for (const s of seats) room.match!.away(s, !room.places[s]);
    }
    place.conn = conn;
    place.heardAt = this.now();
    place.presence = "here";
    this.welcome(conn, room, seat);
    room.match!.back(seat);
    this.announce(room);
  }
  private open(room: Room, match: Match) {
    room.match = match;
    match.onSave = save => {
      room.save = save;
      if (save) { room.seed = save.seed; this.write(room); } else this.keeper.remove(room.code);
    };
  }
  private close(room: Room) {
    if (!room.match) return;
    this.free.push(room.match.game);
    room.match = undefined;
  }
  private begin(room: Room) {
    if (room.phase !== "gathering" || !seats.every(s => room.places[s]?.presence === "here")) return;
    room.phase = "running";
    this.open(room, room.match!);
    room.match!.begin();
    this.announce(room);
  }
  private again(room: Room) {
    const { match } = room;
    if (match?.stage !== "falling") return;
    room.seed = random(2 ** 31);
    match.again(room.seed);
    for (const seat of seats) if (!room.places[seat]?.conn) match.away(seat, !room.places[seat]);
  }
  private write(room: Room) {
    if (room.save) this.keeper.write({ code: room.code, tokens: [room.places[0]?.token ?? "", room.places[1]?.token ?? ""], save: room.save, keptAt: this.now() });
  }

  // ---- Leaving
  // The player chose to go. Their place is not held.
  private leave(conn: Conn, room: Room, seat: Seat) {
    this.held.delete(conn);
    conn.close();
    this.vacate(room, seat);
  }
  private vacate(room: Room, seat: Seat) {
    room.places[seat] = undefined;
    const rest = room.places[other(seat)];
    if (!rest) return this.end(room);
    if (room.phase === "running") {
      room.match?.away(seat, true);
      this.write(room);
    } else {
      // Whoever stays in the clearing becomes the host.
      room.match = new Match(room.match!.game, room.seed, 1);
      room.places = [rest, undefined];
      if (rest.conn) this.welcome(rest.conn, room, 0);
    }
    this.watchEmpty(room);
    this.announce(room);
  }
  private hangUp(room: Room, seat: Seat) {
    const place = room.places[seat]!;
    place.conn = undefined;
    place.presence = "away";
    place.since = this.now();
    room.match?.away(seat);
  }
  // The line dropped. Hold their place.
  drop(conn: Conn) {
    const held = this.held.get(conn);
    if (!held) return;
    this.held.delete(conn);
    this.hangUp(held.room, held.seat);
    this.watchEmpty(held.room);
    this.announce(held.room);
  }
  private watchEmpty(room: Room) { if (!room.places.some(p => p?.conn)) room.emptyAt = this.now(); }
  private end(room: Room) {
    this.close(room);
    this.rooms.delete(room.code);
    this.keeper.remove(room.code);
  }

  // ---- Time
  // One tick of every game that someone is watching.
  step() {
    for (const room of this.rooms.values()) {
      if (!room.match || !room.places.some(p => p?.conn)) continue;
      try { room.match.step(); } catch (error) {
        // The fight itself broke. Send everyone back in from the last checkpoint.
        console.error("room", room.code, "failed:", error);
        const lines = room.places.flatMap(p => p?.conn ?? []);
        for (const conn of lines) { this.drop(conn); conn.close(); }
        if (room.save) this.close(room); else this.end(room);
      }
    }
  }
  // Call a few times a second.
  tick() {
    const now = this.now(), { graceMs, emptyMs, silentMs, keepMs } = this.limits_;
    if (now - this.askedAt >= 2000) { this.askedAt = now; for (const conn of this.held.keys()) this.send(conn, { k: "tick" }); }
    for (const room of [...this.rooms.values()]) {
      for (const seat of seats) {
        const place = room.places[seat];
        if (!place) continue;
        if (place.conn && now - place.heardAt > silentMs) { const { conn } = place; this.drop(conn); conn.close(); }
        // Nobody waits in the clearing for someone who isn't coming back.
        else if (room.phase === "gathering" && !place.conn && now - place.since > graceMs) this.vacate(room, seat);
      }
      if (!this.rooms.has(room.code) || room.emptyAt === undefined || now - room.emptyAt < emptyMs) continue;
      // Nobody has been here for ten minutes. Keep only the checkpoint.
      if (room.phase === "gathering" || !room.save || now - room.emptyAt > keepMs) this.end(room);
      else this.close(room);
    }
  }
}
