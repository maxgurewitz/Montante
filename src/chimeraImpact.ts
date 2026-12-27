import * as T from "three";
import { choice, group, list, maybe, num, quat, struct, tiny, vec3, which } from "./rules/columns";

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

// A joint is known by its place in the skeleton's list of them.
export type NumberedJoint = readonly [joint: number, node: T.Object3D];

// The blow it is still reeling from, and the pose that the blow interrupted.
export class ChimeraImpact extends struct({
  region: choice(...hitRegions), point: vec3(), direction: vec3(), force: num(),
  // Which head took it on the muzzle, and which leg was hit.
  face: which(), injuredLeg: which(), age: num(), footworkAge: maybe(),
  snapshots: list(group({ joint: tiny(), at: vec3(), turn: quat() }), 12),
}) {
  constructor(region: HitRegion, point: T.Vector3, direction: T.Vector3, force: number,
    frames: readonly NumberedJoint[], face?: number, injuredLeg?: number) {
    super();
    this.region=region;
    this.point=point;
    this.direction=direction;
    this.force=force;
    this.face=face;
    this.injuredLeg=injuredLeg;
    for (const [joint,node] of frames) this.snapshots.push({joint,at:node.position,turn:node.quaternion});
  }
  get duration() { return 0.44+0.28*this.force; }
  carryPose([joint,node]:NumberedJoint) {
    const amount=1-ease(this.age,0,0.17);
    if (amount===0) return;
    const previous=this.snapshots.find(frame=>frame.joint===joint);
    if (!previous) return;
    node.position.lerp(previous.at,amount);
    node.quaternion.slerp(previous.turn,amount);
  }
  bend(joint:NumberedJoint, z:number) {
    const [,frame]=joint;
    this.carryPose(joint);
    const distance=Math.abs(this.point.z-z);
    const pulse=this.force*impactPulse(this.age,0.012+0.040*distance,this.duration);
    const weight=1/(1+1.45*distance);
    // Roll into a side blow, yaw around the loaded end of the spine and
    // fold locally under a descending cut. A leg hit sags on that side.
    const side=Math.sign(this.point.x);
    const buckle=this.region==="foreleg" || this.region==="hindleg";
    frame.rotateZ(pulse*weight*(-0.42*this.direction.x+(buckle ? -0.24*side : 0)));
    frame.rotateY(pulse*weight*(0.46*this.point.z*this.direction.x-0.34*this.point.x*this.direction.z));
    frame.rotateX(pulse*weight*(0.28*this.direction.z-0.34*z*this.direction.y));
  }
}
