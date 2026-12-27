import { Matrix4, Quaternion, Vector2, Vector3 } from "three";

// How a game's numbers are laid out in memory.
//
// A structure declares its fields here instead of owning them, and each field
// becomes a column: row after row, the same field side by side. Columns have
// types. Measurements are 64-bit floats, counts are 32-bit whole numbers, and
// flags, names and entity numbers take one byte.
//
//   class LeapArc extends struct({ height: num(), doubled: flag() }) { ... }
//
// The rules still read like ordinary objects. `arc.height` finds this row of
// the height column in whichever game the store currently holds.
//
// A structure made with `new` has a small store of its own. Assigning it to a
// field copies its numbers, so nothing is ever shared between two games, or
// between a game and its past.
export interface Store { f64: Float64Array; i32: Int32Array; u8: Uint8Array }

// A size or an address in each of the three kinds of column.
export interface Cells { readonly f: number; readonly i: number; readonly b: number }
const none: Cells = { f: 0, i: 0, b: 0 };
const float: Cells = { f: 1, i: 0, b: 0 }, whole: Cells = { f: 0, i: 1, b: 0 }, byte: Cells = { f: 0, i: 0, b: 1 };
const offset = (at: Cells, by: Cells, times: number): Cells =>
  ({ f: at.f + by.f * times, i: at.i + by.i * times, b: at.b + by.b * times });
// The next column along starts one whole stride later.
const past = (at: Cells, columns: Cells, stride: number) => offset(at, columns, stride);
// The next row along is the next cell of every column.
const row = (at: Cells, r: number): Cells => ({ f: at.f + r, i: at.i + r, b: at.b + r });

export interface Field<T> {
  readonly size: Cells;
  // Solid fields are objects with columns of their own. They are built once
  // for each row and then only ever point at their numbers.
  readonly solid: boolean;
  define(proto: object, name: string, column: Cells): void;
  clear(store: Store, at: Cells, stride: number): void;
  create?(store: Store, at: Cells, stride: number): T;
  assign?(slot: T, value: T): void;
  readonly type?: T;
}
export type Schema = Record<string, Field<any>>;
export type State<S extends Schema> = { [K in keyof S]: S[K] extends Field<infer T> ? T : never };

interface View { $s: Store; $f: number; $i: number; $b: number; $n: number }
interface Part { readonly name: string; readonly column: Cells; readonly field: Field<any> }
export interface Layout { readonly size: Cells; readonly parts: readonly Part[] }

// One accessor per field, written out with its own column number. Sharing a
// closure would make every read in the game go through the same slow path.
function accessor(proto: object, name: string, get: string, set: string, scope: Record<string, unknown> = {}) {
  const made = new Function(...Object.keys(scope),
    `return { get ${name}() { ${get} }, set ${name}(v) { ${set} } }`)(...Object.values(scope));
  Object.defineProperty(proto, name, { ...Object.getOwnPropertyDescriptor(made, name), enumerable: true, configurable: true });
}
const cellOf = (lane: string, start: string, k: number) =>
  k ? `this.$s.${lane}[this.${start} + ${k} * this.$n]` : `this.$s.${lane}[this.${start}]`;
const floatCell = (column: Cells) => cellOf("f64", "$f", column.f);
const wholeCell = (column: Cells) => cellOf("i32", "$i", column.i);
const byteCell = (column: Cells) => cellOf("u8", "$b", column.b);

