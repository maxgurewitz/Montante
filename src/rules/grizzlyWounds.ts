import { Box3, Line3, Triangle, Vector3 } from "three";
import { type Blast, blastContact } from "../cinderBombs";
import type { Blow } from "../sever";
import type { Joint } from "../skeleton";
import { bladeContact } from "../skin";
import type { BladeVolume } from "../swordHitbox";
import type { PartHit, SkinCut } from "./chimeraWounds";
import type { Entity } from "./ecs";
import { fx } from "./effects";
import { breakHold, grizzlyLives, interrupt, isKeening, nextStage, noticeGrizzly, provoke, stagger } from "./grizzly";
import { grizzlyRig } from "./grizzlyPose";
import { blowIn, cutOf, Hits, shove, Shoves, trianglesOf, type Wounder } from "./hits";
import { arena, Facing, grizzly, GrizzlyDying, GrizzlyMind, GrizzlyPose, Position, Run, Sword } from "./schema";

// What the fighters do to the grizzly. It has one pool of health.
//
//   cutGrizzly, blastGrizzly, shakeGrizzly    find what they met -> Hits, Shoves
//   woundGrizzly                              Hits, Shoves -> health, the pose

export interface GrizzlyWound { skin: number; cut: SkinCut; blow: Blow; damage: number; strike: number; source: Wounder; dead: boolean }

const v = (x = 0, y = 0, z = 0) => new Vector3(x, y, z), up = v(0, 1, 0);
type Within = (point: Vector3) => boolean;

// ---- Finding what they met
const edge = new Line3(), nearest = v(), reach = new Box3(), posed = new Box3();
// A fighter who is named meets it once in a stroke.
export function cutGrizzly(a: Triangle, b: Triangle, within: Within, volume?: BladeVolume, f?: Entity): PartHit[] {
  if (!grizzlyLives() || (f && Sword.bossHit[f]) || (volume && volume.bounds.distanceToPoint(Position.at(grizzly)) >= 12)) return [];
  reach.setFromPoints([a.a, a.b, a.c, b.a, b.b, b.c]);
  if (volume) reach.union(volume.bounds);
  edge.set(a.a, a.b);
  let best = Infinity, found: PartHit | undefined;
  for (const joint of grizzlyRig().bones.joints) {
    if (!joint.skin || !posed.copy(joint.skin.box).applyMatrix4(joint.matrixWorld).intersectsBox(reach)) continue;
    const point = bladeContact(joint, a, b, volume)?.point;
    if (!point || !within(point)) continue;
    const distance = edge.closestPointToPoint(point, true, nearest).distanceToSquared(point);
    if (distance < best) { best = distance; found = { who: grizzly, joint: joint.index, point }; }
  }
  return found ? [found] : [];
}
export function blastGrizzly(center: Vector3, size: Blast): PartHit[] {
  const hit = grizzlyLives() && blastContact(grizzlyRig().bones.joints, center, size);
  if (!hit) return [];
  const { index: joint, point, damaging, pressure } = hit;
  if (damaging) return [{ who: grizzly, joint, point }];
  shove(grizzly, "blast", { from: center, joint, point, response: .5 * pressure });
  return [];
}
export function shakeGrizzly(center: Vector3, previous: number, front: number) {
  if (grizzlyLives()) for (const { upper, paw } of grizzlyRig().parts.legs) {
    const point = paw.getWorldPosition(v()), distance = Math.hypot(point.x - center.x, point.z - center.z);
    if (point.y > .9 || distance > front + .20 || distance < previous - .36) continue;
    shove(grizzly, "wave", { from: center, joint: upper.index, point, response: .5 });
    return true;
  }
  return false;
}
export function grizzlyAimPoint(from: Vector3, range: number, within: Within) {
  if (!grizzlyLives()) return;
  const { head, chest, pelvis } = grizzlyRig().parts;
  let best = range * range, target: Vector3 | undefined;
  for (const joint of [head, chest, pelvis]) {
    const point = joint.getWorldPosition(v()), distance = point.distanceToSquared(from);
    if (distance < best && within(point)) { best = distance; target = point; }
  }
  return target;
}

// ---- What that did
export function woundGrizzly() {
  if (!GrizzlyMind.has(grizzly)) return;
  for (let i = 0; i < Hits.count[0]; i++) if (Hits.who[i] === grizzly && grizzlyLives()) wound(i);
  for (let i = 0; i < Shoves.count[0]; i++) if (Shoves.who[i] === grizzly && grizzlyLives())
    flinch(Shoves.point.at(i).clone().sub(Shoves.from.at(i)).normalize(), Shoves.response[i]);
}
function wound(i: number) {
  const { joints } = grizzlyRig().bones, { neck, head, jaw } = grizzlyRig().parts, joint = joints[Hits.joint[i]];
  const by = Hits.by[i], source = Hits.source.of(i), strike = Hits.strike[i], blow = blowIn(Hits, i), Mind = GrizzlyMind;
  // While it screams its throat is bare.
  const throat = isKeening() && (joint === neck || joint === head || joint === jaw), damage = Hits.damage[i] * (throat ? 2 : 1);
  const cut = cutAt(joint, blow, ...trianglesOf(i));
  provoke();
  Mind.left[grizzly] = Math.max(0, Mind.left[grizzly] - damage);
  // A hound neither draws it away from whoever it is after nor breaks off its scream.
  if (source !== "bite") noticeGrizzly(by);
  flinch(blow.travel, .3 + .16 * damage);
  const dead = Mind.left[grizzly] === 0;
  if (dead) {
    stagger(1);
    Run.kills[arena]++;
    GrizzlyDying.add(grizzly, { by, strike, skin: joint.index, ...cutOf(blow) });
  } else {
    if (source === "slam" || source === "blast" || damage >= 4) breakHold(by);
    if (throat && source !== "bite") stagger(1.7);
    // It shrugs off a cut from the ground, but not a jumping slam or a bomb.
    if (source === "slam" || source === "blast") interrupt(blow.travel, Math.min(1.2, .5 + .16 * damage));
    nextStage();
  }
  fx.grizzlyWound(by, { skin: joint.index, cut, blow, damage, strike, source, dead });
  if (source !== "sword" && source !== "slam") return;
  fx.cut(by, blow, dead, true);
  fx.shake(by, dead ? .18 : .08);
}
// The whole body gives way along the blow, seen from its own side.
function flinch(travel: Vector3, force: number) {
  const push = travel.clone().applyAxisAngle(up, -Facing.yaw[grizzly]);
  GrizzlyPose.kick.at(grizzly).copy(push).multiplyScalar(Math.min(1.3, force));
  GrizzlyPose.kickAge[grizzly] = 0;
}
// The blow in the space of the joint that wears the skin.
function cutAt(joint: Joint, { point, plane, travel }: Blow, a: Triangle, b: Triangle): SkinCut {
  const toSkin = joint.matrixWorld.clone().invert(), at = (p: Vector3) => p.clone().applyMatrix4(toSkin);
  const flat = (t: Triangle) => new Triangle(at(t.a), at(t.b), at(t.c));
  return { point: at(point), plane: plane.clone().applyMatrix4(toSkin), travel: travel.clone().transformDirection(toSkin), a: flat(a), b: flat(b) };
}
