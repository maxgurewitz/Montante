import { addComponent, addEntity, commitRemovals, createRelation, createWorld, makeExclusive, Not, registerQuery, removeComponent,
  type Query, type World } from "bitecs";
import { clearLayout, copyState, layoutOf, rowView, type AnyStruct, type Cells, type Made, type Store } from "./columns";

// Every game is one slot: a fixed run of bytes that holds all there is to know
// about it. Many games sit back to back in a single block of memory.
//
//   block    | game 0            | game 1            | game 2            | ...
//   slot     | floats            | whole numbers     | bytes             |
//   columns  | x x x | y y y | hp hp hp | timer timer timer | ...
//
// Within a slot each component has a table, each field of it a column, and
// each entity that carries it a row. So one game is still a single copy, to
// roll back, to save or to send, while a server's games fill its memory
// without a gap.
//
// Which entity has which component is written in the slot too, one bit each.
// bitECS answers the questions, such as "every enemy that isn't reeling". It
// hears about each change, and catches up after a whole slot was copied.

export type Entity = number;
// Entities of one kind are numbered in a row, so a table that all of them have
// finds its row by subtraction, and the same entity has the same number on
// every machine. Zero is nobody.
export interface Span { readonly first: Entity; readonly size: number }
const spans: Span[] = [];
let entities = 0;
export function kind(size: number): Span {
  const span = { first: entities + 1, size };
  entities += size;
  if (entities > 255) throw new Error("An entity's number has to fit in a byte");
  spans.push(span);
  return span;
}
export const across = (from: Span, to: Span): Span => ({ first: from.first, size: to.first + to.size - from.first });
export const within = (span: Span, e: Entity) => e >= span.first && e < span.first + span.size;
export const nth = (span: Span, i: number): Entity => span.first + i;
export function* each(span: Span) { for (let i = 0; i < span.size; i++) yield span.first + i; }

const tables: Table<any>[] = [];
const links: Link[] = [];
let sealed: Plan | undefined;

// A component: the table of its rows, and who has one.
export class Table<T extends object> {
  private readonly bit: number;
  private readonly word: number;
  // A table that only a few of its span can use at once has fewer rows than
  // entities, and one byte per entity to say which row is whose.
  private readonly pooled: boolean;
  private readonly views: T[] = [];
  private at!: Cells;
  private rowsAt = 0;

  constructor(readonly name: string, private readonly shape: AnyStruct, readonly span: Span, readonly rows: number) {
    if (sealed) throw new Error(`${name} was declared after the first game was made`);
    this.bit = 1 << (tables.length & 31);
    this.word = tables.length >>> 5;
    this.pooled = rows < span.size;
    tables.push(this);
  }

  has(e: Entity) { return (now.i32[e * sealed!.words + this.word] & this.bit) !== 0; }
  // The row of an entity that is known to have this. Rows are permanent: a
  // reference to one stays good, and reads whichever game was entered.
  of(e: Entity): T {
    const r = this.pooled ? now.u8[this.rowsAt + e - this.span.first] - 1 : e - this.span.first;
    return this.views[r] ??= rowView(this.shape, now, this.at, r, this.rows) as T;
  }
  get(e: Entity): T | undefined { return this.has(e) ? this.of(e) : undefined; }

  // Starts from the defaults, even when the entity already had one. Nothing in
  // `start` may point at the row itself.
  add(e: Entity, start?: Partial<T>): T {
    if (!within(this.span, e)) throw new Error(`Entity ${e} can't have ${this.name}`);
    if (!this.has(e)) {
      if (this.pooled) this.claim(e);
      now.i32[e * sealed!.words + this.word] |= this.bit;
      game.told[e * sealed!.words + this.word] |= this.bit;
      addComponent(game.ecs, e, this);
    }
    const r = this.pooled ? now.u8[this.rowsAt + e - this.span.first] - 1 : e - this.span.first;
    const row = this.of(e);
    clearLayout(layoutOf(this.shape), now, { f: this.at.f + r, i: this.at.i + r, b: this.at.b + r }, this.rows);
    return start ? copyState(row, start as T) : row;
  }
  // The row to use, whether or not the entity had it before.
  ensure(e: Entity): T { return this.get(e) ?? this.add(e); }
  remove(e: Entity) {
    if (!this.has(e)) return;
    if (this.pooled) now.u8[this.rowsAt + e - this.span.first] = 0;
    now.i32[e * sealed!.words + this.word] &= ~this.bit;
    game.told[e * sealed!.words + this.word] &= ~this.bit;
    removeComponent(game.ecs, e, this);
  }
  // Is there a row left for one more?
  get free() { return !this.pooled || this.vacancy() > 0; }
  private vacancy() {
    for (let r = 1; r <= this.rows; r++) {
      let taken = false;
      for (let i = 0; i < this.span.size && !taken; i++) taken = now.u8[this.rowsAt + i] === r;
      if (!taken) return r;
    }
    return 0;
  }
  private claim(e: Entity) {
    const r = this.vacancy();
    if (!r) throw new Error(`No room for another ${this.name}`);
    now.u8[this.rowsAt + e - this.span.first] = r;
  }

