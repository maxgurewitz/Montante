import { MathUtils, Matrix4, Quaternion, Vector3 } from "three";
import type { BeastMoment, BeastRig } from "./beastPose";
import { greatbow, type JackalMove } from "./bestiary";
import { arrowFlightTime, arrowGravity, greatArrowLength } from "./greatbow";
import { jackalWrist } from "./jackalAnatomy";
import { gestureNames, jackalGesture } from "./jackalMotion";
import { putRow } from "./rules/columns";
import type { Joint } from "./skeleton";

const { lerp, smootherstep: ease } = MathUtils;
const up=new Vector3(0,1,0);

// A jackal's bow: its joints, and what the arms still need to know about it
// while the rest of the pose is worked out.
export interface Bow {
  readonly stave: Joint;
  readonly nocked: Joint;
  readonly releaseTip: Joint;
  readonly limbs: readonly Joint[];
  readonly tips: readonly Joint[];
  readonly strings: readonly Joint[];
  readonly gripContact: Joint;
  readonly fist: Joint;
  readonly stampingFoot: Joint;
  readonly armReach: number;
  gesture: ReturnType<typeof jackalGesture>;
  exitWeight: number;
  readonly hand: Vector3;
  readonly drawHand: Vector3;
  readonly drawElbow: Vector3;
}

// Two flexible stave sections and a constant-length half-string form each
// side. Shortening the tip-to-tip span produces the string's rearward travel.
const innerBend=(load:number)=>.045+.195*load;
const outerBend=(load:number)=>-.25+.45*load;
function staveTip(load:number,out:Vector3) {
  const a=innerBend(load), b=a+outerBend(load);
  return out.set(0,.77*Math.cos(a)-.30*Math.sin(a)+.65*Math.cos(b)-.07*Math.sin(b),
    .77*Math.sin(a)+.30*Math.cos(a)+.65*Math.sin(b)+.07*Math.cos(b));
}
const restTip=staveTip(0,new Vector3());
const cordLengthSq=restTip.y*restTip.y+(.37-restTip.z)*(.37-restTip.z);
const stringDepth=(tip:Vector3)=>tip.z+Math.sqrt(Math.max(0,cordLengthSq-tip.y*tip.y));
const fullDraw=stringDepth(staveTip(1,new Vector3()));

const inverse=new Matrix4();
const strained=gestureNames.indexOf("set");
// During the draw the hands belong to the head, and otherwise to the chest.
const followsHead=(move:JackalMove|undefined,phase:number)=>move==="bow" && phase>=.25 && phase<greatbow.release+.08;

const headFrame=new Matrix4(), chestFrame=new Matrix4(), poseDelta=new Matrix4();
const poseRotation=new Quaternion(), parentFrame=new Quaternion();
const shoulder=new Vector3(), gripToWrist=new Vector3(...jackalWrist(-1)), cheek=new Vector3(), axis=new Vector3();
const scratch=new Vector3(), tip=new Vector3(), carryOffset=new Vector3();

