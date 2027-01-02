import { CatmullRomCurve3, MathUtils, Quaternion, Vector3 } from "three";
import { leftBladeGuard } from "./swingRedirect";
import { type Columns, flag, int, maybe, maybeName, missing, name, num, sign, vec2, vec3 } from "./rules/columns";
import { Joint } from "./skeleton";

const up = new Vector3(0, 1, 0);
const tau = 2 * Math.PI;
const shortest = (a: number) => Math.atan2(Math.sin(a), Math.cos(a));
// Either edge can lead. Choose the one nearest the current grip orientation.
const edgeTurn = (angle: number) => .5 * shortest(2 * angle);

// What he does out of a kill (src/rules/flow.ts). All but the last two are cuts.
export const flows = ["carryOn", "rollOver", "rebound", "walkThrough", "turnOut", "stride", "windOut", "shoulder", "salute"] as const;
export type FlowMove = typeof flows[number];
// What the keeper's gifts make of a strike (src/rules/relics.ts).
const relics = ["slide", "brace"] as const;
type Relic = typeof relics[number];
type Attack = "rising" | "falling" | "spinning" | "highCross" | "lowCross" | "risingDrive" | "fallingDrive" | "highYield" | "lowYield" | "stab" | "overhead" | "about" | "pommel" | Relic | FlowMove;
// What a strike has to answer (src/rules/situation.ts). A plain moment gets the
// cuts he always had. Where there are two, they are for a high target and a low one.
export const situations = ["plain", "open", "far", "yielding", "across", "beside", "raised", "near", "lone", "tight", "running", "charged"] as const;
export type Situation = typeof situations[number];
const answers = {
  open: ["highCross", "lowCross"], across: ["highCross", "lowCross"], far: ["risingDrive", "fallingDrive"],
  yielding: ["highYield", "lowYield"], beside: ["highYield", "lowYield"], raised: ["rising", "rising"],
  lone: ["stab", "stab"], near: ["overhead", "overhead"], tight: ["pommel", "pommel"],
  running: ["slide", "slide"], charged: ["brace", "brace"],
} as const;
const risingFrom = MathUtils.degToRad(35);
const spinningFrom = MathUtils.degToRad(125);

// Measure in the ground plane after camera projection. The hand carrying
// the blade selects the mirrored pose, never the kind of attack.
export function directionalAttack(facing: number, heading: number): Attack {
  const angle = Math.abs(shortest(heading - facing));
  if (angle >= spinningFrom - 1e-9) return "spinning";
  return angle >= risingFrom - 1e-9 ? "rising" : "falling";
}

// Palm midpoints in rib-cage space. The hands keep their order on the grip
// when crossing the body, so the two sides need different elbow clearance.
const rightCatch = new Vector3(.09, .20, -.35);
const leftCatch = new Vector3(-.14, .25, -.32);
const rising = {
  yaw: [0, 2.49, 2.62, 1.75, .52, -.82, -1.39, -1.69],
  pitch: [0, .64, -.52, -.76, -.34, .51, .64, .49],
};
const falling = {
  yaw: [0, 2.46, 2.67, 1.88, .74, -.47, -1.39, -1.92],
  pitch: [0, .54, .82, .96, .66, -.13, -.27, .33],
};

// A spin carries the blade at belt height. The body supplies the orbit
// while the hands unfold out of the windup and close on the other side.
const spinning = {
  yaw: [0, 1.94, 1.16, .60, .04, -.62, -1.22, -1.76],
  pitch: [0, .37, .025, -.06, -.065, -.03, .04, .28],
};
// Fold into a high wheel over the opening step. The point trails outside
// the shoulder until the boot catches, then drops across the new facing.
const stepThrough = {
  yaw: [0, 2.32, 2.65, 1.97, .52, -.59, -1.29, -1.74],
  pitch: [0, .69, .49, .39, .26, -.10, -.20, .16],
};
// Figueiredo's composed rule taken apart (tools/studies/composed-rule-1.json).
// Crossing over: the sword goes once round above the head and comes down on
// the far side, in one direction throughout.
const highCross = {
  yaw: [0, 1.02, -.58, -2.45, 1.70, -.55, -1.36, -1.80],
  pitch: [0, .62, .60, .58, .46, -.06, -.16, .28],
};
const lowCross = {
  yaw: [0, 1.02, -.58, -2.45, 1.70, -.55, -1.36, -1.80],
  pitch: [0, .62, .64, .62, .36, -.14, .06, .38],
};
// The step that drives a rising wheel forwards, and its falling partner.
const risingDrive = {
  yaw: [0, 2.55, 2.75, 1.95, .62, -.90, -1.55, -1.85],
  pitch: [0, .42, -.40, -.58, -.28, .42, .62, .50],
};
const fallingDrive = {
  yaw: [0, 2.55, 2.80, 2.05, .80, -.62, -1.50, -1.92],
  pitch: [0, .70, .92, .88, .62, -.10, -.24, .30],
};
// Stepping back behind a wide cut at the full length of the arms.
const highYield = {
  yaw: [0, 2.40, 2.45, 1.80, .72, -.70, -1.55, -1.92],
  pitch: [0, .42, .30, .18, .10, .06, .12, .34],
};
const lowYield = {
  yaw: [0, 2.40, 2.45, 1.88, .84, -.82, -1.60, -1.92],
  pitch: [0, .36, .05, -.25, -.30, -.16, .10, .34],
};
// The two straight ones have studies of their own. The stab
// (tools/studies/thrust-and-lunge.json) brings the point to the front beside
// the hip. The arms go out first, and the lunge follows.
const stab = {
  yaw: [0, 1.30, .24, -.07, 0, 0, -.12, -1.20],
  pitch: [0, .62, .20, .14, .17, .16, .22, .38],
};
// The overhead cut (tools/studies/overhead-lunge.json) goes up behind the
// shoulder and over the crown. Its pitch is counted from behind: half a turn
// is straight ahead, and more than that is on the way to the ground.
const overheadCut = {
  yaw: [0, 2.72, 2.94, 3.04, Math.PI, Math.PI, 2.74, 1.90],
  pitch: [0, .84, .55, .45, 2.30, 3.40, 3.56, 3.20],
};
// For somebody right up against him, where a blade this long is no use. Both hands
// go up over the crown with the blade hanging down behind him, and bring the butt
// of the pommel down on the skull like a hammer. The blade stands up from it at
// that moment. Its pitch is counted from behind, as above.
const pommelHammer = {
  yaw: [0, 2.72, 2.94, 3.04, 3.04, 3.04, 2.86, 2.10],
  pitch: [0, .92, -.28, .05, 1.02, 1.0, 1.75, 2.60],
};
// Low behind him on the way down. It comes across in front as he gets to their
// legs, and trails behind him on that side while he turns.
const slidingCut = {
  yaw: [0, 1.75, 1.85, 1.45, .25, -1.20, -1.85, -2.05],
  pitch: [0, .34, .05, -.10, -.16, -.14, .04, .36],
};
// Up from one knee with somebody on the blade, over the shoulder on the far side and
// down into the guard there. Until then it lies where the pose puts it
// (src/swordsmanPose.ts).
const heave = {
  yaw: [0, 1.20, .50, .10, .04, -.34, -1.30, -1.84],
  pitch: [0, .36, .22, .30, .42, 1.06, 1.00, .58],
};
// What follows a kill. Written like the cuts, for one that goes from his right to
// his left. The sword has just come round, and what it has left goes into the next.
const flowing = {
  // The last cut once more: on round behind him, over the shoulder and through
  // the front again, the same way. So it starts on the left.
  carryOn: { yaw: [0, -2.62, 2.75, 1.90, .78, -.55, -1.38, -1.82], pitch: [0, .62, .66, .48, .20, -.08, -.14, .30] },
  // Up over the crown and down across the front. Its pitch is counted from
  // behind, as in the cut from overhead.
  rollOver: { yaw: [0, 2.55, 2.66, 2.74, 2.84, 2.74, 2.35, 1.72], pitch: [0, 1.00, 1.20, 1.52, 2.35, 3.36, 3.50, 3.18] },
  // Down past the hip, and up through the next one.
  rebound: { yaw: [0, 2.35, 2.45, 1.75, .55, -.80, -1.48, -1.82], pitch: [0, -.05, -.58, -.66, -.30, .46, .70, .52] },
  // Drawn right back to the hip, and out again with the next step.
  walkThrough: { yaw: [0, 1.35, .30, -.05, 0, 0, -.12, -1.20], pitch: [0, .45, .05, .06, .14, .15, .22, .38] },
  // It trails behind the turn, and comes round after him.
  turnOut: { yaw: [0, 2.25, 2.42, 2.35, 1.55, -.30, -1.30, -1.80], pitch: [0, .42, .08, -.06, -.04, .02, .10, .36] },
  // Carried low behind him through the long step.
  stride: { yaw: [0, 2.35, 2.58, 2.45, 1.35, -.60, -1.48, -1.85], pitch: [0, .45, .04, -.14, -.14, 0, .18, .36] },
  // Round once more at the height of the belt, through all of them.
  windOut: { yaw: [0, -2.62, 2.75, 1.95, .85, -.60, -1.45, -1.85], pitch: [0, .60, .64, .38, .04, -.02, .04, .34] },
  // Wide round the front and up on the shoulder.
  shoulder: { yaw: [0, 1.75, .65, -.75, -2.05, -2.86, -2.92, -2.50], pitch: [0, .42, .04, .02, .30, .44, .44, .45] },
  // Once round above him, then the blood off the blade, and there he stands.
  salute: { yaw: [0, 1.10, -.50, -2.40, 1.55, -.35, -.62, -1.20], pitch: [0, .66, .62, .58, .34, -.42, .62, .80] },
};
// These two go the same way as the cut before them. The sword is on the side that
// the last one ended on, and doesn't turn round there.
export const goesOn = (attack: Attack | undefined) => attack === "carryOn" || attack === "windOut";
// Round to someone behind on two steps, as in the spin. The turn is over sooner.
// The sword stays close to him on the way, held high, and comes straight down as
// he arrives. Only a crowd gets a sword that goes round.
const profiles = { ...flowing, slide: slidingCut, brace: heave, pommel: pommelHammer, about: overheadCut, stab, overhead: overheadCut, rising, falling, spinning, highCross, lowCross, risingDrive, fallingDrive, highYield, lowYield };

