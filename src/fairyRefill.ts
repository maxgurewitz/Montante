import { MathUtils } from "three";
import { type Columns, num } from "./rules/columns";

// The fairy flies to a shoulder, then pours health back in for as long as her
// hand rests there.
const healingTimeScale = 2.5;
export const fairyFlight = .58 * healingTimeScale;
const refillSeconds = { wave: .85 * healingTimeScale, boss: healingTimeScale };

export const fairyRefill = { from: num(), to: num(), duration: num(), age: num() };
export type FairyRefill = Columns<typeof fairyRefill>;

export function beginRefill(refill: FairyRefill, e: number, from: number, to: number, reason: keyof typeof refillSeconds) {
  refill.from[e] = from;
  refill.to[e] = to;
  refill.duration[e] = refillSeconds[reason];
}
// Adding up ticks can end a hair short of the whole.
export function refillPhase(refill: FairyRefill, e: number) {
  const phase = MathUtils.clamp((refill.age[e] - fairyFlight) / refill.duration[e], 0, 1);
  return phase > 1 - 1e-9 ? 1 : phase;
}
export function refillLevel(refill: FairyRefill, e: number) { return MathUtils.lerp(refill.from[e], refill.to[e], MathUtils.smoothstep(refillPhase(refill, e), 0, 1)); }
// Blood can arrive while the fairy is healing the last kill of a wave. Shift
// the refill by the vitality already received, so neither source is lost.
export function creditRefill(refill: FairyRefill, e: number, gain: number) {
  refill.from[e] += gain;
  refill.to[e] += gain;
}

