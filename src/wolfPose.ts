import { MathUtils, Euler, Quaternion, Vector3 } from "three";
import type { BeastMemory, BeastRig } from "./beastPose";
import { bestiary } from "./bestiary";
import { foldOnly, solveLimb } from "./limbs";
import { groundY } from "./world";

// How the wolf with a person's body goes about. After its prey it drops onto
// its hands and lopes: hind feet nearly together, then one hand, then the other,
// its back closing and opening like a bow. Near by it rises into a crouch,
// claws hanging open before it, snarling, and keeps its eyes on you.
//
//   pounce   it sinks onto its hands, springs off the ground with both claws
//            out, bites, lands on its hands and shakes what it has in its jaws
//   claws    it rears up and twists back, rakes down across you with one hand
//            and then the other, and snaps after them
//
// The hands are led along a path from the shoulder, and the elbows follow. So
// an arm never swings round as one stiff piece.
const { clamp, lerp, smoothstep, smootherstep: smooth } = MathUtils, { sin, cos, abs, max, tanh, PI } = Math;
export interface WolfMoment { time: number; rhythm: number; phase: number; gait: number; lope: number; a: number; side: number; claws: boolean; forward: number; lateral: number }

const level = new Quaternion(), held = new Quaternion(), loose = new Quaternion(), angles = new Euler();
// Goes to one end, stays a while, and goes to the other.
const settle = (time: number, rate: number, start: number) => tanh(2.6 * sin(rate * time + start) + 1.7 * sin(.61 * rate * time + 2.3 * start));
const turnOf = (phase: number, at: number) => cos(2 * PI * (phase - at));
// The parts of an attack. It leaves the ground at .4, strikes at .61 and lands at .68.
function blow(a: number, claws: boolean) {
  const over = 1 - smooth(a, .80, 1);
  return claws ? {
    load: smooth(a, 0, .30) * (1 - smooth(a, .39, .50)), first: smooth(a, .43, .565), second: smooth(a, .55, .69), over,
    // The hips go first, and pull the ribs and the claws round after them.
    led: smooth(a, .37, .53), crosses: smooth(a, .495, .65),
    air: 0, reach: 0, land: 0, gape: smooth(a, .02, .22) * (1 - smooth(a, .70, .74)), bite: smooth(a, .70, .74) * over, shake: 0,
  } : {
    load: smooth(a, 0, .24) * (1 - smooth(a, .335, .42)), first: 0, second: 0, over, led: 0, crosses: 0,
    air: smooth(a, .35, .44) * (1 - smooth(a, .62, .70)), reach: smooth(a, .34, .47) * (1 - smooth(a, .60, .69)), land: smooth(a, .62, .70) * (1 - smooth(a, .82, .98)),
    gape: smooth(a, .10, .44) * (1 - smooth(a, .575, .61)), bite: smooth(a, .575, .61) * over, shake: smooth(a, .64, .68) * (1 - smooth(a, .84, .95)),
  };
}
const busyAt = (a: number) => smoothstep(a, 0, .13) * (1 - smoothstep(a, .88, 1));

