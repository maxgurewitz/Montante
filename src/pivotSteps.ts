import { Euler, MathUtils, Vector3 } from "three";
import { humanFit } from "./humanFit";
import { groundY } from "./world";
import type { WhirlwindEntry } from "./whirlwindEntry";
import { type Columns, fixed, int, num, quat, tiny, vec3, which } from "./rules/columns";
import { Joint } from "./skeleton";

const up = new Vector3(0,1,0);
// Measured from the ankle to the front of the boot where it bears weight.
const ball = new Vector3(0,-humanFit.ankleY,-.13);

const destination = new Vector3(), offset = new Vector3(), soleAngles = new Euler(0,0,0,"YXZ");

export const pivotSteps = {
  ankles: fixed(vec3(), 2), soles: fixed(quat(), 2), phase: num(), support: tiny(), contactEnd: num(1), landed: which(),
  steps: num(), angle: num(), age: num(), yaw: num(), firstFoot: tiny(), beat: int(),
  lastPosition: vec3(), velocity: vec3(), moving: num(), anchors: fixed(vec3(), 2), lastSupportToe: vec3(),
};
export type PivotSteps = Columns<typeof pivotSteps>;

// The toe is loaded through the middle of stance. Both ends meet at
// zero so swapping support feet cannot kick the pelvis sideways.
export function supportLoad(feet: PivotSteps, e: number) {
  const stance = Math.min(1, feet.phase[e] / feet.contactEnd[e]);
  return Math.sin(Math.PI * stance) ** 2;
}

export function feetTravelling(feet: PivotSteps, e: number) { return feet.moving[e] > 0; }
export function startFeet(feet: PivotSteps, e: number, root: Joint, entry: WhirlwindEntry, foot: number) {
  for(let i=0;i<2;i++){
    const toe=feet.anchors.at(e * 2 + i).copy(ball).applyQuaternion(entry.soles.last.at(e * 2 + i)).add(entry.ankles.last.at(e * 2 + i));
    root.localToWorld(toe);
  }
  startFeetFromContacts(feet, e, root, feet.anchors.each(e, 2), foot);
}

export function startFeetFromContacts(feet: PivotSteps, e: number, root: Joint, toes: readonly Vector3[], foot: number) {
  feet.steps[e] = feet.angle[e] = feet.age[e] = feet.phase[e] = feet.beat[e] = 0;
  feet.support[e] = feet.firstFoot[e] = foot;
  feet.landed[e] = -1;
  feet.lastPosition.at(e).copy(root.position);
  feet.velocity.at(e).set(0,0,0);
  feet.moving[e] = 0;
  feet.yaw[e] = root.rotation.y;
  for(let i=0;i<2;i++){
    feet.anchors.at(e * 2 + i).copy(toes[i]);
    feet.anchors.y[e * 2 + i]=Math.max(groundY,feet.anchors.y[e * 2 + i]);
  }
  feet.lastSupportToe.at(e).copy(feet.anchors.at(e * 2 + foot));
}

function feetTouchdown(feet: PivotSteps, e: number, out: Vector3, foot: number, root: Joint, direction: number, yawRate: number, until: number, stepTime: number, openStance: number) {
  const side=foot ? 1 : -1;
  // Slightly ahead of the hip, so the knee passes over the ball of the foot.
  out.set(side*(.075 + .24*openStance*(1-.65*feet.moving[e])),0,(-.16-side*direction*.14)*(1-.76*feet.moving[e]))
    .applyAxisAngle(up,root.rotation.y+yawRate*until)
    .add(root.position).addScaledVector(feet.velocity.at(e),until+.48*feet.contactEnd[e]*stepTime);
  out.y=groundY;
}

