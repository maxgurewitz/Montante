import { MathUtils, Euler, Quaternion, Vector3 } from "three";
import type { BeastMemory, BeastRig } from "./beastPose";
import { bestiary } from "./bestiary";
import { bendOf, bodyDials, sinceLast, swingTo } from "./bodyWeight";
import { groundY } from "./world";

// How the crocodile with a person's body goes about. It walks on two legs with
// its tail out behind. Its pelvis lies in one line with the tail, level. In front
// of that its back curves gently up, and at the breastbone over and down again, so
// from the tail to the skull it is one long S lying on its side. It moves as if
// the air were water: one wave after another runs from its skull through every
// link of its back and out through the tail, whether it walks or stands.
//
//   bite    the whole body bends to one side, with the shoulders drawn back and
//           the hips out over one foot. Then hips, back, shoulders, neck and
//           skull come across one after the other, and it worries what it caught
//   slap    the shoulders go first and wind the back up against the hips. The
//           hips follow, a foot at a time, and the tail comes round behind them
//           link by link, until it is bent into a C with its eyes still on you
//   slam    it rears up to its full height and falls on its prey, jaws first. A
//           miss or a hit, its snout stays in the ground for a while
//   coil    the S closes as far as it goes, low over the ground, and it springs
//           out of it at full length, rolling
//
// A blow is drawn as the posture at the end of its windup and at the end of its
// stroke: where each part of the body points, how it leans and how it rolls. The
// parts are heavy, and each gets there on a spring of its own, later the further
// the blow has to travel, and swings a little past. The tail has its springs in
// beastPose.ts.
const { clamp, smoothstep, smootherstep: smooth } = MathUtils, { sin, cos, exp, PI } = Math;
export const crocSnout = -.70;
// How far each part leans from upright: the pelvis, three links of the back, the
// chest, two of the neck. At -1.57 it lies level and points forwards.
type Leans = readonly number[];
const usual: Leans = [-1.45, -1.32, -1.04, -.76, -.88, -1.22, -1.34];
// The skull is level at nought.
interface Posture { lean: Leans; yaw: Leans; roll: Leans; head: number }
interface Stroke { wound: Posture; struck: Posture; tail: readonly [number, number] }
// Turned and rolled to the side the blow comes from. The skull comes last.
const strokes: Record<"bite" | "slam" | "coil", Stroke> = {
  bite: {
    wound: { lean: [-1.38, -1.06, -.54, -.18, -.62, -1.42, -1.38], head: .22, yaw: [-.36, -.20, .06, .36, .62, .60, .40, .12], roll: [-.08, -.12, -.18, -.26, -.32, -.26, -.18, -.24] },
    struck: { lean: [-1.50, -1.55, -1.58, -1.54, -1.44, -1.40, -1.46], head: -.18, yaw: [.34, .24, .08, -.14, -.34, -.40, -.38, -.34], roll: [.10, .14, .20, .28, .34, .32, .30, .42] },
    tail: [-.13, .095],
  },
  slam: {
    wound: { lean: [-.86, -.58, -.28, -.08, -.04, -.22, -.55], head: -.54, yaw: [-.14, -.08, .02, .14, .26, .20, .10, .02], roll: [0, -.04, -.08, -.10, -.12, -.08, -.04, -.06] },
    struck: { lean: [-1.26, -1.42, -1.64, -1.86, -2.00, -1.92, -1.76], head: -1.12, yaw: [.10, .07, .02, -.04, -.08, -.06, -.03, 0], roll: [0, .03, .06, .08, .10, .08, .04, 0] },
    tail: [-.05, .04],
  },
  coil: {
    wound: { lean: [-1.50, -.92, -.14, .12, -.95, -1.75, -1.32], head: .10, yaw: [-.42, -.06, .38, .62, .44, .10, -.14, 0], roll: [-.06, -.10, -.18, -.26, -.24, -.14, -.06, -.10] },
    struck: { lean: [-1.40, -1.42, -1.46, -1.50, -1.52, -1.50, -1.50], head: -.20, yaw: [.10, .06, .02, -.02, -.05, -.05, -.03, 0], roll: [.06, .14, .24, .36, .48, .54, .58, .62] },
    tail: [-.17, .02],
  },
};
// How the back lies while the tail comes round, and how much of the turn each
// part takes: all of it at the hips, and nothing at the skull.
const round: Leans = [-1.46, -1.40, -1.18, -.98, -1.02, -1.16, -1.24], turns: Leans = [1, .93, .81, .66, .48, .28, .13, .02];
// Which way each link goes as the S gives under a step.
const gives: Leans = [.8, .7, -.8, -.9, -.4, .6], shaken: Leans = [.05, .02, -.05, -.10, -.14, .10, .24, .34];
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
const tip = new Vector3(), held = new Quaternion(), level = new Quaternion(), loose = new Quaternion(), angles = new Euler(), aside = new Vector3(1, 0, 0), along = new Vector3(0, 1, 0), ahead = new Vector3(0, 0, -1);
export interface CrocMoment extends Pick<BeastMemory, "stride" | "e"> { time: number; last: number; rhythm: number; beat: number; gait: number; a: number; side: number; heavy: boolean; coils: boolean }

