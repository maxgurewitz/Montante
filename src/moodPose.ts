import { MathUtils, Quaternion, Vector3 } from "three";
import type { BeastMoment, BeastRig } from "./beastPose";
import { wolfFolk } from "./beastfolk";
import { hangUpright, solveLimb } from "./limbs";
import type { ActKind } from "./rules/schema";

// How the wolf and the hyena show what they feel. This is laid over the way
// they stand and walk: the trunk first, before it goes onto its springs, and
// the hands and the tail after it.
//
// The skull is led by itself. Whatever the back does, it stays on you, unless
// the act has another use for it.
const { clamp, smootherstep: smooth } = MathUtils, { max, min, PI, sin } = Math;
export interface Mood {
  act?: ActKind;
  // How far the act has come, from 0 to 1, and for how many seconds.
  t: number; age: number;
  // How far its prey is to the side of where the body points.
  look: number;
  stalk: number; fear: number; way: number;
}
// Comes on, stays, and goes again.
const spell = (t: number, on: number, off: number) => smooth(t, 0, on) * (1 - smooth(t, off, 1));
// How far a feint goes into the pounce, before it thinks better of it.
export const cycled = (t: number) => .27 * smooth(t, 0, .46) * (1 - smooth(t, .54, .84));

interface Posture { lean: number; sink: number; nod: number; cock: number; jaw: number }
const posture: Posture = { lean: 0, sink: 0, nod: 0, cock: 0, jaw: 0 };
// The laugh shakes all of it: this many heaves in a second.
const laugh = (age: number) => sin(2 * PI * 4.3 * age);
function postureOf({ act, t, age, stalk, fear, way }: Mood, time: number): Posture {
  const p = posture;
  // Low, with the shoulders above the skull.
  p.lean = -.20 * stalk - .10 * fear; p.sink = .13 * stalk + .07 * fear; p.nod = -.05 * stalk;
  // Unsure of itself, it cocks its head from side to side.
  p.cock = .30 * fear * Math.tanh(3 * sin(2.3 * time)); p.jaw = .05 * stalk;
  if (!act) return p;
  if (act === "howl") {
    const down = smooth(t, 0, .12) * (1 - smooth(t, .14, .30)), up = smooth(t, .15, .34) * (1 - smooth(t, .84, 1));
    p.lean += .66 * up - .26 * down; p.sink += .16 * down - .03 * up; p.nod += 1.02 * up - .35 * down;
    p.jaw += .46 * smooth(t, .20, .34) * (1 - smooth(t, .78, .90)) + .03 * up * sin(34 * age); p.cock += .10 * way * up * sin(3 * age);
  } else if (act === "glare") {
    const k = spell(t, .22, .78);
    p.lean += .20 * k; p.sink += .07 * k; p.nod -= .16 * k; p.jaw += (.34 + .05 * sin(46 * age)) * k; p.cock += .16 * way * k * sin(6 * age);
  } else if (act === "cackle") {
    const k = spell(t, .16, .80), heave = laugh(age);
    p.lean += (.24 + .10 * heave) * k; p.sink += (.06 - .045 * heave) * k; p.nod += (.30 + .17 * heave) * k;
    p.jaw += (.24 + .26 * max(0, heave)) * k; p.cock += .22 * way * k * sin(2.6 * age + 1);
  } else if (act === "shy") {
    const k = spell(t, .22, .62);
    p.lean += .34 * k; p.sink += .12 * k; p.nod -= .10 * k; p.jaw += .26 * k; p.cock += .24 * way * k;
  } else if (act === "bolt") {
    const k = spell(t, .10, .85);
    p.lean -= .10 * k; p.jaw += .22 * k;
  } else if (act === "sniff" && age > 0) {
    const k = spell(t, .22, .74), sniffs = max(0, sin(2 * PI * 3.6 * age)) * smooth(t, .2, .3) * (1 - smooth(t, .66, .72));
    // Nose down among the dead, and up again at some noise.
    p.lean -= .46 * k; p.sink += .24 * k; p.nod -= (.92 - .10 * sniffs) * k; p.jaw += .10 * sniffs; p.cock += .16 * k * sin(2.2 * age);
  } else if (act === "cringe") {
    const k = spell(t, .14, .80), shakes = sin(52 * age);
    p.lean -= (.24 + .015 * shakes) * k; p.sink += .22 * k; p.nod += .10 * k; p.cock += (.34 * way + .02 * shakes) * k; p.jaw += (.10 + .04 * shakes) * k;
  }
  return p;
}
// How much of the usual lift of its gaze is left.
export function moodGaze(mood: Mood | undefined) {
  if (!mood) return 1;
  const { act, t, age, stalk } = mood;
  // A wolf that stalks keeps its chin down, and looks at you from under its brow.
  const low = 1 - .55 * stalk;
  if (act === "glare" || act === "feint") return low * (1 - .65 * spell(t, .3, .7));
  return act === "sniff" && age > 0 || act === "howl" ? low * (1 - spell(t, .2, .8)) : low;
}

