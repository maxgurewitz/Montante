import { Matrix4, Quaternion, Vector2, Vector3 } from "three";

// How numbers are laid out in memory.
//
// A schema names some fields, and each field becomes a column: one typed array
// with a cell for every row. Rows are entity numbers, so a rule reads and
// writes `Health.left[e]` and nothing stands between it and the number.
//
//   schema   | { left: num(), at: vec3(), arms: fixed(group({ palm: vec3() }), 2) }
//   columns  | left[e]    at.x[e]    arms.palm.x[e * 2 + side]
//
// Columns only hold data. What happens to it is up to the systems.
export interface Memory {
  f64(first: number, cells: number): Float64Array;
  i32(first: number, cells: number): Int32Array;
  u8(first: number, cells: number): Uint8Array;
  i8(first: number, cells: number): Int8Array;
}

// One kind of column. `per` is how many cells each entity has in it, more than
// one inside a fixed array or a list.
export interface Field<C = any, V = any> {
  bind(memory: Memory, first: number, rows: number): C;
  clear(column: C, i: number): void;
  put(column: C, i: number, value: V): void;
  // The value as a plain one. A vector is a window onto the row.
  get(column: C, i: number): V;
  copy(to: C, i: number, from: C, j: number): void;
}
export type Schema = Record<string, Field>;
export type ColumnOf<F> = F extends Field<infer C, any> ? C : never;
export type ValueOf<F> = F extends Field<any, infer V> ? V : never;
export type Columns<S extends Schema> = { readonly [K in keyof S]: ColumnOf<S[K]> };
export type Values<S extends Schema> = { readonly [K in keyof S]?: ValueOf<S[K]> };

interface Cells { [i: number]: number }
const cell = <C extends Cells>(lane: "f64" | "i32" | "u8" | "i8", initial: number, read = (n: number): unknown => n): Field<C, any> => ({
  bind: (memory, first, rows) => memory[lane](first, rows) as unknown as C,
  clear(column, i) { column[i] = initial; },
  put(column, i, value) { column[i] = Number(value); },
  get: (column, i) => read(column[i]),
  copy(to, i, from, j) { to[i] = from[j]; },
});
// A measurement.
export const num = (initial = 0): Field<Float64Array, number> => cell("f64", initial);
// A measurement that may be missing, which is not a number.
export const maybe = (): Field<Float64Array, number> => cell("f64", NaN, n => missing(n) ? undefined : n);
export const missing = (n: number) => n !== n;
// A count, or the state of a random sequence.
export const int = (initial = 0): Field<Int32Array, number> => cell("i32", initial);
// A whole number below 256. Zero stands for nobody when it is an entity.
export const tiny = (initial = 0): Field<Uint8Array, number> => cell("u8", initial);
export const entity = () => tiny();
// Yes is 1 and no is 0.
export const flag = (initial = false): Field<Uint8Array, boolean | number> => cell("u8", Number(initial), Boolean);
// A direction: -1, 0 or 1.
export const sign = (initial = 1): Field<Int8Array, number> => cell("i8", initial);
// Which foot, which slot. Minus one until something is chosen.
export const which = (): Field<Int8Array, number> => cell("i8", -1, n => n < 0 ? undefined : n);

// ---- Names
// One of a few names, kept by its place in the list.
export class NameColumn<N extends string, None = never> {
  constructor(readonly codes: Uint8Array, private readonly names: readonly (N | None)[]) {}
  of(i: number): N | None { return this.names[this.codes[i]]; }
  set(i: number, name: N | None) { this.codes[i] = this.names.indexOf(name); }
}
const naming = <N extends string, None>(names: readonly (N | None)[]): Field<NameColumn<N, None>, N | None> => ({
  bind: (m, first, rows) => new NameColumn<N, None>(m.u8(first, rows), names),
  clear(c, i) { c.codes[i] = 0; },
  put(c, i, name) { c.set(i, name); },
  get: (c, i) => c.of(i),
  copy(to, i, from, j) { to.codes[i] = from.codes[j]; },
});
// It is the first of them until something else is set.
export const name = <N extends string>(...names: readonly N[]) => naming<N, never>(names);
// It is none of them until something is set.
export const maybeName = <N extends string>(...names: readonly N[]) => naming<N, undefined>([undefined, ...names]);

