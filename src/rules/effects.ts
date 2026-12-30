import type { ArsenalCues } from "./arsenal";
import type { CentipedeCues } from "./centipede";
import type { ChimeraCues } from "./chimera";
import type { CyclopsCues } from "./cyclops";
import type { EnemyCues } from "./enemies";
import type { FighterCues } from "./fighter";
import type { GiftCues } from "./gifts";
import type { GrizzlyCues } from "./grizzly";
import type { HoundCues } from "./hounds";
import type { RunCues } from "./waves";
import type { WoodCues } from "./wood";

// What the rules want seen and heard. A cue never changes the game. The same
// tick may be played again after a wrong guess, so whoever shows a cue decides
// if it is new.
//
// Points and directions in a cue may be scratch values. Copy what you keep.
export interface Effects extends FighterCues, EnemyCues, ChimeraCues, CentipedeCues, CyclopsCues, GrizzlyCues, ArsenalCues, GiftCues, HoundCues, WoodCues, RunCues {}
export type CueName = keyof Effects;

let audience: ((name: CueName, args: unknown[]) => void) | undefined;
export function listen(to: typeof audience) { audience = to; }

const calls = new Map<PropertyKey, (...args: unknown[]) => void>();
export const fx = new Proxy({} as Effects, {
  get(_, name) {
    let call = calls.get(name);
    if (!call) calls.set(name, call = (...args) => { audience?.(name as CueName, args); });
    return call;
  },
});
