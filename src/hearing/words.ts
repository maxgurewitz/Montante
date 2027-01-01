// What the page and the ear (ear.ts, a worker) say to each other.
export interface HearingFiles {
  readonly engine: string; readonly wasm: string; readonly wasmSize: number;
  // A large file is in parts, in order.
  readonly model: Readonly<Record<string, { readonly size: number; readonly parts: readonly string[] }>>;
}
// All sound here is one channel of this many samples a second.
export const rate = 16000;

export type ToEar =
  | { k: "load"; files: HearingFiles }
  | { k: "sound"; samples: Float32Array<ArrayBuffer> }
  // Hears a recording as fast as it can, to see how fast that is.
  | { k: "measure"; samples: Float32Array<ArrayBuffer> };

export type FromEar =
  | { k: "fetching"; part: number }
  | { k: "ready"; fetchMs: number; loadMs: number; memory: number }
  // Somebody has begun to speak, and then: what was said, and how long after
  // the last of it that was known.
  | { k: "speaking" }
  | { k: "heard"; text: string; lateMs: number }
  // How long it took to listen through so much sound.
  | { k: "listened"; seconds: number; ms: number }
  | { k: "measured"; seconds: number; ms: number; worstMs: number; text: string }
  | { k: "failed"; why: string };
