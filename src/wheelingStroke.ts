import { CatmullRomCurve3, MathUtils, Quaternion, Vector3, type Object3D } from "three";
import { leftBladeGuard } from "./swingRedirect";

const up = new Vector3(0, 1, 0);
const tau = 2 * Math.PI;
const shortest = (a: number) => Math.atan2(Math.sin(a), Math.cos(a));
// Either edge can lead. Choose the one nearest the current grip orientation.
const edgeTurn = (angle: number) => .5 * shortest(2 * angle);

// The two curves share the same palm midpoints in rib-cage space. Yaw
// keys are relative to the starting side, so consecutive passes alternate.
const rightCatch = new Vector3(.09, .20, -.35);
const leftCatch = new Vector3(-.14, .25, -.32);
const rising = {
  normal: new Vector3(.95, 1, -.11).normalize(),
  yaw: [0, 2.49, 2.62, 1.75, .52, -.82, -1.39, -1.69],
  pitch: [0, .64, -.52, -.76, -.34, .51, .64, .49],
  palms: [
    rightCatch, new Vector3(.19, .57, -.30),
    new Vector3(.09, .98, -.18), new Vector3(-.015, 1.01, -.19),
    new Vector3(-.02, .65, -.51), new Vector3(-.065, .18, -.52),
    new Vector3(-.13, .135, -.39), new Vector3(-.16, .16, -.31),
    leftCatch,
  ],
};
const falling = {
  normal: new Vector3(.60, 1, .37).normalize(),
  yaw: [0, 2.46, 2.67, 1.88, .74, -.47, -1.39, -1.92],
  pitch: [0, .54, .82, .96, .66, -.13, -.27, .33],
  palms: [
    leftCatch, new Vector3(-.18, .39, -.31),
    new Vector3(-.16, .74, -.30), new Vector3(-.095, .86, -.32),
    new Vector3(.025, .60, -.52), new Vector3(.14, .24, -.49),
    new Vector3(.21, .11, -.36), new Vector3(.19, .12, -.29),
    rightCatch,
  ],
};
// Use the previous and next palm keys as padding so the spline crosses
// each shared guard without losing speed or changing tangent.
function handPath(pass: typeof rising, other: typeof rising) {
  return new CatmullRomCurve3([other.palms[other.palms.length - 2], ...pass.palms, other.palms[1]], false, "catmullrom", .43);
}
const risingPath = handPath(rising, falling);
const fallingPath = handPath(falling, rising);

function sampleArc(channel: "yaw" | "pitch", phase: number, side: number, right: number, left: number) {
  const count = rising[channel].length;
  const along = phase * count;
  const index = Math.floor(along), t = along - index;
  function value(i: number) {
    const flank = Math.abs(Math.floor(i / count)) % 2 ? -side : side;
    const key = (i + count) % count;
    if (key === 0) return flank > 0 ? right : left;
    const arc = flank > 0 ? rising : falling;
    return (channel === "yaw" ? flank : 1) * arc[channel][key];
  }
  // Unwrap adjacent yaw keys locally as the outside loop passes behind the
  // shoulders. Both ends use the same tangent as the adjoining pass.
  const delta = channel === "yaw" ? shortest : (n: number) => n;
  const p0 = value(index), next = value(index + 1);
  const step = delta(next - p0), p1 = p0 + step;
  const m0 = .5 * (delta(p0 - value(index - 1)) + step);
  const m1 = .5 * (step + delta(value(index + 2) - next));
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
  private queued = false;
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
    const path = side > 0 ? risingPath : fallingPath;
    const center = path.getPoint((1 + this.phase * (path.points.length - 3)) / (path.points.length - 1), this.grip);
    // IK expects the palm nearest the guard, not the midpoint of the grip.
    grip.lerp(center.addScaledVector(bladeInChest, handSpacing / 2), this.handWeight);
  }
  get handWeight() {
    const active = MathUtils.smootherstep(this.phase, 0, .16) * (1 - MathUtils.smootherstep(this.phase, .8, 1));
    return MathUtils.lerp(active, 1, this.linkWeight);
  }

  constructor(facing: number, heading: number, side: number) {
    this.facing = this.target = facing;
    this.aim(heading, side);
  }

  aim(heading: number, side: number) {
    let offset = shortest(heading - this.facing);
    // Either foot can receive a turn directly behind the fighter. Resolve
    // that tie using existing momentum, then the shoulder holding the sword.
    if (Math.PI - Math.abs(offset) < .04) {
      const loaded = Math.abs(this.yawRate) > .5 ? Math.sign(this.yawRate) : side;
      if (loaded * offset < 0) offset += loaded * tau;
    }
    this.target = this.facing + offset;
  }

  steer(change: number) { this.target += change; }

  link() { this.queued = true; }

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
    const cruise = cadence * (1 - .54 * gathering * turning);
    const acceleration = 3.6 * cadence * cadence;
    const remaining = 1 - this.phase;
    const targetRate = this.queued ? cruise : Math.min(cruise, Math.sqrt(2 * acceleration * remaining));
    const oldRate = this.rate;
    this.rate += MathUtils.clamp(targetRate - oldRate, -acceleration * dt, acceleration * dt);
    this.phase += .5 * (oldRate + this.rate) * dt;
    if (this.phase >= 1) {
      if (this.queued) {
        this.phase -= 1;
        this.pass++;
        this.queued = false;
      } else this.phase = 1;
    }

    const turnAcceleration = 14 + 4 * pivotPush;
    const pivotLimit = 6.7;
    // Plan the stop with the weaker foot's braking acceleration so changing
    // support cannot cut the turn velocity to zero in a single frame.
    const brakeStep = 5 * dt;
    const speed = Math.min(pivotLimit, Math.sqrt(20 * Math.abs(error) + brakeStep * brakeStep) - brakeStep);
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
    const yaw = sampleArc("yaw", this.phase, side, rightYaw, leftBladeGuard.yaw);
    const loopPitch = sampleArc("pitch", this.phase, side, rightPitch, leftBladeGuard.pitch);
    const normal = (side > 0 ? rising : falling).normal;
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
      const arc = side > 0 ? rising : falling;
      this.travel.copy(arc.normal);
      if (this.queued) {
        const next = side > 0 ? falling : rising;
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
      this.roll = carried + MathUtils.clamp(change, -14 * dt, 14 * dt);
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
