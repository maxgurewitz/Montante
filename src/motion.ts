import { MathUtils, type Matrix4, Quaternion, Vector2, Vector3 } from "three";
import type { SwingRedirect } from "./swingRedirect";
import type { WheelingStroke } from "./wheelingStroke";
import type { SlashSteps } from "./slashSteps";
import type { Whirlwind } from "./whirlwind";
import type { WhirlwindEntry } from "./whirlwindEntry";
import type { DressingPose } from "./rewardFitting";
import { type Columns, flag, num, tiny, vec2, vec3 } from "./rules/columns";

export const sprintSpeed = 7.5;
export const wingedSprintSpeed = 13.125;
export function sprintCameraEffort(speed:number, winged:boolean) {
  return MathUtils.smootherstep(speed/sprintSpeed,.65,1)
    + (winged ? .92*MathUtils.smootherstep(speed,sprintSpeed,wingedSprintSpeed) : 0);
}
export const cutStart = 0.3;
export const cutEnd = 0.66;
export const slashArc = { start: .11, end: .85 } as const;
// Leave the carry and the first landing harmless. At the longest
// diagonal turn the padded heel follows the tip into the arc last.
const stepThroughArc = { start: .505, end: .755 } as const;
// The point only counts once it is in front and on its way out.
const thrustArc = { start: .39, end: .72 } as const;
// Past somebody's legs.
export const slideArc = { start: .34, end: .80 } as const;
// From the moment the point is down in front of him until the blade is over his shoulder.
export const braceArc = { start: .17, end: .76 } as const;
// The pommel has no edge. It only tells on the way down.
const pommelArc = { start: .445, end: .60 } as const;
export const slashDriveStart = .425;
// The hands put the final drive into the edge as it crosses the aim line at mid-cut.
export function slashDrivePhase(phase: number) {
  return MathUtils.clamp((phase - slashDriveStart) / .11, 0, 1);
}

// Measure the blade after body turning, in world space. A single budget for
// azimuth and elevation also bounds the angle between successive 3D directions.
export const bladeTurn = {
  previous: vec3(), velocity: vec2(), rightGuard: vec2(2.16, .94),
  bodyRate: num(), seconds: num(), facing: num(), limited: flag(),
};
export type BladeTurn = Columns<typeof bladeTurn>;

export function beginBladeTurn(edge: BladeTurn, e: number, heel: Matrix4, seconds: number, facing = 0) {
  edge.previous.at(e).set(0, 1, 0).transformDirection(heel);
  edge.seconds[e] = seconds;
  edge.facing[e] = facing;
}

const aimed = new Vector3(), up = new Vector3(0, 1, 0), toward = new Quaternion(), part = new Quaternion();
export function applyBladeTurn(edge: BladeTurn, e: number, blade: Vector3, bodyYaw: number, speedLimit: number, over = false) {
  const start = edge.previous.at(e);
  const yaw = Math.atan2(start.x, -start.z);
  const pitch = Math.atan2(start.y, Math.hypot(start.x, start.z));
  const turn = signedTurn(yaw, Math.atan2(blade.x, -blade.z) - bodyYaw);
  const tilt = Math.atan2(blade.y, Math.hypot(blade.x, blade.z)) - pitch;
  // Straight over the crown the bearing flips to the other side at once, though
  // the blade has hardly moved. There only the angle between the two counts.
  const ahead = over ? aimed.copy(blade).applyAxisAngle(up, bodyYaw) : undefined;
  const travel = ahead ? start.angleTo(ahead) : Math.hypot(turn, tilt);
  const budget = speedLimit * edge.seconds[e];
  edge.limited[e] = Number(travel > budget);
  const share = edge.limited[e] ? budget / travel : 1;
  if (edge.seconds[e] > 0) {
    edge.velocity.at(e).set(ahead && Math.abs(turn) > 1 ? 0 : turn, tilt).multiplyScalar(share / edge.seconds[e]);
    edge.bodyRate[e] = signedTurn(edge.facing[e], bodyYaw) / edge.seconds[e];
  }
  if (!edge.limited[e]) return;
  if (ahead) {
    toward.setFromUnitVectors(start, ahead);
    blade.copy(start).applyQuaternion(part.identity().slerp(toward, share)).applyAxisAngle(up, -bodyYaw);
    return;
  }
  const localYaw = yaw + turn * share + bodyYaw;
  const elevation = pitch + tilt * share;
  blade.set(Math.sin(localYaw) * Math.cos(elevation), Math.sin(elevation), -Math.cos(localYaw) * Math.cos(elevation));
}


