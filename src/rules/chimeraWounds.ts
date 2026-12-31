import { Box3, Line3, MathUtils, Matrix4, type Plane, Triangle, Vector3 } from "three";
import { chimeraSize, headAtJoint, peltAtJoint } from "../chimeraRig";
import { beginBlow, blowDuration, type HitRegion } from "../chimeraImpact";
import { lionShoulder } from "../chimeraModel";
import { ramCollarFrame, ramContact } from "../chimeraRam";
import { boundTakeoff, boundTouchdown, needsTurnaround, noteWound } from "../chimeraTactics";
import { type Blast, blastContact } from "../cinderBombs";
import { bladeBlow, type Blow } from "../sever";
import type { Joint } from "../skeleton";
import { bladeContact } from "../skin";
import { BladeVolume } from "../swordHitbox";
import { chimeraLives, dropBraces, inPounce, planBrace } from "./chimera";
import { chimeraAge, chimeraRig, hangs, hasHead, keepPose } from "./chimeraPose";
import { drop, push } from "./columns";
import type { Entity } from "./ecs";
import { fx } from "./effects";
import { drawBlood } from "./gifts";
import { blowIn, cutOf, Hits, shove, Shoves, trianglesOf, type Wounder } from "./hits";
import { arena, Bounding, chimera, ChimeraBlow, ChimeraEntrance, ChimeraPose, Dying, Flinching, Hanging, headAt, Health,
  Lion, Mind, Position, Ram, Run, Serpent, Sword, Tactics } from "./schema";

// What the fighters do to the Chimera.
//
//   cutChimera, blastChimera, shakeChimera    find what they met -> Hits, Shoves
//   woundChimera                              Hits, Shoves -> Health, the pose
//
// Each head has a pool of its own. The first contact of a stroke also drains
// the body that all three live on.

// Where a cut lies on the skin it opened, however the animal is bent.
export interface SkinCut { point: Vector3; plane: Plane; travel: Vector3; a: Triangle; b: Triangle }
// `skin` is the joint that wears it, and `fallen` the head that this blow took.
export interface ChimeraWound {
  skin: number; cut: SkinCut; blow: Blow; damage: number; strike: number; source: Wounder; fallen?: number; dead: boolean;
}

const v = (x = 0, y = 0, z = 0) => new Vector3(x, y, z);
const { smootherstep: ease, clamp } = MathUtils, up = v(0, 1, 0);
const headIds = [Lion, Ram, Serpent];
type Within = (point: Vector3) => boolean;
const livingHead = (joint: number) => headAtJoint[joint] >= 0 && hasHead(headAtJoint[joint]) ? headAtJoint[joint] : -1;

