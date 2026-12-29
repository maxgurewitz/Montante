import { type Object3D, type BufferGeometry, Euler, Matrix4, Quaternion, Vector3 } from "three";
import { group, mat4, quat, table, tiny, vec3 } from "./rules/columns";
import { Skin } from "./skin";

// Skeletons as tables.
//
// Every joint that the rules can move has a row. Posing writes where it is in
// its parent's frame, and placeJoints() works out where that puts it in the
// world, parents first. Nothing here is part of a game: a pose follows from a
// game's columns, and is worked out again each tick.
export const jointTable = (rows: number) => table(group({
  at: vec3(), turn: quat(), size: vec3(1, 1, 1),
  // How far breath and effort swell the skin around it. Joints further out
  // stay where they are.
  swell: vec3(1, 1, 1),
  // Shown at all. A joint with nothing on it can't be touched either.
  shown: tiny(1),
  world: mat4(),
}), rows);
export type JointTable = ReturnType<typeof jointTable>;
// Everything that the rules pose is in this one. The screen has a small one of
// its own for whoever only it poses, such as a fighter waiting at the title.
export const Joints = jointTable(4096);
let taken = 0;
export function claimRows(count: number) {
  const first = taken;
  taken += count;
  if (taken > 4096) throw new Error("No room for another skeleton");
  return first;
}

// ---- The fixed part: what a kind of creature is made of
export interface JointShape {
  readonly name: string;
  // Its place in the list, always lower than its own. -1 for the root.
  readonly parent: number;
  readonly at: Vector3;
  readonly turn?: Quaternion;
  readonly size?: Vector3;
  // The far end of the bone, and the skin around it.
  readonly tip?: Vector3;
  readonly skin?: Skin;
  readonly order?: Euler["order"];
  // An upper arm, whose elbow bends about a hinge.
  readonly hinged?: boolean;
}
export class Skeleton<S extends JointShape = JointShape> {
  readonly parents: Int16Array;
  constructor(readonly shapes: readonly S[]) {
    this.parents = Int16Array.from(shapes, shape => shape.parent);
    this.parents.forEach((parent, i) => { if (parent >= i) throw new Error(`${shapes[i].name} comes before its parent`); });
  }
  get length() { return this.shapes.length; }
}

// Somewhere along the way from a shape to its geometry the skin has to be
// made. Each geometry has one, however many creatures wear it.
const skins = new WeakMap<BufferGeometry, Skin>();
export function skinOf(geometry: BufferGeometry, offset?: Vector3) {
  let skin = skins.get(geometry);
  if (!skin) skins.set(geometry, skin = new Skin(geometry, offset));
  return skin;
}

// ---- A joint
// The cells of one row, under the names three.js uses, for the arithmetic of a
// pose. It holds nothing that isn't in the table. `index` is its place in the
// skeleton, which is the same on every copy of the creature.
const inverse = new Matrix4(), scratch = new Vector3(), turned = new Quaternion();
export class Joint {
  readonly position: Vector3;
  readonly quaternion: Quaternion;
  readonly scale: Vector3;
  readonly swell: Vector3;
  readonly matrixWorld: Matrix4;
  readonly matrix = new Matrix4();
  // The same turn as angles. Either one can be set.
  readonly rotation: Angles;
  readonly parent?: Joint;
  readonly children: Joint[] = [];
  readonly name: string;
  constructor(private readonly table: JointTable, readonly row: number, readonly index: number, readonly shape: JointShape, parent?: Joint, at?: Vector3) {
    this.name = shape.name;
    this.position = at ?? table.at.at(row);
    this.quaternion = table.turn.at(row);
    this.scale = table.size.at(row);
    this.swell = table.swell.at(row);
    this.matrixWorld = table.world.at(row);
    this.rotation = new Angles(this.quaternion, shape.order);
    this.parent = parent;
    parent?.children.push(this);
  }
  get skin() { return this.shape.skin; }
  get tip() { return this.shape.tip!; }
  get visible() { return this.table.shown[this.row] === 1; }
  set visible(shown: boolean) { this.table.shown[this.row] = Number(shown); }
  // Back to how the shape has it. The root of a creature stays where it stands,
  // as that place can belong to a column.
  rest() {
    const { at, turn, size } = this.shape;
    if (this.index) this.position.copy(at);
    if (turn) this.quaternion.copy(turn); else this.quaternion.identity();
    if (size) this.scale.copy(size); else this.scale.set(1, 1, 1);
    this.swell.set(1, 1, 1);
    this.table.shown[this.row] = 1;
    this.rotation.forget();
  }

