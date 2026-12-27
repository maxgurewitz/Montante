import { numbers, parse, protocol, soundDeed, type Deed, type Motion, type Place, type Presence, type RoomNews, type RoomSave, type ToRoom, type TreeCut } from "../src/wire";

// Who is in which room. The fight itself runs in a World, one worker each.
// Nothing here touches sockets, disks or the real clock, so tests can drive it.
export type Conn = { send(text: string): void; close(): void };
export type ToWorld =
  | { k: "start"; seed: number; save?: RoomSave; cuts: TreeCut[] }
  | { k: "join" | "ready" | "drop" | "forget"; place: Place }
  | { k: "motion"; place: Place; m: Motion } | { k: "deed"; place: Place; d: Deed }
  | { k: "again"; seed: number };
export type FromWorld = { k: "post"; to: Place; text: string } | { k: "keep"; save?: RoomSave } | { k: "admitted"; place: Place } | { k: "failed" };
export type World = { send(m: ToWorld): void; stop(): void };
// A room as it is written to disk between waves.
export type RoomFile = { code: string; tokens: [string, string]; save: RoomSave; keptAt: number };
export type Keeper = { write(file: RoomFile): void; remove(code: string): void };

type Seat = { token: string; conn?: Conn; presence: Presence; since: number; heardAt: number };
type Room = {
  code: string; seed: number; phase: "gathering" | "running"; open: boolean; seats: [Seat?, Seat?]; cuts: TreeCut[];
  world?: World; save?: RoomSave; emptyAt?: number;
};
export type Limits = { worlds: number; rooms: number; graceMs: number; emptyMs: number; silentMs: number; keepMs: number };
export const limits: Limits = { worlds: 4, rooms: 60, graceMs: 60_000, emptyMs: 600_000, silentMs: 15_000, keepMs: 3 * 86_400_000 };

// No vowels, so a code never spells anything, and none that sound or look alike.
const letters = "BCDFGHJKLMNPQRSTVWXZ";
const places: readonly Place[] = [0, 1];
const other = (place: Place): Place => place ? 0 : 1;
const random = (n: number) => crypto.getRandomValues(new Uint32Array(1))[0] % n;

export class Lobby {
  private tickedAt = 0;
  private readonly rooms = new Map<string, Room>();
  private readonly seats = new Map<Conn, { room: Room; place: Place }>();
  constructor(private readonly makeWorld: (hear: (m: FromWorld) => void) => World, private readonly keeper: Keeper,
    private readonly now: () => number, private readonly limits_: Limits = limits, files: RoomFile[] = []) {
    for (const { code, tokens, save, keptAt } of files) {
      if (save?.version !== 1 || now() - keptAt > limits_.keepMs) { keeper.remove(code); continue; }
      const seat = (token: string): Seat | undefined => token ? { token, presence: "away", since: now(), heardAt: now() } : undefined;
      this.rooms.set(code, { code, seed: save.seed, phase: "running", open: false, seats: [seat(tokens[0]), seat(tokens[1])], cuts: [], save });
    }
  }
  get status() {
    const rooms = [...this.rooms.values()];
    return { rooms: rooms.length, worlds: rooms.filter(r => r.world).length, players: this.seats.size };
  }
  private code() {
    for (;;) {
      const code = Array.from({ length: 5 }, () => letters[random(letters.length)]).join("");
      if (!this.rooms.has(code)) return code;
    }
  }
  private send(conn: Conn | undefined, m: RoomNews | { k: "motion"; m: Motion } | { k: "deed"; by: Place; d: Deed }) { conn?.send(JSON.stringify(m)); }
  private announce(room: Room) {
    const presence = (s?: Seat): Presence => s?.presence ?? "open";
    for (const seat of room.seats) this.send(seat?.conn, { k: "room", phase: room.phase, seats: [presence(room.seats[0]), presence(room.seats[1])] });
  }

