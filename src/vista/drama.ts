import { MathUtils } from "three";
import type { Sky } from "../weather/course";

// One storm moves everything that is seen from the hill: the sea, the clouds,
// the light, the woods, the snow on the summits, and the meadow as well. All of
// it follows from one clock, so nothing has to go on while nobody looks. When the
// view comes up again, the storm is where it would have got to.
export const acts = [
  { name: "calm", label: "Calm", from: 0 },
  { name: "gathering", label: "Gathering", from: 62 },
  { name: "storm", label: "Storm", from: 112 },
  { name: "clearing", label: "Clearing", from: 176 },
] as const;
export type Act = typeof acts[number]["name"];
export const wholeDrama = 264;

type Line = readonly (readonly [second: number, value: number])[];
const lines = {
  // How hard it blows. Right before the storm the air stands still.
  wind: [[0, .22], [40, .16], [70, .34], [96, .62], [106, .30], [113, .30], [118, 1], [140, .82], [156, .98], [180, .60], [215, .40], [264, .22]],
  // How much of the sky is covered, and how dark it is.
  cover: [[0, .10], [55, .14], [84, .55], [110, .92], [122, 1], [166, .96], [184, .58], [212, .28], [264, .10]],
  rain: [[0, 0], [108, 0], [122, .85], [136, 1], [160, .92], [178, .30], [192, 0], [264, 0]],
  // The swell takes its time to rise, and longer to lie down.
  swell: [[0, .34], [56, .32], [90, .55], [122, .90], [150, 1], [182, .86], [222, .52], [264, .34]],
  // Where the heart of the storm stands, from right to left: over the open sea,
  // the bay, and then the range. By the time it has gone round, it has died.
  front: [[0, 1.55], [60, 1.35], [100, .80], [130, .30], [160, -.35], [190, -1.25], [225, -2.05], [263, -2.6], [264, 1.55]],
  strength: [[0, .0], [30, .25], [70, .70], [105, 1], [165, 1], [196, .72], [226, .30], [250, 0], [264, 0]],
  // One shaft of light comes out of the clouds and goes over the sea, the crag,
  // the woods and up the great mountain.
  beamAt: [[0, .95], [166, .95], [180, .62], [193, .22], [206, -.12], [222, -.34], [236, -.42], [263, -.5], [264, .95]],
  beamUp: [[0, -.06], [176, -.06], [193, -.01], [206, .03], [222, .20], [236, .26], [264, .26]],
  beam: [[0, 0], [168, 0], [176, .85], [186, 1], [224, 1], [240, 0], [264, 0]],
  bow: [[0, 0], [180, 0], [194, 1], [216, .85], [236, 0], [264, 0]],
  // Vapor stands over wet woods.
  steam: [[0, .25], [50, .10], [176, .10], [200, 1], [232, .8], [264, .25]],
} as const satisfies Record<string, Line>;
type Channel = keyof typeof lines;
// Lightning: when, which way, and how far away from 0 to 1.
const strikes = [[101, .95, .95], [109.5, .62, .8], [119, .42, .5], [127.4, .05, .35], [135.8, .36, .7], [143.2, -.22, .2], [151.5, -.5, .6], [160, -.15, .9], [171, -1.1, 1]] as const;
// Snow that comes down from the great face, and from the wall behind the fighter.
const slides = [[24, -.318, .285, .030, .15], [148.5, -1.37, .245, -.03, .13], [206, -.352, .262, -.030, .15]] as const;
export const slideLasts = 17;

const { lerp, smoothstep, clamp, euclideanModulo } = MathUtils;
function read(line: Line, at: number) {
  const next = line.findIndex(([second]) => second > at);
  if (next < 0) return line[line.length - 1][1];
  const [from, a] = line[next - 1], [to, b] = line[next];
  return lerp(a, b, smoothstep(at, from, to));
}
// How far the wind has carried the clouds since the beginning, second by second.
// They are in more of a hurry than real ones, for nobody looks up for long.
const carried = (() => {
  const sums = new Float64Array(wholeDrama + 1);
  for (let i = 0; i < wholeDrama; i++) sums[i + 1] = sums[i] + .9 + 1.25 * read(lines.wind, i + .5);
  return sums;
})();
export function carriedAt(seconds: number) {
  const rounds = Math.floor(seconds / wholeDrama), at = seconds - rounds * wholeDrama, i = Math.min(wholeDrama - 1, Math.floor(at));
  return rounds * carried[wholeDrama] + lerp(carried[i], carried[i + 1], at - i);
}

