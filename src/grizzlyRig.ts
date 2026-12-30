import { type BufferGeometry, type Euler, Matrix4, Quaternion, Vector3 } from "three";
import { bodyPart, SolidBody } from "./chimeraBody";
import { grizzlyModel, headSize, jawHinge, knuckles, legLengths } from "./grizzlyModel";
import { Bones, Skeleton, skinOf, type Joint, type JointShape, type JointTable } from "./skeleton";

// The skeleton of the Keening Grizzly:
//
//   root
//     pelvis
//       chest
//         neck, head, jaw
//         front legs        upper | lower | paw | fingers, left, right
//       rear legs           upper | lower | paw, left, right
//
// It stands on all fours. To rise on two legs the pelvis tips back over the
// hind paws, and everything in front of it comes along.
const v = (x = 0, y = 0, z = 0) => new Vector3(x, y, z);
export const grizzlySize = 3.6;
type Model = ReturnType<typeof grizzlyModel>;

class PartShape implements JointShape {
  constructor(readonly name: string, readonly parent: number, readonly at: Vector3, private readonly wears?: (model: Model) => BufferGeometry,
    readonly order?: Euler["order"], readonly size?: Vector3, private readonly offset?: Vector3) {}
  get skin() { return this.wears && skinOf(this.wears(grizzlyModel()), this.offset); }
}
export const pelvisAt = v(0, 1.0, .45), chestAt = v(0, .03, -.47), neckAt = v(0, .13, -.62), headAt = v(0, .08, -.42);
// Where the four legs hang: front left, front right, rear left, rear right.
export const mounts = [false, true].flatMap(rear => [-1, 1].map(side => rear ? v(side * .19, -.10, .10) : v(side * .265, -.10, -.40)));

const shapes: PartShape[] = [];
const add = (...part: ConstructorParameters<typeof PartShape>) => shapes.push(new PartShape(...part)) - 1;
const root = add("root", -1, v(), undefined, "YXZ", v().setScalar(grizzlySize));
const pelvis = add("pelvis", root, pelvisAt, model => model.pelvis, "YXZ");
const chest = add("chest", pelvis, chestAt, model => model.chest, "YXZ");
const neck = add("neck", chest, neckAt, model => model.neck, "YXZ");
const head = add("head", neck, headAt, model => model.skull, "YXZ", v().setScalar(headSize));
// The lower jaw is modelled around the middle of the skull, so its skin hangs
// back from the hinge by as much.
add("jaw", head, jawHinge, model => model.jaw, undefined, undefined, jawHinge.clone().negate());
for (const [i, mount] of mounts.entries()) {
  const rear = i > 1, [upper, lower] = legLengths[rear ? "rear" : "front"], name = (part: string) => `${part}-${rear ? "rear" : "front"}-${i % 2 ? "right" : "left"}`;
  const hip = add(name("upper"), rear ? pelvis : chest, mount, model => model.legs[i].upper);
  const knee = add(name("lower"), hip, v(0, -upper, 0), model => model.legs[i].lower);
  add(name("paw"), knee, v(0, -lower, 0), model => model.legs[i].paw);
}
// The fingers of both hands bend together at the knuckles.
for (const i of [0, 1]) add(`fingers-front-${i ? "right" : "left"}`, 8 + i * 3, knuckles, model => model.legs[i].fingers!);
export const grizzlySkeleton = new Skeleton<PartShape>(shapes);

export function grizzlyParts<P>(parts: readonly P[]) {
  const [root, pelvis, chest, neck, head, jaw] = parts;
  return { root, pelvis, chest, neck, head, jaw, fingers: parts.slice(18, 20),
    legs: mounts.map((_, i) => {
      const [upper, lower, paw] = parts.slice(6 + i * 3, 9 + i * 3), rear = i > 1;
      return { i, upper, lower, paw, rear, side: i % 2 ? 1 : -1, lengths: legLengths[rear ? "rear" : "front"] };
    }) };
}
export type GrizzlyParts<P = Joint> = ReturnType<typeof grizzlyParts<P>>;

export class GrizzlyRig {
  readonly bones: Bones;
  readonly parts: GrizzlyParts;
  // What a fighter runs into.
  readonly solid: SolidBody;
  constructor(table?: JointTable, first?: number) {
    this.bones = new Bones(grizzlySkeleton, table, first);
    const { chest, pelvis, head } = this.parts = grizzlyParts(this.bones.joints);
    this.solid = new SolidBody([
      bodyPart(chest, v(0, -.04, -.24), v(.36, .46, .52)),
      bodyPart(pelvis, v(0, -.03, .02), v(.35, .40, .50)),
      bodyPart(head, v(0, .0, .02), v(.32, .36, .40)),
    ]);
  }
  get root() { return this.bones.root; }
}

// Bend a leg so that its paw reaches a point in the space it hangs in, with
// the elbow or the knee towards `pole`. Returns how far short it falls.
const along = v(), hinge = v(), thigh = v(), shin = v(), z = v();
const basis = new Matrix4(), knee = new Quaternion();
const point = (q: Quaternion, down: Vector3) => {
  z.copy(hinge).cross(thigh.copy(down).negate());
  return q.setFromRotationMatrix(basis.makeBasis(hinge, thigh, z));
};
const bone = v();
export function reachWith({ upper, lower, rear, lengths: [a, b] }: GrizzlyParts["legs"][number], target: Vector3, pole: Vector3) {
  along.copy(target).sub(upper.position);
  const far = along.length(), reach = Math.min(Math.max(far, Math.abs(a - b) + .02), a + b - .004);
  along.divideScalar(far || 1);
  hinge.copy(pole).cross(along);
  if (hinge.lengthSq() < 1e-8) hinge.set(rear ? -1 : 1, 0, 0);
  hinge.normalize();
  // From the straight line towards the pole.
  shin.copy(along).cross(hinge).normalize();
  const cos = (a * a + reach * reach - b * b) / (2 * a * reach), sin = Math.sqrt(Math.max(0, 1 - cos * cos));
  bone.copy(along).multiplyScalar(cos).addScaledVector(shin, sin);
  const low = along.clone().multiplyScalar(reach).addScaledVector(bone, -a).divideScalar(b);
  if (rear) hinge.negate();
  point(upper.quaternion, bone);
  point(knee, low);
  lower.quaternion.copy(upper.quaternion).invert().multiply(knee);
  return far - reach;
}
