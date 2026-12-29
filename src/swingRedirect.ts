import { MathUtils, type Matrix4, Vector2, Vector3 } from "three";
import { type Columns, flag, int, maybe, missing, num, optional, putRow, sign, vec2 } from "./rules/columns";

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
export const strokeAim = {
  bearing: num(), previous: num(), travel: num(), bodySweep: flag(), sweepEnd: maybe(),
};
export type StrokeAim = Columns<typeof strokeAim>;

export function aimTurning(aim: StrokeAim, e: number) { return aim.bodySweep[e]; }
export function aimSweepDirection(aim: StrokeAim, e: number) { return Math.sign(aim.travel[e]); }
export function aimBodyHeading(aim: StrokeAim, e: number) { return aim.bearing[e] + ((missing(aim.sweepEnd[e]) ? aim.travel[e] : aim.sweepEnd[e])); }

export function takeAimTurn(aim: StrokeAim, e: number) {
  if (aim.bodySweep[e] || Math.abs(aim.travel[e]) < Math.PI * .5) return false;
  aim.bodySweep[e] = 1;
  return true;
}

export function beginAim(aim: StrokeAim, e: number, heading: number) {
  aim.bearing[e] = aim.previous[e] = heading;
  aim.travel[e] = 0;
  aim.bodySweep[e] = 0;
  aim.sweepEnd[e] = NaN;
}

export function steerAim(aim: StrokeAim, e: number, heading: number) {
  aim.travel[e] += shortest(heading - aim.previous[e]);
  aim.previous[e] = heading;
  // A circle can drive one full step-around. Further laps of the same
  // held input cannot wind up another revolution or rearm damage.
  const lap = 2 * Math.PI;
  if (missing(aim.sweepEnd[e]) && Math.abs(aim.travel[e]) >= lap)
    aim.sweepEnd[e] = Math.sign(aim.travel[e]) * lap;
  const reach = MathUtils.degToRad(40);
  return aim.bearing[e] + MathUtils.clamp(aim.travel[e], -reach, reach);
}


// Brake early enough to come to rest at the requested angle. Include one
// integration step in the stopping distance so a small correction settles.
function approachSpeed(error: number, acceleration: number, dt: number) {
  const step = .5 * acceleration * dt;
  return Math.sign(error) * (Math.sqrt(step * step + 2 * acceleration * Math.abs(error)) - step);
}

const change = new Vector2();
export const swingRedirect = {
  yaw: num(), pitch: num(), velocity: vec2(), target: num(),
  pivot: optional({ start: num(), goal: num(), grip: num(), pitch: num(), releasing: flag() }),
  strokeDirection: sign(0), strokeStart: num(), furthest: num(), nextBearing: maybe(),
  burstPass: int(-1), burstAge: num(Infinity), pass: int(), braking: num(), flank: sign(), age: num(),
  done: flag(), pivotRate: num(), entrySpin: num(),
};
export type SwingRedirect = Columns<typeof swingRedirect>;

export function redirectTurnsBody(redirect: SwingRedirect, e: number) { return !!redirect.pivot.on[e]; }
export function redirectAwaitsCatch(redirect: SwingRedirect, e: number) { return !missing(redirect.nextBearing[e]); }

export function beginRedirect(redirect: SwingRedirect, e: number, heel: Matrix4, momentum: Vector2, pivotRate: number, entrySpin = 0, outgoing = 0) {
  redirect.pivotRate[e] = pivotRate;
  redirect.entrySpin[e] = entrySpin;
  const edge = new Vector3(0, 1, 0).transformDirection(heel);
  redirect.yaw[e] = Math.atan2(edge.x, -edge.z);
  redirect.strokeStart[e] = redirect.furthest[e] = redirect.yaw[e];
  redirect.strokeDirection[e] = outgoing;
  redirect.pitch[e] = Math.atan2(edge.y, Math.hypot(edge.x, edge.z));
  redirect.velocity.at(e).copy(momentum);
}

export function turnRedirect(redirect: SwingRedirect, e: number, facing: number, travel: number, held: boolean) {
  redirect.nextBearing[e] = NaN;
  const grip = shortest(redirect.yaw[e] + facing);
  putRow(redirect.pivot, e, { start: facing, goal: facing + travel, grip, pitch: redirect.pitch[e], releasing: false });
  redirect.target[e] = redirect.yaw[e] - grip - travel;
  const handDirection = Math.sign(redirect.velocity.x[e] + redirect.pivotRate[e]);
  redirect.flank[e] = Math.abs(grip) > .25 ? -Math.sign(grip) : handDirection || -Math.sign(travel);
  if (held || !redirect.strokeDirection[e]) {
    redirect.strokeStart[e] = redirect.furthest[e] = redirect.yaw[e];
    redirect.strokeDirection[e] = redirect.flank[e];
  }
  redirect.done[e] = 0;
}

export function guideRedirect(redirect: SwingRedirect, e: number, heading: number) {
  const pivot = redirect.pivot.on[e];
  if (!pivot || redirect.pivot.releasing[e]) return false;
  const move = shortest(heading - redirect.pivot.goal[e]);
  redirect.pivot.goal[e] += move;
  redirect.target[e] -= move;
  return true;
}

