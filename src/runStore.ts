import { readCheckpoint, type Checkpoint } from "./checkpoint";
import { type GameCopy, readCopy, writeCopy } from "./gameCopy";
import type { SeasonName } from "./year";

// The runs that are played on this machine alone. Each is kept twice: the whole
// game as it was a moment ago, and the checkpoint before the fight, which a
// newer edition of the game can still read. Solo and shared runs are kept side
// by side.
const keys = { solo: "montante-run", pair: "montante-pair" };
export type RunKind = keyof typeof keys;
const copyKey = (kind: RunKind) => keys[kind] + "-now";

// The season is for the first picture of the next visit (see opening.ts).
type About = { seed: number; played: number; season?: SeasonName };
type KeptGame = GameCopy & About;
// A run to go on with: exactly as it was left, or else from its checkpoint.
export interface Waiting { readonly seed: number; readonly state?: Uint8Array; readonly save?: Checkpoint }

const read = (key: string) => { try { return localStorage.getItem(key); } catch { return null; } };
const write = (key: string, value: object) => { try { localStorage.setItem(key, JSON.stringify(value)); } catch { /* Optional storage. */ } };
const drop = (key: string) => { try { localStorage.removeItem(key); } catch { /* Optional storage. */ } };

export const runStore = {
  keep(kind: RunKind, bytes: Uint8Array, about: About) {
    write(copyKey(kind), { ...about, ...writeCopy(bytes) } satisfies KeptGame);
  },
  save(kind: RunKind, save: Checkpoint) { write(keys[kind], save); },
  best(kind: RunKind): Waiting | undefined {
    const found = readCheckpoint(read(keys[kind])), save = !!found?.partner === (kind === "pair") ? found : undefined;
    let copy: KeptGame | undefined;
    try { copy = JSON.parse(read(copyKey(kind)) ?? "null") ?? undefined; } catch { /* Go on from the checkpoint. */ }
    // The copy is the older one only if there was no room for the last.
    const state = copy && !(save?.seed === copy.seed && save.played! > copy.played) ? readCopy(copy) : undefined;
    return state ? { seed: copy!.seed, state, save } : save && { seed: save.seed, save };
  },
  // The copy can't be shown after all.
  spoil(kind: RunKind) { drop(copyKey(kind)); },
  forget(kind: RunKind) { drop(copyKey(kind)); drop(keys[kind]); },
};
