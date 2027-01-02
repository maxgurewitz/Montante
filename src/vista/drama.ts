import { MathUtils } from "three";
import type { Sky } from "../weather/course";
import type { WeatherName } from "../forecast";
import type { SeasonName } from "../season";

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

// Each season tells a story of its own in these four acts, with the weather that
// it has in the game. Autumn has two: fog in the morning, and wind at other hours.
export type StoryName = WeatherName;
export const storyOf = (season: SeasonName, hour: number): StoryName =>
  season === "spring" ? "shower" : season === "winter" ? "squall" : season === "summer" ? "storm" : hour >= 5 && hour < 10.6 ? "fog" : "wind";
export const heights: Record<StoryName, string> = { shower: "Sun shower", storm: "Storm", fog: "Sea of fog", wind: "Wind", squall: "Snow squall" };

type Line = readonly (readonly [second: number, value: number])[];
const storm = {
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
  // A sea of fog that fills the valleys and the bay.
  sea: [[0, 0], [264, 0]],
  leaves: [[0, 0], [70, 0], [118, .5], [160, .5], [190, 0], [264, 0]],
  // Ice in the air, which draws a ring around the sun.
  glitter: [[0, 0], [264, 0]],
} as const satisfies Record<string, Line>;
type Channel = keyof typeof storm;
const { front, beamAt, beamUp, beam, sea, glitter } = storm, none: Line = [[0, 0], [264, 0]];
const stories: Record<StoryName, Record<Channel, Line>> = {
  storm,
  // It rains while the sun shines, out of a few white clouds. So there is a bow
  // all along, and the woods steam.
  shower: { front, beamAt, beamUp, sea, glitter, leaves: none,
    wind: [[0, .20], [60, .30], [118, .46], [160, .40], [200, .28], [264, .20]],
    cover: [[0, .12], [70, .26], [118, .46], [160, .42], [196, .22], [264, .12]],
    rain: [[0, 0], [106, 0], [124, .62], [160, .58], [186, .12], [198, 0], [264, 0]],
    swell: [[0, .30], [118, .48], [170, .46], [264, .30]],
    strength: [[0, 0], [30, .15], [84, .42], [124, .62], [166, .55], [204, .25], [240, 0], [264, 0]],
    beam: [[0, 0], [168, 0], [176, .6], [186, .9], [224, .9], [240, 0], [264, 0]],
    bow: [[0, 0], [110, 0], [124, .85], [176, .85], [194, 1], [216, .9], [236, 0], [264, 0]],
    steam: [[0, .35], [60, .25], [120, .45], [190, 1], [232, .9], [264, .35]] },
  // The air stands still, and the land sinks into a white sea. Only the heights
  // look out of it, until the sun takes it away.
  fog: { front, beamAt, beamUp, beam, glitter, leaves: none, rain: none, bow: none, strength: none, steam: none,
    wind: [[0, .10], [100, .04], [170, .05], [264, .10]],
    cover: [[0, .06], [120, .14], [170, .10], [264, .06]],
    swell: [[0, .16], [120, .08], [170, .08], [264, .16]],
    sea: [[0, .34], [30, .42], [64, .70], [112, 1], [168, 1], [196, .78], [226, .45], [264, .34]] },
  // No rain at all. The clouds race, the sea is at its highest, and snow flies off
  // all the summits.
  wind: { front, beamAt, beamUp, beam, sea, glitter, rain: none, bow: none, strength: none, steam: none,
    wind: [[0, .34], [62, .52], [100, .78], [118, 1], [131, .74], [144, 1], [160, .88], [190, .58], [230, .40], [264, .34]],
    cover: [[0, .16], [70, .30], [118, .50], [166, .44], [200, .26], [264, .16]],
    swell: [[0, .44], [60, .55], [118, .95], [150, 1], [180, .88], [222, .58], [264, .44]],
    leaves: [[0, .10], [62, .35], [112, 1], [166, .9], [200, .3], [264, .10]] },
  // Snow comes in white curtains. Behind them the air is full of ice and light.
  squall: { front, beamAt, beamUp, beam, sea, leaves: none, bow: none, steam: none,
    wind: [[0, .18], [70, .34], [104, .46], [120, .74], [150, .66], [178, .34], [200, .16], [264, .18]],
    cover: [[0, .10], [60, .22], [100, .80], [122, .98], [166, .92], [186, .46], [212, .16], [264, .10]],
    rain: [[0, 0], [102, 0], [120, .9], [136, 1], [162, .92], [184, .22], [198, 0], [264, 0]],
    swell: [[0, .22], [118, .50], [160, .52], [264, .22]],
    strength: [[0, 0], [30, .2], [70, .6], [110, 1], [165, 1], [196, .55], [226, .15], [245, 0], [264, 0]],
    glitter: [[0, .35], [60, .2], [100, 0], [178, 0], [198, 1], [236, 1], [264, .35]] },
};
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
const ways = new Map<StoryName, Float64Array>();
function wayOf(story: StoryName) {
  let sums = ways.get(story);
  if (sums) return sums;
  ways.set(story, sums = new Float64Array(wholeDrama + 1));
  for (let i = 0; i < wholeDrama; i++) sums[i + 1] = sums[i] + .9 + 1.25 * read(stories[story].wind, i + .5);
  return sums;
}
export function carriedAt(seconds: number, story: StoryName = "storm") {
  const carried = wayOf(story), rounds = Math.floor(seconds / wholeDrama), at = seconds - rounds * wholeDrama, i = Math.min(wholeDrama - 1, Math.floor(at));
  return rounds * carried[wholeDrama] + lerp(carried[i], carried[i + 1], at - i);
}

