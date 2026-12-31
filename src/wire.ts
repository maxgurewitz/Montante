import { giftIds, type Seat } from "./rules/schema";
import type { Act, Input } from "./rules/input";

// What a browser and its room say to each other, byte by byte. The room is
// written in Rust and reads the same bytes. It has a repository of its own, and
// both are tested against tests/wire-examples.json.
//
// What a player presses and what counted travels in packets, sixty a second.
// They may be lost, doubled or late. Everything else goes through one reliable
// channel. The room never looks inside an input any further than it has to,
// and never into a copy of the game.
export const protocol = 3;

export type Bytes = Uint8Array<ArrayBuffer>;
class Pen {
  private bytes = new Uint8Array(256);
  private view = new DataView(this.bytes.buffer);
  at = 0;
  private room(n: number) {
    if (this.at + n <= this.bytes.length) return;
    const wider = new Uint8Array(Math.max(this.bytes.length * 2, this.at + n));
    wider.set(this.bytes);
    this.bytes = wider;
    this.view = new DataView(wider.buffer);
  }
  u8(n: number) { this.room(1); this.view.setUint8(this.at, n); this.at += 1; return this; }
  u16(n: number) { this.room(2); this.view.setUint16(this.at, n); this.at += 2; return this; }
  u32(n: number) { this.room(4); this.view.setUint32(this.at, n); this.at += 4; return this; }
  f32(n: number) { this.room(4); this.view.setFloat32(this.at, n); this.at += 4; return this; }
  all(bytes: Uint8Array) { this.room(bytes.length); this.bytes.set(bytes, this.at); this.at += bytes.length; return this; }
  text(ascii: string) { for (let i = 0; i < ascii.length; i++) this.u8(ascii.charCodeAt(i)); return this; }
  hex(digits: string) { for (let i = 0; i < digits.length; i += 2) this.u8(parseInt(digits.slice(i, i + 2), 16)); return this; }
  done(): Bytes { return this.bytes.slice(0, this.at); }
}
// Reading past the end throws a RangeError.
class Reader {
  private readonly view: DataView;
  private at = 0;
  constructor(private readonly bytes: Uint8Array) { this.view = new DataView(bytes.buffer, bytes.byteOffset, bytes.length); }
  u8() { const n = this.view.getUint8(this.at); this.at += 1; return n; }
  u16() { const n = this.view.getUint16(this.at); this.at += 2; return n; }
  u32() { const n = this.view.getUint32(this.at); this.at += 4; return n; }
  i32() { return this.u32() | 0; }
  f32() { const n = this.view.getFloat32(this.at); this.at += 4; return n; }
  text(length: number) { return String.fromCharCode(...this.list(length, () => this.u8())); }
  hex(length: number) { return this.list(length, () => this.u8().toString(16).padStart(2, "0")).join(""); }
  list<T>(length: number, read: () => T): T[] { return Array.from({ length }, read); }
  rest(): Bytes { return this.bytes.slice(this.at) as Bytes; }
}

// ---- An input
const actKinds = ["strike", "aim", "leap", "whirl", "sustain", "press", "hold", "lift", "take", "begin", "away", "back", "join", "again"] as const satisfies
  readonly Act["k"][];
