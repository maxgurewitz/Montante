// Vertical flight in metres. The cloak catches air on descent, so opening it
// late brakes an existing fall and releasing it restores ordinary gravity.
const gravity = 38, glideGravity = 8, glideSink = 1.9, glideBrake = 30;
export const normalLeapCeiling = 1.48;
export function slamRadius(peak: number) {
  return peak > normalLeapCeiling + 1e-6 ? peak * 1.65 : 0;
}

export class LeapArc {
  height = 0;
  peak = 0;
  age = 0;
  doubled = false;
  glide = 0;
  kickAge = Infinity;
  vy: number;
  readonly duration: number;
  private launchSpeed: number;

  constructor(readonly rise: number, readonly feathered: boolean) {
    this.vy = this.launchSpeed = Math.sqrt(2 * gravity * rise);
    this.duration = 2 * this.vy / gravity;
  }

  boost() {
    if (!this.feathered || this.doubled || this.height <= 0) return false;
    this.doubled = true;
    this.vy = this.launchSpeed = Math.sqrt(2 * gravity * 1.72);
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

  advance(dt: number, hold: boolean) {
    const up = Math.min(dt, Math.max(0, this.vy / gravity));
    this.height += up * (this.vy - .5 * gravity * up);
    if (up > 0) this.vy = Math.max(0, this.vy - gravity * up);
    this.peak = Math.max(this.peak, this.height);
    let used = up;
    if (dt > up) {
      const fall = this.descent(hold, dt - up);
      this.height = fall.dt >= fall.landing ? 0 : this.height - fall.drop;
      this.vy = -fall.speed;
      used += fall.dt;
    }
    const open = this.feathered && hold && this.vy <= 0 && this.height > 0;
    this.glide += ((open ? 1 : 0) - this.glide) * -Math.expm1(-12 * dt);
    this.age += used;
    this.kickAge += used;
    return used;
  }

  get phase() {
    if (this.vy > 0) return .5 * (1 - this.vy / this.launchSpeed);
    return .5 + .5 * Math.sqrt(Math.max(0, 1 - this.height / Math.max(.0001, this.peak)));
  }
}
