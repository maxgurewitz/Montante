import { Euler, MathUtils, Quaternion, Vector3 } from "three";
import { bestiary, crocForm, isFolk, jackalForm, type JackalMove, monkeyForm, monkeyThrow, ramForm, strikeBeat, timingOf, vultureForm, vultureSpit } from "./bestiary";
import type { V } from "./bodyParts";
import { beginBow, type Bow, poseBow } from "./bowPose";
import { apeFolk, hyenaFolk, ramFolk, wolfFolk } from "./beastfolk";
import { beastBind, vultureLip } from "./creatureSculpt";
import { jackalToeJoint } from "./jackalAnatomy";
import { advanceJackalTail, jackalGesture, placeJackalPaw, poseJackalTrunk } from "./jackalMotion";
import { crocPivot, crocSnout, crocTail, poseCrocArms, poseCrocTrunk, type CrocMoment } from "./crocPose";
import { poseWolfArms, poseWolfTrunk, type WolfMoment } from "./wolfPose";
import { folkStep, advanceFolk, armSwing, standFolk, swayFolk } from "./folkGait";
import { hangUpright, solveLimb } from "./limbs";
import { minotaurLip } from "./minotaur";
import { flingArms, settleBody, trailOf } from "./bodyWeight";
import { type Butt, poseButt } from "./ramButt";
import { Rig } from "./rig";
import { type Columns, missing } from "./rules/columns";
import type { archerBow, beastStride } from "./rules/schema";
import type { Joint, JointTable } from "./skeleton";
import { type Mood, moodArms, moodGaze, moodTail, moodTrunk } from "./moodPose";
import { mantleWing, vultureToeJoint } from "./turkeyVulture";
import { groundY } from "./world";

// How the animals of the bestiary stand, run and strike.
//
// A pose is worked out from an animal's columns. It reads the stride and the
// attack, writes the joints, and moves on what an animal has to remember until
// its next pose: its planted paws, its swinging tail and its bow.
const { clamp, damp, lerp, smoothstep, smootherstep: smooth } = MathUtils;
const v = (a: V) => new Vector3(...a);
const axisX = new Vector3(1, 0, 0), axisY = new Vector3(0, 1, 0);
const tailBase = new Vector3(), tailDir = new Vector3(), tailBind = new Vector3();
const tailFrame = new Quaternion(), tailInverse = new Quaternion();
const wristFrame = new Quaternion(), wristCorrection = new Quaternion(), parentFrame = new Quaternion();
const wristAngles = new Euler(), wristOffset = new Vector3(), palmAxis = new Vector3();

export class BeastRig extends Rig {
  readonly reptile: boolean;
  // How large this kind is. Its rows may still have the last wearer's.
  readonly size: number;
  readonly jaw: Joint;
  readonly neck?: Joint;
  // The links of a long back, and all those of a neck.
  readonly back: readonly Joint[];
  readonly throat: readonly Joint[];
  readonly hands: readonly Joint[];
  readonly thumbs: readonly Joint[];
  readonly fingers: readonly Joint[];
  readonly fingertips: readonly Joint[];
  readonly pasterns: readonly Joint[];
  readonly toes: readonly Joint[];
  readonly ears: readonly Joint[];
  readonly tail: readonly Joint[];
  readonly acidMouth?: Joint;
  readonly handStone?: Joint;
  readonly bow?: Bow;
  constructor(look: number, table?: JointTable, first?: number, at?: Vector3) {
    super(look, table, first, at);
    const { form } = this;
    const both = (kind: string) => [...this.all(kind + "-left"), ...this.all(kind + "-right")];
    this.reptile = form === 1;
    this.size = bestiary[look].size;
    this.jaw = this.one("jaw");
    this.throat = this.all("neck"); this.back = this.all("belly");
    [this.neck] = this.throat;
    this.hands = both("hand"); this.thumbs = both("thumb"); this.fingers = both("fingers"); this.fingertips = both("fingertips");
    this.pasterns = both("pastern"); this.toes = both("toes"); this.ears = both("ear"); this.tail = this.all("tail");
    if (form === vultureForm) this.acidMouth = this.one("acid-mouth");
    if (form === monkeyForm) this.handStone = this.one("hand-stone");
    if (form === jackalForm) this.bow = {
      stave: this.one("bow"), nocked: this.one("nocked"), releaseTip: this.one("release-tip"),
      limbs: this.all("bow-limb"), tips: this.all("bow-tip"), strings: this.all("bow-string"),
      gripContact: this.one("grip-contact"), fist: this.one("fist"), stampingFoot: this.one("stamping-foot"),
      armReach: this.forearms[0].position.length() + this.forearms[0].tip.length(),
      gesture: jackalGesture(undefined, 0), exitWeight: 0, hand: new Vector3(), drawHand: new Vector3(), drawElbow: new Vector3(),
    };
  }
}

// What an animal remembers from one pose to the next: a row of these columns.
export interface BeastMemory {
  readonly stride: Columns<typeof beastStride>;
  readonly archer: Columns<typeof archerBow>;
  e: number;
  // It runs as fast as it can, and is not in the middle of a leap.
  runs?: boolean;
}
export interface Recoil {
  readonly x: number;
  readonly z: number;
  readonly strength: number;
  readonly phase: number;
  readonly drop: number;
  readonly air: number;
  readonly interruptedSpit?: number;
}
export interface BeastMoment extends BeastMemory {
  time: number;
  // When the pose before this one was struck.
  last: number;
  // How far the attack has come, or -1, and the side it comes from.
  cycle: number;
  side: number;
  // The same for something thrown or spat.
  throwPhase: number;
  heavy: boolean;
  // The crocodile springs from a coil.
  coils?: boolean;
  // The wolf rakes with its claws, and does not pounce.
  claws?: boolean;
  spitYaw: number;
  // Animals of a kind breathe and step out of time with each other.
  rhythm: number;
  move?: JackalMove;
  aim?: Vector3;
  recoil?: Recoil;
  // How far a ram runs with its horns down, and whether it has missed so far.
  butt?: Butt;
  // How large its head is, next to how it was made.
  headSize?: number;
  // What it feels and does between its attacks.
  mood?: Mood;
  // How far above level it looks between its blows, so that its face is seen.
  gaze?: number;
}
// With opposite feet half a stride apart, each integer is a new plant.
export const stepCount = ({ stride, e }: BeastMemory, rhythm: number) => Math.floor(2 * stride.step[e] + rhythm / Math.PI);

// Which of them have a body on springs like this.
const weighs = (look: number) => look === ramFolk || look === wolfFolk || look === hyenaFolk;
const inPlace: Butt = { distance: 0, missed: false };
export function poseBeast(rig: BeastRig, m: BeastMoment) {
  strikePose(rig, m);
  if (m.gaze) lookUp(rig, m, m.gaze * moodGaze(m.mood));
  // It grows out of the neck, with all that hangs from it.
  if (m.headSize) rig.head.scale.multiplyScalar(m.headSize);
}
// The camera is high up, and sees little but the skull of a head held level. A
// strike has its own use for the head, and so has a blow that it takes.
const ahead = new Vector3(), facing = new Quaternion();
function lookUp({ head, form }: BeastRig, { cycle, throwPhase, recoil }: BeastMoment, gaze: number) {
  const { phase } = strikeBeat(form, Math.max(cycle, throwPhase, 0)), begins = form === ramForm ? 0 : .12;
  const calm = 1 - smooth(phase, begins, begins + .2) * (1 - smooth(phase, .82, 1)), hurt = recoil ? smooth(recoil.phase, 0, .15) * (1 - smooth(recoil.phase, .65, 1)) : 0;
  const level = Math.asin(clamp(ahead.set(0, 0, -1).applyQuaternion(head.getWorldQuaternion(facing)).y, -1, 1));
  // It still nods as it walks.
  head.rotateX(.8 * Math.max(0, gaze - level) * calm * (1 - hurt));
}
function strikePose(rig: BeastRig, m: BeastMoment) {
  const { stride, e, time, throwPhase: throwing } = m, { bow, handStone } = rig;
  m.last = stride.posedAt[e];
  stride.posedAt[e] = time;
  if (rig.acidMouth) return poseVulture(rig, m);
  const a = clamp(m.cycle, 0, 1), ram = rig.form === ramForm;
  if (bow) beginBow(bow, m, a);
  monsterPose(rig, m, throwing >= 0 || bow || ram ? 0 : a, m.side < 0 ? -1 : 1);
  if (ram && a > 0) poseButt(rig, m, a, m.side < 0 ? -1 : 1, m.butt ?? inPlace);
  if (bow) poseArcher(rig, m, bow);
  if (handStone) {
    handStone.visible = throwing >= .14 && throwing < monkeyThrow.release;
    if (throwing >= 0) poseStoneThrow(rig, throwing);
  }
}
// An animal that is too far away to be posed still walks. When it comes closer
// its feet, tail and bow start again from wherever it stands.
export function forgetPose({ stride, archer, e }: BeastMemory, bow: boolean) {
  stride.posedAt[e] = NaN;
  for (let i = 0; i < 4; i++) stride.paws.on[e * 4 + i] = 0;
  for (let i = 0; i < 2; i++) stride.hands.on[e * 2 + i] = 0;
  if (!bow) return;
  archer.lastMove.set(e, undefined);
  archer.interrupted.on[e] = 0;
}

