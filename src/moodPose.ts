import { MathUtils, Quaternion, Vector3 } from "three";
import type { BeastMoment, BeastRig } from "./beastPose";
import { apeFolk, bullForm, crocForm, ramFolk, wolfFolk } from "./bestiary";
import { hangUpright, solveLimb } from "./limbs";
import type { ActKind } from "./rules/schema";

// How the enemies show what they feel. This is laid over the way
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
  // How angry it has become, from 0 to 1, however it shows that.
  heat: number;
}
// Comes on, stays, and goes again.
const spell = (t: number, on: number, off: number) => smooth(t, 0, on) * (1 - smooth(t, off, 1));
// How far a feint goes into the pounce, before it thinks better of it.
export const cycled = (t: number) => .27 * smooth(t, 0, .46) * (1 - smooth(t, .54, .84));

// A throw that is never let go: as quick as a real one as far as the top of it.
export const faked = (t: number) => .52 * min(1, t / .62) * (1 - smooth(t, .74, 1));
// It comes to a halt, a hoof scrapes back twice, and then the horns stay down for the charge.
export const pawing = (t: number) => t < .2 ? -1 : t < .42 ? .21 * smooth(t, .2, .42) : t < .53 ? .21 - .11 * smooth(t, .42, .53) : t < .72 ? .10 + .12 * smooth(t, .53, .72) : .22 * (1 - smooth(t, .73, 1));
// How far down the horns are, and how hard the blow throws them up again.
const horns = (act: ActKind | undefined, t: number) => act === "paw" ? smooth(t, .58, .92) : act === "charge" ? 1 : act === "skid" ? 1 - smooth(t, .18, .8)
  : act === "duel" ? smooth(t, .36, .47) * (1 - smooth(t, .54, .78)) : act === "daze" ? 1 - smooth(t, 0, .2) : 0;
const slaps = (age: number) => max(0, sin(2 * PI * 2.6 * age));

