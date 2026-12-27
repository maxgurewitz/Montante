import { MathUtils, Vector2 } from "three";
import { flag, num, struct } from "./rules/columns";

// Vertical flight in metres. The cloak catches air on descent, so opening it
// late brakes an existing fall and releasing it restores ordinary gravity.
const gravity = 38, glideGravity = 8, glideSink = 1.9, glideBrake = 30;
const glideTurnRate = Math.PI, stickDeadZone = .10;
const origin = new Vector2();
export const normalLeapCeiling = 1.48;
export const featherJump = { heightMultiplier: 2.5, secondRise: 2.4 } as const;
export function slamRadius(peak: number) {
  return peak > normalLeapCeiling + 1e-6 ? peak * .825 : 0;
}
// The inner three quarters deal damage. The outer quarter staggers.
export const slamDamageFraction = .75;

export class LeapArc extends struct({
  height: num(), peak: num(), age: num(), doubled: flag(), glide: num(), glideSeconds: num(), kickAge: num(Infinity),
  vy: num(), duration: num(), launchSpeed: num(), rise: num(), feathered: flag(),
}) {
  constructor(rise: number, feathered: boolean) {
    super();
    this.rise = rise;
    this.feathered = feathered;
    this.vy = this.launchSpeed = Math.sqrt(2 * gravity * rise);
    this.duration = 2 * this.vy / gravity;
  }

  // Only a successful second takeoff adds a strike. Peak height controls
  // the shockwave's reach independently, including during a long glide.
  get slamDamage() { return this.doubled ? 3 : 2; }

  boost() {
    if (!this.feathered || this.doubled || this.height <= 0) return false;
    this.doubled = true;
    this.glideSeconds = 0;
    this.vy = this.launchSpeed = Math.sqrt(2 * gravity * featherJump.secondRise);
    this.kickAge = 0;
    return true;
  }

  // Both the landing predictor and integrator use this two-stage descent:
  // accelerate/brake to a terminal sink rate, then drift at that speed.
  private descent(hold: boolean, time = Infinity) {
    const down = Math.max(0, -this.vy);
    const upTime = Math.max(0, this.vy / gravity);
    const height = this.height + .5 * gravity * upTime * upTime;
    const gliding = this.feathered && hold;
    const acceleration = gliding ? (down > glideSink ? -glideBrake : glideGravity) : gravity;
    const transition = gliding ? Math.abs((glideSink - down) / acceleration) : Infinity;
    const toCruise = gliding ? (down + glideSink) * .5 * transition : Infinity;
    const landing = height > toCruise
      ? transition + (height - toCruise) / glideSink
      : height > 0 ? 2 * height / (down + Math.sqrt(Math.max(0, down*down + 2*acceleration*height))) : 0;
    const dt = Math.min(time, landing), ramp = Math.min(dt, transition);
    return { landing, dt, drop: (down + .5 * acceleration * ramp) * ramp + glideSink * (dt-ramp),
      speed: down + acceleration * ramp };
  }

  remaining(hold = false) {
    return Math.max(0, this.vy / gravity) + this.descent(hold).landing;
  }

  // Extrapolate the visible arc, continuing a glide only if it is already open.
  heightAfter(seconds: number) {
    const up = Math.min(seconds, Math.max(0, this.vy / gravity));
    const height = this.height + up * (this.vy - .5 * gravity * up);
    return Math.max(0,height-this.descent(this.glideSeconds>0,seconds-up).drop);
  }

  advance(dt: number, hold: boolean) {
    this.glideSeconds = 0;
    const up = Math.min(dt, Math.max(0, this.vy / gravity));
    this.height += up * (this.vy - .5 * gravity * up);
    if (up > 0) this.vy = Math.max(0, this.vy - gravity * up);
    this.peak = Math.max(this.peak, this.height);
    let used = up;
    if (dt > up) {
      const fall = this.descent(hold, dt - up);
      this.height = fall.dt >= fall.landing ? 0 : this.height - fall.drop;
      this.vy = -fall.speed;
      if (this.feathered && hold) this.glideSeconds = fall.dt;
      used += fall.dt;
    }
    const open = this.feathered && hold && this.vy <= 0 && this.height > 0;
    this.glide += ((open ? 1 : 0) - this.glide) * -Math.expm1(-12 * dt);
    this.age += used;
    this.kickAge += used;
    return used;
  }

  // Turn the horizontal flight vector only for the part of this step spent
  // descending under the open cloak. The visual glide blend outlasts release.
  steerGlide(travel: Vector2, input: Vector2) {
    const pressure = input.length();
    if (!this.glideSeconds || pressure <= stickDeadZone || !travel.lengthSq()) return 0;
    const error = Math.atan2(input.cross(travel), input.dot(travel));
    const limit = glideTurnRate * this.glideSeconds * (pressure-stickDeadZone)/(1-stickDeadZone);
    const yaw = Math.max(-limit, Math.min(limit, error));
    // World yaw turns +Z toward +X, clockwise in the horizontal Vector2.
    travel.rotateAround(origin, -yaw);
    return yaw;
  }

  get phase() {
    if (this.vy > 0) return .5 * (1 - this.vy / this.launchSpeed);
    return .5 + .5 * Math.sqrt(Math.max(0, 1 - this.height / Math.max(.0001, this.peak)));
  }

  // Reach for the ground within a leg's length, regardless of glide duration.
  get landingReach() {
    return this.vy < 0 ? 1 - MathUtils.smootherstep(this.height, 0, .75) : 0;
  }
}
