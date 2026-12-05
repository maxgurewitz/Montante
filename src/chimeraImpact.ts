import * as T from "three";

export type HitRegion = "muzzle" | "barrel" | "foreleg" | "hindleg" | "serpent";
const ease = T.MathUtils.smootherstep;

// One outward deflection, a smaller rebound, then rest. All timings are in
// simulation seconds, so hit stop slows the victim and blade together.
export function impactPulse(age: number, delay: number, duration: number) {
  const t = (age-delay)/duration;
  if (t<=0 || t>=1) return 0;
  return ease(t,0,0.13)*(1-ease(t,0.16,0.62))
    - 0.15*ease(t,0.39,0.68)*(1-ease(t,0.68,1));
}

export class ChimeraImpact {
  age = 0;
  footworkAge?: number;
  readonly duration: number;
  readonly snapshots = new Map<T.Object3D,{position:T.Vector3; rotation:T.Quaternion}>();
  constructor(readonly region: HitRegion, readonly point: T.Vector3,
    readonly direction: T.Vector3, readonly force: number, frames: T.Object3D[],
    readonly face: number, readonly injuredHip?: T.Group) {
    this.duration=0.44+0.28*force;
    for (const frame of frames) this.snapshots.set(frame,{
      position:frame.position.clone(),rotation:frame.quaternion.clone(),
    });
  }
  carryPose(frame:T.Object3D) {
    const amount=1-ease(this.age,0,0.17);
    const previous=this.snapshots.get(frame);
    if (!previous || amount===0) return;
    frame.position.lerp(previous.position,amount);
    frame.quaternion.slerp(previous.rotation,amount);
  }
  bend(frame:T.Object3D, z:number) {
    this.carryPose(frame);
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