// Clip this physics step to the part of the animation that carries the edge
// through the target. A cancelled windup travels backwards and has no cut.
export function swordContactInterval(previous: number, next: number, special: RunPose["special"], interval: Vector2, passing = false, thrusting = false, pommel = false, own?: { readonly start: number; readonly end: number }) {
  const arc = own ?? (pommel ? pommelArc : thrusting ? thrustArc : passing ? stepThroughArc : slashArc);
  const start = special ? cutStart : arc.start;
  const end = special ? cutEnd : arc.end;
  if (previous < 0 || next <= previous || next <= start || previous >= end) return false;
  const advance = next - previous;
  interval.set(Math.max(0, (start - previous) / advance), Math.min(1, (end - previous) / advance));
  return true;
}

// How much of their extra grip the moccasins have. Up to an ordinary sprint it
// is all there: they carve round where other boots would slide, and only turning
// right back costs them their footing, for half as long. The speed that they
// add wears it off, and has risks of its own.
const surefoot = { until: sprintSpeed, gone: 11, angle: 150, skid: .5, grip: 2, grippedAtSpeed: 1.24 } as const;
const sureness = (speed: number, winged: boolean) => winged ? 1 - MathUtils.smoothstep(speed, surefoot.until, surefoot.gone) : 0;

// Faster turns overload the outside boot at a shallower angle. Keep the
// entry speed for the whole catch so braking cannot shorten it mid-step.
export function turnSkid(speed: number, angle: number, winged = false) {
  const pace = speed / sprintSpeed;
  const load = MathUtils.smoothstep(pace, .63, 1);
  const sure = sureness(speed, winged);
  const limit = MathUtils.lerp(winged ? 145 : 123, winged ? 107 : 70, load) / Math.max(1, pace);
  const threshold = MathUtils.degToRad(MathUtils.lerp(limit, surefoot.angle, sure));
  if (load <= .02 || angle < threshold) return;
  const severity = MathUtils.clamp((angle-threshold)/(Math.PI-threshold), 0, 1);
  // Below the moccasin ceiling the boot regains traction sooner. Both sets of
  // footwear go by road speed.
  const skidSpeedFraction = Math.min(1, speed / wingedSprintSpeed);
  return {
    load,
    duration: skidSpeedFraction * pace * MathUtils.lerp(.26, .72 + .54*severity, load) * MathUtils.lerp(1, surefoot.skid, sure),
    exitSpeed: speed * (.4 - .375*severity),
  };
}

const signedTurn = (from: number, to: number) =>
  Math.atan2(Math.sin(to - from), Math.cos(to - from));

function skidFrom(speed: number, heading: number, change: number, winged: boolean) {
  const skid = turnSkid(speed, Math.abs(change), winged);
  if (skid) return { ...skid, entrySpeed: speed, entryHeading: heading, sign: Math.sign(change) };
}

export const skidApproach = { speed: num(), heading: num(), expires: num(-Infinity) };
export type SkidApproach = Columns<typeof skidApproach>;

export function resetSkid(skid: SkidApproach, e: number) { skid.expires[e] = -Infinity; }

export function updateSkid(skid: SkidApproach, e: number, now: number, velocity: Vector2, input: Vector2, winged: boolean) {
  const speed = velocity.length();
  const top = winged ? wingedSprintSpeed : sprintSpeed;
  if (speed < 0.5 * sprintSpeed) {
    resetSkid(skid, e);
    return;
  }
  const pressure = input.length();
  if (pressure <= 0.35) return;

  const heading = Math.atan2(-velocity.x, -velocity.y);
  const aim = Math.atan2(-input.x, -input.y);
  const change = signedTurn(heading, aim);
  // Steering has already slowed and redirected the runner by the time a
  // thumb sweeps around the rim or crosses the center of the stick.
  const recent = now <= skid.expires[e]
    ? skidFrom(skid.speed[e], skid.heading[e], signedTurn(skid.heading[e], aim), winged)
    : undefined;
  const slip = recent ?? skidFrom(speed, heading, change, winged);
  if (slip) {
    resetSkid(skid, e);
    return slip;
  }
  if (Math.abs(change) < 0.28 && pressure * top >= speed - 0.06) {
    skid.speed[e] = speed;
    skid.heading[e] = heading;
    skid.expires[e] = now + 0.3;
  }
}


