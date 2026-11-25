import { MathUtils, Vector2 } from "three";

export const sprintSpeed = 7.5;
export const cutStart = 0.3;
export const cutEnd = 0.66;

// The velocity vector keeps its heading through a plant or skid. A reversal
// first spends the old momentum, then accelerates on the new heading.
export function steer(
  velocity: Vector2,
  input: Vector2,
  speedLimit: number,
  dt: number,
  planting = false,
) {
  const speed = velocity.length(),
    pressure = input.length();
  const heading = Math.atan2(velocity.x, velocity.y);
  const desired = Math.atan2(input.x, input.y);
  const error = Math.atan2(
    Math.sin(desired - heading),
    Math.cos(desired - heading),
  );
  const effort = Math.min(1, speed / sprintSpeed);
  const reversal = Math.abs(error) > 2.25 && speed > 0.65;
  // At a sprint the boots can only supply so much lateral acceleration.
  // As speed falls, the runner can carve a progressively tighter arc.
  const turnRate = Math.min(
    15,
    MathUtils.lerp(18, 6.8, effort) / Math.max(0.1, speed),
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
      Math.max(0.18, 1 - (Math.abs(error) / Math.PI) * effort);
  const rate =
    target < speed ? (planting ? 28 : 12) : MathUtils.lerp(5.5, 3.6, effort);
  // Turning spends momentum even on a curved stick path that never
  // crosses the abrupt-turn threshold in a single update.
  const nextSpeed = Math.max(
    0,
    speed +
      MathUtils.clamp(target - speed, -rate * dt, rate * dt) -
      speed * Math.abs(turn) * 0.65 * effort,
  );
  velocity.set(
    Math.sin(nextHeading) * nextSpeed,
    Math.cos(nextHeading) * nextSpeed,
  );
  return dt > 0 ? MathUtils.clamp(turn / dt / 3, -1, 1) * effort : 0;
}

// Radians from the facing direction. The sweep spends part of its arc
// traveling across the body; the thrust can aim throughout its narrow cone.
export const backstepArc = {
  airSweep: { aim: Math.PI / 10, reach: Math.PI / 3 },
  riposte: { aim: Math.PI / 7.2, reach: Math.PI / 7.2 },
};
export function armArc(move: RunPose["special"]) {
  return move === "airSweep" || move === "riposte"
    ? backstepArc[move]
    : undefined;
}
// Integrated forward speed: push off over 85 ms, then coast against boot friction.
export function riposteTravel(time: number) {
  const push = 0.085,
    brake = 0.255,
    peak = 5.8;
  const t = MathUtils.clamp(time, 0, push + brake);
  if (t <= push) return (0.5 * peak * t * t) / push;
  const coast = t - push;
  return 0.5 * peak * push + peak * coast * (1 - (0.5 * coast) / brake);
}
export interface RunPose {
  armAim?: number;
  riposteSlide?: { foot: number; weight: number };
  phase: number;
  lean: number;
  bank: number;
  travelAngle: number;
  plant?: { foot: number; weight: number; x: number; z: number };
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
  special?: "riposte" | "slam" | "airSweep";
  spin?: number;
  carry: number;
  brace: number;
}

export function stepFrequency(speed: number) {
  // Radians per second for a complete left/right gait cycle.
  return 5.2 + 5.8 * Math.sqrt(speed) + 2.8 * speed * speed;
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

export function swingTiming(speed: number, alignment: number) {
  const carry = speed * Math.max(0, alignment);
  const brace = speed * (1 - Math.max(0, alignment));
  return {
    carry,
    brace,
    damage: 1 + 1.5 * carry,
    windup: 0.78 - 0.39 * carry + 0.16 * brace,
    cut: 0.3 - 0.14 * carry + 0.04 * brace,
    follow: 0.25 + 0.07 * carry + 0.05 * brace,
  };
}
export function swingPhase(
  time: number,
  timing: ReturnType<typeof swingTiming>,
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
export function cutProgress(phase: number) {
  return MathUtils.smootherstep(phase, cutStart, cutEnd);
}
