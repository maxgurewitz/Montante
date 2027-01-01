import { Box3, BufferAttribute, BufferGeometry, InstancedBufferAttribute, InstancedBufferGeometry, Sphere, Vector3 } from "three";
import { MeshoptDecoder } from "meshoptimizer/decoder";

// Models are carved by code, which takes seconds. So the build carves them once
// (tools/bake_models.mjs) and the game downloads the finished shapes:
//
//   const shape = baked("hound", sculptHound)
//
//   in a build ──► "hound" is in the pack, and sculptHound never runs
//   otherwise ───► sculptHound() runs, and the result is rounded as the pack is
//
// The rounding is the same either way, to the last bit. The rules measure these
// shapes, so two players would drift apart over any difference.
export function baked<T>(name: string, build: () => T): T {
  const pack = packs?.find(({ models }) => name in models);
  if (pack) return thaw(pack.models[name], pack) as T;
  if (packs) console.warn(`The model "${name}" is not in the packs.`);
  const model = build();
  freeze(model, column => column);
  recorder?.(name, model);
  return model;
}
let recorder: ((name: string, model: unknown) => void) | undefined;
export function recordModels(to: typeof recorder) { recorder = to; }

// ---- Numbers
// A column holds multiples of a power of two, a different one for each of its
// components, so whole numbers and zero always survive.
type Numbers = Float32Array | Uint8Array | Uint16Array | Uint32Array;
const kinds = { Float32Array, Uint8Array, Uint16Array, Uint32Array };
// How many bits each kind of number gets, and 11 for all others. A place is good
// to a small part of a millimetre.
const digits: Record<string, number> = { center: 13, position: 14, hideAt: 13, plateBend: 13, plateEdge: 12, pulling: 13, parentBind: 13, rest: 12, root: 12, rotation: 10, map: 10, pigment: 9, dye: 9, lie: 9, outward: 9, tuft: 9 };
export interface Column { values: Numbers; size: number; low: number[]; places: number[]; turns: boolean }

function round(values: Float32Array, size: number, name: string): Pick<Column, "low" | "places"> {
  const low: number[] = [], places: number[] = [];
  for (let c = 0; c < size; c++) {
    let from = Infinity, to = -Infinity, whole = true;
    for (let i = c; i < values.length; i += size) {
      const x = values[i];
      if (x < from) from = x;
      if (x > to) to = x;
      if (whole && x !== Math.round(x)) whole = false;
    }
    if (values.length && !Number.isFinite(to - from)) throw Error(`"${name}" has a number that can't be kept.`);
    // One number for all of them needs none of this.
    let place = 0;
    if (!whole) for (place = -8; place < 30 && (to - from) * 2 ** (place + 1) <= 2 ** (digits[name] ?? 11) - 2;) place++;
    if (to === from && !whole) place = 20;
    const unit = 2 ** place;
    for (let i = c; i < values.length; i += size) values[i] = Math.round(values[i] * unit) / unit + 0;
    low.push(values.length ? Math.round(from * unit) : 0);
    places.push(place);
  }
  return { low, places };
}

