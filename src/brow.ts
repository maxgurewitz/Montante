import { type PerspectiveCamera, Vector3 } from "three";
import { dayNight } from "./dayNight";

// The land around a fighter is the flat top of a hill. Beyond its edge it falls
// away faster and faster, so whatever is new comes into the picture from behind
// the horizon. Only the far land shows that edge. Elsewhere it stays just beyond the
// top of the picture, and everything up to it is drawn.
const fall = .045;
// Where one looks out from: how high, and how far behind the fighter.
export const lookout = { height: 4.3, back: 9.6 } as const;
// How far from the fighter the edge is, in metres, and how far it may be. What
// grows here is drawn for no more than that.
export const edges = { nearest: 20, usual: 30, farthest: 42 } as const;
const { brow } = dayNight.uniform.value;
export function setBrow(x: number, z: number, at: number | undefined, lifted: number) {
  brow.set(x, z, at ?? 0, lifted);
}
// How far something this high has to be before the land hides all of it. Without
// a brow it is the usual distance.
export const sightOf = (height: number, usual: number) => brow.z ? Math.min(brow.z, edges.farthest) + 2.2 + Math.sqrt(height / fall) : usual;
// How much lower the land lies here, in metres. The shaders use `fallAway`.
export function fallAway(x: number, z: number) {
  const past = brow.z ? Math.hypot(x - brow.x, z - brow.y) - brow.z : 0;
  return past > 0 ? fall * past * past : 0;
}
const ahead = new Vector3();
// How low the land ends in this camera's picture, from -1 at the bottom to 1 at the
// top. Above 1 there is nothing but land in it, and the far land needs no painting.
export function landEnds(camera: PerspectiveCamera, edge = brow.z) {
  if (!edge) return Infinity;
  const { x, y: height, z } = camera.position, tall = Math.tan(camera.fov * Math.PI / 360) / camera.zoom, turned = camera.matrixWorld.elements;
  const level = Math.hypot(turned[8], turned[10]), heading = Math.atan2(-turned[8], -turned[10]);
  const wide = Math.min(1.4, Math.atan(tall * camera.aspect / Math.max(.05, level)));
  const dx = x - brow.x, dz = z - brow.y;
  let lowest = Infinity;
  for (let i = -12; i <= 12; i++) {
    const way = heading + wide * i / 12, s = Math.sin(way), c = Math.cos(way), along = dx * s + dz * c;
    const reach = -along + Math.sqrt(Math.max(0, along * along - dx * dx - dz * dz + edge * edge));
    // The line of sight touches the land a little beyond the edge.
    const past = -reach + Math.sqrt(reach * reach + Math.max(0, height) / fall);
    ahead.set(s, -2 * fall * past, c).transformDirection(camera.matrixWorldInverse);
    // To the sides it only counts as far as the picture goes.
    if (ahead.z < -.02 && Math.abs(ahead.x) < -1.12 * ahead.z * tall * camera.aspect) lowest = Math.min(lowest, ahead.y / -ahead.z / tall);
  }
  return lowest;
}
// Where the edge has to be so that this view doesn't show it. It goes out at once
// and comes back little by little. Nothing says that it is out of any reach.
export function hiddenEdge(camera: PerspectiveCamera, now: number | undefined, dt: number) {
  const hides = (edge: number) => landEnds(camera, edge) > 1.03;
  let edge = Math.max(edges.usual, (now ?? 200) - 25 * dt);
  while (!hides(edge)) if ((edge *= 1.04) > 200) return undefined;
  return edge;
}
export const browShader = /* glsl */`
float fallAway(vec2 p){
  if(daylight.brow.z<=0.)return 0.;
  float past=max(0.,distance(p,daylight.brow.xy)-daylight.brow.z);
  return ${fall}*past*past;
}
`;