// The velocity vector keeps its heading through a plant or skid. A reversal
// first spends the old momentum, then accelerates on the new heading.
export function steer(
  velocity: Vector2,
  input: Vector2,
  speedLimit: number,
  dt: number,
  plantLoad = 0,
  winged = false,
) {
  const speed = velocity.length(),
    pressure = input.length();
  const heading = Math.atan2(velocity.x, velocity.y);
  const desired = Math.atan2(input.x, input.y);
  const error = signedTurn(heading, desired);
  const effort = Math.min(1, speed / sprintSpeed);
  const reversal = Math.abs(error) > (winged ? 2.66 : 2.25) && speed >= 0.1;
  // At a sprint the boots can only supply so much lateral acceleration.
  // As speed falls, the runner can carve a progressively tighter arc.
  const lateralGrip = MathUtils.lerp(25, 6.8, MathUtils.smoothstep(effort,.50,1)) 
    * (winged ? MathUtils.lerp(surefoot.grippedAtSpeed, surefoot.grip, sureness(speed, winged)) : 1);
  const turnRate = Math.min(
    winged ? 21 : 15,
    lateralGrip / Math.max(0.1, speed),
  );
  const turn =
    !pressure || reversal
      ? 0
      : MathUtils.clamp(error, -turnRate * dt, turnRate * dt);
  const nextHeading = speed < 0.1 ? desired : heading + turn;
  const target = reversal
    ? 0
    : speedLimit *
      pressure *
      Math.max(0.18, 1 - (1 - Math.cos(error)) * 0.46 * effort);
  const braking = MathUtils.lerp(24 - 12 * effort * effort, 28, plantLoad);
  // Drive falls as speed rises. Keep a little thrust at the limit so the runner
  // can reach and hold full speed, including the longer final stretch with moccasins.
  const sprintFraction = Math.min(1, speed / (winged ? wingedSprintSpeed : sprintSpeed));
  const drive = MathUtils.lerp(winged ? 8.91 : 5.5, winged ? .65 : 1.2, sprintFraction);
  const rate = target < speed ? braking : drive;
  // Turning spends momentum even on a curved stick path that never
  // crosses the abrupt-turn threshold in a single update.
  const nextSpeed = Math.max(
    0,
    speed +
      MathUtils.clamp(target - speed, -rate * dt, rate * dt) -
      speed * Math.abs(turn) * (winged ? .098 : .17) * effort,
  );
  velocity.set(
    Math.sin(nextHeading) * nextSpeed,
    Math.cos(nextHeading) * nextSpeed,
  );
  return dt > 0 ? MathUtils.clamp(((turn / dt) * speed) / 9, -1, 1) : 0;
}

