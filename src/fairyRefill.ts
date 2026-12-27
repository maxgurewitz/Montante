import { MathUtils } from "three";
import { num, struct } from "./rules/columns";

// The fairy flies to a shoulder, then pours health back in for as long as her
// hand rests there.
const healingTimeScale = 2.5;
export const fairyFlight = .58 * healingTimeScale;
const refillSeconds = { wave: .85 * healingTimeScale, boss: healingTimeScale };

export class FairyRefill extends struct({ from: num(), to: num(), duration: num(), age: num() }) {
  begin(from: number, to: number, reason: keyof typeof refillSeconds) {
    this.from = from;
    this.to = to;
    this.duration = refillSeconds[reason];
  }
  // Adding up ticks can end a hair short of the whole.
  get phase() {
    const phase = MathUtils.clamp((this.age - fairyFlight) / this.duration, 0, 1);
    return phase > 1 - 1e-9 ? 1 : phase;
  }
  get level() { return MathUtils.lerp(this.from, this.to, MathUtils.smoothstep(this.phase, 0, 1)); }
  // Blood can arrive while the fairy is healing the last kill of a wave. Shift
  // the refill by the vitality already received, so neither source is lost.
  credit(gain: number) {
    this.from += gain;
    this.to += gain;
  }
}
