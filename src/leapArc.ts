import { MathUtils, Vector2 } from "three";
import { type Columns, flag, num } from "./rules/columns";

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

export const leapArc = {
  height: num(), peak: num(), age: num(), doubled: flag(), glide: num(), glideSeconds: num(), kickAge: num(Infinity),
  vy: num(), duration: num(), launchSpeed: num(), rise: num(), feathered: flag(),
};
export type LeapArc = Columns<typeof leapArc>;

export function beginArc(arc: LeapArc, e: number, rise: number, feathered: boolean) {
  arc.rise[e] = rise;
  arc.feathered[e] = Number(feathered);
  arc.vy[e] = arc.launchSpeed[e] = Math.sqrt(2 * gravity * rise);
  arc.duration[e] = 2 * arc.vy[e] / gravity;
}

// Only a successful second takeoff adds a strike. Peak height controls
// the shockwave's reach independently, including during a long glide.
export function slamDamage(arc: LeapArc, e: number) { return arc.doubled[e] ? 3 : 2; }

export function boostArc(arc: LeapArc, e: number) {
  if (!arc.feathered[e] || arc.doubled[e] || arc.height[e] <= 0) return false;
  arc.doubled[e] = 1;
  arc.glideSeconds[e] = 0;
  arc.vy[e] = arc.launchSpeed[e] = Math.sqrt(2 * gravity * featherJump.secondRise);
  arc.kickAge[e] = 0;
  return true;
}

// Both the landing predictor and integrator use this two-stage descent:
// accelerate/brake to a terminal sink rate, then drift at that speed.
function arcDescent(arc: LeapArc, e: number, hold: boolean, time = Infinity) {
  const down = Math.max(0, -arc.vy[e]);
  const upTime = Math.max(0, arc.vy[e] / gravity);
  const height = arc.height[e] + .5 * gravity * upTime * upTime;
  const gliding = arc.feathered[e] && hold;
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

export function arcRemaining(arc: LeapArc, e: number, hold = false) {
  return Math.max(0, arc.vy[e] / gravity) + arcDescent(arc, e, hold).landing;
}

// Extrapolate the visible arc, continuing a glide only if it is already open.
export function arcHeightAfter(arc: LeapArc, e: number, seconds: number) {
  const up = Math.min(seconds, Math.max(0, arc.vy[e] / gravity));
  const height = arc.height[e] + up * (arc.vy[e] - .5 * gravity * up);
  return Math.max(0,height-arcDescent(arc, e, arc.glideSeconds[e]>0, seconds-up).drop);
}

export function advanceArc(arc: LeapArc, e: number, dt: number, hold: boolean) {
  arc.glideSeconds[e] = 0;
  const up = Math.min(dt, Math.max(0, arc.vy[e] / gravity));
  arc.height[e] += up * (arc.vy[e] - .5 * gravity * up);
  if (up > 0) arc.vy[e] = Math.max(0, arc.vy[e] - gravity * up);
  arc.peak[e] = Math.max(arc.peak[e], arc.height[e]);
  let used = up;
  if (dt > up) {
    const fall = arcDescent(arc, e, hold, dt - up);
    arc.height[e] = fall.dt >= fall.landing ? 0 : arc.height[e] - fall.drop;
    arc.vy[e] = -fall.speed;
    if (arc.feathered[e] && hold) arc.glideSeconds[e] = fall.dt;
    used += fall.dt;
  }
  const open = arc.feathered[e] && hold && arc.vy[e] <= 0 && arc.height[e] > 0;
  arc.glide[e] += ((open ? 1 : 0) - arc.glide[e]) * -Math.expm1(-12 * dt);
  arc.age[e] += used;
  arc.kickAge[e] += used;
  return used;
}

// Turn the horizontal flight vector only for the part of this step spent
// descending under the open cloak. The visual glide blend outlasts release.
export function steerGlide(arc: LeapArc, e: number, travel: Vector2, input: Vector2) {
  const pressure = input.length();
  if (!arc.glideSeconds[e] || pressure <= stickDeadZone || !travel.lengthSq()) return 0;
  const error = Math.atan2(input.cross(travel), input.dot(travel));
  const limit = glideTurnRate * arc.glideSeconds[e] * (pressure-stickDeadZone)/(1-stickDeadZone);
  const yaw = Math.max(-limit, Math.min(limit, error));
  // World yaw turns +Z toward +X, clockwise in the horizontal Vector2.
  travel.rotateAround(origin, -yaw);
  return yaw;
}

export function arcPhase(arc: LeapArc, e: number) {
  if (arc.vy[e] > 0) return .5 * (1 - arc.vy[e] / arc.launchSpeed[e]);
  return .5 + .5 * Math.sqrt(Math.max(0, 1 - arc.height[e] / Math.max(.0001, arc.peak[e])));
}

// Reach for the ground within a leg's length, regardless of glide duration.
export function arcLandingReach(arc: LeapArc, e: number) {
  return arc.vy[e] < 0 ? 1 - MathUtils.smootherstep(arc.height[e], 0, .75) : 0;
}

