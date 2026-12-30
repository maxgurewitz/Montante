// The first-wave theme of each season, for the fixture that compares them. Only
// the development and QA builds load this. The game itself plays First Light.
import type { SeasonName } from "./season";
import dawn from "./ford/dawn.mp3?url";
import dumka from "./ford/year/dumka.mp3?url";
import ice from "./ford/year/ice.mp3?url";
import thaw from "./ford/year/thaw.mp3?url";
import periods from "./ford/periods.json";

// A theme begins again after `period` seconds, while its last notes still ring.
export const themes: Record<SeasonName, { title: string; url: string; period: number }> = {
  spring: { title: "The Thaw", url: thaw, period: 36.71 },
  summer: { title: "First Light", url: dawn, period: periods.dawn },
  autumn: { title: "Dumka", url: dumka, period: 41.09 },
  winter: { title: "Under Ice", url: ice, period: 38.18 },
};
const fade = .35;

export class SeasonMusic {
  playing?: SeasonName;
  loading = false;
  private context?: AudioContext;
  private output?: GainNode;
  private readonly buffers = new Map<SeasonName, Promise<AudioBuffer>>();
  private voices: { source: AudioBufferSourceNode; gain: GainNode }[] = [];
  // When the present round began, on the audio clock.
  private began = 0;
  private buffer?: AudioBuffer;
  // The next round is already set down.
  private next = false;

  // Must follow a click, or the browser keeps it silent.
  async play(name: SeasonName, at = 0) {
    const context = this.context ??= new AudioContext();
    if (!this.output) (this.output = context.createGain()).connect(context.destination);
    this.playing = name;
    this.loading = true;
    this.hush();
    void context.resume();
    let buffer: AudioBuffer;
    try { buffer = await this.load(name, context); }
    catch (error) {
      this.buffers.delete(name);
      if (this.playing === name) { this.playing = undefined; this.loading = false; }
      throw error;
    }
    // Something else was chosen meanwhile.
    if (this.playing !== name || !this.loading) return;
    this.loading = false;
    this.next = false;
    this.buffer = buffer;
    this.began = context.currentTime + .06 - at;
    this.voice(buffer, this.began + at, at, at ? .05 : 0);
  }
  stop() { this.playing = undefined; this.loading = false; this.hush(); }
  pause(on: boolean) { if (this.context) void (on ? this.context.suspend() : this.context.resume()); }
  get time() { return this.playing && !this.loading ? Math.max(0, this.context!.currentTime - this.began) : 0; }

  // Call this for every picture. The next round is set down a little ahead.
  update(volume: number) {
    const { context, playing } = this;
    if (!context || !playing) return;
    this.output!.gain.value = volume;
    if (this.loading) return;
    const { period } = themes[playing];
    if (this.next) {
      if (this.time < period) return;
      this.began += period;
      this.next = false;
    } else if (this.time >= period - 3) {
      this.next = true;
      // After a long stall the round starts late, not in the past.
      this.began = Math.max(this.began, context.currentTime - period);
      this.voice(this.buffer!, this.began + period);
    }
  }

  private load(name: SeasonName, context: AudioContext) {
    let buffer = this.buffers.get(name);
    if (!buffer) this.buffers.set(name, buffer = fetch(themes[name].url).then(answer => {
      if (!answer.ok) throw new Error(`Could not load ${themes[name].title}`);
      return answer.arrayBuffer();
    }).then(data => context.decodeAudioData(data)));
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
