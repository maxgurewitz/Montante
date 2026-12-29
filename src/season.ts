import { Vector4 } from "three";

// What winter does to the land. The materials that are there all year read
// these too, so that no shader has to be built again when the season turns.
export const winter = {
  // One while snow lies anywhere, or none.
  cover: { value: 0 },
  // The change of season runs out over the land from one spot: x and z of that
  // spot, the seconds since it began, and 1 when winter comes, -1 when it goes.
  // Zero while nothing changes.
  turn: { value: new Vector4() },
  // Metres of untrodden snow where it is neither thin nor drifted.
  depth: { value: .09 },
  // The share of the flakes that are in the air.
  fall: { value: .5 },
};
// By then the last leaf on the horizon is still.
export const turnSeconds = 17;

// Slow enough at first to be watched, then faster and faster to the horizon.
const pace = 2.2, gain = .7, horizon = 70;
export function turnArrival(x: number, z: number) {
  const { turn: { value: turn } } = winter;
  const ragged = 1.1 * Math.sin(x * .9 + 1.7 * Math.sin(z * .6)) + .6 * Math.sin(z * 1.9 - x * .7);
  const reach = Math.max(0, Math.min(horizon, Math.hypot(x - turn.x, z - turn.y)) + ragged);
  return (Math.sqrt(pace * pace + 2 * gain * reach) - pace) / gain;
}
// Does snow lie here by now? It takes the marks then, instead of the soil.
export function snowLies(x: number, z: number) {
  const { cover, turn: { value: turn } } = winter;
  if (!cover.value) return false;
  if (!turn.w) return true;
  const age = turn.z - turnArrival(x, z);
  return turn.w > 0 ? age > 1.9 : age < .6;
}

export const seasonShader = /* glsl */`
uniform float snowCover;
uniform vec4 seasonTurn;
// Seconds since the change of season reached this place. The same as in turnArrival.
float seasonAge(vec2 p) {
  float ragged=1.1*sin(p.x*.9+1.7*sin(p.y*.6))+.6*sin(p.y*1.9-p.x*.7);
  float reach=max(0.,min(${horizon}.,distance(p,seasonTurn.xy))+ragged);
  return seasonTurn.z-(sqrt(${(pace * pace).toFixed(4)}+${(2 * gain).toFixed(2)}*reach)-${pace})/${gain};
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
  get running() { return winter.turn.value.w !== 0; }
  get seconds() { return this.running ? winter.turn.value.z : this.last.w ? turnSeconds : 0; }

  settle(wintry: boolean) {
    this.wintry = wintry;
    this.held = false;
    winter.cover.value = Number(wintry);
    winter.turn.value.set(0, 0, 0, 0);
  }
  // As if nothing had ever changed.
  reset(wintry: boolean) { this.settle(wintry); this.last.set(0, 0, 0, 0); }
  begin(x: number, z: number) {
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
    if ((winter.turn.value.z += dt) >= turnSeconds) this.settle(this.wintry);
  }
}