// ---- Finding what they met
// A head, or else the body, and the joint whose skin was opened.
export interface PartHit { who: Entity; joint: number; point: Vector3 }
const reach = new Box3(), posed = new Box3(), unbent = new BladeVolume(), edge = new Line3(), nearest = v();
// The skull, jaw and all neck links share their animal's damage pool. A broad
// cut can reach several heads but only enters each damage pool once. A fighter
// who is named meets each of them once in a stroke.
export function cutChimera(a: Triangle, b: Triangle, within: Within, volume?: BladeVolume, f?: Entity): PartHit[] {
  if (!chimeraLives() || (volume && volume.bounds.distanceToPoint(Position.at(chimera)) >= 4 * chimeraSize + .6)) return [];
  const { bones: { joints }, parts: { necks, heads }, bend: { pelt, collar } } = chimeraRig();
  reach.setFromPoints([a.a, a.b, a.c, b.a, b.b, b.c]);
  if (volume) reach.union(volume.bounds);
  edge.set(a.a, a.b);
  const best = new Map<number, { distance: number; joint: number; point: Vector3 }>();
  for (const joint of joints) {
    if (!joint.skin) continue;
    const { index } = joint, head = livingHead(index), piece = peltAtJoint[index];
    if (f && (head < 0 ? Sword.bossHit[f] : Sword.headsHit.has(f, headAt(head)))) continue;
    let point: Vector3 | undefined;
    if (piece >= 0) {
      if (!pelt.posedBounds(piece, joint.skin.box, joint.matrixWorld, posed).intersectsBox(reach)) continue;
      // The skin is tested as it was modelled, so bring the blade to it.
      const rest = (p: Vector3) => joint.localToWorld(unbend(joint, p));
      point = (bladeContact(joint, triangleAt(a, rest), triangleAt(b, rest)) ?? (volume && unbent.mapFrom(volume, rest).skinContact(joint)))?.point;
      if (point) joint.localToWorld(joint.worldToLocal(point).applyMatrix4(pelt.deformation(piece, point)));
    } else if (joint === necks[Ram]) point = ramContact(joint, a, b, collar, volume)?.point;
    else if (joint === heads[Ram]) point = ramContact(joint, a, b, undefined, volume)?.point;
    else point = bladeContact(joint, a, b, volume)?.point;
    if (!point || !within(point)) continue;
    const distance = edge.closestPointToPoint(point, true, nearest).distanceToSquared(point);
    if (distance < (best.get(head)?.distance ?? Infinity)) best.set(head, { distance, joint: index, point });
  }
  if (best.size > 1) best.delete(-1);
  return [...best].sort(([, a], [, b]) => a.distance - b.distance).map(([head, { joint, point }]) => {
    if (f && head >= 0) Sword.headsHit.add(f, headAt(head));
    return { who: head < 0 ? chimera : headAt(head), joint, point };
  });
}
const triangleAt = ({ a, b, c }: Triangle, at: (p: Vector3) => Vector3) => new Triangle(at(a), at(b), at(c));
// Where a point on the bent skin lies while the animal is at rest, in the space
// of its joint. The bend depends on that place, so close in on it.
function unbend(joint: Joint, world: Vector3) {
  const local = joint.worldToLocal(world.clone()), rest = local.clone(), { pelt } = chimeraRig().bend, piece = peltAtJoint[joint.index];
  for (let i = 0; i < 3; i++) rest.copy(local).applyMatrix4(pelt.deformation(piece, rest).invert());
  return rest;
}

// A head that hangs from a cut neck takes no more wounds, but it swings.
export function jostleHeads(a: Triangle, b: Triangle, dt: number, f: Entity, within: Within, volume?: BladeVolume) {
  if (!chimeraLives()) return;
  const { hanging, parts } = chimeraRig();
  for (const [i, head] of hanging.entries()) {
    if (!hangs(i) || Sword.jostled.has(f, headAt(i))) continue;
    const skull = parts.heads[i], hit = i === Ram ? ramContact(skull, a, b, undefined, volume) : bladeContact(skull, a, b, volume);
    if (!hit || !within(hit.point)) continue;
    Sword.jostled.add(f, headAt(i));
    const blow = bladeBlow(a, b, hit.point, dt);
    head.impulse(blow.travel, Math.min(5, blow.speed * .22) * (i === Ram ? .74 : 1));
  }
}

export function blastChimera(center: Vector3, size: Blast): PartHit[] {
  const hit = chimeraLives() && blastContact(chimeraRig().bones.joints, center, size);
  if (!hit) return [];
  const { index: joint, point, damaging, pressure } = hit, head = livingHead(joint);
  if (damaging) return [{ who: head < 0 ? chimera : headAt(head), joint, point }];
  shove(chimera, "blast", { from: center, joint, point, response: .52 * pressure });
  return [];
}
// The wave runs along the ground, and catches the first paw that is on it.
export function shakeChimera(center: Vector3, previous: number, front: number) {
  if (chimeraLives()) for (const { hip, paw } of chimeraRig().parts.legs) {
    const point = paw.getWorldPosition(v()), distance = Math.hypot(point.x - center.x, point.z - center.z);
    if (point.y > .55 || distance > front + .20 || distance < previous - .36) continue;
    shove(chimera, "wave", { from: center, joint: hip.index, point });
    return true;
  }
  return false;
}

