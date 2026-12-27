import { giftIds, type Seat } from "./rules/schema";
import type { Act, Input } from "./rules/input";

// What a browser and its room say to each other. Talk about the room itself
// is text. The game is bytes: players send what they press, the room answers
// with what counted, and both work out the rest from the same rules.
export const protocol = 2;

export type Presence = "open" | "here" | "away" | "gone";
export type ToRoom =
  | { k: "hello"; protocol: number; want: "invite" | "find" | "join" | "return"; code?: string; token?: string; seed: number }
  | { k: "tick" } | { k: "begin" } | { k: "again" } | { k: "resync" } | { k: "leave" };
export type FromRoom =
  | { k: "seat"; protocol: number; code: string; token: string; seat: Seat }
  | { k: "room"; phase: "gathering" | "running"; seats: [Presence, Presence] }
  | { k: "refused"; why: "full" | "unknown" | "busy" | "version" }
  | { k: "tick" };
export function parse<T extends { k: string }>(text: string): T | undefined {
  try {
    const m = JSON.parse(text);
    return m && typeof m === "object" && typeof m.k === "string" ? m : undefined;
  } catch { return undefined; }
}

// ---- Bytes
class Pen {
  private bytes = new Uint8Array(256);
  private view = new DataView(this.bytes.buffer);
  private at = 0;
  private room(n: number) {
    if (this.at + n <= this.bytes.length) return;
    const wider = new Uint8Array(Math.max(this.bytes.length * 2, this.at + n));
    wider.set(this.bytes);
    this.bytes = wider;
    this.view = new DataView(wider.buffer);
  }
  u8(n: number) { this.room(1); this.view.setUint8(this.at, n); this.at += 1; return this; }
  u32(n: number) { this.room(4); this.view.setUint32(this.at, n); this.at += 4; return this; }
  f32(n: number) { this.room(4); this.view.setFloat32(this.at, n); this.at += 4; return this; }
  all(bytes: Uint8Array) { this.room(bytes.length); this.bytes.set(bytes, this.at); this.at += bytes.length; return this; }
  done() { return this.bytes.slice(0, this.at); }
}
class Reader {
  private readonly view: DataView;
  private at = 0;
  constructor(private readonly bytes: Uint8Array) { this.view = new DataView(bytes.buffer, bytes.byteOffset, bytes.length); }
  u8() { const n = this.view.getUint8(this.at); this.at += 1; return n; }
  u32() { const n = this.view.getUint32(this.at); this.at += 4; return n; }
  f32() { const n = this.view.getFloat32(this.at); this.at += 4; return n; }
  rest() { return this.bytes.slice(this.at); }
  get over() { return this.at >= this.bytes.length; }
}

const actKinds = ["strike", "aim", "leap", "whirl", "sustain", "press", "hold", "lift", "take", "begin", "away", "back"] as const satisfies
  readonly Act["k"][];
function writeAct(pen: Pen, act: Act) {
  pen.u8(actKinds.indexOf(act.k));
  switch (act.k) {
    // NaN stands for a press without a direction.
    case "strike": pen.f32(act.heading ?? NaN); return;
    case "aim": pen.f32(act.heading); return;
    case "whirl": pen.f32(act.way); return;
    case "hold": pen.f32(act.x).f32(act.y).f32(act.heading ?? NaN); return;
    case "lift": pen.u8(act.fired ? 1 : 0); return;
    case "take": pen.u8(giftIds.indexOf(act.gift)); return;
    case "away": pen.u8(act.leaving ? 1 : 0); return;
  }
}
const some = (n: number) => Number.isNaN(n) ? undefined : n;
function readAct(from: Reader): Act {
  const k = actKinds[from.u8()];
  switch (k) {
    case "strike": return { k, heading: some(from.f32()) };
    case "aim": return { k, heading: from.f32() };
    case "whirl": return { k, way: from.f32() };
    case "hold": return { k, x: from.f32(), y: from.f32(), heading: some(from.f32()) };
    case "lift": return { k, fired: from.u8() === 1 };
    case "take": return { k, gift: giftIds[from.u8()] };
    case "away": return { k, leaving: from.u8() === 1 };
    case undefined: throw new RangeError("Unknown act");
    default: return { k };
  }
}
function writeInput(pen: Pen, { x, z, jump, sight, view, acts }: Input) {
  pen.u8((jump ? 1 : 0) | (sight !== undefined ? 2 : 0)).f32(x).f32(z);
  if (sight !== undefined) pen.f32(sight);
  for (const n of [...view.eye, ...view.look, view.fov, view.aspect, view.yaw]) pen.f32(n);
  pen.u8(acts.length);
  for (const act of acts) writeAct(pen, act);
}
function readInput(from: Reader): Input {
  const flags = from.u8(), x = from.f32(), z = from.f32(), sight = flags & 2 ? from.f32() : undefined;
  const eye: [number, number, number] = [from.f32(), from.f32(), from.f32()], look: [number, number, number] = [from.f32(), from.f32(), from.f32()];
  const view = { eye, look, fov: from.f32(), aspect: from.f32(), yaw: from.f32() };
  const acts = Array.from({ length: from.u8() }, () => readAct(from));
  return { x, z, jump: (flags & 1) === 1, ...(sight !== undefined && { sight }), view, acts };
}

