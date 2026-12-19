import { CatmullRomCurve3, MathUtils, Quaternion, Vector3, type Object3D } from "three";
import { leftBladeGuard } from "./swingRedirect";

const up = new Vector3(0, 1, 0);
const tau = 2 * Math.PI;
const shortest = (a: number) => Math.atan2(Math.sin(a), Math.cos(a));
// Either edge can lead. Choose the one nearest the current grip orientation.
const edgeTurn = (angle: number) => .5 * shortest(2 * angle);

type Attack = "rising" | "falling" | "spinning";
const risingFrom = MathUtils.degToRad(35);
const spinningFrom = MathUtils.degToRad(125);

// Measure in the ground plane after camera projection. The hand carrying
// the blade selects the mirrored pose, never the kind of attack.
export function directionalAttack(facing: number, heading: number): Attack {
  const angle = Math.abs(shortest(heading - facing));
  if (angle >= spinningFrom - 1e-9) return "spinning";
  return angle >= risingFrom - 1e-9 ? "rising" : "falling";
}

// Palm midpoints in rib-cage space. The hands keep their order on the grip
// when crossing the body, so the two sides need different elbow clearance.
const rightCatch = new Vector3(.09, .20, -.35);
const leftCatch = new Vector3(-.14, .25, -.32);
const rising = {
  yaw: [0, 2.49, 2.62, 1.75, .52, -.82, -1.39, -1.69],
  pitch: [0, .64, -.52, -.76, -.34, .51, .64, .49],
};
const falling = {
  yaw: [0, 2.46, 2.67, 1.88, .74, -.47, -1.39, -1.92],
  pitch: [0, .54, .82, .96, .66, -.13, -.27, .33],
};

// A spin carries the blade at belt height. The body supplies the orbit
// while the hands unfold out of the windup and close on the other side.
const spinning = {
  yaw: [0, 1.94, 1.16, .60, .04, -.62, -1.22, -1.76],
  pitch: [0, .37, .025, -.06, -.065, -.03, .04, .28],
};
// Fold into a high wheel over the opening step. The point trails outside
// the shoulder until the boot catches, then drops across the new facing.
const stepThrough = {
  yaw: [0, 2.32, 2.65, 1.97, .52, -.59, -1.29, -1.74],
  pitch: [0, .69, .49, .39, .26, -.10, -.20, .16],
};
const profiles = { rising, falling, spinning };