const held = new Quaternion(), frame = new Quaternion(), turn = new Quaternion(), up = new Vector3(0, 1, 0);
export function moodTrunk(rig: BeastRig, m: BeastMoment, mood: Mood) {
  const { hip, spine, head, jaw } = rig, { lean, sink, nod, cock, jaw: open } = postureOf(mood, m.time + m.rhythm);
  held.copy(hip.quaternion).multiply(spine.quaternion).multiply(head.quaternion);
  // The head turns first and farthest, and takes the ribs along a little.
  const far = clamp(mood.look, -1.15, 1.15);
  spine.rotation.x += lean;
  spine.rotation.y += .26 * far;
  hip.position.y -= sink;
  hip.position.z += .30 * max(0, -lean) - .12 * max(0, lean);
  held.premultiply(turn.setFromAxisAngle(up, .92 * far));
  head.quaternion.copy(frame.copy(hip.quaternion).multiply(spine.quaternion).invert().multiply(held));
  head.rotateX(nod);
  head.rotateZ(cock);
  jaw.rotation.x -= open;
}

const target = new Vector3(), pole = new Vector3(), spineFrame = new Quaternion(), upper = new Quaternion(), lower = new Quaternion();
// Where a hand goes, from its shoulder, by the length of the arm: outwards, up
// and forwards. Answers how much of it goes there.
function handOf({ act, t, age, way }: Mood, i: number, phase: number, out: Vector3) {
  const near = (i ? 1 : -1) === way;
  if (act === "howl") { out.set(.46, -.78, -.10); return smooth(t, .13, .34) * (1 - smooth(t, .84, 1)); }
  if (act === "glare") { out.set(.52, -.56, .42); return spell(t, .24, .76); }
  if (act === "cackle") { out.set(near ? -.34 : -.22, (near ? -.42 : -.55) + .05 * laugh(age), .40); return .9 * spell(t, .2, .8); }
  if (act === "shy") { out.set(-.02, near ? .14 : -.08, .68); return spell(t, .2, .66); }
  if (act === "bolt") { const beat = sin(2 * PI * (phase + i * .5)); out.set(.40, .10 + .34 * beat, .50 - .16 * beat); return .85 * spell(t, .12, .8); }
  if (act === "sniff" && age > 0) { out.set(near ? .16 : .24, near ? -.90 : -.62, near ? .34 : .12); return spell(t, .22, .72); }
  if (act === "cringe") { out.set(near ? -.46 : -.28, near ? .30 : .12, .46); return spell(t, .16, .78); }
  return 0;
}
export function moodArms(rig: BeastRig, m: BeastMoment, mood: Mood, phase: number) {
  if (!mood.act) return;
  const { hip, spine, arms, forearms } = rig;
  spineFrame.copy(hip.quaternion).multiply(spine.quaternion);
  frame.copy(spineFrame).invert();
  for (const i of [0, 1]) {
    const share = handOf(mood, i, phase, target), sign = i ? 1 : -1, arm = arms[i], fore = forearms[i];
    if (share <= 0) continue;
    const long = fore.position.length() + fore.tip.length();
    target.x *= sign; target.z *= -1;
    target.setLength(min(.94, target.length()) * long).applyQuaternion(frame).add(arm.position);
    upper.copy(arm.quaternion); lower.copy(fore.quaternion);
    solveLimb(arm, fore, fore.tip.clone(), target, pole.set(sign * .55, -.75, .45).applyQuaternion(frame));
    hangUpright(arm, fore, fore.tip, spineFrame);
    arm.quaternion.slerp(upper, 1 - share);
    fore.quaternion.slerp(lower, 1 - share);
  }
}
// The tail says it as plainly as the face. Above nought it hangs lower.
const carried = { pitch: 0, yaw: 0 };
export function moodTail({ look }: BeastRig, { time, rhythm }: BeastMoment, { act, t, age, stalk, fear }: Mood, along: number) {
  let pitch = look === wolfFolk ? -.30 * stalk : .55 * fear, yaw = .16 * stalk * along * sin(2.4 * time + rhythm);
  if (act === "howl" || act === "glare") pitch -= .55 * spell(t, .3, .8);
  else if (act === "cackle") { pitch -= .95 * spell(t, .2, .8); yaw += .30 * along * laugh(age) * spell(t, .2, .8); }
  else if (act === "bolt" || act === "cringe" || act === "shy") pitch += .60 * spell(t, .12, .85);
  carried.pitch = pitch; carried.yaw = yaw;
  return carried;
}