// All paths arrive at each guard with the same tangent. A late input can
// choose either return without changing the end of the current animation.
const rightTangent = new Vector3(0, .45, -.01);
const leftTangent = new Vector3(-.02, .23, 0);
function handPath(right: boolean, keys: Vector3[], on = false) {
  const first = right !== on ? rightCatch : leftCatch, last = right ? leftCatch : rightCatch;
  const before = keys[0].clone().sub(right !== on ? rightTangent : leftTangent);
  const after = keys[keys.length-1].clone().add(right ? leftTangent : rightTangent);
  return new CatmullRomCurve3([before, first, ...keys, last, after], false, "catmullrom", .43);
}
// The right palm stays next to the guard on both passes. In the crossed
// grip the pommel has to rise nearer the centreline to keep that elbow bent.
const passingRight = handPath(true, [
  new Vector3(.16,.37,-.31), new Vector3(.10,.67,-.24),
  new Vector3(.055,.855,-.29), new Vector3(.065,.60,-.43),
  new Vector3(.045,.265,-.455), new Vector3(-.03,.155,-.31),
  new Vector3(-.12,.20,-.26),
]);
const passingLeft = handPath(false, [
  new Vector3(-.105,.415,-.285), new Vector3(-.01,.67,-.265),
  new Vector3(.045,.825,-.245), new Vector3(.05,.60,-.38),
  new Vector3(.04,.265,-.455), new Vector3(.135,.12,-.30),
  new Vector3(.18,.13,-.28),
]);
// A stroke of the rule from either side, written for the right one.
type Path = [number, number, number][];
const composed = {
  highCross: { normal: [-.45, 1, .10], palms: [[.12,.62,-.36], [.03,.90,-.26], [-.02,.96,-.18], [.14,.74,-.32], [.01,.38,-.56], [-.13,.16,-.40], [-.17,.14,-.31]] },
  lowCross: { normal: [.20, 1, -.24], palms: [[.12,.62,-.36], [.03,.90,-.26], [-.02,.96,-.18], [.19,.62,-.38], [.02,.20,-.57], [-.13,.16,-.42], [-.17,.15,-.31]] },
  risingDrive: { normal: [.75, 1, -.04], palms: [[.20,.50,-.27], [.20,.66,-.24], [.16,.44,-.34], [.04,.34,-.60], [-.06,.36,-.62], [-.14,.26,-.44], [-.17,.17,-.32]] },
  fallingDrive: { normal: [-.80, 1, 0], palms: [[.19,.52,-.28], [.16,.84,-.24], [.10,.88,-.32], [.02,.60,-.58], [-.07,.28,-.60], [-.15,.13,-.42], [-.18,.14,-.31]] },
  highYield: { normal: [-.10, 1, .08], palms: [[.20,.36,-.32], [.23,.36,-.36], [.16,.38,-.50], [.03,.40,-.62], [-.10,.36,-.56], [-.20,.24,-.41], [-.19,.16,-.33]] },
  lowYield: { normal: [.22, 1, -.28], palms: [[.20,.34,-.32], [.23,.26,-.36], [.16,.20,-.50], [.03,.17,-.60], [-.10,.20,-.55], [-.20,.20,-.41], [-.19,.16,-.33]] },
  stab: { normal: [0, 1, 0], palms: [[.26,.20,-.27], [.29,.13,-.17], [.25,.15,-.17], [.12,.38,-.62], [.15,.40,-.66], [.06,.30,-.52], [-.15,.17,-.35]] },
  pommel: { normal: [1, 0, 0], palms: [[.12,.62,-.32], [.07,.96,-.22], [.05,1.06,-.16], [.04,1.18,-.58], [.04,1.18,-.56], [0,.98,-.50], [-.10,.40,-.42]] },
  slide: { normal: [0, 1, -.10], palms: [[.21,.24,-.33], [.25,.12,-.36], [.24,.06,-.42], [.10,.06,-.56], [-.12,.10,-.56], [-.22,.16,-.44], [-.18,.18,-.33]] },
  brace: { normal: [1, 0, 0], palms: [[.22,.10,-.30], [.22,.06,-.30], [.22,.06,-.30], [.20,.10,-.34], [.04,.72,-.44], [-.06,.86,-.24], [-.17,.34,-.33]] },
  overhead: { normal: [1, 0, 0], palms: [[.13,.60,-.30], [.06,.94,-.19], [.02,1.0,-.20], [0,.74,-.52], [0,.27,-.60], [-.09,.14,-.45], [-.17,.15,-.32]] },
  carryOn: { normal: [-.45, 1, .10], palms: [[-.12,.60,-.36], [-.02,.92,-.26], [.08,.96,-.20], [.15,.74,-.32], [.01,.38,-.58], [-.13,.16,-.42], [-.17,.14,-.31]] },
  rollOver: { normal: [1, .25, .10], palms: [[.14,.60,-.32], [.08,.94,-.21], [.03,1.0,-.20], [.02,.76,-.50], [-.05,.30,-.60], [-.14,.14,-.44], [-.18,.14,-.32]] },
  rebound: { normal: [.75, 1, -.04], palms: [[.21,.24,-.32], [.22,.10,-.34], [.18,.10,-.46], [.05,.28,-.60], [-.06,.46,-.60], [-.15,.32,-.44], [-.17,.18,-.32]] },
  walkThrough: { normal: [0, 1, 0], palms: [[.26,.16,-.27], [.29,.08,-.15], [.26,.09,-.15], [.12,.34,-.62], [.15,.40,-.66], [.06,.30,-.52], [-.15,.17,-.35]] },
  turnOut: { normal: [0, 1, -.10], palms: [[.20,.24,-.33], [.24,.14,-.38], [.24,.12,-.42], [.17,.16,-.52], [0,.26,-.62], [-.14,.22,-.46], [-.17,.17,-.34]] },
  stride: { normal: [.10, 1, -.10], palms: [[.21,.20,-.32], [.23,.09,-.33], [.23,.08,-.36], [.14,.14,-.52], [-.04,.26,-.62], [-.15,.22,-.46], [-.17,.17,-.33]] },
  windOut: { normal: [-.10, 1, .05], palms: [[-.12,.60,-.36], [-.02,.92,-.26], [.08,.94,-.22], [.17,.60,-.38], [.03,.32,-.62], [-.14,.26,-.50], [-.18,.18,-.35]] },
  shoulder: { normal: [-.10, 1, 0], palms: [[.18,.24,-.38], [.07,.24,-.56], [-.06,.26,-.58], [.02,.36,-.52], [.22,.49,-.40], [.22,.49,-.40], [-.03,.34,-.41]] },
  salute: { normal: [-.30, 1, .10], palms: [[.12,.62,-.36], [.03,.90,-.26], [-.02,.96,-.20], [.13,.72,-.34], [0,.26,-.56], [-.06,.30,-.46], [-.14,.24,-.35]] },
} as const satisfies Partial<Record<Attack, { normal: Path[number]; palms: Path }>>;
function composedFrom(side: number) {
  return Object.fromEntries(Object.entries(composed).map(([name, { normal: [x, y, z], palms }]) => [name, {
    normal: new Vector3(side * x, y, z).normalize(),
    palms: handPath(side > 0, palms.map(([x, y, z]) => new Vector3(side * x, y, z)), goesOn(name as Attack)),
  }])) as Record<keyof typeof composed, { normal: Vector3; palms: CatmullRomCurve3 }>;
}
const fromRight = {
  ...composedFrom(1),
  spinning: {
    normal: up,
    palms: handPath(true, [
      new Vector3(.19, .23, -.32), new Vector3(.23, .14, -.38),
      new Vector3(.14, .16, -.50), new Vector3(.01, .19, -.58),
      new Vector3(-.13, .20, -.51), new Vector3(-.22, .18, -.39),
      new Vector3(-.19, .17, -.34),
    ]),
  },
  rising: {
    normal: new Vector3(.95, 1, -.11).normalize(),
    palms: handPath(true, [
      new Vector3(.19, .57, -.30), new Vector3(.22, .80, -.26),
      new Vector3(.10, .95, -.28), new Vector3(-.02, .65, -.51),
      new Vector3(-.065, .18, -.52), new Vector3(-.13, .135, -.39),
      new Vector3(-.16, .16, -.31),
    ]),
  },
  falling: {
    normal: new Vector3(-.60, 1, .37).normalize(),
    palms: handPath(true, [
      new Vector3(.20, .45, -.28), new Vector3(.18, .77, -.28),
      new Vector3(.09, .88, -.32), new Vector3(.01, .62, -.50),
      new Vector3(-.09, .26, -.49), new Vector3(-.16, .11, -.37),
      new Vector3(-.18, .14, -.31),
    ]),
  },
};
const fromLeft = {
  ...composedFrom(-1),
  spinning: {
    normal: up,
    palms: handPath(false, [
      new Vector3(-.19, .23, -.32), new Vector3(-.23, .14, -.38),
      new Vector3(-.14, .16, -.50), new Vector3(.01, .19, -.58),
      new Vector3(.13, .20, -.51), new Vector3(.22, .18, -.39),
      new Vector3(.19, .17, -.34),
    ]),
  },
  rising: {
    normal: new Vector3(-.95, 1, -.11).normalize(),
    palms: handPath(false, [
      new Vector3(-.17, .54, -.31), new Vector3(-.065, .97, -.22),
      new Vector3(.035, 1.01, -.21), new Vector3(.02, .65, -.48),
      new Vector3(.065, .20, -.52), new Vector3(.16, .13, -.39),
      new Vector3(.17, .14, -.31),
    ]),
  },
  falling: {
    normal: new Vector3(.60, 1, .37).normalize(),
    palms: handPath(false, [
      new Vector3(-.18, .39, -.31), new Vector3(-.16, .74, -.30),
      new Vector3(-.095, .86, -.32), new Vector3(.025, .60, -.52),
      new Vector3(.14, .24, -.49), new Vector3(.21, .11, -.36),
      new Vector3(.19, .12, -.29),
    ]),
  },
};

