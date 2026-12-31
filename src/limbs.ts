import { MathUtils, Matrix4, Quaternion, Vector3 } from "three";
import type { Joint } from "./skeleton";

const { clamp, smoothstep } = MathUtils;
const axisX=new Vector3(1,0,0), swivelCross=new Vector3();

export function swivelToward(from:Vector3,to:Vector3,axis:Vector3,limit:number,out:Vector3){
  const angle=Math.atan2(axis.dot(swivelCross.crossVectors(from,to)),from.dot(to));
  return out.copy(from).applyAxisAngle(axis,clamp(angle,-limit,limit));
}

// Solve in the joint parent's space. The pole determines which side the elbow
// or knee occupies; the two rest vectors retain each limb's authored lengths.
export function solveLimb(
  upper: Joint,
  lower: Joint,
  end: Vector3,
  target: Vector3,
  pole: Vector3,
  gripAxis?: Vector3,
  guardWeight = 0,
  trackPole?: (pole:Vector3)=>void,
  swivel?: {pole:Vector3; step:number; opening:number},
) {
  const base = upper.position,
    bindUpper = lower.position;
  const u = target.clone().sub(base);
  const a = bindUpper.length(),
    b = end.length();
  const distance = clamp(u.length(), Math.abs(a - b) + 0.0001, a + b - 0.0001);
  u.normalize();
  const along = (a * a - b * b + distance * distance) / (2 * distance);
  const height = Math.sqrt(Math.max(0, a * a - along * along));
  const transverse = pole.addScaledVector(u, -pole.dot(u)).normalize();
  if(gripAxis && guardWeight>0){
    // With the hand planted, the elbow can still swivel about the line
    // joining shoulder and grip. Choose the nearest elbow on that circle
    // which presents a straight wrist across the handle.
    const axial=u.dot(gripAxis);
    const across=gripAxis.clone().addScaledVector(u,-axial);
    const span=height*across.length();
    if(span>.0001){
      across.normalize();
      const current=across.dot(transverse);
      const alongGrip=(distance-along)*axial;
      const bend=(alongGrip-span*current)/b;
      const allowed=clamp(bend,-.225,.225);
      if(bend!==allowed){
        const c=clamp((alongGrip-b*allowed)/span,-.995,.995);
        const tangent=u.clone().cross(across);
        const preference=tangent.dot(transverse);
        const lateral=preference<0 ? -1 : 1;
        const neutral=across.multiplyScalar(c).addScaledVector(tangent,lateral*Math.sqrt(1-c*c));
        neutral.lerpVectors(transverse,neutral,guardWeight*smoothstep(Math.abs(preference),0,.24)).normalize();
        swivelToward(transverse,neutral,u,swivel?.opening ?? Math.PI,transverse);
      }
    }
  }
  if(swivel){
    const previous=swivel.pole;
    previous.addScaledVector(u,-previous.dot(u));
    if(previous.lengthSq()>.001 && Number.isFinite(swivel.step))
      swivelToward(previous.normalize(),transverse,u,swivel.step,transverse);
    previous.copy(transverse);
  }
  if(trackPole){
    trackPole(transverse);
    transverse.addScaledVector(u,-u.dot(transverse)).normalize();
  }
  const elbow = u
    .clone()
    .multiplyScalar(along)
    .addScaledVector(transverse, height);
  const fore = u.multiplyScalar(distance).sub(elbow);
  if(upper.shape.hinged){
    // The humerus and the forearm share a hinge axis. Orient their bony
    // landmarks in the plane of flexion as well as aiming their long axes.
    const hinge=elbow.clone().cross(fore).normalize();
    const up=elbow.clone().normalize().negate();
    const basis=new Matrix4();
    upper.quaternion.setFromRotationMatrix(basis.makeBasis(hinge,up,hinge.clone().cross(up)));
    up.copy(fore).normalize().negate();
    const lowerFrame=new Quaternion().setFromRotationMatrix(basis.makeBasis(hinge,up,hinge.clone().cross(up)));
    const palmIncline=Math.atan2(end.z,-end.y);
    lowerFrame.multiply(new Quaternion().setFromAxisAngle(axisX,palmIncline));
    lower.quaternion.copy(upper.quaternion).invert().multiply(lowerFrame);
    return;
  }
  upper.quaternion.setFromUnitVectors(
    bindUpper.clone().normalize(),
    elbow.normalize(),
  );
  lower.quaternion
    .copy(upper.quaternion)
    .invert()
    .multiply(
      new Quaternion().setFromUnitVectors(
        end.clone().normalize(),
        fore.normalize(),
      ),
    );
}

// A forearm only folds at the elbow. Solved from the shoulder, it spins about its
// own length as it comes to point straight up.
const foldedFrom=new Vector3(), foldedTo=new Vector3();
export function foldOnly(lower:Joint,end:Vector3) {
  foldedFrom.copy(end).normalize();
  lower.quaternion.setFromUnitVectors(foldedFrom,foldedTo.copy(foldedFrom).applyQuaternion(lower.quaternion));
}
// The same for an arm on ribs that lean far over, where straight ahead is
// straight up to the shoulder. It is turned as it hangs from an upright body.
const upperTo=new Vector3(), lowerTo=new Vector3(), upperFrom=new Vector3(), leaning=new Quaternion();
export function hangUpright(upper:Joint,lower:Joint,end:Vector3,frame:Quaternion) {
  upperFrom.copy(lower.position).normalize();
  lowerTo.copy(end).normalize().applyQuaternion(lower.quaternion).applyQuaternion(upper.quaternion);
  upperTo.copy(upperFrom).applyQuaternion(upper.quaternion).applyQuaternion(frame);
  upper.quaternion.setFromUnitVectors(upperFrom,upperTo).premultiply(leaning.copy(frame).invert());
  foldedFrom.copy(end).normalize();
  lower.quaternion.setFromUnitVectors(foldedFrom,lowerTo.applyQuaternion(leaning.copy(upper.quaternion).invert()));
}
