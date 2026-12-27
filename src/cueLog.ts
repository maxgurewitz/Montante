import type { CueName } from "./rules/effects";

// Which sparks, sounds and wounds are on the screen already. A browser plays
// the same tick several times as better news arrives. Each cue is shown the
// first time, recognised after that, and taken back if it turns out that it
// never happened.
export type Undo = () => void;
export type Play = (name: CueName, args: readonly unknown[]) => Undo | void;

// Never guessed: these only count once the room has confirmed them.
const official: ReadonlySet<CueName> = new Set<CueName>(["wave", "bossFell", "checkpoint", "lost"]);
// The same event can move by a few ticks when a guess is corrected.
const drift = 8;

interface Shown { name: CueName; who: number; tick: number; confirmed: boolean; claimed: boolean; undo?: Undo }

export class CueLog {
  private shown: Shown[] = [];
  private waiting: { entry: Shown; name: CueName; args: readonly unknown[] }[] = [];
  constructor(private readonly play: Play) {}

  // Before each pass over ticks that have been played before.
  begin() { for (const entry of this.shown) entry.claimed = entry.confirmed; }

  // The guess was right, and will not be played again. Its cues are taken.
  resume() { for (const entry of this.shown) entry.claimed = true; }

  hear(tick: number, confirmed: boolean, name: CueName, args: readonly unknown[]) {
    if (!confirmed && official.has(name)) return;
    const who = typeof args[0] === "number" ? args[0] : 0;
    let known: Shown | undefined;
    for (const entry of this.shown) {
      if (entry.claimed || entry.name !== name || entry.who !== who || Math.abs(entry.tick - tick) > drift) continue;
      if (!known || Math.abs(entry.tick - tick) < Math.abs(known.tick - tick)) known = entry;
    }
    if (known) {
      known.claimed = true;
      known.confirmed = confirmed;
      known.tick = tick;
      return;
    }
    const entry: Shown = { name, who, tick, confirmed, claimed: true };
    this.shown.push(entry);
    this.waiting.push({ entry, name, args: args.map(keep) });
  }
  // Show what is new, once the newest tick has been posed.
  flush() {
    const fresh = this.waiting;
    this.waiting = [];
    for (const { entry, name, args } of fresh) entry.undo = this.play(name, args) ?? undefined;
  }
  // Everything before this tick is settled. Whatever nobody confirmed was a wrong guess.
  settle(before: number) {
    this.shown = this.shown.filter(entry => {
      if (entry.tick >= before - drift) return true;
      if (!entry.confirmed) entry.undo?.();
      return false;
    });
  }
  // A whole new state arrived. Nothing that was guessed can be compared with it.
  forget() { this.shown = []; this.waiting = []; }
}

// The rules reuse their vectors, so hold on to copies.
function keep(value: unknown): unknown {
  if (typeof value !== "object" || value === null) return value;
  if ("clone" in value && typeof value.clone === "function") return value.clone();
  if (Array.isArray(value)) return value.map(keep);
  const proto = Object.getPrototypeOf(value);
  if (proto !== Object.prototype && proto !== null) return value;
  return Object.fromEntries(Object.entries(value).map(([key, v]) => [key, keep(v)]));
}