// A turn is four numbers whose squares make one, so the largest follows from the
// other three. Those are kept in steps of 1/724, which reaches just far enough:
// none of them can be more than the root of a half. Beside them stands which one
// is missing, and its sign.
const most = 511, step = 724;
function packTurns(values: Float32Array) {
  const rows = new Uint16Array(values.length), k = [0, 0, 0, 0], back = new Float32Array(4);
  for (let i = 0; i < values.length; i += 4) {
    const write = (left: number, length: number) => {
      let sum = 0;
      for (let c = 0; c < 4; c++) {
        k[c] = c === left ? 0 : Math.max(-most, Math.min(most, Math.round(values[i + c] / length * step))) + 0;
        sum += k[c] * k[c];
        back[c] = k[c] / step;
      }
      back[left] = (values[i + left] < 0 ? -1 : 1) * Math.sqrt(Math.max(0, 1 - sum / (step * step)));
    };
    // What has been rounded before must not change again.
    let left = 0, same = false;
    for (; left < 4 && !same; left++) {
      write(left, 1);
      same = back.every((x, c) => x === values[i + c]);
    }
    if (same) left--;
    else {
      const length = Math.sqrt(values[i] * values[i] + values[i + 1] * values[i + 1] + values[i + 2] * values[i + 2] + values[i + 3] * values[i + 3]);
      left = 0;
      for (let c = 1; c < 4; c++) if (Math.abs(values[i + c]) > Math.abs(values[i + left])) left = c;
      write(left, length);
      values.set(back, i);
    }
    for (let c = 0, to = i; c < 4; c++) if (c !== left) rows[to++] = k[c] + 512;
    rows[i + 3] = left + (values[i + left] < 0 ? 4 : 0);
  }
  return rows;
}
function unpackTurns(rows: Uint16Array) {
  const values = new Float32Array(rows.length);
  for (let i = 0; i < rows.length; i += 4) {
    const left = rows[i + 3] & 3;
    let sum = 0;
    for (let c = 0, from = i; c < 4; c++) {
      if (c === left) continue;
      const k = rows[from++] - 512;
      sum += k * k;
      values[i + c] = k / step;
    }
    values[i + left] = (rows[i + 3] > 3 ? -1 : 1) * Math.sqrt(Math.max(0, 1 - sum / (step * step)));
  }
  return values;
}
const areTurns = (values: Numbers, size: number, name: string): values is Float32Array<ArrayBuffer> => {
  if (name !== "rotation" || size !== 4 || !(values instanceof Float32Array)) return false;
  for (let i = 0; i < values.length; i += 4)
    if (!(Math.abs(values[i] * values[i] + values[i + 1] * values[i + 1] + values[i + 2] * values[i + 2] + values[i + 3] * values[i + 3] - 1) < .01)) return false;
  return true;
};

// ---- Shapes
// A geometry or an attribute that is used twice is kept once.
type Kept = string | number | boolean | null | { [key: string]: Kept } | Kept[];
const nothing = { $: "undefined" };
export function freeze(value: unknown, keep: (column: Column) => unknown, seen = new Map<object, Kept>()): Kept {
  if (value === undefined) return nothing;
  if (value === null || typeof value === "string" || typeof value === "boolean" || typeof value === "number") return value;
  if (typeof value !== "object") throw Error("A model can't hold a " + typeof value);
  const again = seen.get(value);
  if (again !== undefined) return again;
  const inner = (x: unknown) => freeze(x, keep, seen);
  const fields = (from: object) => Object.fromEntries(Object.entries(from).map(([key, x]) => [key, inner(x)]));
  if (Array.isArray(value)) return value.map(inner);
  if (value instanceof Vector3) return { $: "vector", at: value.toArray() };
  // A part that is shared is named the first time and pointed at afterwards.
  const claim = (x: object) => { const id = seen.size; seen.set(x, { $: "same", as: id }); return id; };
  const own = (x: object, name: string): Kept => seen.get(x) ?? attribute(x as BufferAttribute, name, keep, claim(x));
  if (value instanceof BufferAttribute) return own(value, "");
  if (value instanceof BufferGeometry) {
    if (Object.keys(value.morphAttributes).length || value.groups.length) throw Error("A baked shape has no morphs or groups.");
    const shape = value as InstancedBufferGeometry, id = claim(value);
    const { index, boundingBox: box, boundingSphere: ball } = value;
    return {
      $: shape.isInstancedBufferGeometry ? "instances" : "geometry", id, count: shape.isInstancedBufferGeometry ? shape.instanceCount : 0,
      index: index ? own(index, "index") : null,
      attributes: Object.fromEntries(Object.entries(value.attributes as Record<string, object>).map(([name, x]) => [name, own(x, name)])),
      box: box ? [...box.min.toArray(), ...box.max.toArray()] : null, ball: ball ? [...ball.center.toArray(), ball.radius] : null,
      userData: fields(value.userData),
    };
  }
  if (Object.getPrototypeOf(value) !== Object.prototype) throw Error("A model can't hold a " + value.constructor.name);
  return fields(value);
}
function attribute(from: BufferAttribute, name: string, keep: (column: Column) => unknown, id: number): Kept {
  const { array, itemSize: size } = from, values = array as Numbers;
  if (!(from instanceof BufferAttribute) || from.normalized || !(values.constructor.name in kinds))
    throw Error(`"${name}" is of a kind that can't be baked.`);
  const column = (at: unknown): Kept => ({ $: "column", id, instanced: from instanceof InstancedBufferAttribute, at: at as number });
  if (areTurns(values, size, name)) return column(keep({ values: packTurns(values), size, low: [], places: [], turns: true }));
  const { low, places } = values instanceof Float32Array ? round(values, size, name) : { low: [], places: [] };
  return column(keep({ values, size, low, places, turns: false }));
}

