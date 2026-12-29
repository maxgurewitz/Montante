import { type BufferGeometry, type Euler, Matrix4, Vector3 } from "three";
import { ChimeraBody } from "./chimeraBody";
import { serpentSections } from "./chimeraDynamics";
import { chimeraModel, lionShoulder } from "./chimeraModel";
import { ramHeadCenter, ramShoulder } from "./chimeraRam";
import { lionMounts, PeltBend, type Placed } from "./lionSkin";
import { Bones, Skeleton, skinOf, type Joint, type JointShape, type JointTable } from "./skeleton";
import type { Skin } from "./skin";

// The skeleton of the Chimera:
//
//   root
//     body                       wears the barrel
//       shoulders, ribs, pelvis
//         legs                   hip | knee | ankle | paw, front left, front
//                                right, rear left, rear right
//         lion neck, ram neck    from the shoulders
//           lion head, jaw, ram head
//     tail x 12, serpent head, jaw
//
// The body is one pelt that bends between its three parts and the hips. The
// tail and the serpent stand beside the body, since they follow a chain that
// swings by itself.
const v = (x = 0, y = 0, z = 0) => new Vector3(x, y, z);
export const chimeraSize = 1.8;

type Model = ReturnType<typeof chimeraModel>;
type Worn = { geometry: BufferGeometry; offset?: Vector3 };
class PartShape implements JointShape {
  private surface?: Skin;
  constructor(readonly name: string, readonly parent: number, readonly at: Vector3, private readonly wears?: (model: Model) => Worn,
    readonly order?: Euler["order"], readonly size?: Vector3) {}
  // Carving one takes a while. The rules measure it, and the screen draws it.
  get skin() {
    if (!this.surface && this.wears) {
      const { geometry, offset } = this.wears(chimeraModel());
      this.surface = skinOf(geometry, offset);
    }
    return this.surface;
  }
}
export const shinLength = (rear: boolean) => rear ? .62 : .65;
export const pasternLength = (rear: boolean) => rear ? .34 : .22;
// Where the lower jaws hinge, in the space of their skulls.
const lionHinge = v(0, -.1808, -.0448), serpentHinge = v(0, -.056, -.0276);

const shapes: PartShape[] = [];
const add = (...part: ConstructorParameters<typeof PartShape>) => shapes.push(new PartShape(...part)) - 1;
const plain = (geometry: BufferGeometry) => ({ geometry });
const jawOf = ({ jaw, hinge }: Model["lion"]) => ({ geometry: jaw!, offset: hinge.clone().negate() });
const root = add("root", -1, v(), undefined, "YXZ", v().setScalar(chimeraSize));
const body = add("body", root, v(0, 1.2, 0), model => plain(model.torso.pieces[0]));
const [shoulders, , pelvis] = ["shoulders", "ribs", "pelvis"].map(name => add(name, body, v()));
for (const rear of [false, true]) for (const side of ["left", "right"]) {
  const i = Number(rear) * 2 + Number(side === "right"), name = (part: string) => `${part}-${rear ? "rear" : "front"}-${side}`;
  const hip = add(name("hip"), rear ? pelvis : shoulders, lionMounts[i], model => plain(model.torso.pieces[i + 1]), "ZXY");
  const knee = add(name("knee"), hip, v(0, rear ? -.64 : -.565, 0), model => plain(model.legs[i].lower));
  const ankle = add(name("ankle"), knee, v(0, -shinLength(rear), 0), model => plain(model.legs[i].ankle));
  add(name("paw"), ankle, v(0, -pasternLength(rear), 0), model => plain(model.legs[i].paw));
}
const lionNeck = add("lion-neck", shoulders, lionShoulder, model => plain(model.lionNeck));
const ramNeck = add("ram-neck", shoulders, ramShoulder, model => plain(model.ramNeck), "YXZ");
const lionHead = add("lion-head", lionNeck, v(0, .18, -.49), model => plain(model.lion.pieces[0]));
add("lion-jaw", lionHead, lionHinge, model => jawOf(model.lion));
add("ram-head", ramNeck, ramHeadCenter, model => plain(model.ramHead), "YXZ");
// Each section spans the full distance between two points on the spine.
for (let i = 0; i < serpentSections; i++) add(`tail-${i}`, root, v(), model => plain(model.tail[i]));
const serpentHead = add("serpent-head", root, v(), model => plain(model.serpent.pieces[0]));
add("serpent-jaw", serpentHead, serpentHinge, model => jawOf(model.serpent));
export const chimeraSkeleton = new Skeleton<PartShape>(shapes);

