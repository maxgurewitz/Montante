import { Matrix4, Quaternion, Vector2, Vector3 } from "three";

// A whole game lives in one block of numbers. A copy of the game is one copy
// of that block, and so is a save, a snapshot for somebody joining, or the
// check that two machines agree.
//
// The rules still read like ordinary objects. A structure declares its fields
// here instead of owning them, and each field becomes a column: entity after
// entity, the same field side by side. `enemy.hp` reads row `enemy` of the
// `hp` column in whichever game the block currently holds.
//
//   class Stroke extends struct({ phase: num(), aim: vec3() }) { ... }
//   class World extends struct({ enemies: list(part(Enemy), 16) }) { ... }
//
// A structure made with `new` has a small block of its own. Assigning it to a
// field copies its numbers into the game, so nothing is ever shared between
// two games, or between a game and its past.
export interface Store { mem: Float64Array }

export interface Field<T> {
  readonly size: number;
  // Solid fields are objects with columns of their own. They are built once
  // for each row and then only ever point at their numbers.
  readonly solid: boolean;
  define(proto: object, name: string, k: number): void;
  clear(mem: Float64Array, at: number, stride: number): void;
  create?(store: Store, at: number, stride: number): T;
  assign?(slot: T, value: T): void;
  readonly type?: T;
}
export type Schema = Record<string, Field<any>>;
export type State<S extends Schema> = { [K in keyof S]: S[K] extends Field<infer T> ? T : never };

type View = { $s: Store; $a: number; $n: number };
type Part = { name: string; k: number; field: Field<any> };
export interface Layout { readonly size: number; readonly parts: readonly Part[] }

// One accessor per field, written out with its own column number. Sharing a
// closure would make every read in the game go through the same slow path.
function accessor(proto: object, name: string, get: string, set: string, scope: Record<string, unknown> = {}) {
  const made = new Function(...Object.keys(scope),
    `return { get ${name}() { ${get} }, set ${name}(v) { ${set} } }`)(...Object.values(scope));
  Object.defineProperty(proto, name, { ...Object.getOwnPropertyDescriptor(made, name), enumerable: true, configurable: true });
}
const cell = (k: number) => k ? `this.$s.mem[this.$a + ${k} * this.$n]` : "this.$s.mem[this.$a]";

export function num(initial = 0): Field<number> {
  return { size: 1, solid: false,
    define(proto, name, k) { accessor(proto, name, `return ${cell(k)}`, `${cell(k)} = v`); },
    clear(mem, at) { mem[at] = initial; } };
}
export function flag(initial = false): Field<boolean> {
  return { size: 1, solid: false,
    define(proto, name, k) { accessor(proto, name, `return ${cell(k)} === 1`, `${cell(k)} = v ? 1 : 0`); },
    clear(mem, at) { mem[at] = initial ? 1 : 0; } };
}
// A number that may be missing.
export function maybe(): Field<number | undefined> {
  return { size: 1, solid: false,
    define(proto, name, k) {
      accessor(proto, name, `const n = ${cell(k)}; return n === n ? n : undefined`, `${cell(k)} = v === undefined ? NaN : v`);
    },
    clear(mem, at) { mem[at] = NaN; } };
}
function named(names: readonly string[], initial: number): Field<any> {
  return { size: 1, solid: false,
    define(proto, name, k) {
      accessor(proto, name, `return names[${cell(k)} - 1]`, `${cell(k)} = names.indexOf(v) + 1`, { names });
    },
    clear(mem, at) { mem[at] = initial; } };
}
export function oneOf<const N extends string>(...names: N[]): Field<N | undefined> { return named(names, 0); }
export function choice<const N extends string>(...names: N[]): Field<N> { return named(names, 1); }

function solid<T extends object>(size: number, create: NonNullable<Field<T>["create"]>,
  assign: (slot: T, value: T) => void, clear: Field<T>["clear"]): Field<T> {
  return { size, solid: true, create, assign, clear,
    define(proto, name) {
      accessor(proto, name, `return this.$${name}`, `assign(this.$${name}, v)`, { assign });
    } };
}

