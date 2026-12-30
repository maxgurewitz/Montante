import { CatmullRomCurve3, MathUtils, Quaternion, Vector3 } from "three";
import { leftBladeGuard } from "./swingRedirect";
import { type Columns, flag, int, maybe, maybeName, missing, name, num, sign, vec3 } from "./rules/columns";
import { Joint } from "./skeleton";

const up = new Vector3(0, 1, 0);
const tau = 2 * Math.PI;
const shortest = (a: number) => Math.atan2(Math.sin(a), Math.cos(a));
// Either edge can lead. Choose the one nearest the current grip orientation.
const edgeTurn = (angle: number) => .5 * shortest(2 * angle);

type Attack = "rising" | "falling" | "spinning" | "chained";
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
const profiles = { rising, falling, spinning };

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
const fromRight = {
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
      new Vector3(.19, .57, -.30), new Vector3(.09, .98, -.18),
      new Vector3(-.015, 1.01, -.19), new Vector3(-.02, .65, -.51),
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

// Figueiredo's composed rule, one wheel to a step: up, down and up again on
// one side of the body, then over the head to do the same on the other. The
// order and the turns follow tools/studies/composed-rule-1.json, written for
// the right side. The wheels lean further over than Figueiredo's and cut
// right across the front, because the game is seen from above.
type Link = "opening" | "dropping" | "returning" | "crossing";
const nextLink = { opening: "dropping", dropping: "returning", returning: "crossing", crossing: "dropping" } as const;
const highStop = [-1.15, .46] as const, lowStop = [-1.15, -.10] as const;
const chainPalms = (keys: [number, number, number][]) =>
  new CatmullRomCurve3(keys.map(p => new Vector3(...p)), false, "catmullrom", .5);
const highPalms = [-.10, .52, -.42] as [number, number, number], lowPalms = [-.12, .22, -.42] as [number, number, number];
const chain = {
  opening: {
    yaw: [2.16, 2.45, 2.60, 2.30, 1.45, .25, -.80, highStop[0]],
    pitch: [.94, .62, -.10, -.55, -.48, -.05, .30, highStop[1]],
    palms: chainPalms([[.09,.20,-.35], [.18,.42,-.28], [.20,.50,-.27], [.22,.36,-.36], [.18,.27,-.46], [.05,.36,-.53], [-.05,.48,-.48], highPalms]),
  },
  dropping: {
    yaw: [highStop[0], -.40, .60, 1.55, 2.12, 2.25, 1.25, -.10, lowStop[0]],
    pitch: [highStop[1], .08, -.33, -.38, .12, .72, .66, .16, lowStop[1]],
    palms: chainPalms([highPalms, [.02,.62,-.47], [.14,.66,-.46], [.24,.60,-.42], [.27,.52,-.36], [.24,.50,-.36], [.16,.44,-.46], [.02,.30,-.53], lowPalms]),
  },
  returning: {
    yaw: [lowStop[0], -.50, .55, 1.60, 2.35, 2.25, 1.25, -.05, highStop[0]],
    pitch: [lowStop[1], .35, .78, .82, .25, -.42, -.50, -.03, highStop[1]],
    palms: chainPalms([lowPalms, [.0,.34,-.44], [.13,.42,-.38], [.20,.46,-.33], [.26,.50,-.33], [.27,.42,-.42], [.18,.32,-.50], [.03,.36,-.54], highPalms]),
  },
  crossing: {
    yaw: [-highStop[0], 1.45, 1.75, 2.20, 2.55, 2.25, 1.25, -.05, highStop[0]],
    pitch: [highStop[1], .72, .92, .80, .15, -.45, -.50, -.03, highStop[1]],
    palms: chainPalms([[.10,.52,-.42], [.06,.72,-.38], [.08,.84,-.28], [.16,.78,-.26], [.24,.58,-.31], [.27,.42,-.42], [.18,.32,-.50], [.03,.36,-.54], highPalms]),
  },
};
// He draws the sword back and round without hurry, then throws all of its
// weight through the front and lets it run out.
const chainRun = (phase: number) => .42 * MathUtils.smoothstep(phase, 0, .44) + .50 * MathUtils.smootherstep(phase, .27, .74) + .08 * MathUtils.smoothstep(phase, .55, 1);
function along(keys: readonly number[], u: number) {
  const at = u * (keys.length - 1), i = Math.min(Math.floor(at), keys.length - 2), t = at - i;
  const [a, b, c, d] = [keys[Math.max(0, i - 1)], keys[i], keys[i + 1], keys[Math.min(keys.length - 1, i + 2)]];
  return b + .5 * t * (c - a + t * (2 * a - 5 * b + 4 * c - d + t * (3 * (b - c) + d - a)));
}

function sampleArc(keys: typeof rising, channel: "yaw" | "pitch", phase: number, side: number, right: number, left: number) {
  const count = keys[channel].length;
  const along = phase * count;
  const index = Math.min(Math.floor(along), count - 1), t = along - index;
  function value(i: number) {
    if (i === 0) return side > 0 ? right : left;
    if (i === count) return side > 0 ? left : right;
    return (channel === "yaw" ? side : 1) * keys[channel][i];
  }
  // Preserve the original angular velocity at both shared catches.
  const rightSlope = channel === "yaw" ? .285 : .155;
  const leftSlope = channel === "yaw" ? -.385 : .025;
  const delta = channel === "yaw" ? shortest : (n: number) => n;
  const p0 = value(index), next = value(index + 1);
  const step = delta(next - p0), p1 = p0 + step;
  const m0 = index === 0 ? (side > 0 ? rightSlope : leftSlope) : .5 * (delta(p0 - value(index - 1)) + step);
  const m1 = index + 1 === count ? (side > 0 ? leftSlope : rightSlope) : .5 * (step + delta(value(index + 2) - next));
  return p0 + t * (m0 + t * (3 * (p1 - p0) - 2 * m0 - m1 + t * (2 * (p0 - p1) + m0 + m1)));
}

// Working room for one hand or blade solve.
const before = new Vector3(), ahead = new Vector3();
const center = new Vector3(), axis = new Vector3(), grip = new Vector3(), travel = new Vector3(), inverse = new Quaternion();

// One deliberate attack per crossing. At the outside shoulder the horizontal
// motion turns around, but the blade and hands are already travelling upwards.
export const wheelingStroke = {
  phase: num(), pass: int(), yawRate: num(), facing: num(), target: num(), lowTarget: num(), flank: sign(),
  clock: num(), spinStart: num(), spinBearing: num(), spinWeight: num(),
  attack: name("falling", "rising", "spinning", "chained"), queued: maybeName("falling", "rising", "spinning", "chained"),
  // Whether cuts to the front follow the composed rule, which part of it this
  // one is, and the side of the body that it goes round.
  chaining: flag(), link: name("opening", "dropping", "returning", "crossing"), hand: sign(),
  // How far towards the guard the sword had gone when a late press caught it.
  loose: num(),
  inputFacing: num(), inputHeading: num(), inputAge: num(), rate: num(), linkWeight: num(),
  aimLead: num(), aimLeadRate: num(), lastPoseTime: maybe(), lastGrip: vec3(), lastAxis: vec3(), lastEdge: vec3(),
  roll: num(), rearStep: flag(true),
};
export type WheelingStroke = Columns<typeof wheelingStroke>;

export function wheelAimHeading(wheel: WheelingStroke, e: number) { return wheel.target[e]; }
// Follow the target during preparation, then commit through contact
// even if the enemy is killed or steps out of the way.
export function wheelPreparingCut(wheel: WheelingStroke, e: number) { return wheel.phase[e] < .4; }
export function aimWheelHeight(wheel: WheelingStroke, e: number, depth: number, dt: number) {
  if (wheelPreparingCut(wheel, e)) wheel.lowTarget[e] = MathUtils.damp(wheel.lowTarget[e], depth, 24, dt);
}
export function wheelLowCut(wheel: WheelingStroke, e: number) {
  if (!wheel.lowTarget[e]) return 0;
  const load = MathUtils.smootherstep(wheel.phase[e], .10, .46)
    * (1 - MathUtils.smootherstep(wheel.phase[e], .64, .92));
  // Rising strokes already travel through a low target from below.
  return wheel.lowTarget[e] * load * (wheelRising(wheel, e) ? .16 : wheelPassing(wheel, e) ? .72 : wheelChained(wheel, e) ? .6 : 1);
}
export function wheelSpinning(wheel: WheelingStroke, e: number) { return wheel.attack.of(e) === "spinning"; }
export function wheelChained(wheel: WheelingStroke, e: number) { return wheel.attack.of(e) === "chained"; }
export function wheelPassing(wheel: WheelingStroke, e: number) { return wheel.rearStep[e] && wheelSpinning(wheel, e); }
export function wheelTurnArc(wheel: WheelingStroke, e: number) { return wheelPassing(wheel, e) ? Math.abs(wheel.spinBearing[e]-wheel.spinStart[e]) : wheelSpinning(wheel, e) ? tau : 0; }
export function wheelStepHeading(wheel: WheelingStroke, e: number) { return wheelPassing(wheel, e) ? wheel.spinBearing[e] : wheel.facing[e]; }
// Mid-pass corrections need a footfall even when the heading change is
// too small to warrant a full spinning step. Ignore the opening windup.
export function wheelAdjustmentArc(wheel: WheelingStroke, e: number) {
  return !wheelSpinning(wheel, e) && (wheel.pass[e] > 0 || wheel.phase[e] > .18)
    ? Math.abs(wheel.target[e] - wheel.facing[e]) : 0;
}
// The strokes that swing from one guard to the other.
const authored = (wheel: WheelingStroke, e: number) => wheel.attack.of(e) as Exclude<Attack, "chained">;
export function wheelRising(wheel: WheelingStroke, e: number) { return wheel.attack.of(e) === "rising" || wheelChained(wheel, e) && wheel.link.of(e) !== "dropping"; }
function wheelContact(wheel: WheelingStroke, e: number) { return wheelPassing(wheel, e) ? .59 : wheelSpinning(wheel, e) ? .5 : wheelChained(wheel, e) ? .56 : wheelRising(wheel, e) ? .534 : .558; }
export function wheelImpactPulse(wheel: WheelingStroke, e: number) {
  const offset = (wheel.phase[e] - wheelContact(wheel, e)) / .135;
  return Math.max(0, 1 - offset * offset) ** 2;
}
export function wheelChestAim(wheel: WheelingStroke, e: number) { return wheel.aimLead[e] * wheelHandWeight(wheel, e); }
export function wheelPalmRoll(wheel: WheelingStroke, e: number) { return .45 * Math.sin(wheel.roll[e]); }
// How far a chained cut is from the wheel itself and in the guard on either
// side of it. A cut that nothing follows ends in the guard. A late press
// catches the sword on its way there.
function chainGuard(wheel: WheelingStroke, e: number) {
  const phase = wheel.phase[e];
  if (phase > .5) return MathUtils.smootherstep(phase, .72, 1) * (wheel.queued.of(e) && wheel.queued.of(e) !== "chained" ? 1 : 1 - wheel.linkWeight[e]);
  return wheel.loose[e] * (1 - MathUtils.smootherstep(phase, 0, .35));
}
function chainDirection(wheel: WheelingStroke, e: number, u: number, out: Vector3) {
  const keys = chain[wheel.link.of(e)], yaw = wheel.hand[e] * along(keys.yaw, u), pitch = along(keys.pitch, u);
  return out.set(Math.sin(yaw) * Math.cos(pitch), Math.sin(pitch), -Math.cos(yaw) * Math.cos(pitch));
}
// Across the plane that the point is travelling in.
function chainNormal(wheel: WheelingStroke, e: number, out: Vector3) {
  const u = MathUtils.clamp(chainRun(wheel.phase[e]), .06, .94);
  return out.crossVectors(chainDirection(wheel, e, u - .06, before), chainDirection(wheel, e, u + .06, ahead)).normalize();
}
export function poseWheelGrip(wheel: WheelingStroke, e: number, wrist: Vector3, bladeInChest: Vector3, handSpacing: number, side: number) {
  if (wheelChained(wheel, e)) {
    chain[wheel.link.of(e)].palms.getPoint(chainRun(wheel.phase[e]), center);
    center.x *= wheel.hand[e];
    center.lerp(wheel.phase[e] > .5 === side > 0 ? leftCatch : rightCatch, chainGuard(wheel, e));
    center.y -= .085 * wheelLowCut(wheel, e);
    wrist.lerp(center.addScaledVector(bladeInChest, handSpacing / 2), wheelHandWeight(wheel, e));
    return;
  }
  const path = wheelPassing(wheel, e) ? (side>0 ? passingRight : passingLeft)
    : (side > 0 ? fromRight : fromLeft)[authored(wheel, e)].palms;
  path.getPoint((1 + wheel.phase[e] * (path.points.length - 3)) / (path.points.length - 1), center);
  center.y -= .085 * wheelLowCut(wheel, e);
  // IK expects the palm nearest the guard, not the midpoint of the grip.
  wrist.lerp(center.addScaledVector(bladeInChest, handSpacing / 2), wheelHandWeight(wheel, e));
}
// Linked cuts retain the grip, but meet at the same body pose on both
// sides of a pass boundary, regardless of which stroke comes next.
export function wheelStrokeWeight(wheel: WheelingStroke, e: number) {
  return MathUtils.smootherstep(wheel.phase[e], 0, .16) * (1 - MathUtils.smootherstep(wheel.phase[e], .8, 1));
}
export function wheelHandWeight(wheel: WheelingStroke, e: number) { return MathUtils.lerp(wheelStrokeWeight(wheel, e), 1, wheel.linkWeight[e]); }

export function beginWheel(wheel: WheelingStroke, e: number, facing: number, heading: number, side: number, rearStep = true, chaining = false) {
  wheel.rearStep[e] = Number(rearStep);
  wheel.facing[e] = wheel.inputFacing[e] = wheel.target[e] = facing;
  wheel.inputHeading[e] = heading;
  wheel.flank[e] = side;
  wheel.chaining[e] = Number(chaining);
  wheel.link.set(e, "opening");
  wheel.loose[e] = 0;
  wheel.hand[e] = side;
  wheel.attack.set(e, chooseAttack(wheel, e, facing, heading));
  beginWheelPass(wheel, e, heading);
}

function chooseAttack(wheel: WheelingStroke, e: number, facing: number, heading: number): Attack {
  const attack = directionalAttack(facing, heading);
  return wheel.chaining[e] && attack !== "spinning" ? "chained" : attack;
}
// Whether the next cuts follow the rule. One that is already waiting its turn
// changes with it, as long as the sword is not yet on its way there.
export function chainWheel(wheel: WheelingStroke, e: number, chaining: boolean) {
  wheel.chaining[e] = Number(chaining);
  if (wheel.queued.of(e) === "chained" && !chaining && wheel.phase[e] < .7)
    wheel.queued.set(e, directionalAttack(wheel.inputFacing[e], wheel.inputHeading[e]));
}
// Take up the rule where the last cut left it, or begin it from this guard.
function setAttack(wheel: WheelingStroke, e: number, attack: Attack, follows: boolean) {
  const fromGuard = follows && !wheelChained(wheel, e);
  const link: Link = follows && wheelChained(wheel, e) ? nextLink[wheel.link.of(e)] : "opening";
  wheel.attack.set(e, attack);
  if (attack !== "chained") return;
  if (link === "opening") wheel.hand[e] = wheel.flank[e];
  else if (link === "crossing") wheel.hand[e] *= -1;
  wheel.link.set(e, link);
  wheel.loose[e] = link === "opening" ? Number(fromGuard) : 1 - wheel.linkWeight[e];
}

function beginWheelPass(wheel: WheelingStroke, e: number, heading: number) {
  wheel.target[e] = wheel.facing[e] + shortest(heading - wheel.facing[e]);
  if (!wheelSpinning(wheel, e)) return;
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
  wheel.queued.set(e, chooseAttack(wheel, e, wheel.inputFacing[e], heading));
  // Finish the active orbit before starting another. A direct follow-up
  // can steer a direct swing, but must never spend the next spin early.
  if (!wheelSpinning(wheel, e) && wheel.queued.of(e) !== "spinning")
    wheel.target[e] = wheel.facing[e] + shortest(heading - wheel.facing[e]);
}

export function steerWheel(wheel: WheelingStroke, e: number, change: number) {
  wheel.inputHeading[e] += change;
  const next = wheel.queued.of(e) !== undefined;
  if (wheel.inputAge[e] < .1) {
    const attack = chooseAttack(wheel, e, wheel.inputFacing[e], wheel.inputHeading[e]);
    if (attack !== (wheel.queued.of(e) ?? wheel.attack.of(e))) {
      if (next) {
        wheel.queued.set(e, attack);
        if (!wheelSpinning(wheel, e) && attack !== "spinning")
          wheel.target[e] = wheel.facing[e] + shortest(wheel.inputHeading[e] - wheel.facing[e]);
      } else {
        setAttack(wheel, e, attack, false);
        beginWheelPass(wheel, e, wheel.inputHeading[e]);
      }
      return;
    }
  }
  if (next && (wheelSpinning(wheel, e) || wheel.queued.of(e) === "spinning")) return;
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
  wheel.phase[e] = wheel.clock[e]+.52*t*Math.max(0,1-(t/.175)**2)**4;
  const u=MathUtils.smootherstep(wheel.clock[e],.035,.76);
  const steerRoom=1-MathUtils.smoothstep(wheel.clock[e],.24,.45);
  const rear=wheel.spinStart[e]+wheel.flank[e]*Math.PI;
  const bearing=MathUtils.clamp(wheel.target[e],rear-(Math.PI-spinningFrom),rear+(Math.PI-spinningFrom));
  const correction=MathUtils.clamp(bearing-wheel.spinBearing[e],-3*dt,3*dt);
  wheel.spinBearing[e] += steerRoom*correction;
  const yaw=MathUtils.lerp(wheel.spinStart[e],wheel.spinBearing[e],u);
  wheel.yawRate[e] = dt>0 ? (yaw-wheel.facing[e])/dt : 0;
  wheel.facing[e] = yaw;
  wheel.spinWeight[e] = MathUtils.smoothstep(Math.abs(wheel.yawRate[e]),.35,5);
}

export function wheelTurnSettled(wheel: WheelingStroke, e: number) { return wheelSpinning(wheel, e) ? wheel.phase[e] >= .94 : Math.abs(wheel.target[e] - wheel.facing[e]) < .02 && Math.abs(wheel.yawRate[e]) < .24; }

export function advanceWheel(wheel: WheelingStroke, e: number, dt: number, carry: number, brace: number, pivotPush = 0) {
  wheel.inputAge[e] += dt;
  // Keep the stance loaded between passes. Late clicks blend in over time.
  const linking = (wheel.queued.of(e) && wheel.phase[e] > .65) || (wheel.pass[e] > 0 && wheel.phase[e] < .12);
  wheel.linkWeight[e] = MathUtils.damp(wheel.linkWeight[e], Number(linking), 17, dt);
  // A spin carries its own pivot. Only a direct cut needs to wait for
  // the hips to catch a wide change in bearing.
  const gathering = 1 - MathUtils.smootherstep(wheel.phase[e], .40, .54);
  const turning = MathUtils.smoothstep(Math.abs(wheel.target[e] - wheel.facing[e]), .35, 1.9);
  const cadence = (1 + .10 * pivotPush) / (1.12 - .17 * carry + .07 * brace);
  const cruise = cadence * (wheelSpinning(wheel, e) ? .86 : 1 - .54 * gathering * turning);
  const acceleration = 3.6 * cadence * cadence;
  const remaining = 1 - wheel.clock[e];
  const targetRate = wheel.queued.of(e) ? cruise : Math.min(cruise, Math.sqrt(2 * acceleration * remaining));
  const oldRate = wheel.rate[e];
  wheel.rate[e] += MathUtils.clamp(targetRate - oldRate, -acceleration * dt, acceleration * dt);
  wheel.clock[e] += .5 * (oldRate + wheel.rate[e]) * dt;
  if (wheel.clock[e] >= 1) {
    const queued = wheel.queued.of(e);
    if (queued) {
      const newOrbit = wheelSpinning(wheel, e) || queued === "spinning";
      wheel.clock[e] -= 1;
      wheel.flank[e] *= -1;
      wheel.pass[e]++;
      wheel.lowTarget[e] = 0;
      setAttack(wheel, e, wheel.rearStep[e] && newOrbit ? chooseAttack(wheel, e, wheel.facing[e], wheel.inputHeading[e]) : queued, true);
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
  wheel.phase[e] = wheel.clock[e] + t * burst * (wheelRising(wheel, e) ? .56 : .90);

  const error = wheel.target[e] - wheel.facing[e];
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
  const lead = MathUtils.clamp(wheel.target[e] - wheel.facing[e] - .06 * wheel.yawRate[e], -.65, .65);
  const rate = MathUtils.clamp(12 * (lead - wheel.aimLead[e]), -4, 4);
  wheel.aimLeadRate[e] = MathUtils.damp(wheel.aimLeadRate[e], rate, 20, dt);
  wheel.aimLead[e] += wheel.aimLeadRate[e] * dt;
}

export function wheelBlade(wheel: WheelingStroke, e: number, out: Vector3, side: number, rightYaw: number, rightPitch: number) {
  if (wheelChained(wheel, e)) {
    const keys = chain[wheel.link.of(e)], u = chainRun(wheel.phase[e]), guard = chainGuard(wheel, e);
    const right = wheel.phase[e] > .5 !== side > 0;
    // The rule opens from whichever guard he stands in.
    const opening = wheel.link.of(e) === "opening" ? 1 - MathUtils.smootherstep(u, 0, .3) : 0;
    const yaw = MathUtils.lerp(wheel.hand[e] * along(keys.yaw, u) + opening * ((right ? rightYaw : leftBladeGuard.yaw) - wheel.hand[e] * keys.yaw[0]),
      right ? rightYaw : leftBladeGuard.yaw, guard) - wheelChestAim(wheel, e);
    const pitch = MathUtils.lerp(along(keys.pitch, u) + opening * ((right ? rightPitch : leftBladeGuard.pitch) - keys.pitch[0]),
      right ? rightPitch : leftBladeGuard.pitch, guard) - .36 * wheelLowCut(wheel, e) * MathUtils.smoothstep(Math.cos(yaw), 0, .75);
    return out.set(Math.sin(yaw) * Math.cos(pitch), Math.sin(pitch), -Math.cos(yaw) * Math.cos(pitch));
  }
  const keys = wheelPassing(wheel, e) ? stepThrough : profiles[authored(wheel, e)];
  const yaw = sampleArc(keys, "yaw", wheel.phase[e], side, rightYaw, leftBladeGuard.yaw);
  const loopPitch = sampleArc(keys, "pitch", wheel.phase[e], side, rightPitch, leftBladeGuard.pitch);
  const normal = (side > 0 ? fromRight : fromLeft)[authored(wheel, e)].normal;
  const cutPitch = Math.atan((normal.z * Math.cos(yaw) - normal.x * Math.sin(yaw)) / normal.y);
  const exit = 1 - MathUtils.smootherstep(wheel.phase[e], .64, .78);
  const basePitch = wheelSpinning(wheel, e) ? loopPitch : MathUtils.lerp(loopPitch, cutPitch, exit * MathUtils.smootherstep(Math.cos(yaw), .15, .68));
  const pitch = basePitch - .36 * wheelLowCut(wheel, e) * MathUtils.smoothstep(Math.cos(yaw), 0, .75);
  const steeredYaw = yaw - wheelChestAim(wheel, e);
  return out.set(Math.sin(steeredYaw) * Math.cos(pitch), Math.sin(pitch), -Math.cos(steeredYaw) * Math.cos(pitch));
}

export function alignWheelEdge(wheel: WheelingStroke, e: number, weapon: Joint, basis: Quaternion, blade: Vector3, tip: number, side: number, time: number) {
  // The rig already solved the hands, ground clearance and body pivot.
  // Measure the outer blade's travel including all three, in the blade frame.
  weapon.updateWorldMatrix(true, false);
  grip.setFromMatrixPosition(weapon.matrixWorld);
  axis.setFromMatrixColumn(weapon.matrixWorld, 1).normalize();
  const dt = time - ((missing(wheel.lastPoseTime[e]) ? time : wheel.lastPoseTime[e]));
  if (dt > 0) {
    const chained = wheelChained(wheel, e), queued = wheel.queued.of(e);
    if (chained) chainNormal(wheel, e, travel);
    else travel.copy((side > 0 ? fromRight : fromLeft)[authored(wheel, e)].normal);
    if (queued && queued !== "chained" && !chained) {
      const next = (side > 0 ? fromLeft : fromRight)[queued];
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

export function wheelRaisedHilt(wheel: WheelingStroke, e: number) {
  if (wheelPassing(wheel, e)) return MathUtils.smootherstep(wheel.phase[e],.08,.35)*(1-MathUtils.smootherstep(wheel.phase[e],.40,.61));
  if (wheelSpinning(wheel, e)) return 0;
  if (wheelChained(wheel, e)) {
    const link = wheel.link.of(e), high = link === "crossing" ? 1 : link === "dropping" ? .45 : .2;
    return high * MathUtils.smootherstep(wheel.phase[e], .04, .22) * (1 - MathUtils.smootherstep(wheel.phase[e], .28, .52));
  }
  return MathUtils.smootherstep(wheel.phase[e], .06, .30) * (1 - MathUtils.smootherstep(wheel.phase[e], .42, .70));
}
export function wheelTransfer(wheel: WheelingStroke, e: number) { return MathUtils.smootherstep(wheel.phase[e], .23, .58); }
// How far the hips and the chest are turned after the sword. Cuts from guard
// to guard turn from one side to the other. A chained cut may come from the
// side where the last one ended, so he turns back first to load it.
export function wheelTwist(wheel: WheelingStroke, e: number, side: number, chest: boolean) {
  const a = wheel.phase[e], { smootherstep, lerp } = MathUtils;
  if (!wheelChained(wheel, e))
    return side * (chest ? -.37 + 1.06 * smootherstep(a, .34, .62) - .32 * smootherstep(a, .66, .95) : -.37 + .81 * smootherstep(a, .14, .45) - .07 * smootherstep(a, .66, .95));
  const link = wheel.link.of(e), hand = wheel.hand[e], guard = chainGuard(wheel, e);
  const from = link === "opening" ? -.37 * side : lerp(link === "crossing" ? -.37 * hand : .37 * hand, -.37 * side, wheel.loose[e]);
  const loaded = lerp(from, hand * (chest ? -.50 : -.24), smootherstep(a, .02, .36));
  const through = lerp(loaded, hand * (chest ? .69 : .38), chest ? smootherstep(a, .36, .62) : smootherstep(a, .28, .62));
  return lerp(through, lerp(hand, side, a > .5 ? guard : 0) * .37, smootherstep(a, .66, .95));
}
// Between chained cuts nobody gathers their feet. The one behind only comes up
// once it is clear that nothing follows.
export function wheelGather(wheel: WheelingStroke, e: number) {
  return MathUtils.smoothstep(wheel.phase[e], .68, .97) * (wheel.queued.of(e) && wheel.queued.of(e) !== "chained" ? 1 : 1 - wheel.linkWeight[e]);
}
// The right hand leads on the grip, so on that side the blade would fall
// through its own elbow. It lifts to let the sword by underneath.
export function wheelElbowLift(wheel: WheelingStroke, e: number) {
  if (!wheelChained(wheel, e) || wheel.link.of(e) === "opening" || wheel.hand[e] < 0) return 0;
  const phase = wheel.phase[e];
  if (wheel.link.of(e) === "dropping") return MathUtils.smootherstep(phase, 0, .14) * (1 - MathUtils.smootherstep(phase, .32, .52));
  return MathUtils.smootherstep(phase, .12, .32) * (1 - MathUtils.smootherstep(phase, .46, .68));
}
export function wheelSettle(wheel: WheelingStroke, e: number) { return MathUtils.smootherstep(wheel.phase[e], .38, .62) * (1 - MathUtils.smootherstep(wheel.phase[e], .66, .94)); }
export function wheelReach(wheel: WheelingStroke, e: number) { return Math.sin(Math.PI * wheel.phase[e]) ** 2; }