// Limit aim while backward momentum locks the fighter’s facing.
const backstepArc = { aim: Math.PI / 10, reach: Math.PI / 3 };
export function armArc(move: RunPose["special"]) {
  return move === "backSlam" ? backstepArc : undefined;
}
// Animals of a kind breathe and step out of time with each other.
export const rhythmOf = (variant: number) => {
  const seed = (Math.floor(variant) * 7919 + 975) >>> 0;
  return ((Math.imul(1664525, seed) + 1013904223) >>> 0) / 4294967296 * 2 * Math.PI;
};
export interface RunPose {
  // The row that every stroke, step and entry below is in.
  e?: number;
  slash?: SlashSteps;
  wheel?: WheelingStroke;
  wheelGuard?: boolean;
  bladeTurn?: BladeTurn;
  redirect?: SwingRedirect;
  strideScale?: number;
  walk?: { feet: { side:number; reach:number; lift:number; pitch:number }[]; weight:number };
  whirl?: Whirlwind;
  galeEntry?: WhirlwindEntry;
  // Out of a move that was cut short. Without an age it only keeps the pose.
  ease?: { entry: WhirlwindEntry; age?: number };
  // How far he goes down into a cut, from 0 to 1.
  deep?: number;
  // "reach" is how far the arm with the pistol is out. The body and the sword
  // hand follow it by "lead", and leave it to that arm alone once "free".
  // The sword is let down by "lower" while the other hand waits at the belt.
  // A blow flings the hand away by "knock", backwards or forwards, and by "slip"
  // it hovers beside the belt.
  // "sweep" takes that arm from the front, round behind him and onto the grip.
  pistol?: {sweep:number;coil:number;knock:number;knockWay:number;slip:number;grip:Vector3;draw:number;reach:number;kick:number;free:number;lead:number;lower:number;aim:number;seat:number;sightPitch:number;sightHeight:number};
  bombCast?: { draw:number; reach:number; aim:number };
  glide?: number;
  landingReach?: number;
  airKick?: number;
  pickup?: { target:Vector3; weight:number; fitGem?:number; fitPoint?:{grip:Vector3;rotation:Quaternion}; dressing?:DressingPose };
  impact?: {
    x: number;
    z: number;
    recoil: number;
    catch: number;
    lift: number;
    foot: number;
    supportX: number;
    supportZ: number;
    grounded: boolean;
    steps?: { ankles: Vector3[]; foot: number; lift: number; weight: number };
    guard?: { blade: Vector3; grip: Vector3; entry: number; weight: number };
  };
  armAim?: number;
  rage?: number;
  // Pushed back by the forehead, from 0 to 1.
  pushed?: number;
  phase: number;
  lean: number;
  bank: number;
  travelAngle: number;
  plant?: { foot: number; weight: number; load: number; entrySpeed: number; distance: number; x: number; z: number };
  skid?: number;
  launchPose?: {
    weight: number;
    crouch: number;
    overhead: number;
    pushFoot?: number;
    contactWeight?: number;
    contactX?: number;
    contactZ?: number;
    drive?: number;
  };
  evadePose?: { phase: number; weight: number; settle: number; lead: number };
  air?: number; // Signed tuck amount: negative when evading backwards.
  special?: "slam" | "backSlam";
  spin?: number;
  carry: number;
  brace: number;
}

export function stepFrequency(speed: number) {
  // Radians per second for a complete left/right gait cycle.
  return 5.2 + 5.8 * Math.sqrt(speed) + 2.8 * speed * speed;
}

// Shorter, quicker steps can carry the same world velocity across the guard.
// Keep this continuous through the -π / +π seam when backpedalling.
export function combatCadence(travel: number, speed: number) {
  return 1 + MathUtils.smoothstep(speed, .02, .48) *
    (.42 * Math.sin(travel) ** 2 + .24 * Math.max(0, -Math.cos(travel)));
}

export function recoverFacing(facing: number, travel: number, dt: number) {
  // On release the old exponential follow could snap through 40° in a tick.
  const step = signedTurn(facing, travel) * (1 - Math.exp(-14 * dt));
  return facing + MathUtils.clamp(step, -6.4 * dt, 6.4 * dt);
}

export function stanceFraction(speed: number) {
  return MathUtils.lerp(0.58, 0.34, MathUtils.smoothstep(speed, 0.14, 0.9));
}