  // Called once, when every component is known.
  place(plan: { f: number; i: number; b: number }) {
    const { size } = layoutOf(this.shape);
    if (this.pooled) { this.rowsAt = plan.b; plan.b += this.span.size; }
    this.at = { ...plan };
    plan.f += size.f * this.rows; plan.i += size.i * this.rows; plan.b += size.b * this.rows;
  }
  tell(ecs: World, e: Entity, has: boolean) { if (has) addComponent(ecs, e, this); else removeComponent(ecs, e, this); }
}
export function component<C extends AnyStruct>(name: string, shape: C, span: Span, rows = span.size): Table<Made<C>> {
  return new Table<Made<C>>(name, shape, span, Math.min(rows, span.size));
}

// A relation between two entities, such as a ring and the body it is part of.
export class Link {
  private readonly pair = createRelation(makeExclusive);
  private at = 0;
  constructor(readonly name: string, readonly span: Span) { links.push(this); }
  to(e: Entity): Entity { return within(this.span, e) ? now.u8[this.at + e - this.span.first] : 0; }
  set(e: Entity, whole: Entity) {
    const i = this.at + e - this.span.first, before = now.u8[i];
    if (before === whole) return;
    now.u8[i] = whole;
    game.linked[i] = whole;
    this.tell(game.ecs, e, before, whole);
  }
  clear(e: Entity) { if (within(this.span, e)) this.set(e, 0); }
  // Everything linked to this entity, lowest number first.
  from(whole: Entity): Entity[] { return game.select(this.pair(whole)); }
  place(plan: { b: number }) { this.at = plan.b; plan.b += this.span.size; }
  tell(ecs: World, e: Entity, before: Entity, after: Entity) {
    if (before) removeComponent(ecs, e, this.pair(before));
    if (after) addComponent(ecs, e, this.pair(after));
  }
  // The bytes of this column, for a game that has to catch up.
  get cells() { return { at: this.at, span: this.span }; }
}

// Who has all of these, and none of the ones in without(...)?
export const without = (...unwanted: Table<any>[]) => Not(...unwanted);
type Term = Table<any> | ReturnType<typeof without>;
let selections = 0;
export class Selection implements Iterable<Entity> {
  private readonly id = selections++;
  private readonly terms: Term[];
  constructor(...terms: Term[]) { this.terms = terms; }
  // Lowest number first, whatever order they were added in, so that every
  // machine takes them in the same order. It is a copy, so entities may come
  // and go while it is being read.
  list(): Entity[] { return game.answer(this.id, this.terms); }
  [Symbol.iterator]() { return this.list()[Symbol.iterator](); }
  get count() { return this.list().length; }
  get first(): Entity { return this.list()[0] ?? 0; }
}

interface Plan { readonly words: number; readonly serialsAt: number; readonly cursorsAt: number; readonly size: Cells; readonly bytes: number }
function seal(): Plan {
  if (sealed) return sealed;
  const words = Math.ceil(tables.length / 32), rows = entities + 1;
  // The first columns say who has what, when each entity came into the game,
  // and which number of each kind to hand out next.
  const plan = { f: 0, i: words * rows, b: 0 }, serialsAt = plan.i, cursorsAt = plan.b;
  plan.i += rows;
  plan.b += spans.length;
  for (const link of links) link.place(plan);
  for (const table of tables) table.place(plan);
  // Whole cache lines, so no two games share one.
  const bytes = Math.ceil((plan.f * 8 + plan.i * 4 + plan.b) / 64) * 64;
  return sealed = { words, serialsAt, cursorsAt, size: plan, bytes };
}

// The rows of whichever game is being played. Every view of a row reads here.
const now: Store = { f64: new Float64Array(), i32: new Int32Array(), u8: new Uint8Array() };
let game: Game;

export class Game {
  readonly ecs = createWorld();
  // What bitECS was last told, to compare with after a copy.
  readonly told: Int32Array;
  readonly linked: Uint8Array;
  readonly bytes: Uint8Array;
  private readonly store: Store;
  private readonly answers: (Query | undefined)[] = [];