export function poseWolfTrunk(rig: BeastRig, { time, rhythm, phase, gait, lope, a, side, claws }: WolfMoment, arc: number) {
  const { hip, spine, head, look } = rig, jaw = rig.jaw, b = blow(a, claws), busy = busyAt(a), run = Math.min(1, 1.12 * lope * gait) * (1 - busy), walk = gait * (1 - lope) * (1 - busy), calm = (1 - gait) * (1 - busy);
  const breath = sin(time * 3.1 + rhythm), { load, first, second, over, air, reach, land, gape, bite, shake } = b, raked = first * over, crossed = second * over, led = b.led * over, crosses = b.crosses * over, tear = shake * sin(66 * (a - .64));
  const rest = 1 - run, pitched = claws ? 0 : max(load, land);
  // The hind feet land at nothing and push off before the first hand comes down.
  hip.position.set(.03 * calm * settle(time, .5, rhythm) + side * (claws ? .10 * load - .18 * led + .20 * crosses : .07 * load - .06 * land), bestiary[look].hip - .20 - .15 * run + .065 * run * turnOf(phase, .90) + .010 * breath
    - (claws ? .13 * load + .10 * raked : .36 * load + .30 * land) + arc + .06 * air, .06 * rest + .08 * run * turnOf(phase, .55) + (claws ? .14 * load - .16 * raked : .22 * load - .16 * air));
  hip.rotation.set(-.14 - .20 * run + .24 * run * turnOf(phase, .10) - .30 * pitched - .30 * air + (claws ? .16 * load - .14 * raked : 0),
    side * (claws ? -.40 * load + .52 * led - .80 * crosses : -.20 * load + .26 * reach - .12 * land) + .09 * tear, side * (claws ? .10 * load - .20 * led + .24 * crosses : .12 * load - .14 * reach) + .06 * calm * settle(time, .5, rhythm));
  // Down on its hands the back is level, and it rocks from the hind feet to the hands.
  spine.rotation.set(-.72 - .36 * run - .30 * run * turnOf(phase, .10) + .18 * run * turnOf(phase, .42) + .022 * breath - .10 * walk - .46 * pitched - .38 * reach + (claws ? .56 * load - .14 * raked - .08 * crossed : 0),
    side * (claws ? -.56 * load + .54 * raked - .90 * crossed : .30 * load - .38 * reach + .16 * land) - .20 * tear + .07 * calm * settle(time, .83, rhythm),
    side * (claws ? .20 * load - .34 * raked + .52 * crossed : .16 * load - .20 * reach) - .06 * calm * settle(time, .5, rhythm) + .05 * run * turnOf(phase, .5));
  // Whatever the back does, the eyes stay on you. The skull cocks from side to
  // side, tips over to bite, and tears.
  const turn = settle(time, .83, rhythm), cock = settle(time, 1.07, rhythm + 1.9), snarl = max(.45 + .55 * tanh(3 * sin(.9 * time + rhythm)), busy);
  const tilt = -.06 + .10 * run * turnOf(phase, .62) + .08 * calm * settle(time, .71, rhythm + 4.1) - .16 * pitched + .30 * reach - .34 * bite + .02 * snarl * sin(41 * time);
  level.setFromEuler(angles.set(tilt, .22 * turn * calm + .10 * walk * turnOf(phase, .1) + .46 * tear + side * (claws ? .12 * bite : 0),
    .34 * cock * calm + .10 * walk * turnOf(phase, .4) + side * (.34 * load - .30 * bite) + .22 * tear));
  held.copy(hip.quaternion).multiply(spine.quaternion).invert();
  head.quaternion.copy(held.multiply(level));
  // A neck only turns so far.
  loose.setFromEuler(angles.set(clamp(.94 * (tilt - hip.rotation.x - spine.rotation.x), -.4, 1.42), 0, 0));
  const far = head.quaternion.angleTo(loose);
  head.quaternion.slerp(loose, far > .62 ? 1 - .62 / far : 0);
  jaw.rotation.x = -max(.05, .10 + .13 * snarl + .02 * breath + .16 * run + .020 * snarl * sin(47 * time) * (1 - bite) + .56 * gape * (1 - .4 * load) - .22 * bite);
}

