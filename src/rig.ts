import { Quaternion, Vector3 } from "three";
import { folkBuild, hingeOf, tailLink } from "./beastfolk";
import { bestiary, crocForm, isFolk, jackalForm, kin, monkeyForm, vultureForm } from "./bestiary";
import { partGeometry, type PartShape, type V } from "./bodyParts";
import { beastBind, jawSocket, vultureHinge, vultureLip } from "./creatureSculpt";
import { crocBelly, crocChest, crocCrown, crocHinge, crocNeck, crocPelvis, crocShoulder, crocTailLink, crocTailRoot, crocThroat } from "./crocodile";
import { beastDimensions, type EnemyPart } from "./enemySurface";
import { greatsword } from "./greatsword";
import type { HeroPart } from "./heroSurface";
import { humanFit as body } from "./humanFit";
import { jackalAnkle, jackalFingerJoint, jackalHock, jackalKnuckles, jackalThumbJoint, jackalToeJoint, jackalWrist } from "./jackalAnatomy";
import { jackalChin, jackalEarSocket, jackalHinge, jackalNeck } from "./jackalSculpt";
import type { Skin } from "./skin";
import { Bones, skinOf, Skeleton, type Joint, type JointShape, type JointTable } from "./skeleton";
import { vultureAnkle, vultureHock, vultureJoint, vultureKnuckles, vultureThumb, vultureToeJoint, vultureWrist } from "./turkeyVulture";

// The skeletons of the fighters and of everything in the bestiary. There is
// one list of joints for each kind. The rules and the screen both read it, so
// a pose is a run of numbers that fits either.
const v = (a: V) => new Vector3(...a);

export class BoneShape implements JointShape, PartShape {
  readonly name: string;
  readonly key: string;
  readonly hinged: boolean;
  private surface?: Skin;
  constructor(readonly kind: HeroPart | EnemyPart, readonly side: number, readonly parent: number, readonly at: Vector3,
      readonly tip: Vector3, readonly index: number, readonly form: number) {
    this.name = kind + (side === 0 ? "" : side < 0 ? "-left" : "-right");
    this.hinged = form < 0 && kind === "arm";
    this.key = [form < 0 ? "hero" : "enemy" + form, kind, side, index].join("/");
  }
  // Only an animal's skin is ever measured. Fighters are hit by reach.
  get skin() { return this.form < 0 ? undefined : this.surface ??= skinOf(partGeometry(this)); }
}
type Shape = JointShape & { readonly key?: string };

const skeletons = new Map<number, Skeleton<Shape>>();
export function skeletonOf(form: number) {
  let skeleton = skeletons.get(form);
  if (!skeleton) skeletons.set(form, skeleton = build(form));
  return skeleton;
}
// Fighters are all built alike.
export const human = -1;