function sampleArc(keys: typeof rising, channel: "yaw" | "pitch", phase: number, side: number, right: number, left: number, over = false, on = false) {
  const count = keys[channel].length;
  const along = phase * count;
  const index = Math.min(Math.floor(along), count - 1), t = along - index;
  function value(i: number) {
    if (i === 0) return side > 0 !== on ? right : left;
    // Over the crown, the same guard is reached from the other way round.
    if (i === count) return over ? Math.PI - (channel === "yaw" ? -1 : 1) * (side > 0 ? left : right) : side > 0 ? left : right;
    return (channel === "yaw" ? side : 1) * keys[channel][i];
  }
  // Preserve the original angular velocity at both shared catches.
  const rightSlope = channel === "yaw" ? .285 : .155;
  const leftSlope = channel === "yaw" ? -.385 : .025;
  const delta = channel === "yaw" ? shortest : (n: number) => n;
  const p0 = value(index), next = value(index + 1);
  const step = delta(next - p0), p1 = p0 + step;
  const m0 = index === 0 ? (side > 0 !== on ? rightSlope : leftSlope) : .5 * (delta(p0 - value(index - 1)) + step);
  const m1 = index + 1 === count ? (over && channel === "pitch" ? -1 : 1) * (side > 0 ? leftSlope : rightSlope) : .5 * (step + delta(value(index + 2) - next));
  return p0 + t * (m0 + t * (3 * (p1 - p0) - 2 * m0 - m1 + t * (2 * (p0 - p1) + m0 + m1)));
}

// Working room for one hand or blade solve.
const center = new Vector3(), axis = new Vector3(), grip = new Vector3(), travel = new Vector3(), inverse = new Quaternion();

const attacks = ["falling", "rising", "spinning", "highCross", "lowCross", "risingDrive", "fallingDrive", "highYield", "lowYield", "stab", "overhead", "about", "pommel", ...relics, ...flows] as const satisfies readonly Attack[];
// One deliberate attack per crossing. At the outside shoulder the horizontal
// motion turns around, but the blade and hands are already travelling upwards.
export const wheelingStroke = {
  phase: num(), pass: int(), yawRate: num(), facing: num(), target: num(), lowTarget: num(), flank: sign(),
  clock: num(), spinStart: num(), spinBearing: num(), spinWeight: num(),
  attack: name(...attacks), queued: maybeName(...attacks),
  situation: name(...situations), high: flag(),
  // Whether a strike behind him may be the spin. It is settled at the press.
  spins: flag(true),
  // How far a straight strike leans from the aim towards its target, how good
  // that aim was, the bearing of the target and where it stood a tick ago, and how
  // fast it goes round him.
  pull: num(), pullTrust: num(), seen: maybe(), seenAt: vec2(), seenRate: num(),
  inputFacing: num(), inputHeading: num(), inputAge: num(), rate: num(), linkWeight: num(),
  aimLead: num(), aimLeadRate: num(), lastPoseTime: maybe(), lastGrip: vec3(), lastAxis: vec3(), lastEdge: vec3(),
  roll: num(), rearStep: flag(true),
  // How much bigger than usual what follows a kill is, and how much more of the
  // speed waits for the moment of contact. Both from 0 to 1.
  size: num(), snap: num(),
  // Where the pommel has to come down: how high, and how far in front of him.
  skullHeight: num(1.5), skullAway: num(.8),
  // How high the chest is that runs onto the point.
  chestHeight: num(1.1),
  // Which way he slides, and how fast that strike goes: it keeps time with him, or
  // with whoever runs onto the blade.
  slideYaw: num(), slideRate: num(1),
};
export type WheelingStroke = Columns<typeof wheelingStroke>;

// The player's aim is the target. The pull is kept apart from it, so that a
// drag or another press still steers by the aim alone.
export function wheelAimHeading(wheel: WheelingStroke, e: number) { return wheel.target[e] + wheel.pull[e]; }

