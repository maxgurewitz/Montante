import { CatmullRomCurve3, MathUtils, Quaternion, Vector3 } from "three";
import { leftBladeGuard } from "./swingRedirect";
import { type Columns, flag, int, maybe, maybeName, missing, name, num, sign, vec2, vec3 } from "./rules/columns";
import { Joint } from "./skeleton";

const up = new Vector3(0, 1, 0);
const tau = 2 * Math.PI;
const shortest = (a: number) => Math.atan2(Math.sin(a), Math.cos(a));
// Either edge can lead. Choose the one nearest the current grip orientation.
const edgeTurn = (angle: number) => .5 * shortest(2 * angle);

// What he does out of a kill. These cut nobody (src/rules/flow.ts).
export const flows = ["carryOn", "rollOver", "rebound", "walkThrough", "turnOut", "stride", "windOut", "shoulder", "salute"] as const;
export type FlowMove = typeof flows[number];
// Cuts into an attack: they meet the blow first and then the one who dealt it
// (src/rules/counter.ts).
export const masterCuts = ["thwart", "wrath", "crooked"] as const;
export type MasterCut = typeof masterCuts[number];
type Attack = "rising" | "falling" | "spinning" | "highCross" | "lowCross" | "risingDrive" | "fallingDrive" | "highYield" | "lowYield" | "stab" | "overhead" | "about" | FlowMove | MasterCut;
// What a strike has to answer (src/rules/situation.ts). A plain moment gets the
// cuts he always had. Where there are two, they are for a high target and a low one.
export const situations = ["plain", "open", "far", "yielding", "across", "beside", "raised", "near", "lone"] as const;
export type Situation = typeof situations[number];
const answers = {
  open: ["highCross", "lowCross"], across: ["highCross", "lowCross"], far: ["risingDrive", "fallingDrive"],
  yielding: ["highYield", "lowYield"], beside: ["highYield", "lowYield"], raised: ["rising", "rising"],
  lone: ["stab", "stab"], near: ["overhead", "overhead"],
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
// What follows a kill. Written like the cuts, from the right guard to the left
// one. The sword has just come round to the right, and goes on from there.
const flowing = {
  // On round behind him and out in front at the next one.
  carryOn: { yaw: [0, 2.85, -2.35, -1.25, -.25, 0, -.10, -1.15], pitch: [0, .78, .50, .22, .08, .10, .16, .36] },
  // Up, over the crown and down on the other side. Counted over the top, as in
  // the cut from overhead.
  rollOver: { yaw: [0, 1.95, 1.80, 1.62, 1.50, 1.42, 1.30, 1.12], pitch: [0, 1.15, 1.48, 2.05, 2.90, 3.42, 3.30, 2.95] },
  // Down past the hip, up in front and there it stays for a moment.
  rebound: { yaw: [0, 2.30, 2.05, 1.05, .22, .10, .02, -1.10], pitch: [0, .10, -.52, -.55, .30, .88, .92, .70] },
  // Drawn back to the hip with the point on the next one.
  walkThrough: { yaw: [0, 1.25, .40, .05, 0, 0, -.10, -1.15], pitch: [0, .55, .22, .10, .09, .10, .18, .36] },
  // It trails behind the turn, and comes round after him.
  turnOut: { yaw: [0, 2.15, 2.20, 2.05, 1.45, .45, .02, -1.05], pitch: [0, .45, .06, -.10, -.04, .08, .14, .36] },
  // Carried low behind him through the long step.
  stride: { yaw: [0, 2.35, 2.55, 2.50, 2.05, .95, -.25, -1.30], pitch: [0, .45, .02, -.16, -.16, -.06, .06, .32] },
  // The last of the turning, slower and slower, at the height of the shoulder.
  windOut: { yaw: [0, 2.90, -2.20, -1.10, -.35, -.04, 0, -1.05], pitch: [0, .70, .42, .12, .02, .04, .10, .34] },
  // Wide round the front and up on the shoulder.
  shoulder: { yaw: [0, 1.75, .65, -.75, -2.05, -2.86, -2.92, -2.50], pitch: [0, .42, .04, .02, .30, .44, .44, .45] },
  // Once round above him, then the blood off the blade, and there he stands.
  salute: { yaw: [0, 1.10, -.50, -2.40, 1.55, -.35, -.62, -1.20], pitch: [0, .66, .62, .58, .34, -.42, .62, .80] },
};
// The three cuts into an attack. Until `metAt` the blade is on its way to the
// limb. Zwerchhau: flat above his head, and from there once round into them.
// Zornhau: straight down through the limb. Krumphau: down across the head,
// which goes by outside, and up again behind it.
const meeting = {
  thwart: { yaw: [0, 1.15, -.75, -2.50, 1.75, -.50, -1.36, -1.80], pitch: [0, .62, .16, .34, .22, -.14, -.10, .30] },
  wrath: { yaw: [0, 1.75, .12, .04, -.42, -1.05, -1.55, -1.90], pitch: [0, .98, .38, .22, -.20, -.34, -.12, .32] },
  crooked: { yaw: [0, 1.35, .30, .98, .55, -.75, -1.42, -1.75], pitch: [0, .98, -.28, -.58, -.34, .46, .64, .50] },
};
// Round to someone behind on two steps, as in the spin. The turn is over sooner.
// The sword stays close to him on the way, held high, and comes straight down as
// he arrives. Only a crowd gets a sword that goes round.
const profiles = { ...flowing, ...meeting, about: overheadCut, stab, overhead: overheadCut, rising, falling, spinning, highCross, lowCross, risingDrive, fallingDrive, highYield, lowYield };

// All paths arrive at each guard with the same tangent. A late input can
// choose either return without changing the end of the current animation.
const rightTangent = new Vector3(0, .45, -.01);
const leftTangent = new Vector3(-.02, .23, 0);
function handPath(right: boolean, keys: Vector3[]) {
  const first = right ? rightCatch : leftCatch, last = right ? leftCatch : rightCatch;
  const before = keys[0].clone().sub(right ? rightTangent : leftTangent);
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
  overhead: { normal: [1, 0, 0], palms: [[.13,.60,-.30], [.06,.94,-.19], [.02,1.0,-.20], [0,.74,-.52], [0,.27,-.60], [-.09,.14,-.45], [-.17,.15,-.32]] },
  carryOn: { normal: [-.20, 1, .10], palms: [[.13,.56,-.34], [.04,.86,-.26], [-.04,.80,-.28], [-.01,.50,-.52], [.02,.34,-.60], [0,.30,-.56], [-.14,.18,-.36]] },
  rollOver: { normal: [.10, .05, 1], palms: [[.14,.55,-.33], [.08,.88,-.24], [0,.97,-.24], [-.10,.74,-.38], [-.17,.36,-.46], [-.20,.18,-.42], [-.18,.14,-.33]] },
  rebound: { normal: [1, .25, 0], palms: [[.20,.24,-.33], [.22,.10,-.36], [.18,.06,-.48], [.06,.30,-.58], [.08,.56,-.46], [.06,.54,-.43], [-.11,.26,-.36]] },
  walkThrough: { normal: [0, 1, 0], palms: [[.22,.22,-.32], [.24,.12,-.24], [.23,.08,-.20], [.22,.08,-.22], [.16,.14,-.36], [.02,.22,-.46], [-.14,.17,-.36]] },
  turnOut: { normal: [0, 1, -.10], palms: [[.20,.24,-.33], [.23,.12,-.38], [.20,.10,-.44], [.12,.16,-.54], [.03,.26,-.60], [0,.28,-.56], [-.14,.18,-.36]] },
  stride: { normal: [.10, 1, -.10], palms: [[.21,.20,-.32], [.22,.08,-.32], [.21,.06,-.34], [.18,.08,-.42], [.06,.16,-.54], [-.08,.19,-.48], [-.16,.17,-.35]] },
  windOut: { normal: [-.10, 1, .05], palms: [[.13,.52,-.34], [.04,.78,-.28], [-.03,.66,-.34], [0,.42,-.56], [.02,.36,-.62], [.02,.34,-.58], [-.13,.18,-.37]] },
  shoulder: { normal: [-.10, 1, 0], palms: [[.18,.24,-.38], [.07,.24,-.56], [-.06,.26,-.58], [.02,.36,-.52], [.22,.49,-.40], [.22,.49,-.40], [-.03,.34,-.41]] },
  salute: { normal: [-.30, 1, .10], palms: [[.12,.62,-.36], [.03,.90,-.26], [-.02,.96,-.20], [.13,.72,-.34], [0,.26,-.56], [-.06,.30,-.46], [-.14,.24,-.35]] },
  thwart: { normal: [-.10, 1, .05], palms: [[.12,.66,-.38], [.03,.98,-.36], [-.01,.98,-.22], [.14,.74,-.32], [.01,.40,-.56], [-.13,.18,-.40], [-.17,.14,-.31]] },
  wrath: { normal: [-.70, 1, 0], palms: [[.17,.50,-.32], [.08,.52,-.52], [.05,.46,-.58], [-.02,.28,-.60], [-.12,.14,-.48], [-.18,.13,-.37], [-.18,.14,-.31]] },
  crooked: { normal: [.85, 1, 0], palms: [[.14,.62,-.36], [.06,.44,-.54], [.12,.24,-.52], [.08,.20,-.56], [-.03,.38,-.60], [-.13,.26,-.44], [-.17,.17,-.32]] },
} as const satisfies Partial<Record<Attack, { normal: Path[number]; palms: Path }>>;
function composedFrom(side: number) {
  return Object.fromEntries(Object.entries(composed).map(([name, { normal: [x, y, z], palms }]) => [name, {
    normal: new Vector3(side * x, y, z).normalize(),
    palms: handPath(side > 0, palms.map(([x, y, z]) => new Vector3(side * x, y, z))),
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

function sampleArc(keys: typeof rising, channel: "yaw" | "pitch", phase: number, side: number, right: number, left: number, over = false) {
  const count = keys[channel].length;
  const along = phase * count;
  const index = Math.min(Math.floor(along), count - 1), t = along - index;
  function value(i: number) {
    if (i === 0) return side > 0 ? right : left;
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
  const m0 = index === 0 ? (side > 0 ? rightSlope : leftSlope) : .5 * (delta(p0 - value(index - 1)) + step);
  const m1 = index + 1 === count ? (over && channel === "pitch" ? -1 : 1) * (side > 0 ? leftSlope : rightSlope) : .5 * (step + delta(value(index + 2) - next));
  return p0 + t * (m0 + t * (3 * (p1 - p0) - 2 * m0 - m1 + t * (2 * (p0 - p1) + m0 + m1)));
}

// Working room for one hand or blade solve.
const center = new Vector3(), axis = new Vector3(), grip = new Vector3(), travel = new Vector3(), inverse = new Quaternion();

const attacks = ["falling", "rising", "spinning", "highCross", "lowCross", "risingDrive", "fallingDrive", "highYield", "lowYield", "stab", "overhead", "about", ...flows, ...masterCuts] as const satisfies readonly Attack[];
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
  // Seconds until a cut into an attack meets the blow, and how much bigger than
  // usual a flourish is, from 0 to 1.
  meets: num(), size: num(),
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
const pullFades = MathUtils.degToRad(12), pullEnds = MathUtils.degToRad(25);
export function wheelPulls(wheel: WheelingStroke, e: number) { return wheelThrusting(wheel, e) || wheelDownright(wheel, e); }
// Settled before the front boot goes out, which then has to stand on the line.
export function wheelPulling(wheel: WheelingStroke, e: number) { return !wheelPulls(wheel, e) || wheel.phase[e] < .28; }
// Where to look for the target: around the aim at first, and then around where
// it was a tick ago, so that he stays with the one he picked.
export function pullSearch(wheel: WheelingStroke, e: number) {
  return missing(wheel.seen[e]) ? { toward: wheel.target[e], within: pullEnds } : { toward: wheel.seen[e]!, within: .2 };
}
export function pullWheel(wheel: WheelingStroke, e: number, from: Vector3, spot: { x: number; z: number } | undefined, dt: number) {
  const bearingOf = (x: number, z: number) => Math.atan2(from.x - x, from.z - z), was = wheel.seenAt.at(e);
  const bearing = spot && bearingOf(spot.x, spot.z);
  let lean = 0;
  if (bearing !== undefined) {
    const off = shortest(bearing - wheel.target[e]);
    if (missing(wheel.seen[e])) wheel.pullTrust[e] = 1 - MathUtils.smoothstep(Math.abs(off), pullFades, pullEnds);
    // Only what the target does. His own steps move the bearing as well, and
    // another part of a boss may take over from the one before.
    else if (Math.hypot(spot!.x - was.x, spot!.z - was.y) < fastest * dt) wheel.seenRate[e] = MathUtils.damp(wheel.seenRate[e], MathUtils.clamp(shortest(bearing - bearingOf(was.x, was.y)) / dt, -3, 3), 20, dt);
    const left = Math.max(0, wheelContact(wheel, e) - wheel.clock[e]) / strokesPerSecond;
    was.set(spot!.x, spot!.z);
    lean = MathUtils.clamp(aimShare * off + leadShare * wheel.seenRate[e] * left, -mostPull, mostPull) * wheel.pullTrust[e]
      // Whoever is right up against him is hit anyway, and passes too quickly.
      * MathUtils.smoothstep(Math.hypot(spot!.x - from.x, spot!.z - from.z), .8, 1.8);
  }
  wheel.seen[e] = bearing ?? NaN;
  const change = MathUtils.damp(wheel.pull[e], lean, 16, dt) - wheel.pull[e];
  wheel.pull[e] += MathUtils.clamp(change, -pullRate * dt, pullRate * dt);
}
// Follow the target during preparation, then commit through contact
// even if the enemy is killed or steps out of the way.
export function wheelPreparingCut(wheel: WheelingStroke, e: number) { return wheel.phase[e] < .4 && !wheelFlowing(wheel, e); }
export function aimWheelHeight(wheel: WheelingStroke, e: number, depth: number, dt: number) {
  if (wheelPreparingCut(wheel, e)) wheel.lowTarget[e] = MathUtils.damp(wheel.lowTarget[e], depth, 24, dt);
}
export function wheelLowCut(wheel: WheelingStroke, e: number) {
  if (!wheel.lowTarget[e]) return 0;
  // A crossing first has to come down from overhead.
  const load = (wheelMeeting(wheel, e) ? MathUtils.smootherstep(wheel.phase[e], .34, .48) : wheelCrossing(wheel, e) || wheelDownright(wheel, e) ? MathUtils.smootherstep(wheel.phase[e], .44, .56) : MathUtils.smootherstep(wheel.phase[e], .10, .46))
    * (1 - MathUtils.smootherstep(wheel.phase[e], .64, .92));
  // Rising strokes already travel through a low target from below.
  // The low answers were made for one.
  const low = wheel.attack.of(e) === "lowCross" || wheel.attack.of(e) === "lowYield";
  return wheel.lowTarget[e] * load * (wheelRising(wheel, e) ? .16 : low || wheelDownright(wheel, e) ? .4 : wheelThrusting(wheel, e) ? .6 : wheelSpinning(wheel, e) && wheelPassing(wheel, e) ? .72 : 1);
}
export function wheelSpinning(wheel: WheelingStroke, e: number) { return wheel.attack.of(e) === "spinning"; }
export function wheelTurningAbout(wheel: WheelingStroke, e: number) { return wheel.attack.of(e) === "about"; }
const isFlow = (attack: Attack | undefined): attack is FlowMove => flows.some(name => name === attack);
const isMaster = (attack: Attack | undefined): attack is MasterCut => masterCuts.some(name => name === attack);
export function wheelFlowing(wheel: WheelingStroke, e: number) { return isFlow(wheel.attack.of(e)); }
export function wheelMeeting(wheel: WheelingStroke, e: number) { return isMaster(wheel.attack.of(e)); }
const wheelOutwards = (wheel: WheelingStroke, e: number) => wheel.attack.of(e) === "turnOut";
// These turn the whole body round, and finish that before anything else.
const goesRound = (attack: Attack | undefined) => attack === "spinning" || attack === "about" || attack === "turnOut";
const wheelRound = (wheel: WheelingStroke, e: number) => goesRound(wheel.attack.of(e));
const strokeIn = (attack: Attack) => attack === "about" ? "overhead" : attack;
const strokeOf = (wheel: WheelingStroke, e: number) => strokeIn(wheel.attack.of(e));
export function wheelPassing(wheel: WheelingStroke, e: number) { return wheelTurningAbout(wheel, e) || wheelOutwards(wheel, e) || wheel.rearStep[e] && wheelSpinning(wheel, e); }
export function wheelTurnArc(wheel: WheelingStroke, e: number) { return wheelPassing(wheel, e) ? Math.abs(wheel.spinBearing[e]-wheel.spinStart[e]) : wheelSpinning(wheel, e) ? tau : 0; }
export function wheelStepHeading(wheel: WheelingStroke, e: number) { return wheelPassing(wheel, e) ? wheel.spinBearing[e] : wheel.facing[e]; }
// Mid-pass corrections need a footfall even when the heading change is
// too small to warrant a full spinning step. Ignore the opening windup.
export function wheelAdjustmentArc(wheel: WheelingStroke, e: number) {
  return !wheelRound(wheel, e) && (wheel.pass[e] > 0 || wheel.phase[e] > .18)
    ? Math.abs(wheelAimHeading(wheel, e) - wheel.facing[e]) : 0;
}
export function wheelRising(wheel: WheelingStroke, e: number) { return wheel.attack.of(e) === "rising" || wheel.attack.of(e) === "risingDrive"; }
export function wheelCrossing(wheel: WheelingStroke, e: number) { return wheel.attack.of(e) === "highCross" || wheel.attack.of(e) === "lowCross"; }
export function wheelDriving(wheel: WheelingStroke, e: number) { return wheel.attack.of(e) === "risingDrive" || wheel.attack.of(e) === "fallingDrive"; }
export function wheelThrusting(wheel: WheelingStroke, e: number) { return wheel.attack.of(e) === "stab"; }
export function wheelOverhead(wheel: WheelingStroke, e: number) { return wheel.attack.of(e) === "overhead"; }
// Both of these come straight down from overhead. Only the first dives.
export function wheelDownright(wheel: WheelingStroke, e: number) { return wheelOverhead(wheel, e) || wheelTurningAbout(wheel, e); }
function wheelContact(wheel: WheelingStroke, e: number) { return wheelPassing(wheel, e) ? .59 : wheelSpinning(wheel, e) ? .5 : wheelRising(wheel, e) ? .534 : .558; }
// Drama is in the contrast. These strikes go up quickly, nearly stop for a beat
// with the hips already open, and then fall all at once. Each pair is a time and
// how far along its path the strike is by then. The feet, the hips and the hands
// all follow. The moment of contact stays where it is without any of this.
type Tempo = readonly (readonly [time: number, along: number])[];
const crossing: Tempo = [[0, 0], [.26, .345], [.45, .405], [.558, .558], [.64, .675], [1, 1]];
const tempos: Partial<Record<Attack, Tempo>> = {
  highCross: crossing, lowCross: crossing,
  overhead: [[0, 0], [.24, .26], [.445, .375], [.558, .558], [.62, .69], [1, 1]],
  about: [[0, 0], [.36, .34], [.49, .42], [.59, .59], [.655, .70], [1, 1]],
  turnOut: [[0, 0], [.36, .36], [.52, .58], [.66, .76], [.86, .86], [1, 1]],
  carryOn: [[0, 0], [.42, .50], [.55, .62], [.78, .72], [1, 1]],
  rollOver: [[0, 0], [.48, .55], [.62, .70], [.80, .80], [1, 1]],
  rebound: [[0, 0], [.44, .52], [.54, .63], [.80, .74], [1, 1]],
  walkThrough: [[0, 0], [.30, .36], [.74, .66], [1, 1]],
  stride: [[0, 0], [.20, .25], [.52, .46], [1, 1]],
  windOut: [[0, 0], [.34, .46], [.52, .62], [.84, .76], [1, 1]],
  shoulder: [[0, 0], [.34, .62], [.42, .70], [.86, .78], [1, 1]],
  salute: [[0, 0], [.34, .46], [.44, .62], [.54, .72], [.62, .78], [.88, .84], [1, 1]],
  stab: [[0, 0], [.16, .20], [.25, .25], [.40, .50], [.455, .535], [.60, .715], [1, 1]],
};
// How many strokes of the usual length a flourish would fit into one of its own.
const paces: Record<FlowMove, number> = { carryOn: .92, rollOver: .95, rebound: .90, walkThrough: 1, turnOut: 1, stride: 1, windOut: .74, shoulder: .46, salute: .42 };
// Where a cut into an attack is when it meets the blow.
export const metAt = .25;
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
  if (wheelFlowing(wheel, e)) return .3;
  if (wheelMeeting(wheel, e)) return wheel.phase[e] < .7 ? 1 : 0;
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
export function wheelHandWeight(wheel: WheelingStroke, e: number) { return MathUtils.lerp(wheelStrokeWeight(wheel, e), 1, wheel.linkWeight[e]); }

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
export function beginWheel(wheel: WheelingStroke, e: number, facing: number, heading: number, side: number, rearStep = true, act?: FlowMove | MasterCut) {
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
  wheel.inputFacing[e] = wheelPassing(wheel, e) ? wheel.spinBearing[e] : wheel.facing[e];
  wheel.size[e] = size;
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
  wheel.inputFacing[e] = wheelPassing(wheel, e) ? wheel.spinBearing[e] : wheel.facing[e];
  wheel.inputHeading[e] = heading;
  wheel.inputAge[e] = 0;
  wheel.seen[e] = NaN;
  wheel.queued.set(e, chooseAttack(wheel, e, wheel.inputFacing[e], heading));
  // Finish the active orbit before starting another. A direct follow-up
  // can steer a direct swing, but must never spend the next spin early.
  if (!wheelRound(wheel, e) && !goesRound(wheel.queued.of(e)))
    wheel.target[e] = wheel.facing[e] + shortest(heading - wheel.facing[e]);
}

export function steerWheel(wheel: WheelingStroke, e: number, change: number) {
  wheel.inputHeading[e] += change;
  if (change) wheel.seen[e] = NaN;
  const next = wheel.queued.of(e) !== undefined;
  if (wheel.inputAge[e] < .1) {
    const attack = chooseAttack(wheel, e, wheel.inputFacing[e], wheel.inputHeading[e]);
    if (attack !== (wheel.queued.of(e) ?? wheel.attack.of(e))) {
      if (next) {
        wheel.queued.set(e, attack);
        if (!wheelRound(wheel, e) && !goesRound(attack))
          wheel.target[e] = wheel.facing[e] + shortest(wheel.inputHeading[e] - wheel.facing[e]);
      } else {
        wheel.attack.set(e, attack);
        beginWheelPass(wheel, e, wheel.inputHeading[e]);
      }
      return;
    }
  }
  if (next && (wheelRound(wheel, e) || goesRound(wheel.queued.of(e)))) return;
  wheel.target[e] += change;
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
  const gathering = 1 - MathUtils.smootherstep(wheel.phase[e], .40, .54);
  const turning = MathUtils.smoothstep(Math.abs(wheelAimHeading(wheel, e) - wheel.facing[e]), .35, 1.9);
  const cadence = (1 + .10 * pivotPush) / (1.12 - .17 * carry + .07 * brace);
  // The point goes where he faces, so a stab waits longer for the turn.
  const waiting = wheelThrusting(wheel, e) ? .80 * MathUtils.smoothstep(Math.abs(wheelAimHeading(wheel, e) - wheel.facing[e]), .25, .95) : .54 * turning;
  const flow = wheel.attack.of(e), own = isFlow(flow) ? paces[flow] : wheelMeeting(wheel, e) ? 1.45 - .45 * MathUtils.smoothstep(wheel.clock[e], .55, .75) : 1;
  const cruise = own * cadence * (wheelRound(wheel, e) ? .86 : 1 - gathering * waiting);
  // A stab is out sooner than any cut, and takes as long to come back from.
  const snap = wheelThrusting(wheel, e) ? 1 + .55 * (1 - MathUtils.smootherstep(wheel.clock[e], .36, .54)) : 1;
  const acceleration = 3.6 * cadence * cadence;
  const remaining = 1 - wheel.clock[e];
  const targetRate = wheel.queued.of(e) ? cruise * snap : Math.min(cruise * snap, Math.sqrt(2 * acceleration * remaining));
  const oldRate = wheel.rate[e];
  wheel.rate[e] += MathUtils.clamp(targetRate - oldRate, -acceleration * dt, (snap > 1 ? 2.4 : 1) * acceleration * dt);
  if (wheelMeeting(wheel, e) && wheel.meets[e] > 0) {
    // There when the blow is, however long that takes. Quick at first.
    const t = Math.min(1, dt / wheel.meets[e]);
    const step = (metAt - wheel.clock[e]) * (1 - (1 - t) ** 1.5);
    wheel.clock[e] += step;
    wheel.meets[e] = Math.max(0, wheel.meets[e] - dt);
    wheel.rate[e] = Math.min(step / dt, 1.3 * cruise);
  } else wheel.clock[e] += .5 * (oldRate + wheel.rate[e]) * dt;
  if (wheel.clock[e] >= 1) {
    const queued = wheel.queued.of(e);
    if (queued) {
      const newOrbit = wheelRound(wheel, e) || goesRound(queued);
      wheel.clock[e] -= 1;
      wheel.flank[e] *= -1;
      wheel.pass[e]++;
      wheel.lowTarget[e] = 0;
      wheel.attack.set(e, queued);
      if (wheel.rearStep[e] && newOrbit && !isFlow(queued)) wheel.attack.set(e, chooseAttack(wheel, e, wheel.facing[e],wheel.inputHeading[e]));
      if (newOrbit) beginWheelPass(wheel, e, wheel.inputHeading[e]);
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

  // Redistribute time inside the stroke, keeping the total duration and
  // the shared guard tangents. The falling path needs a stronger burst.
  const t = wheel.clock[e] - wheelContact(wheel, e);
  const burst = Math.max(0, 1 - (t / .23) ** 2) ** 5;
  const tempo = tempos[wheel.attack.of(e)];
  wheel.phase[e] = wheelMeeting(wheel, e) ? wheel.clock[e] : tempo ? alongAt(tempo, wheel.clock[e]) : wheel.clock[e] + t * burst * (wheelRising(wheel, e) ? .56 : .90);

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
  const over = wheelDownright(wheel, e) || wheel.attack.of(e) === "rollOver";
  const yaw = sampleArc(keys, "yaw", wheel.phase[e], side, rightYaw, leftBladeGuard.yaw, over);
  const loopPitch = sampleArc(keys, "pitch", wheel.phase[e], side, rightPitch, leftBladeGuard.pitch, over);
  if (wheelFlowing(wheel, e) || wheelMeeting(wheel, e))
    return aimBlade(out, yaw - wheelChestAim(wheel, e), loopPitch - .36 * wheelLowCut(wheel, e) * MathUtils.smoothstep(Math.cos(yaw), 0, .75));
  if (over || wheelThrusting(wheel, e)) {
    // These two keep to the line. No plane tilts them on the way through.
    const front = (over ? -1 : 1) * MathUtils.smoothstep(Math.cos(yaw) * Math.cos(loopPitch), 0, .75);
    // The point goes for the chest, and rises to that of someone tall.
    const rise = !over && wheel.high[e] ? .07 * MathUtils.smootherstep(wheel.phase[e], .30, .50) * (1 - MathUtils.smootherstep(wheel.phase[e], .66, .85)) : 0;
    return aimBlade(out, yaw - wheelChestAim(wheel, e), loopPitch + rise - .36 * wheelLowCut(wheel, e) * front);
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
  carryOn: [.04, .24, .36, .54], rollOver: [.04, .28, .44, .60], rebound: [.48, .62, .78, .92], windOut: [.04, .24, .36, .54], salute: [.04, .28, .44, .60],
  thwart: [.03, .22, .44, .62], wrath: [.02, .16, .30, .50], crooked: [.02, .14, .18, .32], walkThrough: [2, 3, 4, 5], turnOut: [2, 3, 4, 5], stride: [2, 3, 4, 5], shoulder: [2, 3, 4, 5],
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

// Behind the last of them he stands up straight.
export function wheelTall(wheel: WheelingStroke, e: number) {
  return wheel.attack.of(e) === "salute" ? MathUtils.smootherstep(wheel.phase[e], .60, .78) * (1 - MathUtils.smootherstep(wheel.phase[e], .86, 1)) : 0;
}
