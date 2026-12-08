import { MathUtils, Quaternion, Vector3 } from "three";

const blendTime = .30;
const carryTime = .14;

function point() { return { last: new Vector3(), velocity: new Vector3() }; }
function rotation() { return { last: new Quaternion(), axis: new Vector3(), speed: 0 }; }

// Track the authored targets before limb IK. Blending the wrists and sword in
// their working spaces lets both hands stay on the hilt throughout the pivot.
export class WhirlwindEntry {
  readonly pelvis = point();
  readonly ankles = [point(), point()];
  readonly kneePoles = [point(), point()];
  readonly grip = point();
  readonly elbow = point();
  readonly supportElbow = point();
  readonly hips = rotation();
  readonly chest = rotation();
  readonly head = rotation();
  readonly soles = [rotation(), rotation()];
  readonly sword = rotation();
  yawSpeed = 0;
  private lastYaw = 0;
  private lastTime = NaN;
  private sampling = false;
  private dt = 0;
  private weight = 0;
  private travel = 0;
  private readonly relative = new Quaternion();
  private readonly carried = new Quaternion();

  reset() { this.lastTime = NaN; this.yawSpeed = 0; }

  frame(time: number, yaw: number, age?: number) {
    this.sampling = age === undefined;
    if (age !== undefined) {
      this.weight = Number.isFinite(this.lastTime) ? 1 - MathUtils.smootherstep(age, 0, blendTime) : 0;
      this.travel = WhirlwindEntry.carry(age);
      return;
    }
    const dt = time - this.lastTime;
    this.dt = dt > 0 && dt < .1 ? dt : 0;
    const turn = yaw - this.lastYaw;
    this.yawSpeed = this.dt ? Math.atan2(Math.sin(turn), Math.cos(turn)) / this.dt : 0;
    this.lastTime = time;
    this.lastYaw = yaw;
  }

  // Distance travelled with unit initial speed and a smooth stop.
  static carry(age: number) {
    const t = Math.min(1, age / carryTime);
    return carryTime * (1 - (1-t)**3) / 3;
  }

  point(track: ReturnType<typeof point>, value: Vector3) {
    if (this.sampling) {
      track.velocity.subVectors(value, track.last).multiplyScalar(this.dt ? 1 / this.dt : 0).clampLength(0, 8);
      track.last.copy(value);
    } else if (this.weight) {
      value.lerp(track.last, this.weight).addScaledVector(track.velocity, this.weight * this.travel);
    }
  }

  rotation(track: ReturnType<typeof rotation>, value: Quaternion) {
    if (this.sampling) {
      const delta = this.relative.copy(track.last).invert().multiply(value);
      const sign = delta.w < 0 ? -1 : 1;
      track.axis.set(delta.x * sign, delta.y * sign, delta.z * sign);
      const sine = track.axis.length();
      track.speed = this.dt ? Math.min(22, 2 * Math.atan2(sine, Math.abs(delta.w)) / this.dt) : 0;
      if (sine > 0) track.axis.multiplyScalar(1 / sine);
      track.last.copy(value);
    } else if (this.weight) {
      this.carried.copy(track.last).multiply(this.relative.setFromAxisAngle(track.axis, track.speed * this.travel));
      value.slerp(this.carried, this.weight);
    }
  }
}