  // Only what a pose needs to know halfway through. placeJoints() does the
  // rest once everything has been posed.
  updateMatrix() { this.matrix.compose(this.position, this.quaternion, this.scale); }
  private place() {
    this.updateMatrix();
    if (this.parent) this.matrixWorld.multiplyMatrices(this.parent.matrixWorld, this.matrix);
    else this.matrixWorld.copy(this.matrix);
  }
  updateWorldMatrix(above: boolean, below: boolean) {
    if (above) this.parent?.updateWorldMatrix(true, false);
    this.place();
    if (below) for (const child of this.children) child.updateWorldMatrix(false, true);
  }
  updateMatrixWorld() { this.updateWorldMatrix(false, true); }
  localToWorld(point: Vector3) {
    this.updateWorldMatrix(true, false);
    return point.applyMatrix4(this.matrixWorld);
  }
  worldToLocal(point: Vector3) {
    this.updateWorldMatrix(true, false);
    return point.applyMatrix4(inverse.copy(this.matrixWorld).invert());
  }
  getWorldPosition(out: Vector3) {
    this.updateWorldMatrix(true, false);
    return out.setFromMatrixPosition(this.matrixWorld);
  }
  getWorldQuaternion(out: Quaternion) {
    this.updateWorldMatrix(true, false);
    this.matrixWorld.decompose(scratch, out, new Vector3());
    return out;
  }
  rotateX(angle: number) { this.quaternion.multiply(turned.setFromAxisAngle(right, angle)); return this; }
  rotateY(angle: number) { this.quaternion.multiply(turned.setFromAxisAngle(up, angle)); return this; }
  rotateZ(angle: number) { this.quaternion.multiply(turned.setFromAxisAngle(forward, angle)); return this; }
  // About an axis in the frame that the joint hangs in.
  turnAbout(axis: Vector3, angle: number) { this.quaternion.premultiply(turned.setFromAxisAngle(axis, angle)); return this; }
  // This joint and everything that hangs from it.
  traverse(visit: (joint: Joint) => void) {
    visit(this);
    for (const child of this.children) child.traverse(visit);
  }
  isBelow(joint: Joint) {
    for (let up = this.parent; up; up = up.parent) if (up === joint) return true;
    return false;
  }
}
const right = new Vector3(1, 0, 0), up = new Vector3(0, 1, 0), forward = new Vector3(0, 0, 1);

// Angles are easier to pose with, and the table has the quaternion. The angles
// are read from it again whenever something else has turned the joint since.
// One turn can be told in several ways, so a pose that comes from a column has
// to forget the angles of whatever stood here before.
class Angles {
  private readonly euler = new Euler();
  private readonly seen = new Quaternion(NaN);
  constructor(private readonly turn: Quaternion, order: Euler["order"] = "XYZ") { this.euler.order = order; }
  private read() {
    const { seen, turn, euler } = this;
    if (seen.x !== turn.x || seen.y !== turn.y || seen.z !== turn.z || seen.w !== turn.w) {
      euler.setFromQuaternion(turn, euler.order);
      seen.copy(turn);
    }
    return euler;
  }
  forget() { this.seen.x = NaN; }
  private write() {
    this.turn.setFromEuler(this.euler, false);
    this.seen.copy(this.turn);
  }
  get order() { return this.euler.order; }
  get x() { return this.read().x; }
  set x(x) { this.read().x = x; this.write(); }
  get y() { return this.read().y; }
  set y(y) { this.read().y = y; this.write(); }
  get z() { return this.read().z; }
  set z(z) { this.read().z = z; this.write(); }
  // As they were told, which a quaternion can't say past a quarter turn.
  copy({ x, y, z, order }: Euler) { return this.set(x, y, z, order); }
  set(x: number, y: number, z: number, order = this.euler.order) { this.euler.set(x, y, z, order); this.write(); return this; }
}

// ---- A creature's rows
// The run of rows that belongs to one creature. `at` lets a root stand
// wherever a column says.
export class Bones {
  readonly joints: readonly Joint[];
  constructor(readonly skeleton: Skeleton, readonly table = jointTable(skeleton.length), readonly first = 0, at?: Vector3) {
    const joints: Joint[] = [];
    for (const [i, shape] of skeleton.shapes.entries())
      joints.push(new Joint(table, first + i, i, shape, joints[shape.parent], i === 0 ? at : undefined));
    this.joints = joints;
    this.rest();
  }
  get root() { return this.joints[0]; }
  rest() { for (const joint of this.joints) joint.rest(); }
}