function columns(proto: object, names: string[]) {
  names.forEach((name, k) => accessor(proto, name, `return ${cell(k)}`, `${cell(k)} = v`));
}
// three.js keeps its own vectors. These only differ in where the numbers are.
class ColumnVector2 extends Vector2 { override clone() { return new Vector2(this.x, this.y) as this; } }
class ColumnVector3 extends Vector3 { override clone() { return new Vector3(this.x, this.y, this.z) as this; } }
class ColumnQuaternion extends Quaternion {
  override clone() { return new Quaternion(this.x, this.y, this.z, this.w) as this; }
}
columns(ColumnVector2.prototype, ["x", "y"]);
columns(ColumnVector3.prototype, ["x", "y", "z"]);
columns(ColumnQuaternion.prototype, ["_x", "_y", "_z", "_w"]);
// The first vector three.js makes marks the prototype the rest rely on.
new Vector2(); new Vector3(); new Quaternion();

function place<T>(proto: object, store: Store, at: number, stride: number): T {
  const view = Object.create(proto) as View;
  view.$s = store; view.$a = at; view.$n = stride;
  return view as T;
}
export function vec2(x = 0, y = 0): Field<Vector2> {
  return solid(2, (s, at, n) => place<Vector2>(ColumnVector2.prototype, s, at, n),
    (slot, v) => { slot.x = v.x; slot.y = v.y; }, (mem, at, n) => { mem[at] = x; mem[at + n] = y; });
}
export function vec3(x = 0, y = 0, z = 0): Field<Vector3> {
  return solid(3, (s, at, n) => place<Vector3>(ColumnVector3.prototype, s, at, n),
    (slot, v) => { slot.x = v.x; slot.y = v.y; slot.z = v.z; },
    (mem, at, n) => { mem[at] = x; mem[at + n] = y; mem[at + 2 * n] = z; });
}
export function quat(): Field<Quaternion> {
  return solid(4, (s, at, n) => place<Quaternion>(ColumnQuaternion.prototype, s, at, n),
    (slot, v) => { slot.x = v.x; slot.y = v.y; slot.z = v.z; slot.w = v.w; },
    (mem, at, n) => { mem[at] = mem[at + n] = mem[at + 2 * n] = 0; mem[at + 3 * n] = 1; });
}

// Matrices are read as a whole, never an element at a time.
export class MatrixSlot {
  declare $s: Store; declare $a: number; declare $n: number;
  copy(from: Matrix4) {
    for (let i = 0; i < 16; i++) this.$s.mem[this.$a + i * this.$n] = from.elements[i];
    return this;
  }
  get(out: Matrix4) {
    for (let i = 0; i < 16; i++) out.elements[i] = this.$s.mem[this.$a + i * this.$n];
    return out;
  }
}
export function mat4(): Field<MatrixSlot> {
  return solid(16, (s, at, n) => place<MatrixSlot>(MatrixSlot.prototype, s, at, n),
    (slot, v) => copyCells(slot, v, 16),
    (mem, at, n) => { for (let i = 0; i < 16; i++) mem[at + i * n] = i % 5 ? 0 : 1; });
}

function copyCells(to: View, from: View, size: number) {
  const a = to.$s.mem, b = from.$s.mem;
  for (let k = 0; k < size; k++) a[to.$a + k * to.$n] = b[from.$a + k * from.$n];
}

export interface StructClass<T, A extends unknown[] = []> { new (...args: A): T; readonly layout: Layout; readonly prototype: T }

function attach(view: View, layout: Layout, store: Store, at: number, stride: number) {
  view.$s = store; view.$a = at; view.$n = stride;
  for (const { name, k, field } of layout.parts)
    if (field.create) (view as any)["$" + name] = field.create(store, at + k * stride, stride);
}
function clearLayout(layout: Layout, mem: Float64Array, at: number, stride: number) {
  for (const { k, field } of layout.parts) field.clear(mem, at + k * stride, stride);
}

