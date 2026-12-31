import { MathUtils, Vector3 } from "three";
import type { BeastRig } from "./beastPose";
import { bestiary } from "./bestiary";
import { groundY } from "./world";

// How the crocodile with a person's body goes about. It walks on two legs, bent
// far forward against the weight of its tail, on legs much too short for it, and moves as if
// the air were water: one wave after another runs from its skull through every
// link of its back and out through the tail, whether it walks or stands.
//
//   ordinary   its whole length winds to one side, snaps across, and the tail
//              comes round after it
//   slam       it rears up to its full height and falls on its prey, jaws
//              first. A miss or a hit, its snout stays in the ground for a while
//   coil       it draws its back into a tight S, low over the ground, and springs
//              out of it at full length
const { clamp, smoothstep, smootherstep: smooth } = MathUtils;
export const crocSnout = -.70;
// How far each link leans on the one before: three of the back, the chest, two
// of the neck. The skull makes up for all of them.
const stoop = [-.34, -.31, -.24, -.14, .16, .20], reared = [-.02, .10, .12, .05, -.28, -.36], fallen = [-.62, -.56, -.48, -.30, .06, .16], sprung = [-.40, -.38, -.26, -.10, .02, .04];
// The S of the coil: how far each link bends to the side, and how much lower it lies.
const bow = [.62, .72, .34, -.62, -.86, -.66], tuck = [.26, .16, .02, -.06, -.12, -.16];
// How far each link turns against the next, so many links behind the hips. Those
// of the back count down from nought, and lead. It is slower in place, like
// something that hangs in a current.
const lag = .78;
export const crocWave = (time: number, rhythm: number, beat: number, gait: number, behind: number) =>
  .30 * Math.sin(beat - lag * behind) * gait + .19 * Math.sin(time * 1.9 + rhythm - .66 * behind) * (1 - gait);
const tip = new Vector3();
export interface CrocMoment { time: number; rhythm: number; beat: number; gait: number; a: number; side: number; heavy: boolean; coils: boolean; tailWhip: number }

export function poseCrocTrunk(rig: BeastRig, { time, rhythm, beat, gait, a, side, heavy: strong, coils, tailWhip }: CrocMoment) {
  const { hip, head, root } = rig, links = [...rig.back, rig.spine, ...rig.throat], jaw = rig.jaw;
  const heavy = strong && !coils;
  const breath = Math.sin(time * 1.9 + rhythm), busy = smoothstep(a, 0, .12) * (1 - smoothstep(a, .86, 1));
  const wind = smooth(a, 0, .31) * (1 - smooth(a, .36, .48)), strike = smooth(a, .37, .5) * (1 - smooth(a, heavy ? .72 : .57, heavy ? .90 : .74));
  // It pulls at the ground until the snout comes free.
  const stuck = heavy ? smooth(a, .50, .53) * (1 - smooth(a, .74, .80)) : 0, tug = stuck * Math.sin(a * 95) * smoothstep(a, .55, .60);
  const long = heavy ? fallen : sprung, up = heavy ? 1 : coils ? 0 : .28;
  hip.position.set(.05 * Math.sin(beat - .3) * gait, bestiary[rig.look].hip - .02 - .02 * gait + .014 * Math.cos(2 * beat) * gait + .006 * breath + (heavy ? .06 : coils ? -.20 : -.13) * wind - (heavy ? .14 : .06) * strike, (heavy ? .12 : coils ? .34 : .20) * wind - (coils ? .24 : .14) * strike);
  hip.rotation.set(-.10 * strike + .06 * wind, .24 * Math.sin(beat) * gait + tailWhip * (heavy ? 0 : 1) - side * .30 * wind * (1 - up * .7) + side * .20 * strike * (heavy ? 0 : 1), .07 * Math.sin(beat - .4) * gait);
  let pitch = hip.rotation.x, bend = hip.rotation.z;
  for (const [i, link] of links.entries()) {
    // Sideways is about the axis that runs through its chest from front to back.
    const swim = -crocWave(time, rhythm, beat, gait, -i - .5);
    const x = stoop[i] + (reared[i] - stoop[i]) * wind * up + (long[i] - stoop[i]) * strike - (coils ? tuck[i] * wind : 0) + .010 * breath + .02 * tug;
    const z = swim * (1 - .8 * busy) + side * (coils ? 0 : heavy ? .03 : 1) * (-.21 * wind + .10 * strike) + (coils ? side * bow[i] * wind : 0) + .035 * tug;
    link.rotation.set(x, i < 4 && !heavy ? -tailWhip * .20 : 0, z);
    pitch += x; bend += z;
  }
  // Wherever the back goes, it keeps its eyes on you.
  const level = -.10 + .22 * wind * (heavy ? -2.0 : 1) - (heavy ? 1.02 : .10) * strike;
  head.rotation.set(clamp(level - pitch, -1.1, 1.5), 0, clamp(-bend * .85, -1.0, 1.0));
  jaw.rotation.x = -(.13 + .035 * breath + .08 * gait + .62 * wind + .30 * strike * (1 - smooth(a, .46, .51)) - .10 * smooth(a, .46, .51) * strike);
  if (heavy && strike > 0) {
    // The snout goes into the ground, and no deeper.
    for (let k = 0; k < 4; k++) {
      root.updateMatrixWorld();
      const off = root.worldToLocal(head.localToWorld(tip.set(0, .09, crocSnout))).y - (groundY - .05);
      for (const link of rig.back) link.rotation.x -= clamp(off * .16, -.25, .25) * strike;
    }
  }
  return pitch;
}

// Its arms dangle from the bent back, and swing against the legs.
export function poseCrocArms(rig: BeastRig, { beat, gait, a, side, heavy: strong, coils }: CrocMoment) {
  const wind = smooth(a, 0, .31) * (1 - smooth(a, .36, .48)), strike = smooth(a, .37, .5) * (1 - smooth(a, .70, .92));
  const heavy = strong && !coils;
  let lean = 0;
  for (const link of [rig.hip, ...rig.back, rig.spine]) lean += link.rotation.x;
  for (const i of [0, 1]) {
    const sign = i ? 1 : -1, swing = Math.sin(beat + (i ? 0 : Math.PI) - .5) * gait, near = sign === side ? 1 : 0;
    rig.arms[i].rotation.set(-lean * .88 + .10 + .30 * swing + (heavy ? .30 : -.25 * near) * wind + (heavy ? .35 : .15) * strike, sign * .12, sign * (.13 + (heavy ? 1.15 : .75) * wind + .24 * strike));
    rig.forearms[i].rotation.set(.62 + .16 * swing + (heavy ? .45 : .15) * wind - .30 * strike, 0, -sign * .14);
  }
}
