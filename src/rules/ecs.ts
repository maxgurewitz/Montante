import { addComponent, addEntity, commitRemovals, createRelation, createWorld, makeExclusive, Not, registerQuery, removeComponent,
  type Query } from "bitecs";
import type { ColumnOf, Field, Memory, ValueOf } from "./columns";

// An entity is a number. A component is a set of columns, and a system is a
// function that goes down them.
//
//   Health.left   | 3 | 2 | 0 | 4 |  one Float64Array
//   Health.on     | 1 | 1 | 0 | 1 |  who has it
//
// The columns of every component lie in one live block of memory. The game
// being played is in it. Any other game is a copy of that block: a plain run of
// bytes to roll back to, to save or to send.
//
// bitECS answers the questions, such as "every enemy that isn't reeling". It
// hears about each change, and catches up after a whole game was copied in.
export type Entity = number;
// Entities of one kind are numbered in a row, so its columns have no gaps, and
// the same entity has the same number on every machine. Zero is nobody.
export interface Span { readonly first: Entity; readonly size: number }
const mostEntities = 255, mostKinds = 32;
const world = createWorld();
const spans: Span[] = [];
let entities = 0;
export function kind(size: number): Span {
  const span = { first: entities + 1, size };
  entities += size;
  if (entities > mostEntities) throw new Error("An entity's number has to fit in a byte");
  if (spans.push(span) > mostKinds) throw new Error("Too many kinds of entity");
  // Every entity exists from the start. Having a component brings it to life.
  for (let i = 0; i < size; i++) addEntity(world);
  return span;
}
export const across = (from: Span, to: Span): Span => ({ first: from.first, size: to.first + to.size - from.first });
export const within = (span: Span, e: Entity) => e >= span.first && e < span.first + span.size;
export const nth = (span: Span, i: number): Entity => span.first + i;

// ---- The live block
// A column of entities 40 to 51 starts forty cells before its first number, so
// that a rule can index it with the entity itself. The margin in front of each
// lane keeps the earliest of them inside the array.
const margin = 8192;
class Lane {
  used = margin;
  constructor(readonly name: string, readonly bytes: number, readonly room: number, private readonly buffer = new ArrayBuffer((margin + room) * bytes)) {}
  take<A>(type: new (buffer: ArrayBuffer, at: number, length: number) => A, first: number, cells: number): A {
    const from = this.used;
    this.used += cells;
    if (first > from) throw new Error(`A ${this.name} column starts too far from its first entity`);
    if (this.used > margin + this.room) throw new Error(`No room for another ${this.name} column`);
    return new type(this.buffer, (from - first) * this.bytes, first + cells);
  }
  // Everything the components have asked for so far.
  get held() { return new Uint8Array(this.buffer, margin * this.bytes, (this.used - margin) * this.bytes); }
}
const measures = new Lane("measurement", 8, 24576), counts = new Lane("count", 4, 4096), small = new Lane("byte", 1, 8192),
  presence = new Lane("presence", 1, 4096);
const lanes = [measures, counts, small, presence];
const live: Memory = {
  f64: (first, cells) => measures.take(Float64Array, first, cells), i32: (first, cells) => counts.take(Int32Array, first, cells),
  u8: (first, cells) => small.take(Uint8Array, first, cells), i8: (first, cells) => small.take(Int8Array, first, cells),
};
// When each entity came into the game, and which number of each kind to hand
// out next. Entity zero is nobody, so its place counts all arrivals.
const serials = live.i32(0, mostEntities + 1), cursors = live.u8(0, mostKinds);