// All paths arrive at each guard with the same tangent. A late input can
// choose either return without changing the end of the current animation.
const rightTangent = new Vector3(0, .45, -.01);
const leftTangent = new Vector3(-.02, .23, 0);
function handPath(right: boolean, keys: Vector3[]) {
  const first = right ? rightCatch : leftCatch, last = right ? leftCatch : rightCatch;
  const before = keys[0].clone().sub(right ? rightTangent : leftTangent);
  const after = keys[keys.length-1].clone().add(right ? leftTangent : rightTangent);
  return new CatmullRomCurve3([before, first, ...keys, last, after], false, "catmullrom", .43);
}
// The right palm stays next to the guard on both passes. In the crossed
// grip the pommel has to rise nearer the centreline to keep that elbow bent.
const passingRight = handPath(true, [
  new Vector3(.16,.37,-.31), new Vector3(.10,.67,-.24),
  new Vector3(.055,.855,-.29), new Vector3(.065,.60,-.43),
  new Vector3(.045,.265,-.455), new Vector3(-.03,.155,-.31),
  new Vector3(-.12,.20,-.26),
]);
const passingLeft = handPath(false, [
  new Vector3(-.105,.415,-.285), new Vector3(-.01,.67,-.265),
  new Vector3(.045,.825,-.245), new Vector3(.05,.60,-.38),
  new Vector3(.04,.265,-.455), new Vector3(.135,.12,-.30),
  new Vector3(.18,.13,-.28),
]);
const fromRight = {
  spinning: {
    normal: up,
    palms: handPath(true, [
      new Vector3(.19, .23, -.32), new Vector3(.23, .14, -.38),
      new Vector3(.14, .16, -.50), new Vector3(.01, .19, -.58),
      new Vector3(-.13, .20, -.51), new Vector3(-.22, .18, -.39),
      new Vector3(-.19, .17, -.34),
    ]),
  },
  rising: {
    normal: new Vector3(.95, 1, -.11).normalize(),
    palms: handPath(true, [
      new Vector3(.19, .57, -.30), new Vector3(.09, .98, -.18),
      new Vector3(-.015, 1.01, -.19), new Vector3(-.02, .65, -.51),
      new Vector3(-.065, .18, -.52), new Vector3(-.13, .135, -.39),
      new Vector3(-.16, .16, -.31),
    ]),
  },
  falling: {
    normal: new Vector3(-.60, 1, .37).normalize(),
    palms: handPath(true, [
      new Vector3(.20, .45, -.28), new Vector3(.18, .77, -.28),
      new Vector3(.09, .88, -.32), new Vector3(.01, .62, -.50),
      new Vector3(-.09, .26, -.49), new Vector3(-.16, .11, -.37),
      new Vector3(-.18, .14, -.31),
    ]),
  },
};
const fromLeft = {
  spinning: {
    normal: up,
    palms: handPath(false, [
      new Vector3(-.19, .23, -.32), new Vector3(-.23, .14, -.38),
      new Vector3(-.14, .16, -.50), new Vector3(.01, .19, -.58),
      new Vector3(.13, .20, -.51), new Vector3(.22, .18, -.39),
      new Vector3(.19, .17, -.34),
    ]),
  },
  rising: {
    normal: new Vector3(-.95, 1, -.11).normalize(),
    palms: handPath(false, [
      new Vector3(-.17, .54, -.31), new Vector3(-.065, .97, -.22),
      new Vector3(.035, 1.01, -.21), new Vector3(.02, .65, -.48),
      new Vector3(.065, .20, -.52), new Vector3(.16, .13, -.39),
      new Vector3(.17, .14, -.31),
    ]),
  },
  falling: {
    normal: new Vector3(.60, 1, .37).normalize(),
    palms: handPath(false, [
      new Vector3(-.18, .39, -.31), new Vector3(-.16, .74, -.30),
      new Vector3(-.095, .86, -.32), new Vector3(.025, .60, -.52),
      new Vector3(.14, .24, -.49), new Vector3(.21, .11, -.36),
      new Vector3(.19, .12, -.29),
    ]),
  },
};

function sampleArc(keys: typeof rising, channel: "yaw" | "pitch", phase: number, side: number, right: number, left: number) {
  const count = keys[channel].length;
  const along = phase * count;
  const index = Math.min(Math.floor(along), count - 1), t = along - index;
  function value(i: number) {
    if (i === 0) return side > 0 ? right : left;
    if (i === count) return side > 0 ? left : right;
    return (channel === "yaw" ? side : 1) * keys[channel][i];
  }
  // Preserve the original angular velocity at both shared catches.
  const rightSlope = channel === "yaw" ? .285 : .155;
  const leftSlope = channel === "yaw" ? -.385 : .025;
  const delta = channel === "yaw" ? shortest : (n: number) => n;
  const p0 = value(index), next = value(index + 1);
  const step = delta(next - p0), p1 = p0 + step;
  const m0 = index === 0 ? (side > 0 ? rightSlope : leftSlope) : .5 * (delta(p0 - value(index - 1)) + step);
  const m1 = index + 1 === count ? (side > 0 ? leftSlope : rightSlope) : .5 * (step + delta(value(index + 2) - next));
  return p0 + t * (m0 + t * (3 * (p1 - p0) - 2 * m0 - m1 + t * (2 * (p0 - p1) + m0 + m1)));
}

