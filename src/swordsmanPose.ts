import { Euler, MathUtils, Matrix4, Object3D, Quaternion, Vector3 } from "three";
import { applyBladeTurn, armArc, cutEnd, cutProgress, cutStart, rhythmOf, runningFoot, type RunPose, slashArc, slashDrivePhase } from "./motion";
import { greatsword, swordPoint } from "./greatsword";
import { humanFit as body, gloveBindYaw, heroJoints } from "./humanFit";
import { solveLimb, swivelToward } from "./limbs";
import { supportLoad, updateFeet } from "./pivotSteps";
import { human, Rig } from "./rig";
import { clearRow, type Columns, fixed, group, num, quat, table, vec3 } from "./rules/columns";
import { Joint, type JointTable } from "./skeleton";
import { leftBladeGuard, poseRedirect, strikePulse, strokeSpeedLimit, swordSpeedLimit } from "./swingRedirect";
import { amethystSeat } from "./swordAmethyst";
import { groundY } from "./world";
import { alignWheelEdge, poseWheelGrip, wheelBlade, wheelChestAim, wheelDownright, wheelHandWeight, wheelImpactPulse, wheelLowCut, wheelLunge, wheelOverhead, wheelPalmRoll,
  wheelPassing, wheelRaisedHilt, wheelReach, wheelRewind, wheelRising, wheelSettle, wheelSpinning, wheelStrokeWeight, wheelTall, wheelDeeper, wheelPommel, wheelShove, wheelCoil, wheelStoop, wheelTiptoe, wheelSlide, wheelKneel, wheelThrusting, wheelTip, wheelTransfer } from "./wheelingStroke";
import { whirlEntryAge, whirlStance, whirlWeight } from "./whirlwind";
import { frameEntry, trackPoint, trackRotation } from "./whirlwindEntry";
import { placeStep, poseSteps, releaseContacts } from "./slashSteps";

const { clamp, lerp, smoothstep, smootherstep } = MathUtils;
const heroRhythm = rhythmOf(0);
const v = (a: readonly [number, number, number]) => new Vector3(...a);
const axisX=new Vector3(1,0,0), axisY=new Vector3(0,1,0);
// Temporary frames for the synchronous, per-pose hand fit.
const gripOrigin=new Vector3(), gripAxis=new Vector3(), palmDelta=new Vector3();
const gripX=new Vector3(), gripY=new Vector3(), gripZ=new Vector3();
const gripFrame=new Matrix4(), gripOrientation=new Quaternion();
const previousGripUp=new Vector3(), heldAxis=new Vector3(), palmFrame=new Quaternion();
const swivelCross=new Vector3();
const maxForearmRoll=MathUtils.degToRad(80);
const maxGripCant=MathUtils.degToRad(14);
const wristFlex=MathUtils.degToRad(78);
const swivelRate=9;
const gloveSwordHilt=new Vector3(.43,.885,-.27);

function bladeFrame(blade: Vector3, orbit: number, overhead: number, aim: number) {
  const width = blade.clone().cross(new Vector3(0,.44,1)).normalize();
  if (orbit > 0) {
    const edge = blade.clone().cross(new Vector3(0,1,.12)).normalize();
    if (edge.dot(width) < 0) edge.negate();
    width.lerp(edge,orbit).normalize();
  }
  if (overhead > 0) {
    const edge = new Vector3(Math.cos(aim),0,Math.sin(aim)).cross(blade).normalize();
    if (edge.dot(width) < 0) edge.negate();
    width.lerp(edge,overhead).normalize();
  }
  const face = new Vector3().crossVectors(width,blade);
  return new Quaternion().setFromRotationMatrix(new Matrix4().makeBasis(width,blade,face));
}

// How a fighter stands. The next pose starts from the last one: joints ease
// toward their targets and the palms follow the shaft. This is all of it, so it
// is part of the game.
export const stance = {
  joints: fixed(group({ at: vec3(), turn: quat() }), heroJoints), bladeLength: num(1),
  gripTurns: fixed(quat(), 2), gripRolls: fixed(num(), 2),
  swivels: fixed(group({ pole: vec3(), grip: quat(), opening: num(Math.PI) }), 2), armTime: num(NaN), armStep: num(Infinity),
};
export type Stance = Columns<typeof stance>;

const ownStance = (): Stance => table(group(stance), 1);

export class HeroRig extends Rig {
  readonly weapon: Joint;
  readonly bladeHeel: Joint;
  readonly bladeTip: Joint;
  // Where the hilt sits in either hand.
  readonly hold: Vector3;
  restingBladeLength: number;
  grafted = false;
  // Which fighter this is, in the columns that remember how they stood. The
  // screen has a row of its own for whoever only it poses.
  constructor(readonly stance = ownStance(), readonly e = 0, table_?: JointTable, first?: number, at?: Vector3) {
    super(human, table_, first, at);
    this.weapon = this.one("weapon"); this.bladeHeel = this.one("blade-heel"); this.bladeTip = this.one("blade-tip");
    this.hold = this.weapon.shape.at;
    this.restingBladeLength = greatsword.tip - greatsword.heel;
  }
}

// A place on something that is worn. The models on the screen take this pose
// after it has been worked out, so climb from there to the joint that wears it.
function wornAt({ bones: { joints } }: HeroRig, place: Object3D, point: Vector3) {
  for (let node: Object3D | null = place; node; node = node.parent) {
    const { name, matrix } = node, joint = joints.find(joint => joint.name === name);
    if (joint) return joint.localToWorld(point);
    node.updateMatrix();
    point.applyMatrix4(matrix);
  }
  return point;
}

// A blade with a point grafted onto it is longer.
export function fitSwordPoint(rig: HeroRig, grafted: boolean) {
  rig.restingBladeLength = (grafted ? swordPoint.tip : greatsword.tip) - greatsword.heel;
  rig.grafted = grafted;
  stretchBlade(rig, rig.stance.bladeLength[rig.e]);
}
function stretchBlade(rig: HeroRig, stretch: number) {
  rig.stance.bladeLength[rig.e] = stretch;
  // The heel frame transforms the rest profile for all blade contacts.
  rig.bladeHeel.scale.y = stretch;
  rig.bladeTip.position.y = greatsword.heel + rig.restingBladeLength * stretch;
}
export function setWhirlwindBlade(rig: HeroRig, weight: number) { stretchBlade(rig, rig.grafted ? 1 + .5 * weight : 1); }

export function keepStance(rig: HeroRig) {
  const { stance: { joints }, e, bones } = rig;
  for (let i = 0; i < heroJoints; i++) {
    joints.at.at(e * heroJoints + i).copy(bones.joints[i + 1].position);
    joints.turn.at(e * heroJoints + i).copy(bones.joints[i + 1].quaternion);
  }
}
export function takeStance(rig: HeroRig) {
  const { stance: { joints, bladeLength }, e, bones } = rig;
  for (let i = 0; i < heroJoints; i++) {
    bones.joints[i + 1].position.copy(joints.at.at(e * heroJoints + i));
    bones.joints[i + 1].quaternion.copy(joints.turn.at(e * heroJoints + i));
    bones.joints[i + 1].rotation.forget();
  }
  stretchBlade(rig, bladeLength[e]);
}
// A fighter who has only just arrived has no last pose.
export function forgetStance(rig: HeroRig) {
  clearRow(rig.stance, rig.e);
  rig.bones.rest();
  stretchBlade(rig, 1);
  keepStance(rig);
}

const inSlide = new Vector3();
// How far the hips, the chest and the head turn around the pistol, for a camera
// high above.
const bigTurn={hipWaits:.30,chestWaits:.44,headWaits:-.76,hipAims:-.48,chestAims:-.78,lean:-.27,twist:.30,rock:.30};
// The arm holds out to the front for a moment, goes round, and swoops down.
const aroundBack=(sweep:number)=>{const t=clamp((sweep-.06)/.72,0,1);return .5*(t+smoothstep(t,0,1));};
const ontoGrip=(sweep:number)=>smootherstep(sweep,.74,1);
// The left shoulder follows that arm, from the front to far behind.
const sweptTurn=(sweep:number,coil:number)=>{
  const round=aroundBack(sweep), down=ontoGrip(sweep), turn=(front:number,back:number,waits:number)=>lerp(lerp(front,back,round),waits,down);
  return {...bigTurn,hipWaits:turn(-.24,.38,.42)+.20*coil,chestWaits:turn(-.42,.50,.25)+.10*coil,headWaits:turn(.56,-.80,-.60)-.28*coil};
};
// The body answers that arm, a moment ahead of it: away from it to the side of
// the sword, then deep forward with the left hip out towards the pistol, and
// last a crouch over the leg on the sword's side.
const answer=(sweep:number,coil:number)=>{
  const round=aroundBack(sweep+.09), down=ontoGrip(sweep), beat=(out:number,behind:number,grip:number)=>lerp(lerp(out,behind,round),grip,down);
  return {aside:beat(.27,.26,.26)+.05*coil,bow:beat(.06,.34,.20)+.07*coil,hips:beat(-.03,-.09,.04),sink:beat(.03,.07,.13)+.04*coil,dip:beat(-.24,-.16,-.04)};
};
export function poseSwordsman(rig: HeroRig, time: number, speed: number, swing: number, side: number, hurt: number, gait?: RunPose) {
  const { stance: { armTime, armStep }, e } = rig;
  speed = clamp(speed, 0, 1);
  const a = clamp(swing, 0, 1), elapsed = time - armTime[e];
  // How far the arms and palms may turn in one step.
  armStep[e] = elapsed > 0 && elapsed < .12 ? elapsed * swivelRate : Infinity;
  armTime[e] = time;
  swordsmanPose(rig, time, speed, gait?.phase ?? time * 10 + heroRhythm, a, side < 0 ? -1 : 1, cutProgress(a, gait?.special),
    swing < 0 ? 0 : Math.sin(Math.PI * a), hurt, gait);
  const wheel = gait?.wheel;
  fitGrips(rig, wheel ? wheelPalmRoll(wheel, e) : 0, wheel ? greatsword.pommel + .035 : undefined);
}