// The room passes on only the presses that it knows. To it, being ready is a gift
// that no keeper carries: like any gift, it still counts when it comes late.
const readyGift = 255, notYetGift = 254;
function writeActs(pen: Pen, acts: readonly Act[]) {
  pen.u8(acts.length);
  for (const act of acts) {
    pen.u8(actKinds.indexOf(act.k === "ready" ? "take" : act.k));
    switch (act.k) {
      // NaN stands for a press without a direction.
      case "strike": pen.f32(act.heading ?? NaN); break;
      case "aim": pen.f32(act.heading); break;
      case "whirl": pen.f32(act.way); break;
      case "hold": pen.f32(act.x).f32(act.y).f32(act.heading ?? NaN); break;
      case "lift": pen.u8(act.fired ? 1 : 0); break;
      case "take": pen.u8(giftIds.indexOf(act.gift)); break;
      case "ready": pen.u8(act.on ? readyGift : notYetGift); break;
      case "away": pen.u8(act.leaving ? 1 : 0); break;
      case "again": pen.u32(act.seed); break;
    }
  }
}
const some = (n: number) => Number.isNaN(n) ? undefined : n;
const readActs = (from: Reader): Act[] => from.list(from.u8(), (): Act => {
  const k = actKinds[from.u8()];
  switch (k) {
    case "strike": return { k, heading: some(from.f32()) };
    case "aim": return { k, heading: from.f32() };
    case "whirl": return { k, way: from.f32() };
    case "hold": return { k, x: from.f32(), y: from.f32(), heading: some(from.f32()) };
    case "lift": return { k, fired: from.u8() === 1 };
    case "take": {
      const gift = from.u8();
      return gift >= notYetGift ? { k: "ready", on: gift === readyGift } : { k, gift: giftIds[gift] };
    }
    case "away": return { k, leaving: from.u8() === 1 };
    case "again": return { k, seed: from.i32() };
    case undefined: throw new RangeError("Unknown act");
    default: return { k };
  }
});
// Nine bytes for a stick that is held, four more for a bearing, 36 for the
// camera, and whatever was pressed.
const jumping = 1, sighted = 2, looking = 4, acting = 8;
function writeInput(pen: Pen, { x, z, jump, sight, view, acts }: Input) {
  pen.u8((jump ? jumping : 0) | (sight !== undefined ? sighted : 0) | (view ? looking : 0) | (acts.length ? acting : 0)).f32(x).f32(z);
  if (sight !== undefined) pen.f32(sight);
  if (view) for (const n of [...view.eye, ...view.look, view.fov, view.aspect, view.yaw]) pen.f32(n);
  if (acts.length) writeActs(pen, acts);
}
function readInput(from: Reader): Input {
  const flags = from.u8(), x = from.f32(), z = from.f32(), sight = flags & sighted ? from.f32() : undefined;
  const point = (): [number, number, number] => [from.f32(), from.f32(), from.f32()];
  const view = flags & looking ? { eye: point(), look: point(), fov: from.f32(), aspect: from.f32(), yaw: from.f32() } : undefined;
  return { x, z, jump: (flags & jumping) !== 0, ...(sight !== undefined && { sight }), ...(view && { view }), acts: flags & acting ? readActs(from) : [] };
}

// ---- Packets
// A packet has to fit through any network in one piece.
export const packetBytes = 1100;
export const packetTicks = 12;

// Up: some of this browser's inputs, whatever is most urgent first.
export interface Up {
  // Counts how often the room has told this browser to start, so nothing sent
  // before that is taken for something after it.
  epoch: number;
  // Every decided tick below this one has arrived, and the newest is below that one.
  confirmed: number;
  heard: number;
  inputs: readonly { tick: number; input: Input }[];
}
// Writes as many inputs as fit, and says how many that was.
export function writeUp({ epoch, confirmed, heard, inputs }: Up): { bytes: Bytes; count: number } {
  const newest = inputs.reduce((most, { tick }) => Math.max(most, tick), 0);
  const pen = new Pen().u8(epoch).u32(confirmed).u8(Math.min(255, heard - confirmed)).u32(newest).u8(0);
  let count = 0;
  for (const { tick, input } of inputs.slice(0, packetTicks)) {
    if (newest - tick > 255) continue;
    const { at } = pen;
    writeInput(pen.u8(newest - tick), input);
    if (pen.at > packetBytes) { pen.at = at; break; }
    count++;
  }
  const bytes = pen.done();
  bytes[10] = count;
  return { bytes, count };
}
export function readUp(bytes: Uint8Array): Up {
  const from = new Reader(bytes), epoch = from.u8(), confirmed = from.u32(), heard = confirmed + from.u8(), newest = from.u32();
  return { epoch, confirmed, heard, inputs: from.list(from.u8(), () => ({ tick: newest - from.u8(), input: readInput(from) })) };
}

