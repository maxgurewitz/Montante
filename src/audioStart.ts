import { readPreference } from "./preferences";

export function setAudioSession(type: "playback" | "auto") {
  // WebKit's default Web Audio route follows the iPhone's Ring/Silent switch.
  try {
    const session = (navigator as Navigator & {audioSession?: {type: string}}).audioSession;
    if (session && session.type !== type) session.type = type;
  } catch { /* Embedded browsers may restrict the session type. */ }
}

export function onAudioInput(listener: (event: Event) => void, signal?: AbortSignal) {
  for (const gesture of ["pointerdown", "touchend", "pointerup", "keydown", "click"]) {
    window.addEventListener(gesture, listener, { capture: true, passive: true, signal });
  }
}

// WebKit can require a source to start inside the gesture itself. Do not
// wait for a download, a renderer frame, or even the resume promise.
export function primeOutput(ctx: AudioContext, output: AudioNode) {
  const prime = ctx.createBufferSource();
  prime.buffer = ctx.createBuffer(1, 1, ctx.sampleRate);
  prime.connect(output);
  prime.onended = () => prime.disconnect();
  prime.start();
}

let warming: AudioContext | undefined;
let loading: AbortController | undefined;

// The first tap can arrive before the renderer and sound banks even load.
// Keep its context for the mixer, leaving the score clock stopped until the menu.
export function listenDuringLoad() {
  loading = new AbortController();
  onAudioInput(() => {
    if (document.hidden || warming?.state === "running") return;
    try { if (readPreference(localStorage, "muted") === "1") return; } catch { /* Optional storage. */ }
    try {
      setAudioSession("playback");
      warming ??= new AudioContext({ latencyHint: "interactive" });
      primeOutput(warming, warming.destination);
      if (warming.state !== "running") void warming.resume().catch(() => {});
    } catch { /* The mixer can retry on the title screen. */ }
  }, loading.signal);
}

export function takePlaybackContext() {
  loading?.abort();
  const ctx = warming ?? new AudioContext({ latencyHint: "interactive" });
  warming = undefined;
  return ctx;
}

export function finishLoadingAudio() {
  loading?.abort();
  loading = undefined;
  // A failed or backgrounded load may never have claimed the context.
  if (warming) {
    void warming.close().catch(() => {});
    warming = undefined;
    setAudioSession("auto");
  }
}