export interface Drama extends Record<Channel, number> {
  seconds: number; act: Act; story: StoryName;
  // How wet the meadow is.
  wet: number;
  carried: number;
  flash: number; bolt: { az: number; light: number; seed: number };
  slide: { az: number; rise: number; drift: number; fall: number; part: number };
}
// The lightning and the snow on the slopes may have a clock of their own.
export function dramaAt(seconds: number, calm = false, strokes = seconds, story: StoryName = "storm"): Drama {
  const own = euclideanModulo(strokes, wholeDrama), at = euclideanModulo(seconds, wholeDrama), now = Object.fromEntries(Object.entries(stories[story]).map(([name, line]) => [name, read(line, at)])) as Record<Channel, number>;
  let flash = 0, bolt = { az: 0, light: 0, seed: 0 };
  if (story === "storm") for (const [second, az, far] of strikes) {
    const since = own - second;
    if (since < 0 || since > 1.4) continue;
    // Twice within a quarter of a second and never more, or once and softly.
    const pulse = (from: number, rise: number, fall: number) => since < from ? 0 : (1 - Math.exp(-(since - from) / rise)) * Math.exp(-(since - from) / fall);
    const light = calm ? .4 * pulse(0, .2, .4) : Math.max(pulse(0, .012, .07), .8 * pulse(.19, .012, .24));
    flash = (1 - .62 * far) * light;
    bolt = { az, light, seed: second };
  }
  const slid = slides.find(([from]) => own >= from && own < from + slideLasts) ?? slides[0], [from, az, rise, drift, fall] = slid, part = (own - from) / slideLasts;
  // Snow wets nothing, and fog a little.
  const wet = story === "squall" ? 0 : story === "fog" ? .34 * now.sea : Math.max(smoothstep(now.rain, .05, .6), story === "wind" ? 0 : smoothstep(at, 130, 170) * (1 - smoothstep(at, 205, 258)));
  return { ...now, wet, story, seconds: at, act: [...acts].reverse().find(act => at >= act.from)!.name, carried: carriedAt(seconds, story), flash, bolt, slide: { az, rise, drift, fall, part: part >= 0 && part < 1 ? part : -1 } };
}
// How fast the air goes by, against a summer noon. It rests at night and wakes
// with the sun, and blows hardest in the afternoon. Autumn is the wildest.
const day: Line = [[0, .45], [5, .40], [7, .65], [10, .90], [12, 1], [15.5, 1.3], [18, .95], [20.5, .55], [24, .45]];
export const paceOf = (hour: number, spring: number, autumn: number, winter: number) =>
  read(day, euclideanModulo(hour, 24)) * lerp(1 + .2 * spring + .6 * autumn, 1.35, winter);
