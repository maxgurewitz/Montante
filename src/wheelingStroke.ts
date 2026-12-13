import { CatmullRomCurve3, MathUtils, Quaternion, Vector3, type Matrix4, type Object3D } from "three";
import { leftBladeGuard } from "./swingRedirect";

const up = new Vector3(0, 1, 0);
const tau = 2 * Math.PI;
const shortest = (a: number) => Math.atan2(Math.sin(a), Math.cos(a));
// Either edge can lead. Choose the one nearest the current grip orientation.
const edgeTurn = (angle: number) => .5 * shortest(2 * angle);

export type WheelArc = "rising" | "falling";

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
const fromRight = {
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
  private flank: number;
  private clock = 0;
  private spinDirection = 0;
  private spinDistance = 0;
  private spinPass = -1;
  spinWeight = 0;
  get turnArc() { return this.spinDirection ? this.spinDistance : 0; }
  // Mid-pass corrections need a footfall even when the heading change is
  // too small to warrant a full spinning step. Ignore the opening windup.
  get adjustmentArc() {
    return !this.spinDirection && (this.pass > 0 || this.phase > .18)
      ? Math.abs(this.target - this.facing) : 0;
  }
  get rising() { return this.arc === "rising"; }
  private get contact() { return this.rising ? .534 : .558; }
  get impactPulse() {
    const offset = (this.phase - this.contact) / .135;
    return Math.max(0, 1 - offset * offset) ** 2;
  }
  private queued?: WheelArc;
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
  private liftSpeed = 0;
  // Mid-swing, read a little farther along the blade and anticipate its
  // height at the end of the input. Fade back to the static carry at rest.
  get followThrough() {
    return this.handWeight * (.30 * this.axis.y + MathUtils.clamp(.08 * this.liftSpeed, -.48, .48));
  }

  poseGrip(grip: Vector3, bladeInChest: Vector3, handSpacing: number, side: number) {
    const path = (side > 0 ? fromRight : fromLeft)[this.arc].palms;
    const center = path.getPoint((1 + this.phase * (path.points.length - 3)) / (path.points.length - 1), this.grip);
    // IK expects the palm nearest the guard, not the midpoint of the grip.
    grip.lerp(center.addScaledVector(bladeInChest, handSpacing / 2), this.handWeight);
  }
  get handWeight() {
    const active = MathUtils.smootherstep(this.phase, 0, .16) * (1 - MathUtils.smootherstep(this.phase, .8, 1));
    return MathUtils.lerp(active, 1, this.linkWeight);
  }

  constructor(facing: number, heading: number, side: number, private arc: WheelArc, heel?: Matrix4) {
    this.facing = this.target = facing;
    this.flank = side;
    if (heel) this.lastAxis.setFromMatrixColumn(heel, 1).normalize();
    this.aim(heading, side);
  }

  aim(heading: number, side: number) {
    let offset = shortest(heading - this.facing);
    // Keep the selected route through wraparound and repeated clicks at the
    // same target. Replanning on each click can reverse a half-finished turn.
    const adjustment = shortest(heading - this.target);
    const opening = this.phase < .12 && Math.abs(this.yawRate) < 1.5;
    if (this.spinDirection && Math.abs(adjustment) < .62 && !(opening && Math.abs(offset) < 1.5)) {
      this.target += adjustment;
      return;
    }
    // Only go the long way when the target is behind the loaded shoulder.
    // Read the posed axis, since a linked attack may be on its way to the
    // opposite guard already. A near-vertical blade has no strong side.
    const lateral = this.lastAxis.lengthSq()
      ? this.lastAxis.x * Math.cos(this.facing) - this.lastAxis.z * Math.sin(this.facing)
      : side;
    const direction = Math.sign(lateral);
    const canStep = this.phase < .12 || this.phase > .58;
    const behind = Math.PI - Math.abs(offset) < .04;
    const spinning = canStep && Math.abs(lateral) > .32 && (direction * offset < -1.72 || behind) &&
      direction * this.yawRate > -1.5;
    this.spinDirection = spinning ? direction : 0;
    if (spinning) {
      if (direction * offset < 0) offset += direction * tau;
      this.spinDistance = Math.abs(offset);
      this.spinPass = this.pass + Number(this.phase > .58);
    } else if (behind) {
      const loaded = Math.abs(this.yawRate) > .5 ? Math.sign(this.yawRate) : side;
      if (loaded * offset < 0) offset += loaded * tau;
    }
    this.target = this.facing + offset;
  }

  steer(change: number) {
    // A quick opening flick can choose a step. Once under way a drag bends
    // the selected turn without repeatedly adding revolutions.
    if (this.phase < .12 && Math.abs(this.yawRate) < 1.5)
      this.aim(this.target + change, this.flank);
    else this.target += change;
  }

  link(arc: WheelArc) { this.queued = arc; }

  get turnSettled() { return Math.abs(this.target - this.facing) < .02 && Math.abs(this.yawRate) < .24; }

  advance(dt: number, carry: number, brace: number, pivotPush = 0) {
    // Keep the stance loaded between passes. Late clicks blend in over time.
    const linking = (this.queued && this.phase > .65) || (this.pass > 0 && this.phase < .12);
    this.linkWeight = MathUtils.damp(this.linkWeight, Number(linking), 17, dt);
    const error = this.target - this.facing;
    // A wide redirect spends longer gathering over the turning foot. Keep
    // playing the windup while the hips catch the newly requested bearing.
    const gathering = 1 - MathUtils.smootherstep(this.phase, .40, .54);
    const turning = MathUtils.smoothstep(Math.abs(error), .35, 1.9);
    const cadence = (1 + .10 * pivotPush) / (1.12 - .17 * carry + .07 * brace);
    const spinning = this.spinDirection !== 0;
    const cruise = cadence * (1 - (spinning ? .30 : .54) * gathering * turning);
    const acceleration = 3.6 * cadence * cadence;
    const remaining = 1 - this.clock;
    const targetRate = this.queued ? cruise : Math.min(cruise, Math.sqrt(2 * acceleration * remaining));
    const oldRate = this.rate;
    this.rate += MathUtils.clamp(targetRate - oldRate, -acceleration * dt, acceleration * dt);
    this.clock += .5 * (oldRate + this.rate) * dt;
    if (this.clock >= 1) {
      if (this.queued) {
        this.clock -= 1;
        this.flank *= -1;
        this.pass++;
        this.arc = this.queued;
        this.queued = undefined;
      } else this.clock = 1;
    }

    // Redistribute time inside the stroke, keeping the total duration and
    // the shared guard tangents. The falling path needs a stronger burst.
    const t = this.clock - this.contact;
    const burst = Math.max(0, 1 - (t / .23) ** 2) ** 5;
    this.phase = this.clock + t * burst * (this.rising ? .56 : .90);

    const spin = MathUtils.smoothstep(this.spinDirection * error, .05, .66);
    this.spinWeight = MathUtils.damp(this.spinWeight, spin, 12, dt);
    // During the previous follow-through, gather over the pivot before
    // committing the next pass. Carry the torso through contact.
    const loading = spinning && this.pass < this.spinPass;
    const push = loading ? 5 : 14 + 4 * pivotPush + 5 * this.spinWeight;
    // When a late correction brings the target closer, catch the turn on
    // the planted leg rather than overshooting and pivoting back again.
    const stopping = spinning && !loading && this.yawRate * error > 0
      ? Math.min(30, this.yawRate ** 2 / (2 * Math.max(.02, Math.abs(error)))) : 0;
    const turnAcceleration = Math.max(push, stopping);
    const pivotLimit = 6.7 + 1.05 * this.spinWeight;
    // Plan the stop with the weaker foot's braking acceleration so changing
    // support cannot cut the turn velocity to zero in a single frame.
    const brake = 10 + 4 * this.spinWeight;
    const brakeStep = .5 * brake * dt;
    const speed = Math.min(pivotLimit, Math.sqrt(2 * brake * Math.abs(error) + brakeStep * brakeStep) - brakeStep);
    const next = this.yawRate + MathUtils.clamp(Math.sign(error) * speed - this.yawRate, -turnAcceleration * dt, turnAcceleration * dt);
    const step = .5 * (next + this.yawRate) * dt;
    const landed = step * error >= 0 && Math.abs(step) >= Math.abs(error) && Math.abs(next) <= turnAcceleration * dt;
    this.facing += landed ? error : step;
    this.yawRate = landed ? 0 : next;
    if (this.turnSettled) this.spinDirection = 0;
    // Let the upper body steer into a new bearing while the turning foot
    // catches up. Ease out as the hips arrive and the hands settle in guard.
    const lead = MathUtils.clamp(this.target - this.facing - .06 * this.yawRate, -.65, .65);
    const rate = MathUtils.clamp(12 * (lead - this.aimLead), -4, 4);
    this.aimLeadRate = MathUtils.damp(this.aimLeadRate, rate, 20, dt);
    this.aimLead += this.aimLeadRate * dt;
  }

  blade(out: Vector3, side: number, rightYaw: number, rightPitch: number) {
    const keys = this.rising ? rising : falling;
    const yaw = sampleArc(keys, "yaw", this.phase, side, rightYaw, leftBladeGuard.yaw);
    const loopPitch = sampleArc(keys, "pitch", this.phase, side, rightPitch, leftBladeGuard.pitch);
    const normal = (side > 0 ? fromRight : fromLeft)[this.arc].normal;
    const cutPitch = Math.atan((normal.z * Math.cos(yaw) - normal.x * Math.sin(yaw)) / normal.y);
    const exit = 1 - MathUtils.smootherstep(this.phase, .64, .78);
    const pitch = MathUtils.lerp(loopPitch, cutPitch, exit * MathUtils.smootherstep(Math.cos(yaw), .15, .68));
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
      const rise = this.grip.y - this.lastGrip.y + .85 * (this.axis.y - this.lastAxis.y);
      this.liftSpeed = MathUtils.damp(this.liftSpeed, rise / dt, 35, dt);
      const arc = (side > 0 ? fromRight : fromLeft)[this.arc];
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
      const bankStep = (14 + 8 * this.impactPulse) * dt;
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
    return MathUtils.smootherstep(this.phase, .06, .30) * (1 - MathUtils.smootherstep(this.phase, .42, .70));
  }
  get transfer() { return MathUtils.smootherstep(this.phase, .23, .58); }
  get settle() { return MathUtils.smootherstep(this.phase, .38, .62) * (1 - MathUtils.smootherstep(this.phase, .66, .94)); }
  get reach() { return Math.sin(Math.PI * this.phase) ** 2; }
}