// Where every joint in a run of rows is, once it has been posed.
//
//   world = parent's world * local
export function placeJoints({ table, skeleton: { parents }, root, first }: Bones) {
  const { x, y, z } = table.at, { x: qx, y: qy, z: qz, w: qw } = table.turn, { x: sx, y: sy, z: sz } = table.size;
  const world = table.world.cells, last = first + parents.length;
  x[first] = root.position.x; y[first] = root.position.y; z[first] = root.position.z;
  for (let i = first; i < last; i++) {
    const a = qx[i], b = qy[i], c = qz[i], d = qw[i], u = sx[i], v = sy[i], w = sz[i];
    const m0 = (1 - 2 * (b * b + c * c)) * u, m1 = 2 * (a * b + d * c) * u, m2 = 2 * (a * c - d * b) * u;
    const m4 = 2 * (a * b - d * c) * v, m5 = (1 - 2 * (a * a + c * c)) * v, m6 = 2 * (b * c + d * a) * v;
    const m8 = 2 * (a * c + d * b) * w, m9 = 2 * (b * c - d * a) * w, m10 = (1 - 2 * (a * a + b * b)) * w;
    const px = x[i], py = y[i], pz = z[i], out = i * 16, up = parents[i - first];
    if (up < 0) {
      world[out] = m0; world[out + 1] = m1; world[out + 2] = m2; world[out + 3] = 0;
      world[out + 4] = m4; world[out + 5] = m5; world[out + 6] = m6; world[out + 7] = 0;
      world[out + 8] = m8; world[out + 9] = m9; world[out + 10] = m10; world[out + 11] = 0;
      world[out + 12] = px; world[out + 13] = py; world[out + 14] = pz; world[out + 15] = 1;
      continue;
    }
    const p = (first + up) * 16;
    for (let k = 0; k < 3; k++) {
      const p0 = world[p + k], p1 = world[p + 4 + k], p2 = world[p + 8 + k];
      world[out + k] = p0 * m0 + p1 * m1 + p2 * m2;
      world[out + 4 + k] = p0 * m4 + p1 * m5 + p2 * m6;
      world[out + 8 + k] = p0 * m8 + p1 * m9 + p2 * m10;
      world[out + 12 + k] = p0 * px + p1 * py + p2 * pz + world[p + 12 + k];
    }
    world[out + 3] = world[out + 7] = world[out + 11] = 0;
    world[out + 15] = 1;
  }
}
// How many numbers the pose of one joint is, for whoever draws it later.
export const poseSize = 14;
export function readPose({ table, first, joints }: Bones, out: Float64Array) {
  const { at, turn, size, swell, shown } = table;
  for (let i = 0, k = 0; i < joints.length; i++) {
    const row = first + i, place = i ? at.at(row) : joints[0].position;
    out[k++] = place.x; out[k++] = place.y; out[k++] = place.z;
    out[k++] = turn.x[row]; out[k++] = turn.y[row]; out[k++] = turn.z[row]; out[k++] = turn.w[row];
    out[k++] = size.x[row]; out[k++] = size.y[row]; out[k++] = size.z[row];
    out[k++] = swell.x[row]; out[k++] = swell.y[row]; out[k++] = swell.z[row];
    out[k++] = shown[row];
  }
  return out;
}
export function writePose({ table, first, joints }: Bones, numbers: Float64Array) {
  const { at, turn, size, swell, shown } = table;
  for (let i = 0, k = 0; i < joints.length; i++) {
    const row = first + i;
    (i ? at.at(row) : joints[0].position).set(numbers[k++], numbers[k++], numbers[k++]);
    turn.x[row] = numbers[k++]; turn.y[row] = numbers[k++]; turn.z[row] = numbers[k++]; turn.w[row] = numbers[k++];
    size.x[row] = numbers[k++]; size.y[row] = numbers[k++]; size.z[row] = numbers[k++];
    swell.x[row] = numbers[k++]; swell.y[row] = numbers[k++]; swell.z[row] = numbers[k++];
    shown[row] = numbers[k++];
    joints[i].rotation.forget();
  }
}
// The same numbers on the nodes of a model, which are in the same order.
export function layPose(nodes: readonly Object3D[], numbers: ArrayLike<number>) {
  for (let i = 0, k = 0; i < nodes.length; i++, k += poseSize) {
    const node = nodes[i];
    node.position.fromArray(numbers, k);
    node.quaternion.fromArray(numbers, k + 3);
    node.scale.fromArray(numbers, k + 7);
    node.visible = numbers[k + 13] === 1;
  }
}
