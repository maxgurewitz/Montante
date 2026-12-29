import * as T from "three";
import type { Joint } from "./skeleton";
import { type Columns, list, maybe, num, push, quat, tiny, vec3, which, name } from "./rules/columns";

export const hitRegions = ["muzzle", "barrel", "foreleg", "hindleg", "serpent"] as const;
export type HitRegion = typeof hitRegions[number];
const ease = T.MathUtils.smootherstep;

// One outward deflection, a smaller rebound, then rest. All timings are in
// simulation seconds, so hit stop slows the victim and blade together.
export function impactPulse(age: number, delay: number, duration: number) {
  const t = (age-delay)/duration;
  if (t<=0 || t>=1) return 0;
  return ease(t,0,0.13)*(1-ease(t,0.16,0.62))
    - 0.15*ease(t,0.39,0.68)*(1-ease(t,0.68,1));
}

// The blow it is still reeling from, and the pose that the blow interrupted.
export const chimeraImpact = {
  region: name(...hitRegions), point: vec3(), direction: vec3(), force: num(),
  // Which head took it on the muzzle, and which leg was hit.
  face: which(), injuredLeg: which(), age: num(), footworkAge: maybe(),
  snapshots: list({ joint: tiny(), at: vec3(), turn: quat() }, 12),
};
export type ChimeraImpact = Columns<typeof chimeraImpact>;

export function beginBlow(blow: ChimeraImpact, e: number, region: HitRegion, point: T.Vector3, direction: T.Vector3, force: number, frames: readonly Joint[], face = -1, injuredLeg = -1) {
  blow.region.set(e, region);
  blow.point.at(e).copy(point);
  blow.direction.at(e).copy(direction);
  blow.force[e] = force;
  blow.face[e] = face;
  blow.injuredLeg[e] = injuredLeg;
  for (const {index,position,quaternion} of frames) push(blow.snapshots, e, {joint:index,at:position,turn:quaternion});
}
export function blowDuration(blow: ChimeraImpact, e: number) { return 0.44+0.28*blow.force[e]; }
export function carryBlowPose(blow: ChimeraImpact, e: number, joint: Joint) {
  const amount=1-ease(blow.age[e],0,0.17);
  if (amount===0) return;
  const {snapshots}=blow;
  for (let k=e*snapshots.room, end=k+snapshots.count[e]; k<end; k++) if (snapshots.joint[k]===joint.index) {
    joint.position.lerp(snapshots.at.at(k),amount);
    joint.quaternion.slerp(snapshots.turn.at(k),amount);
    return;
  }
}
export function bendWithBlow(blow: ChimeraImpact, e: number, frame: Joint, z:number) {
  carryBlowPose(blow, e, frame);
  const distance=Math.abs(blow.point.z[e]-z);
  const pulse=blow.force[e]*impactPulse(blow.age[e],0.012+0.040*distance,blowDuration(blow, e));
  const weight=1/(1+1.45*distance);
  // Roll into a side blow, yaw around the loaded end of the spine and
  // fold locally under a descending cut. A leg hit sags on that side.
  const side=Math.sign(blow.point.x[e]);
  const buckle=blow.region.of(e)==="foreleg" || blow.region.of(e)==="hindleg";
  frame.rotateZ(pulse*weight*(-0.42*blow.direction.x[e]+(buckle ? -0.24*side : 0)));
  frame.rotateY(pulse*weight*(0.46*blow.point.z[e]*blow.direction.x[e]-0.34*blow.point.x[e]*blow.direction.z[e]));
  frame.rotateX(pulse*weight*(0.28*blow.direction.z[e]-0.34*z*blow.direction.y[e]));
}