// How far into a move the body is, while it still eases out of the last one.
function strain(bow:Bow, m:BeastMoment, move:JackalMove|undefined, phase:number, time:number) {
  const {archer,e}=m;
  const gesture=jackalGesture(move,phase), interrupted=archer.interrupted.on[e];
  bow.exitWeight=interrupted ? 1-ease(time-archer.interrupted.at[e],0,.18) : 0;
  // Carry the cancelled pose into recoil or a new windup before solving
  // hands and feet, so a hit can interrupt without teleporting the stave.
  if(interrupted && bow.exitWeight>0)for(let i=0;i<gestureNames.length;i++){
    const name=gestureNames[i];
    gesture[name]=lerp(gesture[name],archer.interrupted.gesture[e*gestureNames.length+i],bow.exitWeight);
  }
  return gesture;
}
// The gesture of the pose that was struck at `at`, from what is remembered.
export function recallBow(bow:Bow, m:BeastMoment, at:number) {
  bow.gesture=strain(bow,m,m.archer.lastMove.of(m.e),m.archer.phase[m.e],at);
}
// `last` is when the pose before this one was struck.
export function beginBow(bow:Bow, m:BeastMoment, phase:number) {
  const {archer,e,time,last,move}=m, lastMove=archer.lastMove.of(e);
  if(lastMove && lastMove!==move && archer.phase[e]>0 && archer.phase[e]<.975){
    const given=strain(bow,m,lastMove,archer.phase[e],last);
    putRow(archer.interrupted,e,{at:time,gesture:gestureNames.map(name=>given[name]),grip:archer.hand.at(e),draw:archer.drawHand.at(e),
      rotation:archer.turn.at(e),head:followsHead(lastMove,archer.phase[e]),from:inverse.copy(archer.frame.at(e)).invert()});
  }
  archer.lastMove.set(e,move);
  archer.phase[e]=phase;
  bow.gesture=strain(bow,m,move,phase,time);
  if(bow.exitWeight===0)archer.interrupted.on[e]=0;
}