// A wide cut takes whoever is near its line, and these three only who is on it.
// So they lean part of the way to the target, and ahead of one that moves. An aim
// that was far off gets less of this, or none. The lean is settled before the
// strike comes down, so whoever turns aside late is still missed.
const strokesPerSecond = .85, aimShare = .6, leadShare = .8, mostPull = MathUtils.degToRad(24), pullRate = 1.6, fastest = 14;
// How far to the side somebody can be for the pommel.
export const pommelAim = MathUtils.degToRad(40);
const pullFades = MathUtils.degToRad(12), pullEnds = MathUtils.degToRad(25);
export function wheelPulls(wheel: WheelingStroke, e: number) { return wheelThrusting(wheel, e) || wheelDownright(wheel, e) || wheelPommel(wheel, e); }
// Settled before the front boot goes out, which then has to stand on the line.
export function wheelPulling(wheel: WheelingStroke, e: number) { return !wheelPulls(wheel, e) || wheel.phase[e] < .28; }
// Where to look for the target: around the aim at first, and then around where
// it was a tick ago, so that he stays with the one he picked.
export function pullSearch(wheel: WheelingStroke, e: number) {
  return missing(wheel.seen[e]) ? { toward: wheel.target[e], within: wheelPommel(wheel, e) ? pommelAim : pullEnds } : { toward: wheel.seen[e]!, within: .2 };
}
export function pullWheel(wheel: WheelingStroke, e: number, from: Vector3, spot: { x: number; z: number } | undefined, dt: number) {
  const bearingOf = (x: number, z: number) => Math.atan2(from.x - x, from.z - z), was = wheel.seenAt.at(e);
  const bearing = spot && bearingOf(spot.x, spot.z);
  let lean = 0;
  if (bearing !== undefined) {
    const off = shortest(bearing - wheel.target[e]);
    if (missing(wheel.seen[e])) wheel.pullTrust[e] = wheelPommel(wheel, e) ? 1 : 1 - MathUtils.smoothstep(Math.abs(off), pullFades, pullEnds);
    // Only what the target does. His own steps move the bearing as well, and
    // another part of a boss may take over from the one before.
    else if (Math.hypot(spot!.x - was.x, spot!.z - was.y) < fastest * dt) wheel.seenRate[e] = MathUtils.damp(wheel.seenRate[e], MathUtils.clamp(shortest(bearing - bearingOf(was.x, was.y)) / dt, -3, 3), 20, dt);
    const left = Math.max(0, wheelContact(wheel, e) - wheel.clock[e]) / strokesPerSecond;
    was.set(spot!.x, spot!.z);
    // There is no time to miss with the pommel, and nowhere else for it to go.
    if (wheelPommel(wheel, e)) lean = MathUtils.clamp(off, -pommelAim, pommelAim);
    else lean = MathUtils.clamp(aimShare * off + leadShare * wheel.seenRate[e] * left, -mostPull, mostPull) * wheel.pullTrust[e]
      // Whoever is right up against him is hit anyway, and passes too quickly.
      * MathUtils.smoothstep(Math.hypot(spot!.x - from.x, spot!.z - from.z), .8, 1.8);
  }
  wheel.seen[e] = bearing ?? NaN;
  const change = MathUtils.damp(wheel.pull[e], lean, 16, dt) - wheel.pull[e], most = (wheelPommel(wheel, e) ? 3 : 1) * pullRate * dt;
  wheel.pull[e] += MathUtils.clamp(change, -most, most);
}
// Follow the target during preparation, then commit through contact
// even if the enemy is killed or steps out of the way.
export function wheelPreparingCut(wheel: WheelingStroke, e: number) { return wheel.phase[e] < .4 && !wheelResting(wheel, e); }
export function aimWheelHeight(wheel: WheelingStroke, e: number, depth: number, dt: number) {
  if (wheelPreparingCut(wheel, e)) wheel.lowTarget[e] = MathUtils.damp(wheel.lowTarget[e], depth, 24, dt);
}
export function wheelLowCut(wheel: WheelingStroke, e: number) {
  if (!wheel.lowTarget[e] || wheelSliding(wheel, e) || wheelBracing(wheel, e)) return 0;
  // A crossing first has to come down from overhead.
  const load = (wheelCrossing(wheel, e) || wheelDownright(wheel, e) || wheelFlowing(wheel, e) ? MathUtils.smootherstep(wheel.phase[e], .44, .56) : MathUtils.smootherstep(wheel.phase[e], .10, .46))
    * (1 - MathUtils.smootherstep(wheel.phase[e], .64, .92));
  // Rising strokes already travel through a low target from below.
  // The low answers were made for one.
  const low = wheel.attack.of(e) === "lowCross" || wheel.attack.of(e) === "lowYield";
  return wheel.lowTarget[e] * load * (wheelRising(wheel, e) ? .16 : low || wheelDownright(wheel, e) ? .4 : wheelThrusting(wheel, e) ? .6 : wheelSpinning(wheel, e) && wheelPassing(wheel, e) ? .72 : 1);
}
export function wheelSpinning(wheel: WheelingStroke, e: number) { return wheel.attack.of(e) === "spinning"; }
export function wheelTurningAbout(wheel: WheelingStroke, e: number) { return wheel.attack.of(e) === "about"; }
// How much deeper than usual each can still go, before the blow and after it,
// where it isn't all the way: the body is committed already, and the hands or
// the boots would come loose.
type Depth = { before: number; after: number };
const deeper: Partial<Record<Attack, Depth>> = { overhead: { before: 1, after: .5 }, about: { before: 0, after: 1 }, lowCross: { before: 1, after: 0 }, pommel: { before: .3, after: 0 }, slide: { before: 0, after: 0 }, brace: { before: 0, after: 0 } };
const allTheWay: Depth = { before: 1, after: 1 };
export const wheelDeeper = (wheel: WheelingStroke, e: number) => deeper[wheel.attack.of(e)] ?? allTheWay;
const isFlow = (attack: Attack | undefined): attack is FlowMove => flows.some(name => name === attack);
const isRest = (attack: Attack | undefined) => attack === "shoulder" || attack === "salute";
export function wheelFlowing(wheel: WheelingStroke, e: number) { return isFlow(wheel.attack.of(e)); }
// Nobody is left nearby. These only carry the sword to where it stays.
export function wheelResting(wheel: WheelingStroke, e: number) { return isRest(wheel.attack.of(e)); }
export function wheelGoesOn(wheel: WheelingStroke, e: number) { return goesOn(wheel.attack.of(e)); }
const wheelOutwards = (wheel: WheelingStroke, e: number) => wheel.attack.of(e) === "turnOut";
// These turn the whole body round, and finish that before anything else.
const goesRound = (attack: Attack | undefined) => attack === "spinning" || attack === "about" || attack === "turnOut" || attack === "slide";
const wheelRound = (wheel: WheelingStroke, e: number) => goesRound(wheel.attack.of(e));
const strokeIn = (attack: Attack) => attack === "about" ? "overhead" : attack;
const strokeOf = (wheel: WheelingStroke, e: number) => strokeIn(wheel.attack.of(e));
export function wheelPassing(wheel: WheelingStroke, e: number) { return wheelTurningAbout(wheel, e) || wheelOutwards(wheel, e) || wheel.rearStep[e] && wheelSpinning(wheel, e); }
export function wheelTurnArc(wheel: WheelingStroke, e: number) { return wheelPassing(wheel, e) ? Math.abs(wheel.spinBearing[e]-wheel.spinStart[e]) : wheelSpinning(wheel, e) ? tau : 0; }
// Where a strike that turns him round leaves him facing.
const wheelTurnsTo = (wheel: WheelingStroke, e: number) => wheelPassing(wheel, e) || wheelSliding(wheel, e) || wheelBracing(wheel, e);
export function wheelStepHeading(wheel: WheelingStroke, e: number) { return wheelPassing(wheel, e) ? wheel.spinBearing[e] : wheel.facing[e]; }
// Mid-pass corrections need a footfall even when the heading change is
// too small to warrant a full spinning step. Ignore the opening windup.
export function wheelAdjustmentArc(wheel: WheelingStroke, e: number) {
  return !wheelRound(wheel, e) && !wheelBracing(wheel, e) && (wheel.pass[e] > 0 || wheel.phase[e] > .18)
    ? Math.abs(wheelAimHeading(wheel, e) - wheel.facing[e]) : 0;
}
export function wheelRising(wheel: WheelingStroke, e: number) { return wheel.attack.of(e) === "rising" || wheel.attack.of(e) === "risingDrive" || wheel.attack.of(e) === "rebound"; }
export function wheelCrossing(wheel: WheelingStroke, e: number) { return wheel.attack.of(e) === "highCross" || wheel.attack.of(e) === "lowCross"; }
export function wheelDriving(wheel: WheelingStroke, e: number) { return wheel.attack.of(e) === "risingDrive" || wheel.attack.of(e) === "fallingDrive" || wheel.attack.of(e) === "stride"; }
export function wheelThrusting(wheel: WheelingStroke, e: number) { return wheel.attack.of(e) === "stab" || wheel.attack.of(e) === "walkThrough"; }
export function wheelPommel(wheel: WheelingStroke, e: number) { return wheel.attack.of(e) === "pommel"; }
export function wheelSliding(wheel: WheelingStroke, e: number) { return wheel.attack.of(e) === "slide"; }
export function wheelBracing(wheel: WheelingStroke, e: number) { return wheel.attack.of(e) === "brace"; }
export function wheelOverhead(wheel: WheelingStroke, e: number) { return wheel.attack.of(e) === "overhead"; }
// Both of these come straight down from overhead. Only the first dives.
export function wheelDownright(wheel: WheelingStroke, e: number) { return wheelOverhead(wheel, e) || wheelTurningAbout(wheel, e); }
function wheelContact(wheel: WheelingStroke, e: number) { return wheelPassing(wheel, e) ? .59 : wheelSliding(wheel, e) ? .54 : wheelSpinning(wheel, e) ? .5 : wheelRising(wheel, e) ? .534 : .558; }
// Drama is in the contrast. These strikes go up quickly, nearly stop for a beat
// with the hips already open, and then fall all at once. Each pair is a time and
// how far along its path the strike is by then. The feet, the hips and the hands
// all follow. The moment of contact stays where it is without any of this.
type Tempo = readonly (readonly [time: number, along: number])[];
const crossing: Tempo = [[0, 0], [.26, .345], [.45, .405], [.558, .558], [.64, .675], [1, 1]];
const whip: Tempo = [[0, 0], [.28, .27], [.47, .385], [.558, .558], [.61, .695], [1, 1]];
const tempos: Partial<Record<Attack, Tempo>> = {
  highCross: crossing, lowCross: crossing,
  overhead: [[0, 0], [.24, .26], [.445, .375], [.558, .558], [.62, .69], [1, 1]],
  about: [[0, 0], [.36, .34], [.49, .42], [.59, .59], [.655, .70], [1, 1]],
  // These have the momentum of the last cut. They lift and gather it, hang for
  // less than that, and then whip through.
  carryOn: whip, rollOver: whip, stride: whip, windOut: whip,
  rebound: [[0, 0], [.27, .27], [.445, .36], [.534, .534], [.585, .675], [1, 1]],
  turnOut: [[0, 0], [.33, .33], [.50, .42], [.59, .59], [.645, .725], [1, 1]],
  walkThrough: [[0, 0], [.16, .20], [.27, .25], [.40, .50], [.455, .535], [.60, .715], [1, 1]],
  shoulder: [[0, 0], [.34, .62], [.42, .70], [.86, .78], [1, 1]],
  salute: [[0, 0], [.34, .46], [.44, .62], [.54, .72], [.62, .78], [.88, .84], [1, 1]],
  // Up in no time and a long moment of nothing. Then down in three ticks, and it
  // stops dead on the skull.
  pommel: [[0, 0], [.19, .29], [.385, .37], [.437, .52], [.58, .58], [.80, .79], [1, 1]],
  slide: [[0, 0], [.22, .26], [.43, .40], [.50, .53], [.545, .66], [.72, .78], [1, 1]],
  stab: [[0, 0], [.16, .20], [.25, .25], [.40, .50], [.455, .535], [.60, .715], [1, 1]],
};
// How many of these fit into a stroke of the usual length.
const paces: Partial<Record<Attack, number>> = { pommel: 1.2, carryOn: 1.24, rollOver: 1.26, rebound: 1.26, walkThrough: 1.16, turnOut: 1.20, stride: 1.20, windOut: 1.20, shoulder: .46, salute: .42 };
// Smooth, and never backwards. Both ends run at the usual pace, where one
// strike hands over to the next.
function alongAt(tempo: Tempo, time: number) {
  let i = 0;
  while (i < tempo.length - 2 && time > tempo[i + 1][0]) i++;
  const pace = (k: number) => (tempo[k + 1][1] - tempo[k][1]) / (tempo[k + 1][0] - tempo[k][0]);
  const through = (k: number) => k === 0 || k === tempo.length - 1 ? 1 : 2 / (1 / pace(k - 1) + 1 / pace(k));
  const [t0, p0] = tempo[i], [t1, p1] = tempo[i + 1], span = t1 - t0, t = (time - t0) / span;
  const m0 = through(i) * span, m1 = through(i + 1) * span;
  return p0 + t * (m0 + t * (3 * (p1 - p0) - 2 * m0 - m1 + t * (2 * (p0 - p1) + m0 + m1)));
}
export function wheelImpactPulse(wheel: WheelingStroke, e: number) {
  if (wheelResting(wheel, e)) return .3;
  // The long way round is fast before the cut as well.
  if (wheelGoesOn(wheel, e) && wheel.phase[e] < wheelContact(wheel, e)) return 1;
  // The point is down in no time, and up again as quickly.
  if (wheelBracing(wheel, e)) return 1;
  const offset = (wheel.phase[e] - wheelContact(wheel, e)) / .135;
  return Math.max(0, 1 - offset * offset) ** 2;
}
export function wheelChestAim(wheel: WheelingStroke, e: number) { return wheel.aimLead[e] * wheelHandWeight(wheel, e); }
export function wheelPalmRoll(wheel: WheelingStroke, e: number) { return .45 * Math.sin(wheel.roll[e]); }
export function poseWheelGrip(wheel: WheelingStroke, e: number, wrist: Vector3, bladeInChest: Vector3, handSpacing: number, side: number) {
  const path = wheelSpinning(wheel, e) && wheelPassing(wheel, e) ? (side>0 ? passingRight : passingLeft)
    : (side > 0 ? fromRight : fromLeft)[strokeOf(wheel, e)].palms;
  path.getPoint((1 + wheel.phase[e] * (path.points.length - 3)) / (path.points.length - 1), center);
  center.y -= .085 * wheelLowCut(wheel, e);
  if (wheelPommel(wheel, e)) {
    const on = wheelHammer(wheel, e);
    const above = wheel.skullHeight[e] - pommelFalls.height;
    // He bends down for a low one, which brings the hands most of the way.
    center.y += on * above * (above > 0 ? 1.4 : .6);
    center.z -= on * (wheel.skullAway[e] - pommelFalls.away);
  }
  if (wheel.size[e]) {
    // Looser: the hands go further out from the shoulders.
    const more = .16 * wheel.size[e] * Math.sin(Math.PI * wheel.phase[e]);
    center.set(center.x * (1 + more), .28 + (center.y - .28) * (1 + more), center.z * (1 + .6 * more));
  }
  // IK expects the palm nearest the guard, not the midpoint of the grip.
  wrist.lerp(center.addScaledVector(bladeInChest, handSpacing / 2), wheelHandWeight(wheel, e));
}
// Linked cuts retain the grip, but meet at the same body pose on both
// sides of a pass boundary, regardless of which stroke comes next.
export function wheelStrokeWeight(wheel: WheelingStroke, e: number) {
  return MathUtils.smootherstep(wheel.phase[e], 0, .16) * (1 - MathUtils.smootherstep(wheel.phase[e], .8, 1));
}
export function wheelHandWeight(wheel: WheelingStroke, e: number) {
  // The hands are still on the other side from the one that this stroke is for.
  if (wheelGoesOn(wheel, e) && wheel.phase[e] < .5) return 1;
  return MathUtils.lerp(wheelStrokeWeight(wheel, e), 1, wheel.linkWeight[e]);
}
// A cut that goes on the same way begins where the last one left the hips and the
// chest, and winds them up again from there. 1 is the end of a cut.
export function wheelRewind(wheel: WheelingStroke, e: number) { return wheelGoesOn(wheel, e) ? 1 - MathUtils.smootherstep(wheel.phase[e], .02, .36) : 0; }

