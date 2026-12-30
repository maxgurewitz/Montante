import { Vector4 } from "three";

// ---- The year
// The fall of a boss ends a season. The seed says in which one a run begins, so
// a quarter of the runs begin in winter, and a quarter of all waves are fought
// in it. Everyone who has the same game finds the same season. For now the
// other three look alike.
export const wavesPerSeason = 5;
const seasons = 4, winterSeason = 3;
export function isWintry(seed: number, wave: number, bossFallen = false) {
  let h = Math.imul(seed ^ 0x5ea50, 0x9e3779b1);
  h = Math.imul(h ^ h >>> 15, 0x85ebca6b);
  const first = (h ^ h >>> 13) >>> 30;
  return (first + Math.floor((wave - 1 + Number(bossFallen)) / wavesPerSeason)) % seasons === winterSeason;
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
};
// How much of spring, summer and autumn there is in the look of the land. None
// of any is the look that the game has had all along, which is still that of
// every ordinary run.
export const seasonNames = ["spring", "summer", "autumn", "winter"] as const;
export type SeasonName = typeof seasonNames[number];
export const year = {
  // All of the land taken together. The light goes by this.
  look: { value: new Vector4(0, 0, 0, 0) },
  // One place is on its way from `was` to `to`, as far as the change has come
  // there. `turn` is x and z of the spot where it began, the seconds since, and
  // which of the `yearSpans` it keeps to, plus a hundredth of the metres in sight.
  was: { value: new Vector4(0, 0, 0, 0) },
  to: { value: new Vector4(0, 0, 0, 0) },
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

// How high things rest above the soil that lie on the snow.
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
uniform vec4 yearWas, yearTo, yearTurn;
// Spring, summer and autumn in this place. Whoever reads it calls yearAt first.
// Some of what grows there can lag behind the rest.
vec4 yearLook=vec4(0.);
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
  // The present season, or the one that is on its way.
  wintry = false;
  private readonly last = new Vector4();
  private readonly lastLook = new Vector4(0, 0, 0, 0);
  private rate = 1;
  get running() { return winter.turn.value.w !== 0 || year.turn.value.w !== 0; }
  get seconds() { return !this.running ? this.last.w || this.lastLook.w ? turnSeconds : 0 : winter.turn.value.w ? winter.turn.value.z : year.turn.value.z; }

  // Give the land the look of this season, at once or out from a spot. A coming
  // or going winter that has just begun takes it along.
  look(name: SeasonName | undefined, at?: { x: number; z: number }, sight = usualSight) {
    const { look, was, to } = year, snow = winter.turn.value.w;
    was.value.copy(look.value);
    to.value.set(Number(name === "spring"), Number(name === "summer"), Number(name === "autumn"), 0);
    if (at) {
      this.lastLook.set(at.x, at.z, 0, (snow > 0 ? 2 : snow < 0 ? 3 : 1) + sight / 100);
      if (!snow) { this.last.set(0, 0, 0, 0); this.rate = 1; }
      this.show(0);
      this.held = false;
    } else {
      this.lastLook.set(0, 0, 0, 0);
      this.showLast();
    }
  }
  private show(seconds: number) {
    if (!this.lastLook.w) return;
    const { look, was, to, turn } = year, t = Math.min(1, seconds / turnSeconds);
    turn.value.copy(this.lastLook).z = seconds;
    look.value.lerpVectors(was.value, to.value, t);
  }
  private showLast() { year.turn.value.set(0, 0, 0, 0); year.look.value.copy(year.to.value); }

  settle(wintry: boolean) {
    this.wintry = wintry;
    this.held = false;
    winter.cover.value = Number(wintry);
    winter.turn.value.set(0, 0, 0, 0);
    this.showLast();
  }
  // As if nothing had ever changed.
  reset(wintry: boolean) { this.settle(wintry); this.last.set(0, 0, 0, 0); this.lastLook.set(0, 0, 0, 0); }
  // Winter comes, or goes. It takes its usual time, or only these seconds.
  begin(x: number, z: number, seconds?: number, sight = usualSight) {
    this.rate = seconds ? turnSeconds / seconds : 1;
    this.wintry = !this.wintry;
    this.last.set(x, z, 0, this.wintry ? sight : -sight);
    this.lastLook.set(0, 0, 0, 0);
    this.hold(0);
    this.held = false;
  }
  // Show a moment of the latest change.
  hold(seconds: number) {
    if (!this.last.w && !this.lastLook.w) return;
    if (this.last.w) {
      winter.cover.value = 1;
      winter.turn.value.copy(this.last).z = seconds;
    }
    this.show(seconds);
    this.held = true;
  }
  update(dt: number) {
    if (!this.running || this.held) return;
    const seconds = this.seconds + dt * this.rate;
    if (seconds >= turnSeconds) { this.settle(this.wintry); return; }
    if (winter.turn.value.w) winter.turn.value.z = seconds;
    this.show(seconds);
  }
}