export function poseBow(rig:BeastRig, m:BeastMoment, stride:number, gait:number) {
  const {bow:held, root, spine, head}=rig, bow=held!, {archer,e,time,last,move,aim}=m;
  const interrupted=archer.interrupted.on[e];
  const t=archer.phase[e], g=bow.gesture, shooting=move==="bow";
  const ready=shooting ? ease(t,.045,.36)*(1-ease(t,.85,1)) : 0;
  const breath=Math.sin(time*2.05), carried=1-ready;
  root.worldToLocal(rig.arms[0].getWorldPosition(shoulder));
  const rootInverse=poseDelta.copy(root.matrixWorld).invert();
  head.updateWorldMatrix(true,false);
  headFrame.multiplyMatrices(rootInverse,head.matrixWorld);
  chestFrame.multiplyMatrices(rootInverse,spine.matrixWorld);
  bow.hand.copy(shoulder).add(scratch.set(-.28-.18*g.weight-.24*g.coil,
    -.637+.273*gait+.122*stride-.094*g.drawLoad+.29*g.knee+.34*g.plant-.09*g.absorb+.30*g.sweep,
    -.44+.365*stride+.10*g.sweep+.12*g.stompTravel));
  bow.hand.x=Math.min(bow.hand.x,-.88-.29*gait-.14*g.sweep-.25*g.plant);
  // Let the hanging stave lag the shoulder in world space. A planted bow
  // hand takes over from this spring as the string comes under tension.
  const target=root.localToWorld(scratch.copy(bow.hand));
  const dt=time-last, carriedGrip=archer.carriedGrip.at(e), carryVelocity=archer.carryVelocity.at(e);
  if(!(dt>=0 && dt<.25) || target.distanceToSquared(carriedGrip)>4){
    carriedGrip.copy(target);carryVelocity.set(0,0,0);
  }else{
    const rate=15, decay=Math.exp(-rate*dt);
    carryOffset.subVectors(carriedGrip,target);
    carryVelocity.addScaledVector(carryOffset,rate);
    carriedGrip.copy(target).addScaledVector(carryOffset,decay).addScaledVector(carryVelocity,dt*decay);
    carryVelocity.multiplyScalar((1-rate*dt)*decay).addScaledVector(carryOffset,-rate*decay);
  }
  carryOffset.copy(carriedGrip);
  root.worldToLocal(carryOffset).sub(bow.hand).clampLength(0,.19);
  bow.hand.add(carryOffset);
  // Carry the stave outside the left shoulder and cant the lower limb
  // away from the leading knee while the gripping elbow swings.
  const carryYaw=1.05+.08*stride+.35*carryOffset.x-.07*g.coil+.08*g.sweep;
  bow.stave.rotation.set(-.12+.08*stride+.48*carryOffset.z,carryYaw,
    -.68-.125*gait+.112*stride+carryOffset.y+.08*g.weight-.09*g.plant+.07*g.coil,"YXZ");
  if (shooting && aim) {
    // Fix the rear anchor at the cheek. The bow hand drives *away* from it
    // as the string hand draws back, so both shoulders work against the stave.
    cheek.set(.46,.045,-.24);
    root.worldToLocal(head.localToWorld(cheek));
    axis.copy(aim);
    root.worldToLocal(axis).sub(cheek);
    const distance=Math.hypot(axis.x,axis.z);
    const flightTime=arrowFlightTime(distance*root.scale.x);
    axis.y+=.5*arrowGravity*flightTime*flightTime/root.scale.x;
    axis.normalize();
    const yaw=Math.atan2(-axis.x,-axis.z), pitch=Math.asin(axis.y);
    const roll=-.14-.26*g.drawLoad+.16*g.heave+.06*g.press+.03*g.tremor+.18*g.follow-.18*g.slump;
    bow.stave.rotation.set(lerp(bow.stave.rotation.x,pitch,ready),
      lerp(carryYaw,yaw,ready),lerp(bow.stave.rotation.z,roll,ready),"YXZ");
    const fromShoulder=scratch.subVectors(cheek,shoulder);
    const along=fromShoulder.dot(axis), crossSq=Math.max(0,fromShoulder.lengthSq()-along*along);
    const reach=Math.sqrt(Math.max(0,bow.armReach*bow.armReach-crossSq))-along;
    scratch.copy(cheek).addScaledVector(axis,Math.min(reach,.74+(fullDraw-.74)*g.pull+.055*g.follow));
    scratch.x+=.013*g.tremor;
    bow.hand.lerp(scratch,ready);
    const liftArc=Math.sin(Math.PI*ready);
    bow.hand.z-=(t>greatbow.release ? 1.13 : .99)*liftArc;
    bow.hand.x-=.39*liftArc;
  }
  if(interrupted){
    // A hit moves the head and shoulders while the bow is being lowered.
    // Keep the outgoing contact in its moving frame through that recoil.
        poseDelta.multiplyMatrices(archer.interrupted.head[e] ? headFrame : chestFrame,archer.interrupted.from.at(e));
    bow.hand.lerp(scratch.copy(archer.interrupted.grip.at(e)).applyMatrix4(poseDelta),bow.exitWeight);
    const arc=Math.sqrt(archer.interrupted.gesture[e*gestureNames.length+strained])*Math.sin(Math.PI*bow.exitWeight);
    bow.hand.z-=.93*arc;
    bow.hand.x-=.43*arc;
    bow.hand.y+=.12*arc;
    poseRotation.copy(archer.interrupted.rotation.at(e));
    if(archer.interrupted.head[e])poseRotation.premultiply(parentFrame.setFromRotationMatrix(poseDelta));
    bow.stave.quaternion.slerp(poseRotation,bow.exitWeight);
  }
  // If the torso buckles during a low recovery, lift the carrying
  // wrist just enough to clear the lower limb before fitting both arms.
  if(!shooting){
    const toe=staveTip(g.tension,scratch);
    toe.y=-toe.y;
    bow.hand.y=Math.max(bow.hand.y,.057-toe.applyQuaternion(bow.stave.quaternion).y);
  }
  // Fit the entire bow to the reachable wrist before deriving either string
  // endpoint, the arrow or the drawing hand from the grip transform.
  const offset=scratch.copy(gripToWrist).applyQuaternion(bow.stave.quaternion);
  bow.hand.add(offset).sub(shoulder).clampLength(0,bow.armReach-.001).add(shoulder).sub(offset);
  bow.stave.position.copy(bow.hand);
  const sinceRelease=(t-greatbow.release)*greatbow.duration;
  const vibration=shooting && sinceRelease>0 ? .10*Math.exp(-13*sinceRelease)*Math.sin(58*sinceRelease) : 0;
  const load=g.tension+vibration*.57;
  staveTip(load,tip);
  const nock=stringDepth(tip);
  for(let i=0;i<2;i++){
    bow.limbs[i].rotation.x=innerBend(load);
    bow.tips[i].rotation.x=outerBend(load);
    tip.y=(i===0 ? -1 : 1)*Math.abs(tip.y);
    const delta=scratch.set(0,0,nock).sub(tip);
    const string=bow.strings[i];
    string.position.copy(tip).addScaledVector(delta,.5);
    string.scale.y=delta.length();
    string.quaternion.setFromUnitVectors(up,delta.normalize());
  }
  const localLength=greatArrowLength/root.scale.x;
  bow.nocked.position.set(.016,0,nock-localLength);
  bow.nocked.visible=shooting && t>=.07 && t<greatbow.release;
  bow.releaseTip.position.set(.016,0,fullDraw-localLength);
  // The fingers open at release; their momentum carries the hand past the
  // jaw while the string is already on its way back to the brace height.
  const loose=shooting && t>=greatbow.release;
  bow.drawHand.set(.016+.29*g.follow,-.04*g.follow,loose ? fullDraw+.32*g.follow : nock);
  root.worldToLocal(bow.stave.localToWorld(bow.drawHand));
  if(loose){
    // Once the string is loose the hand follows the jaw, independently of
    // the lowering bow. Lead out past the cheek before opening the fingers.
    scratch.copy(cheek).addScaledVector(axis,-.27*g.follow);
    scratch.x+=.045+.25*g.follow+.30*g.bowSettle;
    scratch.y-=.07*g.follow+.33*g.bowSettle;
    bow.drawHand.lerp(scratch,ease(t,greatbow.release+.045,.875));
  }
  if (!shooting || ready<1) {
    const idle=scratch.set(.68+.065*gait+.16*g.knee,-.163+.059*breath-.21*stride+.65*g.knee+.28*g.rear-.24*g.absorb+.057*gait,
      -.44-.64*stride-.21*g.knee+.39*g.absorb);
    root.worldToLocal(spine.localToWorld(idle));
    idle.x=Math.max(idle.x,.76+.075*gait);
    bow.drawHand.lerp(idle,carried);
    if(shooting){
      const arc=Math.sin(Math.PI*ready);
      bow.drawHand.x+=.25*arc;
      if(t<greatbow.release)bow.drawHand.z-=.40*arc;
    }
  }
  if(move==="backhand"){
    const angle=-1.24+2.72*g.sweepThrough, radius=.81+.48*g.sweep;
    bow.drawHand.lerp(scratch.set(radius*Math.sin(angle),1.03+.51*g.coil+.14*Math.cos(angle)+.12*g.sweepThrough-.13*g.trail,
      -.48-radius*Math.cos(angle)),g.slapWeight);
    bow.drawHand.z-=.14*Math.sin(Math.PI*g.slapWeight);
  }
  if(interrupted){
    bow.drawHand.lerp(scratch.copy(archer.interrupted.draw.at(e)).applyMatrix4(poseDelta),bow.exitWeight);
    const swingOut=Math.sin(Math.PI*bow.exitWeight);
    bow.drawHand.x+=.51*archer.interrupted.gesture[e*gestureNames.length+strained]*swingOut;
    bow.drawHand.y+=.19*swingOut;
  }
  bow.drawElbow.copy(bow.drawHand).addScaledVector(axis,-.73);
  bow.drawElbow.x+=.11;
  bow.drawElbow.y+=.025;
  archer.hand.at(e).copy(bow.hand);
  archer.drawHand.at(e).copy(bow.drawHand);
  archer.turn.at(e).copy(bow.stave.quaternion);
  archer.frame.at(e).copy(followsHead(move,t) ? headFrame : chestFrame);
}
