import type { GameSound } from "../gameSound";
import downpourURL from "./downpour.mp3?url";
import galeURL from "./gale.mp3?url";
import howlURL from "./howl.mp3?url";
import rainURL from "./rain.mp3?url";
import thunderURL from "./thunder.mp3?url";

// Rain, wind and thunder, cut from recordings by tools/bake_weather.py. The
// loops only run while they can be heard, and go through the same mixer as the
// birds. Each file has a little more than its loop, whose seconds are these.
const urls = { rain: rainURL, downpour: downpourURL, gale: galeURL, howl: howlURL } as const;
type Loop = keyof typeof urls;
const lead = .1, lasts = { rain: 18, downpour: 16, gale: 22, howl: 20 } as const;
const loops = Object.keys(urls) as Loop[], clap = 7;

export class WeatherSound {
  private readonly buffers = new Map<Loop | "thunder", AudioBuffer>();
  private readonly playing = new Map<Loop, { source: AudioBufferSourceNode; gain: GainNode }>();
  private readonly claps = new Set<AudioBufferSourceNode>();
  private asked = false;
  constructor(private readonly sound: GameSound) { sound.sky = this; }
  load() {
    if (this.asked) return;
    this.asked = true;
    for (const [name, url] of Object.entries({ ...urls, thunder: thunderURL }) as [Loop | "thunder", string][])
      this.sound.decode(url).then(buffer => { this.buffers.set(name, buffer); }, () => { /* It is only heard less. */ });
  }
  update({ rain, gale, snow }: Record<"rain" | "gale" | "snow", number>) {
    const blow = Math.max(0, gale), way = this.sound.ambience;
    if (!way) { this.hush(); return; }
    const levels: Record<Loop, number> = { rain: 1.5 * Math.min(1, 2.2 * rain) * (1 - .6 * rain), downpour: 1.7 * Math.max(0, rain - .3) / .7, gale: 1.5 * blow ** 1.3 * (1 - snow),
      // The wind that brings snow has a voice of its own. It is never strong, but always there.
      howl: 1.5 * blow ** .8 * snow };
    for (const name of loops) {
      const level = levels[name], on = this.playing.get(name), buffer = this.buffers.get(name);
      if (on) {
        if (level > .004) on.gain.gain.setTargetAtTime(level, on.gain.context.currentTime, .12);
        else this.end(name, .08);
      } else if (buffer && level > .004) {
        const source = way.context.createBufferSource(), gain = way.context.createGain();
        source.buffer = buffer;
        source.loop = true;
        source.loopStart = lead;
        source.loopEnd = lead + lasts[name];
        gain.gain.value = 0;
        gain.gain.setTargetAtTime(level, way.context.currentTime, .12);
        source.connect(gain).connect(way.out);
        source.onended = () => gain.disconnect();
        source.start(0, lead + Math.random() * lasts[name]);
        this.playing.set(name, { source, gain });
      }
    }
  }
  // From `far` 0, right overhead, to 1, beyond the hills. There are two of each.
  thunder(far: number) {
    const way = this.sound.ambience, buffer = this.buffers.get("thunder");
    if (!way || !buffer) return;
    const source = way.context.createBufferSource(), gain = way.context.createGain(), which = 2 * (far < .3 ? 0 : far < .7 ? 1 : 2) + Math.floor(2 * Math.random());
    source.buffer = buffer;
    source.playbackRate.value = .93 + .12 * Math.random();
    gain.gain.value = 2.1 - 1.1 * far;
    source.connect(gain).connect(way.out);
    source.onended = () => { gain.disconnect(); this.claps.delete(source); };
    source.start(0, clap * which, clap);
    this.claps.add(source);
  }
  private end(name: Loop, ease: number) {
    const { source, gain } = this.playing.get(name)!, now = gain.context.currentTime;
    gain.gain.cancelScheduledValues(now);
    gain.gain.setTargetAtTime(0, now, ease);
    source.stop(now + 6 * ease);
    this.playing.delete(name);
  }
  // A stopped game draws no more pictures, so nothing else would end these.
  hush() {
    for (const name of [...this.playing.keys()]) this.end(name, .035);
    for (const source of this.claps) source.stop();
    this.claps.clear();
  }
}