// One deliberate attack per crossing. At the outside shoulder the horizontal
// motion turns around, but the blade and hands are already travelling upwards.
export class WheelingStroke {
  phase = 0;
  pass = 0;
  yawRate = 0;
  facing: number;
  private target: number;
  get aimHeading() { return this.target; }
  private lowTarget = 0;
  // Follow the target during preparation, then commit through contact
  // even if the enemy is killed or steps out of the way.
  get preparingCut() { return this.phase < .4; }
  aimHeight(depth: number, dt: number) {
    if (this.preparingCut) this.lowTarget = MathUtils.damp(this.lowTarget, depth, 24, dt);
  }
  get lowCut() {
    if (!this.lowTarget) return 0;
    const load = MathUtils.smootherstep(this.phase, .10, .46)
      * (1 - MathUtils.smootherstep(this.phase, .64, .92));
    // Rising strokes already travel through a low target from below.
    return this.lowTarget * load * (this.rising ? .16 : this.passing ? .72 : 1);
  }
  private flank: number;
  private clock = 0;
  private spinStart = 0;
  private spinBearing = 0;
  spinWeight = 0;
  get spinning() { return this.attack === "spinning"; }
  get passing() { return this.rearStep && this.spinning; }
  get turnArc() { return this.passing ? Math.abs(this.spinBearing-this.spinStart) : this.spinning ? tau : 0; }
  get stepHeading() { return this.passing ? this.spinBearing : this.facing; }
  // Mid-pass corrections need a footfall even when the heading change is
  // too small to warrant a full spinning step. Ignore the opening windup.
  get adjustmentArc() {
    return !this.spinning && (this.pass > 0 || this.phase > .18)
      ? Math.abs(this.target - this.facing) : 0;
  }
  get rising() { return this.attack === "rising"; }
  private get contact() { return this.passing ? .59 : this.spinning ? .5 : this.rising ? .534 : .558; }
  get impactPulse() {
    const offset = (this.phase - this.contact) / .135;
    return Math.max(0, 1 - offset * offset) ** 2;
  }
  private attack: Attack;
  private queued?: Attack;
  private inputFacing: number;
  private inputHeading: number;
  private inputAge = 0;
  private rate = 0;
  private linkWeight = 0;
  private aimLead = 0;
  private aimLeadRate = 0;
  get chestAim() { return this.aimLead * this.handWeight; }
  private lastPoseTime?: number;
  private readonly lastGrip = new Vector3();
  private readonly lastAxis = new Vector3();
  private readonly lastEdge = new Vector3();
  private readonly axis = new Vector3();
  private readonly grip = new Vector3();
  private readonly travel = new Vector3();
  private readonly inverse = new Quaternion();
  private roll = 0;
  get palmRoll() { return .45 * Math.sin(this.roll); }
  poseGrip(grip: Vector3, bladeInChest: Vector3, handSpacing: number, side: number) {
    const path = this.passing ? (side>0 ? passingRight : passingLeft)
      : (side > 0 ? fromRight : fromLeft)[this.attack].palms;
    const center = path.getPoint((1 + this.phase * (path.points.length - 3)) / (path.points.length - 1), this.grip);
    center.y -= .085 * this.lowCut;
    // IK expects the palm nearest the guard, not the midpoint of the grip.
    grip.lerp(center.addScaledVector(bladeInChest, handSpacing / 2), this.handWeight);
  }
  // Linked cuts retain the grip, but meet at the same body pose on both
  // sides of a pass boundary, regardless of which stroke comes next.
  get strokeWeight() {
    return MathUtils.smootherstep(this.phase, 0, .16) * (1 - MathUtils.smootherstep(this.phase, .8, 1));
  }
  get handWeight() { return MathUtils.lerp(this.strokeWeight, 1, this.linkWeight); }

  constructor(facing: number, heading: number, side: number, private readonly rearStep = true) {
    this.facing = this.inputFacing = this.target = facing;
    this.inputHeading = heading;
    this.flank = side;
    this.attack = directionalAttack(facing, heading);
    this.beginPass(heading);
  }