interface Posture { lean: number; sink: number; nod: number; cock: number; jaw: number }
const posture: Posture = { lean: 0, sink: 0, nod: 0, cock: 0, jaw: 0 };
// The laugh shakes all of it: this many heaves in a second.
const laugh = (age: number) => sin(2 * PI * 4.3 * age);
function postureOf({ act, t, age, stalk, fear, way, heat }: Mood, time: number, form: number): Posture {
  const p = posture;
  // Low, with the shoulders above the skull.
  p.lean = -.20 * stalk - .10 * fear; p.sink = .13 * stalk + .07 * fear; p.nod = -.05 * stalk;
  // Unsure of itself, it cocks its head from side to side.
  p.cock = .30 * fear * Math.tanh(3 * sin(2.3 * time)); p.jaw = .05 * stalk;
  // It lies flat among the stalks, with its eyes just above its snout.
  if (form === crocForm) { p.lean = -.30 * stalk; p.sink = .34 * stalk; p.nod = .22 * stalk; p.jaw = .03 * stalk; return p; }
  if (heat > 0) {
    const breath = sin(time * (4 + 3 * heat));
    // The Minotaur heaves, the ram mutters to itself, and the macaque shakes with rage.
    if (form === bullForm) { p.lean -= (.10 + .05 * breath) * heat; p.sink += .05 * heat; p.jaw += (.16 + .08 * breath) * heat; }
    else if (form === ramFolk) { p.lean -= .08 * heat; p.nod -= .10 * heat; p.jaw += .12 * heat * max(0, sin(13 * time) * sin(3.1 * time)); }
    else if (form === apeFolk) { p.jaw += .30 * heat; p.cock += .07 * heat * sin(31 * time); }
  }
  if (!act) return p;
  const down = horns(act, t);
  p.lean -= .66 * down; p.sink += .16 * down; p.nod -= .92 * down;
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
  } else if (act === "taunt") {
    // Bent over with its back to you, and then round again to show its fang.
    const bent = spell(min(1, t / .58), .22, .76), bares = smooth(t, .58, .72) * (1 - smooth(t, .90, 1));
    p.lean -= (.40 + .05 * slaps(age)) * bent - .16 * bares; p.sink += .10 * bent + (.04 + .03 * sin(15 * age)) * bares;
    p.nod += .30 * bent + .18 * bares; p.cock += .30 * way * bares; p.jaw += .12 * bent + (.40 + .07 * sin(30 * age)) * bares;
  } else if (act === "clap") {
    const k = spell(t, .16, .84), hops = Math.abs(sin(2 * PI * 2.2 * age));
    p.lean += .14 * k; p.sink += (.10 - .12 * hops) * k; p.nod += .16 * k; p.jaw += (.26 + .20 * hops) * k; p.cock += .24 * k * sin(2 * PI * 1.1 * age);
  } else if (act === "tantrum") {
    const k = spell(t, .12, .90), stamps = Math.abs(sin(2 * PI * 2.4 * age));
    p.lean += (.30 - .34 * (1 - stamps)) * k; p.sink += (.20 - .24 * stamps) * k; p.nod += .34 * k; p.jaw += (.52 + .08 * sin(44 * age)) * k; p.cock += .30 * k * sin(2 * PI * 1.2 * age);
  } else if (act === "scamper") {
    const k = spell(t, .10, .85);
    p.lean += .34 * k; p.nod -= .10 * k; p.jaw += .30 * k;
  } else if (act === "paw") {
    p.jaw += .20 * spell(t, .1, .9) * max(0, sin(2 * PI * 4.6 * age));
  } else if (act === "skid") {
    // The neck finishes what the run began.
    p.nod += .85 * smooth(t, 0, .14) * (1 - smooth(t, .18, .42)); p.cock += .16 * spell(t, .4, .8) * sin(26 * age);
  } else if (act === "daze") {
    const k = smooth(t, .05, .22) * (1 - smooth(t, .80, 1));
    p.lean += .12 * k * sin(3.4 * age); p.sink += .12 * k; p.nod += (.06 + .22 * sin(3.9 * age + 1)) * k; p.cock += .36 * k * sin(3.9 * age); p.jaw += .24 * k;
  } else if (act === "stumble") {
    // Out of breath, with its head hanging, until it has found you again.
    const k = smooth(t, 0, .24) * (1 - smooth(t, .76, 1));
    p.lean -= (.30 + .05 * sin(7 * age)) * k; p.sink += .13 * k; p.nod -= (.42 + .07 * sin(7 * age + 1)) * k; p.cock += .22 * k * sin(4.2 * age); p.jaw += .26 * k;
  } else if (act === "duel") {
    const rears = smooth(t, .04, .28) * (1 - smooth(t, .34, .42)), proud = smooth(t, .70, .84) * (1 - smooth(t, .88, 1));
    p.lean += .34 * rears + .16 * proud; p.nod += .10 * rears + .20 * proud; p.jaw += .22 * proud; p.sink -= .03 * rears;
  } else if (act === "shove") {
    const k = spell(t, .25, .72);
    p.lean -= .14 * k; p.jaw += .22 * k; p.nod -= .08 * k;
  } else if (act === "bellow") {
    const up = smooth(t, .06, .34) * (1 - smooth(t, .58, .76)), lands = smooth(t, .60, .77) * (1 - smooth(t, .80, 1));
    p.lean += .44 * up - .42 * lands; p.nod += .62 * up + .10 * lands; p.sink += .24 * lands - .03 * up;
    p.jaw += (.42 + .05 * sin(40 * age)) * up + .20 * lands; p.cock += .12 * way * up * sin(7 * age);
  }
  return p;
}
// How much of the usual lift of its gaze is left.
export function moodGaze(mood: Mood | undefined) {
  if (!mood) return 1;
  const { act, t, age, stalk } = mood;
  // A wolf that stalks keeps its chin down, and looks at you from under its brow.
  const low = 1 - .55 * stalk;
  const down = horns(act, t);
  if (down > 0) return low * (1 - down);
  if (act === "glare" || act === "feint") return low * (1 - .65 * spell(t, .3, .7));
  return act === "sniff" && age > 0 || act === "howl" ? low * (1 - spell(t, .2, .8)) : low;
}

