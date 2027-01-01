import { readPreference } from "../preferences";
import cues from "./pages.json";
import bank from "./pages.mp3?url";

// The book as it sounds: recordings of real ones, cut by tools/book/sounds.py.
// It is as loud as the player has set the game's own sounds.
type Cue = keyof typeof cues;
let context: AudioContext | undefined, out: AudioNode | undefined, last = -1;
// It is unpacked ahead, so that the first page can be heard as well.
const sound = fetch(bank).then(reply => reply.ok ? reply.arrayBuffer() : Promise.reject(Error(String(reply.status))))
  .then(all => new OfflineAudioContext(2, 1, 44100).decodeAudioData(all));
sound.catch(() => {});

function loudness() {
  try {
    if (readPreference(localStorage, "muted") === "1") return 0;
    const part = (name: string) => { const value = Number(readPreference(localStorage, "volume-" + name) ?? 100); return Number.isFinite(value) ? Math.min(100, Math.max(0, value)) / 100 : 1; };
    return part("game") * part("effects");
  } catch { return 1; }
}

// It comes down `lands` seconds from now, and moves from one side to the other.
export async function rustle(cue: Cue, lands = 0, from = 0, to = from) {
  const loud = loudness(), asked = performance.now();
  if (!loud) return;
  try {
    context ??= new AudioContext();
    if (!out) {
      // Two pages at once are not to be twice as loud.
      const even = context.createDynamicsCompressor();
      even.threshold.value = -14;
      even.ratio.value = 4;
      even.connect(context.destination);
      out = even;
    }
    if (context.state !== "running") void context.resume();
    const buffer = await sound;
    const late = (performance.now() - asked) / 1000;
    // Long after the page has turned there is no point.
    if (late > .5) return;
    const takes = cues[cue];
    let take = Math.floor(Math.random() * takes.length);
    if (takes.length > 1 && take === last) take = (take + 1) % takes.length;
    if (takes.length > 1) last = take;
    const [start, long, peak] = takes[take], rate = .95 + .1 * Math.random(), now = context.currentTime;
    const source = context.createBufferSource(), gain = context.createGain(), side = context.createStereoPanner();
    source.buffer = buffer;
    source.playbackRate.value = rate;
    gain.gain.value = loud * (.85 + .15 * Math.random());
    const wait = Math.max(0, lands - late - peak / rate);
    side.pan.setValueAtTime(from, now + wait);
    side.pan.linearRampToValueAtTime(to, now + wait + Math.max(.05, peak / rate));
    source.connect(gain).connect(side).connect(out);
    source.start(now + wait, start, long);
  } catch (error) { console.warn("The book makes no sound.", error); }
}