export interface Drama extends Record<Channel, number> {
  seconds: number; act: Act;
  // How wet the meadow is.
  wet: number;
  carried: number;
  flash: number; bolt: { az: number; light: number; seed: number };
  slide: { az: number; rise: number; drift: number; fall: number; part: number };
}
// The lightning and the snow on the slopes may have a clock of their own.
export function dramaAt(seconds: number, calm = false, strokes = seconds): Drama {
  const own = euclideanModulo(strokes, wholeDrama), at = euclideanModulo(seconds, wholeDrama), now = Object.fromEntries(Object.entries(lines).map(([name, line]) => [name, read(line, at)])) as Record<Channel, number>;
  let flash = 0, bolt = { az: 0, light: 0, seed: 0 };
  for (const [second, az, far] of strikes) {
    const since = own - second;
    if (since < 0 || since > 1.4) continue;
    // Twice within a quarter of a second and never more, or once and softly.
    const pulse = (from: number, rise: number, fall: number) => since < from ? 0 : (1 - Math.exp(-(since - from) / rise)) * Math.exp(-(since - from) / fall);
    const light = calm ? .4 * pulse(0, .2, .4) : Math.max(pulse(0, .012, .07), .8 * pulse(.19, .012, .24));
    flash = (1 - .62 * far) * light;
    bolt = { az, light, seed: second };
  }
  const slid = slides.find(([from]) => own >= from && own < from + slideLasts) ?? slides[0], [from, az, rise, drift, fall] = slid, part = (own - from) / slideLasts;
  const wet = Math.max(smoothstep(now.rain, .05, .6), at > 170 ? 1 - smoothstep(at, 205, 258) : 0);
  return { ...now, wet, seconds: at, act: [...acts].reverse().find(act => at >= act.from)!.name, carried: carriedAt(seconds), flash, bolt, slide: { az, rise, drift, fall, part: part >= 0 && part < 1 ? part : -1 } };
}
// How fast the air goes by, against a summer noon. It rests at night and wakes
// with the sun, and blows hardest in the afternoon. Autumn is the wildest.
const day: Line = [[0, .45], [5, .40], [7, .65], [10, .90], [12, 1], [15.5, 1.3], [18, .95], [20.5, .55], [24, .45]];
export const paceOf = (hour: number, spring: number, autumn: number, winter: number) =>
  read(day, euclideanModulo(hour, 24)) * lerp(1 + .2 * spring + .6 * autumn, 1.35, winter);
// A faster air is a stronger wind, though by less.
export const windAt = (wind: number, pace: number) => clamp(wind * Math.sqrt(pace), 0, 1);
// The seconds at which thunder is heard between two moments, and from how far.
export function thunderBetween(from: number, to: number) {
  const heard: number[] = [];
  if (to <= from || to - from > 2) return heard;
  for (const [second, , far] of strikes) {
    const at = second + .5 + 3.2 * far, next = at + wholeDrama * (1 + Math.floor((from - at) / wholeDrama));
    if (next > from && next <= to) heard.push(far);
  }
  return heard;
}
// What of it reaches the meadow, in the words of the game's own weather. It rains
// less here than out there, for the view should never be lost. No steam rises
// either: the veil that draws it knows no sky.
export function onMeadow({ wind, cover, rain, wet, seconds }: Drama, out: Sky) {
  out.gale = seconds > 104 && seconds < 117 ? -.8 * smoothstep(seconds, 104, 109) * (1 - smoothstep(seconds, 114.5, 116.5)) : clamp((wind - .24) / .76, 0, 1);
  out.gloom = .62 * smoothstep(cover, .2, 1);
  out.green = .45 * smoothstep(cover, .6, 1) * (1 - .6 * rain);
  out.rain = .72 * rain;
  out.wet = wet;
  out.haze = .22 * rain;
  out.leaves = .5 * smoothstep(wind, .55, .95);
  out.dust = seconds < 124 ? smoothstep(wind, .6, .95) * (1 - smoothstep(rain, 0, .3)) : 0;
  return out;
}

