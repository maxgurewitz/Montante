import { Euler, MathUtils, type Object3D, Quaternion, Vector3 } from "three";
import { PivotSteps } from "./pivotSteps";
import { humanFit } from "./humanFit";
import { cutProgress, sprintSpeed, stanceFraction } from "./motion";
import { groundY } from "./world";
import type { WheelingStroke } from "./wheelingStroke";

const ball = new Vector3(0, -humanFit.ankleY, -.13);
const tau = Math.PI * 2;
const passLength = .48;
const up = new Vector3(0,1,0);

export class SlashSteps {
  lead = 0;
  braceFoot = 0;
  coil = 0;
  drive = 0;
  catch = 0;
  landed?: number;
  readonly pivotFeet=new PivotSteps();
  pivotWeight=0;
  private pivotAge=0;
  private pivotTravel=0;
  private stepScale=1.9;
  private adjustment=0;
  private pivotYaw=0;
  private pivotDirection=0;
  private pivotState: "turning" | "landing" | "landed" = "turning";
  private beatStart = 0;
  private beatEnd = 0;
  private beatOffset = 0;
  private entrySpeed = 0;
  private standingPass = false;
  private pass?: WheelingStroke;
  private readonly plan = { toes: [new Vector3(), new Vector3()], steps: 0, weight: 0 };
  private readonly toes = [new Vector3(), new Vector3()];
  private readonly strideToes = [new Vector3(), new Vector3()];
  private readonly planted = [false, false];
  private readonly lastContact = [-Infinity, -Infinity];
  private time = 0;
  private readonly drift = [new Vector3(), new Vector3()];
  private readonly applied = [new Vector3(), new Vector3()];
  private readonly point = new Vector3();
  private readonly sole = new Quaternion();
  private readonly angles = new Euler(0, 0, 0, "YXZ");

  begin(boots: readonly Object3D[], phase: number, speed: number, side: number, continuing = false) {
    this.entrySpeed = speed;
    this.standingPass = speed < .025;
    this.pass = undefined;
    if (!continuing) this.pivotWeight=this.pivotDirection=0;
    this.beatOffset = 0;
    const support = phase % tau < Math.PI ? 0 : 1;
    this.lead = speed > .2 ? 1 - support : Number(side > 0);
    this.braceFoot = this.lead;
    this.landed = undefined;
    // In a linked turn the visible ankle is already a blend. Sampling it as
    // a new contact here would apply the same pivot displacement twice.
    for (const [i, boot] of boots.entries()) {
      if (continuing && this.pivotWeight > .05) this.toes[i].copy(this.strideToes[i]);
      else boot.localToWorld(this.toes[i].copy(ball));
      this.planted[i] = speed < .2 || (phase / tau + i * .5) % 1 < stanceFraction(Math.min(1, speed / sprintSpeed));
      this.lastContact[i] = -Infinity;
      this.drift[i].set(0,0,0);
      this.applied[i].set(0,0,0);
    }
  }

  beginPivot(root:Object3D, boots:readonly Object3D[], turn:number, wheel?: WheelingStroke) {
    const direction=Math.sign(turn);
    if(this.pivotDirection===direction && this.pivotWeight>.05)return;
    this.pivotDirection=direction;
    this.pass=wheel?.passing ? wheel : undefined;
    // The full spin needs a drive, a transfer and a braking plant. Two
    // contacts would leave the same toe planted for over half a revolution.
    // The rear step changes facing in two contacts. Leave the last part
    // of the catch to the landing solver as angular travel falls away.
    this.stepScale = wheel?.passing ? 1.90 * Math.PI / wheel.turnArc
      : wheel?.turnArc ? 3.12 * Math.PI / (wheel.turnArc + .12) : 1.9;
    // Open the free foot towards a new bearing, then finish the transfer
    // as the torso brakes. Small redirects need a shorter, lower step.
    const arc = wheel?.adjustmentArc ?? 0;
    this.adjustment = arc >= .14 && arc < 1.6 ? arc : 0;
    if (this.adjustment) this.stepScale = Math.min(7, .92 * Math.PI / arc);
    this.pivotState = "turning";
    this.pivotAge=this.pivotTravel=0;
    this.pivotYaw=root.rotation.y;
    for(const [i,boot] of boots.entries())boot.localToWorld(this.toes[i].copy(ball));
    const height=this.toes[1].y-this.toes[0].y;
    const support=Math.abs(height)>.035 ? Number(height<0) : Number(turn>0);
    this.pivotFeet.startFromContacts(root,this.toes,support);
    if (!wheel) this.releaseContacts();
  }