// What a stranger's browser sends has to make sense before the rules see it.
const within = (limit: number, ...values: (number | undefined)[]) => values.every(n => n === undefined || Math.abs(n) <= limit);
export function sound({ x, z, sight, view, acts }: Input) {
  return within(1.001, x, z) && within(100, sight, view.yaw) && within(1e6, ...view.eye, ...view.look) &&
    view.fov > 5 && view.fov < 150 && view.aspect > .1 && view.aspect < 10 &&
    Math.hypot(view.eye[0] - view.look[0], view.eye[1] - view.look[1], view.eye[2] - view.look[2]) > .01 && acts.length <= 12 &&
    acts.every(act => {
      switch (act.k) {
        case "strike": return within(1e4, act.heading);
        case "aim": return within(1e4, act.heading);
        case "whirl": return within(1, act.way);
        case "hold": return within(1.001, act.x, act.y) && within(1e4, act.heading);
        case "take": return act.gift !== undefined;
        // Only the room itself may say who is on the line.
        case "away": case "back": return false;
        default: return true;
      }
    });
}

// ---- A browser's own inputs, for a stretch of ticks
export type Bytes = Uint8Array;
export function writeInputs(first: number, inputs: readonly Input[]): Bytes {
  const pen = new Pen().u32(first).u8(inputs.length);
  for (const input of inputs) writeInput(pen, input);
  return pen.done();
}
export function readInputs(bytes: Bytes): { first: number; inputs: Input[] } | undefined {
  try {
    const from = new Reader(bytes), first = from.u32();
    const inputs = Array.from({ length: from.u8() }, () => readInput(from));
    return inputs.every(sound) ? { first, inputs } : undefined;
  } catch { return undefined; }
}

// ---- What the room answers
// For each seat: exactly what you sent, a repeat of the last one, or this.
export type Counted = "sent" | "repeated" | Input;
export interface Played {
  tick: number;
  // How many ticks early this browser's latest input was. Below zero is late.
  slack: number;
  seats: readonly [Counted, Counted];
  // The state after this tick, now and then, to compare with.
  hash?: number;
}
const playedKind = 1, stateKind = 2;
export function writePlayed({ tick, slack, seats, hash }: Played): Bytes {
  const pen = new Pen().u8(playedKind).u32(tick).u8(Math.max(0, Math.min(255, slack + 128)));
  for (const counted of seats) {
    if (counted === "sent") pen.u8(0);
    else if (counted === "repeated") pen.u8(1);
    else writeInput(pen.u8(2), counted);
  }
  if (hash !== undefined) pen.u32(hash);
  return pen.done();
}
// The whole game, for someone who has just arrived.
export const writeState = (state: Bytes): Bytes => new Pen().u8(stateKind).all(state).done();
export function readFromRoom(bytes: Bytes): { played: Played } | { state: Bytes } {
  const from = new Reader(bytes);
  if (from.u8() === stateKind) return { state: from.rest() };
  const tick = from.u32(), slack = from.u8() - 128;
  const read = (): Counted => { const tag = from.u8(); return tag === 0 ? "sent" : tag === 1 ? "repeated" : readInput(from); };
  const seats = [read(), read()] as const;
  return { played: { tick, slack, seats, ...(!from.over && { hash: from.u32() }) } };
}