// A measurement.
export function num(initial = 0): Field<number> {
  return { size: float, solid: false,
    define(proto, name, column) { accessor(proto, name, `return ${floatCell(column)}`, `${floatCell(column)} = v`); },
    clear(store, at) { store.f64[at.f] = initial; } };
}
// A measurement that may be missing.
export function maybe(): Field<number | undefined> {
  return { size: float, solid: false,
    define(proto, name, column) {
      const cell = floatCell(column);
      accessor(proto, name, `const n = ${cell}; return n === n ? n : undefined`, `${cell} = v === undefined ? NaN : v`);
    },
    clear(store, at) { store.f64[at.f] = NaN; } };
}
// A count, or the state of a random sequence.
export function int(initial = 0): Field<number> {
  return { size: whole, solid: false,
    define(proto, name, column) { accessor(proto, name, `return ${wholeCell(column)}`, `${wholeCell(column)} = v`); },
    clear(store, at) { store.i32[at.i] = initial; } };
}
function small<T>(initial: number, get: (cell: string) => string, set: (cell: string) => string, scope?: Record<string, unknown>): Field<T> {
  return { size: byte, solid: false,
    define(proto, name, column) { accessor(proto, name, get(byteCell(column)), set(byteCell(column)), scope); },
    clear(store, at) { store.u8[at.b] = initial; } };
}
// A whole number below 256. Zero stands for nobody when it names an entity.
export function tiny(initial = 0): Field<number> { return small(initial, cell => `return ${cell}`, cell => `${cell} = v`); }
export const entity = () => tiny();
export function flag(initial = false): Field<boolean> {
  return small(initial ? 1 : 0, cell => `return ${cell} === 1`, cell => `${cell} = v ? 1 : 0`);
}
// A direction: -1, 0 or 1.
export function sign(initial = 1): Field<number> {
  return small(initial + 1, cell => `return ${cell} - 1`, cell => `${cell} = v + 1`);
}
// Which foot, which slot. Missing until something is chosen.
export function which(): Field<number | undefined> {
  return small(0, cell => `const n = ${cell}; return n ? n - 1 : undefined`, cell => `${cell} = v === undefined ? 0 : v + 1`);
}
function named(names: readonly string[], initial: number): Field<any> {
  return small(initial, cell => `return names[${cell} - 1]`, cell => `${cell} = names.indexOf(v) + 1`, { names });
}
export function oneOf<const N extends string>(...names: N[]): Field<N | undefined> { return named(names, 0); }
export function choice<const N extends string>(...names: N[]): Field<N> { return named(names, 1); }

function solid<T extends object>(size: Cells, create: NonNullable<Field<T>["create"]>,
  assign: (slot: T, value: T) => void, clear: Field<T>["clear"]): Field<T> {
  return { size, solid: true, create, assign, clear,
    define(proto, name) {
      accessor(proto, name, `return this.$${name}`, `assign(this.$${name}, v)`, { assign });
    } };
}
function place<T>(proto: object, store: Store, at: Cells, stride: number): T {
  const view = Object.create(proto) as View;
  point(view, store, at, stride);
  return view as T;
}
function point(view: View, store: Store, at: Cells, stride: number) {
  view.$s = store; view.$f = at.f; view.$i = at.i; view.$b = at.b; view.$n = stride;
}

// three.js keeps its own vectors. These only differ in where the numbers are.
class ColumnVector2 extends Vector2 { override clone() { return new Vector2(this.x, this.y) as this; } }
class ColumnVector3 extends Vector3 { override clone() { return new Vector3(this.x, this.y, this.z) as this; } }
class ColumnQuaternion extends Quaternion {
  override clone() { return new Quaternion(this.x, this.y, this.z, this.w) as this; }
}
for (const [type, names] of [[ColumnVector2, ["x", "y"]], [ColumnVector3, ["x", "y", "z"]], [ColumnQuaternion, ["_x", "_y", "_z", "_w"]]] as const)
  names.forEach((name, k) => num().define(type.prototype, name, { f: k, i: 0, b: 0 }));
// The first vector three.js makes marks the prototype the rest rely on.
new Vector2(); new Vector3(); new Quaternion();

const floats = (f: number): Cells => ({ f, i: 0, b: 0 });
export function vec2(x = 0, y = 0): Field<Vector2> {
  return solid(floats(2), (s, at, n) => place<Vector2>(ColumnVector2.prototype, s, at, n),
    (slot, v) => { slot.x = v.x; slot.y = v.y; }, ({ f64 }, { f }, n) => { f64[f] = x; f64[f + n] = y; });
}
export function vec3(x = 0, y = 0, z = 0): Field<Vector3> {
  return solid(floats(3), (s, at, n) => place<Vector3>(ColumnVector3.prototype, s, at, n),
    (slot, v) => { slot.x = v.x; slot.y = v.y; slot.z = v.z; },
    ({ f64 }, { f }, n) => { f64[f] = x; f64[f + n] = y; f64[f + 2 * n] = z; });
}
export function quat(): Field<Quaternion> {
  return solid(floats(4), (s, at, n) => place<Quaternion>(ColumnQuaternion.prototype, s, at, n),
    (slot, v) => { slot.x = v.x; slot.y = v.y; slot.z = v.z; slot.w = v.w; },
    ({ f64 }, { f }, n) => { f64[f] = f64[f + n] = f64[f + 2 * n] = 0; f64[f + 3 * n] = 1; });
}