export function chimeraAimPoint(from: Vector3, reach: number, within: Within) {
  if (!chimeraLives()) return;
  const { heads, body } = chimeraRig().parts;
  let best = reach * reach, target: Vector3 | undefined;
  for (const i of headIds) {
    if (!hasHead(i)) continue;
    const point = heads[i].getWorldPosition(v()), distance = point.distanceToSquared(from);
    if (distance >= best || !within(point)) continue;
    target = point;
    best = distance;
  }
  if (target) return target;
  const center = body.getWorldPosition(v());
  if (center.distanceToSquared(from) < best && within(center)) return center;
}

// ---- What that did
export function woundChimera() {
  if (!Mind.has(chimera)) return;
  let touched = false;
  for (let i = 0; i < Hits.count[0]; i++) {
    const who = Hits.who[i];
    // A partner's blow in the same tick may have come first.
    if (!chimeraLives() || (who !== chimera && !(headIds.some(head => headAt(head) === who) && Health.has(who)))) continue;
    wound(who, i);
    touched = true;
  }
  for (let i = 0; i < Shoves.count[0]; i++) {
    if (Shoves.who[i] !== chimera || !chimeraLives()) continue;
    const joint = chimeraRig().bones.joints[Shoves.joint[i]], point = Shoves.point.at(i).clone(), from = Shoves.from.at(i);
    if (Shoves.source.of(i) === "wave") {
      const travel = v(point.x - from.x, .24, point.z - from.z).normalize();
      flinchAt(joint, point, travel, .54);
      flinchAt(joint.parent!, point, travel, .26);
    } else react(joint, point, point.clone().sub(from).normalize(), Shoves.response[i], "blast");
    touched = true;
  }
  // Losing a head changes the pose that the next tick starts from.
  if (touched) keepPose();
}
function wound(who: Entity, i: number) {
  const joint = chimeraRig().bones.joints[Hits.joint[i]], head = who === chimera ? -1 : who - headAt(0);
  const by = Hits.by[i], source = Hits.source.of(i), damage = Hits.damage[i], strike = Hits.strike[i], blow = blowIn(Hits, i), first = !Hits.again[i];
  const cut = cutAt(joint, blow, ...trianglesOf(i)), force = clamp(.20 + damage * .16 + blow.speed * .012, .34, 1.35);
  react(joint, blow.point, blow.travel, force, source, head >= 0 && Health.left[who] <= damage && head === Mind.attackHead[chimera]);
  if (first) {
    Mind.left[chimera] = Math.max(0, Mind.left[chimera] - damage);
    if (source !== "bite") noteWound(Tactics, chimera);
  }
  let fallen: number | undefined;
  if (head >= 0) {
    Health.left[who] = Math.max(0, Health.left[who] - damage);
    if (Health.left[who] === 0) dropHead(fallen = head, blow, force);
  }
  if (Mind.left[chimera] === 0) for (const other of headIds) if (hasHead(other)) dropHead(other, blow, force);
  const dead = !chimeraLives(), loses = dead || fallen !== undefined;
  // An airborne body still lands after its attacking head dies.
  if (dead || fallen === Mind.attackHead[chimera]) Mind.hit[chimera] = 1;
  if (dead) {
    Run.kills[arena]++;
    Dying.add(chimera, { by, strike, skin: joint.index, ...cutOf(blow) });
  } else if (loses) drawBlood(by);
  fx.chimeraWound(by, { skin: joint.index, cut, blow, damage, strike, source, fallen, dead });
  if (source !== "sword" && source !== "slam") return;
  fx.cut(by, blow, loses, first);
  fx.shake(by, loses ? .18 : .08);
  if (fallen !== undefined) Sword.jostled.add(by, headAt(fallen));
}

