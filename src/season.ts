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
  // spot, the seconds since it began, and 1 when winter comes, -1 when it goes.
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
// How long one of these takes to become another, in seconds.
const lookSeconds = 7;
export const year = { look: { value: new Vector4(0, 0, 0, 0) } };
export const yearShader = "\nuniform vec4 yearLook; // spring, summer, autumn\n";

// By then the last leaf on the horizon is still.
export const turnSeconds = 20;

// Slow enough at first to be watched, then faster and faster to the horizon.
// Every place takes its time too: `haste` is how fast the seconds of a place run.
const pace = .9, gain = .5, horizon = 70, haste = .6;
export function turnArrival(x: number, z: number) {
  const { turn: { value: turn } } = winter;
  const ragged = 1.1 * Math.sin(x * .9 + 1.7 * Math.sin(z * .6)) + .6 * Math.sin(z * 1.9 - x * .7);
  const reach = Math.max(0, Math.min(horizon, Math.hypot(x - turn.x, z - turn.y)) + ragged);
  return (Math.sqrt(pace * pace + 2 * gain * reach) - pace) / gain;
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

export const seasonShader = /* glsl */`
uniform float snowCover;
uniform vec4 seasonTurn;
const float seasonHaste=${haste};
// The same as turnAge.
float seasonAge(vec2 p) {
  float ragged=1.1*sin(p.x*.9+1.7*sin(p.y*.6))+.6*sin(p.y*1.9-p.x*.7);
  float reach=max(0.,min(${horizon}.,distance(p,seasonTurn.xy))+ragged);
  return seasonHaste*(seasonTurn.z-(sqrt(${(pace * pace).toFixed(4)}+${(2 * gain).toFixed(2)}*reach)-${pace})/${gain});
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
  // The present season, or the one that is on its way.
  wintry = false;
  private readonly last = new Vector4();
  private rate = 1;
  get running() { return winter.turn.value.w !== 0; }
  get seconds() { return this.running ? winter.turn.value.z : this.last.w ? turnSeconds : 0; }

  // Snow lies over the look of one of the others. It comes on softly, or at once.
  private readonly looks = new Vector4(0, 0, 0, 0);
  private readonly was = new Vector4(0, 0, 0, 0);
  private passed = 0;
  private takes = 1;
  get blending() { return !year.look.value.equals(this.looks); }
  look(name: SeasonName | undefined, seconds = lookSeconds, wait = 0) {
    this.was.copy(year.look.value);
    this.passed = -wait;
    this.takes = seconds;
    this.looks.set(Number(name === "spring"), Number(name === "summer"), Number(name === "autumn"), 0);
    if (!seconds) year.look.value.copy(this.looks);
  }
  // True while it changes.
  blend(dt: number) {
    if (!this.blending) return false;
    const t = Math.min(1, Math.max(0, this.passed += dt) / this.takes);
    if (t < 1) year.look.value.lerpVectors(this.was, this.looks, t * t * (3 - 2 * t)); else year.look.value.copy(this.looks);
    return true;
  }

  settle(wintry: boolean) {
    this.wintry = wintry;
    this.held = false;
    winter.cover.value = Number(wintry);
    winter.turn.value.set(0, 0, 0, 0);
  }
  // As if nothing had ever changed.
  reset(wintry: boolean) { this.settle(wintry); this.last.set(0, 0, 0, 0); }
  // The change takes its usual time, or only these seconds.
  begin(x: number, z: number, seconds?: number) {
    this.rate = seconds ? turnSeconds / seconds : 1;
    this.wintry = !this.wintry;
    this.last.set(x, z, 0, this.wintry ? 1 : -1);
    this.hold(0);
    this.held = false;
  }
  // Show a moment of the latest change.
  hold(seconds: number) {
    if (!this.last.w) return;
    winter.cover.value = 1;
    winter.turn.value.copy(this.last).z = seconds;
    this.held = true;
  }
  update(dt: number) {
    if (!this.running || this.held) return;
    if ((winter.turn.value.z += dt * this.rate) >= turnSeconds) this.settle(this.wintry);
  }
}