export function standingGuard(rig: HeroRig, time:number, side:number) {
  swordsmanPose(rig, time,0,0,0,side<0 ? -1 : 1,0,0,0);
  fitGrips(rig);
}
// Targets are in the root frame so planted boots and the supporting hand
// can hold the ground while the pelvis and shoulders push upward.
export function plantGetUpLimbs(rig: HeroRig, boots:Vector3[], soles:Quaternion[], hands:Vector3[], blade:Quaternion,
  elbowPoles?:Vector3[]) {
  const hip=rig.hip, weapon=rig.weapon;
  const rootRotation=rig.root.getWorldQuaternion(new Quaternion());
  const inParent=(p:Vector3,parent:Joint)=>parent.worldToLocal(rig.root.localToWorld(p.clone()));
  const orient=(node:Joint,rotation:Quaternion)=>{
    node.quaternion.copy(node.parent!.getWorldQuaternion(new Quaternion()).invert()).multiply(rootRotation).multiply(rotation);
  };
  for(let i=0;i<2;i++){
    const sign=i ? 1 : -1;
    solveLimb(rig.thighs[i],rig.shins[i],rig.feet[i].position,inParent(boots[i],hip),v([sign*.21,0,-1]));
    orient(rig.feet[i],soles[i]);
    const pole=elbowPoles ? elbowPoles[i].clone().applyQuaternion(rootRotation)
      .applyQuaternion(rig.spine.getWorldQuaternion(new Quaternion()).invert()) : v([sign,-.26,.52]);
    solveLimb(rig.arms[i],rig.forearms[i],rig.hold,inParent(hands[i],rig.spine),pole);
  }
  orient(weapon,blade);
  fitGrips(rig);
}
// Fit the opening between thumb and fingers to the shaft after both IK
// chains have solved. A hand leaving the sword rolls back into its cuff.
function fitGrips(rig: HeroRig, palmRoll = 0, lowerGrip = -.22){
  const { weapon, stance, e } = rig, armStep = stance.armStep[e];
  weapon.getWorldPosition(gripOrigin);
  gripAxis.copy(axisY).applyQuaternion(weapon.getWorldQuaternion(gripOrientation));
  for(let i=0;i<2;i++){
    const forearm=rig.forearms[i];
    palmAt(rig, i,palmDelta).sub(gripOrigin);
    const axial=clamp(palmDelta.dot(gripAxis),lowerGrip,.19);
    const distance=palmDelta.addScaledVector(gripAxis,-axial).length();
    const weight=1-smoothstep(distance,.025,.13);
    const turn=stance.gripTurns.at(e*2+i), previous=stance.swivels.grip.at(e*2+i);
    if(weight===0){turn.identity();previous.identity();stance.gripRolls[e*2+i]=0;continue;}
    gripX.copy(gripAxis).applyQuaternion(forearm.getWorldQuaternion(gripOrientation).invert())
      .multiplyScalar(i ? 1 : -1);
    const yaw=gloveBindYaw(i ? 1 : -1);
    const twist=Math.atan2(-gripX.z,gripX.x)-yaw;
    const signed=Math.atan2(Math.sin(twist),Math.cos(twist));
    const target=clamp(signed,-maxForearmRoll,maxForearmRoll)*weight;
    stance.gripRolls[e*2+i]+=clamp(target-stance.gripRolls[e*2+i],-armStep,armStep);
    gripY.copy(axisY).addScaledVector(gripX,-gripX.y);
    const clearance=gripY.length();
    if(clearance>.0001)gripY.divideScalar(clearance);
    else gripY.copy(axisX);
    if (palmRoll) gripY.applyAxisAngle(gripX, i ? palmRoll : -palmRoll);
    // Transport the previous palm around the handle. When the shaft and
    // forearm align, their cross product cannot define a thumb direction.
    if(Number.isFinite(armStep)){
      heldAxis.copy(axisX).applyAxisAngle(axisY,yaw).applyQuaternion(previous);
      palmFrame.setFromUnitVectors(heldAxis,gripX);
      previousGripUp.copy(axisY).applyQuaternion(previous).applyQuaternion(palmFrame);
      // Open the wrist on the incoming side of the sweep before the two
      // axes coincide. Its thumb can then travel around the shaft smoothly.
      const around=gripZ.crossVectors(heldAxis,gripX), sine=around.length();
      if(sine>.0001){
        around.divideScalar(sine);
        const ahead=Math.min(1.45,Math.atan2(sine,heldAxis.dot(gripX))*.1*swivelRate/armStep);
        const future=heldAxis.copy(axisY).applyAxisAngle(around,-ahead).projectOnPlane(gripX).normalize();
        let turnAhead=Math.atan2(gripX.dot(swivelCross.crossVectors(gripY,future)),gripY.dot(future));
        if(Math.abs(turnAhead)>2.85)
          turnAhead=Math.abs(turnAhead)*(gripX.dot(swivelCross.crossVectors(gripY,previousGripUp))<0 ? -1 : 1);
        const available=Math.acos(clamp(.08/Math.max(.001,clearance),-1,1));
        gripY.applyAxisAngle(gripX,clamp(turnAhead*.85,-available,available));
      }
      const strain=1-smoothstep(previousGripUp.y,.0,.55);
      swivelToward(previousGripUp,gripY,gripX,(1.2+3*strain)*armStep,gripY);
    }
    gripZ.crossVectors(gripX,gripY).normalize();
    gripOrientation.setFromRotationMatrix(gripFrame.makeBasis(gripX,gripY,gripZ));
    gripOrientation.multiply(palmFrame.setFromAxisAngle(axisY,-yaw));
    previous.identity().slerp(gripOrientation,weight);
    turn.copy(previous);
    // The hilt seats diagonally across a closed fist at the extreme of a
    // backhand. Keep the palm on its contact point and spare the wrist.
    gripY.copy(axisY).applyQuaternion(turn);
    const flex=Math.acos(clamp(gripY.y,-1,1));
    if(flex>wristFlex){
      const axis=gripZ.crossVectors(gripY,axisY).normalize();
      turn.premultiply(palmFrame.setFromAxisAngle(axis,Math.min(maxGripCant,flex-wristFlex)));
    }
  }
}
export function supportPalm(rig: HeroRig, out:Vector3){
  return palmAt(rig, 0,out);
}
export function palmAt(rig: HeroRig, i:number, out:Vector3){
  return rig.forearms[i].localToWorld(out.copy(rig.hold));
}
function swordsmanPose(
  rig: HeroRig,
  time: number,
  speed: number,
  phase: number,
  a: number,
  d: number,
  cut: number,
  load: number,
  hurt: number,
  gait?: RunPose,
) {
  // Every row that a stroke or a step has is the fighter's own.
  const e = gait?.e ?? 0;
  const carry = gait?.carry ?? 0,
    brace = gait?.brace ?? 0;
  const bank = gait?.bank ?? 0;
  const travel = gait?.travelAngle ?? 0;
  // Fold at both pelvis and rib cage; the neck counter-rotates to keep the gaze downrange.
  const launch = gait?.launchPose;
  const evade = gait?.evadePose;
  const evadeWeight = evade?.weight ?? 0;
  // A backstep carries the body backward in the air. Its landing can stop
  // that velocity in one frame, while the chest continues through the slam.
  const lean = (gait?.lean ?? speed * 0.32) * (1 - evadeWeight);
  const gather = evade ? Math.sin(Math.PI * evade.phase) * evadeWeight : 0;
  const catchWeight = evade
    ? smoothstep(evade.phase, 0.57, 0.98) * evadeWeight
    : 0;
  const absorb = (evade?.settle ?? 0) * evadeWeight;
  const twist = evade?.lead === 0 ? -1 : 1;
  const planted = launch?.weight ?? 0,
    crouch = launch?.crouch ?? 0;
  const groundWeight = (1 - planted) * (1 - evadeWeight);
  const stride = Math.sin(phase) * speed * groundWeight;
  const skid = gait?.skid ?? 0;
  const whirl=gait?.whirl, orbit=whirl ? whirlStance(whirl, e) : 0;
  setWhirlwindBlade(rig, whirl ? whirlWeight(whirl, e) : 0);
  const entry=gait?.galeEntry, ease=entry ? undefined : gait?.ease?.entry, upper=entry ?? ease;
  if (ease) frameEntry(ease, e, time, rig.root.rotation.y, gait!.ease!.age);
  if (entry) frameEntry(entry, e, time, rig.root.rotation.y, whirl && whirlEntryAge(whirl, e));
  if (whirl) updateFeet(whirl.feet, e, rig.root,whirl.age[e],whirl.angle[e],whirl.direction[e]);
  const stepAngle=whirl ? whirl.feet.phase[e]*2*Math.PI : 0;
  const bladeBearing=whirl ? whirl.bearing[e]+whirl.direction[e]*(.07+.12*Math.sin(stepAngle-.9)) : 0;
  const wheel = gait?.wheel;
  const raisedHilt = wheel ? wheelRaisedHilt(wheel, e) * (wheelRising(wheel, e) || wheelPassing(wheel, e) || wheelOverhead(wheel, e) ? 1 : .62) : 0;
  const wheelWeight = wheel ? wheelHandWeight(wheel, e) : 0;
  const passing = !!wheel && wheelPassing(wheel, e);
  const passWeight = passing ? wheelStrokeWeight(wheel, e) : 0;
  const handSpacing = .181 + (.071 - .033*passWeight) * wheelWeight * (1 - .44 * raisedHilt);
  // The shoulder girdle rises with the overhead grip. The arm sockets
  // descend to their bind height as the hands cross the breastplate.
  for (const arm of rig.arms) arm.position.y = body.shoulderY - body.spineY + .047 * raisedHilt;
  const bodyLoad = armArc(gait?.special) || wheel ? 0 : load;
  const slash = gait?.slash;
  const pivotWeight=(!gait?.plant && !gait?.impact && !whirl) ? slash ? slash.pivotWeight[e] : 0 : 0;
  const redirect = gait?.redirect;
  const steering = redirect ? smootherstep(redirect.age[e],0,.13) : 0;
  const bladeSide = redirect ? clamp(Math.sin(redirect.yaw[e]+rig.root.rotation.y)/.76,-1,1) : 0;
  const sweepSpeed = redirect ? redirect.velocity.at(e).x/swordSpeedLimit : 0;
  const effort = steering*Math.abs(sweepSpeed);
  if (slash) {
    poseSteps(slash, e, a, cut, time);
    if (gait?.plant || gait?.impact) releaseContacts(slash, e, );
  }
  const mobile = smoothstep(speed,.03,.40);
  const lowerLoad = slash ? bodyLoad * (1 - .88*mobile) : bodyLoad;
  const across = Math.sin(travel);
  const directionWeight = (!gait?.special && !whirl && !evade && !launch && !gait?.pickup && !gait?.impact)
    ? mobile * (1 - skid) * (1 - .68 * Math.abs(gait?.spin ?? 0)) : 0;
  const guarded = !!(wheel || gait?.wheelGuard);
  const sidestep = guarded ? across * across * directionWeight : 0;
  const retreat = guarded ? Math.max(0, -Math.cos(travel)) * directionWeight : 0;
  const hipLead = (guarded ? .48 : 1.07) * across * directionWeight;
  const run =
    smoothstep(speed, 0.1, 0.92) *
    (1 - lowerLoad) * (1 - orbit) *
    (1 - 0.82 * skid) *
    groundWeight;
  const forward = Math.max(0, Math.cos(travel));
  const drive = run * forward;
  const plantWeight = gait?.plant?.weight ?? 0;
  const hip = rig.hip;
  hip.position.set(
    -0.006 - d * lowerLoad * (0.09 - 0.18 * cut),
    body.pelvisY -
      lowerLoad * (0.15 + 0.08 * brace) -
      run * 0.2 - .047 * sidestep - .025 * retreat -
      0.16 * plantWeight -
      0.1 * skid +
      0.028 * speed * Math.cos(phase * 2) * groundWeight -
      0.36 * crouch -
      0.16 * gather -
      0.085 * catchWeight -
      0.19 * absorb,
    body.pelvisZ - drive * 0.052 + 0.2 * crouch + 0.13 * gather,
  );
  hip.rotation.set(
    0.006 -
      0.17 * (launch?.drive ?? 0) -
      drive * 0.39 +
      0.32 * skid -
      0.42 * crouch +
      0.33 * gather -
      0.2 * absorb,
    -0.052 + hipLead + d * bodyLoad * (0.23 - 0.5 * cut) + twist * 0.2 * gather,
    -0.014 - d * bodyLoad * 0.08 + 0.36 * bank + 0.023 * stride,
  );
  rig.spine.rotation.set(
    -0.028 -
      lean * Math.cos(travel) * (1 - planted) -
      0.55 * crouch -
      drive * 0.27 -
      bodyLoad * (0.34 + 0.18 * carry) * (slash ? 1-.66*mobile : 1) +
      (gait?.impact ? 0 : hurt * 0.21) +
      0.2 * gather -
      0.18 * catchWeight,
    0.074 - .90*hipLead +
      d * bodyLoad * (0.82 - 1.38 * cut) +
      stride * 0.075 -
      twist * 0.38 * gather,
    0.014 +
      0.7 * bank +
      lean * Math.sin(travel) -
      d * bodyLoad * (0.1 + 0.09 * brace),
  );
  // Keep the left shoulder open as a single wheel settles. Squaring up
  // with the hilt still across the body drives the elbows into each other.
  const leftCatch = (wheel || gait?.wheelGuard) && (d > 0 ? a > .5 : a < .5)
    ? (1 - wheelWeight) * (1 - drive) * (1 - .56 * mobile) : 0;
  hip.rotation.y += .23 * leftCatch;
  rig.spine.rotation.y += .76 * leftCatch;
  if (slash && !wheel) {
    // Coil over the catching boot, cross the hips under the cutting edge,
    // then let the following leg collect the body's weight.
    const { coil, drive: thrust, catch: follow } = { coil: slash.coil[e], drive: slash.drive[e], catch: slash.catch[e] };
    const catchSide = slash.braceFoot[e] ? 1 : -1;
    const transfer = catchSide * (.095*coil + .040*thrust - .085*follow);
    hip.position.x += transfer*Math.cos(travel);
    hip.position.z -= transfer*across + .08*thrust - .055*coil;
    hip.position.y -= .082*coil + .047*follow;
    hip.rotation.x += .13*coil - .17*thrust;
    const turn = d*(.30*coil - .38*thrust - .18*follow)*(1-.65*Math.abs(across)*mobile);
    hip.rotation.y += turn;
    hip.rotation.z += .65*transfer;
    rig.spine.rotation.y -= .28*turn;
    rig.spine.rotation.x += .12*coil - .16*thrust;
    rig.spine.rotation.z -= 1.05*transfer;
  }
  const unwind = passing ? smootherstep(a,.41,.68) : 0;
  const follow = passing ? smootherstep(a,.67,.94) : 0;
  if (passing) {
    // Look around first, then turn the belt under the folded arms. Rise
    // off the pushing foot and drop into the new stance as the grip falls.
    const open = smootherstep(a,.12,.41);
    const weight = wheelWeight * passWeight;
    const load = weight * (1-open);
    const land = weight * (unwind - follow);
    const turn = d * weight;
    hip.position.y -= (.065*weight + .09*load + .034*raisedHilt + .105*land) * (1-.55*mobile);
    hip.position.x += d * (.066*load + .086*land) * (1-mobile);
    hip.position.z -= .084*land*(1-mobile);
    hip.rotation.y += turn * (-.18 + .48*open - .25*unwind);
    hip.rotation.x += .24*drive*weight - .10*load - .095*land;
    hip.rotation.z += d * (.085*load - .06*land);
    rig.spine.rotation.y += turn * (-.26 - .23*open + 1.08*unwind - .35*follow);
    rig.spine.rotation.x += (.68*lean*Math.cos(travel) + .19*drive)*weight
      + .075*raisedHilt - .27*land - .105*load;
    rig.spine.rotation.z += turn*(.18*raisedHilt - .10*unwind + .06*follow);
  }
  if (wheel && wheelSpinning(wheel, e) && !passing) {
    // Drop over the driving leg, then open the hips ahead of the hands.
    // Lift through the crossing and sit down again on the final plant.
    const turn = d * wheelWeight;
    const open = smootherstep(a, .15, .44);
    const release = smootherstep(a, .32, .67);
    const load = wheelWeight * (1 - open);
    const catchLeg = wheelWeight * smootherstep(a, .59, .81);
    hip.position.y -= (.068 * wheelWeight + .10 * load + .077 * catchLeg) * (1 - .5 * mobile);
    hip.position.x += d * .084 * (load - catchLeg) * (1 - mobile);
    hip.rotation.y += turn * (-.28 + .51 * open - .16 * release);
    hip.rotation.x += .23 * drive * wheelWeight - .14 * load;
    rig.spine.rotation.y += turn * (-.42 + .91 * release);
    rig.spine.rotation.x += (.70 * lean * Math.cos(travel) + .16 * drive) * wheelWeight
      + .17 * wheelReach(wheel, e) - .16 * catchLeg;
    rig.spine.rotation.z -= turn * .13 * wheelReach(wheel, e);
  } else if (wheel && passWeight < 1) {
    // One weight transfer for each pass. Before touchdown the stance leg
    // carries the hips. Then let the rib cage keep travelling over the plant.
    const weight = wheelWeight * (1-passWeight);
    const rewind = wheelRewind(wheel, e), crossed = lerp(wheelTransfer(wheel, e), 1, rewind);
    const settle = wheelSettle(wheel, e) * (1-passWeight);
    const support = (slash ? slash.lead[e] : Number(d > 0)) ? 1 : -1;
    const shift = support * weight * (.21 * crossed - .105) * (1 - pivotWeight) * (1 - mobile);
    const wind = smootherstep(a, .04, .24) * (1 - crossed) * (1-passWeight);
    // A straight strike has hardly any turn in it.
    const straight = wheelThrusting(wheel, e) || wheelOverhead(wheel, e) || wheelPommel(wheel, e), lunge = wheelLunge(wheel, e), tip = wheelTip(wheel, e);
    const turn = d * weight * (wheelThrusting(wheel, e) ? .55 : straight ? .35 : 1);
    const hips = lerp(smootherstep(a, .14, .45), 1, rewind);
    const chest = lerp(smootherstep(a, .34, .62), 1, rewind);
    const recover = lerp(smootherstep(a, .66, .95), 1, rewind);
    hip.position.x += shift * Math.cos(travel);
    hip.position.z -= shift * across + .085 * settle - .035 * wind;
    // Load before a rising cut, then extend through the crossing. A
    // descending cut carries the weight down into the receiving leg.
    const lift = wheelRising(wheel, e) ? .06 * (settle - wind) : -.035 * settle;
    hip.position.y -= (.104 * weight + .08 * settle - .067 * wind - lift) * (1 - .52 * mobile);
    hip.rotation.y += turn * (-.37 + .81 * hips - .07 * recover);
    hip.rotation.z += .38 * shift;
    hip.rotation.x += .26 * drive * weight - .13 * settle;
    rig.spine.rotation.y += wheelChestAim(wheel, e) + turn * (-.37 + 1.06 * chest - .32 * recover);
    rig.spine.rotation.z += turn * (.15 * chest - .075) - .78 * shift;
    rig.spine.rotation.x += (.72 * lean * Math.cos(travel) + .23 * drive) * weight
      + .105 * wind - .15 * settle + 1.25 * lift;
    // Sit into the lunge with the back upright. Behind the overhead cut the
    // whole body dives past the front boot, and the chest goes first.
    hip.position.y -= weight * (.10 * tip + .13 * lunge);
    hip.position.z -= weight * (.10 * tip + .09 * lunge);
    hip.rotation.x -= weight * (.05 * lunge + .22 * tip);
    rig.spine.rotation.x -= weight * (.14 * lunge + .34 * tip);
    // He stretches up under the sword, and then the weight comes down with the
    // pommel. For somebody small he bends at the hips and the knees as well.
    const shove = weight * wheelShove(wheel, e);
    const stoop = weight * wheelStoop(wheel, e), tiptoe = weight * wheelTiptoe(wheel, e);
    hip.position.z -= .08 * shove - .06 * stoop + .10 * tiptoe;
    hip.position.y -= .03 * shove + .14 * stoop - .17 * tiptoe;
    hip.rotation.x -= .03 * shove + .12 * stoop;
    rig.spine.rotation.x -= .06 * shove + .24 * stoop - .08 * tiptoe;
    const coil = weight * wheelCoil(wheel, e);
    hip.position.y += .09 * coil;
    hip.position.z += .05 * coil;
    hip.rotation.x += .07 * coil;
    rig.spine.rotation.x += .22 * coil;
    rig.head.rotation.x -= .14 * coil;
    rig.head.rotation.x += .06 * shove + .16 * stoop;
    // Done. He straightens up.
    const tall = wheelTall(wheel, e);
    hip.position.y += .13 * tall;
    hip.rotation.x += .05 * tall;
    rig.spine.rotation.x += .17 * tall;
    rig.head.rotation.x += .06 * tall;
    // The looser he is, the more the whole trunk goes along.
    rig.spine.rotation.z += wheel.size[e] * turn * .16 * wheelReach(wheel, e);
  }
  const deep = wheel && gait?.deep ? gait.deep * (1 - .45 * mobile) : 0;
  if (wheel && deep) {
    // Into an attack. He sinks out of its line, towards the side where the sword
    // is, and after the blow he goes on down, round and across to the other one.
    const through = smootherstep(a, .40, .60), more = wheelDeeper(wheel, e), before = deep * more.before * smootherstep(a, 0, .30) * (1 - through);
    const after = deep * more.after * through * (1 - smootherstep(a, .84, 1));
    hip.position.y -= .17 * before + .21 * after;
    hip.position.x += d * (.17 * before - .11 * after);
    hip.rotation.z -= d * (.12 * before - .07 * after);
    hip.rotation.x -= .12 * before + .16 * after;
    hip.rotation.y += d * .20 * after;
    rig.spine.rotation.z -= d * (.34 * before - .16 * after);
    rig.spine.rotation.x -= .10 * before + .30 * after;
    rig.spine.rotation.y += d * .34 * after;
  }
  // Lower the pelvis before the planted-foot solve so the knees flex
  // while the boots stay planted. Keep the gaze up as the trunk folds.
  const lowCut = wheel ? wheelLowCut(wheel, e) : 0;
  if (lowCut) {
    hip.position.y -= .16 * lowCut;
    hip.position.z += .035 * lowCut;
    rig.spine.rotation.x -= .20 * lowCut;
  }
  if (redirect) {
    // Carry the chest with the blade; the hips counterbalance the weight
    // over the outside boot as the hands brake and change direction.
    rig.spine.rotation.y += steering*(.48*bladeSide*Math.abs(sweepSpeed) - d*bodyLoad*(.82-1.38*cut));
    const catchLoad = steering*redirect.braking[e];
    hip.rotation.z += steering*.12*sweepSpeed + .14*catchLoad;
    hip.position.y -= .055*effort + .085*Math.abs(catchLoad);
    hip.position.x += .055*catchLoad;
    rig.spine.rotation.y -= .23*catchLoad;
  }
  rig.head.rotation.set(
    0.021 + .10 * lowCut +
      lean * 0.48 * Math.cos(travel) +
      drive * 0.43 +
      bodyLoad * 0.2 -
      0.37 * gather +
      0.3 * crouch,
    -0.07 - .54 * leftCatch - rig.spine.rotation.y * 0.27 - 0.025 * Math.sin(time * 1.8),
    -0.011,
  );
  if(slash && pivotWeight) {
    const support=slash.pivotFeet.support[e] ? 1 : -1;
    const loaded = wheel ? supportLoad(slash.pivotFeet, e) : 1;
    // Follow the actual loaded ankle as it travels around the pivot. At
    // the support exchange the load envelope fades out on both feet.
    const ankle = slash.pivotFeet.ankles.at(e * 2 + slash.pivotFeet.support[e]);
    hip.position.x += pivotWeight * loaded * lerp(.062 * support, .64 * clamp(ankle.x,-.38,.38), wheelWeight);
    hip.position.z += pivotWeight * loaded * wheelWeight * .32 * ankle.z;
    if (wheel) {
      // At the exchange, balance between the two feet. Snapping back to
      // the root here can lock the trailing knee and pop the pelvis up.
      const free = slash.pivotFeet.ankles.at(e * 2 + 1 - slash.pivotFeet.support[e]);
      const balance = pivotWeight * wheelWeight * (1 - loaded) * (1 - mobile);
      hip.position.x += balance * clamp(.28 * (ankle.x + free.x), -.16, .16);
      hip.position.z += balance * clamp(.28 * (ankle.z + free.z), -.16, .16);
    }
    if (wheel && wheel.spinWeight[e] && !passing) {
      // Sink onto the turning leg, letting the head look around first.
      // Bank into the turn and open the shoulders as the next foot lands.
      const step = wheel.spinWeight[e] * pivotWeight;
      const spin = step * (gait?.spin ?? 0);
      hip.position.y -= step * (.044 + .03 * loaded);
      hip.rotation.z += .12 * spin;
      rig.spine.rotation.y -= .28 * spin;
      rig.spine.rotation.z += .13 * spin;
      rig.head.rotation.y += .48 * spin;
    }
    if (!passing) {
      hip.position.y-=.047*pivotWeight;
      const lead=(gait?.spin ?? 0)*pivotWeight*(1 + .5*raisedHilt*loaded);
      hip.rotation.y+=.17*lead;
      rig.spine.rotation.y-=.25*lead;
      rig.head.rotation.y+=.20*lead;
    }
  }
  if (passing) {
    // Spot the target before the shoulders arrive and hold the gaze there
    // through the follow-through instead of looking along the pommel.
    rig.head.rotation.y += d * passWeight * (.91 - 1.36*unwind + .29*follow);
    rig.head.rotation.x += .18 * (unwind-follow);
    rig.head.rotation.z -= .12 * d * raisedHilt;
  }
  if (guarded) {
    // Steering, the open guard and a loaded pivot can all wind the trunk
    // in the same direction. Share the end of the turn with the pelvis.
    const ribs = rig.spine.rotation;
    const excess = ribs.y - clamp(ribs.y, -.85, .85);
    ribs.y -= excess;
    hip.rotation.y += .45 * excess;
    rig.head.rotation.y += .27 * excess;
  }
  const reachGround = gait?.landingReach ?? 0;
  const glide = (gait?.glide ?? 0) * (1 - reachGround), kick = gait?.airKick ?? 0;
  hip.rotation.x -= .24*glide + .14*kick;
  rig.spine.rotation.x -= .19*glide;
  rig.head.rotation.x += .27*glide;
  if(gait?.rage){
    rig.spine.rotation.x+=.075*gait.rage;
    rig.head.rotation.x+=.29*gait.rage;
  }
  if(gait?.pushed){
    // Two small hands on the forehead tip the head and bend the ribs back,
    // over boots that dig in and give way.
    const bent=gait.pushed;
    hip.position.y-=.06*bent;
    hip.position.z-=.09*bent;
    hip.rotation.x+=.10*bent;
    rig.spine.rotation.x+=.24*bent;
    rig.head.rotation.x-=.10*bent;
  }
  const walk=gait?.walk;
  if(walk){
    // Transfer the weight over the planted leg. The pelvis leads the
    // advancing leg and the shoulders turn gently in opposition.
    const shift=Math.sin(phase)*walk.weight, turn=Math.cos(phase)*walk.weight;
    hip.position.x-=.043*shift;
    hip.position.y-=walk.weight*(.054+.027*Math.cos(2*phase+.35));
    hip.rotation.y-=.095*turn;
    hip.rotation.z+=.031*shift;
    rig.spine.rotation.y+=.18*turn;
    rig.spine.rotation.z-=.053*shift;
  }
  const pickup=gait?.pickup;
  const fitting=pickup?.dressing;
  if(pickup){
    const w=pickup.weight;
    hip.position.y-=(fitting ? .68 : .57)*w;
    hip.position.z+=.065*w;
    hip.rotation.x-=(fitting ? .36 : .55)*w;
    rig.spine.rotation.x-=(fitting ? .61 : .82)*w;
    rig.spine.rotation.y+=.19*w;
    rig.head.rotation.x-=.23*w;
    if(fitting){
      const toward=fitting.holder ? -1 : 1;
      // Move the pelvis over the planted shoe before drawing the other knee up.
      hip.position.x+=toward*.09*fitting.footLift;
      rig.head.rotation.x-=.26*fitting.footLift;
      rig.spine.rotation.z-=toward*.16*w;
      rig.spine.rotation.x+=.05*fitting.stretch;
      rig.spine.rotation.y+=toward*.66*fitting.stretch;
      rig.head.rotation.x+=.20*fitting.stretch;
      rig.head.rotation.y-=toward*.48*fitting.stretch;
      rig.spine.rotation.y+=toward*.19*fitting.reach*fitting.lift;
      rig.head.rotation.y+=toward*.36*fitting.reach*fitting.lift;
    }
  }
  if (gait?.special) {
    // Open the chest under the raised blade. The pelvis starts the throw,
    // then the shoulders whip over it with the accelerating edge.
    const stroke = (a-cutStart)/(cutEnd-cutStart);
    const coil = smootherstep(a,0,cutStart)*(1-cut);
    const plantedWeight = 1-smootherstep(a,cutEnd+.05,1);
    const hipDrive = smootherstep(stroke,.12,.86)*plantedWeight;
    const shoulderDrive = cut*plantedWeight;
    const bend = gait.special === "backSlam" ? 1 : .70;
    hip.rotation.x += bend*(.08*coil - .43*hipDrive);
    rig.spine.rotation.x += bend*(.13*coil - .76*shoulderDrive);
    hip.position.z += .105*hipDrive;
    hip.position.y -= .115*hipDrive;
    rig.head.rotation.x += .18*shoulderDrive - .055*coil;
  }
  if(whirl){
    const catchLoad=.5+.5*Math.cos(stepAngle-.55);
    const overBoot=(whirl.feet.support[e] ? 1 : -1)*Math.sin(stepAngle*.5);
    // The pelvis drives toward the load while the shoulders hang back.
    // Tilt about the tangent to the blade so either flank can counterbalance it.
    const radialX=Math.sin(bladeBearing), radialZ=-Math.cos(bladeBearing);
    const tiltAxis=new Vector3(-radialZ,0,radialX);
    const yaw=new Quaternion();
    const pelvis=new Quaternion().setFromAxisAngle(tiltAxis,.17+.09*catchLoad)
      .multiply(yaw.setFromAxisAngle(axisY,-.55*whirl.bearing[e]+whirl.direction[e]*(.13+.24*Math.sin(stepAngle))));
    const chest=new Quaternion().setFromAxisAngle(tiltAxis,.54+.13*catchLoad)
      .multiply(yaw.setFromAxisAngle(axisY,-bladeBearing+whirl.direction[e]*.12*Math.sin(stepAngle-.7)));
    hip.position.x+=(radialX*.095+.085*overBoot)*orbit;
    hip.position.z+=radialZ*.095*orbit;
    hip.position.y-=(.145+.078*catchLoad)*orbit;
    hip.quaternion.slerp(pelvis,orbit);
    rig.spine.quaternion.slerp(pelvis.invert().multiply(chest),orbit);
    rig.head.rotation.x-=.44*orbit;
    rig.head.rotation.y+=whirl.direction[e]*(.15+.19*Math.sin(stepAngle+.4))*orbit;
  }
  const pistol=gait?.pistol;
  if(pistol){
    const {aim,sightPitch}=pistol, ours=1-pistol.free;
    const draw=pistol.draw*ours, reach=pistol.lead, kick=pistol.kick*ours, seat=pistol.seat*ours;
    // Turn the left shoulder into the shot regardless of which guard
    // the sword was in. Look down the sights independently of the chest.
    const chest=rig.spine, head=rig.head;
    // While the hand waits on the belt, that shoulder is drawn back.
    const waiting=pistol.lower*ours, turned=sweptTurn(pistol.sweep,pistol.coil);
    hip.rotation.y=lerp(hip.rotation.y,turned.hipWaits,waiting);
    chest.rotation.y=lerp(chest.rotation.y,turned.chestWaits,waiting);
    head.rotation.y=lerp(head.rotation.y,turned.headWaits,waiting);
    hip.rotation.y=lerp(hip.rotation.y+.11*draw,turned.hipAims,reach);
    chest.rotation.y=lerp(chest.rotation.y+.18*draw,turned.chestAims,reach)+turned.twist*kick;
    chest.rotation.x=lerp(chest.rotation.x,turned.lean,reach)+turned.rock*kick-.09*seat;
    chest.rotation.z=lerp(chest.rotation.z,-.045,reach);
    head.rotation.y+=.25*seat;
    head.rotation.x-=.30*seat;
    const gaze=new Quaternion().setFromEuler(
      new Euler(sightPitch,aim-rig.root.rotation.y,.22,"YXZ"));
    head.quaternion.slerp(hip.quaternion.clone().multiply(chest.quaternion).invert().multiply(gaze),reach);
    // The whole body goes with a blow, and only the head and hand with a slip.
    const knock=pistol.knock, way=pistol.knockWay, slip=pistol.slip;
    const bend=answer(pistol.sweep,pistol.coil), bends=waiting*(1-reach)*(1-knock)*(1-.5*smoothstep(speed,.10,.50));
    hip.position.y-=Math.max(bend.sink*waiting,.12*reach)+.07*knock;
    hip.position.x+=bend.hips*bends;
    if(bends){
      const over=new Quaternion().setFromEuler(new Euler(-bend.bow*bends,0,-bend.aside*bends)), upright=hip.quaternion.clone().multiply(chest.quaternion);
      chest.quaternion.premultiply(over.clone().premultiply(hip.quaternion.clone().invert()).multiply(hip.quaternion));
      // His eyes stay on whoever he means to shoot.
      const level=over.invert().premultiply(upright.clone().invert()).multiply(upright);
      head.quaternion.premultiply(new Quaternion().slerp(level,.75));
    }
    hip.position.z+=.07*waiting*(1-reach)-.07*reach+.17*kick+.10*knock*way;
    hip.rotation.y+=.26*knock*way;
    chest.rotation.y+=.62*knock*way;
    chest.rotation.x+=.20*knock*way;
    head.rotation.x-=.34*slip;
    head.rotation.y+=.40*slip;
  }
  const cast = gait?.bombCast;
  if (cast) {
    hip.position.x += .064*(cast.draw-cast.reach);
    hip.position.y -= .051*cast.draw;
    hip.rotation.z += .13*(cast.draw-cast.reach);
    hip.rotation.y += .14*cast.draw - .19*cast.reach;
    rig.spine.rotation.y += .34*cast.draw - .41*cast.reach;
    rig.spine.rotation.x -= .17*cast.reach;
  }
  const impact = gait?.impact;
  if (impact) {
    const { x, z, recoil, catch: braceStep } = impact;
    hip.position.x += x * (0.11 * recoil - 0.045 * braceStep);
    hip.position.z += z * (0.12 * recoil - 0.045 * braceStep);
    hip.position.y -= 0.065 * recoil + 0.14 * braceStep;
    hip.rotation.x += z * (0.18 * recoil - 0.1 * braceStep);
    hip.rotation.z -= x * (0.18 * recoil - 0.1 * braceStep);
    rig.spine.rotation.x += z * (0.41 * recoil - 0.22 * braceStep);
    rig.spine.rotation.z -= x * (0.43 * recoil - 0.24 * braceStep);
    rig.spine.rotation.y -= 0.22 * x * recoil;
    rig.head.rotation.x += z * 0.18 * recoil;
    rig.head.rotation.z -= x * 0.2 * recoil;
    if (impact.steps) {
      const step=impact.steps;
      const rock=(step.foot ? -1 : 1)*step.lift*step.weight;
      hip.position.x+=.061*rock;
      hip.position.y-=.075*step.weight*(1-step.lift);
      rig.spine.rotation.z+=.15*rock;
      rig.spine.rotation.y-=.17*rock;
    }
  }
  if (upper) {
    trackPoint(upper, e, upper.pelvis, e, hip.position);
    trackRotation(upper, e, upper.hips, e, hip.quaternion);
    trackRotation(upper, e, upper.chest, e, rig.spine.quaternion);
    trackRotation(upper, e, upper.head, e, rig.head.quaternion);
  }
  const feet = walk?.feet ?? rig.thighs.map((_, i) =>
    runningFoot(phase / (Math.PI * 2) + i * 0.5, speed),
  );
  // Stride displacement follows travel, but the two leg lanes and boot
  // headings belong to the pelvis. A reverse step never swaps left/right.
  const trackYaw = guarded ? .68 * hip.rotation.y + .18 * across * directionWeight : hipLead;
  const lateral = axisX.clone().applyQuaternion(hip.quaternion).setY(0).normalize();
  const soleYaws = feet.map((_,i) => {
    const pivot = slash ? d*(i === slash.braceFoot[e] ? .24 : .35)*(slash.coil[e]-slash.drive[e]) : 0;
    return trackYaw - (i ? 1 : -1)*(.12*(1-run) + .12*sidestep) + pivot;
  });
  // Down on one hip with a leg out in front, leaning back, like somebody who slides
  // into base. The leg underneath is on the side where the sword goes.
  const slid = wheel ? wheelSlide(wheel, e) : 0, folds = Number(d < 0);
  if (slid) {
    const turned = smootherstep(a, .42, .62);
    hip.position.set(lerp(hip.position.x, 0, slid), lerp(hip.position.y, .34, slid), lerp(hip.position.z, .10, slid));
    hip.rotation.x = lerp(hip.rotation.x, .34, slid);
    hip.rotation.y = lerp(hip.rotation.y, d * lerp(-.10, .22, turned), slid);
    hip.rotation.z = lerp(hip.rotation.z, d * .16, slid);
    rig.spine.rotation.x = lerp(rig.spine.rotation.x, .10, slid);
    rig.spine.rotation.y = lerp(rig.spine.rotation.y, d * lerp(-.42, .55, turned), slid);
    rig.spine.rotation.z = lerp(rig.spine.rotation.z, d * .05, slid);
    rig.head.rotation.x = lerp(rig.head.rotation.x, -.34, slid);
    rig.head.rotation.y = lerp(rig.head.rotation.y, d * lerp(.35, .30, turned), slid);
  }
  // Down to the knee that is on the side of the sword, bent over the hilt and leaning
  // into it. Then up through the legs and round after the blade.
  const kneel = wheel ? wheelKneel(wheel, e) : undefined, knelt = kneel?.legs ?? 0, back = Number(d > 0);
  if (kneel && (knelt || kneel.chest || kneel.thrown)) {
    const { chest, sunk, hit, thrown } = kneel;
    hip.position.set(lerp(hip.position.x, d * lerp(.07, .02, sunk), knelt), lerp(hip.position.y, lerp(.52, .40, sunk) - .03 * hit, knelt), lerp(hip.position.z, lerp(.20, .05, sunk) + .12 * hit, knelt));
    hip.rotation.x = lerp(hip.rotation.x, lerp(-.26, -.46, sunk) + .12 * hit, knelt) + .10 * thrown;
    hip.rotation.y = lerp(hip.rotation.y, -d * lerp(.48, .22, sunk), knelt) + d * .34 * thrown;
    hip.rotation.z = lerp(hip.rotation.z, 0, knelt);
    rig.spine.rotation.x = lerp(rig.spine.rotation.x, lerp(-.50, -.76, sunk) + .20 * hit, chest) + .22 * thrown;
    rig.spine.rotation.y = lerp(rig.spine.rotation.y, -d * lerp(.46, .24, sunk), chest) + d * .36 * thrown;
    rig.spine.rotation.z = lerp(rig.spine.rotation.z, -d * lerp(.10, .26, sunk), chest);
    rig.head.rotation.x = lerp(rig.head.rotation.x, lerp(.62, .86, sunk), chest);
    rig.head.rotation.y = lerp(rig.head.rotation.y, d * lerp(.72, .42, sunk), chest) + d * .20 * thrown;
  }
  // Solve each leg against its own ground contact; in flight both knees
  // may fold. The lead and trailing feet pass under the body's midline.
  const ankleTargets = rig.thighs.map((thigh, i) => {
    const sign = i === 0 ? -1 : 1;
    const reach = feet[i].reach * (gait?.strideScale ?? 1);
    // Gather the trailing heel underneath rather than kicking it high
    // behind the body on the return half of a shuffle or backward step.
    const gather = Math.max(sidestep, retreat);
    const lift = feet[i].lift * (1 - .50 * gather);
    feet[i].pitch *= 1 - .58 * sidestep - 1.22 * retreat;
    const plant = (slash ? 0 : bodyLoad) * (0.07 + 0.08 * brace + 0.1 * carry);
    const track = lerp(
      0.202,
      0.056,
      smoothstep(speed, 0, 0.68) * (1 - lowerLoad),
    ) + .16 * sidestep + .065 * retreat;
    const target = walk ? new Vector3(walk.feet[i].side,body.ankleY+lift,-reach) : new Vector3(
      sign * (track + (slash ? 0 : bodyLoad) * (0.055 + 0.07 * brace)) * Math.cos(trackYaw) -
        Math.sin(travel) * reach,
      body.ankleY + lift,
      -0.014 - sign * track * Math.sin(trackYaw) -
        sign * 0.041 * (1 - run) -
        Math.cos(travel) * reach +
        sign * d * plant,
    );
    if(pistol){
      // Standing still he spreads his feet: the left hip back while he waits,
      // and side on to the target once he aims. A blow costs him half a step.
      const ours=1-pistol.free, aims=pistol.lead, waits=pistol.lower*ours*(1-aims), stands=1-smoothstep(speed,.10,.34);
      target.x+=sign*(.12*waits+.03*aims)*stands;
      target.z+=((i ? -.15 : .17)*waits+(i ? .40 : -.27)*aims)*stands+(i ? 0 : .30*pistol.knock*pistol.knockWay);
    }
    if(whirl){
      target.lerp(whirl.feet.ankles.at(e * 2 + i),orbit);
    }
    const air = gait?.air ?? 0;
    if (launch?.pushFoot !== undefined) {
      const pushing = i === launch.pushFoot;
      const knee = launch.drive ?? 0;
      const contact = pushing ? (launch.contactWeight ?? 0) : 0;
      const bound = new Vector3(
        sign * 0.13,
        body.ankleY + (pushing ? 0.17 : 0.41) * knee,
        pushing ? 0.34 * knee : -0.4 * knee,
      );
      if (contact)
        bound.lerp(
          new Vector3(launch.contactX, body.ankleY, launch.contactZ),
          contact,
        );
      // Lower the leading heel into its first stance while the other leg
      // stays gathered. The hips transfer weight only after contact.
      const boundWeight = planted * (1 - reachGround);
      target.lerp(bound, boundWeight);
      feet[i].pitch = lerp(
        feet[i].pitch,
        pushing ? -0.65 * knee * (1 - contact) : 0.14 * knee,
        boundWeight,
      );
    }
    if (evade) {
      // Fold the front knee toward the chest. The other boot sweeps behind
      // the hips, then reaches down to catch the backward landing first.
      const front = i === evade.lead;
      const tuck = Math.sin(Math.PI * evade.phase);
      const reach = smootherstep(evade.phase, 0.46, 0.92);
      const bound = new Vector3(
        sign * (front ? 0.13 : 0.2),
        body.ankleY +
          (front ? 0.49 : 0.29) * tuck +
          (front ? 0.1 : 0) * reach * (1 - evade.settle),
        front ? -0.43 * tuck - 0.23 * reach : 0.38 * tuck + 0.35 * reach,
      );
      target.lerp(bound, evadeWeight);
      feet[i].pitch = lerp(
        feet[i].pitch,
        front ? 0.39 * tuck : -0.75 * tuck + 0.12 * reach,
        evadeWeight,
      );
    } else if (launch?.pushFoot === undefined) {
      target.y += Math.abs(air) * (i === 0 ? 0.32 : 0.19);
      target.z += air * (i === 0 ? -0.26 : 0.28);
      feet[i].pitch -= Math.abs(air) * 0.46;
    }
    const trailing = launch?.pushFoot !== undefined ? i === launch.pushFoot : i !== evade?.lead;
    target.y += (i===0 ? .19 : .06)*kick + (trailing ? .19 : .12)*glide;
    target.z += (i===0 ? -.23 : .20)*kick + (trailing ? .32 : .04)*glide;
    feet[i].pitch -= (trailing ? .44 : .16)*glide;
    if (gait?.special || cast) {
      const aloft = Math.min(1,Math.abs(air)*3)*(1-reachGround);
      const free = aloft*(1-(i === launch?.pushFoot ? launch?.contactWeight ?? 0 : 0));
      if (gait?.special) {
        const lead = launch?.pushFoot !== undefined || evade ? !trailing : i === Number(d > 0);
        const gatherBlade = load*(1-cut), dropBlade = load*cut;
        target.z += free*((lead ? -.20 : .16)*gatherBlade + (lead ? -.09 : .20)*dropBlade);
        target.y += free*((lead ? .18 : .10)*gatherBlade + (lead ? -.06 : .15)*dropBlade);
        feet[i].pitch += free*(lead ? .26 : -.32)*(gatherBlade+.7*dropBlade);
      } else if (cast) {
        const release = cast.reach-cast.draw;
        target.z += sign*.17*release*free;
        target.y += free*.12*(i ? cast.draw : cast.reach);
        feet[i].pitch -= free*.24*(i ? cast.draw : cast.reach);
      }
    }
    const spin = gait?.spin ?? 0;
    if (spin && !pivotWeight) {
      const crossing = i === (spin > 0 ? 0 : 1);
      target.y += (crossing ? 0.21 : 0.025) * Math.abs(spin);
      target.z += (crossing ? -0.18 : 0.11) * Math.abs(spin);
      feet[i].pitch -= (crossing ? 0.35 : 0.58) * Math.abs(spin);
    }
    if (redirect) {
      const catchLoad = steering*redirect.braking[e];
      const loaded = Math.max(0,sign*catchLoad);
      target.x += sign*.064*effort;
      target.x += sign*.09*loaded;
      target.z += sign*(.09*steering*sweepSpeed + .105*catchLoad);
      feet[i].pitch -= .15*Math.max(0,-sign*catchLoad);
    }
    if(fitting?.footLift && i===fitting.holder){
      target.x-=sign*.095*fitting.footLift;
      target.y+=.42*fitting.footLift;
      target.z-=.30*fitting.footLift;
      feet[i].pitch+=.30*fitting.footLift*(1-fitting.press);
    }
    if (slash && !impact)
      placeStep(slash, e, i, rig.root, target, feet[i], soleYaws[i], phase, speed, a, cut, travel, !gait?.plant, wheelWeight, trackYaw);
    if (slash && pivotWeight) target.lerp(slash.pivotFeet.ankles.at(e * 2 + i),pivotWeight);
    // A lunge and a dive are longer than any other step.
    const long = !!slash && !!(slash.thrust[e] || slash.dives[e]);
    if (guarded && !gait?.plant) {
      // A contact from before a turn may now be under the other thigh.
      // Guide it around the standing leg before solving knee extension.
      const lane = sign * (target.dot(lateral) - hip.position.dot(lateral));
      const width = clamp(lane, long ? -.08 : .055 + .04 * gather, (long ? .70 : .46) - .055 * sidestep);
      target.addScaledVector(lateral, sign * (width - lane));
    }
    const pivot = gait?.plant;
    if (pivot && pivot.foot === i) {
      target.x = lerp(target.x, pivot.x, pivot.weight);
      target.z = lerp(target.z, pivot.z, pivot.weight);
      target.y = lerp(target.y, body.ankleY, pivot.weight);
      feet[i].pitch *= 1 - pivot.weight;
    } else if (pivot) {
      target.x += sign * 0.15 * skid;
      target.y = lerp(
        target.y + 0.14 * pivot.weight,
        body.ankleY + 0.025,
        skid,
      );
      feet[i].pitch *= 1 - skid;
      target.z += -0.16 * pivot.weight + 0.44 * skid;
    }
    if (impact?.grounded && impact.steps) {
      const step=impact.steps;
      target.lerp(step.ankles[i],step.weight);
      feet[i].pitch=lerp(feet[i].pitch,step.foot===i ? -.29*step.lift : 0,step.weight);
    } else if (impact?.grounded) {
      if (i === impact.foot) {
        target.x += impact.x * 0.4 * impact.catch;
        target.z += impact.z * 0.4 * impact.catch;
        target.y += 0.21 * impact.lift;
        feet[i].pitch -= 0.32 * impact.lift;
      } else {
        const grip = impact.recoil * (1 - 0.7 * impact.catch);
        target.x = lerp(
          target.x,
          clamp(impact.supportX, -0.48, 0.48),
          grip,
        );
        target.z = lerp(
          target.z,
          clamp(impact.supportZ, -0.54, 0.54),
          grip,
        );
        target.y = lerp(target.y, body.ankleY, grip);
      }
    }
    if (entry) trackPoint(entry, e, entry.ankles, e * 2 + i, target);
    if (whirl && whirl.supportFoot[e]===i && whirlEntryAge(whirl, e)<.20) {
      const anchor=rig.root.worldToLocal(whirl.plant.at(e).clone());
      const grounded=1-smoothstep(anchor.y-body.ankleY,.025,.12);
      const reach=1-smoothstep(target.distanceTo(anchor),.14,.38);
      target.lerp(anchor,grounded*reach*(1-smoothstep(whirlEntryAge(whirl, e),.05,.20)));
    }
    if (slid) {
      // One boot goes first, on its heel. The other is folded in below the thigh.
      const folded = i === folds;
      target.lerp(folded ? inSlide.set(-sign * .03, body.ankleY + .03, hip.position.z - .24) : inSlide.set(sign * .17, body.ankleY + .05, hip.position.z - .84), slid);
      feet[i].pitch = lerp(feet[i].pitch, folded ? -1.15 : .62, slid);
    }
    if (knelt) {
      target.lerp(i === back ? inSlide.set(sign * .13, body.ankleY + .05, .44) : inSlide.set(sign * .17, body.ankleY, -.40), knelt);
      feet[i].pitch = lerp(feet[i].pitch, i === back ? -1.0 : 0, knelt);
    }
    const socket = thigh.position
      .clone()
      .applyQuaternion(hip.quaternion);
    let x = target.x - hip.position.x - socket.x,
      z = target.z - hip.position.z - socket.z;
    // Pull a trailing leg into its recovery step before a stale contact
    // can force the pelvis down to the level of the knee.
    const span = Math.hypot(x, z);
    const stride = lerp(long ? .72 : .54, .90, Math.max(slid, knelt));
    if (guarded && !gait?.plant && span > stride) {
      const scale = (stride + .12 * Math.tanh((span - stride) / .12)) / span;
      target.x += x * (scale - 1);
      target.z += z * (scale - 1);
      x *= scale;
      z *= scale;
    }
    const extension = body.thigh + body.shin - 0.0007;
    const vertical = Math.sqrt(
      Math.max(0, extension * extension - x * x - z * z),
    );
    hip.position.y = Math.min(hip.position.y, target.y + vertical - socket.y);
    return target;
  });
  for (let i = 0; i < 2; i++) {
    const sign = i === 0 ? -1 : 1,
      target = ankleTargets[i];
    target.sub(hip.position).applyQuaternion(hip.quaternion.clone().invert());
    const kneePole=new Vector3(sign * (0.22 - 0.205 * run), 0, -1);
    if (guarded) kneePole.applyAxisAngle(axisY, trackYaw - hip.rotation.y);
    if (slid) kneePole.lerp(i === folds ? inSlide.set(sign, .10, -.45) : inSlide.set(sign * .1, 1, -.3), slid);
    if (knelt) kneePole.lerp(i === back ? inSlide.set(sign * .1, -1, -.6) : inSlide.set(sign * .2, .5, -1), knelt);
    if (entry) trackPoint(entry, e, entry.kneePoles, e * 2 + i, kneePole);
    solveLimb(
      rig.thighs[i],
      rig.shins[i],
      rig.feet[i].position,
      target,
      kneePole,
    );
    const sole = new Quaternion().setFromEuler(
      new Euler(feet[i].pitch, soleYaws[i], 0, "YXZ"),
    );
    if (slash && pivotWeight) sole.slerp(slash.pivotFeet.soles.at(e * 2 + i),pivotWeight);
    if (whirl) sole.slerp(whirl.feet.soles.at(e * 2 + i),orbit);
    if (entry) trackRotation(entry, e, entry.soles, e * 2 + i, sole);
    rig.feet[i].quaternion
      .copy(hip.quaternion)
      .multiply(rig.thighs[i].quaternion)
      .multiply(rig.shins[i].quaternion)
      .invert()
      .multiply(sole);
  }
  // Carry the point above the outside shoulder. The hilt sits in front
  // of the sternum so neither wrist folds back into its forearm.
  const blade = new Vector3(
    0.48 + drive * .015 + .013 * stride,
    0.80 - drive * .08 + .012 * Math.abs(stride),
    0.32 + drive * .04 - .015 * stride,
  );
  const rightYaw = Math.atan2(blade.x, -blade.z);
  const rightPitch = Math.atan2(blade.y, Math.hypot(blade.x, blade.z));
  // The crossed grip catches the blade outside the left hip. Keep the
  // point out on that flank while the runner's stride continues beneath it.
  const {yaw:leftYaw,pitch:leftPitch}=leftBladeGuard;
  if (gait?.bladeTurn) gait.bladeTurn.rightGuard.at(e).set(rightYaw,rightPitch);
  // A completed cut parks the blade on the far side. That guard is the
  // starting pose for the return cut, even after movement or a long pause.
  const wind = smootherstep(a, 0, cutStart);
  // On a slam the weight stays on the tip briefly before the hands haul it free.
  const liftOff = gait?.special ? cutEnd + .16 * (1 - cutEnd) : cutEnd;
  const settle = smootherstep(a, liftOff, 1);
  const engagement = wind * (1 - settle);
  const guardSide = lerp(d*(1-2*settle),bladeSide,steering);
  // One continuous arc: coil beyond the shoulder, accelerate through
  // contact, then let the tip overshoot before settling in the far guard.
  const drivePhase = slashDrivePhase(a);
  const sweep = lerp(smootherstep(a, slashArc.start, slashArc.end),
    smootherstep(drivePhase, 0, 1), .20);
  const coil = Math.sin(Math.PI * wind);
  const overshoot = Math.sin(Math.PI * settle);
  const rightGuard=d>0 ? 1-sweep : sweep;
  const carryYaw=lerp(leftYaw,rightYaw,rightGuard);
  const attackYaw=d*Math.atan2(.61-drive*.34+.032*stride,-(.72+drive*.26-.027*stride))*(1-2*sweep);
  const onArc=smootherstep(a,0,cutStart)*(1-smootherstep(a,cutEnd,1));
  const followTravel = gait?.special ? .24 : .36+.12*carry;
  let yaw = lerp(carryYaw,attackYaw,onArc)+d*(.24*coil-followTravel*overshoot);
  const restPitch = lerp(leftPitch,rightPitch,rightGuard);

  const attackPitch = Math.atan(
    0.53 + 0.21 * carry - (0.85 + 0.39 * carry) * cut + 0.08 * brace,
  );
  // Between a cut and the left guard, the blade would lie along the left
  // forearm and fold its wrist. Carry it higher while that elbow goes past.
  const plainCut = !!slash && !gait?.special && !wheel;
  const clearing = plainCut ? (1-steering)*(d>0 ? smootherstep(a,.71,.91)*(1-smootherstep(a,.91,1.01))
    : smootherstep(a,0,.057)*(1-smootherstep(a,.057,.284))) : 0;
  const pitch = lerp(restPitch, attackPitch, engagement) + .58*clearing;
  if (d>0) yaw -= .44*clearing;
  blade.set(
    Math.sin(yaw) * Math.cos(pitch),
    Math.sin(pitch),
    -Math.cos(yaw) * Math.cos(pitch),
  );
  if (wheel) {
    wheelBlade(wheel, e, blade, d, rightYaw, rightPitch);
    if (kneel?.blade) {
      // It dips as he goes down, and comes up to meet their chest.
      const level = kneel.level - .12 * (1 - kneel.sunk), across = d * lerp(.20, -.06, kneel.sunk);
      blade.lerp(inSlide.set(across, Math.sin(level), -Math.cos(level)).normalize(), kneel.blade).normalize();
    }
    if (blade.y < 0) {
      // Budget the same vertical drop for the long graft. The point can
      // hang below the pommel without burying the extra length in the dirt.
      const slope = blade.y * greatsword.tip / rig.bladeTip.position.y;
      const flat = Math.sqrt((1 - slope * slope) / (1 - blade.y * blade.y));
      blade.set(blade.x * flat, slope, blade.z * flat);
    }
  }
  const special = gait?.special;
  const armAim = special === "backSlam" ? gait?.armAim ?? 0 : 0;
  const lift = special === "backSlam" ? wind ** 1.45 : wind;
  const moveWeight = lift * (1 - settle);
  const overhead = launch?.overhead ?? 0;
  // Carry the slab back over the crown. Its weight trails the hands on ascent.
  blade.lerp(new Vector3(d * 0.1, 0.82, 0.56), overhead).normalize();
  if (evade)
    blade
      .lerp(new Vector3(guardSide * 0.68, 0.59, -0.43), evadeWeight)
      .normalize();
  if (special) {
    const elevation = 1.78 - 2.52 * cut;
    const path = new Vector3(
      Math.sin(armAim)*Math.cos(elevation),
      Math.sin(elevation),
      -Math.cos(armAim)*Math.cos(elevation),
    );
    blade.lerp(path, moveWeight).normalize();
  }
  if(whirl){
    const pitch=-.09+.12*Math.sin(stepAngle-.8);
    blade.lerp(new Vector3(Math.sin(bladeBearing),pitch,-Math.cos(bladeBearing)).normalize(),orbit).normalize();
  }
  if(cast)blade.lerp(new Vector3(d*.68,.54,.48).normalize(),Math.max(cast.draw,cast.reach)).normalize();
  // One hand holds the sword from the moment the other one leaves it.
  const oneHanded=pistol ? Math.max(pistol.lead,.9*pistol.lower*(1-pistol.free)) : 0;
  if(pistol){
    // Straight out to the side while he waits, and straight back behind the shot,
    // so that the sword and the pistol make one long line.
    const {lead,knock,slip}=pistol, waits=.94*pistol.lower*(1-pistol.free);
    // It swings against the other arm, as its counterweight.
    const round=aroundBack(pistol.sweep), down=ontoGrip(pistol.sweep), trails=lerp(lerp(.85,-.55,round),.10,down)-.60*pistol.coil;
    if(waits)blade.lerp(new Vector3(.92,answer(pistol.sweep,pistol.coil).dip,trails).normalize(),waits).normalize();
    if(lead)blade.lerp(new Vector3(.27,.16,.95).normalize(),lead).normalize();
    if(knock)blade.lerp(new Vector3(.72,-.30,-.62).normalize(),.85*knock*(1-engagement)).normalize();
    if(slip)blade.add(new Vector3(0,.10*Math.sin(29*time),.22*Math.sin(23*time)).multiplyScalar(slip)).normalize();
  }
  const guard=impact?.guard;
  if (guard) {
    blade.lerp(new Vector3(guardSide*.80,.46,-.31).normalize(),guard.weight);
    blade.lerp(guard.blade,guard.entry).normalize();
  }
  const dock=pickup?.fitPoint, dockWeight=dock ? pickup!.weight : 0;
  if(pickup && !dock)blade.lerp(new Vector3(.48,.81,.32),pickup.weight).normalize();
  const fitGem = pickup?.fitGem ?? 0;
  if (fitGem) blade.lerp(new Vector3(-.46,.81,-.36).normalize(),fitGem).normalize();
  if(fitting)blade.lerp(new Vector3(.83,.56,-.08).normalize(),fitting.engage).normalize();
  if(fitting?.parkSword){
    const slope=(groundY-.025-gloveSwordHilt.y)/rig.bladeTip.position.y;
    const planted=new Vector3(.86,0,.33).setLength(Math.sqrt(1-slope*slope));
    planted.y=slope;
    blade.lerp(planted,fitting.parkSword).normalize();
  }
  const dockRotation=dock && rig.root.getWorldQuaternion(new Quaternion()).invert().multiply(dock.rotation);
  if(dockRotation)blade.lerp(new Vector3(0,1,0).applyQuaternion(dockRotation),dockWeight).normalize();
  // Resolve the entire orientation before placing either hand. This carries
  // the blade's roll as well as its tip through the change of attack.
  const orbitBasis = whirl ? bladeFrame(blade,orbit,0,0) : undefined;
  if (orbitBasis && entry) {
    trackRotation(entry, e, entry.sword, e, orbitBasis);
    blade.set(0,1,0).applyQuaternion(orbitBasis);
  }
  if (redirect) poseRedirect(redirect, e, blade, rig.root.rotation.y);
  if (gait?.bladeTurn) applyBladeTurn(gait.bladeTurn, e, blade, rig.root.rotation.y, redirect ? swordSpeedLimit : strokeSpeedLimit(wheel ? wheelImpactPulse(wheel, e) : strikePulse(drivePhase)), !!wheel && wheelDownright(wheel, e));
  const torso = hip.quaternion.clone().multiply(rig.spine.quaternion);
  const inChest = torso.clone().invert();
  const bladeInChest = blade.clone().applyQuaternion(inChest);
  const grasp = wheel ? wheelReach(wheel, e) : smootherstep(load, 0.02, 0.63);
  const leftGuard = (1-guardSide)*.5;
  const wrist = new Vector3(
    .137 - .295*leftGuard + .009*stride,
    body.shoulderY - body.spineY - .14 - .003*leftGuard + .009*Math.sin(phase)*speed,
    -.345 + .035*leftGuard - .012*stride,
  );
  // During a sprint the chest pitches almost horizontal. Carry the hilt
  // below and ahead of the shoulder so the folded arm clears the backplate.
  const sprintCarry = drive * (1 - (gait?.impact?.recoil ?? 0));
  if (sprintCarry > 0) {
    const runningGrip = new Vector3(
      -.028 - .303*leftGuard, -.20 - .075*leftGuard + .01*Math.cos(phase),
      -.34 + .244*leftGuard - .012*stride,
    ).applyQuaternion(inChest).add(rig.arms[1].position);
    wrist.lerp(runningGrip, sprintCarry);
  }
  // Attacks place the hilt themselves, and so does the end of a wheel. An
  // ordinary cut hands over to the guard at its own pace: each arm in turn
  // leaves or takes up its place around the chest, so they never tangle.
  const settled = (1-steering)*(1-wheelWeight)*(1-leftCatch);
  const parked = (arrive:readonly [number,number], leave:readonly [number,number]) => settled*(
    !plainCut ? leftGuard*(1-engagement) : d>0 ? smootherstep(a,...arrive) : 1-smootherstep(a,...leave));
  const restingLeft = parked([.76,.905],[.17,.73]);
  if (plainCut) {
    const held = d>0 ? smootherstep(a,.61,.85)*(1-smootherstep(a,.85,1.02)) : smootherstep(a,0,.042)*(1-smootherstep(a,.042,.437));
    wrist.addScaledVector(v(d>0 ? [.028,.067,.205] : [.042,.028,.052]),settled*held);
  }
  // With the sword on the left, both arms have to come around the front of
  // the breastplate. Hold the hilt far enough out for them to do it.
  wrist.addScaledVector(v([-.025-.053*drive,.092+.057*drive+.177*drive*(1-drive),-.166+.055*drive]),restingLeft);
  wrist.lerp(
    new Vector3(
      0.012 + d * (0.138 - 0.235 * cut),
      0.24 + 0.074 * (1 - cut),
      -0.278 - 0.094 * cut,
    ),
    grasp,
  );
  wrist.z -= .035 * leftCatch;
  if (wheel) poseWheelGrip(wheel, e, wrist, bladeInChest, handSpacing, d);
  // The pommel against the back foot.
  if (kneel?.hands) wrist.lerp(rig.spine.worldToLocal(rig.root.localToWorld(inSlide.set(d * .30, .14, .40).addScaledVector(blade, handSpacing + .10))), kneel.hands);
  if (redirect) {
    const catchGrip = new Vector3(.17*bladeInChest.x,-.20+.06*bladeInChest.y,-.32);
    catchGrip.addScaledVector(rig.arms[0].position,.5).addScaledVector(rig.arms[1].position,.5);
    wrist.lerp(catchGrip,steering);
  }
  wrist.lerp(new Vector3(0.034, 0.947, -0.115), overhead);
  if (evade)
    wrist.lerp(
      new Vector3(-guardSide * 0.09, 0.41, -0.32),
      evadeWeight,
    );
  if (special)
    wrist.lerp(
      new Vector3(0.005, 0.947 - 0.827 * cut, -0.16 - 0.23 * cut),
      moveWeight,
    );
  if (guard) {
    wrist.lerp(new Vector3(.07,.32,-.30),guard.weight).lerp(guard.grip,guard.entry);
  }
  if(slash && !whirl && !special && !guard && !pickup){
    // Clear the breastplate with both fists before solving either arm.
    const supportX=wrist.x-handSpacing*bladeInChest.x;
    const leadFront=-.27+.14*smoothstep(Math.abs(wrist.x),.08,.26);
    const supportFront=-.27+.14*smoothstep(Math.abs(supportX),.08,.26);
    const limit=Math.min(leadFront,supportFront+handSpacing*bladeInChest.z);
    wrist.z+=Math.min(0,limit-wrist.z)*Math.max(engagement,steering);
  }
  const leftReach=rig.arms[0].position.clone().addScaledVector(bladeInChest,handSpacing);
  const reach=body.upperArm+body.gripBelowElbow-lerp(.018,.006,orbit);
  if(whirl){
    // The two reach spheres intersect in a circle. Its outer edge lets both
    // arms carry the hilt at length, including when the left shoulder leads.
    const shoulders=rig.arms[1].position.clone().sub(leftReach);
    const center=leftReach.clone().addScaledVector(shoulders,.5);
    const armLength=reach-.002-.006*(.5+.5*Math.cos(stepAngle));
    const radius=Math.sqrt(armLength*armLength-.25*shoulders.lengthSq());
    shoulders.normalize();
    // Reach forward from the reclining chest even while the incoming edge
    // is still over the shoulder. The hilt then travels outside the armor.
    const outward=new Vector3(0,-.78-.09*Math.cos(stepAngle-.55),-1);
    outward.addScaledVector(shoulders,-outward.dot(shoulders)).setLength(radius);
    wrist.lerp(center.add(outward),orbit);
  }
  if (fitGem) wrist.lerp(new Vector3(.095,.12,-.21),fitGem);
  if(dock)wrist.lerp(rig.spine.worldToLocal(dock.grip.clone()),dockWeight);
  if (upper) trackPoint(upper, e, upper.grip, e, wrist);
  // In a two-hand grip the hilt has to sit inside both arm reach spheres.
  for (let i = 0; i < 3; i++) {
    const supportDelta = wrist.clone().sub(leftReach);
    if (supportDelta.length() > reach)
      wrist.copy(supportDelta.setLength(reach).add(leftReach));
    const leadDelta = wrist.clone().sub(rig.arms[1].position);
    if (leadDelta.length() > reach)
      wrist.copy(leadDelta.setLength(reach).add(rig.arms[1].position));
  }
  // Carry the sword low and outside the extended pistol arm.
  if(pistol){
    const hold=(x:number,y:number,z:number,weight:number)=>{
      if(weight)wrist.lerp(new Vector3(x,y,z).applyQuaternion(inChest).add(rig.arms[1].position),weight);
    };
    hold(.34,-.40,-.14,.94*pistol.lower*(1-pistol.free));
    hold(.22,-.40,.34,pistol.lead);
    hold(.36,-.34,-.16,.85*pistol.knock*(1-engagement));
  }
  const lowWheel = wheel && blade.y < 0;
  if ((special && a >= cutStart) || lowWheel) {
    const handHeight =
      rig.root.position.y +
      hip.position.y +
      rig.spine.position.clone().applyQuaternion(hip.quaternion).y +
      wrist.clone().applyQuaternion(torso).y;
    const floorSlope = clamp(
      (groundY + (lowWheel ? .12 : 0) - handHeight) / rig.bladeTip.position.y,
      -1,
      0,
    );
    // Lift from the actual contact angle. Blending the opposite guards alone
    // can rotate through the floor and pin the blade until the last frame.
    const liftingFromSlam = special && settle > 0;
    let liftSlope = liftingFromSlam
      ? Math.sin(lerp(Math.asin(floorSlope), restPitch, settle))
      : floorSlope;
    if (lowWheel) {
      // Ease into the clearance limit so the sweep tangent (and wrist
      // roll) stays continuous when a low pass skims the ground.
      const margin = .18 / rig.bladeTip.position.y;
      const overlap = Math.max(0, margin - Math.abs(blade.y - floorSlope));
      liftSlope = Math.max(blade.y, floorSlope) + overlap * overlap / (4 * margin);
    }
    if (blade.y < liftSlope || liftingFromSlam) {
      const flat = Math.hypot(blade.x, blade.z) || 1;
      const span = Math.sqrt(1 - liftSlope * liftSlope);
      blade.set((blade.x * span) / flat, liftSlope, (blade.z * span) / flat);
      bladeInChest.copy(blade).applyQuaternion(inChest);
    }
  }
  const swordBasis = orbitBasis ?? bladeFrame(blade,0,Math.max(overhead,special ? moveWeight : 0),armAim);
  if(dockRotation)swordBasis.slerp(dockRotation,dockWeight);
  if (entry && !whirl) trackRotation(entry, e, entry.sword, e, swordBasis);
  const hand = rig.hold;
  const rightElbow = new Vector3(0.42, -0.94, 0.16).lerp(
    new Vector3(1, -0.38, 0.44),
    grasp,
  );
  if (sprintCarry > 0)
    rightElbow.lerp(new Vector3(.27,-1,.44).applyQuaternion(inChest), sprintCarry);
  const leftElbow = new Vector3(-1, -.39, .3);
  // There the left elbow hangs outside the ribs, and the right one leads its
  // forearm across the chest. A straighter wrist would put both inside it.
  const freeArms = (1-grasp)*(1-overhead)*(1-evadeWeight)*(1-orbit)*(1-(guard?.weight??0))*
    (1-(pickup?.weight??0))*(1-Math.max(cast?.draw??0,cast?.reach??0,pistol?.draw??0,pistol?.knock??0));
  const aroundLeft = parked([.60,.86],[.09,.415])*freeArms, aroundRight = parked([.59,.765],[.56,1.47])*freeArms;
  // The left elbow reaches its place by dropping under the grip.
  const under = plainCut && d>0 ? settled*freeArms*smootherstep(a,.38,.55) : 0;
  leftElbow.normalize().lerp(v([1.96,-1.77,-.43]),under);
  rightElbow.lerp(v([-.12-.019*drive,.08,-.25]),aroundRight);
  leftElbow.lerp(v([.02+.13*drive,-.23+.132*drive,-.15-.06*drive]),aroundLeft);
  if (leftCatch) rightElbow.lerp(new Vector3(.75, -.55, -.8), leftCatch);
  if (wheel) {
    // The outside arm folds first. Both elbows stay on their own side of
    // the sternum while the lower hand rolls into the next pass.
    const spread = .80 + .16 * raisedHilt;
    rightElbow.lerp(new Vector3(spread, -.65 + 1.08 * raisedHilt, .24 - .4 * wheelSettle(wheel, e)), wheelWeight);
    leftElbow.lerp(new Vector3(-spread, -.69 + 1.19 * raisedHilt, .23 - .28 * wheelSettle(wheel, e)), wheelWeight);
    if (passing) {
      // The pommel elbow draws into the ribs as the sword arm opens.
      // Then the sword elbow folds across the chest to check the swing.
      rightElbow.lerp(new Vector3(.73, -.82 + .94*raisedHilt, .23 - .61*unwind),passWeight);
      leftElbow.lerp(new Vector3(-.84, -.96 + 1.18*raisedHilt, .31 + .28*unwind),passWeight);
    }
  }
  if (whirl) rightElbow.lerp(new Vector3(.72,-.65,.18),orbit);
  // Alone on the hilt, that arm hangs from its shoulder with the elbow behind it
  // and away from the ribs.
  const alone=oneHanded/.9;
  if(alone)rightElbow.lerp(new Vector3(.55,-.90,.85),Math.min(1,alone));
  if(fitting && (fitting.engage>0 || fitting.parkSword>0)){
    const h=fitting.holder, free=1-h, sign=h ? 1 : -1, weapon=rig.weapon;
    const rest=fitting.kind==="gale-gloves" ? gloveSwordHilt : undefined;
    // Present the sword arm across the chest. Both palms meet at the hilt
    // between cuffs, so the next fetching hand can leave it behind.
    const grip=wrist.clone().lerp(v([sign*.055*fitting.reach,.16,-.31]),fitting.engage);
    if(rest)grip.lerp(rig.spine.worldToLocal(rig.root.localToWorld(rest.clone())),
      fitting.parkSword*(1-fitting.engage));
    solveLimb(rig.arms[h],rig.forearms[h],hand,grip,v([sign*.62,-.76,.12]));
    const contact=fitting.grip.clone();
    if(fitting.kind==="gale-gloves")contact.y-=.24*(1-fitting.press);
    if(fitting.kind==="feathered-moccasins")contact.z-=.15*(1-fitting.press);
    wornAt(rig,fitting.mount,contact);
    rig.spine.worldToLocal(contact);
    const sweep=Math.sin(Math.PI*fitting.lift);
    if(fitting.kind==="feather-cloak"){
      contact.x-=.21*sweep;
      contact.y+=.31*sweep;
      contact.z-=.15*(1-fitting.press);
    } else if(fitting.kind==="cinder-bombs" || fitting.kind==="wheellock"){
      contact.x-=.10*sweep;
      contact.y+=.10*(1-fitting.press);
    }
    const destination=rig.spine.worldToLocal(fitting.target.clone()).lerp(contact,fitting.lift);
    destination.z-=.10*sweep;
    const support=grip.clone().addScaledVector(bladeInChest,-.181*(1-fitting.engage))
      .lerp(destination,fitting.reach);
    solveLimb(rig.arms[free],rig.forearms[free],hand,support,v([-sign*.83,-.58,.15]));
    // The sword leaves its usual hand: for the ground beside the fighter, so
    // both hands are free for the gauntlets, or for the hand that holds it.
    const at=rest ? rig.root.worldToLocal(palmAt(rig, h, new Vector3())).lerp(rest, fitting.parkSword)
      : rig.root.worldToLocal(rig.forearms[h].localToWorld(hand.clone()));
    const wrist1=torso.multiply(rig.arms[1].quaternion).multiply(rig.forearms[1].quaternion);
    rig.forearms[1].worldToLocal(rig.root.localToWorld(weapon.position.copy(at)));
    weapon.quaternion.copy(wrist1.invert().multiply(swordBasis));
    return;
  }
  rig.weapon.position.copy(hand);
  const guardWeight=(1-.50*leftCatch)*(1-.28*engagement)*(1-.87*wheelWeight)*(1-overhead)*(1-evadeWeight)*(1-orbit)*
    (1-(guard?.weight??0))*(1-(pickup?.weight??0))*(1-Math.max(cast?.draw??0,cast?.reach??0,pistol?.draw??0,pistol?.knock??0));
  const { stance } = rig, step = stance.armStep[rig.e], opening = lerp(Math.PI,.85,Math.max(engagement,steering));
  const swivel = (i: number) => {
    stance.swivels.opening[rig.e*2+i] = opening;
    return { pole: stance.swivels.pole.at(rig.e*2+i), step, opening };
  };
  // Between a walk and a sprint, straightening the wrist would tuck the
  // right elbow into the ribs.
  const jog = smootherstep(speed,.1,.3)*(1-smootherstep(speed,.6,.8));
  solveLimb(rig.arms[1], rig.forearms[1], hand, wrist, rightElbow,bladeInChest,guardWeight*(1-jog)*(1-aroundRight)*(1-Math.min(1,alone)),
    upper ? p=>trackPoint(upper, e, upper.elbow, e, p) : undefined,swivel(1));
  const support = wrist.clone().addScaledVector(bladeInChest, -handSpacing);
  if(pistol){
    const {draw,reach,kick,aim,sightPitch,sightHeight}=pistol;
    const handAtBelt=rig.spine.worldToLocal(pistol.grip.clone());
    // Solve the grip in the aiming frame. The leading eye is just behind
    // the sights, with a little elbow flex left to absorb the recoil.
    const shoulder=rig.arms[0].position;
    const yaw=aim-rig.root.rotation.y;
    const eye=new Vector3(-.034,.128,-.067).applyQuaternion(rig.head.quaternion)
      .add(rig.head.position).sub(shoulder).applyQuaternion(torso).applyAxisAngle(axisY,-yaw);
    const span=rig.forearms[0].position.length()+hand.length()-.0025;
    const across=clamp(eye.x,-.05,.20);
    const rise=clamp(eye.y-sightHeight+(span+eye.z)*Math.tan(sightPitch),-.025,.045);
    const forward=Math.sqrt(span*span-across*across-rise*rise);
    const line=new Vector3(across,rise+.30*kick,-forward+.20*kick)
      .applyAxisAngle(axisY,yaw).applyQuaternion(inChest).add(shoulder);
    handAtBelt.lerp(line,reach);
    handAtBelt.x-=.12*Math.sin(Math.PI*reach);
    // Out of the holster it goes round his ribs, not through them.
    handAtBelt.add(new Vector3(-.12*Math.sin(Math.PI*Math.min(1,1.3*reach)),0,0).applyQuaternion(inChest));
    leftElbow.lerp(new Vector3(-.56,-1,.12),draw);
    const inRoot=(x:number,y:number,z:number)=>new Vector3(x,y,z).applyQuaternion(inChest), {knock,knockWay,slip}=pistol;
    // The straight arm goes out to the front and round behind him, wide of the
    // cape. Then the elbow folds, sticks out there and holds the cape off that hip.
    const sweep=pistol.sweep, out=1-ontoGrip(sweep), way=.30+2.10*aroundBack(sweep);
    const arc=inRoot(-Math.sin(way),.16+.10*Math.sin(way),-Math.cos(way)).setLength(.985*span).add(shoulder);
    const onto=handAtBelt.lerp(arc,out*(1-reach)).add(inRoot(-.20*Math.sin(Math.PI*out)*(1-reach),0,0));
    support.copy(wrist).addScaledVector(bladeInChest,-handSpacing).lerp(onto,draw);
    // On its way to or from the sword it goes round the ribs.
    support.add(inRoot(-.34*Math.sin(Math.PI*draw)*out*aroundBack(sweep),0,0));
    // It trails the arm on the way round. At the grip it stays behind the chest,
    // however far that has turned, or it would bend the wrong way.
    // But it sticks out to the side, or the cape would hide the whole arm.
    leftElbow.lerp(new Vector3(-1,.05,.5).lerp(inRoot(-Math.cos(way),-.9,Math.sin(way)),out),draw*(1-reach));
    if(slip)support.add(inRoot(.07*Math.sin(37*time),.05*Math.sin(43*time),.09*Math.sin(31*time)).multiplyScalar(slip*draw*(1-reach)));
    if(knock){
      support.lerp(inRoot(-.86,.16,.42*knockWay).setLength(.97*span).add(shoulder),knock);
      leftElbow.lerp(inRoot(-.3,-1,.3),knock);
    }
  }
  if(pickup && !dock)support.lerp(rig.spine.worldToLocal(pickup.target.clone()),pickup.weight);
  if(cast){
    // The left palm comes off the grip, scoops at the belt and opens downrange.
    support.lerp(new Vector3(-.25,-.11,-.08),cast.draw);
    const reach=new Vector3(-.14+.52*Math.sin(cast.aim),.06,-.58*Math.cos(cast.aim))
      .applyQuaternion(inChest).add(rig.arms[0].position);
    support.lerp(reach,cast.reach);
  }
  if(fitGem) {
    const socket=amethystSeat.clone().applyQuaternion(swordBasis).applyQuaternion(inChest).add(wrist);
    support.lerp(socket,fitGem);
  }
  solveLimb(
    rig.arms[0],
    rig.forearms[0],
    hand,
    support,
    leftElbow,
    bladeInChest,guardWeight*(1-aroundLeft)*(1-under),upper ? p=>trackPoint(upper, e, upper.supportElbow, e, p) : undefined,swivel(0),
  );
  const native = torso
    .multiply(rig.arms[1].quaternion)
    .multiply(rig.forearms[1].quaternion);
  const weapon = rig.weapon!;
  weapon.quaternion.copy(native.invert().multiply(swordBasis));
  if (wheel) alignWheelEdge(wheel, e, weapon, swordBasis, blade, rig.bladeTip.position.y, d, time);
}