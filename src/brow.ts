import { dayNight } from "./dayNight";

// Around the vista the land is the flat top of a hill. Beyond its edge it falls
// away faster and faster, so whatever is new comes into the picture from behind
// the horizon. The usual view never sees that far, so nothing looks different there.
const fall = .045;
// Where one looks out from: how high, and how far behind the fighter.
export const lookout = { height: 4.3, back: 9.6 } as const;
// How far from the fighter the edge is, in metres, and how far it may be. What
// grows here is drawn for no more than that.
export const edges = { nearest: 20, usual: 33, farthest: 42 } as const;
const { brow } = dayNight.uniform.value;
export function setBrow(x: number, z: number, at: number | undefined, lifted: number) {
  brow.set(x, z, at ?? 0, lifted);
}
// How far something this high has to be before the land hides all of it. Without
// a brow it is the usual distance.
export const sightOf = (height: number, usual: number) => brow.z ? brow.z + 2.2 + Math.sqrt(height / fall) : usual;
// How much lower the land lies here, in metres. The shaders use `fallAway`.
export function fallAway(x: number, z: number) {
  const past = brow.z ? Math.hypot(x - brow.x, z - brow.y) - brow.z : 0;
  return past > 0 ? fall * past * past : 0;
}
export const browShader = /* glsl */`
float fallAway(vec2 p){
  if(daylight.brow.z<=0.)return 0.;
  float past=max(0.,distance(p,daylight.brow.xy)-daylight.brow.z);
  return ${fall}*past*past;
}
`;