// ---- Vectors
// Three columns, side by side: x x x y y y z z z. For the arithmetic that
// three.js does well, `at(i)` is a Vector3 that looks straight at row i. It is
// made once, and copying from it copies the numbers.
export class Vec2Column {
  private readonly windows: Vector2[] = [];
  constructor(readonly x: Float64Array, readonly y: Float64Array) {}
  at(i: number): Vector2 { return this.windows[i] ??= look(Window2.prototype, i, this.x, this.y); }
  each(e: number, count: number) { return Array.from({ length: count }, (_, k) => this.at(e * count + k)); }
}
export class Vec3Column {
  private readonly windows: Vector3[] = [];
  constructor(readonly x: Float64Array, readonly y: Float64Array, readonly z: Float64Array) {}
  at(i: number): Vector3 { return this.windows[i] ??= look(Window3.prototype, i, this.x, this.y, this.z); }
  // All of an entity's, for a column that has a set number of them each.
  each(e: number, count: number) { return Array.from({ length: count }, (_, k) => this.at(e * count + k)); }
}
export class QuatColumn {
  private readonly windows: Quaternion[] = [];
  constructor(readonly x: Float64Array, readonly y: Float64Array, readonly z: Float64Array, readonly w: Float64Array) {}
  at(i: number): Quaternion { return this.windows[i] ??= look(Window4.prototype, i, this.x, this.y, this.z, this.w); }
  each(e: number, count: number) { return Array.from({ length: count }, (_, k) => this.at(e * count + k)); }
}
interface Window { $i: number; $a: Float64Array; $b: Float64Array; $c: Float64Array; $d: Float64Array }
function look<T>(prototype: T, i: number, a: Float64Array, b: Float64Array, c = b, d = c): T {
  // Asked only once for each row, as the window is kept.
  if (!(i >= 0 && i < a.length)) throw new RangeError(`Row ${i} of ${a.length}`);
  const window = Object.create(prototype as object) as Window;
  window.$i = i; window.$a = a; window.$b = b; window.$c = c; window.$d = d;
  return window as T;
}
class Window2 extends Vector2 { override clone() { return new Vector2(this.x, this.y) as this; } }
class Window3 extends Vector3 { override clone() { return new Vector3(this.x, this.y, this.z) as this; } }
class Window4 extends Quaternion { override clone() { return new Quaternion(this.x, this.y, this.z, this.w) as this; } }
const cells = {
  a: { get(this: Window) { return this.$a[this.$i]; }, set(this: Window, v: number) { this.$a[this.$i] = v; }, configurable: true },
  b: { get(this: Window) { return this.$b[this.$i]; }, set(this: Window, v: number) { this.$b[this.$i] = v; }, configurable: true },
  c: { get(this: Window) { return this.$c[this.$i]; }, set(this: Window, v: number) { this.$c[this.$i] = v; }, configurable: true },
  d: { get(this: Window) { return this.$d[this.$i]; }, set(this: Window, v: number) { this.$d[this.$i] = v; }, configurable: true },
};
Object.defineProperties(Window2.prototype, { x: cells.a, y: cells.b });
Object.defineProperties(Window3.prototype, { x: cells.a, y: cells.b, z: cells.c });
Object.defineProperties(Window4.prototype, { _x: cells.a, _y: cells.b, _z: cells.c, _w: cells.d });
// The first vector three.js makes marks the prototype the rest rely on.
new Vector2(); new Vector3(); new Quaternion();