// Matrices are read as a whole, never an element at a time.
export class MatrixSlot {
  declare $s: Store; declare $f: number; declare $n: number;
  copy(from: Matrix4) {
    for (let k = 0; k < 16; k++) this.$s.f64[this.$f + k * this.$n] = from.elements[k];
    return this;
  }
  get(out: Matrix4) {
    for (let k = 0; k < 16; k++) out.elements[k] = this.$s.f64[this.$f + k * this.$n];
    return out;
  }
}
export function mat4(): Field<MatrixSlot> {
  return solid(floats(16), (s, at, n) => place<MatrixSlot>(MatrixSlot.prototype, s, at, n),
    (slot, v) => copyCells(slot as unknown as View, v as unknown as View, floats(16)),
    ({ f64 }, { f }, n) => { for (let k = 0; k < 16; k++) f64[f + k * n] = k % 5 ? 0 : 1; });
}

function copyCells(to: View, from: View, size: Cells) {
  const a = to.$s, b = from.$s;
  for (let k = 0; k < size.f; k++) a.f64[to.$f + k * to.$n] = b.f64[from.$f + k * from.$n];
  for (let k = 0; k < size.i; k++) a.i32[to.$i + k * to.$n] = b.i32[from.$i + k * from.$n];
  for (let k = 0; k < size.b; k++) a.u8[to.$b + k * to.$n] = b.u8[from.$b + k * from.$n];
}

export interface StructClass<T, A extends unknown[] = []> { new (...args: A): T; readonly layout: Layout; readonly prototype: T }

function attach(view: View, layout: Layout, store: Store, at: Cells, stride: number) {
  point(view, store, at, stride);
  for (const { name, column, field } of layout.parts)
    if (field.create) (view as any)["$" + name] = field.create(store, past(at, column, stride), stride);
}
export function clearLayout(layout: Layout, store: Store, at: Cells, stride: number) {
  for (const { column, field } of layout.parts) field.clear(store, past(at, column, stride), stride);
}

class Struct {
  static readonly layout: Layout = { size: none, parts: [] };
  constructor() {
    const { layout } = new.target as unknown as typeof Struct, { size } = layout;
    const store = { f64: new Float64Array(size.f), i32: new Int32Array(size.i), u8: new Uint8Array(size.b) };
    attach(this as unknown as View, layout, store, none, 1);
    clearLayout(layout, store, none, 1);
  }
}

export function extend<T extends object, A extends unknown[], S extends Schema>(
  base: abstract new (...args: A) => T, schema: S): StructClass<T & State<S>, A> {
  const from = (base as unknown as typeof Struct).layout;
  const parts = [...from.parts];
  let size = from.size;
  const made = class extends (base as any) {} as unknown as { prototype: object; layout: Layout };
  for (const [name, field] of Object.entries(schema)) {
    field.define(made.prototype, name, size);
    parts.push({ name, column: size, field });
    size = offset(size, field.size, 1);
  }
  made.layout = { size, parts };
  return made as unknown as StructClass<T & State<S>, A>;
}
export function struct<S extends Schema>(schema: S): StructClass<State<S>> {
  return extend(Struct, schema) as unknown as StructClass<State<S>>;
}

export type Made<C> = C extends abstract new (...args: any) => infer T ? T : never;
export type AnyStruct = abstract new (...args: any) => object;
export const layoutOf = (type: AnyStruct) => (type as unknown as typeof Struct).layout;

// Look at one row of a table without running the structure's constructor.
export function rowView<C extends AnyStruct>(type: C, store: Store, at: Cells, r: number, rows: number): Made<C> {
  const view = Object.create((type as any).prototype);
  attach(view, layoutOf(type), store, row(at, r), rows);
  return view;
}

