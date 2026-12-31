import { MathUtils, Quaternion, Vector3 } from "three";
import type { BeastMemory, BeastMoment, BeastRig } from "./beastPose";

// What makes a body heavy. A pose says where every part ought to be at a moment.
// The parts then go there on springs, as those of the grizzly do: the hips first,
// the ribs after them and the skull last, each a little past the place and back.
// So a blow runs up the back, one movement flows into the next, and whatever
// knocks the animal about goes through all of it.
//
//   swingTo     one number on a spring that remembers itself
//   bendOf      how far the back bends into a turn
//   trailOf     how far each part of a long body is still behind in a turn
//   settleBody  the springs of a pelvis, ribs and skull
//
// It all lies in the `body` columns of Beast. The long crocodile fills them by
// itself, in crocPose.ts.
const { clamp, damp } = MathUtils, { sin, cos, exp, sqrt, hypot, atan2 } = Math;
type Memory = Pick<BeastMemory, "stride" | "e">;
export const bodyDials = 39;
const bent = 27, faced = 28, trailing = 29;

// The time since the last pose, or -1 where there is none to go on from.
export const sinceLast = ({ time, last }: Pick<BeastMoment, "time" | "last">) => { const elapsed = time - last; return elapsed >= 0 && elapsed <= .2 ? elapsed : -1; };
// A spring that knows where it will be after `dt`, however long that is.
export function swingTo({ stride: { body } }: Memory, k: number, to: number, omega: number, zeta: number, dt: number) {
  if (dt < 0) { body.at[k] = to; body.speed[k] = 0; return to; }
  const root = sqrt(1 - zeta * zeta), e = exp(-zeta * omega * dt), c = cos(omega * root * dt), s = sin(omega * root * dt) / root, x = body.at[k] - to, speed = body.speed[k];
  body.speed[k] = e * (speed * (c - zeta * s) - x * omega * s);
  return body.at[k] = to + e * (x * (c + zeta * s) + speed / omega * s);
}
// It looks where it is going to go, and the back follows round. Above nought it
// turns to its left.
export function bendOf(m: Memory, yaw: number, dt: number) {
  const { stride: { body }, e } = m, k = e * bodyDials, was = body.at[k + faced];
  body.at[k + faced] = yaw;
  if (dt < 0) return body.at[k + bent] = 0;
  if (dt) body.at[k + bent] = damp(body.at[k + bent], clamp(.14 * atan2(sin(yaw - was), cos(yaw - was)) / dt, -.36, .36), 6, dt);
  return body.at[k + bent];
}

// A long body does not turn about its middle like a plank. The head goes first,
// and whatever comes after it follows the part in front: the hips, and then the
// tail, link by link. This moves all of them on by `dt`. Nought is the hips.
export const trailLinks = 9;
export function followRound({ stride: { body }, e }: Memory, yaw: number, dt: number, rates: readonly number[]) {
  let to = 0;
  const k = e * bodyDials + trailing, last = k + trailLinks, turned = dt < 0 ? 0 : atan2(sin(yaw - body.at[last]), cos(yaw - body.at[last]));
  body.at[last] = yaw;
  for (let i = 0; i < trailLinks; i++) {
    // Each lies so far off the way the whole animal faces, which has just turned.
    const from = dt < 0 ? 0 : body.at[k + i] - turned;
    to = body.at[k + i] = dt < 0 ? 0 : to + (from - to) * exp(-rates[i] * dt);
  }
}
export const trailOf = ({ stride: { body }, e }: Memory, i: number) => body.at[e * bodyDials + trailing + i];

const off = new Quaternion(), axis = new Vector3(), spin = new Vector3(), wanted = [new Quaternion(), new Quaternion(), new Quaternion()], now = new Quaternion(), under = new Quaternion();
// The same for a turn in space. It takes a row of four: where it points, and how it spins.
function turnTo({ stride: { body } }: Memory, k: number, to: Quaternion, omega: number, zeta: number, dt: number, out: Quaternion) {
  const { at, speed } = body;
  if (dt < 0) { out.copy(to); speed[k] = speed[k + 1] = speed[k + 2] = 0; }
  else {
    off.copy(to).invert().premultiply(now.set(at[k], at[k + 1], at[k + 2], at[k + 3]));
    const flip = off.w < 0 ? -1 : 1, s = hypot(off.x, off.y, off.z), angle = 2 * atan2(s, flip * off.w);
    axis.set(off.x, off.y, off.z).multiplyScalar(s > 1e-7 ? flip * angle / s : 0);
    spin.set(speed[k], speed[k + 1], speed[k + 2]);
    const root = sqrt(1 - zeta * zeta), e = exp(-zeta * omega * dt), c = cos(omega * root * dt), sn = sin(omega * root * dt) / root;
    const x = axis.clone();
    axis.multiplyScalar(e * (c + zeta * sn)).addScaledVector(spin, e * sn / omega);
    spin.multiplyScalar(e * (c - zeta * sn)).addScaledVector(x, -e * omega * sn);
    speed[k] = spin.x; speed[k + 1] = spin.y; speed[k + 2] = spin.z;
    const far = axis.length();
    out.copy(to).premultiply(off.setFromAxisAngle(axis.divideScalar(far || 1), far));
  }
  at[k] = out.x; at[k + 1] = out.y; at[k + 2] = out.z; at[k + 3] = out.w;
}
// How quick the hips, the ribs and the skull are, beside `rate`, and how little they swing past.
const quick = [1, .92, .84], firm = [.78, .64, .60];
export function settleBody(rig: BeastRig, m: BeastMoment, rate: number, turning = 1) {
  const { hip, spine, head, root } = rig, k = m.e * bodyDials, dt = sinceLast(m), bend = bendOf(m, root.rotation.y, dt) * turning, [low, mid, high] = wanted;
  hip.position.set(swingTo(m, k, hip.position.x, rate, .78, dt), swingTo(m, k + 1, hip.position.y, 1.15 * rate, .82, dt), swingTo(m, k + 2, hip.position.z, rate, .78, dt));
  low.copy(hip.quaternion);
  mid.copy(low).multiply(spine.quaternion);
  high.copy(mid).multiply(head.quaternion);
  // The hips stay behind in a turn, and the skull is ahead.
  for (const [i, part] of [low, mid, high].entries()) part.premultiply(off.setFromAxisAngle(upright, bend * (1.3 * i - .55)));
  under.identity();
  for (const [i, joint] of [hip, spine, head].entries()) {
    turnTo(m, k + 4 + 4 * i, wanted[i], rate * quick[i], firm[i], dt, wanted[i]);
    joint.quaternion.copy(under.invert().multiply(wanted[i]));
    under.copy(wanted[i]);
  }
}
const upright = new Vector3(0, 1, 0);
// Arms are flung out by the ribs they hang from, and the hands trail behind them.
export function flingArms(rig: BeastRig, { stride: { body }, e }: Memory, share: number) {
  const k = e * bodyDials + 8, turned = Math.tanh(.085 * body.speed[k + 1]) * share, dropped = Math.tanh(.07 * body.speed[k]) * share;
  for (const i of [0, 1]) {
    const sign = i ? 1 : -1, arm = rig.arms[i].rotation, fore = rig.forearms[i].rotation;
    arm.x -= .38 * dropped; arm.z += sign * .26 * Math.abs(turned) - .42 * turned;
    fore.x -= .26 * dropped + .18 * Math.abs(turned); fore.z -= .24 * turned;
  }
}