const hand = new Vector3(), other = new Vector3(), elbow = new Vector3(), reaches = new Vector3(), ground = new Vector3(), shoulder = new Vector3(), frame = new Quaternion();
export function poseWolfArms(rig: BeastRig, { time, rhythm, phase, gait, lope, a, side, claws, forward, lateral }: WolfMoment, step: number, { stride: { hands }, e }: Pick<BeastMemory, "stride" | "e">) {
  const { hip, spine } = rig, b = blow(a, claws), busy = busyAt(a), run = Math.min(1, 1.12 * lope * gait) * (1 - busy);
  frame.copy(hip.quaternion).multiply(spine.quaternion);
  for (const i of [0, 1]) {
    const sign = i ? 1 : -1, arm = rig.arms[i], fore = rig.forearms[i], near = sign === side, wave = sin(time * 3.1 + rhythm - 1.2 - i * .6);
    // Everything from here is measured from the shoulder, along the ground.
    // The blade slides over the ribs: forward with the hand, and up under the weight.
    const slid = phase - (i ? .50 : .28) - .19, claw = near ? b.first : b.second;
    arm.position.z = arm.shape.at.z - .07 * run * cos(2 * PI * slid + 1.2) - .06 * b.reach + (claws ? (near ? .06 : .03) * b.load - .07 * sin(PI * claw) ** 2 : 0);
    arm.position.y = arm.shape.at.y + .035 * run * cos(2 * PI * slid) + (claws ? .05 * b.load * Number(near) : 0);
    shoulder.copy(arm.position).applyQuaternion(spine.quaternion).add(spine.position).applyQuaternion(hip.quaternion).add(hip.position);
    const down = groundY + .17 - shoulder.y;
    // Prowling: hands low before the thighs, fingers forward, one a little ahead.
    const swing = -cos(2 * PI * (phase + i * .5) - .4) * gait * (1 - run);
    hand.set(sign * (.13 + .03 * wave), -.80 + .02 * wave, -.40 - .17 * swing - .05 * settle(time, .6, rhythm + i * 2));
    elbow.set(sign * .75, .1, 1);
    // Loping: the hand stands while the body goes over it, and folds on its way back.
    if (run < .9) hands.on[e * 2 + i] = 0;
    if (run > 0) {
      const t = phase - (i ? .50 : .28), at = t - Math.floor(t), stands = .38, half = step * stands, q = clamp((at - stands) / (1 - stands), 0, 1);
      const along = at < stands ? half * (1 - 2 * at / stands) : lerp(-half, half, smooth(q, 0, 1));
      // Measured from the body, not from the shoulder, which rocks over it.
      other.set(sign * .27 + along * lateral - shoulder.x, down - .15 + .34 * sin(PI * q ** .8) ** 1.4, -.86 - along * forward - shoulder.z);
      // Down, it keeps its place in the world while the wolf turns over it, and lets go in time to lift.
      if (at >= stands) hands.on[e * 2 + i] = 0;
      else if (run >= .9) {
        const spot = hands.at.at(e * 2 + i), { root } = rig;
        if (!hands.on[e * 2 + i]) { spot.copy(root.localToWorld(ground.copy(other).add(shoulder))); hands.on[e * 2 + i] = 1; }
        root.worldToLocal(ground.copy(spot)).sub(shoulder).setY(other.y);
        other.lerp(ground, 1 - smooth(at, .80 * stands, stands));
      }
      hand.lerp(other, run);
    }
    if (busy > 0 && claws) {
      // Back beside the ear, over and down across to the other hip.
      const go = near ? b.first : b.second, back = near ? smooth(a, 0, .30) : smooth(a, .34, .53), after = b.over * back;
      other.set(sign * .46, near ? .36 : .20, near ? .16 : -.12).lerp(shoulder.set(sign * .22, .20, -.98), smoothstep(go, 0, .55)).lerp(shoulder.set(-sign * .40, -.66, -.62), smoothstep(go, .40, 1));
      // Round the shoulder, not through it.
      other.setLength(lerp(near ? .72 : .62, 1.0, smoothstep(go, 0, .6)));
      hand.lerp(other, after);
      // Below the hand the whole way, where it never has to flip over.
      elbow.lerp(shoulder.set(sign * .8, -.6, .5), after);
      // The hand that waits is held before the chest.
      if (!near) hand.lerp(shoulder.set(sign * .05, -.46, -.52), smooth(a, 0, .2) * (1 - back));
    } else if (busy > 0) {
      hand.lerp(other.set(sign * .10, down, -.42), max(b.load, b.land));
      // Both claws out to take hold, and closing as it bites.
      hand.lerp(other.set(sign * lerp(.26, -.08, smooth(a, .50, .61)), .12, -.96), b.reach);
      elbow.lerp(shoulder.set(sign, -.2, .3), b.reach);
    }
    // It never quite snaps straight.
    const long = fore.position.length() + fore.tip.length(), far = hand.length(), slack = .88 * long;
    if (busy > 0 && far > slack) hand.multiplyScalar(lerp(1, (slack + .11 * long * tanh((far - slack) / (.11 * long))) / far, busy));
    hand.applyQuaternion(held.copy(frame).invert()).add(arm.position);
    elbow.applyQuaternion(held);
    // It stands on its fingertips, which are what stays in place on the ground.
    solveLimb(arm, fore, reaches.copy(fore.tip).multiplyScalar(1 + .33 * run), hand, elbow);
    foldOnly(fore, reaches.copy(fore.tip));
  }
}