type Point2 = { readonly x: number; readonly y: number };
type Point3 = { readonly x: number; readonly y: number; readonly z: number };
type Turn = { readonly x: number; readonly y: number; readonly z: number; readonly w: number };
export const vec2 = (x = 0, y = 0): Field<Vec2Column, Point2> => ({
  bind: (m, first, rows) => new Vec2Column(m.f64(first, rows), m.f64(first, rows)),
  clear(c, i) { c.x[i] = x; c.y[i] = y; },
  put(c, i, v) { c.x[i] = v.x; c.y[i] = v.y; },
  get: (c, i) => c.at(i),
  copy(to, i, from, j) { to.x[i] = from.x[j]; to.y[i] = from.y[j]; },
});
export const vec3 = (x = 0, y = 0, z = 0): Field<Vec3Column, Point3> => ({
  bind: (m, first, rows) => new Vec3Column(m.f64(first, rows), m.f64(first, rows), m.f64(first, rows)),
  clear(c, i) { c.x[i] = x; c.y[i] = y; c.z[i] = z; },
  put(c, i, v) { c.x[i] = v.x; c.y[i] = v.y; c.z[i] = v.z; },
  get: (c, i) => c.at(i),
  copy(to, i, from, j) { to.x[i] = from.x[j]; to.y[i] = from.y[j]; to.z[i] = from.z[j]; },
});
export const quat = (): Field<QuatColumn, Turn> => ({
  bind: (m, first, rows) => new QuatColumn(m.f64(first, rows), m.f64(first, rows), m.f64(first, rows), m.f64(first, rows)),
  clear(c, i) { c.x[i] = c.y[i] = c.z[i] = 0; c.w[i] = 1; },
  put(c, i, v) { c.x[i] = v.x; c.y[i] = v.y; c.z[i] = v.z; c.w[i] = v.w; },
  get: (c, i) => c.at(i),
  copy(to, i, from, j) { to.x[i] = from.x[j]; to.y[i] = from.y[j]; to.z[i] = from.z[j]; to.w[i] = from.w[j]; },
});
// Sixteen numbers in a row, in the order three.js keeps them.
export class Mat4Column {
  private readonly windows: Matrix4[] = [];
  constructor(readonly cells: Float64Array) {}
  at(i: number): Matrix4 {
    if (this.windows[i]) return this.windows[i];
    if (!(i >= 0 && i * 16 < this.cells.length)) throw new RangeError(`Row ${i} of ${this.cells.length / 16}`);
    const window = new Matrix4();
    // three.js only ever reads and writes the elements by number.
    window.elements = this.cells.subarray(i * 16, i * 16 + 16) as unknown as Matrix4["elements"];
    return this.windows[i] = window;
  }
}
export const mat4 = (): Field<Mat4Column, Matrix4> => ({
  bind: (m, first, rows) => new Mat4Column(m.f64(first * 16, rows * 16)),
  clear(c, i) { for (let k = 0; k < 16; k++) c.cells[i * 16 + k] = k % 5 ? 0 : 1; },
  put(c, i, v) { for (let k = 0; k < 16; k++) c.cells[i * 16 + k] = v.elements[k]; },
  get: (c, i) => c.at(i),
  copy(to, i, from, j) { for (let k = 0; k < 16; k++) to.cells[i * 16 + k] = from.cells[j * 16 + k]; },
});

// ---- Fields within fields
// Every group of columns knows how its rows are cleared and copied.
const shapes = new WeakMap<object, Field>();
const shapeOf = (columns: object) => {
  const shape = shapes.get(columns);
  if (!shape) throw new Error("This is not a group of columns");
  return shape;
};
// Back to the defaults.
export function clearRow(columns: object, i: number) { shapeOf(columns).clear(columns, i); }
// The same row of another table with the same fields.
export function copyRow<C extends object>(to: C, i: number, from: C, j: number) { shapeOf(to).copy(to, i, from, j); }
// Only the fields that are given. Something optional goes away without any.
export function putRow<S extends Schema>(columns: Columns<S>, i: number, values: Values<S> | undefined) { shapeOf(columns).put(columns, i, values); }
// A row as a plain object, for whoever wants all of it at once. Something
// optional is undefined while it is off.
export function readRow<S extends Schema>(columns: Columns<S>, i: number): Values<S> { return shapeOf(columns).get(columns, i); }

