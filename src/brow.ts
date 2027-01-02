import { dayNight } from "./dayNight";

// Around the vista the land falls away beyond this distance, like the brow of a
// hill. The usual view never sees that far, so nothing looks different there.
export const browStart = 19;
// Where one looks out from: how high, and how far behind the fighter.
export const lookout = { height: 4.3, back: 9.6 } as const;
// The land is never in sight for longer than this beyond the start, in metres.
// What grows here is only drawn so far.
const longest = 14;
const { brow, crest } = dayNight.uniform.value;
// `fall` is how fast the land sinks, per square metre. Nobody sees the ground
// beyond the horizon, so there it drops away faster, and whatever is new comes
// into the picture from behind it, however gentle the slope before it is.
export function setBrow(x: number, z: number, fall: number, lifted: number) {
  brow.set(x, z, fall, lifted);
  const away = browStart + lookout.back;
  crest.set(Math.min(longest, Math.sqrt(away * away + lookout.height / fall) - away), Math.max(.012, .045 - fall));
}
// How far away the ground goes out of sight, and how far something this high
// does. Without a brow it is the usual distance.
export const horizon = () => browStart + crest.x;
export const sightOf = (height: number, usual: number) => brow.z ? horizon() + 2.2 + Math.sqrt(height / (brow.z + crest.y)) : usual;
// How much lower the land lies here, in metres. The shaders use `fallAway`.
export function fallAway(x: number, z: number) {
  const past = Math.hypot(x - brow.x, z - brow.y) - browStart;
  if (!brow.z || past <= 0) return 0;
  const over = Math.max(0, past - crest.x);
  return brow.z * past * past + crest.y * over * over;
}
export const browShader = /* glsl */`
float fallAway(vec2 p){
  if(daylight.brow.z<=0.)return 0.;
  float past=max(0.,distance(p,daylight.brow.xy)-${browStart}.), over=max(0.,past-daylight.crest.x);
  return daylight.brow.z*past*past+daylight.crest.y*over*over;
}
`;
