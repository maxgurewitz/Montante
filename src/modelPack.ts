import { packs } from "virtual:models";

// The finished models (see baked.ts), in several packs. A large one is cut into
// parts, since a host may refuse it (see tools/file_sizes.mjs). They start on
// their way before the rest of the game does. Without them, the game carves them itself.
//
// The bosses are a quarter of it all, and nobody meets one right away. So theirs
// come later, and the loading screen does not wait for them.
let coming: Promise<Uint8Array[] | undefined> | undefined;
export function fetchModels(progress?: (done: number) => void) {
  return coming ??= some(false, progress).catch(() => undefined);
}
let bosses: Promise<Uint8Array[] | undefined> | undefined;
export function fetchBosses() { return bosses ??= some(true); }
// Nothing was baked if there are none, as on a developer's machine.
export const baking = !!packs.gzip;

async function some(late: boolean, progress?: (done: number) => void) {
  const format = canUndo("brotli") ? "brotli" : "gzip";
  if (!packs[format]) return;
  const mine = Object.entries(packs[format]).filter(([name]) => late === isBoss(name)).map(([, pack]) => pack), all = mine.reduce((sum, { size }) => sum + size, 0);
  for (let wait = 5000;; wait *= 2) {
    try { return await gather(mine.map(({ parts }) => parts), format, done => progress?.(done / all)); } catch (error) {
      // There is time to try again for what nobody waits for.
      if (!late || wait > 80_000) throw error;
      await new Promise(done => setTimeout(done, wait));
    }
  }
}
const isBoss = (name: string) => ["chimera", "centipede", "cyclops", "grizzly"].includes(name);

type Format = "gzip" | "brotli";
// Safari and Firefox undo brotli, and Chrome does not yet.
export function canUndo(format: Format) {
  try { return !!new DecompressionStream(format as CompressionFormat); } catch { return false; }
}

const patience = 20_000;
// Fetches everything at once, joins the parts of each pack and unpacks it.
export async function gather(packs: readonly (readonly string[])[], format: Format, progress: (bytes: number) => void) {
  const stop = new AbortController(), { signal } = stop;
  let timer: ReturnType<typeof setTimeout> | undefined;
  // A slow connection is fine, one that has died is not.
  const alive = () => { clearTimeout(timer); timer = setTimeout(() => stop.abort(), patience); };
  const arrived: number[] = [];
  const part = async (from: string, i: number, cache: RequestCache = "default") => {
    const { ok, body } = await fetch(from, { signal, cache });
    if (!ok || !body) throw Error("A part of the models is not there.");
    arrived[i] = 0;
    const count = new TransformStream<Uint8Array<ArrayBuffer>, Uint8Array<ArrayBuffer>>({
      transform(bytes, on) {
        arrived[i] += bytes.byteLength;
        alive();
        progress(arrived.reduce((sum, x) => sum + x));
        on.enqueue(bytes);
      },
    });
    return new Response(body.pipeThrough(count)).blob();
  };
  const unpack = async (blobs: Blob[]) => new Uint8Array(await new Response(new Blob(blobs).stream().pipeThrough(new DecompressionStream(format as CompressionFormat))).arrayBuffer());
  let parts = 0;
  alive();
  try {
    // One part that is lost on the way is not worth carving everything.
    const fetched = packs.map(pack => Promise.all(pack.map(from => { const i = parts++; arrived[i] = 0; return part(from, i).catch(error => { if (signal.aborted) throw error; return part(from, i, "reload"); }); })));
    // A file that breaks off does not unpack.
    return await Promise.all(fetched.map(async blobs => unpack(await blobs)));
  } finally { clearTimeout(timer); stop.abort(); }
}