// What counted for one seat in one tick: just what that browser sent, its last
// movement again, standing still, or this. The room adds what came late, and
// what it has to say itself.
export type Decided = ({ how: "sent" | "again" | "stopped" } | { how: "input"; input: Input }) & { more?: readonly Act[] };
// Down: the newest decided ticks, and older ones that may have been lost.
export interface Down {
  newest: number;
  // How many ticks early this browser's latest input was. Below zero is late.
  early: number;
  ticks: readonly { tick: number; seats: readonly [Decided, Decided] }[];
}
const hows = ["sent", "again", "stopped", "input"] as const, withMore = 4;
function writeDecided(pen: Pen, decided: Decided) {
  pen.u8(hows.indexOf(decided.how) | (decided.more ? withMore : 0));
  if (decided.how === "input") writeInput(pen, decided.input);
  if (decided.more) writeActs(pen, decided.more);
}
function readDecided(from: Reader): Decided {
  const tag = from.u8(), how = hows[tag & 3];
  const base = how === "input" ? { how, input: readInput(from) } : { how };
  return tag & withMore ? { ...base, more: readActs(from) } : base;
}
export function writeDown({ newest, early, ticks }: Down): Bytes {
  const pen = new Pen().u32(newest).u8(Math.max(0, Math.min(255, early + 128))).u8(ticks.length);
  for (const { tick, seats } of ticks) {
    pen.u16(newest - tick);
    for (const decided of seats) writeDecided(pen, decided);
  }
  return pen.done();
}
export function readDown(bytes: Uint8Array): Down {
  const from = new Reader(bytes), newest = from.u32(), early = from.u8() - 128;
  return { newest, early, ticks: from.list(from.u8(), () => ({ tick: newest - from.u16(), seats: [readDecided(from), readDecided(from)] as const })) };
}

// ---- The reliable channel
export type Presence = "open" | "here" | "away" | "gone";
const presences = ["open", "here", "away", "gone"] as const satisfies readonly Presence[];
const wants = ["invite", "find", "join", "return"] as const;
const refusals = ["full", "unknown", "busy", "version"] as const;
const starts = ["fresh", "yours", "copy"] as const;
export type Refusal = typeof refusals[number];

// The most current game that a returning browser can go on from by itself.
export interface Holding { seed: number; progress: number; begun: boolean }
export type Hello = {
  k: "hello"; protocol: number;
  // Which edition of the rules this page plays by. Two players need the same one.
  edition: number;
  want: typeof wants[number]; seed: number;
  code?: string; token?: string; holds?: Holding;
};
export type ToRoom =
  | Hello
  | { k: "begin" } | { k: "again" } | { k: "leave" }
  // This browser has lost the game, and needs a copy.
  | { k: "lost" }
  // The game, for the partner's browser that started with this epoch.
  | { k: "copy"; epoch: number; bytes: Bytes }
  // The game after this tick, in a number that is the same in both browsers.
  | { k: "report"; tick: number; hash: number; seed: number; progress: number };
export type FromRoom =
  | { k: "seat"; code: string; token: string; seat: Seat }
  | { k: "room"; running: boolean; seats: readonly [Presence, Presence] }
  | { k: "refused"; why: Refusal }
  // Go on from a new game, from the best one this browser has, or from the
  // copy that is on its way. This is the next tick to be decided.
  | { k: "start"; how: typeof starts[number]; epoch: number; tick: number; seed: number }
  // The partner's browser needs a copy, made once this tick can be played next.
  | { k: "give"; epoch: number; tick: number }
  | { k: "part"; first: boolean; last: boolean; bytes: Bytes };

const codeLetters = 5, tokenBytes = 24;
const toRoom = ["hello", "begin", "again", "leave", "lost", "copy", "report"] as const satisfies readonly ToRoom["k"][];
const fromRoom = ["seat", "room", "refused", "start", "give", "part"] as const satisfies readonly FromRoom["k"][];

