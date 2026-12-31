import { packs } from "virtual:models";

// The finished models (see baked.ts). Those of the game start on their way before
// the rest of it does, and the new looks once somebody wants to see them. Without
// a file, the game carves them itself.
const coming: Partial<Record<keyof typeof packs, Promise<Uint8Array | undefined>>> = {};
export function fetchModels(progress?: (done: number) => void, name: keyof typeof packs = "game") {
  const pack = packs[name];
  return coming[name] ??= pack ? download(pack.url, pack.size, progress).catch(() => undefined) : Promise.resolve(undefined);
}

const patience = 20_000;
async function download(from: string, size: number, progress?: (done: number) => void) {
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