// Write a structure's numbers into another place. A plain object sets the
// fields it has and leaves the rest at their defaults.
export function copyState<T extends object>(slot: T, value: T) {
  if (slot === value) return slot;
  const layout = layoutOf(slot.constructor as AnyStruct);
  if ((value as unknown as View).$s) {
    if (layoutOf(value.constructor as AnyStruct) !== layout) throw new Error("These structures have different fields");
    copyCells(slot as unknown as View, value as unknown as View, layout.size);
    return slot;
  }
  clearState(slot);
  for (const { name } of layout.parts) {
    const given = (value as any)[name];
    if (given !== undefined) (slot as any)[name] = given;
  }
  return slot;
}
export function clearState<T extends object>(slot: T) {
  const { $s, $f, $i, $b, $n } = slot as unknown as View;
  clearLayout(layoutOf(slot.constructor as AnyStruct), $s, { f: $f, i: $i, b: $b }, $n);
  return slot;
}

// Another structure, or a nameless group of fields.
export function part<C extends AnyStruct>(type: C): Field<Made<C>> {
  const layout = layoutOf(type);
  return solid<any>(layout.size, (store, at, stride) => {
    const view = Object.create((type as any).prototype);
    attach(view, layout, store, at, stride);
    return view;
  }, copyState, (store, at, stride) => clearLayout(layout, store, at, stride));
}
export function group<S extends Schema>(schema: S): Field<State<S>> { return part(struct(schema)) as unknown as Field<State<S>>; }

// Something inside a component that is sometimes there: one byte says whether.
// Anything an entity itself may or may not have is a component instead.
export function optional<T extends object>(field: Field<T>): Field<T | undefined> {
  const inner = (at: Cells, stride: number): Cells => past(at, byte, stride);
  return { size: offset(byte, field.size, 1), solid: false,
    define(proto, name, column) {
      const there = byteCell(column);
      accessor(proto, name, `return ${there} === 1 ? this.$${name} : undefined`,
        `if (v === undefined) { ${there} = 0; return } if (v !== this.$${name}) assign(this.$${name}, v); ${there} = 1`,
        { assign: field.assign });
    },
    clear(store, at, stride) { store.u8[at.b] = 0; field.clear(store, inner(at, stride), stride); },
    create(store, at, stride) { return field.create!(store, inner(at, stride), stride); } };
}

// A list with room for a set number of things.
export class Rows<T extends object> implements Iterable<T> {
  declare $s: Store; declare $b: number; declare $n: number;
  declare readonly slots: readonly T[];
  declare private readonly field: Field<T>;
  get length() { return this.$s.u8[this.$b]; }
  set length(n: number) { this.$s.u8[this.$b] = n; }
  at(i: number): T | undefined { return i >= 0 && i < this.length ? this.slots[i] : i < 0 ? this.slots[this.length + i] : undefined; }
  *[Symbol.iterator](): Iterator<T> { for (let i = 0; i < this.length; i++) yield this.slots[i]; }
  // A full list drops its oldest.
  push(value?: T): T {
    if (this.length === this.slots.length) this.removeAt(0);
    const i = this.length++, slot = this.slots[i], view = slot as unknown as View;
    if (value) this.field.assign!(slot, value);
    else this.field.clear(view.$s, { f: view.$f, i: view.$i, b: view.$b }, view.$n);
    return slot;
  }
  removeAt(i: number) {
    const last = this.length - 1;
    for (let j = i; j < last; j++) this.move(j, j + 1);
    this.length = last;
  }
  // Things move up when one is removed, so anything still held must be read again.
  private move(to: number, from: number) {
    copyCells(this.slots[to] as unknown as View, this.slots[from] as unknown as View, this.field.size);
  }
  remove(value: T) { const i = this.indexOf(value); if (i >= 0) this.removeAt(i); }
  keep(test: (value: T, i: number) => boolean) {
    let kept = 0;
    for (let i = 0; i < this.length; i++) {
      if (!test(this.slots[i], i)) continue;
      if (kept !== i) this.move(kept, i);
      kept++;
    }
    this.length = kept;
  }
  clear() { this.length = 0; }
  indexOf(value: T) { const i = this.slots.indexOf(value); return i < this.length ? i : -1; }
  find(test: (value: T) => boolean) { for (const value of this) if (test(value)) return value; }
  some(test: (value: T) => boolean) { return this.find(test) !== undefined; }
  every(test: (value: T) => boolean) { return !this.some(value => !test(value)); }
  filter(test: (value: T) => boolean) { return [...this].filter(test); }
  map<U>(turn: (value: T, i: number) => U) { return [...this].map(turn); }
  forEach(visit: (value: T, i: number) => void) { [...this].forEach(visit); }
  entries() { return [...this].entries(); }
}
const full = (room: number) => { if (room > 255) throw new Error("A list can hold at most 255 things"); };
export function list<T extends object>(field: Field<T>, room: number): Field<Rows<T>> {
  full(room);
  return solid<Rows<T>>(offset(byte, field.size, room), (store, at, stride) => {
    const rows = place<any>(Rows.prototype, store, at, stride), first = past(at, byte, stride);
    rows.field = field;
    rows.slots = Array.from({ length: room }, (_, i) => field.create!(store, row(first, i * stride), stride * room));
    return rows;
  }, (slot, value) => { slot.clear(); for (const each of value) slot.push(each); }, (store, at) => { store.u8[at.b] = 0; });
}