// How far a part has closed for the blow, and how far opened into it.
function blow(a: number, link: number, heavy: boolean) {
  const late = .011 * link, end = heavy ? .72 : .53;
  return {
    wind: smooth(a, .010 * link, .27 + late) * (1 - smooth(a, .345 + late, .425 + late)),
    strike: smooth(a, .345 + late, .435 + late) * (1 - smooth(a, end + 1.6 * late, end + .20 + 1.6 * late)),
  };
}
// How far the hips have turned for a slap of the tail: first away, then round.
// The shoulders are ahead of them, and the tail behind.
const slapFrom = .53, away = .55, about = 1.50;
const slapTurn = (a: number, late: number) => away * smooth(a, slapFrom + late, .64 + late) - (away + about) * smooth(a, .64 + late, .785 + late) + about * smooth(a, .87 + .5 * late, 1 + .5 * late);
const slaps = ({ a, heavy }: CrocMoment) => a > .45 && !heavy;
// How little of its swimming is left while it strikes.
const calm = (m: CrocMoment) => 1 - .75 * smoothstep(m.a, 0, .12) * (1 - smoothstep(m.a, .88, 1)) - (m.heavy ? 0 : .2 * smoothstep(m.a, .5, .6) * (1 - smoothstep(m.a, .88, 1)));

// Where a link of the tail points, seen from the way the whole animal faces, how
// far it is lifted, and how quickly it follows.
export function crocTail(m: CrocMoment, i: number) {
  const { a, side, heavy, coils } = m, stroke = strokes[coils ? "coil" : heavy ? "slam" : "bite"], j = i + 1, at = blow(a, j, heavy), [wound, struck] = stroke.tail;
  let yaw = crocWave(m.time, m.rhythm, m.beat, m.gait, j) * calm(m) + side * ((stroke.wound.yaw[0] + wound * j) * at.wind + (stroke.struck.yaw[0] + struck * j) * at.strike), quick = Math.max(at.wind * .4, at.strike);
  // It comes up as the front goes down, and beats the ground after it.
  let lift = heavy && !coils ? .62 * at.strike * (1 - smooth(a, .47, .54)) - .25 * at.wind : .16 * at.strike;
  if (slaps(m)) {
    const turn = slapTurn(a, .006 + .011 * j);
    yaw += side * turn * (1 + (turn < 0 ? .125 : .16) * j);
    quick = Math.max(quick, smooth(a, .52, .62) * (1 - smooth(a, .90, 1)));
    lift += (.30 + .012 * j) * smooth(a, .58, .66) * (1 - smooth(a, .84, .95));
  }
  return { yaw, lift, quick };
}
// Where its feet go meanwhile. The hips turn over feet that stand, until one
// after the other comes round after them, the outer one first. So they come back.
export function crocPivot({ a, side }: CrocMoment, i: number) {
  const leads = (i ? 1 : -1) === side, step = (from: number, to: number) => clamp((a - from) / (to - from), 0, 1), hop = (u: number) => 4 * u * (1 - u);
  const wide = step(leads ? .55 : .57, leads ? .62 : .64), out = step(leads ? .645 : .715, leads ? .715 : .79), home = step(leads ? .93 : .86, leads ? .995 : .925);
  return { angle: -side * 1.28 * (smooth(out, 0, 1) - smooth(home, 0, 1)), share: smooth(wide, 0, 1), lift: .5 * hop(wide) + hop(out) + hop(home) };
}