// The answer to the situation, or the usual cut. The spin at someone behind
// comes before any answer, and so does the turn that stands in for it.
function chooseAttack(wheel: WheelingStroke, e: number, facing: number, heading: number): Attack {
  const aimed = directionalAttack(facing, heading), situation = wheel.situation.of(e);
  const usual = aimed === "spinning" && !wheel.spins[e] ? "about" : aimed;
  return goesRound(usual) || situation === "plain" ? usual : answers[situation][wheel.high[e] ? 0 : 1];
}
// Look again at a cut that still waits its turn.
export function reconsiderWheel(wheel: WheelingStroke, e: number) {
  const queued = wheel.queued.of(e);
  if (queued && !isFlow(queued) && !goesRound(queued) && !wheelRound(wheel, e)) wheel.queued.set(e, chooseAttack(wheel, e, wheel.inputFacing[e], wheel.inputHeading[e]));
}
export function beginWheel(wheel: WheelingStroke, e: number, facing: number, heading: number, side: number, rearStep = true, act?: FlowMove) {
  wheel.rearStep[e] = Number(rearStep);
  wheel.facing[e] = wheel.inputFacing[e] = wheel.target[e] = facing;
  wheel.inputHeading[e] = heading;
  wheel.pull[e] = wheel.seenRate[e] = 0;
  wheel.seen[e] = NaN;
  wheel.flank[e] = side;
  wheel.attack.set(e, act ?? chooseAttack(wheel, e, facing, heading));
  beginWheelPass(wheel, e, heading);
}
// Go on into this when the stroke is over.
export function queueFlow(wheel: WheelingStroke, e: number, move: FlowMove, heading: number, size: number) {
  wheel.queued.set(e, move);
  wheel.inputHeading[e] = heading;
  wheel.inputFacing[e] = wheelTurnsTo(wheel, e) ? wheel.spinBearing[e] : wheel.facing[e];
  wheel.size[e] = size;
  // He is already on his way round while the last cut runs out.
  if (!wheelRound(wheel, e) && !goesRound(move)) wheel.target[e] = wheel.facing[e] + shortest(heading - wheel.facing[e]);
}
// Turn a move that answers to nobody's hand towards this. One that goes round
// keeps to the way it has begun.
export function leadWheel(wheel: WheelingStroke, e: number, heading: number) {
  const around = wheelRound(wheel, e) ? wheel.spinStart[e] + wheel.flank[e] * Math.PI : wheel.facing[e];
  wheel.target[e] = around + shortest(heading - around);
}

function beginWheelPass(wheel: WheelingStroke, e: number, heading: number) {
  wheel.target[e] = wheel.facing[e] + shortest(heading - wheel.facing[e]);
  if (!wheelRound(wheel, e)) return;
  wheel.spinStart[e] = wheel.facing[e];
  // Unwrap around the rear bearing once. A long drag across the front
  // must not swap the sign of the bias halfway through the orbit.
  const rear = wheel.spinStart[e] + wheel.flank[e] * Math.PI;
  wheel.target[e] = rear + shortest(heading - rear);
  wheel.spinBearing[e] = wheel.target[e];
  wheel.aimLead[e] = wheel.aimLeadRate[e] = 0;
}