export function group<S extends Schema>(schema: S): Field<Columns<S>, Values<S>> {
  const parts = Object.entries(schema);
  const field: Field = {
    bind(memory, first, rows) {
      const columns: Record<string, unknown> = {};
      for (const [name, part] of parts) columns[name] = part.bind(memory, first, rows);
      shapes.set(columns, field);
      return columns;
    },
    clear(columns, i) { for (const [name, part] of parts) part.clear(columns[name], i); },
    put(columns, i, values) {
      for (const [name, part] of parts) if (values[name] !== undefined) part.put(columns[name], i, values[name]);
    },
    get: (columns, i) => Object.fromEntries(parts.map(([name, part]) => [name, part.get(columns[name], i)])),
    copy(to, i, from, j) { for (const [name, part] of parts) part.copy(to[name], i, from[name], j); },
  };
  return field;
}

// Something inside a component that is sometimes there, and `on` says whether.
// Anything an entity itself may or may not have is a component instead.
export function optional<S extends Schema>(schema: S): Field<Columns<S> & { readonly on: Uint8Array }, Values<S> | undefined> {
  const { bind, clear, copy } = group({ ...schema, on: flag() }), { get } = group(schema);
  const field: Field = { bind(memory, first, rows) { const c = bind(memory, first, rows); shapes.set(c, field); return c; }, clear, copy,
    put(columns, i, values) {
      clear(columns, i);
      if (!values) return;
      columns.on[i] = 1;
      for (const [name, part] of Object.entries(schema)) if ((values as any)[name] !== undefined) part.put(columns[name], i, (values as any)[name]);
    },
    get: (columns, i) => columns.on[i] ? get(columns, i) : undefined };
  return field;
}

// A set number of them for each entity: cell `e * count + k`.
export function fixed<C, V>(field: Field<C, V>, count: number): Field<C, readonly V[]> {
  return {
    bind: (memory, first, rows) => field.bind(memory, first * count, rows * count),
    clear(column, i) { for (let k = 0; k < count; k++) field.clear(column, i * count + k); },
    put(column, i, values) { values.forEach((value, k) => field.put(column, i * count + k, value)); },
    get: (column, i) => Array.from({ length: count }, (_, k) => field.get(column, i * count + k)),
    copy(to, i, from, j) { for (let k = 0; k < count; k++) field.copy(to, i * count + k, from, j * count + k); },
  };
}

// Up to `room` of them, in order: the first `count[e]` cells from `e * room`.
export type List<S extends Schema> = Columns<S> & { readonly count: Uint8Array; readonly room: number };
export function list<S extends Schema>(schema: S, room: number): Field<List<S>, readonly Values<S>[]> {
  if (room > 255) throw new Error("A list can hold at most 255 things");
  const cells = fixed(group(schema), room), counts = tiny();
  const field: Field = {
    bind(memory, first, rows) {
      const columns = cells.bind(memory, first, rows);
      const all = Object.assign(Object.create(null), columns, { count: counts.bind(memory, first, rows), room });
      shapes.set(all, field);
      cellShapes.set(all, group(schema));
      return all;
    },
    clear(columns, i) { columns.count[i] = 0; },
    put(columns, i, values: readonly Values<S>[]) {
      columns.count[i] = 0;
      for (const value of values) push(columns, i, value);
    },
    get: (columns, i) => Array.from({ length: columns.count[i] }, (_, k) => group(schema).get(columns, i * room + k)),
    copy(to, i, from, j) {
      const cell = group(schema), n = to.count[i] = from.count[j];
      for (let k = 0; k < n; k++) cell.copy(to, i * room + k, from, j * room + k);
    },
  };
  return field;
}
const cellShapes = new WeakMap<object, Field>();
// Adds one with its defaults, and returns its cell. A full list drops its oldest.
export function push<S extends Schema>(columns: List<S>, i: number, values?: Values<S>): number {
  if (columns.count[i] === columns.room) drop(columns, i, 0);
  const at = i * columns.room + columns.count[i]++, shape = cellShapes.get(columns)!;
  shape.clear(columns, at);
  if (values) shape.put(columns, at, values);
  return at;
}
// Takes out the kth, and everything after it moves up.
export function drop<S extends Schema>(columns: List<S>, i: number, k: number) {
  const first = i * columns.room, last = first + --columns.count[i], shape = cellShapes.get(columns)!;
  for (let at = first + k; at < last; at++) shape.copy(columns, at, columns, at + 1);
}