  private beginPass(heading: number) {
    this.target = this.facing + shortest(heading - this.facing);
    if (!this.spinning) return;
    this.spinStart = this.facing;
    // Unwrap around the rear bearing once. A long drag across the front
    // must not swap the sign of the bias halfway through the orbit.
    const rear = this.spinStart + this.flank * Math.PI;
    this.target = rear + shortest(heading - rear);
    this.spinBearing = this.target;
    this.aimLead = this.aimLeadRate = 0;
  }

  link(heading: number) {
    // Repeated clicks at the same rear target should follow through into
    // an ordinary return from the new stance, never another lap.
    this.inputFacing = this.passing ? this.spinBearing : this.facing;
    this.inputHeading = heading;
    this.inputAge = 0;
    this.queued = directionalAttack(this.inputFacing, heading);
    // Finish the active orbit before starting another. A direct follow-up
    // can steer a direct swing, but must never spend the next spin early.
    if (!this.spinning && this.queued !== "spinning")
      this.target = this.facing + shortest(heading - this.facing);
  }

  steer(change: number) {
    this.inputHeading += change;
    const next = this.queued !== undefined;
    if (this.inputAge < .1) {
      const attack = directionalAttack(this.inputFacing, this.inputHeading);
      if (attack !== (this.queued ?? this.attack)) {
        if (next) {
          this.queued = attack;
          if (!this.spinning && attack !== "spinning")
            this.target = this.facing + shortest(this.inputHeading - this.facing);
        } else {
          this.attack = attack;
          this.beginPass(this.inputHeading);
        }
        return;
      }
    }
    if (next && (this.spinning || this.queued === "spinning")) return;
    this.target += change;
  }

  private advanceSpin(dt: number) {
    // One revolution, with the hip pivot fastest as the weapon reaches the
    // requested bearing. Bias the first half towards a diagonal target and
    // repay the difference on the way out. Both ends have zero velocity.
    const u = MathUtils.smootherstep(this.phase, .06, .94);
    const direction = this.flank;
    const rear = this.spinStart + direction * Math.PI;
    this.spinBearing += MathUtils.clamp(this.target - this.spinBearing, -3 * dt, 3 * dt);
    const bias = MathUtils.clamp(this.spinBearing - rear, -Math.PI / 3, Math.PI / 3);
    const yaw = this.spinStart + direction * tau * u + 4 * u * (1 - u) * bias;
    this.yawRate = dt > 0 ? (yaw - this.facing) / dt : 0;
    this.facing = yaw;
    this.spinWeight = MathUtils.smoothstep(Math.abs(this.yawRate), .35, 5);
  }

  private advanceStep(dt:number) {
    // Yield the first half of the pass to the feet. The shoulders trail
    // the pivot, then the edge overtakes it as the second boot catches.
    const t=this.clock-this.contact;
    this.phase=this.clock+.52*t*Math.max(0,1-(t/.175)**2)**4;
    const u=MathUtils.smootherstep(this.clock,.035,.76);
    const steerRoom=1-MathUtils.smoothstep(this.clock,.24,.45);
    const rear=this.spinStart+this.flank*Math.PI;
    const bearing=MathUtils.clamp(this.target,rear-(Math.PI-spinningFrom),rear+(Math.PI-spinningFrom));
    const correction=MathUtils.clamp(bearing-this.spinBearing,-3*dt,3*dt);
    this.spinBearing+=steerRoom*correction;
    const yaw=MathUtils.lerp(this.spinStart,this.spinBearing,u);
    this.yawRate=dt>0 ? (yaw-this.facing)/dt : 0;
    this.facing=yaw;
    this.spinWeight=MathUtils.smoothstep(Math.abs(this.yawRate),.35,5);
  }

  get turnSettled() { return this.spinning ? this.phase >= .94 : Math.abs(this.target - this.facing) < .02 && Math.abs(this.yawRate) < .24; }

