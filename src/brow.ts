import { dayNight } from "./dayNight";

// Around the vista the land falls away beyond this distance, like the brow of a
// hill. The usual view never sees that far, so nothing looks different there.
export const browStart = 19;
const { brow } = dayNight.uniform.value;
// How much lower the land lies here, in metres. The shaders use `fallAway`.
export function fallAway(x: number, z: number) {
  const past = Math.hypot(x - brow.x, z - brow.y) - browStart;
  return brow.z && past > 0 ? brow.z * past * past : 0;
}
export const browShader = /* glsl */`
float fallAway(vec2 p){
  if(daylight.brow.z<=0.)return 0.;
  float past=max(0.,distance(p,daylight.brow.xy)-${browStart}.);
  return daylight.brow.z*past*past;
}
`;
