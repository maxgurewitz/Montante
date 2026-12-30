import { MathUtils, Matrix4, Quaternion, Vector3 } from "three";
import { cyclopsEye, cyclopsHeights, cyclopsHinge, cyclopsLimbs, cyclopsSkin, panelAt, socketAt, type CyclopsPart } from "./cyclopsSculpt";
import { forearmRoll, type Measure, type Posture, sideOf } from "./cyclopsPosture";
import { Bones, Skeleton, type Joint, type JointShape, type JointTable } from "./skeleton";
import { groundY } from "./world";

// The skeleton of the Mistaken Cyclops, and how a posture bends it. He looks
// along +Z and his left is +X. Index 0 is his left hand and foot, 1 his right.
//
// The joints follow from a posture. His feet stay where they were put down, so
// the legs bend by themselves.
const { sin, cos, PI, max, min, acos, hypot } = Math;
const { clamp, lerp, smoothstep: smooth } = MathUtils;

// ---- The parts
const h = cyclopsHeights, l = cyclopsLimbs;
class PartShape implements JointShape {
  readonly at: Vector3;
  constructor(readonly name: string, readonly parent: number, at: readonly number[], readonly part?: CyclopsPart, readonly side = 1,
    readonly order: JointShape["order"] = "YXZ") { this.at = new Vector3(...at); }
  get skin() { return this.part && this.touchable ? cyclopsSkin(this.part, this.side) : undefined; }
  // Cloth, horn and what is inside him are not for the sword.
  get touchable() { return !["panel", "cords", "skull", "tusks"].includes(this.name); }
}
const shapes: PartShape[] = [];
const names: Record<string, number> = {};
function add(name: string, parent: string | undefined, at: readonly number[], part?: CyclopsPart, side = 1) {
  names[name] = shapes.length;
  shapes.push(new PartShape(name, parent === undefined ? -1 : names[parent], at, part, side));
}
add("root", undefined, [0, 0, 0]);
add("hips", "root", [0, h.hips, 0], "hips");
add("spine", "hips", [0, h.spine - h.hips, 0], "spine");
add("chest", "spine", [0, h.chest - h.spine, 0], "chest");
add("neck", "chest", [0, h.neck - h.chest, 0], "neck");
add("head", "neck", [0, h.head - h.neck, .10], "head");
add("skull", "head", [0, 0, 0], "skull");
add("tusks", "head", [0, 0, 0], "tusks");
add("eye", "head", cyclopsEye, "eye");
add("upperLid", "head", cyclopsEye, "upperLid");
add("lowerLid", "head", cyclopsEye, "lowerLid");
add("jaw", "head", cyclopsHinge, "jaw");
for (const i of [0, 1]) add(`ear-${i}`, "head", [sideOf(i) * .55, .82, .02], "ear", sideOf(i));
for (let i = 0; i < l.trunkLinks; i++) add(`trunk-${i}`, i ? `trunk-${i - 1}` : "head", i ? [0, -l.trunkLink, 0] : socketAt.trunk, `trunk${i}`);
for (const i of [0, 1]) {
  const side = sideOf(i);
  add(`upperArm-${i}`, "chest", [side * socketAt.shoulder[0], socketAt.shoulder[1] - h.chest, socketAt.shoulder[2]], "upperArm", side);
  add(`forearm-${i}`, `upperArm-${i}`, [0, -l.upperArm, 0], "forearm", side);
  add(`hand-${i}`, `forearm-${i}`, [0, -l.forearm, 0], "hand", side);
  add(`knuckles-${i}`, `hand-${i}`, [0, -l.palm, 0], "knuckles", side);
  add(`fingertips-${i}`, `knuckles-${i}`, [0, -l.knuckle, 0], "fingertips", side);
  add(`thumb-${i}`, `hand-${i}`, [side * .27, -.20, .07], "thumb", side);
}
for (const i of [0, 1]) {
  const side = sideOf(i);
  add(`thigh-${i}`, "hips", [side * l.hip, -.04, 0], "thigh", side);
  add(`shin-${i}`, `thigh-${i}`, [0, -l.thigh, 0], "shin", side);
  add(`foot-${i}`, `shin-${i}`, [0, -l.shin, 0], "foot", side);
}
for (let i = 0; i < l.tailLinks; i++) add(`tail-${i}`, i ? `tail-${i - 1}` : "hips", i ? [0, -l.tailLink, 0] : [0, .92, -.52], `tail${i}`);
add("panel", "hips", panelAt, "panel");
add("cords", "hips", [panelAt[0], panelAt[1] + .02, panelAt[2] - .02], "cords");
export const cyclopsSkeleton = new Skeleton<PartShape>(shapes);
const both = <P>(parts: readonly P[], name: string) => [parts[names[`${name}-0`]], parts[names[`${name}-1`]]] as const;
// The same parts by name, on the joints of the rules or the meshes of the screen.
export function cyclopsParts<P>(parts: readonly P[]) {
  const one = (name: string) => parts[names[name]], row = (name: string, count: number) => Array.from({ length: count }, (_, i) => one(`${name}-${i}`));
  return {
    root: one("root"), hips: one("hips"), spine: one("spine"), chest: one("chest"), neck: one("neck"), head: one("head"),
    skull: one("skull"), tusks: one("tusks"), eye: one("eye"), upperLid: one("upperLid"), lowerLid: one("lowerLid"), jaw: one("jaw"),
    ears: both(parts, "ear"), trunk: row("trunk", l.trunkLinks), upperArms: both(parts, "upperArm"), forearms: both(parts, "forearm"),
    hands: both(parts, "hand"), knuckles: both(parts, "knuckles"), fingertips: both(parts, "fingertips"), thumbs: both(parts, "thumb"),
    thighs: both(parts, "thigh"), shins: both(parts, "shin"), feet: both(parts, "foot"), tail: row("tail", l.tailLinks),
    panel: one("panel"), cords: one("cords"),
  };
}

