import { MathUtils, Euler, Quaternion, Vector3 } from "three";
import type { BeastRig } from "./beastPose";
import { bestiary } from "./bestiary";
import { groundY } from "./world";

// How the crocodile with a person's body goes about. It walks on two legs with
// its tail out behind. Its pelvis lies in one line with the tail, level. In front
// of that its back curves gently up, and at the breastbone over and down again, so
// from the tail to the skull it is one long S lying on its side. The S is a spring:
// it gives at every step, closes before a blow and opens into it. And it moves as
// if the air were water: one wave after another runs from its skull through
// every link of its back and out through the tail, whether it walks or stands.
//
//   ordinary   the S closes to one side and snaps across, and the tail comes
//              round after it
//   slam       it rears up to its full height and falls on its prey, jaws
//              first. A miss or a hit, its snout stays in the ground for a while
//   coil       the S closes as far as it goes, low over the ground, and it
//              springs out of it at full length
//
// A blow starts in the hips and runs up through the links, each a little after
// the one below, so the head comes last and fastest.
const { clamp, smoothstep, smootherstep: smooth } = MathUtils, { sin, cos, exp } = Math;
export const crocSnout = -.70;
// How far each part leans from upright: the pelvis, three links of the back, the
// chest, two of the neck. At -1.57 it lies level and points forwards.
type Leans = readonly number[];
const usual: Leans = [-1.45, -1.32, -1.04, -.76, -.88, -1.22, -1.34];
const closed: Leans = [-1.50, -1.22, -.70, -.34, -.96, -1.56, -1.38], coiled: Leans = [-1.50, -.92, -.14, .12, -.95, -1.75, -1.32];
const reared: Leans = [-.86, -.58, -.28, -.08, -.04, -.22, -.55], fallen: Leans = [-1.26, -1.42, -1.64, -1.86, -2.00, -1.92, -1.76];
const sprung: Leans = [-1.40, -1.42, -1.46, -1.50, -1.52, -1.50, -1.50];
const bend = (pose: Leans, i: number) => pose[i + 1] - pose[i];
// Which way each link goes as the S gives, and how far to the side it bends in a coil.
const gives: Leans = [.8, .7, -.8, -.9, -.4, .6], bow: Leans = [.26, .34, .14, -.30, -.44, -.34];
// Which way each part of it points, to the left or right of where it is going, so
// many links behind the hips. Those of the back count down from nought, and lead.
// Along its whole length there is room for nearly two waves, so it is always bent
// both ways at once, like something swimming. They grow towards the tip of the
// tail, and are slower in place, like something that hangs in a current.
const apart = .84;
export const crocWave = (time: number, rhythm: number, beat: number, gait: number, behind: number) => {
  const size = behind > 0 ? Math.min(.94, .38 + .11 * behind) : Math.min(.54, .28 - .10 * behind);
  return -size * (gait * cos(beat - apart * behind) + .80 * (1 - gait) * cos(time * 2.2 + rhythm - apart * behind));
};
const tip = new Vector3(), held = new Quaternion(), level = new Quaternion(), loose = new Quaternion(), angles = new Euler();
export interface CrocMoment { time: number; rhythm: number; beat: number; gait: number; a: number; side: number; heavy: boolean; coils: boolean; tailWhip: number }