// Layer a one-handed reach over the walking cycle. Keep the supporting
// feet (or raised hocks) planted as the hips drop and the back pitches.
export function graspBoot(rig: BeastRig, { stride: stepping, e }: BeastMemory, point:Vector3, reach:number, lift:number) {
  const hip=rig.hip, chest=rig.spine;
  const arm=rig.arms[1], fore=rig.forearms[1];
  const end=fore.tip.clone();
  const stride=.025*Math.sin(2*Math.PI*stepping.step[e]);
  const low=Math.min(hip.position.y,.72+.28*lift+stride*lift);
  const drop=(hip.position.y-low)*reach;
  for(let i=0;i<2 && drop>0;i++){
    const heel=rig.pasterns[i] ?? rig.feet[i];
    const aim=hip.worldToLocal(heel.getWorldPosition(new Vector3()));
    aim.add(v([0,drop,0]).applyQuaternion(hip.quaternion.clone().invert()));
    const planted=heel.getWorldQuaternion(new Quaternion());
    solveLimb(rig.thighs[i],rig.shins[i],heel.position,aim,v([i ? .18 : -.18,0,-1]));
    heel.quaternion.copy(heel.parent!.getWorldQuaternion(new Quaternion()).invert()).multiply(planted);
  }
  hip.position.y-=drop;
  chest.rotation.x+=(-1.53+.33*lift-chest.rotation.x)*reach;
  chest.rotation.z-=.26*reach;
  rig.head.rotation.x+=.19*reach;
  const a=arm.quaternion.clone(), b=fore.quaternion.clone();
  const local=chest.worldToLocal(point.clone());
  // The long wing and the bowman's free hand have articulated fingers.
  // Curl them around the ankle while the opposite arm balances the pull.
  if(rig.hands[1]){
    rig.hands[1].quaternion.slerp(new Quaternion(),reach);
    end.addScaledVector(rig.hands[1].tip.clone(),.46);
    rig.fingers[1].rotation.x=1.05*reach;
    rig.fingertips[1].rotation.x=.84*reach;
  }
  solveLimb(arm,fore,end,local,v([1,.22,.59]));
  arm.quaternion.slerp(a,1-reach);
  fore.quaternion.slerp(b,1-reach);
  return fore.localToWorld(end);
}

// The middle of an open mouth, in the frame of the skull. The lower lip hangs
// from the jaw, and starts where the two of them meet.
const lips: Record<number, Vector3> = { 0: v(minotaurLip), 1: new Vector3(0, .075, -1.02), [vultureForm]: v(vultureLip),
  [jackalForm]: new Vector3(0, .034, -.545) };
const lowerLip = new Vector3();
export function gapeCenter({ form, jaw }: BeastRig, out: Vector3) {
  const lip = lips[form];
  jaw.updateMatrix();
  return out.copy(lip).lerp(lowerLip.copy(lip).sub(jaw.shape.at).applyMatrix4(jaw.matrix), .5);
}

// Part the jaws for a cry. The sound decides how far, so this belongs to the
// screen: it is laid over a finished pose and the rules never see it.
export function openMouth(rig: BeastRig, voice: number, m: Pick<BeastMoment, "recoil" | "throwPhase">) {
  const { form, jaw, bow } = rig;
  if (form === 0) {
    // Keep the horn toss intact, but let a continuing roar hold the jaw
    // open through the follow-through and let short grunts part the lips.
    jaw.rotation.x = Math.min(jaw.rotation.x,-Math.min(.55,.78*(.04+.61*voice)));
  } else if (rig.acidMouth) {
    const gape = voice*(1-spitGape(m)), throat = rig.neck!.swell;
    throat.x += .075*gape;throat.z += .057*gape;
    jaw.rotation.x -= .42*gape;
    gapeCenter(rig, rig.acidMouth.position);
  } else if (bow) {
    const g = bow.gesture;
    // The head stays with the string hand while the bow is drawn.
    rig.head.rotation.x += .108*voice*(1-g.set);
    jaw.rotation.x = Math.min(jaw.rotation.x,-(.028+voice*(.70-.39*g.strain)));
    rig.neck!.swell.set(1+.102*voice,1,1+.084*voice);
    for (const [i,ear] of rig.ears.entries()) {
      ear.rotation.x += .29*voice;
      ear.rotation.z += (i===0 ? 1 : -1)*.093*voice;
    }
  }
}