const parts = 8, chest = 4;
export function poseCrocTrunk(rig: BeastRig, m: CrocMoment) {
  const { time, rhythm, beat, gait, a, side, heavy: strong, coils, e } = m, { hip, head, root } = rig, links = [hip, ...rig.back, rig.spine, ...rig.throat], jaw = rig.jaw, heavy = strong && !coils;
  const dt = sinceLast(m), bend = bendOf(m, root.rotation.y, dt), first = e * bodyDials, { wound, struck } = strokes[coils ? "coil" : heavy ? "slam" : "bite"];
  const breath = sin(time * 1.9 + rhythm), busy = smoothstep(a, 0, .12) * (1 - smoothstep(a, .86, 1)), { wind, strike } = blow(a, 0, strong), last = blow(a, parts - 1, strong), still = calm(m);
  // It pulls at the ground until the snout comes free.
  const stuck = heavy ? smooth(a, .50, .53) * (1 - smooth(a, .74, .80)) : 0, tug = stuck * sin(a * 95) * smoothstep(a, .55, .60);
  // What it has between its teeth it shakes.
  const worry = strong ? 0 : smooth(a, .435, .455) * (1 - smooth(a, .515, .56));
  const slap = slaps(m), load = slap ? smooth(a, slapFrom, .62) * (1 - smooth(a, .64, .72)) : 0, sweep = slap ? smooth(a, .64, .73) * (1 - smooth(a, .86, 1)) : 0;
  const rate = 17 + 27 * Math.max(.35 * wind, strike, .8 * last.strike, .4 * load, .8 * sweep);
  // The weight goes over whichever foot stands, and sinks onto it.
  const over = beat - 1.9, sink = cos(2 * over) * gait;
  const place = [
    -.060 * cos(over) * gait + (heavy ? 0 : side * (.10 * wind - .08 * strike)) + side * (.09 * sweep - .06 * load),
    bestiary[rig.look].hip - .02 - .03 * gait - .026 * sink + .006 * breath + (heavy ? .06 : coils ? -.24 : -.17) * wind - (heavy ? .14 : .05) * strike - .13 * load - .10 * sweep,
    .10 + (heavy ? .12 : coils ? .24 : .18) * wind - (coils ? .26 : .18) * strike - .05 * load + .04 * sweep,
  ];
  hip.position.fromArray(place.map((to, i) => swingTo(m, first + 3 * parts + i, to, rate, .72, dt)));
  let given = .035 * gait * cos(2 * over - .2) + .012 * breath, before = 0;
  held.identity();
  for (let i = 0; i < parts; i++) {
    const at = blow(a, i, strong), k = first + 3 * i, skull = i === parts - 1, mix = (from: number, name: "yaw" | "roll") => from + side * (wound[name][i] * at.wind + struck[name][i] * at.strike);
    // The give of a step arrives higher up a little later. In place it breathes with all of it.
    if (i && !skull) given += gives[i - 1] * (.070 * gait * cos(2 * over - .55 * (i - 1) - .3) + .034 * (1 - gait) * sin(time * 1.25 + rhythm - .5 * (i - 1))) * (1 - .7 * busy) + .02 * tug;
    // Wherever the back goes, the skull stays level and keeps its eyes on you. Now
    // and then it cocks to one side.
    const cock = Math.tanh(2.4 * sin(.71 * time + 2 * rhythm) + 1.6 * sin(.43 * time + rhythm)) * (1 - .7 * gait) * (1 - busy);
    const rest = skull ? -.10 : usual[i], lean = skull ? rest + (wound.head - rest) * at.wind + (struck.head - rest) * at.strike + .045 * gait * cos(2 * over - 2.6) + .10 * load
      : rest + (wound.lean[i] - rest) * at.wind + (struck.lean[i] - rest) * at.strike + (closing(i) - rest) * .8 * load + (round[i] - rest) * sweep + given;
    const turn = slap ? side * turns[i] * slapTurn(a, -.007 * i) : 0;
    const yaw = mix(skull ? 0 : crocWave(time, rhythm, beat, gait, -i) * still + bend * (.32 * i - .5) * (1 - .8 * busy), "yaw") + turn + worry * shaken[i] * sin(74 * (a - .435) - .5 * (i - 7)) + .05 * tug * (i / parts);
    const roll = mix(skull ? -.20 * cock : .075 * cos(over + .35 - .3 * i) * gait * (1 - busy), "roll") + side * (.30 * sweep - .20 * load) * sin(PI * (i + 1) / (parts + 1)) + .6 * worry * shaken[i] * cos(74 * (a - .435));
    const omega = rate * (1 + .05 * i), zeta = .74 - .022 * i;
    const p = swingTo(m, k, lean, omega, zeta, dt);
    // About the upright, over, and round its own length.
    level.setFromEuler(angles.set(p, swingTo(m, k + 1, yaw, omega, zeta, dt), 0, "YXZ")).multiply(loose.setFromAxisAngle(skull ? ahead : along, swingTo(m, k + 2, roll, omega, zeta, dt)));
    if (!skull) { (i ? links[i].quaternion.copy(held.invert().multiply(level)) : hip.quaternion.copy(level)); held.copy(level); before = p; continue; }
    head.quaternion.copy(held.invert().multiply(level));
    // But a neck only turns so far.
    loose.setFromAxisAngle(aside, clamp(p - before, -1.1, 1.5));
    const far = head.quaternion.angleTo(loose);
    head.quaternion.slerp(loose, far > .85 ? 1 - .85 / far : 0);
  }
  jaw.rotation.x = -(.13 + .035 * breath + .07 * gait + .05 * sink + .62 * last.wind + .34 * strike * (1 - smooth(a, .465, .505)) - .10 * smooth(a, .465, .505) * last.strike + .30 * load + .16 * sweep);
  if (heavy && strike > 0) {
    // The snout goes into the ground, and no deeper.
    for (let k = 0; k < 5; k++) {
      root.updateMatrixWorld();
      const off = root.worldToLocal(head.localToWorld(tip.set(0, .09, crocSnout))).y - (groundY - .05);
      for (const link of rig.back) link.rotation.x -= clamp(off * .19, -.25, .25) * last.strike;
    }
  }
  return m.stride.body.at[first + 3 * chest];
}
// Halfway into the crouch it bites from.
const closing = (i: number) => (usual[i] + strokes.bite.wound.lean[i]) / 2;