export function aimRedirect(redirect: SwingRedirect, e: number, heading: number, side: number) {
  redirect.pivot.on[e] = 0;
  // Keep this arc unwrapped once chosen. A fast blade may coast beyond the
  // antipode while braking; that must not silently reverse the command.
  const offset = shortest(-heading - redirect.yaw[e]);
  const moving = Math.sign(redirect.velocity.x[e]) || -side;
  const ambiguous = Math.abs(offset) < .06 || Math.PI - Math.abs(offset) < .015;
  const flank = ambiguous ? moving : Math.sign(offset);
  const target = redirect.yaw[e] + (Math.PI - Math.abs(offset) < .015 && offset * moving < 0
    ? offset + moving * 2 * Math.PI : offset);
  // Repeated clicks leading the tip in one direction can ask for another
  // cut beyond this arm's reach. Finish loading the far shoulder first.
  redirect.nextBearing[e] = NaN;
  if (redirect.age[e] > 0 && flank === redirect.strokeDirection[e] && flank * (target - redirect.strokeStart[e]) > Math.PI + .15) {
    redirect.nextBearing[e] = heading;
    return;
  }
  redirect.flank[e] = flank;
  redirect.target[e] = target;
  if (!redirect.strokeDirection[e]) {
    redirect.strokeDirection[e] = Math.abs(redirect.velocity.x[e]) > 1.15 ? moving : -side;
  }
  redirect.done[e] = 0;
}

export function steerRedirect(redirect: SwingRedirect, e: number, heading: number) {
  if (redirect.pivot.on[e]) return guideRedirect(redirect, e, heading);
  if (!missing(redirect.nextBearing[e])) {
    redirect.nextBearing[e] = heading;
    return true;
  }
  // The finish belongs to the current shoulder once the edge crosses its aim.
  if (redirect.flank[e] * (redirect.yaw[e] - redirect.target[e]) >= 0) return false;
  redirect.target[e] += shortest(-heading - redirect.target[e]);
  return true;
}

export function redirectCanReturn(redirect: SwingRedirect, e: number) {
  return (!redirect.pivot.on[e] || redirect.pivot.releasing[e]) && redirect.flank[e] * (redirect.yaw[e] - redirect.target[e]) >= catchArc;
}

function trackRedirect(redirect: SwingRedirect, e: number) {
  const dir = redirect.strokeDirection[e];
  if (dir * (redirect.yaw[e] - redirect.furthest[e]) > 0) redirect.furthest[e] = redirect.yaw[e];
  if (redirect.flank[e] === -dir && dir * (redirect.furthest[e] - redirect.yaw[e]) >= returnArc) {
    redirect.strokeStart[e] = redirect.furthest[e];
    redirect.furthest[e] = redirect.yaw[e];
    redirect.strokeDirection[e] = -dir;
    redirect.pass[e]++;
  }
}