export function linkWheel(wheel: WheelingStroke, e: number, heading: number) {
  // Repeated clicks at the same rear target should follow through into
  // an ordinary return from the new stance, never another lap.
  wheel.inputFacing[e] = wheelTurnsTo(wheel, e) ? wheel.spinBearing[e] : wheel.facing[e];
  wheel.inputHeading[e] = heading;
  wheel.inputAge[e] = 0;
  wheel.seen[e] = NaN;
  wheel.queued.set(e, chooseAttack(wheel, e, wheel.inputFacing[e], heading));
  // Finish the active orbit before starting another. A direct follow-up
  // can steer a direct swing, but must never spend the next spin early.
  if (!wheelRound(wheel, e) && !goesRound(wheel.queued.of(e)) && !(wheelFlowing(wheel, e) && wheel.phase[e] < .62))
    wheel.target[e] = wheel.facing[e] + shortest(heading - wheel.facing[e]);
}

export function steerWheel(wheel: WheelingStroke, e: number, change: number) {
  wheel.inputHeading[e] += change;
  if (change) wheel.seen[e] = NaN;
  const next = wheel.queued.of(e) !== undefined;
  // What follows a kill finds its own way. Only what comes after it is steered.
  const flowing = wheelFlowing(wheel, e);
  if (isFlow(wheel.queued.of(e)) || flowing && !next) return;
  if (wheel.inputAge[e] < .1) {
    const attack = chooseAttack(wheel, e, wheel.inputFacing[e], wheel.inputHeading[e]);
    if (attack !== (wheel.queued.of(e) ?? wheel.attack.of(e))) {
      if (next) {
        wheel.queued.set(e, attack);
        if (!flowing && !wheelRound(wheel, e) && !goesRound(attack))
          wheel.target[e] = wheel.facing[e] + shortest(wheel.inputHeading[e] - wheel.facing[e]);
      } else {
        wheel.attack.set(e, attack);
        beginWheelPass(wheel, e, wheel.inputHeading[e]);
      }
      return;
    }
  }
  if (next && (flowing || wheelRound(wheel, e) || goesRound(wheel.queued.of(e)))) return;
  wheel.target[e] += change;
}

// He goes this way, ends up facing that way, and the strike runs at this rate.
export function aimSlide(wheel: WheelingStroke, e: number, way: number, facing: number, rate: number) {
  const first = wheel.clock[e] === 0;
  wheel.slideYaw[e] = wheel.spinStart[e] + shortest(way - wheel.spinStart[e]);
  const end = wheel.slideYaw[e] + facing - way;
  wheel.spinBearing[e] = first ? end : wheel.spinBearing[e] + MathUtils.clamp(end - wheel.spinBearing[e], -.06, .06);
  wheel.target[e] = wheel.spinBearing[e];
  wheel.slideRate[e] = rate;
}
// Down with his feet first, and round as he gets up.
function advanceWheelSlide(wheel: WheelingStroke, e: number, dt: number) {
  const a = wheel.phase[e] = alongAt(tempos.slide!, wheel.clock[e]);
  const along = MathUtils.lerp(wheel.spinStart[e], wheel.slideYaw[e], MathUtils.smootherstep(a, 0, .22));
  const yaw = MathUtils.lerp(along, wheel.spinBearing[e], MathUtils.smootherstep(a, .60, 1));
  wheel.yawRate[e] = dt > 0 ? (yaw - wheel.facing[e]) / dt : 0;
  wheel.facing[e] = yaw;
  wheel.spinWeight[e] = 0;
}
// How far down he is.
export function wheelSlide(wheel: WheelingStroke, e: number) {
  return wheelSliding(wheel, e) ? MathUtils.smootherstep(wheel.phase[e], .01, .27) * (1 - MathUtils.smootherstep(wheel.phase[e], .66, .93)) : 0;
}

// From when on the point is set, and when he heaves. In between he sinks further and
// leans into it, and that takes as long as they need to get there.
export const braced = { from: .27, until: .47 } as const;
// Down facing them, and a little way round with them for as long as he sinks.
export function aimBrace(wheel: WheelingStroke, e: number, yaw: number, rate: number, dt: number, first = false) {
  if (first) {
    wheel.spinStart[e] = wheel.facing[e];
    wheel.spinBearing[e] = wheel.facing[e] + shortest(yaw - wheel.facing[e]);
  }
  const most = wheel.clock[e] < braced.from ? 6 * dt : wheel.clock[e] < braced.until ? 1.4 * dt : 0;
  wheel.spinBearing[e] += MathUtils.clamp(shortest(yaw - wheel.spinBearing[e]), -most, most);
  wheel.slideRate[e] = rate;
}
function advanceWheelBrace(wheel: WheelingStroke, e: number, dt: number) {
  wheel.phase[e] = wheel.clock[e];
  const yaw = MathUtils.lerp(wheel.spinStart[e], wheel.spinBearing[e], MathUtils.smootherstep(wheel.clock[e], 0, .24));
  wheel.yawRate[e] = dt > 0 ? (yaw - wheel.facing[e]) / dt : 0;
  wheel.facing[e] = yaw;
  wheel.spinWeight[e] = 0;
  if (!wheel.queued.of(e)) wheel.target[e] = yaw;
}
// How far he is down, from the ground up: his legs let go of it before his chest does,
// his chest before his hands, and the blade comes last.
type Kneel = { level: number; legs: number; chest: number; hands: number; blade: number; sunk: number; hit: number; thrown: number };
const upright: Kneel = { level: 0, legs: 0, chest: 0, hands: 0, blade: 0, sunk: 0, hit: 0, thrown: 0 };
export function wheelKneel(wheel: WheelingStroke, e: number): Kneel {
  if (!wheelBracing(wheel, e)) return upright;
  const a = wheel.phase[e], ease = MathUtils.smootherstep, { until } = braced;
  return {
    // From his back foot to their chest, which is about this far off.
    level: MathUtils.clamp(Math.atan((wheel.chestHeight[e] - .2) / 3.6), .14, .42) + .35 * ease(a, until - .02, .66),
    legs: ease(a, 0, .30) * (1 - ease(a, until + .01, .68)),
    chest: ease(a, .02, .36) * (1 - ease(a, until + .03, .72)),
    hands: ease(a, .02, .34) * (1 - ease(a, until + .01, .72)),
    blade: ease(a, .03, .40) * (1 - ease(a, until + .01, .76)),
    // Deeper and further into it for as long as he waits.
    sunk: MathUtils.smoothstep(a, .10, until + .02),
    // Their weight arrives, and drives him back onto his heel.
    hit: ease(a, until - .02, until + .05) * (1 - ease(a, until + .06, until + .15)),
    // All of him goes round after the blade, and catches itself.
    thrown: ease(a, until + .06, .74) * (1 - ease(a, .76, 1)),
  };
}

function advanceWheelSpin(wheel: WheelingStroke, e: number, dt: number) {
  // One revolution, with the hip pivot fastest as the weapon reaches the
  // requested bearing. Bias the first half towards a diagonal target and
  // repay the difference on the way out. Both ends have zero velocity.
  const u = MathUtils.smootherstep(wheel.phase[e], .06, .94);
  const direction = wheel.flank[e];
  const rear = wheel.spinStart[e] + direction * Math.PI;
  wheel.spinBearing[e] += MathUtils.clamp(wheel.target[e] - wheel.spinBearing[e], -3 * dt, 3 * dt);
  const bias = MathUtils.clamp(wheel.spinBearing[e] - rear, -Math.PI / 3, Math.PI / 3);
  const yaw = wheel.spinStart[e] + direction * tau * u + 4 * u * (1 - u) * bias;
  wheel.yawRate[e] = dt > 0 ? (yaw - wheel.facing[e]) / dt : 0;
  wheel.facing[e] = yaw;
  wheel.spinWeight[e] = MathUtils.smoothstep(Math.abs(wheel.yawRate[e]), .35, 5);
}

function advanceWheelStep(wheel: WheelingStroke, e: number, dt:number) {
  // Yield the first half of the pass to the feet. The shoulders trail
  // the pivot, then the edge overtakes it as the second boot catches.
  const t=wheel.clock[e]-wheelContact(wheel, e);
  const about=wheelTurningAbout(wheel, e) || wheelOutwards(wheel, e);
  wheel.phase[e] = about ? alongAt(tempos[wheel.attack.of(e)]!, wheel.clock[e]) : wheel.clock[e]+.52*t*Math.max(0,1-(t/.175)**2)**4;
  const u=MathUtils.smootherstep(wheel.clock[e],.035,about ? .60 : .76);
  const steerRoom=1-MathUtils.smoothstep(wheel.clock[e],.24,.45);
  const rear=wheel.spinStart[e]+wheel.flank[e]*Math.PI;
  const bearing=MathUtils.clamp(wheelAimHeading(wheel, e),rear-(Math.PI-spinningFrom),rear+(Math.PI-spinningFrom));
  const correction=MathUtils.clamp(bearing-wheel.spinBearing[e],-3*dt,3*dt);
  wheel.spinBearing[e] += steerRoom*correction;
  const yaw=MathUtils.lerp(wheel.spinStart[e],wheel.spinBearing[e],u);
  wheel.yawRate[e] = dt>0 ? (yaw-wheel.facing[e])/dt : 0;
  wheel.facing[e] = yaw;
  wheel.spinWeight[e] = MathUtils.smoothstep(Math.abs(wheel.yawRate[e]),.35,5);
}

