import { MathUtils, Vector2, Vector3, type Matrix4 } from "three";
import { flag, group, int, maybe, num, optional, sign, struct, vec2 } from "./rules/columns";

const swingSpeed = MathUtils.degToRad(1000);
export const swordSpeedLimit = MathUtils.degToRad(1400);
// Normalized velocity of a smootherstep stroke. Full extension is a peak,
// with a smooth acceleration and release on either side.
export function strikePulse(progress: number) {
  if (progress <= 0 || progress >= 1) return 0;
  return (4 * progress * (1 - progress)) ** 2;
}
export function strokeSpeedLimit(pulse: number) {
  return MathUtils.lerp(swingSpeed, swordSpeedLimit, pulse);
}
export const leftBladeGuard = { yaw: -1.92, pitch: .45 };
const bladeAcceleration = MathUtils.degToRad(4100);
const driveTorque = .82;
const reversalTorque = .52;
const burstTorque = 3.6 * driveTorque;
// The tip must clear a useful arc before a return stroke can cut again.
export const returnArc = MathUtils.degToRad(35);
export const catchArc = MathUtils.degToRad(65);
const pivotAcceleration = MathUtils.degToRad(2000);
const pivotSpeed = MathUtils.degToRad(490);
const shortest = (angle: number) => Math.atan2(Math.sin(angle), Math.cos(angle));

// Side cuts within arm's reach can stay on the running track. For a wider
// turn, follow the loaded shoulder across the yaw seam to the new target.
export function strikeTurn(facing: number, heading: number, side: number, speed: number) {
  const offset = shortest(heading - facing);
  const threshold = MathUtils.degToRad(MathUtils.lerp(65, 92, MathUtils.smoothstep(speed, .6, 5)));
  if (Math.abs(offset) < threshold) return 0;
  return offset * side < 0 ? offset + Math.sign(side) * 2 * Math.PI : offset;
}

// Measure drag from the press that started this cut. Unwrapping the input
// keeps a circle across the back of the fighter from flipping the correction.
export class StrokeAim extends struct({
  bearing: num(), previous: num(), travel: num(), bodySweep: flag(), sweepEnd: maybe(),
}) {
  get turning() { return this.bodySweep; }
  get sweepDirection() { return Math.sign(this.travel); }
  get bodyHeading() { return this.bearing + (this.sweepEnd ?? this.travel); }

  takeTurn() {
    if (this.bodySweep || Math.abs(this.travel) < Math.PI * .5) return false;
    this.bodySweep = true;
    return true;
  }

  begin(heading: number) {
    this.bearing = this.previous = heading;
    this.travel = 0;
    this.bodySweep = false;
    this.sweepEnd = undefined;
  }

  steer(heading: number) {
    this.travel += shortest(heading - this.previous);
    this.previous = heading;
    // A circle can drive one full step-around. Further laps of the same
    // held input cannot wind up another revolution or rearm damage.
    const lap = 2 * Math.PI;
    if (this.sweepEnd === undefined && Math.abs(this.travel) >= lap)
      this.sweepEnd = Math.sign(this.travel) * lap;
    const reach = MathUtils.degToRad(40);
    return this.bearing + MathUtils.clamp(this.travel, -reach, reach);
  }
}

// Brake early enough to come to rest at the requested angle. Include one
// integration step in the stopping distance so a small correction settles.
function approachSpeed(error: number, acceleration: number, dt: number) {
  const step = .5 * acceleration * dt;
  return Math.sign(error) * (Math.sqrt(step * step + 2 * acceleration * Math.abs(error)) - step);
}