// ---- Components
export interface Membership<V> {
  readonly title: string;
  readonly span: Span;
  // 1 for every entity that has it.
  readonly on: Uint8Array;
  has(e: Entity): boolean;
  // Starts from the defaults, even when the entity already had one.
  add(e: Entity, start?: V): void;
  // The same, unless it is there already.
  ensure(e: Entity): void;
  remove(e: Entity): void;
}
export type Component<F extends Field> = ColumnOf<F> & Membership<ValueOf<F>>;
interface Known extends Membership<any> { readonly told: Uint8Array }
const components: Known[] = [], links: Link[] = [];
// Goes up with every change in who has what.
let changes = 0;

export function component<F extends Field>(title: string, field: F, span: Span): Component<F> {
  const columns = field.bind(live, span.first, span.size) as any;
  const on = presence.take(Uint8Array, span.first, span.size), told = new Uint8Array(span.first + span.size);
  const { first, size } = span, end = first + size;
  const membership: Known = { title, span, on, told,
    has: e => e >= first && e < end && on[e] === 1,
    add(e, start) {
      if (!within(span, e)) throw new Error(`Entity ${e} can't have ${title}`);
      field.clear(columns, e);
      if (start !== undefined) field.put(columns, e, start);
      if (on[e]) return;
      on[e] = told[e] = 1;
      changes++;
      addComponent(world, e, made);
    },
    ensure(e) { if (!membership.has(e)) membership.add(e); },
    remove(e) {
      if (!membership.has(e)) return;
      on[e] = told[e] = 0;
      changes++;
      removeComponent(world, e, made);
    },
  };
  for (const key of Object.keys(membership)) if (key in columns) throw new Error(`${title} can't have a column called ${key}`);
  const made = Object.assign(columns, membership);
  components.push(made);
  return made;
}

// A relation between two entities, such as a ring and the body it is part of.
export class Link {
  readonly to: Uint8Array;
  readonly told: Uint8Array;
  private readonly pair = createRelation(makeExclusive);
  private readonly parts = new Map<Entity, Selection>();
  constructor(readonly title: string, readonly span: Span) {
    this.to = live.u8(span.first, span.size);
    this.told = new Uint8Array(span.first + span.size);
    links.push(this);
  }
  set(e: Entity, whole: Entity) {
    if (this.to[e] === whole) return;
    this.to[e] = whole;
    this.tell(e);
  }
  // Everything linked to this entity, lowest number first.
  from(whole: Entity): readonly Entity[] {
    let parts = this.parts.get(whole);
    if (!parts) this.parts.set(whole, parts = new Selection(this.pair(whole) as unknown as Term));
    return parts.list();
  }
  tell(e: Entity) {
    const before = this.told[e], after = this.to[e];
    if (before) removeComponent(world, e, this.pair(before));
    if (after) addComponent(world, e, this.pair(after));
    this.told[e] = after;
    changes++;
  }
}

// ---- Questions
// Who has all of these, and none of the ones in without(...)?
type Asked = Pick<Membership<any>, "title" | "on">;
export const without = (...unwanted: Asked[]) => Not(...unwanted);
type Term = Asked | ReturnType<typeof without>;
export class Selection implements Iterable<Entity> {
  private readonly terms: Term[];
  private query?: Query;
  private asked = -1;
  private answer: readonly Entity[] = [];
  constructor(...terms: Term[]) { this.terms = terms; }
  // Lowest number first, whatever order they came in, so that every machine
  // takes them in the same order. The list stays as it is while entities come
  // and go. The next time anyone asks there is a new one.
  list(): readonly Entity[] {
    if (this.asked === changes) return this.answer;
    this.query ??= registerQuery(world, this.terms);
    commitRemovals(world);
    this.asked = changes;
    return this.answer = Array.from(this.query.dense as ArrayLike<number>).sort((a, b) => a - b);
  }
  [Symbol.iterator]() { return this.list()[Symbol.iterator](); }
  get count() { return this.list().length; }
  get first(): Entity { return this.list()[0] ?? 0; }
}

// ---- Games
export const slotBytes = () => Math.ceil(lanes.reduce((sum, { held }) => sum + held.length, 0) / 8) * 8;
let current: Game | undefined;

