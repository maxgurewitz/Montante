import { Vector2, Vector4 } from "three";

// ---- The year
// The fall of a boss ends a season. The seed says in which one a run begins, so
// a quarter of the runs begin in each. Everyone who has the same game finds the
// same season.
export const seasonNames = ["spring", "summer", "autumn", "winter"] as const;
export type SeasonName = typeof seasonNames[number];
export const wavesPerSeason = 5;
export function seasonOf(seed: number, wave: number, bossFallen = false): SeasonName {
  let h = Math.imul(seed ^ 0x5ea50, 0x9e3779b1);
  h = Math.imul(h ^ h >>> 15, 0x85ebca6b);
  const first = (h ^ h >>> 13) >>> 30;
  return seasonNames[(first + Math.floor((wave - 1 + Number(bossFallen)) / wavesPerSeason)) % seasonNames.length];
}

// ---- How it looks

// What winter does to the land. The materials that are there all year read
// these too, so that no shader has to be built again when the season turns.
export const winter = {
  // One while snow lies anywhere, or none.
  cover: { value: 0 },
  // The change of season runs out over the land from one spot: x and z of that
  // spot, the seconds since it began, and how many metres were in sight then:
  // above zero when winter comes, below when it goes.
  // Zero while nothing changes.
  turn: { value: new Vector4() },
  // How deep the untrodden snow is laid here. Snow tells it.
  laid: undefined as ((x: number, z: number) => number) | undefined,
  // Whether ice lies here instead of soil.
  iced: undefined as ((x: number, z: number) => boolean) | undefined,
};
// How much of spring and of autumn there is in the look of the land. None of
// either is summer. It is also what lies under the snow, and the look of the open
// ground in the fixtures that have no year.
export const year = {
  // All of the land taken together. The light goes by this.
  look: { value: new Vector2() },
  // One place is on its way from `was` to `to`, as far as the change has come
  // there. `turn` is x and z of the spot where it began, the seconds since, and
  // which of the `yearSpans` it keeps to, plus a hundredth of the metres in sight.
  was: { value: new Vector2() },
  to: { value: new Vector2() },
  turn: { value: new Vector4(0, 0, 0, 0) },
};
export const yearUniforms = { yearWas: year.was, yearTo: year.to, yearTurn: year.turn };
// When the look of a place changes, in its own seconds: from one green season to
// the next, under the snow that has covered it, and as the thaw lays it bare.
const yearSpans = [[0, 3.3], [2.6, 3.3], [.3, 1.9]] as const;

// By then the last leaf on the horizon is still.
export const turnSeconds = 20;

// As much of the picture has to turn in every second. So the change crosses the
// land in sight of the camera in `sightSeconds`, however far that is, and hurries
// over the rest. The farther a ring lies from the spot, the more land there is in
// it, so the change sets out briskly and slows down. Every place takes its own
// time too: `haste` is how fast the seconds of a place run.
const horizon = 70, usualSight = 9.5, sightSeconds = 15.5, rest = .6, growth = 1.6, haste = .9;
function arrival(x: number, z: number, from: Vector4, sight: number) {
  const ragged = 1.1 * Math.sin(x * .9 + 1.7 * Math.sin(z * .6)) + .6 * Math.sin(z * 1.9 - x * .7);
  const reach = Math.max(0, Math.min(horizon, Math.hypot(x - from.x, z - from.y)) + ragged);
  return sightSeconds * Math.min(1, reach / sight) ** growth + rest * Math.max(0, reach - sight) / (horizon - sight);
}
export function turnArrival(x: number, z: number) { const { value } = winter.turn; return arrival(x, z, value, Math.abs(value.w) || usualSight); }
// How much of spring there is in this place.
export function springAt(x: number, z: number) {
  const { look, was, to, turn: { value: turn } } = year;
  if (!turn.w) return look.value.x;
  const [from, until] = yearSpans[Math.floor(turn.w) - 1], sight = 100 * (turn.w % 1), t = Math.min(1, Math.max(0, (haste * (turn.z - arrival(x, z, turn, sight)) - from) / (until - from)));
  return was.value.x + (to.value.x - was.value.x) * t * t * (3 - 2 * t);
}
// The seconds of this place since the change came to it.
export function turnAge(x: number, z: number) { return haste * (winter.turn.value.z - turnArrival(x, z)); }
// Does snow lie here by now? It takes the marks then, instead of the soil.
export function snowLies(x: number, z: number) {
  const { cover, turn: { value: turn } } = winter;
  if (!cover.value) return false;
  if (!turn.w) return true;
  const age = turnAge(x, z);
  return turn.w > 0 ? age > 1.9 : age < .6;
}

// Bare patches stay soil all winter, however much snow lies around them. Off
// swept ice a boot scrapes something white, too.
export function snowCovers(x: number, z: number) { return !winter.laid || winter.laid(x, z) > 0 || !!winter.iced?.(x, z); }

// How high things rest above the soil that lie on the snow.
// The oaks hear of the winter ahead of the snow, and tell their own seconds. The
// last of them still has twelve left before the change is over.
const ahead = .45;
export function leafFallAge(x: number, z: number) { const { value } = winter.turn; return value.w > 0 ? value.z - ahead * turnArrival(x, z) : -1; }
// Gusts strip a crown in three goes. How hard one blows, that long into the fall.
export const fallGusts = [.4, 2.6, 4.9] as const;
export const fallGust = (age: number) => fallGusts.reduce((sum, at, i) => sum + (.6 + .2 * i) * Math.exp(-3 * (age - at - .55) ** 2), 0);
export function snowTop(x: number, z: number) { return winter.laid && snowLies(x, z) ? winter.laid(x, z) : 0; }

