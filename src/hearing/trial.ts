import { sampleRate, voiceFrom, type Delivery, type Takes } from "../babble.mjs";
import takesUrl from "../../tools/fairy_units/slt.json?url&no-inline";
import pcmUrl from "../../tools/fairy_units/slt.pcm?url&no-inline";
import voiceUrl from "./trial-voice.mp3?url&no-inline";
import { Microphone, type Echo } from "./microphone";
import { rate, type FromEar, type ToEar } from "./words";

// The page behind hearing.html: can a player's phone listen to them while it
// plays the game? It is only for finding that out.
const $ = <T extends HTMLElement = HTMLElement>(id: string) => document.getElementById(id) as T;
const button = (id: string) => $<HTMLButtonElement>(id);
const wait = (ms: number) => new Promise<void>(done => setTimeout(done, ms));

// ---- What came out of it
const report = new Map<string, string>();
function note(what: string, found: string) {
  report.set(what, found);
  $<HTMLTextAreaElement>("results").value = [...report].map(([name, text]) => `${name}: ${text}`).join("\n");
}
note("Device", navigator.userAgent);
note("Cores", String(navigator.hardwareConcurrency));
// A phone that runs out of memory closes the page without a word. The next page
// can say so.
const doing = (step: string) => { try { if (step) localStorage.setItem("montante-hearing-trial", step); else localStorage.removeItem("montante-hearing-trial"); } catch { /* Then not. */ } };
try {
  const step = localStorage.getItem("montante-hearing-trial");
  if (step) note("The page was closed or reloaded while it did this", step);
} catch { /* Then not. */ }
addEventListener("pagehide", () => doing(""));
button("copy").onclick = async () => {
  const text = $<HTMLTextAreaElement>("results");
  await navigator.clipboard.writeText(text.value).catch(() => { text.select(); document.execCommand("copy"); });
  button("copy").textContent = "Copied";
};
function trouble(where: string, error: unknown) {
  const why = error instanceof Error ? `${error.name}: ${error.message}` : String(error);
  note(where, "failed, " + why);
  return why;
}

// ---- Listening
const ear = new Worker(new URL("./ear.ts", import.meta.url), { type: "module" });
const tell = (word: ToEar) => ear.postMessage(word, "samples" in word ? [word.samples.buffer] : []);
const listeners = new Set<(word: FromEar) => void>();
ear.onmessage = ({ data }: MessageEvent<FromEar>) => { for (const listener of [...listeners]) listener(data); };
ear.onerror = error => { for (const listener of [...listeners]) listener({ k: "failed", why: error.message || "the worker did not start" }); };
const answer = <K extends FromEar["k"]>(k: K) => new Promise<Extract<FromEar, { k: K }>>((done, fail) => {
  const listener = (word: FromEar) => {
    if (word.k !== k && word.k !== "failed") return;
    listeners.delete(listener);
    if (word.k === k) done(word as Extract<FromEar, { k: K }>); else fail(Error((word as { why: string }).why));
  };
  listeners.add(listener);
});

// ---- Babbling
let out: AudioContext, say: (text: string, who: Delivery) => Promise<void>;
// On an iPhone, a page says what it does with sound. The game in its frame does
// so too, and would otherwise say that there is only playback.
const pages = () => [window, document.querySelector("iframe")?.contentWindow].filter(page => page != null);
function session(type: "playback" | "play-and-record") {
  for (const page of pages()) try {
    const sound = (page.navigator as Navigator & { audioSession?: { type: string } }).audioSession;
    if (sound) sound.type = type;
  } catch { /* It may be restricted. */ }
}
async function voice() {
  const [takes, pcm] = await Promise.all([fetch(takesUrl).then(r => r.json() as Promise<Takes>), fetch(pcmUrl).then(r => r.arrayBuffer())]);
  const render = voiceFrom(takes, new Uint8Array(pcm));
  say = async (text, who) => {
    if (!/\p{L}|\p{N}/u.test(text)) return;
    const line = render(text, who), buffer = out.createBuffer(1, line.length, sampleRate), source = out.createBufferSource();
    buffer.copyToChannel(Float32Array.from(line, v => v / 32768), 0);
    source.buffer = buffer;
    source.connect(out.destination);
    await new Promise<void>(done => { source.onended = () => done(); source.start(); });
  };
}