const held = new Quaternion(), frame = new Quaternion(), turn = new Quaternion(), up = new Vector3(0, 1, 0);
export function moodTrunk(rig: BeastRig, m: BeastMoment, mood: Mood) {
  const { hip, spine, head, jaw } = rig, { lean, sink, nod, cock, jaw: open } = postureOf(mood, m.time + m.rhythm, rig.form);
  held.copy(hip.quaternion).multiply(spine.quaternion).multiply(head.quaternion);
  // The head turns first and farthest, and takes the ribs along a little.
  const far = clamp(mood.look, -1.15, 1.15);
  spine.rotation.x += lean;
  spine.rotation.y += .26 * far;
  hip.position.y -= sink;
  hip.position.z += (mood.act && rig.form === ramFolk ? .30 - .28 * horns(mood.act, mood.t) : .30) * max(0, -lean) - .12 * max(0, lean);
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
  if (act === "taunt") {
    // One hand smacks its behind, and then both are thrown wide.
    if (t < .58) { const hits = slaps(age); out.set(near ? .44 - .30 * hits : .34, near ? -.66 : -.52, near ? -.52 + .12 * hits : .50); return spell(t / .58, .2, .8); }
    out.set(.74, .16 + .10 * sin(15 * age + i), .30); return smooth(t, .60, .74) * (1 - smooth(t, .88, 1));
  }
  if (act === "clap") { const open = Math.abs(sin(2 * PI * 2.2 * age)); out.set(-.20 + .56 * open, .06, .62 - .12 * open); return spell(t, .14, .84); }
  if (act === "tantrum") { const beat = sin(2 * PI * 2.4 * age + i * PI); out.set(.42, .22 + .62 * beat, .46 - .30 * beat); return spell(t, .12, .88); }
  if (act === "scamper") { const beat = sin(2 * PI * (phase + i * .5)); out.set(.46, .52 + .26 * beat, .10); return .9 * spell(t, .12, .82); }
  // It holds its poor head.
  if (act === "daze") { out.set(-.16, .30, .34); return smooth(t, .12, .32) * (1 - smooth(t, .74, .96)); }
  if (act === "stumble") { out.set(.06, -.72, .22); return .8 * spell(t, .24, .74); }
  if (act === "charge" || act === "skid") { out.set(.40, -.62, -.52); return .8 * (act === "charge" ? smooth(age, 0, .2) : 1 - smooth(t, .1, .7)); }
  if (act === "shove" && near) { const swing = smooth(t, .26, .50); out.set(-.50 + 1.28 * swing, .06 - .10 * swing, .62 - .24 * swing); return spell(t, .22, .72); }
  if (act === "bellow") { const falls = smooth(t, .59, .75); out.set(.78 - .42 * falls, .10 - .80 * falls, .22 + .20 * falls); return smooth(t, .08, .34) * (1 - smooth(t, .78, 1)); }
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
export function moodTail({ form }: BeastRig, { time, rhythm }: BeastMoment, { act, t, age, stalk, fear }: Mood, along: number) {
  if (form === crocForm || form === bullForm) { carried.pitch = carried.yaw = 0; return carried; }
  let pitch = form === wolfFolk ? -.30 * stalk : .55 * fear, yaw = .16 * stalk * along * sin(2.4 * time + rhythm);
  if (act === "howl" || act === "glare") pitch -= .55 * spell(t, .3, .8);
  else if (act === "cackle") { pitch -= .95 * spell(t, .2, .8); yaw += .30 * along * laugh(age) * spell(t, .2, .8); }
  else if (act === "taunt" || act === "clap") { pitch -= .80 * spell(t, .2, .8); yaw += .34 * along * sin(11 * age) * spell(t, .2, .8); }
  else if (act === "tantrum") { pitch -= .6 * spell(t, .2, .8); yaw += .5 * along * sin(24 * age) * spell(t, .2, .8); }
  else if (act === "bolt" || act === "cringe" || act === "shy") pitch += .60 * spell(t, .12, .85);
  carried.pitch = pitch; carried.yaw = yaw;
  return carried;
}
