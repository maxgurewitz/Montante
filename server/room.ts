import { advance } from "../src/rules/advance";
import type { Game } from "../src/rules/ecs";
import { listen } from "../src/rules/effects";
import { idle, repeat, setInputs, settle, type Act, type Input } from "../src/rules/input";
import { begin, enlist, layRun, resume, takeCheckpoint } from "../src/rules/run";
import { arena, Clock, Run, type Seat } from "../src/rules/schema";
import type { Checkpoint } from "../src/checkpoint";
import { readInputs, writePlayed, writeState, type Bytes, type Counted } from "../src/wire";

// One game as the room server runs it. Every tick it takes the input of both
// players, plays the shared rules once and tells both what counted. Its
// state is the one that is right whenever a browser disagrees.
const hashEvery = 60;
// An act that came too late still happens a moment later, up to this many ticks.
const patience = 15;
// How far ahead of the room a browser may send its inputs.
const horizon = 120;

interface Line {
  // Inputs that came early, by tick.
  early: Map<number, Input>;
  last: Input;
  // Acts that missed their tick, and what the room itself has to say.
  late: Act[];
  word: Act[];
  // The newest tick this browser has sent.
  newest: number;
  // They only have the state so far, so spell out both inputs once.
  fresh: boolean;
  send?: (bytes: Bytes) => void;
}
const line = (): Line => ({ early: new Map(), last: idle(), late: [], word: [], newest: 0, fresh: true });

export class Match {
  private lines: [Line, Line] = [line(), line()];
  // The last good moment to save, if there has been one.
  save?: Checkpoint;
  onSave?: (save: Checkpoint | undefined) => void;

  // The slot has to be empty.
  constructor(readonly game: Game, seed: number, players: 1 | 2, save?: Checkpoint) {
    game.clear().enter();
    setInputs([]);
    layRun({ seed: save?.seed ?? seed, players: save ? 2 : players });
    if (save) resume(save);
    this.save = save;
  }
  private get tick() { return Clock.of(arena).tick; }
  get stage() { this.game.enter(); return Run.of(arena).stage; }

  // ---- Who is on the line
  connect(seat: Seat, send: (bytes: Bytes) => void) {
    const { word } = this.lines[seat];
    this.lines[seat] = { ...line(), word, send };
    this.tell(seat);
  }
  // Their fighter stays in the fight, safe, until they are back.
  away(seat: Seat, leaving = false) { this.lines[seat].send = undefined; this.lines[seat].word.push({ k: "away", leaving }); }
  back(seat: Seat) { this.lines[seat].word.push({ k: "back" }); }
  // Send one player the whole game.
  tell(seat: Seat) {
    this.game.enter();
    const { tick } = this, l = this.lines[seat];
    l.early.clear();
    l.newest = tick;
    l.fresh = true;
    l.send?.(writeState(this.game.save()));
  }
  // The second player walks into the clearing.
  join() {
    this.game.enter();
    setInputs([this.lines[0].last]);
    enlist();
    this.tell(0);
  }
  begin() { this.lines[0].word.push({ k: "begin" }); }
  // Both fell. Another run, on new ground.
  again(seed: number) {
    this.game.clear().enter();
    setInputs([]);
    layRun({ seed, players: 2 });
    begin();
    for (const l of this.lines) { l.last = idle(); l.late = []; l.word = []; }
    this.save = undefined;
    this.onSave?.(undefined);
    this.tell(0);
    this.tell(1);
  }

  hear(seat: Seat, bytes: Bytes) {
    const news = readInputs(bytes), l = this.lines[seat];
    if (!news) return;
    this.game.enter();
    const { tick } = this;
    for (const [i, input] of news.inputs.entries()) {
      const at = news.first + i;
      if (at > tick + horizon) break;
      l.newest = Math.max(l.newest, at);
      const acts = input.acts.filter(act => act.k !== "begin");
      if (at >= tick) l.early.set(at, acts.length === input.acts.length ? input : { ...input, acts });
      // Too late to count as it was. A gift is still taken, and a swing starts
      // a moment later, but an old press is forgotten.
      else l.late.push(...acts.filter(act => act.k === "take" || tick - at < patience));
    }
    if (l.late.length > 12) l.late.splice(0, l.late.length - 12);
  }

  // One tick for everyone.
  step() {
    this.game.enter();
    const { tick } = this;
    const counted: Counted[] = [], inputs = this.lines.map(l => {
      const sent = l.early.get(tick);
      l.early.delete(tick);
      const base = sent ?? repeat(l.last), extra = [...l.word, ...l.late];
      l.word = [];
      l.late = [];
      const input = extra.length ? settle({ ...base, acts: [...extra, ...base.acts] }) : base;
      counted.push(extra.length ? input : sent ? "sent" : "repeated");
      return l.last = input;
    });
    listen((name, [stage]) => {
      if (name !== "checkpoint") return;
      this.save = takeCheckpoint(stage as Checkpoint["stage"]);
      this.onSave?.(this.save);
    });
    advance(inputs);
    listen(undefined);
    const hash = tick % hashEvery === 0 ? this.game.hash() : undefined;
    for (const [seat, l] of this.lines.entries()) {
      // Your own input needn't come back to you. The partner's has to.
      const seats = counted.map((c, i) => l.fresh || (c === "sent" && i !== seat) ? inputs[i] : c) as [Counted, Counted];
      l.fresh = false;
      l.send?.(writePlayed({ tick, slack: l.newest - tick, seats, hash }));
    }
  }
}