// A set number of things that are always there.
export function fixed<T>(field: Field<T>, count: number): Field<T[]> {
  return solid<T[]>(offset(none, field.size, count), (store, at, stride) => {
    if (field.solid) return Array.from({ length: count }, (_, i) => field.create!(store, row(at, i * stride), stride * count));
    const proto = {} as Record<string, any>;
    field.define(proto, "value", none);
    const { get, set } = Object.getOwnPropertyDescriptor(proto, "value")!;
    const values: T[] = [];
    for (let i = 0; i < count; i++) {
      const start = row(at, i * stride), view = place<any>(proto, store, start, stride * count);
      if (field.create) view.$value = field.create(store, start, stride * count);
      Object.defineProperty(values, i, { get: get!.bind(view), set: set!.bind(view), enumerable: true, configurable: true });
    }
    return values;
  }, (slot, value) => value.forEach((v, i) => { if (field.solid) field.assign!(slot[i], v); else slot[i] = v; }),
  (store, at, stride) => { for (let i = 0; i < count; i++) field.clear(store, row(at, i * stride), stride * count); });
}

// A small set of entities, such as those one swing has struck.
export class Members implements Iterable<number> {
  declare $s: Store; declare $b: number; declare $n: number; declare private readonly room: number;
  get size() { return this.$s.u8[this.$b]; }
  *[Symbol.iterator]() { for (let i = 1; i <= this.size; i++) yield this.$s.u8[this.$b + i * this.$n]; }
  has(id: number) {
    for (let i = this.size; i > 0; i--) if (this.$s.u8[this.$b + i * this.$n] === id) return true;
    return false;
  }
  add(id: number) {
    if (this.has(id) || this.size === this.room) return this;
    this.$s.u8[this.$b + ++this.$s.u8[this.$b] * this.$n] = id;
    return this;
  }
  delete(id: number) {
    const all = [...this].filter(each => each !== id);
    this.clear();
    for (const each of all) this.add(each);
  }
  clear() { this.$s.u8[this.$b] = 0; }
}
export function members(room: number): Field<Members> {
  full(room);
  return solid<Members>({ f: 0, i: 0, b: 1 + room }, (store, at, stride) => {
    const set = place<any>(Members.prototype, store, at, stride);
    set.room = room;
    return set;
  }, (slot, value) => { slot.clear(); for (const id of value) slot.add(id); }, (store, at) => { store.u8[at.b] = 0; });
}

// A set of names from a short list, one bit each.
export class Names<N extends string = string> implements Iterable<N> {
  declare $s: Store; declare $i: number; declare private readonly names: readonly N[];
  private bit(name: N) { return 1 << this.names.indexOf(name); }
  private get bits() { return this.$s.i32[this.$i]; }
  private set bits(v: number) { this.$s.i32[this.$i] = v; }
  get size() { return [...this].length; }
  *[Symbol.iterator]() { for (const name of this.names) if (this.has(name)) yield name; }
  has(name: N) { return (this.bits & this.bit(name)) !== 0; }
  add(name: N) { this.bits |= this.bit(name); return this; }
  delete(name: N) { this.bits &= ~this.bit(name); }
  clear() { this.bits = 0; }
}
export function names<N extends string>(...all: readonly N[]): Field<Names<N>> {
  if (all.length > 32) throw new Error("A set of names has room for 32");
  return solid<Names<N>>(whole, (store, at, stride) => {
    const set = place<any>(Names.prototype, store, at, stride);
    set.names = all;
    return set;
  }, (slot, value) => { slot.clear(); for (const name of value) slot.add(name); }, (store, at) => { store.i32[at.i] = 0; });
}
