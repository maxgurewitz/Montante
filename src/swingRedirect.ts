import { MathUtils, Vector2, Vector3, type Matrix4 } from "three";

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
const pivotAcceleration = MathUtils.degToRad(2000);
const pivotSpeed = MathUtils.degToRad(490);
const shortest = (angle: number) => Math.atan2(Math.sin(angle), Math.cos(angle));

// Brake early enough to come to rest at the requested angle. Include one
// integration step in the stopping distance so a small correction settles.
function approachSpeed(error: number, acceleration: number, dt: number) {
  const step = .5 * acceleration * dt;
  return Math.sign(error) * (Math.sqrt(step * step + 2 * acceleration * Math.abs(error)) - step);
}

export class SwingRedirect {
  yaw: number;
  pitch: number;
  readonly velocity: Vector2;
  private readonly change = new Vector2();
  private target = 0;
  private strokeDirection = 0;
  private strokeStart: number;
  private furthest: number;
  private lapBearing = 0;
  private burstPass = -1;
  private burstAge = Infinity;
  pass = 0;
  braking = 0;
  flank = 1;
  age = 0;
  done = false;

  constructor(heel: Matrix4, momentum: Vector2, public pivotRate: number, readonly entrySpin = 0) {
    const edge = new Vector3(0, 1, 0).transformDirection(heel);
    this.yaw = Math.atan2(edge.x, -edge.z);
    this.strokeStart = this.furthest = this.yaw;
    this.pitch = Math.atan2(edge.y, Math.hypot(edge.x, edge.z));
    this.velocity = momentum.clone();
  }

  aim(heading: number, side: number) {
    // Keep this arc unwrapped once chosen. A fast blade may coast beyond the
    // antipode while braking; that must not silently reverse the command.
    const offset = shortest(-heading - this.yaw);
    const moving = Math.sign(this.velocity.x) || -side;
    const ambiguous = Math.abs(offset) < .06 || Math.PI - Math.abs(offset) < .015;
    this.flank = ambiguous ? moving : Math.sign(offset);
    this.target = this.yaw + (Math.PI - Math.abs(offset) < .015 && offset * moving < 0
      ? offset + moving * 2 * Math.PI : offset);
    if (!this.strokeDirection) {
      this.strokeDirection = Math.abs(this.velocity.x) > 1.15 ? moving : -side;
      this.lapBearing = this.target;
    }
    this.done = false;
  }

  canReturn() {
    return this.flank * (this.yaw - this.target) >= returnArc;
  }

  private trackStroke() {
    const dir = this.strokeDirection;
    if (dir * (this.yaw - this.furthest) > 0) this.furthest = this.yaw;
    if (this.flank === -dir && dir * (this.furthest - this.yaw) >= returnArc) {
      this.strokeStart = this.furthest;
      this.furthest = this.yaw;
      this.strokeDirection = -dir;
      this.lapBearing = this.target;
      this.pass++;
    } else if (this.flank === dir && dir * (this.target - this.lapBearing) >= 2 * Math.PI &&
        dir * (this.yaw - this.strokeStart) >= 2 * Math.PI) {
      this.strokeStart += dir * 2 * Math.PI;
      this.lapBearing += dir * 2 * Math.PI;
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
      const torque = driveTorque + burstTorque*pulse;
      const maxSpeed = strokeSpeedLimit(pulse) * Math.min(1, (.29 + .71 * power) * rate);
      // Drive through the chosen bearing before lifting into the far guard.
      const follow = MathUtils.smoothstep((this.yaw - this.target) / guard, .02, .93);
      const pitch = MathUtils.lerp(.035, guardPitch, follow);
      this.change.set(approachSpeed(end - this.yaw, acceleration*torque, dt),
        approachSpeed(pitch - this.pitch, acceleration, dt)).clampLength(0, maxSpeed);
      // Catch the falling tip even during a hard horizontal reversal. Reserve
      // torque for the turn so both components respond on the input frame.
      const impulse = acceleration * dt;
      const tilt = MathUtils.clamp(this.change.y-this.velocity.y,-.76*impulse,.76*impulse);
      const reversing = this.change.x * this.velocity.x < 0;
      // Catch the added speed before the far guard. A player-commanded
      // reversal still has to brake the full incoming momentum.
      const catching = this.burstAge < 2*burstDuration && this.burstPass===this.pass && speed>Math.abs(this.change.x);
      const response = reversing ? reversalTorque : catching ? driveTorque + burstTorque : torque;
      const turn = Math.sqrt(impulse*impulse-tilt*tilt) * response;
      const load = reversing ? MathUtils.clamp(this.velocity.x / swingSpeed,-1,1) : 0;
      this.braking = MathUtils.damp(this.braking,load,12,dt);
      this.velocity.x += MathUtils.clamp(this.change.x-this.velocity.x,-turn,turn);
      this.velocity.y += tilt;
      this.velocity.clampLength(0,swordSpeedLimit);
      this.yaw += this.velocity.x * dt;
      this.trackStroke();
      this.pitch += this.velocity.y * dt;
      const wanted = MathUtils.clamp(approachSpeed(shortest(-this.target-facing),pivotAcceleration,dt),-pivotSpeed,pivotSpeed);
      this.pivotRate += MathUtils.clamp(wanted-this.pivotRate,-pivotAcceleration*dt,pivotAcceleration*dt);
      facing += this.pivotRate * dt;
    }
    this.age += seconds;
    this.done = Math.abs(end-this.yaw)<.025 && Math.abs(guardPitch-this.pitch)<.025 &&
      this.velocity.length()<.55 && Math.abs(shortest(-this.target-facing))<.04 && Math.abs(this.pivotRate)<.6;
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
