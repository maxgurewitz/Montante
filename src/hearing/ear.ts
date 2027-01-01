import { rate, type FromEar, type HearingFiles, type ToEar } from "./words";

// Turns speech into words, on the player's own device. It is a worker, so that
// the game never waits for it, and it takes one processor core at most.

// The parts of Moonshine that are used here. Their own library brings a lot more.
interface Line { id: string; text: string; isComplete: boolean; startTime: number; duration: number }
type List<T> = readonly T[] | { size(): number; get(i: number): T; delete?(): void };
interface Stream { start(): void; stop(): void; addAudio(samples: Float32Array, rate: number, flags: number): void; transcribe(flags: number): { lines: List<Line> }; close(): void }
interface Engine {
  Transcriber: new (names: string[], files: Uint8Array[], kind: number, options: string[], values: string[]) => object;
  Stream: new (transcriber: object, flags: number) => Stream;
}
const tinyStreaming = 2;
// Names from the game that it would otherwise not expect.
const ourWords = "cyclops,hydra,minotaur,chimera,centipede,grizzly,macaque,jackal,hound,archer,gauntlets,amethyst,cloak,revive,heal";
const options = { keyterms: ourWords, return_audio_data: "false" };

const tell = (word: FromEar) => (self as unknown as { postMessage(word: FromEar): void }).postMessage(word);
const listOf = <T>(list: List<T>) => {
  if (!("size" in list)) return [...list];
  const all = Array.from({ length: list.size() }, (_, i) => list.get(i));
  list.delete?.();
  return all;
};

// The model stays in the browser once it is there. A newer one replaces it.
const shelf = "montante-hearing";
async function bring(files: HearingFiles) {
  const cache = await caches.open(shelf).catch(() => undefined);
  const needed = new Set(Object.values(files.model).flatMap(({ parts }) => parts.map(part => new URL(part, location.href).href)));
  for (const old of await cache?.keys() ?? []) if (!needed.has(old.url)) await cache!.delete(old);
  const all = Object.values(files.model).reduce((sum, { size }) => sum + size, 0);
  let got = 0;
  const load = async (url: string) => {
    const kept = await cache?.match(url), answer = kept ?? await fetch(url);
    if (!answer.ok) throw Error(`${url}: ${answer.status}`);
    const copy = kept ? undefined : answer.clone(), pieces: Uint8Array<ArrayBuffer>[] = [];
    // It can do without the shelf, if that is full.
    const put = copy && cache?.put(url, copy).catch(() => { /* Next time it is fetched again. */ });
    for (let reader = answer.body!.getReader(); ;) {
      const { done, value } = await reader.read();
      if (done) break;
      pieces.push(value);
      tell({ k: "fetching", part: (got += value.length) / all });
    }
    await put;
    return new Uint8Array(await new Blob(pieces).arrayBuffer());
  };
  return Promise.all(Object.entries(files.model).map(async ([name, { parts }]) => {
    const bytes = await Promise.all(parts.map(part => load(new URL(part, location.href).href)));
    return [name, bytes.length === 1 ? bytes[0] : new Uint8Array(await new Blob(bytes).arrayBuffer())] as const;
  }));
}

// A phone refuses memory that could grow to four gigabytes, as the engine would
// have it. It needs a quarter of one.
function roomFor() {
  for (const most of [8192, 6144]) try { return new WebAssembly.Memory({ initial: 1024, maximum: most, shared: true }); } catch { /* Less, then. */ }
  return undefined;
}

let transcriber: object, engine: Engine, stream: Stream;
async function load(files: HearingFiles) {
  if (!crossOriginIsolated) throw Error("This page may not share memory between threads.");
  // It starts a thread for every core there is. The game needs those.
  Object.defineProperty(navigator, "hardwareConcurrency", { value: 1, configurable: true });
  const began = performance.now(), script = new URL(files.engine, location.href).href, memory = roomFor();
  const [{ default: make }, model] = await Promise.all([import(/* @vite-ignore */ script), bring(files)]);
  const fetched = performance.now();
  engine = await make({ mainScriptUrlOrBlob: script, locateFile: () => new URL(files.wasm, location.href).href, printErr() {}, ...memory && { wasmMemory: memory } });
  transcriber = new engine.Transcriber(model.map(([name]) => name), model.map(([, bytes]) => bytes), tinyStreaming, Object.keys(options), Object.values(options));
  stream = new engine.Stream(transcriber, 0);
  stream.start();
  tell({ k: "ready", fetchMs: fetched - began, loadMs: performance.now() - fetched, memory: memory?.buffer.byteLength ?? 0 });
}

// Sound that has come since it last listened, in seconds, and how long that took.
// It listens twice a second. If it is slower than the talk, then less often.
let fresh = 0, last = 0, clock = 0;
let started = "", finished = new Set<string>();
function listen() {
  const began = performance.now(), lines = listOf(stream.transcribe(0).lines), ms = performance.now() - began;
  tell({ k: "listened", seconds: fresh, ms });
  fresh = 0;
  last = ms / 1000;
  for (const line of lines) {
    if (finished.has(line.id)) continue;
    if (!line.isComplete) {
      if (started !== line.id) tell({ k: "speaking" });
      started = line.id;
      continue;
    }
    finished.add(line.id);
    if (line.text.trim()) tell({ k: "heard", text: line.text.trim(), lateMs: (clock - line.startTime - line.duration) * 1000 + ms });
  }
  // It remembers all it has ever heard. Let it forget that in a quiet moment.
  const end = lines.at(-1);
  if (finished.size >= 8 && end?.isComplete && clock - end.startTime - end.duration > 2) {
    stream.stop();
    stream.start();
    finished = new Set();
    clock = 0;
  }
}
function hear(samples: Float32Array) {
  stream.addAudio(samples, rate, 0);
  fresh += samples.length / rate;
  clock += samples.length / rate;
  if (fresh >= Math.min(5, Math.max(.5, last))) listen();
}

// As if somebody had said it all, without waiting for the time that takes.
function measure(samples: Float32Array) {
  const trial = new engine.Stream(transcriber, 0), step = rate / 2;
  let ms = 0, worstMs = 0, lines: Line[] = [];
  trial.start();
  for (let at = 0; at < samples.length; at += step) {
    trial.addAudio(samples.subarray(at, at + step), rate, 0);
    const began = performance.now();
    lines = listOf(trial.transcribe(0).lines);
    const took = performance.now() - began;
    ms += took;
    worstMs = Math.max(worstMs, took);
  }
  trial.stop();
  trial.close();
  tell({ k: "measured", seconds: samples.length / rate, ms, worstMs, text: lines.map(({ text }) => text.trim()).join(" ") });
}

const failed = (error: unknown) => tell({ k: "failed", why: error instanceof Error ? error.message || error.name : String(error) });
addEventListener("message", ({ data }: MessageEvent<ToEar>) => {
  try {
    switch (data.k) {
      case "load": void load(data.files).catch(failed); break;
      case "sound": hear(data.samples); break;
      case "measure": measure(data.samples); break;
    }
  } catch (error) { failed(error); }
});