class Struct {
  static readonly layout: Layout = { size: 0, parts: [] };
  constructor() {
    const layout = (new.target as unknown as typeof Struct).layout;
    const store = { mem: new Float64Array(layout.size) };
    attach(this as unknown as View, layout, store, 0, 1);
    clearLayout(layout, store.mem, 0, 1);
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
    parts.push({ name, k: size, field });
    size += field.size;
  }
  made.layout = { size, parts };
  return made as unknown as StructClass<T & State<S>, A>;
}
export function struct<S extends Schema>(schema: S): StructClass<State<S>> {
  return extend(Struct, schema) as unknown as StructClass<State<S>>;
}

type Made<C> = C extends abstract new (...args: any) => infer T ? T : never;
type AnyStruct = abstract new (...args: any) => object;

// Write a structure's numbers into another place. A plain object sets the
// fields it has and leaves the rest at their defaults.
export function copyState<T extends object>(slot: T, value: T) {
  const layout = (slot.constructor as typeof Struct).layout;
  if ((value as unknown as View).$s) {
    if ((value.constructor as typeof Struct).layout !== layout) throw new Error("These structures have different fields");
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
  const { $s, $a, $n } = slot as unknown as View;
  clearLayout((slot.constructor as typeof Struct).layout, $s.mem, $a, $n);
  return slot;
}

// Another structure, or a nameless group of fields.
export function part<C extends AnyStruct>(type: C): Field<Made<C>> {
  const layout = (type as unknown as typeof Struct).layout;
  return solid<any>(layout.size, (store, at, stride) => {
    const view = Object.create(type.prototype);
    attach(view, layout, store, at, stride);
    return view;
  }, copyState, (mem, at, stride) => clearLayout(layout, mem, at, stride));
}
export function group<S extends Schema>(schema: S): Field<State<S>> { return part(struct(schema)) as Field<State<S>>; }

// Something that is sometimes there. Its columns are kept, marked empty.
export function optional<T extends object>(field: Field<T>): Field<T | undefined> {
  return { size: field.size + 1, solid: false,
    define(proto, name, k) {
      accessor(proto, name, `return ${cell(k)} === 1 ? this.$${name} : undefined`,
        `if (v === undefined) { ${cell(k)} = 0; return } if (v !== this.$${name}) assign(this.$${name}, v); ${cell(k)} = 1`,
        { assign: field.assign });
    },
    clear(mem, at, stride) { mem[at] = 0; field.clear(mem, at + stride, stride); },
    create(store, at, stride) { return field.create!(store, at + stride, stride); } };
}

// A list of rows with room for a set number of them.
export class Rows<T extends object> implements Iterable<T> {
  declare $s: Store; declare $a: number; declare $n: number;
  declare readonly slots: readonly T[];
  declare private readonly field: Field<T>;
  get length() { return this.$s.mem[this.$a]; }
  set length(n: number) { this.$s.mem[this.$a] = n; }
  at(i: number): T | undefined { return i >= 0 && i < this.length ? this.slots[i] : i < 0 ? this.slots[this.length + i] : undefined; }
  *[Symbol.iterator](): Iterator<T> { for (let i = 0; i < this.length; i++) yield this.slots[i]; }
  push(value?: T): T {
    if (this.length === this.slots.length) this.removeAt(0);
    const i = this.length++, slot = this.slots[i];
    if (value) this.field.assign!(slot, value);
    else { const view = slot as unknown as View; this.field.clear(view.$s.mem, view.$a, view.$n); }
    return slot;
  }
  removeAt(i: number) {
    const last = this.length - 1;
    for (let j = i; j < last; j++) copyCells(this.slots[j] as View, this.slots[j + 1] as View, this.field.size);
    this.length = last;
  }
  remove(value: T) { const i = this.indexOf(value); if (i >= 0) this.removeAt(i); }
  // Rows move up when one is removed, so anything still held must be re-read.
  keep(test: (value: T, i: number) => boolean) {
    let kept = 0;
    for (let i = 0; i < this.length; i++) {
      if (!test(this.slots[i], i)) continue;
      if (kept !== i) copyCells(this.slots[kept] as View, this.slots[i] as View, this.field.size);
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
export function list<T extends object>(field: Field<T>, room: number): Field<Rows<T>> {
  return solid<Rows<T>>(1 + field.size * room, (store, at, stride) => {
    const rows = place<any>(Rows.prototype, store, at, stride);
    rows.field = field;
    rows.slots = Array.from({ length: room }, (_, i) => field.create!(store, at + (1 + i) * stride, stride * room));
    return rows;
  }, (slot, value) => { slot.clear(); for (const row of value) slot.push(row); }, (mem, at) => { mem[at] = 0; });
}

// A set number of things that are always there.
export function fixed<T>(field: Field<T>, count: number): Field<T[]> {
  return solid<T[]>(field.size * count, (store, at, stride) => {
    if (field.solid) return Array.from({ length: count }, (_, i) => field.create!(store, at + i * stride, stride * count));
    const proto = {} as Record<string, any>;
    field.define(proto, "value", 0);
    const { get, set } = Object.getOwnPropertyDescriptor(proto, "value")!;
    const values: T[] = [];
    for (let i = 0; i < count; i++) {
      const view = place<any>(proto, store, at + i * stride, stride * count);
      if (field.create) view.$value = field.create(store, view.$a, view.$n);
      Object.defineProperty(values, i, { get: get!.bind(view), set: set!.bind(view), enumerable: true, configurable: true });
    }
    return values;
  }, (slot, value) => value.forEach((v, i) => field.solid ? field.assign!(slot[i], v) : slot[i] = v),
  (mem, at, stride) => { for (let i = 0; i < count; i++) field.clear(mem, at + i * stride, stride * count); });
}

// A small set of whole numbers, such as the enemies one swing has struck.
export class Members implements Iterable<number> {
  declare $s: Store; declare $a: number; declare $n: number; declare private readonly room: number;
  get size() { return this.$s.mem[this.$a]; }
  *[Symbol.iterator]() { for (let i = 1; i <= this.size; i++) yield this.$s.mem[this.$a + i * this.$n]; }
  has(id: number) {
    for (let i = this.size; i > 0; i--) if (this.$s.mem[this.$a + i * this.$n] === id) return true;
    return false;
  }
  add(id: number) {
    if (this.has(id) || this.size === this.room) return this;
    this.$s.mem[this.$a + ++this.$s.mem[this.$a] * this.$n] = id;
    return this;
  }
  delete(id: number) {
    const all = [...this].filter(each => each !== id);
    this.clear();
    for (const each of all) this.add(each);
  }
  clear() { this.$s.mem[this.$a] = 0; }
}
export function members(room: number): Field<Members> {
  return solid<Members>(1 + room, (store, at, stride) => {
    const set = place<any>(Members.prototype, store, at, stride);
    set.room = room;
    return set;
  }, (slot, value) => { slot.clear(); for (const id of value) slot.add(id); }, (mem, at) => { mem[at] = 0; });
}

export const storeOf = (view: object) => (view as View).$s;
export const sizeOf = (type: { layout: Layout }) => type.layout.size;

// Two machines that ran the same inputs hold the same bits. Only the many
// ways to write "not a number" are folded together first.
const word = new Float64Array(1), halves = new Uint32Array(word.buffer);
export function hashState(mem: Float64Array) {
  let a = 0x811c9dc5, b = 0x9e3779b9;
  for (let i = 0; i < mem.length; i++) {
    const n = mem[i];
    if (n === n) word[0] = n;
    else { halves[0] = 0; halves[1] = 0x7ff80000; }
    a = Math.imul(a ^ halves[0], 0x01000193) ^ (b >>> 15);
    b = Math.imul(b ^ halves[1], 0x85ebca6b) ^ (a >>> 13);
  }
  return ((a ^ b) >>> 0);
}
