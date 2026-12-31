import { MathUtils } from "three";
import { clothLength, clothWidth } from "../rewardCanvas";
import type { Ground } from "./looks";

// The keeper needs level ground. A stone goes down whole where the cloth is
// rolled out or where the lift comes up beside it, and is back when they leave.
// The same sum is done for the picture and for the soles of who stands on it.
export const stoneRoomShader = /* glsl */`
float stoneSunk(vec2 root,float radius){
  float sunk=0.;
  if(canvasLies())sunk=canvasPress(root,.2+2.2*radius);
  if(liftOpening.w>0. && distance(root,liftOpening.xy)<liftOpening.z+radius)sunk=max(sunk,smoothstep(0.,.2,liftOpening.w));
  return sunk;
}
`;
const { smoothstep } = MathUtils, { hypot, max, abs } = Math;
function clothPress(dx: number, dz: number, fringe: number, fx: number, fz: number, open: number) {
  if (open <= 0) return 0;
  const wide = open * clothWidth, x = dx * fz - dz * fx + clothWidth / 2, side = abs(dx * fx + dz * fz) - clothLength / 2;
  const edge = hypot(max(0, side), max(0, -x, x - wide)), margin = .42 * smoothstep(wide, 0, .38);
  return smoothstep(wide, 0, .09) * (1 - smoothstep(edge, margin, margin + fringe));
}
export function stoneSunk({ hatch, canvasClearing: own, partnerCanvas: other }: Ground, x: number, z: number, radius: number) {
  const fringe = .2 + 2.2 * radius, fx = own.x - hatch.x, fz = own.y - hatch.y, far = hypot(fx, fz) || 1;
  const cloth = max(clothPress(x - own.x, z - own.y, fringe, fx / far, fz / far, own.z), clothPress(x - other.x, z - other.y, fringe, Math.sin(other.w), Math.cos(other.w), other.z));
  return max(cloth, hatch.w > 0 && hypot(x - hatch.x, z - hatch.y) < hatch.z + radius ? smoothstep(hatch.w, 0, .2) : 0);
}