  advance(dt: number, carry: number, brace: number, pivotPush = 0) {
    this.inputAge += dt;
    // Keep the stance loaded between passes. Late clicks blend in over time.
    const linking = (this.queued && this.phase > .65) || (this.pass > 0 && this.phase < .12);
    this.linkWeight = MathUtils.damp(this.linkWeight, Number(linking), 17, dt);
    // A spin carries its own pivot. Only a direct cut needs to wait for
    // the hips to catch a wide change in bearing.
    const gathering = 1 - MathUtils.smootherstep(this.phase, .40, .54);
    const turning = MathUtils.smoothstep(Math.abs(this.target - this.facing), .35, 1.9);
    const cadence = (1 + .10 * pivotPush) / (1.12 - .17 * carry + .07 * brace);
    const cruise = cadence * (this.spinning ? .86 : 1 - .54 * gathering * turning);
    const acceleration = 3.6 * cadence * cadence;
    const remaining = 1 - this.clock;
    const targetRate = this.queued ? cruise : Math.min(cruise, Math.sqrt(2 * acceleration * remaining));
    const oldRate = this.rate;
    this.rate += MathUtils.clamp(targetRate - oldRate, -acceleration * dt, acceleration * dt);
    this.clock += .5 * (oldRate + this.rate) * dt;
    if (this.clock >= 1) {
      if (this.queued) {
        const newOrbit = this.spinning || this.queued === "spinning";
        this.clock -= 1;
        this.flank *= -1;
        this.pass++;
        this.lowTarget = 0;
        this.attack = this.queued;
        if (this.rearStep && newOrbit) this.attack = directionalAttack(this.facing,this.inputHeading);
        if (newOrbit) this.beginPass(this.inputHeading);
        this.queued = undefined;
      } else this.clock = 1;
    }

    if (this.passing) {
      this.advanceStep(dt);
      return;
    }
    if (this.spinning) {
      this.phase = this.clock;
      this.advanceSpin(dt);
      return;
    }

    // Redistribute time inside the stroke, keeping the total duration and
    // the shared guard tangents. The falling path needs a stronger burst.
    const t = this.clock - this.contact;
    const burst = Math.max(0, 1 - (t / .23) ** 2) ** 5;
    this.phase = this.clock + t * burst * (this.rising ? .56 : .90);

    const error = this.target - this.facing;
    const turnAcceleration = 14 + 4 * pivotPush;
    const pivotLimit = 6.7;
    // Allow half a simulation step for braking before the target.
    const brake = 10;
    const brakeStep = .5 * brake * dt;
    const speed = Math.min(pivotLimit, Math.sqrt(2 * brake * Math.abs(error) + brakeStep * brakeStep) - brakeStep);
    const next = this.yawRate + MathUtils.clamp(Math.sign(error) * speed - this.yawRate, -turnAcceleration * dt, turnAcceleration * dt);
    const step = .5 * (next + this.yawRate) * dt;
    const landed = step * error >= 0 && Math.abs(step) >= Math.abs(error) && Math.abs(next) <= turnAcceleration * dt;
    this.facing += landed ? error : step;
    this.yawRate = landed ? 0 : next;
    // Let the upper body steer into a new bearing while the turning foot
    // catches up. Ease out as the hips arrive and the hands settle in guard.
    const lead = MathUtils.clamp(this.target - this.facing - .06 * this.yawRate, -.65, .65);
    const rate = MathUtils.clamp(12 * (lead - this.aimLead), -4, 4);
    this.aimLeadRate = MathUtils.damp(this.aimLeadRate, rate, 20, dt);
    this.aimLead += this.aimLeadRate * dt;
  }

