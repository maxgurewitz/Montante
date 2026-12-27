import { MathUtils, Quaternion, Vector3, type Object3D } from "three";
import { heroJoints, StanceRow } from "../rules/schema";

// The game moves in ticks and the screen in frames. What is drawn lies between
// the last two ticks, so motion stays smooth at any refresh rate.
//
// Sometimes the room knows better than the guess on the screen. Then the
// newest tick is played again, and whatever comes out elsewhere has to move
// over. It eases there from where it was seen, so that nobody sees it jump.

const { lerp } = MathUtils;
const stride = 7;
// Farther than this is not a correction, but another place.
const farthest = 2.5;
const p = new Vector3(), e = new Vector3(), q = new Quaternion(), r = new Quaternion(), was = new Quaternion();
const up = new Vector3(0, 1, 0);
const turnBy = (a: number, b: number) => Math.atan2(Math.sin(b - a), Math.cos(b - a));
// A pose brings an upright body's turn back as a quaternion. Give its root a
// plain yaw again, for whoever reads that.
export const upright = ({ quaternion: { y, w }, rotation }: Object3D) => { rotation.set(0, 2 * Math.atan2(y, w), 0); };

// The place and the turn of each joint in the last two ticks.
abstract class JointTrack {
  private before: Float64Array;
  private now: Float64Array;
  // The newest tick before it was played again.
  private readonly former: Float64Array;
  // Where each joint was seen, relative to where it should be, and how much of
  // that is left.
  private readonly ease: Float64Array;
  private weight = 0;
  private known = false;
  private fresh = false;
  private redone = false;
  constructor(readonly count: number) {
    this.before = new Float64Array(count * stride);
    this.now = new Float64Array(count * stride);
    this.former = new Float64Array(count * stride);
    this.ease = new Float64Array(count * stride);
  }
  get posed() { return this.known; }
  // Whether anything posed it in the newest tick.
  get moved() { return this.fresh; }
  // Forget the last place, for one who stands somewhere else entirely.
  forget() { this.known = this.fresh = this.redone = false; this.weight = 0; }

  // A new tick begins. The last pose anyone saw is what it moves on from.
  turn() {
    this.redone = false;
    if (!this.known || !this.fresh) return;
    const { before } = this;
    this.before = this.now;
    this.now = before;
    this.fresh = false;
    this.swap();
  }
  // The newest tick is about to be played again.
  again() {
    if (!this.fresh) return;
    this.former.set(this.now);
    this.redone = true;
    this.fresh = false;
  }
  update(dt: number) {
    this.weight *= Math.exp(-dt / .055);
    if (this.weight < .002) this.weight = 0;
  }

  protected abstract swap(): void;
  // There is no last pose to move on from.
  protected abstract start(): void;
  protected write(i: number, at: Vector3, turn: Quaternion) {
    at.toArray(this.now, i * stride);
    turn.toArray(this.now, i * stride + 3);
  }
  // Every joint has been written.
  protected taken() {
    if (this.redone) this.settle();
    // Waking up in the clearing is not a step from wherever they lay.
    if (!this.known || p.fromArray(this.now).distanceTo(e.fromArray(this.before)) > farthest) {
      this.before.set(this.now);
      this.start();
    }
    this.known = this.fresh = true;
    this.redone = false;
  }
  private settle() {
    const { before, now, former, ease, weight } = this;
    for (let k = 0; k < now.length; k += stride) {
      e.fromArray(former, k).sub(p.fromArray(now, k));
      p.fromArray(ease, k).multiplyScalar(weight).add(e);
      if (p.length() > farthest) {
        for (let i = 0; i < stride; i++) before[k + i] = now[k + i];
        ease.fill(0, k, k + 6);
        ease[k + 6] = 1;
        continue;
      }
      p.toArray(ease, k);
      for (let i = 0; i < 3; i++) before[k + i] -= e.getComponent(i);
      // How it was seen to turn, on top of how it does.
      r.fromArray(former, k + 3).multiply(q.fromArray(now, k + 3).invert());
      was.fromArray(ease, k + 3);
      if (weight) q.identity().slerp(was, weight).multiply(r);
      else q.copy(r);
      q.toArray(ease, k + 3);
      r.invert().multiply(q.fromArray(before, k + 3)).toArray(before, k + 3);
    }
    this.weight = 1;
  }
  protected read(i: number, t: number, at: Vector3, turn: Quaternion) {
    const { before, now, ease, weight } = this, k = i * stride;
    at.fromArray(before, k);
    turn.fromArray(before, k + 3);
    if (this.fresh) {
      at.lerp(p.fromArray(now, k), t);
      turn.slerp(q.fromArray(now, k + 3), t);
    }
    if (!weight) return;
    at.addScaledVector(p.fromArray(ease, k), weight);
    turn.premultiply(q.identity().slerp(r.fromArray(ease, k + 3), weight));
  }
}