// A faster air is a stronger wind, though by less.
export const windAt = (wind: number, pace: number) => clamp(wind * Math.sqrt(pace), 0, 1);
// The seconds at which thunder is heard between two moments, and from how far.
export function thunderBetween(from: number, to: number, story: StoryName = "storm") {
  const heard: number[] = [];
  if (story !== "storm" || to <= from || to - from > 2) return heard;
  for (const [second, , far] of strikes) {
    const at = second + .5 + 3.2 * far, next = at + wholeDrama * (1 + Math.floor((from - at) / wholeDrama));
    if (next > from && next <= to) heard.push(far);
  }
  return heard;
}
// What of it reaches the meadow, in the words of the game's own weather. It rains
// less here than out there, for the view should never be lost. No steam rises
// either: the veil that draws it knows no sky.
// `seen` is how much of the far land is in the picture. For the same reason the
// fog and the snow are thick only while nobody looks out.
export function onMeadow({ wind, cover, rain, wet, seconds, story, sea, leaves, glitter }: Drama, out: Sky, seen = 1) {
  const near = 1 - smoothstep(seen, 0, .3);
  out.wet = wet;
  out.leaves = leaves;
  out.mist = out.snow = out.powder = out.glitter = out.whirl = out.dust = out.green = 0;
  if (story === "fog") {
    const thick = smoothstep(sea, .5, 1);
    out.gale = -.6 * thick;
    out.gloom = .22 * thick;
    out.mist = thick * lerp(.12, .95, near);
    out.haze = .28 * thick * near;
    out.rain = 0;
    return out;
  }
  if (story === "squall") {
    out.gale = .62 * clamp((wind - .18) / .56, 0, 1);
    out.gloom = .5 * smoothstep(cover, .3, 1);
    out.haze = rain * lerp(.16, .85, near);
    out.snow = rain * lerp(.7, 1, near);
    out.powder = rain;
    out.glitter = glitter;
    out.rain = 0;
    return out;
  }
  if (story !== "storm") {
    out.gale = clamp((wind - .24) / .76, 0, 1);
    out.gloom = .30 * smoothstep(cover, .2, .6) * (story === "shower" ? 1 : .5);
    out.rain = .75 * rain;
    out.haze = .14 * rain;
    if (story === "wind") {
      out.dust = smoothstep(wind, .6, .95);
      out.whirl = smoothstep(seconds, 122, 124) * (1 - smoothstep(seconds, 129, 132)) + smoothstep(seconds, 146, 148) * (1 - smoothstep(seconds, 154, 157));
    }
    return out;
  }
  out.gale = seconds > 104 && seconds < 117 ? -.8 * smoothstep(seconds, 104, 109) * (1 - smoothstep(seconds, 114.5, 116.5)) : clamp((wind - .24) / .76, 0, 1);
  out.gloom = .62 * smoothstep(cover, .2, 1);
  out.green = .45 * smoothstep(cover, .6, 1) * (1 - .6 * rain);
  out.rain = .72 * rain;
  out.haze = .22 * rain;
  out.dust = seconds < 124 ? smoothstep(wind, .6, .95) * (1 - smoothstep(rain, 0, .3)) : 0;
  return out;
}