// The same parts by name, on the joints of the rules or the nodes of the screen.
export function chimeraParts<P>(parts: readonly P[]) {
  const [root, body, shoulders, ribs, pelvis] = parts, [lionNeck, ramNeck, lion, lionJaw, ram] = parts.slice(21, 26);
  const tail = parts.slice(26, 26 + serpentSections), [serpent, serpentJaw] = parts.slice(26 + serpentSections);
  return {
    root, body, shoulders, ribs, pelvis, tail,
    // In the order of the lion, the ram and the serpent.
    necks: [lionNeck, ramNeck], heads: [lion, ram, serpent], jaws: [lionJaw, undefined, serpentJaw],
    legs: [0, 1, 2, 3].map(i => {
      const [hip, knee, ankle, paw] = parts.slice(5 + i * 4, 9 + i * 4), rear = i > 1, side = i % 2 ? 1 : -1;
      return { i, hip, knee, ankle, paw, rear, side, offset: (side > 0 ? .5 : 0) + (rear ? .19 : 0) };
    }),
  };
}
export type ChimeraParts<P = Joint> = ReturnType<typeof chimeraParts<P>>;
export type ChimeraLeg<P = Joint> = ChimeraParts<P>["legs"][number];

// The head that a joint belongs to, by its place in the skeleton: 0 for the
// lion, 1 for the ram and 2 for the serpent with its tail. -1 is the body.
const numbers = chimeraParts(shapes.map((_, i) => i));
export const headAtJoint = shapes.map((_, i) => {
  const { necks, heads, jaws, tail } = numbers;
  if (tail.includes(i)) return 2;
  return heads.findIndex((head, k) => i === head || i === jaws[k] || i === necks[k]);
});
// The piece of the pelt that a joint wears: the barrel, or an upper leg.
export const peltAtJoint = shapes.map((_, i) => [numbers.body, ...numbers.legs.map(({ hip }) => hip)].indexOf(i));

// ---- How the skin bends
const shoulderRest = new Matrix4().makeTranslation(ramShoulder.x, ramShoulder.y, ramShoulder.z);
export class ChimeraBend {
  readonly pelt: PeltBend;
  // The root of the ram's neck spans shoulder, ribs and back. All three stay in
  // the space of the neck, so wounds, shadow and coat agree when the joint
  // rolls.
  readonly collar = [new Matrix4(), new Matrix4(), new Matrix4()];
  private readonly toNeck = new Matrix4();
  constructor(private readonly parts: ChimeraParts<Placed>) {
    this.pelt = new PeltBend(this.spine.map(part => part.matrix));
  }
  private get spine() { return [this.parts.shoulders, this.parts.ribs, this.parts.pelvis]; }
  // Once every joint has moved.
  update() {
    const { spine, parts: { shoulders, legs, necks: [, neck] }, toNeck } = this;
    for (const part of [...spine, neck]) part.updateMatrix();
    this.pelt.update(legs.map(({ hip }) => hip));
    toNeck.multiplyMatrices(shoulders.matrix, neck.matrix).invert();
    for (const [i, part] of spine.entries()) this.collar[i].multiplyMatrices(toNeck, part.matrix).multiply(shoulderRest);
  }
}

export class ChimeraRig {
  readonly bones: Bones;
  readonly parts: ChimeraParts;
  readonly bend: ChimeraBend;
  // What a fighter runs into.
  readonly solid: ChimeraBody;
  constructor(table?: JointTable, first?: number) {
    this.bones = new Bones(chimeraSkeleton, table, first);
    const { joints } = this.bones, parts = this.parts = chimeraParts(joints);
    this.bend = new ChimeraBend(parts);
    this.solid = new ChimeraBody(parts.shoulders, parts.pelvis, parts.heads[0], parts.heads[1]);
  }
  get root() { return this.bones.root; }
}