// One cycle starts at touchdown. During stance the ankle travels backward
// exactly as far as the character advances. The shorter sprint contact
// creates a flight interval between push-off and the opposite touchdown.
export function runningFoot(cycle: number, speed: number) {
  const phase = cycle - Math.floor(cycle);
  const contact = stanceFraction(speed);
  const span =
    (sprintSpeed * speed * 2 * Math.PI * contact) / stepFrequency(speed);
  const front = span * 0.43;
  if (phase < contact) {
    const t = phase / contact;
    const toeOff = MathUtils.smoothstep(t, 0.63, 1) * speed;
    return {
      reach: front - span * t,
      lift: toeOff * 0.116,
      pitch: -toeOff * 0.73,
    };
  }
  const t = (phase - contact) / (1 - contact);
  // Fold the heel behind the thigh early, drive the knee through, then
  // extend the shin to meet the ground ahead of the next support phase.
  const swing = MathUtils.smootherstep(t, 0.12, 0.94);
  const fold = Math.sin(Math.PI * Math.pow(t, 0.72));
  const lift =
    speed * (0.116 * (1 - t) ** 3 + (0.15 + 0.31 * speed) * fold * fold);
  const pitch =
    speed *
    (-0.73 * (1 - t) ** 2 - 0.58 * fold + 0.3 * Math.sin(Math.PI * t) ** 2);
  return {
    reach:
      front - span * (1 - swing) - 0.085 * speed * Math.sin(Math.PI * 2 * t),
    lift,
    pitch,
  };
}

const rageRates = [1.10, 1.16, 1.23, 1.30] as const;
export const berserkerArmbands = {
  damage: num(), tier: tiny(), announced: tiny(), nextCry: num(-Infinity), expiresAt: num(-Infinity),
};
export type BerserkerArmbands = Columns<typeof berserkerArmbands>;

export function feedRage(rage: BerserkerArmbands, e: number, now: number, lostVitality: number) {
  if (!(lostVitality > 0)) return;
  if (now >= rage.expiresAt[e]) rage.damage[e] = rage.announced[e] = 0;
  rage.damage[e] = Math.min(45, rage.damage[e] + lostVitality);
  rage.tier[e] = Math.floor(rage.damage[e] / 15);
  rage.expiresAt[e] = now + 10;
}

export function rageAttackRate(rage: BerserkerArmbands, e: number, now: number) { return rageRates[now < rage.expiresAt[e] ? rage.tier[e] : 0]; }

// A heavy hit can cross two thresholds at once. Give each cry its own beat
// while granting the full attack rate on the hit itself.
export function takeRageCue(rage: BerserkerArmbands, e: number, now: number) {
  if (now >= rage.expiresAt[e] || now < rage.nextCry[e] || rage.announced[e] >= rage.tier[e]) return;
  const tier = ++rage.announced[e] as 1 | 2 | 3;
  rage.nextCry[e] = now + rageBeat(rage, e);
  return tier;
}
function rageBeat(rage: BerserkerArmbands, e: number) { return rage.announced[e] === 1 ? .85 : 1.40; }
// How far the body leans into the latest cry.
export function rageEffort(rage: BerserkerArmbands, e: number, now: number) {
  if (!rage.announced[e]) return 0;
  const age = now - (rage.nextCry[e] - rageBeat(rage, e)), duration = .35 + .19 * rage.announced[e];
  return MathUtils.smoothstep(age, 0, .075) * (1 - MathUtils.smootherstep(age, duration * .40, duration));
}


export function swingTiming(speed: number, alignment: number) {
  const carry = speed * Math.max(0, alignment);
  const brace = speed * (1 - Math.max(0, alignment));
  return {
    carry,
    brace,
    damage: 1 + 1.5 * carry,
    windup: 0.78 - 0.39 * carry + 0.16 * brace,
    cut: 0.46 - 0.055 * carry + 0.04 * brace,
    follow: 0.45 + 0.16 * carry + 0.07 * brace,
  };
}
export function swingPhase(
  time: number,
  timing: Pick<ReturnType<typeof swingTiming>, "windup" | "cut" | "follow">,
) {
  if (time < timing.windup) return (cutStart * time) / timing.windup;
  time -= timing.windup;
  if (time < timing.cut)
    return cutStart + ((cutEnd - cutStart) * time) / timing.cut;
  return Math.min(
    1,
    cutEnd + ((1 - cutEnd) * (time - timing.cut)) / timing.follow,
  );
}
export function cutProgress(phase: number, special?: RunPose["special"]) {
  if (special === "backSlam") {
    const t = (phase-cutStart)/(cutEnd-cutStart);
    // Tip the blade off balance, then let its weight drive the cut to contact.
    return .07*MathUtils.smootherstep(t,0,.40) + .93*MathUtils.smootherstep(t,.29,.96);
  }
  return MathUtils.smootherstep(phase, cutStart, cutEnd);
}