export function updateFeet(feet: PivotSteps, e: number, root: Joint, age: number, angle: number, direction: number, openStance = 0, finishStep = false, sweepScale = 1, plan?: { toes: readonly Vector3[]; steps: number; weight: number }) {
  feet.landed[e] = -1;
  const dt=age-feet.age[e];
  const travel=feet.velocity.at(e).subVectors(root.position,feet.lastPosition.at(e)).setY(0).length();
  feet.velocity.at(e).multiplyScalar(dt>0 ? 1/dt : 0);
  // An authored pair of plants already includes the travel of the root.
  feet.moving[e] = (1-(plan?.weight ?? 0))*MathUtils.smoothstep(feet.velocity.at(e).length(),.8,4.2);
  feet.contactEnd[e] = 1-.40*feet.moving[e];
  const yawChange=root.rotation.y-feet.yaw[e];
  const yawRate=dt>0 ? Math.atan2(Math.sin(yawChange),Math.cos(yawChange))/dt : 0;
  // Moving through the arena needs more frequent catches than pivoting in place.
  let advance=Math.max((angle-feet.angle[e])/Math.PI,travel/(1.12 - .28 * openStance * feet.moving[e]));
  if (plan) advance=MathUtils.lerp(advance,Math.max(0,plan.steps-feet.steps[e]),plan.weight);
  // A foot already in the air must reach its next contact even if the
  // mouse stops turning the body. Never start another step on the clock.
  if (finishStep && !plan && !feetTravelling(feet, e)) {
    const end = 2 * Math.floor(feet.beat[e] / 2) + (feet.beat[e] % 2 ? 2 : 1.12);
    advance = Math.min(end + 1e-9 - feet.steps[e], Math.max(advance, dt * 2.8));
  }
  feet.steps[e] += advance;
  const cycle=Math.floor(feet.steps[e]/2), withinTurn=feet.steps[e]-2*cycle;
  // A longer driving pivot gives the outside leg room to sweep; the other
  // foot catches under the body for a shorter turn before the next drive.
  const driving=withinTurn<1.12;
  const duration=driving ? 1.12 : .88;
  const beat=2*cycle+Number(!driving);
  feet.phase[e] = (driving ? withinTurn : withinTurn-1.12)/duration;
  feet.support[e] = (feet.firstFoot[e]+beat)%2;
  const halfTime=advance>0 ? MathUtils.clamp(dt/advance,.095,.36) : .30;
  const stepTime=duration*halfTime;
  if(beat!==feet.beat[e]){
    feet.landed[e] = feet.support[e];
    feet.anchors.at(e * 2 + (1-feet.support[e])).copy(feet.lastSupportToe.at(e));
    feetTouchdown(feet, e, feet.anchors.at(e * 2 + feet.support[e]), feet.support[e], root, direction, yawRate, -feet.phase[e]*stepTime, stepTime, openStance);
    if (plan) feet.anchors.at(e * 2 + feet.support[e]).lerp(plan.toes[feet.support[e]],plan.weight);
  }
  feet.beat[e] = beat;
  const free=1-feet.support[e];
  feetTouchdown(feet, e, destination, free, root, direction, yawRate, (1-feet.phase[e])*stepTime, (2-duration)*halfTime, openStance);
  if (plan) destination.lerp(plan.toes[free],plan.weight);
  const sweep=Math.sin(Math.PI*feet.phase[e])**2;
  for(let i=0;i<2;i++){
    const side=i ? 1 : -1, planted=i===feet.support[e];
    const toe=feet.ankles.at(e * 2 + i).copy(feet.anchors.at(e * 2 + i));
    if(planted){
      // At travelling speed push off into a brief bound. A longer planted
      // phase would drag the trailing leg out from under the pelvis.
      if(feet.phase[e]>feet.contactEnd[e]){
        const flight=feet.phase[e]-feet.contactEnd[e];
        toe.addScaledVector(feet.velocity.at(e),flight*stepTime);
        toe.y+=.10*feet.moving[e]*MathUtils.smoothstep(feet.phase[e],feet.contactEnd[e],1);
      }
      feet.lastSupportToe.at(e).copy(toe);
    }else{
      const sweepPhase=MathUtils.smootherstep(feet.phase[e],0,1);
      toe.lerp(destination,MathUtils.lerp(sweepPhase,feet.phase[e],.6*feet.moving[e]));
      // The free leg sweeps outside the planted knee, then gathers underneath.
      const width=(driving ? .40 : .27)*(1-.48*feet.moving[e])*sweepScale;
      const rise=(driving ? .17 : .125)*(.45 + .55*sweepScale);
      offset.set(side*width,rise,-side*direction*.14*sweepScale).multiplyScalar(sweep)
        .applyAxisAngle(up,root.rotation.y);
      toe.add(offset);
    }
    root.worldToLocal(toe);
    const heelLift=.06+(planted ? .37*feet.phase[e]**2 : .37*(1-feet.phase[e])**2+.14*sweep);
    const toeOut=-side*.18 + direction*.33*(planted ? feet.phase[e]-.5 : .5-feet.phase[e]);
    feet.soles.at(e * 2 + i).setFromEuler(soleAngles.set(-heelLift,toeOut,0,"YXZ"));
    toe.sub(offset.copy(ball).applyQuaternion(feet.soles.at(e * 2 + i)));
  }
  feet.angle[e] = angle;feet.age[e] = age;feet.yaw[e] = root.rotation.y;
  feet.lastPosition.at(e).copy(root.position);
}

