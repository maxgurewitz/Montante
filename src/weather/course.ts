import { MathUtils } from "three";
import type { WeatherName } from "../forecast";
import type { SeasonName } from "../season";

// How each kind of weather comes up, lasts and passes. All of it follows from
// the seconds since it began, so it can be held or moved to any moment, and
// two players who start it together see the same.
export const channels = ["rain", "gale", "gloom", "green", "haze", "wet", "mist", "steam", "powder", "snow", "glitter", "leaves", "dust", "whirl", "bow"] as const;
export type Channel = typeof channels[number];
// What the land is given at one moment. Everything is from 0 to 1, but for the
// gale, which is below zero while the air stands still.
export type Sky = Record<Channel, number>;
export const clear = (): Sky => Object.fromEntries(channels.map(name => [name, 0])) as Sky;

type Line = readonly (readonly [second: number, value: number])[];
export interface Kind {
  label: string;
  season: SeasonName;
  // When its light is at its best.
  hour: number;
  seconds: number;
  lines: Partial<Record<Channel, Line>>;
  // Lightning: when, and how far away it is, from 0 to 1.
  strikes?: readonly (readonly [second: number, far: number])[];
}
export const kinds = {
  shower: { label: "Sun shower", season: "spring", hour: 8.6, seconds: 52, lines: {
    gloom: [[0, 0], [7, .16], [30, .10], [42, 0]],
    gale: [[0, 0], [6, .16], [34, .10], [46, 0]],
    rain: [[2, 0], [9, .34], [18, .42], [32, .30], [42, 0]],
    wet: [[4, 0], [18, .75], [40, .85], [52, .70]],
    mist: [[14, 0], [26, .12], [40, .10], [52, 0]],
    bow: [[13, 0], [21, 1], [38, .9], [50, 0]],
  } },
  storm: { label: "Thunderstorm", season: "summer", hour: 15.4, seconds: 84, lines: {
    gloom: [[0, 0], [9, .78], [15, 1], [50, .95], [66, .22], [80, 0]],
    green: [[2, 0], [10, 1], [18, .55], [50, .35], [64, 0]],
    // The air stands still before the first gust flattens the grass.
    gale: [[0, 0], [4, -.5], [8, -.95], [10.6, -.95], [12.4, 1], [18, .68], [30, .85], [48, .55], [62, .08], [76, 0]],
    rain: [[11, 0], [13, .25], [16, 1], [46, .92], [56, .16], [63, 0]],
    wet: [[12, 0], [20, .8], [26, 1], [60, 1], [84, .72]],
    // The first gust still finds the ground dry.
    dust: [[10.8, 0], [12, 1], [14.5, .7], [18, 0]],
    haze: [[12, 0], [18, .55], [46, .45], [60, 0]],
    steam: [[54, 0], [64, 1], [72, .8], [84, 0]],
  }, strikes: [[9.4, .9], [17.2, .45], [25.5, .75], [34.6, .15], [44, .6], [55, 1]] },
  fog: { label: "Morning fog", season: "autumn", hour: 7.1, seconds: 76, lines: {
    mist: [[0, 0], [14, 1], [56, .95], [76, 0]],
    gloom: [[0, 0], [14, .26], [54, .22], [74, 0]],
    haze: [[0, 0], [15, .32], [54, .28], [74, 0]],
    gale: [[0, 0], [9, -.7], [58, -.6], [74, 0]],
    wet: [[6, 0], [24, .34], [60, .30], [76, .12]],
  } },
  wind: { label: "Windy spell", season: "autumn", hour: 16.3, seconds: 48, lines: {
    gale: [[0, 0], [5, .55], [9, 1], [15, .55], [21, .95], [29, .6], [34, .9], [41, .25], [48, 0]],
    leaves: [[2, 0], [8, 1], [36, .9], [46, 0]],
    // Each gust sweeps dust from the bare soil. Twice a small whirl of it turns for a while.
    dust: [[3, 0], [8, 1], [15, .6], [21, 1], [29, .6], [34, .95], [42, 0]],
    whirl: [[10, 0], [11.5, 1], [17, .9], [19.5, 0], [26, 0], [27.5, 1], [35, .85], [38, 0]],
    gloom: [[0, 0], [8, .14], [36, .10], [46, 0]],
  } },
  squall: { label: "Snow squall", season: "winter", hour: 9.4, seconds: 72, lines: {
    // A steady, heavy drift rather than a storm wind. It takes the sight, not the cape.
    gale: [[0, 0], [6, .20], [13, .46], [34, .42], [44, .08], [50, -.6], [66, -.6], [72, 0]],
    gloom: [[0, 0], [10, .55], [34, .5], [46, 0]],
    haze: [[2, 0], [11, 1], [33, .9], [45, 0]],
    snow: [[2, 0], [10, 1], [34, .9], [44, 0]],
    powder: [[2, 0], [8, 1], [36, .9], [47, 0]],
    glitter: [[41, 0], [50, 1], [64, 1], [72, 0]],
  } },
} as const satisfies Record<WeatherName, Kind>;
export type KindName = WeatherName;
export const kindNames = Object.keys(kinds) as KindName[];
const kindOf = (name: KindName): Kind => kinds[name];

const { lerp, smoothstep } = MathUtils;
function read(line: Line, at: number) {
  const next = line.findIndex(([second]) => second > at);
  if (next <= 0) return next ? line[line.length - 1][1] : line[0][1];
  const [from, a] = line[next - 1], [to, b] = line[next];
  return lerp(a, b, smoothstep(at, from, to));
}
export function skyAt(name: KindName, at: number, out = clear()) {
  const { lines } = kindOf(name);
  for (const channel of channels) out[channel] = lines[channel] ? read(lines[channel], at) : 0;
  return out;
}

// In a wave it stays between these until the wave is won, goes to and fro in them, and
// then passes as it does by itself, only sooner.
export const stays = { shower: [20, 32], storm: [16, 52], fog: [15, 54], wind: [9, 34], squall: [12, 33] } as const satisfies Record<KindName, readonly [from: number, to: number]>;
export function whileFought(name: KindName, age: number) {
  const [from, to] = stays[name], much = to - from, over = age - to;
  if (over <= 0) return { at: age, bolts: age };
  const way = over % (2 * much);
  return { at: way < much ? to - way : from + way - much, bolts: from + over % much };
}
// Undefined if there is nothing of it, or no longer.
export function afterwards(name: KindName, began: number, since: number, lasts: number) {
  const [from, to] = stays[name];
  return began < from || since >= lasts ? undefined : lerp(to, kindOf(name).seconds, since / lasts);
}

// A strike lights the field twice within a quarter of a second, and never more
// than that. A calm one swells once and softly.
export function flashAt(name: KindName, at: number, calm = false) {
  let light = 0;
  for (const [second, far] of kindOf(name).strikes ?? []) {
    const since = at - second;
    if (since < 0 || since > 1.4) continue;
    const pulse = (from: number, rise: number, fall: number) => since < from ? 0 : (1 - Math.exp(-(since - from) / rise)) * Math.exp(-(since - from) / fall);
    light = Math.max(light, (1 - .62 * far) * (calm ? .4 * pulse(0, .2, .4) : Math.max(pulse(0, .012, .07), .8 * pulse(.19, .012, .22))));
  }
  return light;
}
// Sound takes its time. The seconds at which thunder is heard, and how loud.
export const thunderOf = (name: KindName) => (kindOf(name).strikes ?? []).map(([second, far]) => ({ at: second + .5 + 3.2 * far, far }));
