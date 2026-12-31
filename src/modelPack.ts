import { size, url } from "virtual:models";

// The finished models, which come in one file (see baked.ts). It starts on its
// way before the rest of the game does. Without it, the game carves them itself.
let coming: Promise<Uint8Array | undefined> | undefined;
export function fetchModels(progress?: (done: number) => void) { return coming ??= url ? download(url, progress).catch(() => undefined) : Promise.resolve(undefined); }

const patience = 20_000;
async function download(from: string, progress?: (done: number) => void) {
  const stop = new AbortController();
  let done = 0, timer = setTimeout(() => stop.abort(), patience);
  try {
    const { ok, body } = await fetch(from, { signal: stop.signal });
    if (!ok || !body) throw Error("The models are not there.");
    const count = new TransformStream<BufferSource, BufferSource>({
      transform(part, on) {
        progress?.((done += part.byteLength) / size);
        // A slow connection is fine, one that has died is not.
        clearTimeout(timer);
        timer = setTimeout(() => stop.abort(), patience);
        on.enqueue(part);
      },
    });
    // A file that breaks off does not unpack.
    return new Uint8Array(await new Response(body.pipeThrough(count).pipeThrough(new DecompressionStream("gzip"))).arrayBuffer());
  } finally { clearTimeout(timer); }
}