export function wheelTurnSettled(wheel: WheelingStroke, e: number) { return wheelSpinning(wheel, e) ? wheel.phase[e] >= .94 : Math.abs(wheelAimHeading(wheel, e) - wheel.facing[e]) < .02 && Math.abs(wheel.yawRate[e]) < .24; }

export function advanceWheel(wheel: WheelingStroke, e: number, dt: number, carry: number, brace: number, pivotPush = 0) {
  wheel.inputAge[e] += dt;
  // Keep the stance loaded between passes. Late clicks blend in over time.
  const linking = (wheel.queued.of(e) && wheel.phase[e] > .65) || (wheel.pass[e] > 0 && wheel.phase[e] < .12);
  wheel.linkWeight[e] = MathUtils.damp(wheel.linkWeight[e], Number(linking), 17, dt);
  // A spin carries its own pivot. Only a direct cut needs to wait for
  // the hips to catch a wide change in bearing.
  // Out of a kill he is turning already.
  const gathering = (wheelFlowing(wheel, e) ? .35 : 1) * (1 - MathUtils.smootherstep(wheel.phase[e], .40, .54));
  const turning = MathUtils.smoothstep(Math.abs(wheelAimHeading(wheel, e) - wheel.facing[e]), .35, 1.9);
  const cadence = (1 + .10 * pivotPush) / (1.12 - .17 * carry + .07 * brace);
  // The point goes where he faces, so a stab waits longer for the turn.
  const waiting = wheelThrusting(wheel, e) ? .80 * MathUtils.smoothstep(Math.abs(wheelAimHeading(wheel, e) - wheel.facing[e]), .25, .95) : .54 * turning;
  const flow = wheel.attack.of(e), hurried = isFlow(wheel.queued.of(e)) && !isRest(wheel.queued.of(e));
  // The end of a cut is hurried on into what follows from its kill.
  const own = (paces[flow] ?? 1) * (hurried ? 1.5 : 1);
  const cruise = own * cadence * (wheelRound(wheel, e) ? .86 : 1 - gathering * waiting);
  // A stab is out sooner than any cut, and takes as long to come back from.
  const snap = wheelThrusting(wheel, e) || wheelPommel(wheel, e) ? 1 + .55 * (1 - MathUtils.smootherstep(wheel.clock[e], .36, .54)) : 1;
  const paced = wheelSliding(wheel, e) || wheelBracing(wheel, e);
  if (paced) wheel.rate[e] = wheel.slideRate[e];
  const acceleration = paced ? 0 : 3.6 * cadence * cadence;
  const remaining = 1 - wheel.clock[e];
  const targetRate = wheel.queued.of(e) ? cruise * snap : Math.min(cruise * snap, Math.sqrt(2 * acceleration * remaining));
  const oldRate = wheel.rate[e];
  wheel.rate[e] += MathUtils.clamp(targetRate - oldRate, -acceleration * dt, (hurried ? 4 : snap > 1 ? 2.4 : 1) * acceleration * dt);
  wheel.clock[e] += .5 * (oldRate + wheel.rate[e]) * dt;
  if (wheel.clock[e] >= 1) {
    const queued = wheel.queued.of(e);
    if (queued) {
      const newOrbit = wheelRound(wheel, e) || goesRound(queued);
      const flowed = wheelFlowing(wheel, e);
      wheel.clock[e] -= 1;
      if (!goesOn(queued)) wheel.flank[e] *= -1;
      wheel.pass[e]++;
      wheel.lowTarget[e] = 0;
      wheel.attack.set(e, queued);
      if (wheel.rearStep[e] && newOrbit && !isFlow(queued)) wheel.attack.set(e, chooseAttack(wheel, e, wheel.facing[e],wheel.inputHeading[e]));
      if (newOrbit || flowed) beginWheelPass(wheel, e, wheel.inputHeading[e]);
      wheel.queued.set(e, undefined);
    } else wheel.clock[e] = 1;
  }

  if (wheelPassing(wheel, e)) {
    advanceWheelStep(wheel, e, dt);
    return;
  }
  if (wheelSpinning(wheel, e)) {
    wheel.phase[e] = wheel.clock[e];
    advanceWheelSpin(wheel, e, dt);
    return;
  }

  if (wheelSliding(wheel, e)) {
    advanceWheelSlide(wheel, e, dt);
    return;
  }

  if (wheelBracing(wheel, e)) {
    advanceWheelBrace(wheel, e, dt);
    return;
  }

  // Redistribute time inside the stroke, keeping the total duration and
  // the shared guard tangents. The falling path needs a stronger burst.
  const t = wheel.clock[e] - wheelContact(wheel, e);
  const burst = Math.max(0, 1 - (t / .23) ** 2) ** 5;
  const tempo = tempos[wheel.attack.of(e)];
  wheel.phase[e] = tempo ? alongAt(tempo, wheel.clock[e]) : wheel.clock[e] + t * burst * (wheelRising(wheel, e) ? .56 : .90);
  wheel.phase[e] += (t > 0 ? .55 : -.15) * wheel.snap[e] * t * burst;

  const error = wheelAimHeading(wheel, e) - wheel.facing[e];
  const turnAcceleration = 14 + 4 * pivotPush;
  const pivotLimit = 6.7;
  // Allow half a simulation step for braking before the target.
  const brake = 10;
  const brakeStep = .5 * brake * dt;
  const speed = Math.min(pivotLimit, Math.sqrt(2 * brake * Math.abs(error) + brakeStep * brakeStep) - brakeStep);
  const next = wheel.yawRate[e] + MathUtils.clamp(Math.sign(error) * speed - wheel.yawRate[e], -turnAcceleration * dt, turnAcceleration * dt);
  const step = .5 * (next + wheel.yawRate[e]) * dt;
  const landed = step * error >= 0 && Math.abs(step) >= Math.abs(error) && Math.abs(next) <= turnAcceleration * dt;
  wheel.facing[e] += landed ? error : step;
  wheel.yawRate[e] = landed ? 0 : next;
  // Let the upper body steer into a new bearing while the turning foot
  // catches up. Ease out as the hips arrive and the hands settle in guard.
  const lead = MathUtils.clamp(wheelAimHeading(wheel, e) - wheel.facing[e] - .06 * wheel.yawRate[e], -.65, .65);
  const rate = MathUtils.clamp(12 * (lead - wheel.aimLead[e]), -4, 4);
  wheel.aimLeadRate[e] = MathUtils.damp(wheel.aimLeadRate[e], rate, 20, dt);
  wheel.aimLead[e] += wheel.aimLeadRate[e] * dt;
}

function aimBlade(out: Vector3, yaw: number, pitch: number) {
  return out.set(Math.sin(yaw) * Math.cos(pitch), Math.sin(pitch), -Math.cos(yaw) * Math.cos(pitch));
}
export function wheelBlade(wheel: WheelingStroke, e: number, out: Vector3, side: number, rightYaw: number, rightPitch: number) {
  const keys = wheelSpinning(wheel, e) && wheelPassing(wheel, e) ? stepThrough : profiles[wheel.attack.of(e)];
  const over = wheelDownright(wheel, e) || wheel.attack.of(e) === "rollOver" || wheelPommel(wheel, e);
  const on = wheelGoesOn(wheel, e);
  const yaw = sampleArc(keys, "yaw", wheel.phase[e], side, rightYaw, leftBladeGuard.yaw, over, on);
  const loopPitch = sampleArc(keys, "pitch", wheel.phase[e], side, rightPitch, leftBladeGuard.pitch, over, on);
  if (over || wheelThrusting(wheel, e) || wheelSliding(wheel, e) || wheelBracing(wheel, e) || wheelFlowing(wheel, e)) {
    // Square to where it lands: the crown of somebody small, and the brow of somebody tall.
    const steep = wheelPommel(wheel, e) ? wheelHammer(wheel, e) * .5 * MathUtils.clamp(pommelFalls.height - wheel.skullHeight[e], -.5, .5) : 0;
    // These keep to their own line. No plane tilts them on the way through.
    const front = (over ? -1 : 1) * MathUtils.smoothstep(Math.cos(yaw) * Math.cos(loopPitch), 0, .75);
    // The point goes for the chest, and rises to that of someone tall.
    const rise = wheelThrusting(wheel, e) && wheel.high[e] ? .07 * MathUtils.smootherstep(wheel.phase[e], .30, .50) * (1 - MathUtils.smootherstep(wheel.phase[e], .66, .85)) : 0;
    return aimBlade(out, yaw - wheelChestAim(wheel, e), loopPitch + rise + steep - .36 * wheelLowCut(wheel, e) * front);
  }
  const normal = (side > 0 ? fromRight : fromLeft)[strokeOf(wheel, e)].normal;
  const cutPitch = Math.atan((normal.z * Math.cos(yaw) - normal.x * Math.sin(yaw)) / normal.y);
  const exit = 1 - MathUtils.smootherstep(wheel.phase[e], .64, .78);
  // Going round overhead, the sword passes the front once before it cuts.
  const down = wheelCrossing(wheel, e) ? MathUtils.smootherstep(wheel.phase[e], .44, .56) : 1;
  const basePitch = wheelSpinning(wheel, e) ? loopPitch : MathUtils.lerp(loopPitch, cutPitch, down * exit * MathUtils.smootherstep(Math.cos(yaw), .15, .68));
  const pitch = basePitch - .36 * wheelLowCut(wheel, e) * MathUtils.smoothstep(Math.cos(yaw), 0, .75);
  return aimBlade(out, yaw - wheelChestAim(wheel, e), pitch);
}