function dropHead(head: number, blow: Blow, force: number) {
  const { parts: { necks, jaws }, hanging, bones: { joints } } = chimeraRig();
  Health.remove(headAt(head));
  if (head === Serpent) { jaws[Serpent]!.rotation.set(-.33, 0, 0); return; }
  const neck = necks[head], { count, room, joint } = Flinching;
  // The neck is limp now, with everything on it.
  for (let k = count[chimera] - 1; k >= 0; k--) {
    const kicked = joints[joint[chimera * room + k]];
    if (kicked === neck || kicked.isBelow(neck)) drop(Flinching, chimera, k);
  }
  Hanging.add(headAt(head));
  hanging[head].begin(ChimeraPose.massVelocity.at(chimera * 2 + head), blow.travel.clone().multiplyScalar(2.4 * force),
    head === Lion ? lionShoulder : neck.position);
}

function flinchAt(joint: Joint, point: Vector3, travel: Vector3, strength: number) {
  const inverse = joint.matrixWorld.clone().invert(), direction = travel.clone().transformDirection(inverse);
  const axis = joint.worldToLocal(point.clone()).cross(direction);
  if (axis.lengthSq() < .002) axis.crossVectors(up, direction);
  if (axis.lengthSq() < .002) axis.set(1, 0, 0);
  // The old delta is still applied to the rig. Remove it on the next
  // update and let its residual settle beneath the new impulse.
  const { count, room } = Flinching, first = chimera * room, last = first + count[chimera];
  let at = first;
  while (at < last && Flinching.joint[at] !== joint.index) at++;
  if (at === last) at = push(Flinching, chimera, { joint: joint.index });
  Flinching.axis.at(at).copy(axis).normalize();
  Flinching.direction.at(at).copy(travel).transformDirection(joint.parent!.matrixWorld.clone().invert());
  Flinching.strength[at] = strength;
  Flinching.age[at] = 0;
  Flinching.residualRotation.at(at).copy(Flinching.rotation.at(at));
  Flinching.residualOffset.at(at).copy(Flinching.offset.at(at));
}

