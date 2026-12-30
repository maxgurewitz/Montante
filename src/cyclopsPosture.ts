import { type Quaternion, Vector3 } from "three";
import { fixed, group, num, vec3 } from "./rules/columns";

// How the Mistaken Cyclops holds himself: a list of measurements, such as how
// low he crouches, where his hands are and how far his trunk is curled. The
// rules move each one towards what he is doing, and cyclopsRig.ts bends the
// skeleton to it. His left hand and foot are number 0, and his right 1.
export const sideOf = (i: number) => i ? -1 : 1;

// Lengths are in metres and turns in radians. Each hand has a place for its
// wrist, the way its fingers point and the way its palm looks, all of them as
// seen from the ground between his feet.
const measures = {
  // How far his hips sink, and shift ahead of his feet or to his left.
  crouch: 0, ahead: 0, aside: 0,
  // The bend, the turn and the tilt of his back.
  lean: 0, twist: 0, tilt: 0,
  nod: 0, look: 0, cock: 0,
  // From 0, shut, to 1, wide open.
  lid: .72, jaw: 0, ears: 0,
  // How far the trunk is lifted from hanging straight down, how much it curls
  // along the way and at the tip, how far it swings to his left, and its reach.
  lift: .16, curl: .05, tip: .9, swing: 0, sweep: 0, stretch: 1,
  tail: .32, wag: 0,
  // How far the fingers of either hand are closed, from 0 to 1.
  grip0: .32, grip1: .32,
};
export type Measure = keyof typeof measures;
export const measureNames = Object.keys(measures) as Measure[];
const handMeasures = ["wrist", "fingers", "palm"] as const;
export type HandMeasure = typeof handMeasures[number];
// What the rules keep of it from one tick to the next.
export const cyclopsPosture = {
  value: fixed(num(), measureNames.length),
  hands: fixed(group({ wrist: vec3(), fingers: vec3(), palm: vec3() }), 2),
};
const index = Object.fromEntries(measureNames.map((name, i) => [name, i])) as Record<Measure, number>;
export interface HandPlace { wrist: Vector3; fingers: Vector3; palm: Vector3 }
// The palm of a hand that hangs by his thigh.
export const atRest = [-.92, -.06, -.36] as const;
const v = (x = 0, y = 0, z = 0) => new Vector3(x, y, z);
// Somewhere to work a posture out before it goes into the columns.
export class Posture {
  readonly value = Float64Array.from(measureNames, name => measures[name]);
  readonly hands: readonly HandPlace[] = [0, 1].map(() => ({ wrist: v(), fingers: v(), palm: v() }));
  constructor() { this.stand(); }
  get(name: Measure) { return this.value[index[name]]; }
  set(change: Partial<Record<Measure, number>>) {
    for (const name in change) this.value[index[name as Measure]] = change[name as Measure]!;
    return this;
  }
  // Mirrored for the right hand. Say everything as if it were the left one.
  hand(i: number, wrist: readonly number[], fingers?: readonly number[], palm?: readonly number[]) {
    const hand = this.hands[i], side = sideOf(i);
    hand.wrist.set(wrist[0] * side, wrist[1], wrist[2]);
    if (fingers) hand.fingers.set(fingers[0] * side, fingers[1], fingers[2]).normalize();
    if (palm) hand.palm.set(palm[0] * side, palm[1], palm[2]).normalize();
    return this;
  }
  // Heavy and tired, with his arms hanging.
  stand() {
    for (const [i, name] of measureNames.entries()) this.value[i] = measures[name];
    for (const i of [0, 1]) this.hand(i, [1.50, 1.70, .26], [-.10, -1, .14], atRest);
    return this;
  }
}
// How far a hand is rolled around its forearm.
export function forearmRoll({ y, w }: Quaternion) {
  const a = 2 * Math.atan2(y, w);
  return Math.atan2(Math.sin(a), Math.cos(a));
}