  updatePivot(root:Object3D,dt:number,active:boolean,openStance = 0) {
    if(!this.pivotDirection || dt<=0)return;
    const delta=root.rotation.y-this.pivotYaw;
    const travel=Math.abs(Math.atan2(Math.sin(delta),Math.cos(delta)));
    this.pivotYaw=root.rotation.y;
    this.pivotAge+=dt;
    this.pivotTravel+=travel;
    const rate = travel / dt;
    const feet = this.pivotFeet;
    // Travelling already advances the feet. Only complete a stationary
    // pivot on the clock, once per turn, then give the next step to gait.
    if (rate > 2.65) this.pivotState = "turning";
    const ready = this.adjustment
      ? this.pivotWeight > .45 && rate < 1.8 && this.pivotTravel > .48 * this.adjustment
      : this.pivotWeight > .8 && rate < 2.65 && this.pivotTravel > .35;
    if (openStance && this.pivotState === "turning" && !feet.travelling && ready && feet.phase > .035)
      this.pivotState = "landing";
    const landing = this.pivotState === "landing";
    const load = landing ? 1 : active ? MathUtils.smoothstep(rate,.2,2.2) : 0;
    this.pivotWeight=MathUtils.damp(this.pivotWeight,load,active ? 16 : 22,dt);
    if(!active && this.pivotWeight<.005){this.pivotWeight=this.pivotDirection=0;return;}
    // An ordinary turn catches its weight in roughly a quarter revolution.
    // A sustained whirlwind spends longer rolling over each support foot.
    const sweep = this.adjustment ? .28 + .72 * MathUtils.smoothstep(this.adjustment, .2, 1.6) : 1;
    const opening=this.pass ? .73*openStance : openStance;
    // If movement starts mid-step, give the receiving boot to the running
    // gait gradually, without replacing a planted toe or snapping the knee.
    const planned = this.standingPass && this.entrySpeed < 1.8 ? this.pass : undefined;
    if (planned) {
      // Step out to open the old stance, then pass the other boot forward.
      // Predict from remaining travel, not the brief burst of root velocity
      // at contact, which otherwise pulls the landing back under the body.
      const remaining=passLength*(1-cutProgress(planned.phase));
      for (let i=0;i<2;i++) {
        const sign=i ? 1 : -1;
        const leading=sign===this.pivotDirection;
        this.plan.toes[i].set(sign*(leading ? .31 : .26),0,(leading ? -.365 : .095)-remaining)
          .applyAxisAngle(up,planned.stepHeading).add(root.position).setY(groundY);
      }
      this.plan.steps=MathUtils.clamp((planned.phase-.15)/.21,0,2);
      this.plan.weight=1-MathUtils.smoothstep(this.entrySpeed,0,1.8);
    }
    feet.update(root,this.pivotAge,this.stepScale*this.pivotTravel,this.pivotDirection,opening,landing,
      planned ? 1-.28*this.plan.weight : sweep,planned ? this.plan : undefined);
    if (planned && this.plan.steps===2) this.pivotState="landed";
    // The stance underneath a fully committed pivot must forget its old
    // world anchors. Reusing a toe from before the turn stretches the knee
    // as the gait regains control of the ankle.
    if (openStance && this.pivotWeight > .93) this.releaseContacts();
    if (landing && (feet.landed !== undefined || feet.travelling)) {
      this.pivotState = "landed";
      if (feet.travelling) return;
      // Hand the contact back to the standing gait in world space.
      for (let i = 0; i < 2; i++) {
        root.localToWorld(this.toes[i].copy(ball).applyQuaternion(feet.soles[i]).add(feet.ankles[i]));
        this.planted[i] = true;
      }
    }
  }

  releaseContacts() {
    for (let i = 0; i < 2; i++) {
      this.planted[i] = false;
      this.lastContact[i] = -Infinity;
      this.drift[i].set(0,0,0);
      this.applied[i].set(0,0,0);
    }
  }

  passDistance(speed: number) {
    // Locomotion supplies all travel once the runner has taken a step.
    this.entrySpeed = Math.max(this.entrySpeed, speed);
    return this.entrySpeed < .025 ? passLength : 0;
  }

  timeFootfall(phase: number, cadence: number, now: number, untilCut: number) {
    // Aim to be bearing weight just after the nearest touchdown at mid-cut.
    // Ease a small adjustment into the current stride without restarting it.
    this.beatStart = now;
    this.beatEnd = now + untilCut;
    const projected = phase + cadence * untilCut;
    const landing = Math.round((projected - .28) / Math.PI);
    this.braceFoot = landing & 1;
    const desired = landing * Math.PI + .28;
    const limit = .20 * cadence * untilCut / 1.5;
    this.beatOffset = MathUtils.clamp(desired - projected, -limit, limit);
  }

  beatCorrection(now: number, dt: number) {
    if (!this.beatOffset || now <= this.beatStart || now-dt >= this.beatEnd) return 0;
    return this.beatOffset * (MathUtils.smoothstep(now,this.beatStart,this.beatEnd) -
      MathUtils.smoothstep(now-dt,this.beatStart,this.beatEnd));
  }

  pose(stroke: number, cut: number, time: number) {
    this.time = time;
    this.landed = this.pivotWeight>.5 ? this.pivotFeet.landed : undefined;
    this.coil = MathUtils.smootherstep(stroke,.015,.25) * (1-cut);
    this.drive = cut * (1-MathUtils.smootherstep(stroke,.57,.82));
    this.catch = MathUtils.smootherstep(stroke,.51,.69) * (1-MathUtils.smootherstep(stroke,.73,1));
  }