function build(form: number) {
  const beast = form >= 0, reptile = form === 1, jackal = form === jackalForm, bird = form === vultureForm;
  const shapes: Shape[] = [];
  const size = beast ? bestiary[form].size : 1;
  const joint = (name: string, parent: number, at = new Vector3(), rest: Partial<JointShape> = {}) =>
    shapes.push({ name, parent, at, ...rest }) - 1;
  const root = joint("root", -1, new Vector3(), { size: new Vector3().setScalar(size) });
  const add = (kind: HeroPart | EnemyPart, side: number, parent: number, at: V, tip: V, index = 0) => {
    const above = shapes[parent];
    const position = v(at), end = v(tip);
    if (beast) {
      if (above instanceof BoneShape) position.multiply(v(beastDimensions(above.kind as EnemyPart, form)));
      end.multiply(v(beastDimensions(kind as EnemyPart, form)));
    }
    return shapes.push(new BoneShape(kind, side, parent, position, end, index, form)) - 1;
  };
  if (form === crocForm) {
    // A long back of four links, and a neck of two.
    const list = (a: readonly [number, number, number]): V => [...a], hip = add("hip", 0, root, [0, bestiary[form].hip, 0], [0, crocBelly[0], 0]);
    let back = hip, below = 0;
    for (const [i, y] of crocBelly.entries()) {
      const tip: V = [0, (crocBelly[i + 1] ?? crocChest) - y, 0];
      back = add("belly", 0, back, [0, y - below, 0], tip, i);
      below = y;
    }
    const chest = add("spine", 0, back, [0, crocChest - below, 0], [0, crocNeck - crocChest, 0]);
    const throat = add("neck", 0, chest, [0, crocNeck - crocChest, 0], list(crocThroat)), nape = add("neck", 0, throat, list(crocThroat), list(crocCrown), 1);
    const head = add("head", 0, nape, list(crocCrown), [0, .30, -.02]);
    add("jaw", 0, head, list(crocHinge), [0, -.02, -.62]);
    let tail = hip;
    for (let i = 0; i < bestiary[form].tailSegments; i++) tail = add("tail", 0, tail, list(i ? crocTailLink : crocTailRoot), list(crocTailLink), i);
    const { arm, fore, thigh, shin } = folkBuild[form];
    for (const side of [-1, 1]) {
      const [x, y, z] = crocShoulder, elbow: V = [side * .04, -arm, 0], knee: V = [0, -thigh, 0], ankle: V = [0, -shin, -.034];
      add("forearm", side, add("arm", side, chest, [side * x, y, z], elbow), elbow, [0, -fore, -.029]);
      add("foot", side, add("shin", side, add("thigh", side, hip, [side * crocPelvis, -.02, 0], knee), knee, ankle), ankle, [0, 0, -.17]);
    }
    return new Skeleton<Shape>(shapes);
  }
  const folk = isFolk(form) ? folkBuild[form] : undefined, bind = folk ?? (beast ? beastBind[form] : undefined);
  const hip = add("hip", 0, root, beast ? [0, 1.13, 0] : [0, body.pelvisY, body.pelvisZ], [0, .21, 0]);
  const spine = add("spine", 0, hip, beast ? [0, .12, 0] : [0, body.spineY - body.pelvisY, body.spineZ - body.pelvisZ],
    [0, folk ? folk.neck : beast ? .7 : body.chinY - body.spineY, 0]);
  const chinSocket: V = jackal ? jackalNeck : beast
    ? [0, bind!.neck / beastDimensions("spine", form)[1], bind!.nose / beastDimensions("spine", form)[2]]
    : [0, body.chinY - body.spineY, body.chinZ - body.spineZ];
  const neckTip: V = jackal ? jackalChin : bird ? [0, .425, -.17] : [0, .34, -.12];
  const neck = reptile || bird || jackal ? add("neck", 0, spine, chinSocket, neckTip) : undefined;
  const head = add("head", 0, neck ?? spine, neck === undefined ? chinSocket : neckTip, [0, beast ? .3 : body.skullY - body.chinY, -.02]);
  if (beast) {
    add("jaw", 0, head, folk ? hingeOf(form) : jackal ? jackalHinge : bird ? vultureHinge : jawSocket, [0, -.03, reptile ? -.46 : -.32]);
    if (bird) joint("acid-mouth", head, v(vultureLip));
    let parent = hip;
    for (let i = 0; i < bestiary[form].tailSegments; i++)
      if (folk) parent = add("tail", 0, parent, i ? tailLink(form) : [0, -.01, .085], tailLink(form), i);
      else parent = add("tail", 0, parent, i === 0 ? [0, -.049, .133] : [0, -.042, .32], [0, -.042, .32], i);
  }
  const hands: number[] = [];
  let rightForearm = 0, rightFoot = 0;
  for (const side of [-1, 1]) {
    const upperLength = folk ? folk.arm : beast ? (reptile ? .5 : .38) : body.upperArm;
    const shoulder: V = beast
      ? [side * bind!.shoulder / beastDimensions("spine", form)[0], bind!.chest / beastDimensions("spine", form)[1], 0]
      : [side * body.shoulderHalfWidth, body.shoulderY - body.spineY, body.shoulderZ - body.spineZ];
    const elbow: V = folk ? [side * .04, -upperLength, 0] : [beast && !bird ? side * .06 : 0, -upperLength, 0];
    const grip: V = folk ? [0, -folk.fore, -.029] : bird ? vultureWrist : beast ? [0, reptile ? -.53 : -.43, -.029] : [0, -body.gripBelowElbow, body.gripForward];
    const forearm = rightForearm = add("forearm", side, add("arm", side, spine, shoulder, elbow), elbow, grip);
    if (bird) {
      const palm = add("hand", side, forearm, grip, vultureKnuckles);
      add("thumb", side, palm, vultureThumb, [-side * .065, -.19, -.198]);
      add("fingertips", side, add("fingers", side, palm, vultureKnuckles, vultureJoint), vultureJoint, [-side * .095, -.35, 0]);
    }
    if (jackal) {
      const knuckle = v(jackalKnuckles(side)), knuckles = knuckle.clone().sub(v(jackalWrist(side))).toArray();
      const middle = v(jackalFingerJoint(side)).sub(knuckle).toArray();
      const hand = add("hand", side, forearm, grip, knuckles);
      hands.push(hand);
      add("thumb", side, hand, v(jackalThumbJoint(side)).sub(v(jackalWrist(side))).toArray(), [-side * .096, .041, -.094]);
      add("fingertips", side, add("fingers", side, hand, knuckles, middle), middle, [-side * .074, -.012, .06]);
    }
    const knee: V = [0, folk ? -folk.thigh : bird ? -.405 : jackal ? -.46 : beast ? -.55 : -body.thigh, 0];
    const ankle: V = folk ? [0, -folk.shin, -.034] : bird ? vultureHock : jackal ? jackalHock : beast ? [0, -.47, -.046] : [0, -body.shin, 0];
    const thigh = add("thigh", side, hip, [side * (beast ? bind!.pelvis / beastDimensions("hip", form)[0] : body.hipHalfWidth), 0, 0], knee);
    const shin = add("shin", side, thigh, knee, ankle);
    const below: V = bird ? vultureAnkle : jackalAnkle;
    const pastern = jackal || bird ? add("pastern", side, shin, ankle, below) : undefined;
    const foot = rightFoot = add("foot", side, pastern ?? shin, pastern === undefined ? ankle : shapes[pastern].tip!.toArray(),
      jackal ? jackalToeJoint : bird ? vultureToeJoint : [0, 0, -.17]);
    if (jackal) add("toes", side, foot, jackalToeJoint, [-side * .083, -.015, -.176]);
    if (bird) add("toes", side, foot, vultureToeJoint, [-side * .087, -.006, -.149]);
  }
  if (jackal) {
    for (const sign of [-1, 1]) add("ear", sign, head, jackalEarSocket(sign), [sign * .06, .36, 0]);
    const bow = joint("bow", root), fit = new Vector3().setScalar(1 / size);
    joint("nocked", bow, new Vector3(), { size: fit });
    joint("release-tip", bow);
    for (const side of [-1, 1]) {
      const mount = joint("bow-mount", bow, new Vector3(), side < 0 ? { turn: new Quaternion().setFromAxisAngle(new Vector3(0, 0, 1), Math.PI) } : {});
      joint("bow-tip", joint("bow-limb", mount), new Vector3(0, .77, .30));
      joint("bow-string", bow);
      joint(side < 0 ? "grip-contact" : "fist", hands[side < 0 ? 0 : 1], v(jackalWrist(side)).negate());
    }
    joint("stamping-foot", rightFoot);
  }
  if (kin[form] === monkeyForm) joint("hand-stone", rightForearm, shapes[rightForearm].tip!.clone(), { size: new Vector3().setScalar(1 / size) });
  if (!beast) {
    add("hair", 0, head, [0, 0, 0], [0, -.13, .05]);
    add("cape", 0, spine, [0, 1.556 - body.spineY, .07 - body.spineZ], [0, -.91, .27]);
    const weapon = add("weapon", 0, rightForearm, [0, -body.gripBelowElbow, body.gripForward], [0, greatsword.tip, 0]);
    joint("blade-heel", weapon, new Vector3(0, greatsword.heel, 0));
    joint("blade-tip", weapon, new Vector3(0, greatsword.tip, 0));
  }
  return new Skeleton<Shape>(shapes);
}
// One creature's joints, by name.
export class Rig {
  readonly bones: Bones;
  readonly root: Joint;
  readonly hip: Joint;
  readonly spine: Joint;
  readonly head: Joint;
  readonly arms: readonly Joint[];
  readonly forearms: readonly Joint[];
  readonly thighs: readonly Joint[];
  readonly shins: readonly Joint[];
  readonly feet: readonly Joint[];
  // How it moves, which for the animals drawn anew is the way of the old ones.
  readonly form: number;
  constructor(readonly look: number, table?: JointTable, first?: number, at?: Vector3) {
    this.form = kin[look] ?? look;
    this.bones = new Bones(skeletonOf(look), table, first, at);
    this.root = this.bones.root;
    this.hip = this.one("hip"); this.spine = this.one("spine"); this.head = this.one("head");
    this.arms = this.pair("arm"); this.forearms = this.pair("forearm");
    this.thighs = this.pair("thigh"); this.shins = this.pair("shin"); this.feet = this.pair("foot");
  }
  one(name: string) {
    const found = this.bones.joints.find(joint => joint.name === name);
    if (!found) throw new Error(`No ${name} here`);
    return found;
  }
  all(name: string) { return this.bones.joints.filter(joint => joint.name === name); }
  pair(kind: string) { return [this.one(kind + "-left"), this.one(kind + "-right")]; }
}