// Its arms are weak and dangle from the bent back. They swing against the legs,
// and whichever way the shoulders are flung, the hands trail behind. The shoulder
// itself slides over the ribs, forward with the blow.
export function poseCrocArms(rig: BeastRig, m: CrocMoment, lean: number) {
  const { time, rhythm, beat, gait, a, side, heavy: strong, coils, e, stride: { body } } = m, { wind, strike } = blow(a, chest, strong), heavy = strong && !coils, k = e * bodyDials + 3 * chest;
  const flung = Math.tanh(.13 * body.speed[k + 1]), rolled = Math.tanh(.10 * body.speed[k + 2]), dropped = Math.tanh(.09 * body.speed[k]);
  for (const i of [0, 1]) {
    const sign = i ? 1 : -1, phase = beat + (i ? 0 : PI), drift = .06 * sin(time * 1.9 + rhythm - 2.4 + i), step = -cos(phase - .5) * gait, late = -cos(phase - 1.5) * gait, near = sign === side ? 1 : 0;
    const { x, y, z } = rig.arms[i].shape.at;
    rig.arms[i].position.set(x, y + (near ? .045 : -.02) * strike - .03 * wind + .012 * step, z + .035 * wind * (near ? 1 : -.4) - .05 * strike * (near ? 1 : .3) - .012 * step);
    rig.arms[i].rotation.set(-lean * .88 + .06 + .26 * step + drift + (heavy ? .30 : -.25 * near) * wind - (heavy ? -.35 : .55) * strike - .5 * dropped, sign * .12 + .25 * rolled,
      sign * (.13 + (heavy ? 1.15 : .60) * wind + .24 * strike + .55 * Math.abs(flung)) - .55 * flung);
    rig.forearms[i].rotation.set(.62 + .24 * late + drift + (heavy ? .45 : .30) * wind - .34 * strike - .30 * Math.abs(flung) - .35 * dropped, 0, -sign * .14 - .40 * flung);
  }
}