const clockShader = /* glsl */`
#ifndef SEASON_CLOCK
#define SEASON_CLOCK
const float seasonHaste=${haste};
// The same as turnAge.
float turnClock(vec2 p, vec4 turn, float sight) {
  float ragged=1.1*sin(p.x*.9+1.7*sin(p.y*.6))+.6*sin(p.y*1.9-p.x*.7);
  float reach=max(0.,min(${horizon}.,distance(p,turn.xy))+ragged);
  return seasonHaste*(turn.z-${sightSeconds}*pow(min(1.,reach/sight),${growth})-${rest}*max(0.,reach-sight)/(${horizon}.-sight));
}
#endif
`;
export const yearShader = clockShader + /* glsl */`
uniform vec2 yearWas, yearTo;
uniform vec4 yearTurn;
// Spring and autumn in this place. Whoever reads it calls yearAt first.
// Some of what grows there can lag behind the rest.
vec2 yearLook=vec2(0.);
void yearAt(vec2 p, float lag) {
  if(yearTurn.w==0.){yearLook=yearTo;return;}
  vec2 span=yearTurn.w<2. ? vec2(${yearSpans[0].join(",")}) : yearTurn.w<3. ? vec2(${yearSpans[1].join(",")}) : vec2(${yearSpans[2].join(",")});
  yearLook=mix(yearWas,yearTo,smoothstep(span.x,span.y,turnClock(p,yearTurn,100.*fract(yearTurn.w))-lag*(${yearSpans[0][1]}+.1-span.y)));
}
`;
export const seasonShader = clockShader + /* glsl */`
uniform float snowCover;
uniform vec4 seasonTurn;
float seasonAge(vec2 p) { return turnClock(p,seasonTurn,abs(seasonTurn.w)); }
// The same as leafFallAge, and as fallGust.
float leafFallAge(vec2 p) { return seasonTurn.z-${ahead}*(seasonTurn.z-seasonAge(p)/seasonHaste); }
float fallGust(float age) {
  vec3 near=age-vec3(${fallGusts.join(",")})-.55;
  return dot(vec3(.6,.8,1.),exp(-3.*near*near));
}
// How wintry one feature of a place is, from none to one. Each has its own
// seconds to change in: the first two as winter comes, the others as it goes.
float winterPart(float age, vec2 comes, vec2 goes) {
  if(seasonTurn.w==0.)return 1.;
  return seasonTurn.w>0. ? smoothstep(comes.x,comes.y,age) : 1.-smoothstep(goes.x,goes.y,age);
}
// Grass bows away from the change as it runs past.
vec2 seasonGust(vec2 p, float age) {
  if(seasonTurn.w==0.)return vec2(0.);
  vec2 away=p-seasonTurn.xy;
  return .62*away*inversesqrt(dot(away,away)+.5)*exp(-5.*(age-.35)*(age-.35));
}
`;

// Runs the change of season, or holds it still to be looked at.
export class SeasonTurn {
  held = false;
  // The present season, or the one that is on its way. None where there is no year.
  name?: SeasonName;
  // The latest change, at its beginning, for the snow and for the look.
  private readonly last = new Vector4();
  private readonly lastLook = new Vector4(0, 0, 0, 0);
  private rate = 1;
  get wintry() { return this.name === "winter"; }
  get running() { return year.turn.value.w !== 0; }
  get seconds() { return this.running ? year.turn.value.z : this.lastLook.w ? turnSeconds : 0; }

  // It is this season everywhere.
  settle(name: SeasonName | undefined) {
    this.aim(name);
    this.held = false;
    winter.cover.value = Number(this.wintry);
    winter.turn.value.set(0, 0, 0, 0);
    year.turn.value.set(0, 0, 0, 0);
    year.look.value.copy(year.to.value);
  }
  // As if nothing had ever changed.
  reset(name?: SeasonName) { this.settle(name); this.last.set(0, 0, 0, 0); this.lastLook.set(0, 0, 0, 0); }
  // This season spreads from a spot. It takes the usual time, or these seconds.
  begin(name: SeasonName, x: number, z: number, seconds = turnSeconds, sight = usualSight) {
    const was = Number(this.wintry);
    year.was.value.copy(year.look.value);
    this.aim(name);
    const snow = Number(this.wintry) - was;
    this.rate = turnSeconds / seconds;
    this.last.set(x, z, 0, snow * sight);
    this.lastLook.set(x, z, 0, (snow > 0 ? 2 : snow < 0 ? 3 : 1) + sight / 100);
    this.show(0);
    this.held = false;
  }
  // Show a moment of the latest change.
  hold(seconds: number) {
    if (!this.lastLook.w) return;
    this.show(seconds);
    this.held = true;
  }
  update(dt: number) {
    if (!this.running || this.held) return;
    const seconds = this.seconds + dt * this.rate;
    if (seconds >= turnSeconds) this.settle(this.name);
    else this.show(seconds);
  }
  private aim(name: SeasonName | undefined) {
    this.name = name;
    year.to.value.set(Number(name === "spring"), Number(name === "autumn"));
  }
  private show(seconds: number) {
    if (this.last.w) {
      winter.cover.value = 1;
      winter.turn.value.copy(this.last).z = seconds;
    }
    year.turn.value.copy(this.lastLook).z = seconds;
    year.look.value.lerpVectors(year.was.value, year.to.value, Math.min(1, seconds / turnSeconds));
  }
}