export class Game {
  private readonly kept: Uint8Array;
  constructor(buffer = new ArrayBuffer(slotBytes()), at = 0) { this.kept = new Uint8Array(buffer, at, slotBytes()); }

  // From here on the columns are this game's.
  enter() {
    if (current === this) return this;
    current?.put();
    current = this;
    this.take();
    return this;
  }
  // Every number of this game. Good until the next change.
  get bytes() {
    if (current === this) this.put();
    return this.kept;
  }
  copy(from: Game) { return this.load(from.bytes); }
  save() { return this.bytes.slice(); }
  load(bytes: Uint8Array) {
    if (bytes.length !== this.kept.length) throw new Error("This game was saved by another version");
    this.kept.set(bytes);
    if (current === this) this.take();
    return this;
  }
  clear() {
    this.kept.fill(0);
    if (current === this) this.take();
    return this;
  }

  private put() {
    let at = 0;
    for (const { held } of lanes) { this.kept.set(held, at); at += held.length; }
  }
  private take() {
    let at = 0;
    for (const { held } of lanes) { held.set(this.kept.subarray(at, at + held.length)); at += held.length; }
    for (const known of components) {
      const { on, told, span: { first, size } } = known;
      for (let e = first; e < first + size; e++) {
        if (on[e] === told[e]) continue;
        if (told[e] = on[e]) addComponent(world, e, known); else removeComponent(world, e, known);
        changes++;
      }
    }
    for (const link of links) {
      const { first, size } = link.span;
      for (let e = first; e < first + size; e++) if (link.to[e] !== link.told[e]) link.tell(e);
    }
  }

  // Two machines that ran the same inputs hold the same bits. Only the many
  // ways to write "not a number" are folded together first.
  hash() {
    const { bytes } = this, words = new Uint32Array(bytes.buffer, bytes.byteOffset, bytes.length / 4), measured = measures.held.length / 4;
    const numbers = new Float64Array(bytes.buffer, bytes.byteOffset, measured / 2);
    let a = 0x811c9dc5, b = 0x9e3779b9;
    for (let i = 0; i < words.length; i += 2) {
      let low = words[i], high = words[i + 1];
      if (i < measured && numbers[i / 2] !== numbers[i / 2]) { low = 0; high = 0x7ff80000; }
      a = Math.imul(a ^ low, 0x01000193) ^ (b >>> 15);
      b = Math.imul(b ^ high, 0x85ebca6b) ^ (a >>> 13);
    }
    return (a ^ b) >>> 0;
  }
}
export const playing = () => current!;

// Memory for a set number of games, side by side.
export class Block {
  readonly games: readonly Game[];
  constructor(count: number) {
    const buffer = new ArrayBuffer(slotBytes() * count);
    this.games = Array.from({ length: count }, (_, i) => new Game(buffer, i * slotBytes()));
  }
}

// ---- Coming and going
export const alive = (e: Entity) => components.some(({ on, span }) => within(span, e) && on[e] === 1);
// The next free number of a kind, or nobody when all are taken. Numbers go
// round in turn, so one that just left isn't mistaken for the next arrival.
export function spawn(span: Span): Entity {
  const cursor = spans.indexOf(span), from = cursors[cursor];
  for (let i = 0; i < span.size; i++) {
    const at = (from + i) % span.size, e = span.first + at;
    if (alive(e)) continue;
    cursors[cursor] = (at + 1) % span.size;
    serials[e] = ++serials[0];
    return e;
  }
  return 0;
}
// Numbers are used again, but no two arrivals in a game share a serial number.
export const serial = (e: Entity) => serials[e];
// Takes away all its components, and whatever was part of it.
export function destroy(e: Entity) {
  for (const link of links) {
    for (const part of link.from(e)) destroy(part);
    if (within(link.span, e)) link.set(e, 0);
  }
  for (const known of components) known.remove(e);
}