// ---- The pack
//   4 bytes   length of the list
//   list      JSON: every model, and every column that they are made of
//   the rest  the columns, packed with meshoptimizer's codec for vertices
export interface PackedColumn { kind: keyof typeof kinds; size: number; count: number; from: number; bytes: number; stride: number; low: number[]; places: number[]; turns: boolean }
interface Pack { models: Record<string, Kept>; columns: PackedColumn[]; bytes: Uint8Array }
let packs: Pack[] | undefined;

export async function openPacks(files: readonly Uint8Array[]) {
  await MeshoptDecoder.ready;
  const opened = files.map(file => {
    const start = 4 + new DataView(file.buffer, file.byteOffset).getUint32(0, true);
    const list = JSON.parse(new TextDecoder().decode(file.subarray(4, start))) as Omit<Pack, "bytes">;
    return { ...list, bytes: file.subarray(start) };
  });
  // The bosses come after the others.
  packs = [...packs ?? [], ...opened];
}
export function closePacks() { packs = undefined; }

function unpack({ kind, size, count, from, bytes, stride, low, places, turns }: PackedColumn, source: Uint8Array) {
  const rows = new Uint8Array(count * stride), values: Numbers = new kinds[kind](count * size);
  if (count) MeshoptDecoder.decodeVertexBuffer(rows, count, stride, source.subarray(from, from + bytes));
  if (kind === "Float32Array") {
    const numbers = new Uint16Array(rows.buffer), step = stride / 2;
    for (let c = 0; c < size; c++) {
      const least = low[c], unit = 2 ** places[c];
      for (let i = 0, to = c, at = c; i < count; i++, to += size, at += step) values[to] = (least + numbers[at]) / unit;
    }
  } else {
    const numbers = new kinds[kind](rows.buffer), step = stride / numbers.BYTES_PER_ELEMENT;
    for (let i = 0; i < count; i++) for (let c = 0; c < size; c++) values[i * size + c] = numbers[i * step + c];
  }
  return turns ? unpackTurns(values as Uint16Array) : values;
}
function thaw(kept: Kept, from: Pack, seen = new Map<number, unknown>()): unknown {
  const inner = (x: Kept) => thaw(x, from, seen);
  if (kept === null || typeof kept !== "object") return kept;
  if (Array.isArray(kept)) return kept.map(inner);
  const fields = (of: Kept) => Object.fromEntries(Object.entries(of as object).map(([key, x]) => [key, inner(x)]));
  const { $: kind } = kept;
  if (kind === undefined) return fields(kept);
  if (kind === "undefined") return undefined;
  if (kind === "vector") return new Vector3(...kept.at as [number, number, number]);
  if (kind === "same") return seen.get(kept.as as number);
  if (kind === "column") {
    const column = from.columns[kept.at as number], made = new (kept.instanced ? InstancedBufferAttribute : BufferAttribute)(unpack(column, from.bytes), column.size);
    seen.set(kept.id as number, made);
    return made;
  }
  const shape = kind === "instances" ? new InstancedBufferGeometry() : new BufferGeometry(), box = kept.box as number[] | null, ball = kept.ball as number[] | null;
  seen.set(kept.id as number, shape);
  if (shape instanceof InstancedBufferGeometry) shape.instanceCount = kept.count as number;
  if (kept.index) shape.setIndex(inner(kept.index) as BufferAttribute);
  for (const [name, x] of Object.entries(kept.attributes as object)) shape.setAttribute(name, inner(x) as BufferAttribute);
  if (box) shape.boundingBox = new Box3(new Vector3(box[0], box[1], box[2]), new Vector3(box[3], box[4], box[5]));
  if (ball) shape.boundingSphere = new Sphere(new Vector3(ball[0], ball[1], ball[2]), ball[3]);
  shape.userData = fields(kept.userData);
  return shape;
}