// ---- With a wave
// The storm breaks over a wave, and stays for as long as anybody is left to
// fight. Then it goes out over the bay, while one looks after it.
// It may have a story of its own, which `after` says how long to wait with. And where
// it goes on `alone`, it doesn't rest between two of them: it tells the story of its
// season, far away, which has nothing to do with the fight.
export interface Fight { fighting: boolean; quiet: number; story?: StoryName; after?: number; alone?: boolean }
// Seconds into the wave, and how long it takes until the rain is at its heaviest.
export const breaksAfter = 10, breaksIn = 15;
const brewing = 62, height = 130, clears = 168, breaking = 173, over = wholeDrama;
// While it stays, the heart of it wanders between these, and its lightning goes
// round and round through the strokes from the first to the last.
const stays = { from: 126, to: 158 } as const, strokes = { from: 117, to: 168 } as const;
const channels = Object.keys(storm) as Channel[];

export class WaveStorm {
  private since = 0;
  private fought = false;
  private clearing = false;
  // Where the story stood when it was called.
  private begins = brewing;
  // Where the story stands, and the clock of its lightning.
  private at = 0;
  private own = 0;
  private stayed = 0;
  private carried = 0;
  private now?: Drama;
  private story: StoryName = "storm";
  // The thunder that was heard in the latest step, by how far away it was.
  thunder: readonly number[] = [];
  step(dt: number, { fighting, quiet, after = breaksAfter, alone = false }: Fight, calm = false, story: StoryName = "storm") {
    this.story = story;
    if (fighting !== this.fought) {
      this.fought = fighting;
      this.since = 0;
      // It clears from as far as it had come. What had hardly begun only goes back.
      if (!fighting && this.at > 0 && this.at < clears) this.at = this.fading();
      this.clearing = !fighting && this.at > 0;
      this.begins = alone && this.at > brewing && this.at < height ? this.at : brewing;
    }
    this.since += dt;
    const before = this.own;
    if (fighting) this.brew(dt, after);
    else if (alone && !this.clearing) this.own = this.at = (this.at + dt) % wholeDrama;
    else this.clear(dt, quiet);
    this.thunder = thunderBetween(before, this.own, story);
    const goal = dramaAt(this.at, calm, this.own, story), last = this.now;
    if (last) {
      const near = -Math.expm1(-1.6 * dt);
      for (const name of channels) goal[name] = last[name] + (goal[name] - last[name]) * near;
      // The ground takes longer to dry than the sky to clear. And there is no bow
      // unless it has rained.
      goal.wet = clamp(story === "storm" || story === "shower" ? smoothstep(goal.rain, .05, .6) : goal.wet, last.wet - dt / 40, last.wet + dt / 4);
      goal.bow = Math.min(goal.bow, 1.5 * goal.wet);
    }
    this.carried += dt * (.9 + 1.25 * goal.wind);
    goal.carried = this.carried;
    return this.now = goal;
  }
  private brew(dt: number, after: number) {
    const begun = this.since - after;
    if (begun < 0) {
      // The last of the storm before is still on its way out.
      if (this.at) this.at = Math.min(over, this.at + 5 * dt);
      if (this.at === over) this.at = 0;
      this.own = this.at;
      this.stayed = 0;
    } else if (begun < breaksIn) this.own = this.at = lerp(this.begins, height, begun / breaksIn);
    else {
      this.stayed += dt;
      this.at = lerp(stays.from, stays.to, .5 - .5 * Math.cos(this.stayed * .085 + .5));
      this.own += dt;
      if (this.own >= strokes.to) this.own = strokes.from;
    }
  }
  // It still rains when the camera comes up. Then the clouds break, the light goes
  // over the land, and there is a bow until the camera goes down again.
  private clear(dt: number, quiet: number) {
    if (this.at) {
      const pace = this.since < 2.5 ? 2 : (226 - breaking) / Math.max(3.5, quiet - 5.5);
      this.at = Math.min(over, this.at + pace * dt);
      if (this.at === over) { this.at = 0; this.clearing = false; }
    }
    this.own = this.at;
  }
  // The moment of the clearing at which as much of the sky is covered as now.
  private fading() {
    const told = this.story === "fog" ? "sea" : "cover", much = this.now?.[told] ?? 0;
    let at = clears;
    while (at < over - 10 && read(stories[this.story][told], at) > much) at++;
    return at;
  }
}
