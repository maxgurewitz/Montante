import { MathUtils, Quaternion, Vector3, type Object3D } from "three";
import type { Figure } from "../figures";
import { heroJoints } from "../humanFit";
import { droppedBlade } from "../playerKnockdown";
import { copyRow, group, table } from "../rules/columns";
import type { Entity } from "../rules/ecs";
import { Facing, Knocked, Position, Stance } from "../rules/schema";
import { poseSize, readPose, type Bones } from "../skeleton";
import { type HeroRig, type Stance as OneStance, stance, takeStance } from "../swordsmanPose";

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
const at = new Vector3(), turn = new Quaternion();
const up = new Vector3(0, 1, 0);
const turnBy = (a: number, b: number) => Math.atan2(Math.sin(b - a), Math.cos(b - a));
// A pose brings an upright body's turn back as a quaternion. Give its root a
// plain yaw again, for whoever reads that.
export const upright = ({ quaternion: { y, w }, rotation }: Object3D) => { rotation.set(0, 2 * Math.atan2(y, w), 0); };

// The place and the turn of each joint in the last two ticks.
export abstract class JointTrack {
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

// ---- A creature: the rows of all its joints
const lookSize = poseSize - stride, shownAt = lookSize - 1;
export class PoseTrack extends JointTrack {
  // The rest of each row: how it is stretched and swollen, and whether it shows.
  private lastLook = new Float64Array(this.count * lookSize);
  private look = new Float64Array(this.count * lookSize);
  private readonly numbers = new Float64Array(this.count * poseSize);
  protected swap() { [this.lastLook, this.look] = [this.look, this.lastLook]; }
  protected start() { this.lastLook.set(this.look); }

  take(bones: Bones) {
    const { look } = this, numbers = readPose(bones, this.numbers);
    for (let i = 0, k = 0; i < this.count; i++, k += poseSize) {
      this.write(i, at.fromArray(numbers, k), turn.fromArray(numbers, k + 3));
      for (let j = 0; j < lookSize; j++) look[i * lookSize + j] = numbers[k + stride + j];
    }
    this.taken();
  }
  // The pose at a moment between the two ticks, for a model on the screen.
  // Undefined until there has been one.
  lay(t: number) {
    if (!this.posed) return;
    const { lastLook, look, moved, numbers } = this;
    for (let i = 0, k = 0, n = 0; i < this.count; i++, k += poseSize, n += lookSize) {
      const seen = lastLook[n + shownAt] > 0, shows = moved ? look[n + shownAt] > 0 : seen;
      // A part that has just come into view has nothing to move from.
      const u = !moved ? 0 : shows && !seen ? 1 : t;
      this.read(i, u, at, turn);
      at.toArray(numbers, k);
      turn.toArray(numbers, k + 3);
      for (let j = 0; j < shownAt; j++) numbers[k + stride + j] = lerp(lastLook[n + j], look[n + j], u);
      numbers[k + poseSize - 1] = Number(shows);
    }
    return numbers;
  }
}

// ---- A fighter: their row of the skeleton's columns, with the root before it
const oneStance = (): OneStance => table(group(stance), 1);
// Everything in a stance but the joints.
function blendGrip(a: OneStance, b: OneStance, t: number, out: OneStance) {
  out.bladeLength[0] = lerp(a.bladeLength[0], b.bladeLength[0], t);
  for (let i = 0; i < 2; i++) {
    out.gripTurns.at(i).slerpQuaternions(a.gripTurns.at(i), b.gripTurns.at(i), t);
    out.gripRolls[i] = a.gripRolls[i] + turnBy(a.gripRolls[i], b.gripRolls[i]) * t;
    out.swivels.pole.at(i).lerpVectors(a.swivels.pole.at(i), b.swivels.pole.at(i), t);
    out.swivels.grip.at(i).slerpQuaternions(a.swivels.grip.at(i), b.swivels.grip.at(i), t);
    out.swivels.opening[i] = lerp(a.swivels.opening[i], b.swivels.opening[i], t);
  }
  out.armTime[0] = b.armTime[0];
  out.armStep[0] = b.armStep[0];
}
const facing = new Quaternion();
interface Dropped { lies: boolean; at: Vector3; turn: Quaternion }
const dropped = (): Dropped => ({ lies: false, at: new Vector3(), turn: new Quaternion() });
export class StanceTrack extends JointTrack {
  private last = oneStance();
  private stance = oneStance();
  // The sword of the dying lies in the grass, though it is still a joint of the
  // hand. As their arm is dragged away, a pose halfway between two turns of the
  // hand would throw it about, so it moves by itself.
  private lastBlade = dropped();
  private blade = dropped();
  constructor() { super(1 + heroJoints); }
  forget() { super.forget(); this.lastBlade.lies = this.blade.lies = false; }
  protected swap() {
    [this.last, this.stance] = [this.stance, this.last];
    [this.lastBlade, this.blade] = [this.blade, this.lastBlade];
  }
  protected start() { copyRow(this.last, 0, this.stance, 0); }

  take(f: Entity) {
    const { joints } = Stance;
    this.write(0, Position.at(f), facing.setFromAxisAngle(up, Facing.yaw[f]));
    for (let i = 0; i < heroJoints; i++) this.write(i + 1, joints.at.at(f * heroJoints + i), joints.turn.at(f * heroJoints + i));
    copyRow(this.stance, 0, Stance, f);
    const { blade } = this;
    blade.lies = Knocked.has(f) && !!Knocked.fatal[f];
    if (blade.lies) droppedBlade(Knocked, f, blade.at, blade.turn);
    this.taken();
  }
  // Where they stand and which way they face, whoever poses the rest.
  place(root: Object3D, t: number) {
    if (!this.posed) return;
    this.read(0, t, root.position, root.quaternion);
    upright(root);
  }
  // `fit` may still change the pose before the model takes it.
  lay(figure: Figure, t: number, fit?: (hero: HeroRig) => void) {
    if (!this.posed) return;
    const { last, stance } = this, hero = figure.hero!, shown = hero.stance;
    this.place(figure.root, t);
    for (let i = 0; i < heroJoints; i++) this.read(i + 1, t, shown.joints.at.at(i), shown.joints.turn.at(i));
    if (this.moved) blendGrip(last, stance, t, shown);
    else blendGrip(last, last, 0, shown);
    takeStance(hero);
    fit?.(hero);
    this.layBlade(figure.root, hero, t);
    figure.wear();
  }
  private layBlade(standing: Object3D, { root, weapon }: HeroRig, t: number) {
    const { lastBlade: a, blade: b, moved } = this;
    // In the tick in which it slips from the hand, it still moves with that.
    if (!a.lies || moved && !b.lies) return;
    at.copy(a.at);
    turn.copy(a.turn);
    if (moved) { at.lerp(b.at, t); turn.slerp(b.turn, t); }
    // Only the figure stands where the fighter does. The root of its rig does not.
    const hand = weapon.parent!;
    weapon.position.copy(hand.worldToLocal(root.localToWorld(standing.worldToLocal(at))));
    turn.premultiply(standing.getWorldQuaternion(q).invert()).premultiply(root.getWorldQuaternion(q));
    weapon.quaternion.copy(hand.getWorldQuaternion(q).invert()).multiply(turn);
  }
}