export function advanceBeastFeet(rig: BeastRig, m: BeastMemory & { move?: JackalMove }, distance: number, dt: number, lateral = 0, forward = 1, rhythm = 0) {
  if (isFolk(rig.look)) return advanceFolk(rig, m, distance, dt, lateral, forward, rhythm);
  const { stride, archer, e } = m;
  if (rig.bow) {
    // A committed attack has its own stepping pattern. Driving the walk
    // cycle from the lunge as well makes the feet shuffle through contact.
    const yaw=rig.root.rotation.y, previous=archer.stepYaw[e];
    const yawDelta=missing(previous) ? 0 : yaw-previous;
    archer.stepYaw[e]=yaw;
    const arc=clamp(Math.atan2(Math.sin(yawDelta),Math.cos(yawDelta)),-5*dt,5*dt)*.34*rig.size;
    const pawTravel=m.move ? 0 : Math.hypot(distance,arc);
    if(pawTravel>0){
      const turn=-Math.expm1(-11*dt);
      stride.side[e]+=(lateral*distance/pawTravel-stride.side[e])*turn;
      stride.forward[e]+=(forward*distance/pawTravel-stride.forward[e])*turn;
      archer.pivotStride[e]+=(arc/pawTravel-archer.pivotStride[e])*turn;
    }
    distance=pawTravel;
  } else {
    stride.side[e] = lateral;
    stride.forward[e] = forward;
  }
  const velocity = distance / Math.max(0.001, dt);
  stride.weight[e] = damp(
    stride.weight[e],
    clamp(velocity / 2.8, 0, 1),
    rig.bow ? 9 : 14,
    dt,
  );
  stride.step[e] += distance / (stepLength(rig, m) * 2 * rig.size);
}
// How wide the bill opens for the stream.
function spitGape({ recoil, throwPhase }: Pick<BeastMoment, "recoil" | "throwPhase">) {
  const cycle = recoil?.interruptedSpit ?? throwPhase, {release} = vultureSpit;
  return (1-smooth(recoil?.phase ?? 0,0,.43))*smooth(cycle,.266,release-.005)*(1-smooth(cycle,.701,.842));
}
function poseVulture(rig: BeastRig, m: BeastMoment) {
  const { time, recoil, stride, e } = m;
  const cycle = recoil?.interruptedSpit ?? m.throwPhase, release = vultureSpit.release;
  const gait = stride.weight[e], beat = stride.step[e] + m.rhythm / (Math.PI * 2);
  const sway = Math.sin(beat * Math.PI * 2) * gait;
  const bob = Math.cos(beat * Math.PI * 4) * gait;
  const idle = Math.sin(3.3*time+m.rhythm);
  // The stream stops on contact, but an interrupted pose needs a few
  // frames to collapse or the spread arms teleport behind the back.
  const hit=recoil?.phase ?? 0;
  const casting=1-smooth(hit,0,.43);
  const flinch=smooth(hit,0,.135)*(1-hit)*(1-hit)*(recoil?.strength ?? 0);
  const twist = (recoil?.x ?? 0)*flinch;
  const gesture=(start:number,peak:number,hold:number,end:number)=>
    casting*smooth(cycle,start,peak)*(1-smooth(cycle,hold,end));
  // Swallow, rear up over the hocks, then drive the head forward. The jaw
  // opens before the first drop leaves and doesn't close on the last one.
  const load = gesture(0,.15,.15,.30);
  const rear = gesture(.10,.29,.30,release+.03);
  const brace = gesture(0,.23,.77,1);
  const heave = gesture(.285,release+.025,.735,.92);
  const gape = spitGape(m);
  const after = gesture(.71,.81,.81,.98);
  const pulse = Math.sin((cycle-release)*41)*heave;
  const scan = (1-brace)*(1-.8*gait);
  const hip = rig.hip, chest = rig.spine;
  hip.position.set(-.062*sway+.03*twist,
    .875+.032*bob-.107*load+.079*rear-.119*heave-.052*after+.012*idle+.013*pulse,
    .023+.082*rear-.094*heave+.076*flinch);
  const pitch = -.916-.12*gait-.187*load+.39*rear-.226*heave+.044*pulse+.027*idle+.33*flinch;
  chest.rotation.set(pitch,.092*sway+.038*idle+.29*twist,-.105*sway+.052*rear+.16*twist);
  rig.neck!.rotation.set(.68+.18*bob+.09*load+.263*rear-.34*heave-.07*after-.064*pulse-.37*flinch,
    .115*Math.sin(time*1.84+m.rhythm)*scan-.07*sway-.14*twist,.035*idle);
  // The gullet swells ahead of the lunge. Only expand the skin so the
  // jaw and the origin of the stream keep their anatomical positions.
  const swell = .29*rear+.14*load+.082*heave-.056*pulse;
  rig.neck!.swell.set(1+swell,1,1+.76*swell);
  rig.head.rotation.set(-pitch-rig.neck!.rotation.x-.033+.18*rear+.164*heave+
    .072*pulse-.18*after-.27*flinch, .29*Math.sin(time*2.08+m.rhythm)*scan-.04*idle,
    .20*Math.sin(time*2.71+m.rhythm)*scan+.13*rear-.043*pulse+.37*twist);
  rig.jaw!.rotation.x=-.023-.08*load-.105*rear-.91*gape-.082*pulse-.39*flinch;
  // Follow the centre of the gape instead of emitting from a fixed
  // point under the bill when the lower mandible swings down.
  gapeCenter(rig, rig.acidMouth!.position);
  rig.tail[0].rotation.set(.38+.087*bob+.20*rear-.40*heave-.06*pulse,-.18*sway-.22*twist,.1*sway);

  for(let i=0;i<2;i++){
    const side=i*2-1;
    mantleWing(rig.arms[i],rig.forearms[i],rig.hands[i],side,cycle,
      .08*side*sway+.025*idle+.05*bob,flinch,casting);
    // The wrist breaks open last. The long digits unfurl from the
    // knuckle outwards, then hook back under the folded wing.
    const delay=.012*side;
    const open=gesture(.215-delay,.39-delay,.72-delay,.945-delay);
    const clutch=gesture(.64-delay,.78-delay,.78-delay,.92-delay)+
      .23*scan*Math.sin(time*3.2+side+m.rhythm);
    rig.fingers[i].rotation.z=side*(-.36+.50*open-.35*clutch-.16*flinch+.09*pulse);
    rig.fingertips[i].rotation.z=side*(-.77+.54*open-.25*clutch-.17*pulse);
    rig.thumbs[i].rotation.set(.32*(1-open),side*.31*open,side*(-.48+.38*open));
    // The foot travels quickly on the return, then stays over its ground
    // contact for the longer loaded part of the stride.
    const t=(beat+i*.5)%1, stance=.57;
    const swing=clamp((t-stance)/(1-stance),0,1);
    const lift=Math.pow(Math.sin(Math.PI*swing),2)*gait;
    const travel=(t<stance ? .5-t/stance : smooth(swing,0,1)-.5)*stepLength(rig, m)*2*stance;
    const plant = gesture(.025+i*.079,.148+i*.079,.78+i*.056,.93+i*.056);
    const stepUp=Math.pow(Math.sin(Math.PI*plant),2);
    const contact = groundY+.063;
    const ankle = v([side*(.19+.116*plant+.033*lift)+travel*stride.side[e]*gait,
      contact+.168*lift+.085*stepUp,-.052-travel*stride.forward[e]*gait+side*.164*plant]);
    plantPaw(rig, m, i,ankle,gait*(1-smooth(t,.49,stance))*(1-brace),.24,contact);
    // The heel peels up first. Counter-rotate at the ball to keep the
    // pads planted until push-off, then curl them on the return step.
    const roll=.31*smooth(t,.44,stance)*(1-smooth(swing,0,.42))*gait*(1-brace);
    ankle.y-=vultureToeJoint[2]*Math.sin(roll);
    const hockPitch=.26+.27*heave+.21*load-.18*rear+.42*lift+.17*travel*gait;
    const foot=rig.feet[i], hock=rig.pasterns[i];
    ankle.sub(foot.position.clone().applyAxisAngle(axisX,hockPitch)).sub(hip.position);
    const thigh=rig.thighs[i], shin=rig.shins[i];
    solveLimb(thigh,shin,hock.position,ankle,v([side*.20,0,-1]));
    hock.quaternion.copy(thigh.quaternion).multiply(shin.quaternion).invert();
    hock.rotateX(hockPitch);
    foot.rotation.set(-hockPitch,side*-.195,0);
    foot.rotateX(-roll-.34*lift+.16*stepUp);
    rig.toes[i].rotation.x=roll+lift*(.27*smooth(swing,.35,.84)-.14);
  }
  // Keep the feet braced. Turn the shoulders with the wings, then reach
  // farther with the neck and bill. Carry vertical into each pitched joint's
  // parent space so the sideways sweep doesn't roll the head onto its side.
  const sweep=clamp(m.spitYaw,-1.15,1.15)*brace;
  if(sweep){
    const up=axisY.clone(), inverse=new Quaternion();
    const neck=rig.neck!;
    chest.turnAbout(up,.32*sweep);
    up.applyQuaternion(inverse.copy(chest.quaternion).invert());
    neck.turnAbout(up,.48*sweep);
    up.applyQuaternion(inverse.copy(neck.quaternion).invert());
    rig.head.turnAbout(up,.33*sweep);
  }
}
function stepLength({ look, bow }: BeastRig, { stride, e }: BeastMemory) {
  if(bow)return .51+.57*stride.weight[e];
  return (0.55 + 0.59 * stride.weight[e]) * bestiary[look].stride;
}
// Keep a loaded paw in world space while the pelvis translates and turns.
// Fade the constraint at toe-off, before the two-link limb runs out of reach.
function plantPaw(
  rig: BeastRig,
  m: BeastMoment,
  index: number,
  target: Vector3,
  weight: number,
  reach: number,
  contactY = groundY + (index < 2 ? (rig.bow ? .155 : .223) : .2),
) {
  const { stride: { paws }, e } = m, paw = e * 4 + index;
  if (weight <= 0) {
    paws.on[paw] = 0;
    return;
  }
  const world = rig.root.localToWorld(target.clone());
  const anchor = paws.at.at(paw);
  if (!paws.on[paw]) anchor.copy(world);
  paws.on[paw] = 1;
  anchor.y =
    rig.root.position.y +
    contactY * rig.root.scale.y;
  const drift = Math.hypot(anchor.x - world.x, anchor.z - world.z);
  const grip =
    weight *
    (1 -
      smoothstep(
        drift / rig.root.scale.x,
        reach * 0.72,
        reach,
      ));
  target.lerp(rig.root.worldToLocal(anchor.clone()), grip);
}
export function meleePoints(rig: BeastRig, points:Vector3[],side:number,tail:boolean,claws=false) {
  const { head, form, reptile }=rig;
  if(tail) {
    for(const [i,bone] of rig.tail.entries())bone.localToWorld(points[i].copy(bone.tip));
    return rig.tail.length;
  }
  if(claws) {
    for(const [i,fore] of rig.forearms.entries())fore.localToWorld(points[i].copy(fore.tip).multiplyScalar(1.12));
    return 2;
  }
  if(form===4 || form===monkeyForm) {
    const fore=rig.forearms[side>0 ? 1 : 0];
    fore.localToWorld(points[0].copy(fore.tip));
    fore.localToWorld(points[1].copy(fore.tip).multiplyScalar(.55));
    return 2;
  }
  if(form===ramForm) {
    head.localToWorld(points[0].set(0,.05,-.38));
    return 1;
  }
  if(form===0) {
    head.localToWorld(points[0].set(-.48,.26,-.29));
    head.localToWorld(points[1].set(.48,.26,-.29));
    head.localToWorld(points[2].set(0,.05,-.38));
    return 3;
  }
  if(rig.look===crocForm) {
    head.localToWorld(points[0].set(0,.09,crocSnout));
    head.localToWorld(points[1].set(0,.09,-.28));
    return 2;
  }
  head.localToWorld(points[0].set(0,.07,reptile ? -.89 : -.55));
  head.localToWorld(points[1].set(0,.04,-.19));
  return 2;
}
function monsterPose(rig: BeastRig, m: BeastMoment, a: number, side: number) {
  const { time, stride, archer, e } = m, { form, reptile, bow } = rig, g = bow?.gesture;
  const goat = form === 2,
    bull = form === 0,
    wolf = form === 3,
    hyena = form === 4,
    monkey = form === monkeyForm;
  const species = bestiary[rig.look];
  // Read the whole action before remapping the hyena's individual swipes.
  // Set both feet, then let the weight settle back between the shoulders.
  const timing = timingOf(rig.look === crocForm ? crocForm : form);
  const set = timing && a>0
    ? smooth(a,timing.plant*.52,timing.plant)*(1-smooth(a,timing.push,timing.unplant))
    : 0;
  const coil = set ? set*(.62+.38*smooth(a,timing.plant,timing.push)) : 0;
  const beatPose = strikeBeat(form, a);
  a = beatPose.phase;
  if (beatPose.beat % 2) side *= -1;
  const gait = stride.weight[e],
    phase = stride.step[e] + m.rhythm / (2 * Math.PI);
  const own = isFolk(rig.look), sway = own ? 0 : Math.sin(2 * Math.PI * phase) * gait;
  const { releaseAt, contactAt, recoverAt } = species;
  const wind =
    smooth(a, 0, releaseAt) * (1 - smooth(a, releaseAt, contactAt));
  const release =
    smooth(a, releaseAt, contactAt) * (1 - smooth(a, recoverAt, 1));
  const brace = Math.max(wind, release);
  const takeoff = clamp((a - releaseAt) / (recoverAt - releaseAt), 0, 1);
  const leaping = wolf || monkey;
  const arc = leaping ? 4 * takeoff * (1 - takeoff) : 0;
  const preload = leaping
    ? wind * (1 - smooth(a, releaseAt - 0.075, releaseAt))
    : wind;
  const height = monkey ? .49 : .56;
  const landing = leaping
    ? smooth(a, recoverAt - 0.015, recoverAt + 0.06) *
      (1 - smooth(a, recoverAt + 0.06, 1))
    : 0;
  const twist =
    smooth(a, releaseAt - 0.045, contactAt - 0.055) *
    (1 - smooth(a, recoverAt, 1));
  const follow =
    smooth(a, releaseAt + 0.025, contactAt + 0.02) *
    (1 - smooth(a, recoverAt + 0.045, 1));
  const hip = rig.hip;
  const breath = Math.sin(time * 3.4 + m.rhythm);
  const beat = 2 * Math.PI * phase;
  const gather = own ? 0 : wolf
    ? Math.cos(beat - 0.76)
    : Math.cos(2 * beat + (hyena ? 0.98 : 0.48));
  const flight = smooth(gait, 0.38, 0.9);
  const snap =
    smooth(a, (releaseAt + contactAt) / 2, contactAt) *
    (1 - smooth(a, recoverAt, 0.95));
  rig.jaw!.rotation.x = -(
    (bull ? .04 + .024 * breath : monkey && rig.look !== form ? .024 + .020 * breath : .095 + .045 * breath) +
    0.14 * gait +
    0.66 * wind +
    0.3 * release -
    0.55 * snap
  );
  if(bull)rig.jaw!.rotation.x=-Math.min(.55,.78*Math.max(-rig.jaw!.rotation.x,.04));
  const rebound =
    smooth(a, contactAt, recoverAt) * (1 - smooth(a, recoverAt, 1));
  if (reptile) {
    rig.neck!.rotation.set(
      0.28 + 0.7 * wind - 0.88 * release,
      -0.24 * sway + side * (0.48 * wind - 0.22 * release),
      0,
    );
  }
  hip.position.set(
    (bull ? 0.065 : 0.03) * sway +
      side * ((hyena ? 0.15 : 0.075) * wind - 0.06 * release),
    species.hip -
      0.12 * gait +
      (0.042 + 0.065 * flight) * gait * gather -
      (wolf ? 0.38 : bull ? 0.22 : 0.14) * preload -
      0.046 * release +
      0.008 * breath +
      0.015 * release +
      arc * height -
      0.32 * landing,
    0.065 * gait * gather + 0.18 * preload - 0.17 * twist + 0.08 * landing,
  );
  rig.spine.rotation.set(
    species.pitch -
      0.28 * gait +
      0.105 * gait * gather +
      (reptile ? -0.12 : 0.24) * wind -
      (reptile ? 0.45 : 0.31) * release,
    sway * (reptile ? 0.33 : 0.23) +
      side * ((hyena ? 0.68 : 0.29) * wind - (hyena ? 0.77 : 0.32) * follow),
    -0.07 * sway + side * (0.12 * wind - 0.16 * release),
  );
  rig.head.rotation.set(
    (reptile ? 0.79 : goat ? 0.31 : 0.43) +
      0.24 * gait -
      0.1 * gait * gather +
      0.37 * wind -
      0.3 * release,
    -0.49 * rig.spine.rotation.y + 0.055 * breath,
    0.04 * sway,
  );
  hip.rotation.set(
    0,
    side * (hyena ? 0.48 : 0.19) * (wind - twist),
    side * (hyena ? 0.23 : 0.1) * (wind - release),
  );
  rig.spine.rotation.x += arc * -0.48 - 0.22 * landing;
  // The skull leads a horn toss or a bite-and-shake.
  if (reptile)
    rig.head.rotation.x -= 0.81 * rig.neck!.rotation.x;
  if (hyena)
    rig.spine.rotation.z +=
      0.16 * sway + side * (0.28 * wind - 0.34 * release);
  if (bull) rig.spine.rotation.x += -0.27 * wind + 0.37 * rebound;
  if (wolf) rig.head.rotation.x += 0.31 - 0.1 * gait;
  if (hyena) rig.head.rotation.x += 0.19;
  // Those drawn anew hold their heads low, in front of their shoulders.
  const stoop = rig.look === ramFolk ? .30 : rig.look === apeFolk ? .30 : 0;
  if (stoop) {
    const low = stoop * (1 + .8 * smooth(gait, 0, .42)) * (1 - .55 * brace);
    rig.spine.rotation.x -= low;
    rig.head.rotation.x += .85 * low + (rig.look === ramFolk ? .12 : 0);
    hip.position.z += .22 * low;
  }
  if (rig.look === hyenaFolk) {
    // On the move it goes bent over, its back almost level and
    // its head hung out in front, and straightens somewhat to strike.
    const low = smooth(gait, 0, .42) * (1 - .55 * brace);
    // Even at rest the weight of its back bows it down.
    const bowed = .17 * (1 - low) * (1 - .6 * brace);
    rig.spine.rotation.x -= .46 * low - .10 * gait * low + bowed;
    rig.head.rotation.x += .40 * low - .16 * gait * low + .8 * bowed;
    hip.position.z += .11 * low + .24 * bowed;
    hip.position.y -= .05 * low;
  }
  if (reptile) hip.position.y -= 0.18;
  if (bull) rig.head.rotation.x += -0.58 * wind + 0.62 * follow;
  if (wolf) rig.spine.rotation.x += 0.22 * wind - 0.23 * release;
  if (hyena)
    rig.head.rotation.y +=
      side * 0.74 * Math.sin(20 * (a - contactAt)) * snap;
  // Sink onto the braking leg as the trunk continues over it. The paws
  // stay planted while the ribs and head finish the motion above them.
  if (!leaping) {
    hip.position.y -= (bull ? 0.19 : reptile ? 0.12 : 0.15) * rebound;
    hip.position.z -= (bull ? 0.16 : 0.1) * rebound;
    rig.spine.rotation.x -= (bull ? 0.19 : 0.13) * rebound;
  }
  const braking = smooth(a, contactAt, 1);
  const brakeStep = Math.sin(braking * Math.PI * 2);
  if (bull) {
    // Load the hind hoof with one horn low. The skull rolls up through
    // contact while the chest continues travelling over the leading hoof.
    hip.position.z += 0.24 * wind - 0.18 * release;
    hip.position.x +=
      side * (0.13 * wind - 0.17 * follow + 0.075 * brakeStep);
    rig.spine.rotation.z += side * (0.33 * wind - 0.41 * follow);
    rig.head.rotation.z += side * (0.24 * wind - 0.22 * release);
  } else if (reptile) {
    rig.neck!.rotation.y += side * (0.51 * wind - 0.76 * twist);
    rig.head.rotation.y += side * (0.4 * wind - 0.52 * twist);
    rig.spine.rotation.y += side * (0.22 * wind - 0.72 * follow);
    hip.rotation.y -= side * 0.42 * rebound;
    hip.position.y -= 0.12 * gait + 0.09 * wind;
  } else if (wolf) {
    hip.position.z += 0.26 * preload - 0.21 * arc;
    rig.spine.rotation.x -= 0.46 * preload;
    rig.spine.rotation.z += side * (0.26 * arc - 0.33 * landing);
  } else if (hyena) {
    hip.position.x += side * (0.14 * wind - 0.22 * follow);
    rig.spine.rotation.y += side * (0.25 * wind - 0.39 * follow);
    rig.head.rotation.y -= side * 0.32 * follow;
  }
  // Compress the hind legs under the leapers. Horns dip, the jaws draw
  // back and the smaller rakers load their striking shoulder.
  hip.position.y-=(monkey ? .14 : reptile ? .05 : .10)*coil;
  hip.position.z+=(bull || wolf ? .06 : .13)*coil;
  rig.spine.rotation.x-=(wolf ? .26 : .12)*coil;
  rig.head.rotation.x+=(bull ? -.16 : .13)*coil;
  if(reptile)rig.jaw!.rotation.x-=.18*coil;
  if (m.heavy) {
    // The bull sits into the hind hoof before driving its horns forward.
    // The crocodile winds its jaw and throwing shoulder to the biting side.
    hip.position.y-=wind*(bull ? .15 : .10);
    hip.position.z+=.12*wind-.10*release;
    rig.spine.rotation.x-=.19*wind;
    rig.head.rotation.x+=bull ? -.20*wind+.16*follow : .10*wind;
    rig.spine.rotation.y+=side*(bull ? .12 : .23)*(wind-follow);
  }
  let tailWhip=0;
  if (bull) {
    const charge=smooth(a,.31,.55)*(1-smooth(a,.71,.86));
    rig.spine.rotation.x-=.86*charge;
    rig.head.rotation.x+=.36*charge;
    hip.position.y-=.29*charge;
  } else if (reptile) {
    const coil=smooth(a,.53,.65), whip=smooth(a,.65,.84);
    // Only after a snap: the long one spends itself in its heavy attacks.
    // The long one turns from the hips, in crocPose.ts.
    tailWhip=own ? 0 : side*(1.22*coil-3.02*whip)*(1-smooth(a,.85,1));
    hip.rotation.y+=tailWhip;
  } else if (hyena) {
    const rake=smooth(a,releaseAt,recoverAt);
    const reach=smooth(a,.24,releaseAt)*(1-smooth(a,recoverAt,1));
    // The one with a person's body keeps its balance over its feet.
    const turned=own ? .62 : 1;
    // The hips are ahead of the ribs, which wind up against them and come round after.
    const led=own ? smooth(a,releaseAt-.11,recoverAt-.02) : rake, late=own ? smooth(a,releaseAt+.02,recoverAt+.03) : rake;
    hip.rotation.y=lerp(hip.rotation.y,side*turned*((own ? 1.06 : 1.08)*led-(own ? .52 : .54)),reach);
    rig.spine.rotation.y=lerp(rig.spine.rotation.y,side*turned*((own ? 1.62 : 1.46)*late-(own ? .70 : .52)),reach);
    if(own){
      rig.spine.rotation.z*=1-.72*brace;
      rig.spine.rotation.x+=.34*release;
      rig.head.rotation.x+=.18*release;
      // The weight goes over from foot to foot, the shoulder behind the claws drops,
      // and the jaws stay on whoever they are after.
      hip.position.x+=side*(.025-.05*led)*reach;
      hip.rotation.z+=side*(.07-.14*led)*reach;
      rig.spine.rotation.z+=side*(.17-.38*late)*reach;
      rig.head.rotation.y=lerp(rig.head.rotation.y,-.62*(hip.rotation.y+rig.spine.rotation.y),reach);
      rig.head.rotation.z-=side*(.16-.40*late)*reach;
    } else rig.head.rotation.y*=(1-reach);
  }
  // A moving archer bounds on a trailing and a leading hind paw. Retain
  // short alternating placements while pivoting in place with the bow.
  // Cadence comes from travel. Changing the time between footfalls
  // with speed made the trailing foot skip half a stride on takeoff.
  const bound=g ? (1-.84*Math.abs(archer.pivotStride[e]))*(1-.83*Math.abs(stride.side[e])) : 0;
  const lope=smooth(gait,.12,.67)*bound;
  if (g) {
    poseJackalTrunk(g,time,beat,gait,stride.side[e],lope,hip,rig.spine,rig.neck!,rig.head,rig.jaw!);
  }
  const long = rig.look === crocForm ? { stride, e, time, last: m.last, rhythm: m.rhythm, beat, gait, a, side, heavy: m.heavy, coils: !!m.coils } : undefined;
  const chestLean = long ? poseCrocTrunk(rig, long) : 0;
  const pack: WolfMoment | undefined = rig.look === wolfFolk ? { time, rhythm: m.rhythm, phase, gait, lope: stride.lope[e], a, side, claws: !!m.claws, forward: stride.forward[e], lateral: stride.side[e] } : undefined;
  const spring = pack?.claws ? .10 : pack ? .50 : height;
  if (pack) poseWolfTrunk(rig, pack, arc * spring);
  const hit = m.recoil;
  const flinch = hit
    ? hit.strength *
      (0.28 + 0.72 * smooth(hit.phase, 0, 0.14)) *
      (1 - smooth(hit.phase, 0.19, 0.85))
    : 0;
  const catchStep = hit
    ? hit.strength *
      smooth(hit.phase, 0.1, 0.48) *
      (1 - smooth(hit.phase, 0.62, 1))
    : 0;
  if (hit) {
    const bend = 0.44 * flinch - 0.18 * catchStep;
    hip.position.x += hit.x * (0.12 * flinch - 0.035 * catchStep);
    hip.position.z += hit.z * (0.12 * flinch - 0.035 * catchStep);
    hip.position.y +=
      hit.air * (1 - smooth(hit.phase, 0, 0.49)) -
      (0.1 + 0.14 * hit.drop) * flinch -
      0.11 * catchStep;
    hip.rotation.z -= hit.x * 0.19 * flinch;
    rig.spine.rotation.x += hit.z * bend - 0.22 * hit.drop * flinch;
    rig.spine.rotation.z -= hit.x * bend;
    rig.head.rotation.y -= hit.x * 0.3 * flinch;
    rig.head.rotation.x += hit.z * 0.17 * flinch;
  }
  if (m.mood) moodTrunk(rig, m, m.mood);
  // The ram's headbutt has its own, in ramButt.ts.
  if (weighs(rig.look) && !(rig.form === ramForm && m.cycle > 0)) settleBody(rig, m, 21 + (hyena ? 28 : 22) * Math.max(release, pack ? stride.lope[e] : 0, flinch) + (hyena ? 20 : 8) * wind, 1 - smooth(m.cycle, 0, .08));
  poseTail(rig, m, time,beat,gait,arc,g ? g.tension+g.knee : wind,
    g ? g.sweep-g.coil+.6*g.follow : side*release,tailWhip,long);
  const throwStance = smooth(m.throwPhase,.08,.37)*(1-smooth(m.throwPhase,.76,1));
  if (monkey) {
    const shift = throwStance*(1-2*smooth(m.throwPhase,.52,.71));
    hip.position.x += .085*shift;
    hip.position.z += .08*shift;
    hip.rotation.y += .25*shift;
    const scoop = smooth(m.throwPhase,0,.16) * (1-smooth(m.throwPhase,.17,.44));
    hip.position.y -= .23*scoop + .14*wind;
    rig.spine.rotation.x -= .29*scoop + .27*gait;
    rig.spine.rotation.y += side*(.40*wind-.73*follow);
    rig.head.rotation.x += .20*gait-.28*follow;
    if (own) {
      rig.spine.rotation.x += .26 * release + .10 * landing;
      rig.head.rotation.x += .62 * Math.max(release, landing) + .28 * follow;
    }
    rig.jaw!.rotation.x -= .26*wind;
  }
  if (own) {
    if (!long) swayFolk(rig, m, phase, (1 - brace) * (1 - stride.lope[e]));
    // Its legs are far too short to run at anyone. It throws its whole length forward, close to the ground.
    const sprung = clamp((a - releaseAt) / (timing.end - releaseAt), 0, 1), skim = 4 * sprung * (1 - sprung), hop = long?.coils ? .20 : .09;
    if (long && m.heavy) hip.position.y += hop * skim;
    standFolk(rig, m, phase, brace, long && m.heavy && a >= releaseAt && a < .65 ? { landed: sprung >= 1, share: sprung, arc: skim, height: hop, side }
      : leaping && a >= releaseAt ? { landed: a >= recoverAt, share: takeoff, arc, height: spring, side } : undefined, long && !m.heavy && a >= .55 ? [crocPivot(long, 0), crocPivot(long, 1)] : undefined);
  }
  const hipInverse = hip.quaternion.clone().invert();
  if (!own) for (let i = 0; i < 2; i++) {
    const sign = i === 0 ? -1 : 1,
      t = (phase + i * (g ? .5+.145*bound : wolf ? 0.5 - 0.25 * flight : hyena ? 0.42 : 0.5)) % 1,
      // A charging bull or crawling crocodile keeps a rear foot in contact.
      stance = g ? .597-.202*bound : bull || reptile ? 0.66 - 0.1 * flight : 0.62 - 0.22 * flight;
    const swingT = clamp((t - stance) / (1 - stance), 0, 1);
    const span = stepLength(rig, m) * stance;
    const reach =
      t < stance
        ? span * (1 - (2 * t) / stance)
        : span * (2 * smooth(swingT, 0, 1) - 1);
    const stepBlend =
      smooth(gait, 0, g ? .56 : .23) * (1 - brace * (bull || hyena ? 0.18 : 1)) * (1-set);
    const toeOff=g ? stepBlend*(1-Math.max(g.set,g.weight,g.coil))
      *smooth(t,.61*stance,stance)*(1-smooth(swingT,0,.34)) : 0;
    const lift =
      Math.pow(Math.sin(Math.PI * (swingT + .13*lope*Math.sin(Math.PI*swingT))), 1.4) *
      (rig.look === crocForm ? .42 : 1) * (0.16 + (goat ? 0.42 : reptile ? 0.2 : 0.34) * gait + .17*lope) *
      stepBlend;
    const aim = new Vector3(
      sign *
        ((bull ? 0.28 : reptile ? 0.24 : wolf ? 0.185 : hyena ? 0.17 : 0.15) +
          0.065 * brace) +
        reach * stepBlend * stride.side[e],
      groundY +
        (g ? .155-jackalToeJoint[2]*Math.sin(.41*toeOff) : .223) +
        lift +
        arc * (height + (sign === side ? 0.34 : 0.18)) +
        (sign === side && !leaping ? 0.11 * wind * (1-set) : 0),
      -reach * stepBlend * (stride.forward[e] + sign*(bow ? archer.pivotStride[e] : 0)) +
        arc * (sign === side ? -0.45 : 0.6) +
        sign * side * (0.08 + 0.19 * brace) * (1 - stepBlend),
    );
    if (throwStance>0) {
      aim.x += sign*.10*throwStance;
      aim.z += sign*.26*throwStance;
    }
    if (bull && a >= contactAt) {
      const footBeat = clamp(braking * 2 - (sign === side ? 0 : 1), 0, 1);
      aim.y += 0.29 * Math.sin(Math.PI * footBeat);
      aim.z -= 0.31 * Math.sin(2 * Math.PI * footBeat);
    }
    const inStance = t < stance ? 1 - smooth(t, stance * 0.82, stance) : 0;
    const brakingHoof = bull && a >= contactAt;
    const stanceGrip = brakingHoof
      ? braking < 0.5 === (sign !== side)
        ? 1
        : 0
      : leaping && a >= releaseAt && a < recoverAt
        ? 0
        : Math.max(inStance, sign !== side || leaping ? preload : 0, landing, set);
    const catching = hit && i === (hit.x >= 0 ? 1 : 0);
    if (hit && catching) {
      aim.x += hit.x * 0.37 * catchStep;
      aim.z += hit.z * 0.37 * catchStep;
      aim.y +=
        0.23 *
        hit.strength *
        Math.sin(Math.PI * clamp((hit.phase - 0.04) / 0.55, 0, 1));
    }
    const archerPlant=g && placeJackalPaw(aim,sign,g,inStance*stepBlend);
    plantPaw(rig, m, 
      i,
      aim,
      hit && !catching ? Math.min(1, flinch) : archerPlant ?? (a > 0 ? stanceGrip : 0),
      0.63,
    );
    // Gather the trailing paw after the world-space plant has accounted
    // for pelvis travel. A circling jackal keeps its feet on separate tracks.
    if (g) aim.x = sign * Math.max(.08, sign * aim.x);
    const foot=rig.feet[i], pastern=rig.pasterns[i];
    const roll=(-.72*Math.sin(2*Math.PI*swingT)+.26*smooth(t,stance*.65,stance)*
      (1-smooth(swingT,0,.45)))*stepBlend;
    // The hock yields on contact and extends at toe-off before the paw folds.
    const hock=g ? smooth(t,0,.11)*(1-smooth(t,.13,.36))*stepBlend : 0;
    const heelPitch=g ? .12+.92*roll+(.29+.42*lope)*hock+.56*g.knee*(i===1 ? 1 : 0)
      -.19*g.absorb+(i===1 ? -.29*g.hipTurn : .15*g.catchStep) : 0;
    if (pastern) {
      // Place the toes first. Subtract the raised hock-to-toes link, then
      // solve the stifle against that hock so the planted paw can bear weight.
      const heel=foot.position.clone().applyAxisAngle(axisX,heelPitch);
      aim.sub(heel);
    }
    aim.sub(hip.position).applyQuaternion(hipInverse);
    const ankle=pastern?.position ?? foot.position;
    solveLimb(rig.thighs[i],rig.shins[i],ankle,aim,v([sign*.13,0,-1]));
    foot.quaternion.copy(rig.thighs[i].quaternion).multiply(rig.shins[i].quaternion)
      .invert().multiply(hipInverse);
    if (pastern && g) {
      pastern.quaternion.copy(foot.quaternion);
      pastern.rotateX(heelPitch);
      foot.rotation.set(-heelPitch+.62*roll-.41*toeOff+(i===1 ? -.76*g.knee : -.24*g.braceLift),
        sign*(.14*g.set+.27*g.sweep)-.46*stride.side[e]*stepBlend,0);
      rig.toes[i].rotation.x=.48*toeOff+(i===1 ? .18*g.knee : 0);
      continue; // Hands and shoulders are solved against the stave after the feet settle.
    }
    foot.rotateX(roll);
  }
  if (pack) poseWolfArms(rig, pack, folkStep(rig, m), m);
  if (!g && !long && !pack) for (let i = 0; i < 2; i++) {
    const sign = i === 0 ? -1 : 1, swung = own ? armSwing(rig, m, phase, i) : undefined;
    const armDrive = swung ? 0 : -Math.cos(2 * Math.PI * (phase + i * 0.5 - 0.05)) * gait;
    const attacking = sign === side;
    rig.arms[i].position.z =
      (wolf ? 0.16 : reptile ? 0.095 : 0.055) * armDrive -
      (attacking ? 0.11 : -0.055) * release;
    const raise = bull
      ? 0.56
      : hyena
        ? attacking
          ? 0.75
          : 0.35
        : attacking
          ? reptile
            ? 0.78
            : 1.23
          : reptile
            ? 0.62
            : 0.53;
    rig.arms[i].rotation.set(
      0.12 +
        0.87 * armDrive +
        raise * wind +
        (bull
          ? 0.72
          : reptile
            ? -0.28
            : hyena
              ? 0.42
              : attacking
                ? 1.62
                : -0.48) *
          release,
      sign * (attacking ? -0.32 * wind + 0.68 * release : 0.13 * release),
      sign *
        ((goat ? 0.34 : 0.22) +
          (attacking ? 0.79 : 0.16) * wind -
          (attacking ? 0.44 : 0.08) * release),
    );
    rig.forearms[i].rotation.set(
      (reptile ? 0.94 : goat ? 0.63 : 0.48) -
        0.31 * armDrive +
        0.66 * wind -
        (attacking ? 0.42 : 0.23) * release,
      0,
      -sign * 0.12,
    );
    if (swung) {
      // They hang from the shoulders, however far the back leans over.
      const lean = Math.max(0, -rig.spine.rotation.x - .45);
      // The blade slides over the ribs with it.
      rig.arms[i].position.z -= .07 * swung.upper;
      rig.arms[i].rotation.x += (.62 * lean + swung.upper) * (1 - .8 * brace);
      rig.forearms[i].rotation.x += swung.fore * (1 - .8 * brace);
    }
    if (hit) {
      rig.arms[i].rotation.z +=
        sign * (0.34 * flinch + 0.16 * catchStep);
      rig.forearms[i].rotation.x += 0.32 * flinch;
    }
    if (bull || reptile) {
      // Horns and jaws carry these strikes. Brace with the near forelimb
      // and draw the far elbow beside the ribs as the chest passes over it.
      rig.arms[i].rotation.x -=
        (bull ? 0.64 : 0.38) * wind + (bull ? 0.62 : 0.17) * release;
      rig.forearms[i].rotation.x += 0.32 * preload + 0.3 * rebound;
    }
    if (hyena) {
      // Slash across the chest with a bent elbow; the opposite paw reaches
      // back as a counterweight and takes the next beat.
      rig.arms[i].rotation.y +=
        sign * (attacking ? 0.82 * wind - 1.32 * follow : 0.39 * twist);
      rig.arms[i].rotation.z +=
        sign * (attacking ? 0.7 * wind + 0.34 * release : -0.22 * release);
      rig.forearms[i].rotation.x += attacking
        ? 0.64 * wind - 0.62 * follow
        : 0.46 * release;
    }
    if (wolf) {
      rig.arms[i].rotation.x += 1.05 * arc - 0.58 * landing;
      rig.arms[i].rotation.z += sign * (0.49 * arc - 0.16 * landing);
    }
    if (wolf && attacking) {
      rig.arms[i].rotation.y += sign * (0.63 * arc - 0.91 * follow);
      rig.arms[i].rotation.x += 0.73 * arc - 0.56 * landing;
    } else if (monkey && attacking) {
      rig.arms[i].rotation.z += sign*(.78*wind-.54*follow);
      rig.arms[i].rotation.y += sign*(.25*wind-.92*follow);
      rig.forearms[i].rotation.x += .51*wind-.43*release;
    } else if (hyena) {
      rig.arms[i].position.z += attacking
        ? 0.15 * wind - 0.24 * follow
        : 0.13 * follow;
    }
    if(attacking && (hyena || monkey || wolf)){
      rig.arms[i].position.z+=.12*coil;
      rig.arms[i].rotation.z+=sign*.28*coil;
      rig.forearms[i].rotation.x+=.25*coil;
    }
    // A shoulder slides over the ribs, and never off them.
    if (hyena && own) rig.arms[i].position.z = .10 * Math.tanh(rig.arms[i].position.z / .10);
    // During pursuit the low hunters vault over a foreclaw, then fold it
    // hard under the chest. Blend out the ground contact into the attack.
    const walkingHand =
      (own ? 0 : reptile || monkey ? 1 : hyena ? 0.43 : wolf ? 0.96 : 0) *
      smooth(gait, 0.08, 0.55) *
      (1 - smooth(brace, 0, 0.65));
    const catchWeight = wolf && !own && !attacking ? Math.max(landing, preload) : 0;
    const supportHand = own ? 0 : reptile
      ? attacking
        ? 0.27 * preload
        : Math.max(0.98 * preload, 0.95 * release)
      : hyena && !attacking
        ? 0.85 * preload
        : 0;
    const plantedHand = Math.max(catchWeight, supportHand);
    const plantMix = Math.max(walkingHand, plantedHand);
    if (plantMix > 0) {
      const arm = rig.arms[i],
        fore = rig.forearms[i];
      const poseArm = arm.quaternion.clone(),
        poseFore = fore.quaternion.clone();
      const handT =
        (phase +
          i * (wolf ? 0.29 : 0.5) +
          (reptile ? 0.54 : hyena ? 0.44 : 0.63)) %
        1;
      const support = bull ? 0.6 : reptile ? 0.54 : wolf ? 0.36 : 0.43;
      const liftT = clamp((handT - support) / (1 - support), 0, 1);
      const sweep =
        handT < support ? handT / support : 1 - smooth(liftT, 0, 1);
      const target = new Vector3(
        sign * (reptile ? 0.31 : 0.39),
        0.21 + 0.48 * Math.sin(Math.PI * liftT),
        -0.98 + 2 * stepLength(rig, m) * support * sweep,
      );
      target.lerp(new Vector3(sign * 0.38, 0.2, -0.83), plantedHand);
      plantPaw(rig, m, 2 + i, target, plantedHand, 0.55);
      target
        .sub(hip.position)
        .applyQuaternion(hipInverse)
        .sub(rig.spine.position)
        .applyQuaternion(rig.spine.quaternion.clone().invert());
      solveLimb(
        arm,
        fore,
        fore.tip.clone(),
        target,
        new Vector3(sign * 0.72, 0.16, 1),
      );
      arm.quaternion.slerp(poseArm, 1 - plantMix);
      fore.quaternion.slerp(poseFore, 1 - plantMix);
    } else if (!own) stride.paws.on[e * 4 + 2 + i] = 0;
    if ((hyena || monkey) && attacking && a>0) {
      const sweep=smooth(a,releaseAt,recoverAt);
      const weight=smooth(a,.18,releaseAt)*(1-smooth(a,recoverAt,1));
      const angle=sign*(1.42-2.74*sweep);
      const target=new Vector3(Math.sin(angle)*1.68,1.42-.51*sweep+.54*arc,-.42-1.6*Math.cos(angle));
      target.sub(hip.position).applyQuaternion(hipInverse).sub(rig.spine.position)
        .applyQuaternion(rig.spine.quaternion.clone().invert());
      const arm=rig.arms[i], fore=rig.forearms[i];
      const upper=arm.quaternion.clone(), lower=fore.quaternion.clone();
      // The elbow stays out to the side and below, however far the ribs lean over.
      solveLimb(arm,fore,fore.tip.clone(),target,own ? new Vector3(sign*.5,-.6,.8).applyQuaternion(hipInverse).applyQuaternion(rig.spine.quaternion.clone().invert()) : new Vector3(sign,.42,.4));
      if(own)hangUpright(arm,fore,fore.tip,hip.quaternion.clone().multiply(rig.spine.quaternion));
      arm.quaternion.slerp(upper,1-weight);
      fore.quaternion.slerp(lower,1-weight);
    }
  }
  if (m.mood) moodArms(rig, m, m.mood, phase);
  if (hyena && own) flingArms(rig, m, .45);
  if (long) {
    poseCrocArms(rig, long, chestLean);
    for (const [i, arm] of rig.arms.entries()) arm.rotation.z += (i ? .34 : -.34) * flinch;
  }
}
function poseArcher(rig: BeastRig, m: BeastMoment, bow: Bow) {
  const { time } = m, g=bow.gesture, weight=m.stride.weight[m.e], beat=2*Math.PI*m.stride.step[m.e]+m.rhythm;
  const stride=weight*Math.cos(beat-.36);
  const gather=weight*Math.sin(beat-.83);
  for (let i=0;i<2;i++) {
    const sign=i===0 ? -1 : 1;
    const shoulder=rig.arms[i];
    shoulder.position.z=sign*(.114*stride+.134*g.brace-.115*g.follow+.131*g.coil-.169*g.sweep)
      -.046*gather-.052*g.heave+.04*g.recoil;
    shoulder.position.y=beastBind[rig.form].chest+.047*sign*weight*Math.sin(beat-.48)+
      (i===0 ? .06*g.drawLoad-.045*g.press : .10*g.strain+.014*g.tremor-.10*g.follow+.10*g.coil-.11*g.sweep);
  }
  for (const [i,ear] of rig.ears.entries()) {
    const sign=i===0 ? -1 : 1;
    const listen=Math.pow(Math.max(0,Math.sin(time*1.61+i*2.7)),12)*(1-g.set);
    const flick=Math.pow(Math.max(0,Math.cos(4.9*time+i*2.4+.74*Math.sin(3*time))),24);
    const pin=.54*g.strain+.22*g.recoil+.58*g.coil+.35*g.rear;
    ear.rotation.set(.08+.18*gather+.30*weight+.24*listen+.39*g.follow+pin+.17*flick,
      sign*(.11+.69*listen-.24*g.strain+.23*g.absorb-.4*flick),
      -sign*(.07+.32*pin+.24*flick+.19*g.sweep+.062*stride));
  }
  poseBow(rig,m,stride,weight);
  for(const i of [0,1]){
    const contact=i===0 ? bow.gripContact : bow.fist, wrist=wristFrame;
    if(i===0)wrist.copy(bow.stave.quaternion);
    else{
      wristAngles.set(-1.18+.20*stride+.42*g.knee+.69*g.sweep,
        -.12+.21*stride+1.12*g.coil-.94*g.sweep,-.29+.85*g.sweep,"YXZ");
      wrist.setFromEuler(wristAngles).slerp(bow.stave.quaternion,g.set);
    }
    const target=i===0 ? bow.hand : bow.drawHand;
    const hand=target.clone();
    hand.sub(wristOffset.copy(contact.position).applyQuaternion(wrist));
    rig.spine.worldToLocal(rig.root.localToWorld(hand));
    const pole=i===0 ? v([-.80,-.12-.26*g.brace,.70]) : v([.48+.52*g.set+.52*g.slapWeight,-.43+.52*g.set+.71*g.brace+.28*g.follow,.80]);
    if(i===0){
      const outside=palmAxis.set(-1,-.20,.18).applyQuaternion(bow.stave.getWorldQuaternion(parentFrame))
        .applyQuaternion(rig.spine.getWorldQuaternion(parentFrame).invert());
      pole.lerp(outside,.83);
    }
    if (i===1 && m.move==="bow") {
      const inLine=rig.spine.worldToLocal(rig.root.localToWorld(bow.drawElbow.clone()));
      pole.lerp(inLine.sub(rig.arms[i].position).normalize(),g.set);
    }
    const swell=(i===1 ? .10 : .055)*g.strain;
    rig.arms[i].swell.set(1+swell,1,1+swell);
    const freeWrist=i===1 ? 1-g.set*(1-g.follow) : 0;
    if(freeWrist>.001){
      // First locate the elbow. As the fingers leave the string the palm
      // follows the forearm, with a small relaxed bend at the wrist.
      solveLimb(rig.arms[i],rig.forearms[i],rig.forearms[i].tip.clone(),hand,pole.clone());
      const fore=rig.forearms[i];
      const foreAxis=new Vector3().copy(rig.forearms[i].tip).normalize()
        .applyQuaternion(fore.getWorldQuaternion(parentFrame))
        .applyQuaternion(rig.root.getWorldQuaternion(parentFrame).invert());
      const palmAxis=new Vector3().set(0,0,-1).applyQuaternion(wrist);
      const bend=palmAxis.angleTo(foreAxis);
      if(bend>.45){
        parentFrame.setFromUnitVectors(palmAxis,foreAxis);
        wrist.premultiply(wristCorrection.identity().slerp(parentFrame,freeWrist*(1-.45/bend)));
        hand.copy(target).sub(wristOffset.copy(contact.position).applyQuaternion(wrist));
        rig.spine.worldToLocal(rig.root.localToWorld(hand));
      }
    }
    solveLimb(rig.arms[i],rig.forearms[i],rig.forearms[i].tip.clone(),hand,pole);
    rig.hands[i].quaternion.copy(rig.forearms[i].getWorldQuaternion(parentFrame)).invert()
      .multiply(rig.root.getWorldQuaternion(parentFrame)).multiply(wrist);
    rig.fingers[i].rotation.y=i===0 ? -.07*g.press : -.53*(1-g.set)-.77*g.follow-.30*g.sweep+.31*g.coil+.13*gather;
    rig.fingertips[i].rotation.y=i===0 ? -.04*g.press : -1.06*(1-g.set)-1.42*g.follow-.54*g.sweep+.45*g.coil+.23*gather;
    const fan=i===0 ? 0 : Math.min(1,.64*(1-g.set)+g.follow+.42*g.sweep);
    rig.thumbs[i].rotation.set(.34*fan,-.20*fan,-1.12*fan);
  }
}
function poseStoneThrow(rig: BeastRig, t: number) {
  const scoop = smooth(t,0,.16);
  const cock = smooth(t,.16,.50), snap = smooth(t,.52,.72);
  const follow = smooth(t,.68,.81), recover = 1-smooth(t,.81,1);
  const twist = (cock*.63 - snap*1.12)*recover;
  rig.spine.rotation.y += twist;
  rig.spine.rotation.x += (.46*cock-.72*snap)*recover;
  rig.head.rotation.y -= .73*twist;
  rig.head.rotation.x -= (.29*cock-.39*snap)*recover;
  for (const i of [0,1]) {
    const right = i === 1, arm=rig.arms[i], fore=rig.forearms[i];
    const idleArm=arm.quaternion.clone(), idleFore=fore.quaternion.clone();
    // All four positions are measured from the shoulder. The left arm
    // counterbalances the rock as the throwing elbow leads the wrist.
    const hand = right ? v([.13,-.96,-.21]) : v([-.18,-.73,-.38]);
    hand.lerp(right ? v([.39,.45,.53]) : v([-.25,.08,-.85]),cock);
    hand.lerp(right ? v([.14,.47,-.96]) : v([-.43,-.38,.46]),snap);
    hand.lerp(right ? v([-.33,-.26,-.78]) : v([-.26,-.49,.39]),follow);
    solveLimb(arm,fore,fore.tip.clone(),hand.add(arm.position),v([right ? 1 : -1,.31,.42]));
    const weight=scoop*recover;
    arm.quaternion.slerp(idleArm,1-weight);
    fore.quaternion.slerp(idleFore,1-weight);
  }
}
function poseTail(
  rig: BeastRig,
  m: BeastMoment,
  time: number,
  beat: number,
  gait: number,
  air: number,
  load: number,
  strike: number,
  tailWhip: number,
  long?: CrocMoment,
) {
  const { recoil, stride: { tail: memory, side }, archer, e } = m, { form, reptile } = rig, g = rig.bow?.gesture;
  const elapsed = time - m.last;
  const reset = !Number.isFinite(elapsed) || elapsed < 0 || elapsed > 0.2;
  const bull = form === 0,
    croc = reptile,
    goat = form === 2,
    wolf = form === 3;
  const hip = rig.hip,
    frame = hip.getWorldQuaternion(tailFrame);
  const dir = tailDir.set(0, 0, 1).applyQuaternion(frame);
  const heading = Math.atan2(dir.x, dir.z);
  let y = rig.tail[0].getWorldPosition(tailBase).y;
  const dt = reset ? 0 : elapsed,
    steps = Math.max(1, Math.ceil(dt * 120)),
    h = dt / steps;
  if(g)advanceJackalTail(archer.tail,e,tailBase,rig.root.rotation.y,rig.root.scale.x,elapsed);
  const flick =
    Math.pow(Math.max(0, Math.sin(time * 1.38 + m.rhythm)), 9) *
    Math.sin(time * 7.1 + m.rhythm);
  let parentYaw = heading, pitchLag = 0;
  for (let i = 0; i < rig.tail.length; i++) {
    const t = i / (rig.tail.length - 1),
      k = e * 8 + i;
    const stride = Math.sin(beat - (croc ? 2.2 : 1.1) * t) * gait;
    // Absolute inclinations from horizontal. A crocodile's heavy distal
    // tail rests on the ground; a wolf carries its brush out behind a bound.
    let pitch: number, yaw: number;
    const whips = long && crocTail(long, i);
    if (croc) {
      // The long one holds it out as a counterweight, in one line with its hips.
      pitch = rig.look === crocForm ? .08 + .27 * t - .02 * gait + .05 * Math.sin(2 * beat - 2.2 - 1.4 * t) * gait : 1.03 - 0.74 * t - 0.12 * gait;
      yaw = 0.18 * stride - 0.21 * strike + .27*tailWhip;
      // On the long one the wave of its back goes on to the tip of the tail, and so does a blow.
      if (whips) { yaw = whips.yaw; pitch -= whips.lift; }
      pitch-=.36*Math.abs(tailWhip);
    } else if (bull) {
      pitch = 1.14 + 0.32 * t - 0.24 * gait;
      yaw = 0.19 * stride + (0.21 + 0.38 * t) * flick;
    } else if (goat) {
      pitch = -0.79 - 0.27 * t + 0.12 * stride - 0.19 * load;
      yaw = 0.15 * stride + 0.28 * flick;
    } else if (g) {
      const drive=archer.tail, distal=.22+.78*t;
      const pad=Math.sin(beat-1.85*t)*gait;
      const idle=Math.sin(1.84*time+m.rhythm-1.95*t)*(1-.86*g.set)*(1-.74*gait);
      pitch=.88-.76*t-.58*gait-.21*g.set-.45*g.knee+.39*g.absorb+.26*g.coil
        -.39*g.sweep+.23*pad+.10*idle+distal*(.52*drive.lift[e]-.28*g.follow)+.58*pitchLag;
      yaw=.29*pad+.25*idle+.14*t*flick+.34*g.weight-.34*g.plant+.47*g.coil-.61*g.sweep
        +.32*g.press-.53*g.follow+distal*(.74*drive.turn[e]+.67*drive.lateral[e]);
    } else if (rig.look === apeFolk) {
      // At rest it hangs from its root in one slack curve and turns up at the
      // tip. On the move it trails out behind, and every step runs down it.
      const hangs = 1.15 * Math.sin(.35 + 2.9 * t), trails = .62 * Math.cos(.35 + 2.5 * t);
      pitch = lerp(hangs, trails, smooth(gait, .1, .8)) + .13 * Math.sin(2 * beat - 2.6 * t) * gait - .30 * load * t;
      yaw = (.10 + .22 * t) * Math.sin(beat - 2.4 * t) * gait + (.06 + .20 * t) * Math.sin(1.35 * time + m.rhythm - 2.2 * t) * (1 - .7 * gait) + .14 * t * flick - .24 * strike;
    } else if (form === monkeyForm) {
      pitch = -.19 - 1.02*Math.sin(t*2.2) + .22*stride;
      yaw = .30*Math.sin(beat-2.5*t)*gait + .20*t + .16*flick;
    } else if (wolf) {
      pitch = 0.7 - 0.49 * gait - 0.48 * air - 0.23 * t + 0.15 * load;
      yaw = 0.14 * stride - 0.26 * strike;
    } else {
      pitch = 0.9 + 0.13 * t - 0.43 * gait - 0.5 * load;
      yaw = 0.19 * stride - 0.32 * strike;
    }
    if (m.mood) { const held = moodTail(rig, m, m.mood, t); pitch += held.pitch; yaw += held.yaw; }
    yaw -= side[e] * gait * (croc ? 0.31 : 0.18);
    yaw -=
      (recoil?.x ?? 0) *
      (recoil?.strength ?? 0) *
      (1 - (recoil?.phase ?? 0)) *
      0.27;
    const most = rig.look === crocForm ? .72 - .26 * t : .57;
    const anchorYaw =
      heading +
      Math.atan2(
        Math.sin(parentYaw - heading),
        Math.cos(parentYaw - heading),
      ) *
        0.68 * Number(i > 0);
    // The long one drags it round behind its hips, along the way that they went.
    const targetYaw = (whips ? rig.root.rotation.y + trailOf(m, i + 1) : anchorYaw) + yaw;
    const omega = g ? 21-11.5*t : (goat ? 23 : croc ? whips ? 19+27*whips.quick : 13+19*Math.abs(tailWhip) : bull ? 16 : 19) * (1 - 0.42 * t);
    const damping=g ? 1.52-.17*t : whips ? 1.3 : 1.7;
    if (reset) {
      memory.yaw[k] = targetYaw;
      memory.pitch[k] = pitch;
      memory.yawSpeed[k] = memory.pitchSpeed[k] = 0;
    }
    for (let j = 0; j < steps; j++) {
      const error = Math.atan2(
        Math.sin(targetYaw - memory.yaw[k]),
        Math.cos(targetYaw - memory.yaw[k]),
      );
      memory.yawSpeed[k] +=
        (omega * omega * error - damping * omega * memory.yawSpeed[k]) * h;
      memory.pitchSpeed[k] +=
        (omega * omega * (pitch - memory.pitch[k]) -
          damping * omega * memory.pitchSpeed[k]) *
        h;
      memory.yaw[k] += memory.yawSpeed[k] * h;
      memory.pitch[k] += memory.pitchSpeed[k] * h;
    }
    // Bound the bend at each vertebra, even during an abrupt about-face.
    const offset = Math.atan2(
      Math.sin(memory.yaw[k] - parentYaw),
      Math.cos(memory.yaw[k] - parentYaw),
    );
    memory.yaw[k] = parentYaw + clamp(offset, i ? -most : -1.02, i ? most : 1.02);
    const bone = rig.tail[i],
      bind = tailBind.copy(bone.tip);
    const length = bind.length() * rig.root.scale.x;
    const clearance =
      groundY + (rig.look === crocForm ? .03 + .14 * (1 - t) ** .8 : croc ? 0.045 + 0.09 * (1 - t) : 0.045) * rig.root.scale.x;
    const maxPitch = Math.asin(clamp((y - clearance) / length, -1, 1));
    if (memory.pitch[k] > maxPitch) {
      memory.pitch[k] = maxPitch;
      memory.pitchSpeed[k] = Math.min(0, memory.pitchSpeed[k]);
    }
    const flat = Math.cos(memory.pitch[k]);
    dir.set(
      Math.sin(memory.yaw[k]) * flat,
      -Math.sin(memory.pitch[k]),
      Math.cos(memory.yaw[k]) * flat,
    );
    y += dir.y * length;
    dir.applyQuaternion(tailInverse.copy(frame).invert());
    bone.quaternion.setFromUnitVectors(bind.normalize(), dir);
    frame.multiply(bone.quaternion);
    parentYaw = memory.yaw[k];
    pitchLag = memory.pitch[k]-pitch;
  }
}
// The middle of the skull, for a blade that has to dip to meet it.
export function headCenter({ head }: BeastRig, out: Vector3) { return head.localToWorld(head.skin!.box.getCenter(out)); }