export function alignWheelEdge(wheel: WheelingStroke, e: number, weapon: Joint, basis: Quaternion, blade: Vector3, tip: number, side: number, time: number) {
  // The rig already solved the hands, ground clearance and body pivot.
  // Measure the outer blade's travel including all three, in the blade frame.
  weapon.updateWorldMatrix(true, false);
  grip.setFromMatrixPosition(weapon.matrixWorld);
  axis.setFromMatrixColumn(weapon.matrixWorld, 1).normalize();
  const dt = time - ((missing(wheel.lastPoseTime[e]) ? time : wheel.lastPoseTime[e]));
  if (dt > 0) {
    const arc = (side > 0 ? fromRight : fromLeft)[strokeOf(wheel, e)];
    travel.copy(arc.normal);
    const queued = wheel.queued.of(e);
    if (queued) {
      const next = (side > 0 ? fromLeft : fromRight)[strokeIn(queued)];
      travel.lerp(next.normal, MathUtils.smootherstep(wheel.phase[e], .76, .97));
    }
    travel.applyAxisAngle(up, wheelChestAim(wheel, e)).applyQuaternion(inverse.copy(basis).invert());
    const bank = Math.atan2(travel.x, travel.z);
    weapon.getWorldQuaternion(inverse).invert();
    const oldEdge = travel.copy(wheel.lastEdge.at(e)).applyQuaternion(inverse);
    const carried = Math.atan2(-oldEdge.z, oldEdge.x);
    const motion = travel.subVectors(axis, wheel.lastAxis.at(e)).multiplyScalar(.72 * tip)
      .add(grip).sub(wheel.lastGrip.at(e)).applyQuaternion(inverse);
    const speed = Math.hypot(motion.x, motion.z) / dt;
    const tangent = Math.atan2(-motion.z, motion.x);

    // Bank into the cutting plane while the blade is outside. Across the
    // body the two edges lie along the actual sweep, even during a redirect.
    const front = MathUtils.smootherstep(-blade.z, -.28, .30);
    const weight = front * MathUtils.smoothstep(speed, .25, 1.1);
    const cutting = bank + weight * edgeTurn(tangent - bank);
    const catchWeight = wheel.queued.of(e) ? 0 : MathUtils.smootherstep(wheel.phase[e], .80, .98);
    const change = MathUtils.lerp(edgeTurn(cutting - carried), shortest(-carried), catchWeight);
    const bankStep = (14 + 2 * front + 8 * wheelImpactPulse(wheel, e)) * dt;
    wheel.roll[e] = carried + MathUtils.clamp(change, -bankStep, bankStep);
  }
  weapon.rotateY(wheel.roll[e]);
  weapon.updateWorldMatrix(false, false);
  wheel.lastEdge.at(e).setFromMatrixColumn(weapon.matrixWorld, 0).normalize();
  wheel.lastAxis.at(e).copy(axis);
  wheel.lastGrip.at(e).copy(grip);
  wheel.lastPoseTime[e] = time;
}

// From when until when the hands are above the shoulders, in those that go there.
const raised: Partial<Record<Attack, readonly [number, number, number, number]>> = {
  carryOn: [.03, .24, .38, .58], windOut: [.03, .24, .34, .52], rollOver: [.04, .28, .44, .62], salute: [.04, .28, .44, .60],
  rebound: [2, 3, 4, 5], walkThrough: [2, 3, 4, 5], turnOut: [2, 3, 4, 5], stride: [2, 3, 4, 5], shoulder: [2, 3, 4, 5],
  pommel: [.05, .26, .60, .84], slide: [2, 3, 4, 5], brace: [.50, .64, .74, .90],
};
export function wheelRaisedHilt(wheel: WheelingStroke, e: number) {
  const own = raised[wheel.attack.of(e)];
  if (own) return MathUtils.smootherstep(wheel.phase[e], own[0], own[1]) * (1 - MathUtils.smootherstep(wheel.phase[e], own[2], own[3]));
  if (wheelPassing(wheel, e)) return MathUtils.smootherstep(wheel.phase[e],.08,.35)*(1-MathUtils.smootherstep(wheel.phase[e],.40,.61));
  if (wheelSpinning(wheel, e) || wheelThrusting(wheel, e)) return 0;
  return MathUtils.smootherstep(wheel.phase[e], .06, .30) * (1 - MathUtils.smootherstep(wheel.phase[e], .42, .70));
}
export function wheelTransfer(wheel: WheelingStroke, e: number) { return MathUtils.smootherstep(wheel.phase[e], .23, .58); }
export function wheelSettle(wheel: WheelingStroke, e: number) { return MathUtils.smootherstep(wheel.phase[e], .38, .62) * (1 - MathUtils.smootherstep(wheel.phase[e], .66, .94)); }
// How far into the lunge he is, and how far he tips over the front boot behind
// an overhead cut.
export function wheelLunge(wheel: WheelingStroke, e: number) {
  return wheelThrusting(wheel, e) ? MathUtils.smootherstep(wheel.phase[e], .34, .58) * (1 - MathUtils.smootherstep(wheel.phase[e], .68, .94)) : 0;
}
export function wheelTip(wheel: WheelingStroke, e: number) {
  return wheelOverhead(wheel, e) ? MathUtils.smootherstep(wheel.phase[e], .40, .62) * (1 - MathUtils.smootherstep(wheel.phase[e], .70, .95)) : 0;
}
export function wheelReach(wheel: WheelingStroke, e: number) { return Math.sin(Math.PI * wheel.phase[e]) ** 2; }

// Where the pommel comes down if nobody says otherwise, and how much it goes by
// where the skull is.
const pommelFalls = { height: 1.5, away: .8 };
export function wheelHammer(wheel: WheelingStroke, e: number) {
  return MathUtils.smootherstep(wheel.phase[e], .37, .49) * (1 - MathUtils.smootherstep(wheel.phase[e], .66, .88));
}
export function aimPommel(wheel: WheelingStroke, e: number, height: number, away: number) {
  wheel.skullHeight[e] = MathUtils.clamp(height, .95, 2.05);
  wheel.skullAway[e] = MathUtils.clamp(away, .55, .95);
}
// How far the body has gone down behind the pommel, and before that how far it
// has stretched up. For somebody small he goes down deeper.
export function wheelShove(wheel: WheelingStroke, e: number) {
  if (!wheelPommel(wheel, e)) return 0;
  const a = wheel.phase[e], out = MathUtils.smootherstep(a, .38, .50);
  return out * (1 - MathUtils.smootherstep(a, .66, .94)) - .5 * MathUtils.smootherstep(a, .06, .30) * (1 - out);
}
// For somebody tall he stays up on his toes instead, and leans in over them.
export function wheelTiptoe(wheel: WheelingStroke, e: number) { return Math.max(0, wheelShove(wheel, e)) * MathUtils.clamp((wheel.skullHeight[e] - 1.5) / .4, 0, 1); }
// How far he has stretched up and back under the sword before it falls.
export function wheelCoil(wheel: WheelingStroke, e: number) {
  return wheelPommel(wheel, e) ? MathUtils.smootherstep(wheel.phase[e], .08, .33) * (1 - MathUtils.smootherstep(wheel.phase[e], .375, .48)) : 0;
}
export function wheelStoop(wheel: WheelingStroke, e: number) { return Math.max(0, wheelShove(wheel, e)) * MathUtils.clamp((1.5 - wheel.skullHeight[e]) / .5, 0, 1); }

// Behind the last of them he stands up straight.
export function wheelTall(wheel: WheelingStroke, e: number) {
  return wheel.attack.of(e) === "salute" ? MathUtils.smootherstep(wheel.phase[e], .60, .78) * (1 - MathUtils.smootherstep(wheel.phase[e], .86, 1)) : 0;
}
