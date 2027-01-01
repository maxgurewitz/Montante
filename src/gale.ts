import { MathUtils } from "three";
import { dayNight } from "./dayNight";

// What a storm does to cloth and hair: the same fronts that `gustAt` sends
// through the grass. On a clear day there is nothing to add.
export const downwind = { x: .88, z: -.47 };
const { sin } = Math;
export function galeAt(x: number, z: number) {
  const { gale, seconds: time } = dayNight.uniform.value;
  if (gale <= 0) return 0;
  const front = .43 * x - .23 * z - 3.7 * time + .9 * sin(.31 * z + .4 * time);
  return gale * (.35 + .95 * MathUtils.smoothstep(sin(front) + .35 * sin(2.7 * front + .5 * z), -.6, 1));
}