// How far a link has closed for the blow, and how far opened into it.
function blow(a: number, link: number, heavy: boolean) {
  const late = .011 * link, end = heavy ? .72 : .57;
  return {
    wind: smooth(a, .010 * link, .27 + late) * (1 - smooth(a, .345 + late, .425 + late)),
    strike: smooth(a, .345 + late, .435 + late) * (1 - smooth(a, end + 1.6 * late, end + .20 + 1.6 * late)),
    // It comes to a stop like something heavy on a spring.
    ring: a > .43 + late ? exp(-15 * (a - .43 - late)) * sin(64 * (a - .43 - late)) : 0,
  };
}
export function poseCrocTrunk(rig: BeastRig, { time, rhythm, beat, gait, a, side, heavy: strong, coils, tailWhip }: CrocMoment) {
  const { hip, head, root } = rig, links = [...rig.back, rig.spine, ...rig.throat], jaw = rig.jaw, heavy = strong && !coils;
  const breath = sin(time * 1.9 + rhythm), busy = smoothstep(a, 0, .12) * (1 - smoothstep(a, .86, 1)), { wind, strike } = blow(a, 0, heavy), last = blow(a, 6, heavy);
  // It pulls at the ground until the snout comes free.
  const stuck = heavy ? smooth(a, .50, .53) * (1 - smooth(a, .74, .80)) : 0, tug = stuck * sin(a * 95) * smoothstep(a, .55, .60);
  // The weight goes over whichever foot stands, and sinks onto it.
  const over = beat - 1.9, sink = cos(2 * over) * gait;
  hip.position.set(-.060 * cos(over) * gait, bestiary[rig.look].hip - .02 - .03 * gait - .026 * sink + .006 * breath + (heavy ? .06 : coils ? -.24 : -.15) * wind - (heavy ? .14 : .05) * strike,
    .10 + (heavy ? .12 : coils ? .24 : .16) * wind - (coils ? .26 : .16) * strike);
  const load = heavy ? reared : coils ? coiled : closed, open = heavy ? fallen : sprung, between = (from: number, wound: number, struck: number, at: { wind: number; strike: number }) =>
    from + (wound - from) * at.wind + (struck - from) * at.strike;
  let pitch = between(usual[0], load[0], open[0], { wind, strike }) + .035 * gait * cos(2 * over - .2) + .012 * breath, lean = 0;
  // It turns and tips as a whole, and then lies down.
  hip.quaternion.setFromEuler(angles.set(pitch, crocWave(time, rhythm, beat, gait, 0) * (1 - .8 * busy) + tailWhip - side * (heavy ? .08 : .22) * wind + (heavy ? 0 : side * .20 * strike), -.075 * cos(over + .35) * gait, "YZX"));
  angles.order = "XYZ";
  held.copy(hip.quaternion);
  for (const [i, link] of links.entries()) {
    const at = blow(a, i, heavy);
    // Sideways is about the axis that runs through its chest from front to back.
    const swim = (crocWave(time, rhythm, beat, gait, -i - 1) - crocWave(time, rhythm, beat, gait, -i)) * (1 - .8 * busy);
    // The give of a step arrives higher up a little later. In place it breathes with all of it.
    const give = .070 * gait * cos(2 * over - .55 * i - .3) + .034 * (1 - gait) * sin(time * 1.25 + rhythm - .5 * i);
    const x = between(bend(usual, i), bend(load, i), bend(open, i), at) + gives[i] * (give * (1 - .7 * busy) - (heavy ? 0 : .10) * at.ring) + .02 * tug;
    const z = swim + side * (coils ? bow[i] : heavy ? 0 : -.19) * at.wind + side * (heavy || coils ? 0 : .10 * at.strike + .06 * at.ring) + .035 * tug;
    link.rotation.set(x, i < 4 && !heavy ? -tailWhip * .08 : 0, z - (i < 4 && !heavy ? tailWhip * .17 : 0));
    held.multiply(link.quaternion);
    pitch += x;
    if (i === 3) lean = pitch;
  }
  // Wherever the back goes, the skull stays where it is and keeps its eyes on
  // you. Now and then it cocks to one side.
  const cock = Math.tanh(2.4 * sin(.71 * time + 2 * rhythm) + 1.6 * sin(.43 * time + rhythm)) * (1 - .7 * gait) * (1 - busy);
  const tilt = -.10 + (heavy ? -.44 : .20) * last.wind - (heavy ? 1.02 : .10) * last.strike + .045 * gait * cos(2 * over - 2.6);
  level.setFromEuler(angles.set(tilt, .22 * tailWhip + side * (heavy ? 0 : .30 * last.wind - .16 * last.strike), .20 * cock + side * (heavy ? 0 : .16 * last.wind)));
  head.quaternion.copy(held.invert().multiply(level));
  // But a neck only turns so far.
  loose.setFromEuler(angles.set(clamp(tilt - pitch, -1.1, 1.5), 0, 0));
  const far = head.quaternion.angleTo(loose);
  head.quaternion.slerp(loose, far > .70 ? 1 - .70 / far : 0);
  jaw.rotation.x = -(.13 + .035 * breath + .07 * gait + .05 * sink + .62 * last.wind + .34 * strike * (1 - smooth(a, .465, .505)) - .10 * smooth(a, .465, .505) * last.strike);
  if (heavy && strike > 0) {
    // The snout goes into the ground, and no deeper.
    for (let k = 0; k < 5; k++) {
      root.updateMatrixWorld();
      const off = root.worldToLocal(head.localToWorld(tip.set(0, .09, crocSnout))).y - (groundY - .05);
      for (const link of rig.back) link.rotation.x -= clamp(off * .19, -.25, .25) * last.strike;
    }
  }
  return lean;
}

// Its arms dangle from the bent back, and swing against the legs, the hands last.
export function poseCrocArms(rig: BeastRig, { time, rhythm, beat, gait, a, side, heavy: strong, coils }: CrocMoment, lean: number) {
  const wind = smooth(a, 0, .31) * (1 - smooth(a, .37, .49)), strike = smooth(a, .39, .52) * (1 - smooth(a, .70, .92)), heavy = strong && !coils;
  for (const i of [0, 1]) {
    const sign = i ? 1 : -1, phase = beat + (i ? 0 : Math.PI), drift = .06 * sin(time * 1.9 + rhythm - 2.4 + i), swing = -cos(phase - .5) * gait, late = -cos(phase - 1.5) * gait, near = sign === side ? 1 : 0;
    rig.arms[i].rotation.set(-lean * .88 + .06 + .26 * swing + drift + (heavy ? .30 : -.25 * near) * wind - (heavy ? -.35 : .55) * strike, sign * .12, sign * (.13 + (heavy ? 1.15 : .75) * wind + .24 * strike));
    rig.forearms[i].rotation.set(.62 + .24 * late + drift + (heavy ? .45 : .30) * wind - .34 * strike, 0, -sign * .14);
  }
}
