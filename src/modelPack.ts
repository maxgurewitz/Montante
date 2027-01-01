import { packs, sizes } from "virtual:models";

// The finished models (see baked.ts), in several packs. A large one is cut into
// parts, since a host may refuse it (see tools/file_sizes.mjs). They start on
// their way before the rest of the game does. Without them, the game carves them itself.
let coming: Promise<Uint8Array[] | undefined> | undefined;
export function fetchModels(progress?: (done: number) => void) {
  const format = canUndo("brotli") ? "brotli" : "gzip", mine = packs[format];
  return coming ??= mine ? gather(mine, format, done => progress?.(done / sizes[format]!)).catch(() => undefined) : Promise.resolve(undefined);
}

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
  const part = async (from: string, i: number) => {
    const { ok, body } = await fetch(from, { signal });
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
    const fetched = packs.map(pack => Promise.all(pack.map(from => { const i = parts++; arrived[i] = 0; return part(from, i).catch(error => { if (signal.aborted) throw error; return part(from, i); }); })));
    // A file that breaks off does not unpack.
    return await Promise.all(fetched.map(async blobs => unpack(await blobs)));
  } finally { clearTimeout(timer); stop.abort(); }
}