export function advanceRedirect(redirect: SwingRedirect, e: number, seconds: number, facing: number, phase: number, rate: number, rightGuard: Vector2) {
  if (seconds <= 0) return facing;
  const steps = Math.ceil(seconds * 120), dt = seconds / steps;
  const guard = redirect.flank[e] > 0 ? rightGuard.x : leftBladeGuard.yaw;
  const guardPitch = redirect.flank[e] > 0 ? rightGuard.y : leftBladeGuard.pitch;
  const end = redirect.target[e] + guard;
  const acceleration = bladeAcceleration * rate;
  const power = MathUtils.smoothstep(phase, 0, .30);
  const burstDuration = .10;
  for (let i = 0; i < steps; i++) {
    // Anticipate crossing the selected bearing. Latch once per physical
    // stroke so dragging the aim ahead cannot sustain the burst.
    const speed = redirect.flank[e] * redirect.velocity.x[e];
    const ahead = redirect.flank[e] * (redirect.target[e] - redirect.yaw[e]);
    if (redirect.burstPass[e] !== redirect.pass[e] && speed > .65*swingSpeed && ahead >= 0 &&
        ahead <= speed * burstDuration * .55) {
      redirect.burstPass[e] = redirect.pass[e];
      redirect.burstAge[e] = 0;
    }
    // The hands can deliver the full snap once the torso faces the cut.
    const alignment = 1 - MathUtils.smoothstep(Math.abs(shortest(facing+redirect.target[e])), .16, 1.1);
    const pulse = speed > 0 ? alignment * strikePulse(redirect.burstAge[e] / burstDuration) : 0;
    redirect.burstAge[e] += dt;
    const loadingBackhand = redirect.flank[e] !== redirect.strokeDirection[e];
    const torque = driveTorque * (loadingBackhand ? .64 : 1) + burstTorque*pulse;
    const maxSpeed = strokeSpeedLimit(pulse) * Math.min(1, (.29 + .71 * power) * rate);
    // Drive through the chosen bearing before lifting into the far guard.
    const follow = MathUtils.smoothstep((redirect.yaw[e] - redirect.target[e]) / guard, .02, .93);
    let pitch = MathUtils.lerp(.035, guardPitch, follow);
    let bladeGoal = end, carryRate = 0;
    if (redirect.pivot.on[e]) {
      const pivot = redirect.pivot.on[e], remaining = redirect.pivot.goal[e] - facing;
      // Carry the two-handed grip around with the hips. In the last step
      // the torso brakes and the hands let the edge pass the target.
      const releaseArc = Math.min(1.45, Math.abs(redirect.pivot.goal[e] - redirect.pivot.start[e]) * .52);
      const release = 1 - MathUtils.smootherstep(Math.abs(remaining), 0, releaseArc);
      if (release > .01) redirect.pivot.releasing[e] = 1;
      bladeGoal = redirect.target[e] + remaining + MathUtils.lerp(redirect.pivot.grip[e], guard, release);
      pitch = MathUtils.lerp(redirect.pivot.pitch[e], guardPitch, release) - .24 * Math.sin(Math.PI * release);
      carryRate = -redirect.pivotRate[e];
    }
    const catchTorque = torque * (1 - .53 * follow);
    change.set(carryRate+approachSpeed(bladeGoal - redirect.yaw[e], acceleration*catchTorque, dt),
      approachSpeed(pitch - redirect.pitch[e], acceleration, dt)).clampLength(0, maxSpeed);
    // Catch the falling tip even during a hard horizontal reversal. Reserve
    // torque for the turn so both components respond on the input frame.
    const impulse = acceleration * dt;
    const tilt = MathUtils.clamp(change.y-redirect.velocity.y[e],-.76*impulse,.76*impulse);
    const reversing = change.x * redirect.velocity.x[e] < 0;
    // Catch the added speed before the far guard. A player-commanded
    // reversal still has to brake the full incoming momentum.
    const catching = redirect.burstAge[e] < 2*burstDuration && redirect.burstPass[e]===redirect.pass[e] && speed>Math.abs(change.x);
    // Catch the brief strike peak firmly with the whole body, then let the
    // remaining weight run into the plant before powering the backhand.
    const peakCatch = 1 + 5 * MathUtils.smoothstep(Math.abs(redirect.velocity.x[e]), .50*swingSpeed, 1.10*swingSpeed);
    const response = reversing ? reversalTorque*peakCatch : catching ? driveTorque + burstTorque : torque;
    const turn = Math.sqrt(impulse*impulse-tilt*tilt) * response;
    const load = MathUtils.clamp(redirect.velocity.x[e] / swingSpeed,-1,1) * (reversing ? 1 : follow);
    redirect.braking[e] = MathUtils.damp(redirect.braking[e],load,12,dt);
    redirect.velocity.x[e] += MathUtils.clamp(change.x-redirect.velocity.x[e],-turn,turn);
    redirect.velocity.y[e] += tilt;
    redirect.velocity.at(e).clampLength(0,swordSpeedLimit);
    redirect.yaw[e] += redirect.velocity.x[e] * dt;
    trackRedirect(redirect, e);
    redirect.pitch[e] += redirect.velocity.y[e] * dt;
    const error = redirect.pivot.on[e] ? redirect.pivot.goal[e]-facing : shortest(-redirect.target[e]-facing);
    const speedLimit = redirect.pivot.on[e] ? 5.4*rate : pivotSpeed;
    const wanted = MathUtils.clamp(approachSpeed(error,pivotAcceleration,dt),-speedLimit,speedLimit);
    redirect.pivotRate[e] += MathUtils.clamp(wanted-redirect.pivotRate[e],-pivotAcceleration*dt,pivotAcceleration*dt);
    facing += redirect.pivotRate[e] * dt;
  }
  redirect.age[e] += seconds;
  redirect.done[e] = Number(Math.abs(end-redirect.yaw[e])<.025 && Math.abs(guardPitch-redirect.pitch[e])<.025 &&
    redirect.velocity.at(e).length()<.55 && Math.abs(shortest(-redirect.target[e]-facing))<.04 && Math.abs(redirect.pivotRate[e])<.6);
  if (redirect.done[e] && !missing(redirect.nextBearing[e])) {
    redirect.strokeStart[e] = redirect.furthest[e] = redirect.yaw[e];
    aimRedirect(redirect, e, redirect.nextBearing[e], redirect.flank[e]);
    // Even a second cut in the same direction needs fresh blade travel to hit.
    redirect.strokeDirection[e] = -redirect.flank[e];
  }
  return facing;
}

export function redirectGuardAt(redirect: SwingRedirect, e: number, facing: number) {
  return Math.sin(redirect.yaw[e]+facing)>=0 ? 1 : -1;
}

export function poseRedirect(redirect: SwingRedirect, e: number, blade: Vector3, facing: number) {
  const local = redirect.yaw[e] + facing;
  blade.set(Math.sin(local)*Math.cos(redirect.pitch[e]), Math.sin(redirect.pitch[e]), -Math.cos(local)*Math.cos(redirect.pitch[e]));
}

