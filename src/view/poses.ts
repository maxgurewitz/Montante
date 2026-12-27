import { MathUtils, Quaternion, Vector3, type Object3D } from "three";
import { StanceRow } from "../rules/schema";
import { poseSize, readPose } from "../rules/posing";

// The game moves in ticks and the screen in frames. What is drawn lies between
// the last two ticks, so motion stays smooth at any refresh rate.

const from = new Quaternion(), to = new Quaternion();
const turnBy = (a: number, b: number) => Math.atan2(Math.sin(b - a), Math.cos(b - a));

// Sometimes the room knows better than the guess on the screen, and whatever
// stood elsewhere has to move over. It glides there, and nobody sees it jump.
export class Glide {
  readonly offset = new Vector3();
  // Farther than this is not a correction, but another place.
  static readonly farthest = 2.5;
  // Where it is now, minus where it should be.
  add(error: Vector3) {
    this.offset.add(error);
    if (this.offset.length() > Glide.farthest) this.offset.set(0, 0, 0);
  }
  update(dt: number) {
    this.offset.multiplyScalar(Math.exp(-dt / .055));
    if (this.offset.lengthSq() < 1e-7) this.offset.set(0, 0, 0);
  }
}

// ---- A creature: the transforms of all its joints
export class PoseTrack {
  private before: Float64Array;
  private now: Float64Array;
  private known = false;
  private fresh = false;
  readonly glide = new Glide();
  constructor(joints: number) {
    this.before = new Float64Array(joints * poseSize);
    this.now = new Float64Array(joints * poseSize);
  }
  get posed() { return this.known; }
  // Whether anything posed it in the newest tick.
  get moved() { return this.fresh; }
  // Where it stands in the newest tick.
  root(out: Vector3) { return out.fromArray(this.fresh ? this.now : this.before); }

  // A new tick begins. The last pose anyone saw is what it moves on from.
  turn() {
    if (!this.known || !this.fresh) return;
    const { before } = this;
    this.before = this.now;
    this.now = before;
    this.fresh = false;
  }
  take(joints: readonly Object3D[]) {
    readPose(joints, this.now);
    if (!this.known) this.before.set(this.now);
    this.known = true;
    this.fresh = true;
  }
  // The newest tick was played again, and it came out somewhere else.
  correct(error: Vector3) {
    this.glide.add(error);
    for (const k of [0, 1, 2]) this.before[k] -= error.getComponent(k);
  }

  // Pose the copy on the screen, which has the same joints in the same order.
  lay(joints: readonly Object3D[], t: number) {
    if (!this.known) return;
    const { before, now } = this;
    // Nothing moved it in the newest tick, so it is still in its last pose.
    if (!this.fresh) t = 0;
    for (let i = 0, k = 0; i < joints.length; i++, k += poseSize) {
      const { position, quaternion, scale } = joints[i], visible = now[k + 10] > 0;
      // A part that has just come into view has nothing to move from.
      const u = visible && !before[k + 10] ? 1 : t, a = u < 1 ? before : now;
      joints[i].visible = this.fresh ? visible : before[k + 10] > 0;
      position.set(MathUtils.lerp(a[k], now[k], u), MathUtils.lerp(a[k + 1], now[k + 1], u), MathUtils.lerp(a[k + 2], now[k + 2], u));
      quaternion.copy(from.fromArray(a, k + 3).slerp(to.fromArray(now, k + 3), u));
      scale.set(MathUtils.lerp(a[k + 7], now[k + 7], u), MathUtils.lerp(a[k + 8], now[k + 8], u), MathUtils.lerp(a[k + 9], now[k + 9], u));
    }
    joints[0].position.add(this.glide.offset);
  }
}

// ---- A fighter: the columns of the skeleton, as they are
class Stand {
  readonly at = new Vector3();
  yaw = 0;
  readonly stance = new StanceRow();
  copy(other: Stand) { this.at.copy(other.at); this.yaw = other.yaw; blendStance(other.stance, other.stance, 0, this.stance); }
}
function blendStance(a: StanceRow, b: StanceRow, t: number, out: StanceRow) {
  for (let i = 0; i < out.joints.length; i++) {
    out.joints[i].at.lerpVectors(a.joints[i].at, b.joints[i].at, t);
    out.joints[i].turn.slerpQuaternions(a.joints[i].turn, b.joints[i].turn, t);
  }
  out.bladeLength = MathUtils.lerp(a.bladeLength, b.bladeLength, t);
  for (let i = 0; i < 2; i++) {
    out.gripTurns[i].slerpQuaternions(a.gripTurns[i], b.gripTurns[i], t);
    out.gripRolls[i] = a.gripRolls[i] + turnBy(a.gripRolls[i], b.gripRolls[i]) * t;
    out.swivels[i].pole.lerpVectors(a.swivels[i].pole, b.swivels[i].pole, t);
    out.swivels[i].grip.slerpQuaternions(a.swivels[i].grip, b.swivels[i].grip, t);
    out.swivels[i].opening = MathUtils.lerp(a.swivels[i].opening, b.swivels[i].opening, t);
  }
  out.armTime = b.armTime;
}
export class StanceTrack {
  private before = new Stand();
  private now = new Stand();
  private readonly shown = new Stand();
  private known = false;
  readonly glide = new Glide();
  // Forget the last place, for one who stands somewhere else entirely.
  forget() { this.known = false; this.glide.offset.set(0, 0, 0); }
  turn() { if (this.known) [this.before, this.now] = [this.now, this.before]; }
  take(at: Vector3, yaw: number, stance: StanceRow) {
    const { now } = this;
    now.at.copy(at);
    now.yaw = yaw;
    blendStance(stance, stance, 0, now.stance);
    // Waking up in the clearing is not a step from wherever they lay.
    if (!this.known || now.at.distanceTo(this.before.at) > Glide.farthest) this.before.copy(now);
    this.known = true;
  }
  root(out: Vector3) { return out.copy(this.now.at); }
  correct(error: Vector3) {
    this.glide.add(error);
    this.before.at.sub(error);
  }
  lay(rig: { readonly root: Object3D; takeStance(stance: StanceRow): void }, t: number) {
    if (!this.known) return;
    const { before, now, shown } = this;
    rig.root.position.lerpVectors(before.at, now.at, t).add(this.glide.offset);
    rig.root.rotation.set(0, before.yaw + turnBy(before.yaw, now.yaw) * t, 0);
    blendStance(before.stance, now.stance, t, shown.stance);
    rig.takeStance(shown.stance);
  }
}
