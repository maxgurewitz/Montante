import { MathUtils, Vector2 } from "three";

export const sprintSpeed = 5.4;
export const cutStart = 0.3;
export const cutEnd = 0.66;

// The velocity vector keeps its heading through a plant or skid. A reversal
// first spends the old momentum, then accelerates on the new heading.
export function steer(
  velocity: Vector2,
  input: Vector2,
  speedLimit: number,
  dt: number,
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
  const turnRate = MathUtils.lerp(15, 2.9, effort);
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
  const rate = target < speed ? 10.5 : MathUtils.lerp(5.5, 3.6, effort);
  const nextSpeed =
    speed + MathUtils.clamp(target - speed, -rate * dt, rate * dt);
  velocity.set(
    Math.sin(nextHeading) * nextSpeed,
    Math.cos(nextHeading) * nextSpeed,
  );
  return dt > 0 ? MathUtils.clamp(turn / dt / 3, -1, 1) * effort : 0;
}

export interface RunPose {
  phase: number;
  lean: number;
  bank: number;
  travelAngle: number;
  carry: number;
  brace: number;
}

export function stepFrequency(speed: number) {
  // Radians per second for a complete left/right gait cycle.
  return 6.4 + 8.8 * Math.sqrt(speed);
}

export function swingTiming(speed: number, alignment: number) {
  const carry = speed * Math.max(0, alignment);
  const brace = speed * (1 - Math.max(0, alignment));
  return {
    carry,
    brace,
    windup: 0.27 - 0.1 * carry + 0.12 * brace,
    cut: 0.19 - 0.065 * carry + 0.018 * brace,
    follow: 0.29 + 0.1 * carry + 0.05 * brace,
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
export function bladeAzimuth(phase: number, side: number, carry: number) {
  return side * (1 - 2 * cutProgress(phase)) * (1.13 + 0.13 * carry);
}