  // Place the free foot, then pin the ball of each supporting boot in world
  // space. The correction dies away during its next swing, including on turns.
  place(i: number, root: Object3D, target: Vector3, foot: {pitch: number}, soleYaw: number,
    phase: number, speed: number, stroke: number, cut: number, travel: number, lockSole: boolean, openStance = 0,
    trackYaw = travel) {
    const sign = i ? 1 : -1;
    const cycle = (phase / tau + .5 * i) % 1;
    const stance = stanceFraction(speed);
    const still = 1 - MathUtils.smoothstep(speed * sprintSpeed, .15, 2.6);
    const moving = 1 - still;
    const leading = i === this.lead;
    const step = MathUtils.smoothstep(stroke, leading ? .15 : .60, leading ? .53 : .95);
    const lift = Math.sin(Math.PI * step);
    const load = Math.sin(Math.PI * stroke);
    const airborne = Math.max(0, (cycle - stance) / (1 - stance));
    const swingLift = Math.sin(Math.PI * airborne);
    const cross = Math.abs(Math.sin(travel));
    // Open the landing track across a sideways cut. At walking speed the
    // passing boot also reaches further along the line of travel.
    const reach = moving * load * (.125 * (1-speed) + .025) *
      (cycle < stance ? 1-MathUtils.smoothstep(cycle,0,stance) : MathUtils.smoothstep(cycle,stance,1));
    const brace = i === this.braceFoot;
    // The receiving leg opens a diagonal track and catches the weight. The
    // other heel folds high behind the pelvis, then passes through to recover.
    const plantReach = (brace ? .20 : -.13) * (this.coil + .75*this.drive);
    const through = (reach + moving * (plantReach + (brace ? -.08 : .19)*this.catch)) *
      (1 - .55 * cross * cross);
    const width = moving * (load*(.03+.07*cross) +
      (brace ? .145*this.coil+.12*this.drive : .10*this.catch+.065*this.coil));
    target.x += (sign * width * Math.cos(trackYaw) - through * Math.sin(travel));
    target.z += (-sign * width * Math.sin(trackYaw) - through * Math.cos(travel));
    const tuck = brace ? .105*this.coil + .12*this.catch : .19*this.drive + .12*this.coil;
    target.y += moving * (.035*load + tuck*(.7+.55*speed)) * swingLift;
    foot.pitch -= moving * swingLift * (brace ? .28*this.coil : .48*this.drive);
    if (!lockSole) return;
    if (this.pass && this.standingPass && still===1 && stroke>.53) {
      // Both boots have already passed through in the pivot. Hold the
      // catch as it blends out instead of playing a third travelling step.
      if(this.pivotState==="landed"){
        const leading=i===this.pivotFeet.support;
        const settle=leading ? MathUtils.smootherstep(stroke,.83,.985) : MathUtils.smootherstep(stroke,.71,.86);
        target.lerp(this.pivotFeet.ankles[i],1-settle);
        target.y+=.065*Math.sin(Math.PI*settle);
      }
      return;
    }
    // During a standing cut the front foot passes as the edge comes through.
    // The rear foot pushes from its original spot and gathers on recovery.
    // Moving cancels the forward translation immediately, but the passing
    // foot needs to finish gathering from its current position.
    if (this.standingPass) target.z -= passLength * still * (step - cut);
    target.x += sign * (.065 * lift + .18 * openStance * step) * still;
    target.y += (.135 + .035 * Number(leading)) * lift * still;
    foot.pitch += still * lift * (leading ? -.30 : -.42);
    const grounded = MathUtils.lerp(Number(cycle < stance), Number(step === 0 || step === 1), still) >= .5;
    const toe = this.point.copy(ball).applyQuaternion(this.sole.setFromEuler(this.angles.set(foot.pitch,soleYaw,0)))
      .add(target);
    root.localToWorld(toe);
    if (grounded) {
      this.lastContact[i] = this.time;
      if (!this.planted[i]) {
        // Braking mid-cut may plant a foot before its old offset has gone.
        // Catch the visible boot, including the part still being blended out.
        this.toes[i].copy(toe).add(this.applied[i]);
        if(this.pivotWeight<=.5)this.landed = i;
      }
      this.drift[i].subVectors(this.toes[i],toe).setY(0);
    }
    this.planted[i] = grounded;
    // A cut that rotates through a full turn must let a loaded foot pivot.
    // The standing and moving gaits can disagree about which boot is down.
    // Ease off its old anchor even if the new stride is already in flight.
    const release = 1 - MathUtils.smoothstep(this.time - this.lastContact[i], 0, .10);
    const weight = (1-MathUtils.smootherstep(stroke,.85,1)) *
      Math.max(release, MathUtils.lerp(1-MathUtils.smoothstep(airborne,0,.50),1-step,still));
    const correction = this.applied[i].copy(this.drift[i]).clampLength(0,.52).multiplyScalar(weight);
    this.strideToes[i].addVectors(toe, correction);
    const yaw = root.rotation.y;
    target.x += correction.x*Math.cos(yaw) - correction.z*Math.sin(yaw);
    target.z += correction.x*Math.sin(yaw) + correction.z*Math.cos(yaw);
  }
}