// A small set of entities, such as those one swing has struck.
export class MembersColumn {
  constructor(readonly count: Uint8Array, readonly who: Uint8Array, readonly room: number) {}
  has(i: number, id: number) {
    for (let k = i * this.room, end = k + this.count[i]; k < end; k++) if (this.who[k] === id) return true;
    return false;
  }
  add(i: number, id: number) {
    if (this.count[i] < this.room && !this.has(i, id)) this.who[i * this.room + this.count[i]++] = id;
  }
  clear(i: number) { this.count[i] = 0; }
  // The kth of them, in the order they were added.
  nth(i: number, k: number) { return this.who[i * this.room + k]; }
  list(i: number): number[] { return Array.from(this.who.subarray(i * this.room, i * this.room + this.count[i])); }
}
export const members = (room: number): Field<MembersColumn, readonly number[]> => ({
  bind: (m, first, rows) => new MembersColumn(m.u8(first, rows), m.u8(first * room, rows * room), room),
  clear(c, i) { c.clear(i); },
  put(c, i, ids) { c.clear(i); for (const id of ids) c.add(i, id); },
  get: (c, i) => c.list(i),
  copy(to, i, from, j) {
    to.count[i] = from.count[j];
    for (let k = 0; k < room; k++) to.who[i * room + k] = from.who[j * room + k];
  },
});

// A set of names from a short list, one bit each.
export class NamesColumn<N extends string> {
  constructor(readonly bits: Int32Array, readonly names: readonly N[]) {}
  has(i: number, name: N) { return (this.bits[i] >>> this.names.indexOf(name) & 1) === 1; }
  add(i: number, name: N) { this.bits[i] |= 1 << this.names.indexOf(name); }
  delete(i: number, name: N) { this.bits[i] &= ~(1 << this.names.indexOf(name)); }
  list(i: number): N[] { return this.names.filter(name => this.has(i, name)); }
}
export function names<N extends string>(...all: readonly N[]): Field<NamesColumn<N>, readonly N[]> {
  if (all.length > 32) throw new Error("A set of names has room for 32");
  return {
    bind: (m, first, rows) => new NamesColumn(m.i32(first, rows), all),
    clear(c, i) { c.bits[i] = 0; },
    put(c, i, names) { c.bits[i] = 0; for (const name of names) c.add(i, name); },
    get: (c, i) => c.list(i),
    copy(to, i, from, j) { to.bits[i] = from.bits[j]; },
  };
}

// ---- Tables of their own
// Numbers that are worked out again every tick, or that never change. They
// aren't part of a game, so they are never saved or copied. Rows start at
// `first`, which lets a table be read by entity number too.
export function table<F extends Field>(field: F, rows: number, first = 0): ColumnOf<F> {
  const own: Memory = {
    f64: (from, cells) => new Float64Array(from + cells), i32: (from, cells) => new Int32Array(from + cells),
    u8: (from, cells) => new Uint8Array(from + cells), i8: (from, cells) => new Int8Array(from + cells),
  };
  const columns = field.bind(own, first, rows);
  for (let i = first; i < first + rows; i++) field.clear(columns, i);
  return columns as ColumnOf<F>;
}