const change = new Vector2();
export class SwingRedirect extends struct({
  yaw: num(), pitch: num(), velocity: vec2(), target: num(),
  pivot: optional(group({ start: num(), goal: num(), grip: num(), pitch: num(), releasing: flag() })),
  strokeDirection: sign(0), strokeStart: num(), furthest: num(), nextBearing: maybe(),
  burstPass: int(-1), burstAge: num(Infinity), pass: int(), braking: num(), flank: sign(), age: num(),
  done: flag(), pivotRate: num(), entrySpin: num(),
}) {
  get bodyTurn() { return !!this.pivot; }
  get awaitingCatch() { return this.nextBearing !== undefined; }

  constructor(heel: Matrix4, momentum: Vector2, pivotRate: number, entrySpin = 0, outgoing = 0) {
    super();
    this.pivotRate = pivotRate;
    this.entrySpin = entrySpin;
    const edge = new Vector3(0, 1, 0).transformDirection(heel);
    this.yaw = Math.atan2(edge.x, -edge.z);
    this.strokeStart = this.furthest = this.yaw;
    this.strokeDirection = outgoing;
    this.pitch = Math.atan2(edge.y, Math.hypot(edge.x, edge.z));
    this.velocity.copy(momentum);
  }

  turnWithBody(facing: number, travel: number, held: boolean) {
    this.nextBearing = undefined;
    const grip = shortest(this.yaw + facing);
    this.pivot = { start: facing, goal: facing + travel, grip, pitch: this.pitch, releasing: false };
    this.target = this.yaw - grip - travel;
    const handDirection = Math.sign(this.velocity.x + this.pivotRate);
    this.flank = Math.abs(grip) > .25 ? -Math.sign(grip) : handDirection || -Math.sign(travel);
    if (held || !this.strokeDirection) {
      this.strokeStart = this.furthest = this.yaw;
      this.strokeDirection = this.flank;
    }
    this.done = false;
  }

  guideTurn(heading: number) {
    const pivot = this.pivot;
    if (!pivot || pivot.releasing) return false;
    const move = shortest(heading - pivot.goal);
    pivot.goal += move;
    this.target -= move;
    return true;
  }

  aim(heading: number, side: number) {
    this.pivot = undefined;
    // Keep this arc unwrapped once chosen. A fast blade may coast beyond the
    // antipode while braking; that must not silently reverse the command.
    const offset = shortest(-heading - this.yaw);
    const moving = Math.sign(this.velocity.x) || -side;
    const ambiguous = Math.abs(offset) < .06 || Math.PI - Math.abs(offset) < .015;
    const flank = ambiguous ? moving : Math.sign(offset);
    const target = this.yaw + (Math.PI - Math.abs(offset) < .015 && offset * moving < 0
      ? offset + moving * 2 * Math.PI : offset);
    // Repeated clicks leading the tip in one direction can ask for another
    // cut beyond this arm's reach. Finish loading the far shoulder first.
    this.nextBearing = undefined;
    if (this.age > 0 && flank === this.strokeDirection && flank * (target - this.strokeStart) > Math.PI + .15) {
      this.nextBearing = heading;
      return;
    }
    this.flank = flank;
    this.target = target;
    if (!this.strokeDirection) {
      this.strokeDirection = Math.abs(this.velocity.x) > 1.15 ? moving : -side;
    }
    this.done = false;
  }

  steer(heading: number) {
    if (this.pivot) return this.guideTurn(heading);
    if (this.nextBearing !== undefined) {
      this.nextBearing = heading;
      return true;
    }
    // The finish belongs to the current shoulder once the edge crosses its aim.
    if (this.flank * (this.yaw - this.target) >= 0) return false;
    this.target += shortest(-heading - this.target);
    return true;
  }

  canReturn() {
    return (!this.pivot || this.pivot.releasing) && this.flank * (this.yaw - this.target) >= catchArc;
  }

  private trackStroke() {
    const dir = this.strokeDirection;
    if (dir * (this.yaw - this.furthest) > 0) this.furthest = this.yaw;
    if (this.flank === -dir && dir * (this.furthest - this.yaw) >= returnArc) {
      this.strokeStart = this.furthest;
      this.furthest = this.yaw;
      this.strokeDirection = -dir;
      this.pass++;
    }
  }

  advance(seconds: number, facing: number, phase: number, rate: number, rightGuard: Vector2) {
    if (seconds <= 0) return facing;
    const steps = Math.ceil(seconds * 120), dt = seconds / steps;
    const guard = this.flank > 0 ? rightGuard.x : leftBladeGuard.yaw;
    const guardPitch = this.flank > 0 ? rightGuard.y : leftBladeGuard.pitch;
    const end = this.target + guard;
    const acceleration = bladeAcceleration * rate;
    const power = MathUtils.smoothstep(phase, 0, .30);
    const burstDuration = .10;
    for (let i = 0; i < steps; i++) {
      // Anticipate crossing the selected bearing. Latch once per physical
      // stroke so dragging the aim ahead cannot sustain the burst.
      const speed = this.flank * this.velocity.x;
      const ahead = this.flank * (this.target - this.yaw);
      if (this.burstPass !== this.pass && speed > .65*swingSpeed && ahead >= 0 &&
          ahead <= speed * burstDuration * .55) {
        this.burstPass = this.pass;
        this.burstAge = 0;
      }
      // The hands can deliver the full snap once the torso faces the cut.
      const alignment = 1 - MathUtils.smoothstep(Math.abs(shortest(facing+this.target)), .16, 1.1);
      const pulse = speed > 0 ? alignment * strikePulse(this.burstAge / burstDuration) : 0;
      this.burstAge += dt;
      const loadingBackhand = this.flank !== this.strokeDirection;
      const torque = driveTorque * (loadingBackhand ? .64 : 1) + burstTorque*pulse;
      const maxSpeed = strokeSpeedLimit(pulse) * Math.min(1, (.29 + .71 * power) * rate);
      // Drive through the chosen bearing before lifting into the far guard.
      const follow = MathUtils.smoothstep((this.yaw - this.target) / guard, .02, .93);
      let pitch = MathUtils.lerp(.035, guardPitch, follow);
      let bladeGoal = end, carryRate = 0;
      if (this.pivot) {
        const pivot = this.pivot, remaining = pivot.goal - facing;
        // Carry the two-handed grip around with the hips. In the last step
        // the torso brakes and the hands let the edge pass the target.
        const releaseArc = Math.min(1.45, Math.abs(pivot.goal - pivot.start) * .52);
        const release = 1 - MathUtils.smootherstep(Math.abs(remaining), 0, releaseArc);
        if (release > .01) pivot.releasing = true;
        bladeGoal = this.target + remaining + MathUtils.lerp(pivot.grip, guard, release);
        pitch = MathUtils.lerp(pivot.pitch, guardPitch, release) - .24 * Math.sin(Math.PI * release);
        carryRate = -this.pivotRate;
      }
      const catchTorque = torque * (1 - .53 * follow);
      change.set(carryRate+approachSpeed(bladeGoal - this.yaw, acceleration*catchTorque, dt),
        approachSpeed(pitch - this.pitch, acceleration, dt)).clampLength(0, maxSpeed);
      // Catch the falling tip even during a hard horizontal reversal. Reserve
      // torque for the turn so both components respond on the input frame.
      const impulse = acceleration * dt;
      const tilt = MathUtils.clamp(change.y-this.velocity.y,-.76*impulse,.76*impulse);
      const reversing = change.x * this.velocity.x < 0;
      // Catch the added speed before the far guard. A player-commanded
      // reversal still has to brake the full incoming momentum.
      const catching = this.burstAge < 2*burstDuration && this.burstPass===this.pass && speed>Math.abs(change.x);
      // Catch the brief strike peak firmly with the whole body, then let the
      // remaining weight run into the plant before powering the backhand.
      const peakCatch = 1 + 5 * MathUtils.smoothstep(Math.abs(this.velocity.x), .50*swingSpeed, 1.10*swingSpeed);
      const response = reversing ? reversalTorque*peakCatch : catching ? driveTorque + burstTorque : torque;
      const turn = Math.sqrt(impulse*impulse-tilt*tilt) * response;
      const load = MathUtils.clamp(this.velocity.x / swingSpeed,-1,1) * (reversing ? 1 : follow);
      this.braking = MathUtils.damp(this.braking,load,12,dt);
      this.velocity.x += MathUtils.clamp(change.x-this.velocity.x,-turn,turn);
      this.velocity.y += tilt;
      this.velocity.clampLength(0,swordSpeedLimit);
      this.yaw += this.velocity.x * dt;
      this.trackStroke();
      this.pitch += this.velocity.y * dt;
      const error = this.pivot ? this.pivot.goal-facing : shortest(-this.target-facing);
      const speedLimit = this.pivot ? 5.4*rate : pivotSpeed;
      const wanted = MathUtils.clamp(approachSpeed(error,pivotAcceleration,dt),-speedLimit,speedLimit);
      this.pivotRate += MathUtils.clamp(wanted-this.pivotRate,-pivotAcceleration*dt,pivotAcceleration*dt);
      facing += this.pivotRate * dt;
    }
    this.age += seconds;
    this.done = Math.abs(end-this.yaw)<.025 && Math.abs(guardPitch-this.pitch)<.025 &&
      this.velocity.length()<.55 && Math.abs(shortest(-this.target-facing))<.04 && Math.abs(this.pivotRate)<.6;
    if (this.done && this.nextBearing !== undefined) {
      this.strokeStart = this.furthest = this.yaw;
      this.aim(this.nextBearing, this.flank);
      // Even a second cut in the same direction needs fresh blade travel to hit.
      this.strokeDirection = -this.flank;
    }
    return facing;
  }

  guardAt(facing: number) {
    return Math.sin(this.yaw+facing)>=0 ? 1 : -1;
  }

  pose(blade: Vector3, facing: number) {
    const local = this.yaw + facing;
    blade.set(Math.sin(local)*Math.cos(this.pitch), Math.sin(this.pitch), -Math.cos(local)*Math.cos(this.pitch));
  }
}