  blade(out: Vector3, side: number, rightYaw: number, rightPitch: number) {
    const keys = this.passing ? stepThrough : profiles[this.attack];
    const yaw = sampleArc(keys, "yaw", this.phase, side, rightYaw, leftBladeGuard.yaw);
    const loopPitch = sampleArc(keys, "pitch", this.phase, side, rightPitch, leftBladeGuard.pitch);
    const normal = (side > 0 ? fromRight : fromLeft)[this.attack].normal;
    const cutPitch = Math.atan((normal.z * Math.cos(yaw) - normal.x * Math.sin(yaw)) / normal.y);
    const exit = 1 - MathUtils.smootherstep(this.phase, .64, .78);
    const basePitch = this.spinning ? loopPitch : MathUtils.lerp(loopPitch, cutPitch, exit * MathUtils.smootherstep(Math.cos(yaw), .15, .68));
    const pitch = basePitch - .36 * this.lowCut * MathUtils.smoothstep(Math.cos(yaw), 0, .75);
    const steeredYaw = yaw - this.chestAim;
    return out.set(Math.sin(steeredYaw) * Math.cos(pitch), Math.sin(pitch), -Math.cos(steeredYaw) * Math.cos(pitch));
  }

  alignEdge(weapon: Object3D, basis: Quaternion, blade: Vector3, tip: number, side: number, time: number) {
    // The rig already solved the hands, ground clearance and body pivot.
    // Measure the outer blade's travel including all three, in the blade frame.
    weapon.updateWorldMatrix(true, false);
    this.grip.setFromMatrixPosition(weapon.matrixWorld);
    this.axis.setFromMatrixColumn(weapon.matrixWorld, 1).normalize();
    const dt = time - (this.lastPoseTime ?? time);
    if (dt > 0) {
      const arc = (side > 0 ? fromRight : fromLeft)[this.attack];
      this.travel.copy(arc.normal);
      if (this.queued) {
        const next = (side > 0 ? fromLeft : fromRight)[this.queued];
        this.travel.lerp(next.normal, MathUtils.smootherstep(this.phase, .76, .97));
      }
      this.travel.applyAxisAngle(up, this.chestAim).applyQuaternion(this.inverse.copy(basis).invert());
      const bank = Math.atan2(this.travel.x, this.travel.z);
      weapon.getWorldQuaternion(this.inverse).invert();
      const oldEdge = this.travel.copy(this.lastEdge).applyQuaternion(this.inverse);
      const carried = Math.atan2(-oldEdge.z, oldEdge.x);
      const motion = this.travel.subVectors(this.axis, this.lastAxis).multiplyScalar(.72 * tip)
        .add(this.grip).sub(this.lastGrip).applyQuaternion(this.inverse);
      const speed = Math.hypot(motion.x, motion.z) / dt;
      const tangent = Math.atan2(-motion.z, motion.x);

      // Bank into the cutting plane while the blade is outside. Across the
      // body the two edges lie along the actual sweep, even during a redirect.
      const front = MathUtils.smootherstep(-blade.z, -.28, .30);
      const weight = front * MathUtils.smoothstep(speed, .25, 1.1);
      const cutting = bank + weight * edgeTurn(tangent - bank);
      const catchWeight = this.queued ? 0 : MathUtils.smootherstep(this.phase, .80, .98);
      const change = MathUtils.lerp(edgeTurn(cutting - carried), shortest(-carried), catchWeight);
      const bankStep = (14 + 2 * front + 8 * this.impactPulse) * dt;
      this.roll = carried + MathUtils.clamp(change, -bankStep, bankStep);
    }
    weapon.rotateY(this.roll);
    weapon.updateWorldMatrix(false, false);
    this.lastEdge.setFromMatrixColumn(weapon.matrixWorld, 0).normalize();
    this.lastAxis.copy(this.axis);
    this.lastGrip.copy(this.grip);
    this.lastPoseTime = time;
  }

  get raisedHilt() {
    if (this.passing) return MathUtils.smootherstep(this.phase,.08,.35)*(1-MathUtils.smootherstep(this.phase,.40,.61));
    if (this.spinning) return 0;
    return MathUtils.smootherstep(this.phase, .06, .30) * (1 - MathUtils.smootherstep(this.phase, .42, .70));
  }
  get transfer() { return MathUtils.smootherstep(this.phase, .23, .58); }
  get settle() { return MathUtils.smootherstep(this.phase, .38, .62) * (1 - MathUtils.smootherstep(this.phase, .66, .94)); }
  get reach() { return Math.sin(Math.PI * this.phase) ** 2; }
}