// ---- 1. Get ready
const seconds = (ms: number) => (ms / 1000).toFixed(1) + " s";
button("fetch").onclick = async () => {
  button("fetch").disabled = true;
  const bar = $<HTMLProgressElement>("part"), result = $("ready-result");
  bar.hidden = false;
  out = new AudioContext();
  void out.resume();
  const progress = (word: FromEar) => { if (word.k === "fetching") bar.value = word.part; };
  listeners.add(progress);
  try {
    doing("getting ready");
    if (!crossOriginIsolated) throw Error("the page is not isolated");
    result.textContent = "Fetching…";
    const { files } = await import("virtual:hearing"), ready = answer("ready");
    tell({ k: "load", files });
    const [{ fetchMs, loadMs, memory }] = await Promise.all([ready, voice()]);
    note("Ready", `fetched in ${seconds(fetchMs)}, started in ${seconds(loadMs)}, ${Math.round(memory / 1e6)} MB of memory`);
    result.textContent = "Measuring…";
    const clip = await new OfflineAudioContext(1, 1, rate).decodeAudioData(await (await fetch(voiceUrl)).arrayBuffer());
    const measured = answer("measured");
    tell({ k: "measure", samples: clip.getChannelData(0).slice() });
    const { seconds: long, ms, worstMs, text } = await measured, times = long * 1000 / ms;
    note("Speed alone", `${times.toFixed(1)} times as fast as speech, longest wait ${Math.round(worstMs)} ms`);
    note("Heard from the recording", text);
    result.textContent = `This device listens ${times.toFixed(1)} times as fast as people speak. ${times > 2 ? "That is enough." : "That is too slow to play beside."}`;
    result.className = times > 2 ? "found" : "trouble";
    for (const [section, id] of [["talk", "mic"], ["echo", "echo-start"], ["game-step", "play-start"]] as const) { $(section).classList.remove("waits"); button(id).disabled = false; }
  } catch (error) {
    result.textContent = "That did not work. " + trouble("Getting ready", error);
    result.className = "trouble";
    button("fetch").disabled = false;
  } finally { listeners.delete(progress); bar.hidden = true; doing(""); }
};

// ---- The microphone
type Mode = "off" | Echo;
let mic: Microphone | undefined, mode: Mode = "off";
async function listen(to: Mode) {
  mic?.close();
  mic = undefined;
  mode = to;
  session(to === "off" ? "playback" : "play-and-record");
  if (to === "off") return;
  mic = await Microphone.open(to, samples => tell({ k: "sound", samples }), () => { note("The microphone stopped by itself", to); mode = "off"; });
  const { sampleRate: hz, echoCancellation } = mic.settings ?? {};
  note(`Microphone with echo ${to}`, `${hz} Hz, cancelling ${echoCancellation}`);
}
// Says it back as a partner's device would. Meanwhile this one hears nothing.
async function sayBack(text: string, who: Delivery) {
  if (mic) mic.deaf = true;
  await say(text, who);
  await wait(250);
  if (mic) mic.deaf = false;
}
setInterval(() => { $<HTMLMeterElement>("level").value = Math.min(1, (mic?.level ?? 0) * 6); }, 80);

// What was said in each way of listening, and how the frames went with it.
const heard: { mode: Mode; text: string; lateMs: number }[] = [], effort = { seconds: 0, ms: 0, worstMs: 0 };
function toldWords() {
  for (const how of ["cancelled", "left in"] as const) {
    const mine = heard.filter(line => line.mode === how);
    if (mine.length) note(`Said with echo ${how}`, `${seconds(mine.reduce((sum, { lateMs }) => sum + lateMs, 0) / mine.length)} after speaking; ${mine.map(({ text }) => text).join(" / ")}`);
  }
}

// ---- 2. Say something
let talking: "here" | "in the game" | undefined, pending: HTMLLIElement | undefined;
listeners.add(word => {
  if (word.k === "failed" && talking) trouble("Listening", word.why);
  if (!talking) return;
  const game = talking === "in the game";
  if (word.k === "listened" && word.ms > 40) { effort.seconds += word.seconds; effort.ms += word.ms; effort.worstMs = Math.max(effort.worstMs, word.ms); }
  if (word.k === "speaking") {
    if (game) $("said").textContent = "…";
    else if (!pending) { pending = document.createElement("li"); pending.textContent = "…"; $("lines").append(pending); }
  }
  if (word.k !== "heard") return;
  heard.push({ mode, text: word.text, lateMs: word.lateMs });
  toldWords();
  if (game) $("said").textContent = word.text;
  else {
    const line = pending ?? $("lines").appendChild(document.createElement("li")), late = document.createElement("small");
    late.textContent = `  ${seconds(word.lateMs)}`;
    line.replaceChildren(word.text, late);
    pending = undefined;
    while ($("lines").children.length > 6) $("lines").firstElementChild!.remove();
  }
  void sayBack(word.text, heard.length % 2 ? "swordsman" : "partner");
});
button("mic").onclick = async () => {
  const on = mode === "off";
  button("mic").disabled = true;
  try {
    await listen(on ? "cancelled" : "off");
    talking = on ? "here" : undefined;
    pending?.remove();
    pending = undefined;
    button("mic").textContent = on ? "Turn the microphone off" : "Turn the microphone on";
  } catch (error) { mode = "off"; $("lines").textContent = "No microphone. " + trouble("Opening the microphone", error); }
  button("mic").disabled = false;
};
async function quiet() {
  await listen("off");
  talking = undefined;
  button("mic").textContent = "Turn the microphone on";
}