  constructor(buffer = new ArrayBuffer(seal().bytes), at = 0) {
    const { size, bytes, words } = seal();
    this.bytes = new Uint8Array(buffer, at, bytes);
    this.store = { f64: new Float64Array(buffer, at, size.f), i32: new Int32Array(buffer, at + size.f * 8, size.i),
      u8: new Uint8Array(buffer, at + size.f * 8 + size.i * 4, size.b) };
    this.told = new Int32Array(words * (entities + 1));
    this.linked = new Uint8Array(size.b);
    // Every entity exists from the start. Having a component is what brings
    // one to life.
    for (let e = 1; e <= entities; e++) addEntity(this.ecs);
    this.catchUp();
  }

  // From here on every component reads and writes this game.
  enter() {
    game = this;
    now.f64 = this.store.f64; now.i32 = this.store.i32; now.u8 = this.store.u8;
    return this;
  }

  copy(from: Game) { return this.load(from.bytes); }
  save() { return this.bytes.slice(); }
  load(bytes: Uint8Array) {
    if (bytes.length !== this.bytes.length) throw new Error("This game was saved by another version");
    this.bytes.set(bytes);
    this.catchUp();
    return this;
  }
  clear() { this.bytes.fill(0); this.catchUp(); return this; }

  private catchUp() {
    const { words } = sealed!, { i32, u8 } = this.store;
    for (let k = words; k < this.told.length; k++) {
      let changed = i32[k] ^ this.told[k];
      if (!changed) continue;
      const e = Math.floor(k / words), first = k % words * 32;
      while (changed) {
        const bit = 31 - Math.clz32(changed);
        changed &= ~(1 << bit);
        tables[first + bit].tell(this.ecs, e, (i32[k] >>> bit & 1) === 1);
      }
      this.told[k] = i32[k];
    }
    for (const link of links) {
      const { at, span } = link.cells;
      for (let i = 0; i < span.size; i++) {
        if (u8[at + i] === this.linked[at + i]) continue;
        link.tell(this.ecs, span.first + i, this.linked[at + i], u8[at + i]);
        this.linked[at + i] = u8[at + i];
      }
    }
  }

  answer(id: number, terms: Term[]) { return this.read(this.answers[id] ??= registerQuery(this.ecs, terms)); }
  private readonly pairs = new Map<object, Query>();
  select(pair: object) {
    let known = this.pairs.get(pair);
    if (!known) this.pairs.set(pair, known = registerQuery(this.ecs, [pair]));
    return this.read(known);
  }
  private read(found: Query): Entity[] {
    commitRemovals(this.ecs);
    return Array.from(found.dense as ArrayLike<number>).sort((a, b) => a - b);
  }

  // Two machines that ran the same inputs hold the same bits. Only the many
  // ways to write "not a number" are folded together first.
  hash() {
    const { f64 } = this.store, words = new Uint32Array(this.bytes.buffer, this.bytes.byteOffset, this.bytes.length / 4);
    let a = 0x811c9dc5, b = 0x9e3779b9;
    for (let i = 0; i < words.length; i += 2) {
      let low = words[i], high = words[i + 1];
      if (i < f64.length * 2 && f64[i / 2] !== f64[i / 2]) { low = 0; high = 0x7ff80000; }
      a = Math.imul(a ^ low, 0x01000193) ^ (b >>> 15);
      b = Math.imul(b ^ high, 0x85ebca6b) ^ (a >>> 13);
    }
    return (a ^ b) >>> 0;
  }
}
export const playing = () => game;
export const slotBytes = () => seal().bytes;

// Memory for a set number of games, side by side.
export class Block {
  readonly games: readonly Game[];
  constructor(count: number) {
    const { bytes } = seal(), buffer = new ArrayBuffer(bytes * count);
    this.games = Array.from({ length: count }, (_, i) => new Game(buffer, i * bytes));
  }
}

const alive = (e: Entity) => {
  const { words } = sealed!;
  for (let k = 0; k < words; k++) if (now.i32[e * words + k]) return true;
  return false;
};
// The next free number of a kind, or nobody when all are taken. Numbers go
// round in turn, so one that just left isn't mistaken for the next arrival.
export function spawn(span: Span): Entity {
  const cursor = sealed!.cursorsAt + spans.indexOf(span), from = now.u8[cursor];
  for (let i = 0; i < span.size; i++) {
    const at = (from + i) % span.size, e = span.first + at;
    if (alive(e)) continue;
    now.u8[cursor] = (at + 1) % span.size;
    // Entity zero is nobody, so its serial number is free to count them all.
    now.i32[sealed!.serialsAt + e] = ++now.i32[sealed!.serialsAt];
    return e;
  }
  return 0;
}
// Numbers are used again, but no two arrivals in a game share a serial number.
export const serial = (e: Entity) => now.i32[sealed!.serialsAt + e];
// Takes away all its components, and whatever was part of it.
export function destroy(e: Entity) {
  for (const link of links) {
    for (const part of link.from(e)) destroy(part);
    link.clear(e);
  }
  for (const table of tables) table.remove(e);
}
