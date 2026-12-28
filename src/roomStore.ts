import { readCheckpoint, type Checkpoint } from "./checkpoint";
import { slotBytes } from "./rules/ecs";
import type { Copy, Holding } from "./wire";

// What this browser keeps of a run for two, as the room keeps nothing: a recent
// copy of the whole game, and the last checkpoint. Whoever comes back to an
// empty room goes on from these.
const copyKey = "montante-room-copy", runKey = "montante-room-run";
// The rules that a copy was made by. Another edition can't read its bytes.
declare const __EDITION__: number | undefined;
export const edition = typeof __EDITION__ === "number" ? __EDITION__ : 0;

type KeptCopy = Holding & { room: string; edition: number; state: string };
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
    store(copyKey, { room, edition, ...about, state: toText(state) } satisfies KeptCopy);
    // Another run has begun. There is nothing to go back to in the last one.
    if ((load<KeptRun>(runKey, room)?.save.seed ?? about.seed) !== about.seed) localStorage.removeItem(runKey);
  },
  save(room: string, save: Checkpoint) { store(runKey, { room, save } satisfies KeptRun); },
  // The best there is to go on from in this room.
  best(room: string): Kept | undefined {
    const copy = load<KeptCopy>(copyKey, room), run = load<KeptRun>(runKey, room), save = run && readCheckpoint(JSON.stringify(run.save));
    if (copy?.edition === edition && !(save?.seed === copy.seed && save.played! > copy.progress)) {
      try {
        const state = fromText(copy.state);
        if (state.length === slotBytes()) return { holds: { seed: copy.seed, progress: copy.progress, begun: true }, state };
      } catch { /* Go on from the checkpoint. */ }
    }
    return save?.partner && { holds: { seed: save.seed, progress: save.played!, begun: true }, save };
  },
  forget() { try { localStorage.removeItem(copyKey); localStorage.removeItem(runKey); } catch { /* Optional storage. */ } },
};

function toText(bytes: Uint8Array) {
  let text = "";
  for (let i = 0; i < bytes.length; i += 8192) text += String.fromCharCode(...bytes.subarray(i, i + 8192));
  return btoa(text);
}
const fromText = (text: string) => Uint8Array.from(atob(text), c => c.charCodeAt(0));
