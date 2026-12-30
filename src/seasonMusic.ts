// The four wave themes of each season and the themes of the bosses, for the
// fixtures that compare them. Only
// the development and QA builds load this. The game plays them through ford.ts.
import type { BossKind } from "./bestiary";
import type { SeasonName } from "./season";
import summer from "./ford/periods.json";
import others from "./ford/year/periods.json";
import dances from "./ford/bosses/periods.json";
import dressed from "./ford/trial/periods.json";
import voices from "./ford/sung/periods.json";

const urls = import.meta.glob<string>(["./ford/{dawn,pursuit,waltz,storm}.mp3", "./ford/battle.mp3", "./ford/year/*.mp3", "./ford/bosses/*.mp3", "./ford/trial/*.mp3", "./ford/sung/*.mp3"], { eager: true, query: "?url", import: "default" });
export interface Theme { title: string; url: string; period: number; dressed?: string; sung?: string; sungDressed?: string }
interface Next { theme: Theme; placed: boolean }
// Some have a second version, of the same length to the bar, with new instruments. Of those,
// some can have a choir, with the old instruments or the new. Others have a
// choir and only one set of instruments.
const fresh = (file: string) => ({
  dressed: file in dressed ? urls[`./ford/trial/${file}.mp3`] : undefined,
  ...file in voices && { sung: urls[`./ford/sung/${file}${file in dressed ? "-old" : ""}.mp3`], sungDressed: urls[`./ford/sung/${file}.mp3`] },
});
const theme = (title: string, file: string): Theme => file in others
  ? { title, url: urls[`./ford/year/${file}.mp3`], period: others[file as keyof typeof others], ...fresh(file) }
  : { title, url: urls[`./ford/${file}.mp3`], period: summer[file as keyof typeof summer] };
// In the order of the waves. A theme begins again after `period` seconds, while
// its last notes still ring.
export const themes: Record<SeasonName, readonly Theme[]> = {
  spring: [theme("The Thaw", "thaw"), theme("Leaping Dance", "skocna"), theme("Village Wedding", "wedding"), theme("The Flood", "flood")],
  summer: [theme("First Light", "dawn"), theme("The Pursuit", "pursuit"), theme("The Hollow Waltz", "waltz"), theme("The Storm", "storm")],
  autumn: [theme("Dumka", "dumka"), theme("The Hunt", "chase"), theme("Furiant", "furiant"), theme("Leaf Fall", "leaves")],
  winter: [theme("Under Ice", "ice"), theme("The Lone Sleigh", "sleigh"), theme("Ghost Mazurka", "mazurka"), theme("The Blizzard", "blizzard")],
};
// The Chimera keeps the battle of the main score. The others are on trial.
const dance = (title: string, file: keyof typeof dances): Theme => ({ title, url: urls[`./ford/bosses/${file}.mp3`], period: dances[file], ...fresh(file) });
export const bossThemes: Record<BossKind, Theme> = {
  chimera: theme("The Hollow Chimera", "battle"),
  centipede: dance("A Hundred Feet", "oberek"),
  cyclops: dance("One-Eyed Polonaise", "polonaise"),
  grizzly: dance("After You", "goral"),
};
class Missing extends Error {}
const fade = .35;

export class SeasonMusic {
  playing?: Theme;
  loading = false;
  // What to tell the listener when a theme won't load, until the next choice.
  trouble = "";
  // Whether to play the versions with new instruments, where there are any.
  dressed = true;
  // Whether the choir sings, where there is one.
  sung = true;
  // What follows the present round. A theme repeats unless this says otherwise.
  after = (theme: Theme) => theme;
  private context?: AudioContext;
  private output?: GainNode;
  private readonly buffers = new Map<string, Promise<AudioBuffer>>();
  private voices: { source: AudioBufferSourceNode; gain: GainNode }[] = [];
  // When the present round began, on the audio clock.
  private began = 0;
  // The next round, once it is being fetched and once it is set down.
  private next?: Next;