  hear(conn: Conn, text: string) {
    const m = parse<ToRoom>(text), held = this.seats.get(conn);
    if (!m) return;
    if (!held) { if (m.k === "hello") this.hello(conn, m); return; }
    const { room, place } = held, seat = room.seats[place]!;
    seat.heardAt = this.now();
    switch (m.k) {
      case "motion": {
        if (!numbers(m.m, 40, 200)) return;
        const mate = room.seats[other(place)];
        if (mate?.presence === "here") mate.conn?.send(text);
        room.world?.send({ k: "motion", place, m: m.m });
        return;
      }
      case "deed":
        if (room.phase === "running") { room.world?.send({ k: "deed", place, d: m.d }); return; }
        // Trees felled while waiting stay down when the run begins.
        if (!soundDeed(m.d) || (m.d.k !== "wood" && m.d.k !== "slam")) return;
        if (m.d.k === "wood" && room.cuts.length < 300) room.cuts.push(m.d.cut);
        this.send(room.seats[other(place)]?.conn, { k: "deed", by: place, d: m.d });
        return;
      case "begin": this.begin(conn, room); return;
      case "ready": room.world?.send({ k: "ready", place }); return;
      case "again": room.world?.send({ k: "again", seed: random(2 ** 31) }); return;
      case "leave": this.leave(conn, room, place); return;
    }
  }

  private hello(conn: Conn, m: Extract<ToRoom, { k: "hello" }>) {
    const refuse = (why: "full" | "unknown" | "busy" | "version") => this.send(conn, { k: "refused", why });
    if (m.protocol !== protocol) return refuse("version");
    if (m.want === "return" || m.want === "join") {
      const room = this.rooms.get(String(m.code).toUpperCase());
      if (!room) return refuse("unknown");
      if (m.want === "return") {
        const place = places.find(p => !!m.token && room.seats[p]?.token === m.token);
        return place === undefined ? refuse("unknown") : this.comeBack(conn, room, place, refuse);
      }
      const free = places.find(p => !room.seats[p]);
      if (free === undefined || room.phase === "running") return refuse("full");
      return this.sit(conn, room, free);
    }
    if (m.want === "find") {
      for (const room of this.rooms.values()) {
        const free = places.find(p => !room.seats[p]);
        if (room.open && room.phase === "gathering" && free !== undefined && room.seats[other(free)]?.presence === "here") return this.sit(conn, room, free);
      }
    }
    if ([...this.rooms.values()].filter(r => r.phase === "gathering" || r.world).length >= this.limits_.rooms) return refuse("busy");
    const seed = Number.isInteger(m.seed) ? m.seed : random(2 ** 31);
    const room: Room = { code: this.code(), seed, phase: "gathering", open: m.want === "find", seats: [undefined, undefined], cuts: [] };
    this.rooms.set(room.code, room);
    this.sit(conn, room, 0);
  }
  private sit(conn: Conn, room: Room, place: Place) {
    const token = crypto.randomUUID();
    room.seats[place] = { token, conn, presence: "here", since: this.now(), heardAt: this.now() };
    this.welcome(conn, room, place);
    this.announce(room);
  }
  private welcome(conn: Conn, room: Room, place: Place) {
    room.emptyAt = undefined;
    this.seats.set(conn, { room, place });
    this.send(conn, { k: "seat", protocol, code: room.code, token: room.seats[place]!.token, seat: place, seed: room.seed });
  }
  private comeBack(conn: Conn, room: Room, place: Place, refuse: (why: "busy" | "unknown") => void) {
    const seat = room.seats[place]!;
    // The same place opened twice, or a line that has not noticed it is dead. The newest one wins.
    if (seat.conn) { const old = seat.conn; this.seats.delete(old); seat.conn = undefined; room.world?.send({ k: "drop", place }); old.close(); }
    if (room.phase === "running" && !room.world) {
      if (!room.save) return refuse("unknown");
      if (this.status.worlds >= this.limits_.worlds) return refuse("busy");
      this.open(room);
      // Whoever comes back first waits for the other as if the line had just dropped.
      for (const s of room.seats) if (s) { s.presence = "away"; s.since = this.now(); }
    }
    seat.conn = conn;
    seat.heardAt = this.now();
    this.welcome(conn, room, place);
    if (room.phase === "gathering") seat.presence = "here";
    this.announce(room);
    if (room.phase === "running") room.world!.send({ k: "join", place });
  }
  private open(room: Room) {
    const world = room.world = this.makeWorld(m => { if (room.world === world) this.fromWorld(room, m); });
    world.send({ k: "start", seed: room.seed, save: room.save, cuts: room.cuts });
    for (const place of places) if (!room.seats[place]) world.send({ k: "forget", place });
  }
  private begin(conn: Conn, room: Room) {
    if (room.phase !== "gathering" || !places.every(p => room.seats[p]?.presence === "here")) return;
    if (this.status.worlds >= this.limits_.worlds) return this.send(conn, { k: "refused", why: "busy" });
    room.phase = "running";
    this.open(room);
    this.announce(room);
    for (const place of places) room.world!.send({ k: "join", place });
  }
  private fromWorld(room: Room, m: FromWorld) {
    switch (m.k) {
      case "post": room.seats[m.to]?.conn?.send(m.text); return;
      case "admitted": {
        const seat = room.seats[m.place];
        if (!seat?.conn) return;
        seat.presence = "here";
        this.announce(room);
        return;
      }
      case "keep":
        room.save = m.save;
        if (m.save) { room.seed = m.save.seed; this.write(room); } else this.keeper.remove(room.code);
        return;
      case "failed":
        // The fight itself broke. Send everyone back in from the last checkpoint.
        room.world!.stop();
        room.world = undefined;
        for (const seat of room.seats) seat?.conn?.close();
        return;
    }
  }
  private write(room: Room) {
    if (room.save) this.keeper.write({ code: room.code, tokens: [room.seats[0]?.token ?? "", room.seats[1]?.token ?? ""], save: room.save, keptAt: this.now() });
  }