// ---- A creature: the transforms of all its joints
export class PoseTrack extends JointTrack {
  // How each joint is stretched, and whether it shows.
  private lastLook = new Float64Array(this.count * 4);
  private look = new Float64Array(this.count * 4);
  protected swap() { [this.lastLook, this.look] = [this.look, this.lastLook]; }
  protected start() { this.lastLook.set(this.look); }

  take(joints: readonly Object3D[]) {
    const { look } = this;
    for (let i = 0, k = 0; i < joints.length; i++, k += 4) {
      const { position, quaternion, scale, visible } = joints[i];
      this.write(i, position, quaternion);
      scale.toArray(look, k);
      look[k + 3] = Number(visible);
    }
    this.taken();
  }
  // Pose the copy on the screen, which has the same joints in the same order.
  lay(joints: readonly Object3D[], t: number) {
    if (!this.posed) return;
    const { lastLook, look, moved } = this;
    for (let i = 0, k = 0; i < joints.length; i++, k += 4) {
      const { position, quaternion, scale } = joints[i], seen = lastLook[k + 3] > 0, shows = moved ? look[k + 3] > 0 : seen;
      // A part that has just come into view has nothing to move from.
      const u = !moved ? 0 : shows && !seen ? 1 : t;
      this.read(i, u, position, quaternion);
      scale.set(lerp(lastLook[k], look[k], u), lerp(lastLook[k + 1], look[k + 1], u), lerp(lastLook[k + 2], look[k + 2], u));
      joints[i].visible = shows;
    }
  }
}

// ---- A fighter: the columns of the skeleton, with the root before them
type Rig = { readonly root: Object3D; takeStance(stance: StanceRow): void };
// Everything in a stance but the joints.
function blendGrip(a: StanceRow, b: StanceRow, t: number, out: StanceRow) {
  out.bladeLength = lerp(a.bladeLength, b.bladeLength, t);
  for (let i = 0; i < 2; i++) {
    out.gripTurns[i].slerpQuaternions(a.gripTurns[i], b.gripTurns[i], t);
    out.gripRolls[i] = a.gripRolls[i] + turnBy(a.gripRolls[i], b.gripRolls[i]) * t;
    out.swivels[i].pole.lerpVectors(a.swivels[i].pole, b.swivels[i].pole, t);
    out.swivels[i].grip.slerpQuaternions(a.swivels[i].grip, b.swivels[i].grip, t);
    out.swivels[i].opening = lerp(a.swivels[i].opening, b.swivels[i].opening, t);
  }
  out.armTime = b.armTime;
  out.armStep = b.armStep;
}
const facing = new Quaternion();
export class StanceTrack extends JointTrack {
  private last = new StanceRow();
  private stance = new StanceRow();
  private readonly shown = new StanceRow();
  constructor() { super(1 + heroJoints); }
  protected swap() { [this.last, this.stance] = [this.stance, this.last]; }
  protected start() { blendGrip(this.stance, this.stance, 0, this.last); }

  take(at: Vector3, yaw: number, stance: StanceRow) {
    this.write(0, at, facing.setFromAxisAngle(up, yaw));
    for (let i = 0; i < heroJoints; i++) this.write(i + 1, stance.joints[i].at, stance.joints[i].turn);
    blendGrip(stance, stance, 0, this.stance);
    this.taken();
  }
  // Where they stand and which way they face, whoever poses the rest.
  place(root: Object3D, t: number) {
    if (!this.posed) return;
    this.read(0, t, root.position, root.quaternion);
    upright(root);
  }
  lay(rig: Rig, t: number) {
    if (!this.posed) return;
    const { last, stance, shown } = this;
    this.place(rig.root, t);
    for (let i = 0; i < heroJoints; i++) this.read(i + 1, t, shown.joints[i].at, shown.joints[i].turn);
    if (this.moved) blendGrip(last, stance, t, shown);
    else blendGrip(last, last, 0, shown);
    rig.takeStance(shown);
  }
}
