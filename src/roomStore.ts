import { readCheckpoint, type Checkpoint } from "./checkpoint";
import { type GameCopy, readCopy, writeCopy } from "./gameCopy";
import type { Copy, Holding } from "./wire";

// What this browser keeps of a run for two, as the room keeps nothing: a recent
// copy of the whole game, and the last checkpoint. Whoever comes back to an
// empty room goes on from these.
const copyKey = "montante-room-copy", runKey = "montante-room-run";

type KeptCopy = Holding & GameCopy & { room: string };
type KeptRun = { room: string; save: Checkpoint };
export type Kept = { holds: Holding; state: Copy["state"] } | { holds: Holding; save: Checkpoint };

const load = <T extends { room: string }>(key: string, room: string): T | undefined => {
  try {
    const kept = JSON.parse(localStorage.getItem(key) ?? "null") as T | null;
    return kept?.room === room ? kept : undefined;
  } catch { return undefined; }
};
const store = (key: string, value: object) => { try { localStorage.setItem(key, JSON.stringify(value)); } catch { /* Optional storage. */ } };

export const roomStore = {
  keep(room: string, { state }: Copy, about: Holding) {
    store(copyKey, { room, ...about, ...writeCopy(state) } satisfies KeptCopy);
    // Another run has begun. There is nothing to go back to in the last one.
    if ((load<KeptRun>(runKey, room)?.save.seed ?? about.seed) !== about.seed) localStorage.removeItem(runKey);
  },
  save(room: string, save: Checkpoint) { store(runKey, { room, save } satisfies KeptRun); },
  // The best there is to go on from in this room.
  best(room: string): Kept | undefined {
    const copy = load<KeptCopy>(copyKey, room), run = load<KeptRun>(runKey, room), save = run && readCheckpoint(JSON.stringify(run.save));
    const state = copy && !(save?.seed === copy.seed && save.played! > copy.progress) ? readCopy(copy) : undefined;
    if (state) return { holds: { seed: copy!.seed, progress: copy!.progress, begun: true }, state };
    return save?.partner && { holds: { seed: save.seed, progress: save.played!, begun: true }, save };
  },
  forget() { try { localStorage.removeItem(copyKey); localStorage.removeItem(runKey); } catch { /* Optional storage. */ } },
};
