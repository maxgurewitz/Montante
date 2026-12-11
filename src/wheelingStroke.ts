import { MathUtils, type Vector3 } from "three";
import { leftBladeGuard, strikeTurn } from "./swingRedirect";

const tau = 2 * Math.PI;
const shortest = (a: number) => Math.atan2(Math.sin(a), Math.cos(a));

// Two mirrored lobes share their shoulder guards. Sampling beyond either end
// supplies the neighbouring lobe's tangent, including when the guards differ.
const bearings = [0, 2.76, 2.56, 1.53, .42, -.61, -1.46, -1.72];
const elevations = [0, .57, .36, 1.15, .40, -.13, -.29, .09];
function sampleArc(keys: readonly number[], phase: number, side: number, right: number, left: number, mirrored: boolean) {
  const along = phase * keys.length;
  const index = Math.floor(along), t = along - index;
  function value(i: number) {
    const flank = Math.abs(Math.floor(i / keys.length)) % 2 ? -side : side;
    const key = (i + keys.length) % keys.length;
    if (key === 0) return flank > 0 ? right : left;
    return (mirrored ? flank : 1) * keys[key];
  }
  const p0 = value(index), p1 = value(index + 1);
  const m0 = .5 * (p1 - value(index - 1)), m1 = .5 * (value(index + 2) - p0);
  return p0 + t * (m0 + t * (3 * (p1 - p0) - 2 * m0 - m1 + t * (2 * (p0 - p1) + m0 + m1)));
}

// One deliberate attack per crossing. At the outside shoulder the horizontal
// motion turns around, but the blade and hands are already travelling upwards.
export class WheelingStroke {
  phase = 0;
  pass = 0;
  yawRate = 0;
  facing: number;
  private target: number;
  private queued = false;
  private rate = 0;

  constructor(facing: number, heading: number, side: number, speed: number) {
    this.facing = this.target = facing;
    this.aim(heading, side, speed);
  }

  aim(heading: number, side: number, speed: number) {
    const change = shortest(heading - this.target);
    if (Math.abs(change) < .001) return;
    // Keep the loaded turn when refining the same bearing across +/- pi.
    const turn = Math.abs(change) > 1.12 && strikeTurn(this.facing, heading, side, speed);
    this.target = turn ? this.facing + turn : this.target + change;
  }

  steer(change: number) { this.target += change; }

  link() { this.queued = true; }

  advance(dt: number, carry: number, brace: number) {
    const cruise = 1 / (1.12 - .17 * carry + .07 * brace);
    const acceleration = 3.6 * cruise * cruise;
    const remaining = 1 - this.phase;
    const targetRate = this.queued ? cruise : Math.min(cruise, Math.sqrt(2 * acceleration * remaining));
    const oldRate = this.rate;
    this.rate += MathUtils.clamp(targetRate - oldRate, -acceleration * dt, acceleration * dt);
    this.phase += .5 * (oldRate + this.rate) * dt;
    if (this.phase >= 1) {
      if (this.queued) {
        this.phase -= 1;
        this.pass++;
        this.queued = false;
      } else this.phase = 1;
    }

    const error = this.target - this.facing;
    const speed = Math.min(6.7, Math.sqrt(28 * Math.abs(error)));
    const next = this.yawRate + MathUtils.clamp(Math.sign(error) * speed - this.yawRate, -14 * dt, 14 * dt);
    const step = .5 * (next + this.yawRate) * dt;
    const landed = step * error >= 0 && Math.abs(step) >= Math.abs(error);
    this.facing += landed ? error : step;
    this.yawRate = landed ? 0 : next;
  }

  blade(out: Vector3, side: number, rightYaw: number, rightPitch: number) {
    const yaw = sampleArc(bearings, this.phase, side, rightYaw, leftBladeGuard.yaw, true);
    const pitch = sampleArc(elevations, this.phase, side, rightPitch, leftBladeGuard.pitch, false);
    return out.set(Math.sin(yaw) * Math.cos(pitch), Math.sin(pitch), -Math.cos(yaw) * Math.cos(pitch));
  }
  get lift() { return Math.sin(tau * this.phase); }
  get reach() { return Math.sin(Math.PI * this.phase) ** 2; }
}