// ---- 3. Keep quiet
button("echo-start").onclick = async () => {
  const result = $("echo-result"), found: string[] = [];
  button("echo-start").disabled = true;
  await quiet();
  const wrong: string[] = [], listener = (word: FromEar) => { if (word.k === "heard") wrong.push(word.text); };
  listeners.add(listener);
  try {
    for (const how of ["cancelled", "left in"] as const) {
      result.textContent = `Babbling, echo ${how}…`;
      wrong.length = 0;
      await listen(how);
      await wait(1200);
      for (const text of ["Behind you, by the big oak!", "Wait for me, I'm nearly dead.", "Which gift are you taking?", "I'll take the left one. You take the archer!"]) { await say(text, "partner"); await wait(900); }
      await wait(1500);
      found.push(`echo ${how}: ${wrong.length ? `mistaken for words ${wrong.length} times (${wrong.join(" / ")})` : "nothing mistaken"}`);
    }
    note("Own babble", found.join("; "));
    result.textContent = "Done. " + found.join(". ") + ".";
  } catch (error) { result.textContent = "That did not work. " + trouble("Own babble", error); }
  listeners.delete(listener);
  await listen("off");
  button("echo-start").disabled = false;
};

// ---- 4. Play with it
const frames: Record<Mode, number[]> = { off: [], cancelled: [], "left in": [] };
function watchFrames(page: Window) {
  let last = 0;
  const tick = (now: number) => {
    const fighting = page.document.getElementById("game")?.dataset.mode === "playing";
    if (last && fighting) frames[mode].push(now - last);
    last = fighting ? now : 0;
    page.requestAnimationFrame(tick);
  };
  page.requestAnimationFrame(tick);
}
button("play-start").onclick = async () => {
  await quiet();
  doing("the game with the microphone");
  const game = document.createElement("iframe");
  game.src = "./?fixture=co-op";
  game.title = "Montante";
  game.allow = "autoplay; fullscreen";
  game.onload = () => {
    watchFrames(game.contentWindow!);
    // It pauses when its page loses the focus. Here that is only the buttons
    // above it, or the browser asking for the microphone.
    game.contentWindow!.addEventListener("blur", event => event.stopImmediatePropagation(), true);
  };
  $("play").append(game);
  $("play").hidden = false;
  talking = "in the game";
};
const choices = [...document.querySelectorAll<HTMLButtonElement>("[data-mic]")];
for (const choice of choices) choice.onclick = async () => {
  for (const other of choices) { other.disabled = true; other.setAttribute("aria-pressed", String(other === choice)); }
  try { await listen(choice.dataset.mic as Mode); $("said").textContent = mode === "off" ? "" : "Listening"; }
  catch (error) { $("said").textContent = "No microphone. " + trouble("Opening the microphone", error); }
  for (const other of choices) other.disabled = false;
};
button("play-end").onclick = async () => {
  await quiet();
  $("play").querySelector("iframe")?.remove();
  $("play").hidden = true;
  doing("");
  for (const [how, all] of Object.entries(frames)) {
    if (all.length < 30) continue;
    const sorted = [...all].sort((a, b) => a - b), at = (part: number) => Math.round(sorted[Math.floor(part * (sorted.length - 1))]);
    note(how === "off" ? "Game without the microphone" : `Game with echo ${how}`,
      `${Math.round(1000 * all.length / all.reduce((a, b) => a + b))} frames a second over ${seconds(all.reduce((a, b) => a + b))}, usually ${at(.5)} ms, one in twenty over ${at(.95)} ms, longest ${at(1)} ms`);
  }
  if (effort.ms) note("Speed while in use", `${(effort.seconds * 1000 / effort.ms).toFixed(1)} times as fast as speech, longest wait ${Math.round(effort.worstMs)} ms`);
  note("Did the game get quieter or duller with Mic A? With Mic B?", "(please write)");
  $("results").scrollIntoView({ behavior: "smooth" });
};