  // The player chose to go. Their place is not held.
  private leave(conn: Conn, room: Room, place: Place) {
    this.seats.delete(conn);
    room.seats[place] = undefined;
    conn.close();
    if (room.phase === "running") { room.world?.send({ k: "forget", place }); this.write(room); }
    if (!room.seats[0] && !room.seats[1]) this.end(room); else { this.watchEmpty(room); this.announce(room); }
  }
  // The line dropped. Hold their place.
  drop(conn: Conn) {
    const held = this.seats.get(conn);
    if (!held) return;
    this.seats.delete(conn);
    const { room, place } = held, seat = room.seats[place]!;
    seat.conn = undefined;
    // Someone who was already waiting for the next wave is no nearer to it.
    if (seat.presence !== "gone") { seat.presence = "away"; seat.since = this.now(); }
    room.world?.send({ k: "drop", place });
    this.watchEmpty(room);
    this.announce(room);
  }
  private watchEmpty(room: Room) { if (!room.seats.some(s => s?.conn)) room.emptyAt = this.now(); }
  private end(room: Room) {
    room.world?.stop();
    room.world = undefined;
    this.rooms.delete(room.code);
    this.keeper.remove(room.code);
  }
  // Call a few times a second.
  tick() {
    const now = this.now(), { graceMs, emptyMs, silentMs, keepMs } = this.limits_;
    if (now - this.tickedAt >= 2000) { this.tickedAt = now; for (const conn of this.seats.keys()) this.send(conn, { k: "tick" }); }
    for (const room of [...this.rooms.values()]) {
      for (const place of places) {
        const seat = room.seats[place];
        if (!seat) continue;
        if (seat.conn && now - seat.heardAt > silentMs) { const { conn } = seat; this.drop(conn); conn.close(); }
        // Someone connected is only waiting to be let in, however long that takes.
        if (room.world && !seat.conn && seat.presence === "away" && now - seat.since > graceMs) {
          seat.presence = "gone";
          room.world.send({ k: "forget", place });
          this.announce(room);
        }
      }
      if (room.emptyAt === undefined || now - room.emptyAt < emptyMs) continue;
      // Nobody has been here for ten minutes. Keep only the checkpoint.
      if (room.phase === "gathering" || !room.save) this.end(room);
      else if (room.world) { room.world.stop(); room.world = undefined; }
      else if (now - room.emptyAt > keepMs) this.end(room);
    }
  }
}