  // Must follow a click, or the browser keeps it silent.
  async play(theme: Theme, at = 0) {
    const context = this.context ??= new AudioContext();
    if (!this.output) (this.output = context.createGain()).connect(context.destination);
    this.playing = theme;
    this.loading = true;
    this.trouble = "";
    this.hush();
    void context.resume();
    let buffer: AudioBuffer;
    try { buffer = await this.load(theme); }
    catch (error) {
      console.warn(error);
      if (this.playing === theme) this.fail(error);
      return;
    }
    // Something else was chosen meanwhile.
    if (this.playing !== theme || !this.loading) return;
    this.loading = false;
    this.began = context.currentTime + .06 - at;
    this.voice(buffer, this.began + at, at, at ? .05 : 0);
  }
  // A new version of the page replaces the recordings of the old one.
  private fail(error: unknown) {
    this.stop();
    this.trouble = error instanceof Missing ? "Reload the page: the music has changed" : "Could not load the music";
  }
  stop() { this.trouble = ""; this.playing = undefined; this.loading = false; this.hush(); }
  pause(on: boolean) { if (this.context) void (on ? this.context.suspend() : this.context.resume()); }
  get time() { return this.playing && !this.loading ? Math.max(0, this.context!.currentTime - this.began) : 0; }

  // Call this for every picture. The next round is set down a little ahead.
  update(volume: number) {
    const { context, playing } = this;
    if (!context || !playing) return;
    this.output!.gain.value = volume;
    if (this.loading) return;
    const { period } = playing;
    if (this.next?.placed && this.time >= period) {
      this.began += period;
      this.playing = this.next.theme;
      this.next = undefined;
    } else if (!this.next && this.time >= period - 6) {
      const next: Next = this.next = { theme: this.after(playing), placed: false };
      this.load(next.theme).then(buffer => {
        // Stopped or moved elsewhere while it loaded.
        if (this.next !== next) return;
        // After a long stall the round starts late, not in the past.
        this.began = Math.max(this.began, context.currentTime - period);
        this.voice(buffer, this.began + period);
        next.placed = true;
      }).catch(error => {
        console.warn(error);
        if (this.next === next) this.fail(error);
      });
    }
  }

  private load(theme: Theme) {
    const url = this.sung && (this.dressed ? theme.sungDressed : theme.sung) || this.dressed && theme.dressed || theme.url;
    let buffer = this.buffers.get(url);
    if (!buffer) {
      this.buffers.set(url, buffer = fetch(url).then(answer => {
        if (answer.status === 404) throw new Missing(theme.title);
        if (!answer.ok) throw new Error(`Could not load ${theme.title}`);
        return answer.arrayBuffer();
      }).then(data => this.context!.decodeAudioData(data)));
      buffer.catch(() => this.buffers.delete(url));
      // A decoded theme takes some fifteen megabytes, too much for a phone to
      // keep them all. Two are enough to hand one over to the next.
      if (this.buffers.size > 2) this.buffers.delete(this.buffers.keys().next().value!);
    }
    return buffer;
  }
  private voice(buffer: AudioBuffer, when: number, offset = 0, attack = 0) {
    const source = this.context!.createBufferSource(), gain = this.context!.createGain(), voice = { source, gain };
    source.buffer = buffer;
    source.connect(gain).connect(this.output!);
    if (attack) { gain.gain.setValueAtTime(0, when); gain.gain.linearRampToValueAtTime(1, when + attack); }
    source.onended = () => { gain.disconnect(); this.voices = this.voices.filter(other => other !== voice); };
    source.start(when, offset);
    this.voices.push(voice);
  }
  private hush() {
    this.next = undefined;
    if (!this.context) return;
    const now = this.context.currentTime;
    for (const { source, gain } of this.voices) {
      gain.gain.cancelScheduledValues(now);
      gain.gain.setTargetAtTime(0, now, fade / 4);
      source.stop(now + fade);
    }
    this.voices = [];
  }
}