// Each message is framed by its length and its kind.
export function writeToRoom(m: ToRoom): Bytes {
  const pen = new Pen().u32(0).u8(toRoom.indexOf(m.k));
  switch (m.k) {
    case "hello":
      pen.u8(m.protocol).u32(m.edition).u8(wants.indexOf(m.want)).u32(m.seed)
        .u8((m.code ? 1 : 0) | (m.token ? 2 : 0) | (m.holds ? 4 : 0));
      if (m.code) pen.text(m.code);
      if (m.token) pen.hex(m.token);
      if (m.holds) pen.u32(m.holds.seed).u32(m.holds.progress).u8(m.holds.begun ? 1 : 0);
      break;
    case "copy": pen.u8(m.epoch).all(m.bytes); break;
    case "report": pen.u32(m.tick).u32(m.hash).u32(m.seed).u32(m.progress); break;
  }
  return framed(pen);
}
export function writeFromRoom(m: FromRoom): Bytes {
  const pen = new Pen().u32(0).u8(fromRoom.indexOf(m.k));
  switch (m.k) {
    case "seat": pen.text(m.code).hex(m.token).u8(m.seat); break;
    case "room": pen.u8(m.running ? 1 : 0).u8(presences.indexOf(m.seats[0])).u8(presences.indexOf(m.seats[1])); break;
    case "refused": pen.u8(refusals.indexOf(m.why)); break;
    case "start": pen.u8(starts.indexOf(m.how)).u8(m.epoch).u32(m.tick).u32(m.seed); break;
    case "give": pen.u8(m.epoch).u32(m.tick); break;
    case "part": pen.u8((m.first ? 1 : 0) | (m.last ? 2 : 0)).all(m.bytes); break;
  }
  return framed(pen);
}
function framed(pen: Pen) {
  const bytes = pen.done();
  new DataView(bytes.buffer).setUint32(0, bytes.length - 5);
  return bytes;
}
function readToRoom(kind: number, bytes: Bytes): ToRoom {
  const from = new Reader(bytes), k = toRoom[kind];
  switch (k) {
    case "hello": {
      const m = { k, protocol: from.u8(), edition: from.u32(), want: wants[from.u8()], seed: from.i32() }, has = from.u8();
      return { ...m, ...(has & 1 && { code: from.text(codeLetters) }), ...(has & 2 && { token: from.hex(tokenBytes) }),
        ...(has & 4 && { holds: { seed: from.i32(), progress: from.u32(), begun: from.u8() === 1 } }) };
    }
    case "copy": return { k, epoch: from.u8(), bytes: from.rest() };
    case "report": return { k, tick: from.u32(), hash: from.u32(), seed: from.i32(), progress: from.u32() };
    case undefined: throw new RangeError("Unknown message");
    default: return { k };
  }
}
function readFromRoom(kind: number, bytes: Bytes): FromRoom {
  const from = new Reader(bytes), k = fromRoom[kind];
  switch (k) {
    case "seat": return { k, code: from.text(codeLetters), token: from.hex(tokenBytes), seat: from.u8() as Seat };
    case "room": return { k, running: from.u8() === 1, seats: [presences[from.u8()], presences[from.u8()]] };
    case "refused": return { k, why: refusals[from.u8()] };
    case "start": return { k, how: starts[from.u8()], epoch: from.u8(), tick: from.u32(), seed: from.i32() };
    case "give": return { k, epoch: from.u8(), tick: from.u32() };
    case "part": { const flags = from.u8(); return { k, first: (flags & 1) !== 0, last: (flags & 2) !== 0, bytes: from.rest() }; }
    case undefined: throw new RangeError("Unknown message");
  }
}
// Cuts a stream of bytes, which arrives in pieces of any size, back into messages.
export class Messages<M> {
  private pieces = new Uint8Array(0);
  constructor(private readonly read: (kind: number, bytes: Bytes) => M) {}
  *take(piece: Uint8Array): Iterable<M> {
    const all = new Uint8Array(this.pieces.length + piece.length);
    all.set(this.pieces);
    all.set(piece, this.pieces.length);
    let at = 0;
    for (const view = new DataView(all.buffer); at + 5 <= all.length;) {
      const end = at + 5 + view.getUint32(at);
      if (end > all.length) break;
      yield this.read(all[at + 4], all.slice(at + 5, end));
      at = end;
    }
    this.pieces = all.slice(at);
  }
}
export const messagesFromRoom = () => new Messages<FromRoom>(readFromRoom);
export const messagesToRoom = () => new Messages<ToRoom>(readToRoom);

// ---- A copy of the game
// The state after every tick below this one, and what each seat last did, for
// when the next thing that counts is "again".
export interface Copy { tick: number; last: readonly [Input, Input]; state: Bytes }
const through = (bytes: Bytes, how: CompressionStream | DecompressionStream) =>
  new Response(new Blob([bytes]).stream().pipeThrough(how)).arrayBuffer().then(buffer => new Uint8Array(buffer));
export async function packCopy({ tick, last, state }: Copy): Promise<Bytes> {
  const pen = new Pen().u32(tick);
  for (const input of last) writeInput(pen, { ...input, view: undefined, acts: [] });
  return pen.all(await through(state, new CompressionStream("deflate-raw"))).done();
}
export async function unpackCopy(bytes: Uint8Array): Promise<Copy> {
  const from = new Reader(bytes), tick = from.u32(), last = [readInput(from), readInput(from)] as const;
  return { tick, last, state: await through(from.rest(), new DecompressionStream("deflate-raw")) };
}