function react(struck: Joint, at: Vector3, travel: Vector3, strength: number, source: Wounder, disablingHead = false) {
  ChimeraEntrance.remove(chimera);
  const { root, body, shoulders, ribs, pelvis, legs, necks, heads: skulls, jaws, tail } = chimeraRig().parts, { snake } = chimeraRig();
  const leaping = Bounding.has(chimera), stalking = Mind.state.of(chimera) === "stalk", timer = Mind.timer[chimera];
  const injured = legs.findIndex(({ hip, knee, ankle, paw }) => [hip, knee, ankle, paw].includes(struck)), leg = injured < 0 ? undefined : legs[injured];
  const point = root.worldToLocal(at.clone()), direction = travel.clone().transformDirection(root.matrixWorld.clone().invert());
  if (direction.lengthSq() < .01) direction.set(-Math.sign(point.x) || 1, -.2, 0).normalize();
  const part = headAtJoint[struck.index], face = tail.includes(struck) ? -1 : part;
  const region: HitRegion = leg ? leg.rear ? "hindleg" : "foreleg" : part === Serpent ? "serpent" : face >= 0 ? "muzzle" : "barrel";
  const attacking = Mind.state.of(chimera) === "wind" || Mind.state.of(chimera) === "rush";
  const escaping = leaping ? Bounding.kind.of(chimera) === "turnaround" : stalking && needsTurnaround(Tactics, chimera);
  // A hound never staggers it.
  const recoilOnly = (source === "bite" || (source === "sword" && (attacking || escaping))) && !disablingHead;
  const airborne = inPounce() || (leaping && timer >= boundTakeoff(Bounding, chimera) && timer < boundTouchdown(Bounding, chimera));
  // Blend a stagger out of the captured pose. During a continuing attack
  // layer the local deflection directly onto the moving skeleton.
  const frames = airborne || recoilOnly ? [] :
    [body, shoulders, ribs, pelvis, ...necks, skulls[Ram], jaws[Lion]!, ...legs.map(({ paw }) => paw)];
  const loaded = leg ? 1 - ease(leg.paw.getWorldPosition(v()).y, .16, .68) : 1;
  // The barrel already flexes on its three spine frames. A second rigid
  // kick to its parent would drag all four planted paws sideways.
  if (part === Serpent) snake.strike(tail.indexOf(struck), at, travel, strength);
  else if (struck !== body && (part < 0 || hasHead(part))) flinchAt(struck, at, travel, (leg ? .82 - .21 * loaded : .78) * strength);
  // Keep the landing brace from a previous slam if a cut follows it in flight.
  if (!recoilOnly || Mind.landingStagger[chimera] === 0) {
    ChimeraBlow.add(chimera);
    beginBlow(ChimeraBlow, chimera, region, point, direction, strength * (.65 + .35 * loaded), frames, face, injured);
  }
  if (recoilOnly) return;
  const duration = blowDuration(ChimeraBlow, chimera), drift = Mind.staggerSpeed.at(chimera);
  drift.multiplyScalar(Mind.stagger[chimera] > 0 ? .55 : 0).addScaledVector(travel, 1.9 * ChimeraBlow.force[chimera]).setY(0).clampLength(0, 4.5);
  drift.addScaledVector(v(0, 0, -1).applyQuaternion(root.quaternion), Math.min(Mind.movingSpeed[chimera], 6) * .60);
  if (airborne) {
    if (inPounce() && (source === "slam" || source === "shot")) Mind.hit[chimera] = 1;
    Mind.landingStagger[chimera] = duration;
    dropBraces();
    return;
  }
  if (attacking) Mind.counterUntil[chimera] = chimeraAge() + 5.8;
  Mind.bracedClaw[chimera] = 0;
  Bounding.remove(chimera);
  Mind.landingStagger[chimera] = 0;
  planBrace();
  Mind.stagger[chimera] = duration;
  Mind.state.set(chimera, "stalk");
  Mind.hit[chimera] = 1;
  Mind.timer[chimera] = Mind.approachSpeed[chimera] = Mind.turnRate[chimera] = 0;
}

// ---- Where the wound lies
function cutAt(joint: Joint, blow: Blow, a: Triangle, b: Triangle): SkinCut {
  const { parts: { necks }, bend: { pelt, collar } } = chimeraRig(), toSkin = joint.matrixWorld.clone().invert(), piece = peltAtJoint[joint.index];
  const onSkin = (matrix: Matrix4, point: Vector3, at: (p: Vector3) => Vector3) => ({ point, plane: blow.plane.clone().applyMatrix4(matrix),
    travel: blow.travel.clone().transformDirection(matrix), a: triangleAt(a, at), b: triangleAt(b, at) });
  if (piece >= 0) {
    const point = unbend(joint, blow.point), deformation = pelt.deformation(piece, point);
    return onSkin(deformation.invert().multiply(toSkin), point, p => unbend(joint, p));
  }
  const at = (p: Vector3) => p.clone().applyMatrix4(toSkin);
  if (joint !== necks[Ram]) return onSkin(toSkin, at(blow.point), at);
  const rest = uncollar(joint, at(blow.point), collar);
  toSkin.premultiply(ramCollarFrame(rest, collar, new Matrix4()).invert());
  return onSkin(toSkin, rest, at);
}
// The ram's collar blends into the shoulders. The blow lies on a point of the
// skin, so find which one that is.
function uncollar({ skin }: Joint, posed: Vector3, collar: readonly Matrix4[]) {
  const point = v(), bent = v(), frame = new Matrix4(), best = v();
  let gap = Infinity;
  for (let i = 0; i < skin!.count; i++) {
    skin!.point(i, point);
    const distance = bent.copy(point).applyMatrix4(ramCollarFrame(point, collar, frame)).distanceToSquared(posed);
    if (distance >= gap) continue;
    gap = distance;
    best.copy(point);
  }
  return best;
}
