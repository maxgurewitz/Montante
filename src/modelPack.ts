import { size, urls } from "virtual:models";

// The finished models (see baked.ts). They are one file that was cut into parts,
// since a host may refuse a large one (see tools/file_sizes.mjs). It starts on
// its way before the rest of the game does. Without it, the game carves them itself.
let coming: Promise<Uint8Array | undefined> | undefined;
export function fetchModels(progress?: (done: number) => void) {
  return coming ??= urls.length ? gather(urls, done => progress?.(done / size)).catch(() => undefined) : Promise.resolve(undefined);
}

const patience = 20_000;
// Fetches all parts at once, joins them in order and unpacks the whole.
export async function gather(parts: readonly string[], progress: (bytes: number) => void) {
  const stop = new AbortController(), { signal } = stop;
  let timer: ReturnType<typeof setTimeout> | undefined;
  // A slow connection is fine, one that has died is not.
  const alive = () => { clearTimeout(timer); timer = setTimeout(() => stop.abort(), patience); };
  const arrived = parts.map(() => 0);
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
  alive();
  try {
    // One part that is lost on the way is not worth carving everything.
    const blobs = await Promise.all(parts.map((from, i) => part(from, i).catch(error => { if (signal.aborted) throw error; return part(from, i); })));
    // A file that breaks off does not unpack.
    return new Uint8Array(await new Response(new Blob(blobs).stream().pipeThrough(new DecompressionStream("gzip"))).arrayBuffer());
  } finally { clearTimeout(timer); stop.abort(); }
}