// ---- With a wave
// The storm breaks over a wave, and stays for as long as anybody is left to
// fight. Then it goes out over the bay, while one looks after it.
export interface Fight { fighting: boolean; quiet: number }
// Seconds into the wave, and how long it takes until the rain is at its heaviest.
export const breaksAfter = 10, breaksIn = 15;
const brewing = 62, height = 130, clears = 168, brightest = 196, over = wholeDrama;
// While it stays, the heart of it wanders between these, and its lightning goes
// round and round through the strokes from the first to the last.
const stays = { from: 126, to: 158 } as const, strokes = { from: 117, to: 168 } as const;
const channels = Object.keys(lines) as Channel[];

export class WaveStorm {
  private since = 0;
  private fought = true;
  // Where the story stands, and the clock of its lightning.
  private at = 0;
  private own = 0;
  private stayed = 0;
  private carried = 0;
  private now?: Drama;
  // The thunder that was heard in the latest step, by how far away it was.
  thunder: readonly number[] = [];
  step(dt: number, { fighting, quiet }: Fight, calm = false) {
    if (fighting !== this.fought) {
      this.fought = fighting;
      this.since = 0;
      // It clears from as far as it had come. What had hardly begun only goes back.
      if (!fighting && this.at > 0 && this.at < clears) this.at = this.fading();
    }
    this.since += dt;
    const before = this.own;
    if (fighting) this.brew(dt); else this.clear(dt, quiet);
    this.thunder = thunderBetween(before, this.own);
    const goal = dramaAt(this.at, calm, this.own), last = this.now;
    if (last) {
      const near = -Math.expm1(-1.6 * dt);
      for (const name of channels) goal[name] = last[name] + (goal[name] - last[name]) * near;
      // The ground takes longer to dry than the sky to clear. And there is no bow
      // unless it has rained.
      goal.wet = clamp(smoothstep(goal.rain, .05, .6), last.wet - dt / 40, last.wet + dt / 4);
      goal.bow = Math.min(goal.bow, 1.5 * goal.wet);
    }
    this.carried += dt * (.9 + 1.25 * goal.wind);
    goal.carried = this.carried;
    return this.now = goal;
  }
  private brew(dt: number) {
    const begun = this.since - breaksAfter;
    if (begun < 0) {
      // The last of the storm before is still on its way out.
      if (this.at) this.at = Math.min(over, this.at + 5 * dt);
      if (this.at === over) this.at = 0;
      this.own = this.at;
      this.stayed = 0;
    } else if (begun < breaksIn) this.own = this.at = lerp(brewing, height, begun / breaksIn);
    else {
      this.stayed += dt;
      this.at = lerp(stays.from, stays.to, .5 - .5 * Math.cos(this.stayed * .085 + .5));
      this.own += dt;
      if (this.own >= strokes.to) this.own = strokes.from;
    }
  }
  // Rain and wind leave before the camera is up. Then the light comes through, and
  // the bow stands over the bay until it goes down again.
  private clear(dt: number, quiet: number) {
    if (this.at) {
      const soon = this.since < 2.5, pace = soon ? 12 : Math.max(2.5, (230 - brightest) / Math.max(4, quiet - 4));
      this.at = Math.min(over, this.at + pace * dt);
      if (this.at === over) this.at = 0;
    }
    this.own = this.at;
  }
  // The moment of the clearing at which as much of the sky is covered as now.
  private fading() {
    const cover = this.now?.cover ?? 0;
    let at = clears;
    while (at < over - 10 && read(lines.cover, at) > cover) at++;
    return at;
  }
}