// ---- The joints
const v = (x = 0, y = 0, z = 0) => new Vector3(x, y, z);
const worldUp = v(0, 1, 0), basis = new Matrix4();
const shoulder = v(), reach = v(), elbow = v(), pole = v(), along = v(), front = v(), across = v(), point = v();
const turned = new Quaternion(), above = new Quaternion(), wanted = new Quaternion();
// Point a joint's −Y down `direction`, with its +Z as near to `ahead` as it goes.
function hang(joint: Joint, direction: Vector3, ahead: Vector3) {
  along.copy(direction).normalize();
  front.copy(ahead).addScaledVector(along, -ahead.dot(along));
  if (front.lengthSq() < 1e-8) front.set(0, 0, 1).addScaledVector(along, -along.z);
  front.normalize();
  along.negate();
  across.crossVectors(along, front);
  wanted.setFromRotationMatrix(basis.makeBasis(across, along, front));
  joint.parent!.getWorldQuaternion(above).invert();
  joint.quaternion.copy(above.multiply(wanted));
  joint.updateWorldMatrix(false, false);
}
// Two bones from a socket to `target`, bent towards `pole`. Returns the bend.
function bend(upper: Joint, target: Vector3, a: number, b: number, toward: Vector3, straight = .995) {
  upper.getWorldPosition(shoulder);
  reach.subVectors(target, shoulder);
  const distance = clamp(reach.length(), .34 * (a + b), (a + b) * straight);
  reach.normalize();
  pole.copy(toward).addScaledVector(reach, -toward.dot(reach)).normalize();
  const open = acos(clamp((a * a + distance * distance - b * b) / (2 * a * distance), -1, 1));
  elbow.copy(reach).multiplyScalar(cos(open) * a).addScaledVector(pole, sin(open) * a);
  return PI - acos(clamp((a * a + b * b - distance * distance) / (2 * a * b), -1, 1));
}

// A palm can turn from facing the way the elbow folds, through his side, to
// facing the other way, and no further. A wrist bends less than a right angle.
// The screen spreads the first of these along the forearm.
export const palmTurns = { out: .20, in: -2.75 } as const, wristBends = 1.25;
function wristLimits(q: Quaternion, side: number) {
  let roll = hypot(q.y, q.w) > .02 ? forearmRoll(q) * side : 0;
  above.copy(q).multiply(turned.setFromAxisAngle(worldUp, -roll * side));
  // Halfway round the back is nearer to the end that it can reach.
  if (roll > palmTurns.out + .5 * (2 * PI - palmTurns.out + palmTurns.in)) roll -= 2 * PI;
  roll = clamp(roll, palmTurns.in, palmTurns.out);
  if (above.w < 0) above.set(-above.x, -above.y, -above.z, -above.w);
  const bent = 2 * acos(min(1, above.w));
  if (bent > wristBends) above.slerp(turned.identity(), 1 - wristBends / bent);
  q.copy(above).multiply(turned.setFromAxisAngle(worldUp, roll * side));
}

// How blows push him out of his posture. Turns of his back and his head are
// added to it. His hips and feet move by so many metres, as seen from the ground
// between his feet, so whichever foot was not struck stays planted.
export const joltedParts = ["hips", "spine", "chest", "neck", "head", "trunk"] as const;
export class Jolt {
  readonly turns = Object.fromEntries(joltedParts.map(name => [name, v()])) as Record<typeof joltedParts[number], Vector3>;
  readonly shift = v();
  // How far either arm swings out from his side and ahead, and how much more
  // its elbow folds, in radians.
  readonly arms = [v(), v()] as const;
  readonly feet = [v(), v()] as const;
  clear() { for (const each of [...Object.values(this.turns), this.shift, ...this.arms, ...this.feet]) each.set(0, 0, 0); }
}

export class CyclopsRig {
  readonly bones: Bones;
  readonly parts: ReturnType<typeof cyclopsParts<Joint>>;
  constructor(table?: JointTable, first?: number, at?: Vector3) {
    this.bones = new Bones(cyclopsSkeleton, table, first, at);
    this.parts = cyclopsParts(this.bones.joints);
  }
  // `feet` are where his ankles would be on the ground, in the world. `time`
  // only moves his breath and what hangs from him.
  pose(yaw: number, posture: Posture, feet: readonly { at: Vector3; yaw: number; pitch: number }[], time: number, effort = 0, jolt?: Jolt) {
    const { parts } = this, p = (name: Measure) => posture.get(name);
    this.bones.rest();
    const { root, hips, spine, chest, neck, head, eye, upperLid, lowerLid, jaw, ears, trunk, tail } = parts;
    root.rotation.set(0, yaw, 0);
    const breath = sin(time * (1.35 + 1.5 * effort)), lean = p("lean"), twist = p("twist"), tilt = p("tilt");
    hips.position.set(p("aside"), h.hips - .05 - p("crouch"), p("ahead") - .20 * lean);
    hips.rotation.set(.30 * lean, .22 * twist, .35 * tilt);
    spine.rotation.set(.38 * lean, .34 * twist, .35 * tilt);
    chest.rotation.set(.34 * lean + .012 * breath, .44 * twist, .30 * tilt);
    const swell = 1 + (.007 + .008 * effort) * breath;
    spine.swell.set(swell, 1, swell);
    // His face stays level while his back bends, unless he bows it.
    const nod = p("nod") - .72 * lean, look = clamp(p("look"), -1.35, 1.35);
    neck.rotation.set(.46 * nod + .10, .42 * look, .4 * p("cock"));
    head.rotation.set(.54 * nod - .06 - .008 * breath, .58 * look, .6 * p("cock"));
    const lid = p("lid");
    upperLid.rotation.set(lerp(.10, -.62, clamp(lid, 0, 1.15)), 0, 0);
    lowerLid.rotation.set(lerp(-.02, .36, clamp(lid, 0, 1.15)), 0, 0);
    eye.rotation.set(0, 0, 0);
    jaw.rotation.set(.52 * p("jaw"), 0, 0);
    ears.forEach((ear, i) => ear.rotation.set(0, sideOf(i) * (.10 - .70 * p("ears") + .04 * sin(time * .9 + i * 2)), sideOf(i) * .10 * p("ears")));

    // The trunk hangs whichever way his face points, and is never quite still.
    // It lifts through its first three links, so that his lip is not torn.
    const idle = 1 - min(1, p("lift") * .8), hung = -.30 * lean - .5 * nod;
    trunk.forEach((link, i) => {
      const t = i / (trunk.length - 1), tip = max(0, (t - .55) / .45);
      const sway = idle * .055 * sin(time * 1.25 - i * .55), drift = idle * .035 * sin(time * .83 - i * .5);
      if (!i) {
        link.rotation.set(-.42 - .5 * p("lift") + clamp(hung, -.8, .8), p("swing"), drift);
        link.scale.setScalar(p("stretch"));
      } else link.rotation.set((i === 1 ? .22 : i === 2 ? .20 : 0) * idle - (i === 1 ? .28 : i === 2 ? .22 : 0) * p("lift") - p("curl") - .42 * p("tip") * tip * tip + sway * t, 0, p("sweep") + drift);
    });
    if (jolt) for (const link of trunk) { link.rotation.x += jolt.turns.trunk.x; link.rotation.z += jolt.turns.trunk.z; }
    tail.forEach((link, i) => {
      // It leaves his back above the belt, and arches out over the knot.
      if (!i) link.rotation.set(1.02 + p("tail") + .30 * lean, 0, p("wag") + .10 * sin(time * 1.1));
      else link.rotation.set([0, -.30, -.42, -.40][i] + .05 * sin(time * 1.4 - i), 0, .8 * p("wag") + (.10 + .06 * i) * sin(time * 1.1 - i * .8));
    });
    root.updateMatrixWorld();

    // Arms. An elbow points back and out.
    for (const i of [0, 1]) {
      const { wrist, fingers, palm } = posture.hands[i], side = sideOf(i), upper = parts.upperArms[i], fore = parts.forearms[i], hand = parts.hands[i];
      const target = root.localToWorld(reachHand.copy(wrist));
      // His elbows point back and a little out while his arms hang, down when he
      // reaches ahead, and out to the sides once his hands are over his head.
      chest.getWorldQuaternion(turned);
      const from = upper.getWorldPosition(shoulder), over = reach.subVectors(target, from).normalize().dot(across.set(0, 1, 0).applyQuaternion(turned));
      const up = smooth(over, .05, .8);
      const way = elbowWay.set(side * lerp(.42, .95, up), lerp(-.80, -.10, up), lerp(-.62, .30, up)).applyQuaternion(turned);
      const fold = bend(upper, target, l.upperArm, l.forearm, way);
      // The crease of the elbow looks the way the forearm folds.
      hang(upper, elbow, creaseWay.copy(way).negate());
      fore.rotation.set(-fold, 0, 0);
      fore.updateWorldMatrix(false, false);
      hang(hand, reachHand.copy(fingers).applyQuaternion(root.quaternion), creaseWay.copy(palm).applyQuaternion(root.quaternion));
      wristLimits(hand.quaternion, side);
      const grip = p(i ? "grip1" : "grip0");
      parts.knuckles[i].rotation.set(lerp(.06, -1.45, grip), 0, 0);
      parts.fingertips[i].rotation.set(lerp(.02, -1.75, grip), 0, 0);
      parts.thumbs[i].rotation.set(lerp(-.05, -.95, grip), side * lerp(.1, -.7, grip), side * lerp(.70, .05, grip));
    }
    // A blow comes after that. His arms ride along with his chest, and never
    // reach for where they would have been.
    if (jolt) {
      for (const i of [0, 1]) {
        const { x, y, z } = jolt.arms[i], side = sideOf(i), upper = parts.upperArms[i], fore = parts.forearms[i];
        chest.getWorldQuaternion(turned).invert().multiply(root.quaternion);
        swung.set(-z, 0, x * side).applyQuaternion(turned);
        // Over his head there is less room for it.
        const hangs = smooth(-fore.getWorldPosition(shoulder).sub(upper.getWorldPosition(elbow)).y / l.upperArm, -.4, .6);
        const angle = swung.multiplyScalar(lerp(.3, 1, hangs)).length();
        if (angle > 1e-5) upper.quaternion.premultiply(turned.setFromAxisAngle(swung.divideScalar(angle), angle));
        fore.rotation.x = max(-2.3, fore.rotation.x - y);
      }
      hips.position.add(jolt.shift);
      for (const [joint, { x, y, z }] of [[hips, jolt.turns.hips], [spine, jolt.turns.spine], [chest, jolt.turns.chest], [neck, jolt.turns.neck], [head, jolt.turns.head]] as const) {
        joint.rotation.x += x; joint.rotation.y += y; joint.rotation.z += z;
      }
    }
    root.updateMatrixWorld();

    // Legs. A knee bends forwards and a little outwards.
    for (const i of [0, 1]) {
      const { at, yaw: turn, pitch } = feet[i], thigh = parts.thighs[i], shin = parts.shins[i], foot = parts.feet[i];
      const ahead = point.set(sin(turn), 0, cos(turn)), target = reachFoot.copy(at);
      // The ankle rises as the heel does.
      target.y += l.ankle + groundY;
      if (jolt) target.add(knocked.copy(jolt.feet[i]).applyQuaternion(root.quaternion));
      const knee = kneeWay.set(sin(turn + sideOf(i) * .28), .05, cos(turn + sideOf(i) * .28));
      const fold = bend(thigh, target, l.thigh, l.shin, knee, .9995);
      hang(thigh, elbow, knee);
      shin.rotation.set(fold, 0, 0);
      shin.updateWorldMatrix(false, false);
      hang(foot, along.set(0, -1, 0), ahead);
      foot.quaternion.multiply(turned.setFromAxisAngle(right, pitch));
    }
  }
}
const knocked = v(), swung = v(), reachFoot = v(), kneeWay = v(), reachHand = v(), elbowWay = v(), creaseWay = v(), right = v(1, 0, 0);
