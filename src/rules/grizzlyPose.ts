import { MathUtils, Quaternion, Vector3 } from "three";
import { impactPulse } from "../chimeraImpact";
import { GrizzlyRig, grizzlySize, grizzlySkeleton, headAt, neckAt, pelvisAt, reachWith } from "../grizzlyRig";
import { claimRows, Joints, placeJoints } from "../skeleton";
import { fx } from "./effects";
import { Facing, grizzly, grizzlyDials, GrizzlyLegs, GrizzlyMind, GrizzlyPose, Position } from "./schema";
import { now } from "./time";

// How the grizzly stands and moves.
//
// `holdGrizzly` turns the dials towards a posture, `walkGrizzly` moves the
// paws that carry it, and `poseGrizzly` works out the skeleton from both.
const v = (x = 0, y = 0, z = 0) => new Vector3(x, y, z);
const { smootherstep: ease, clamp, lerp } = MathUtils, { sin, max, min, hypot } = Math;

let made: GrizzlyRig | undefined;
export const grizzlyRig = () => made ??= new GrizzlyRig(Joints, claimRows(grizzlySkeleton.length));

// ---- Posture
export type Dial = typeof grizzlyDials[number];
const dialAt = Object.fromEntries(grizzlyDials.map((name, i) => [name, grizzly * grizzlyDials.length + i])) as Record<Dial, number>;
export const dial = (name: Dial) => GrizzlyPose.dial[dialAt[name]];
export interface Posture extends Partial<Record<Dial, number>> {
  // Where the free paws go, in the space of the root: front left, front right.
  paws?: readonly (Vector3 | undefined)[];
  // How quickly it gets there.
  rate?: number; pawRate?: number;
}
export const resting: Record<Dial, number> = { rise: 0, crouch: .02, surge: 0, sway: 0, pitch: 0, roll: 0, chestPitch: 0, chestYaw: 0, neckPitch: .10, neckYaw: 0,
  headPitch: -.16, headYaw: 0, headRoll: 0, jaw: .10, swipe: 0 };
export function holdGrizzly(posture: Posture, dt: number) {
  const { rate = 7, pawRate = rate * 1.6, paws } = posture, share = dt ? -Math.expm1(-rate * dt) : 1, quick = dt ? -Math.expm1(-pawRate * dt) : 1;
  const { dial, reach, paw } = GrizzlyPose;
  for (const name of grizzlyDials) {
    const at = dialAt[name];
    dial[at] += ((posture[name] ?? resting[name]) - dial[at]) * share;
  }
  for (let i = 0; i < 2; i++) {
    const k = grizzly * 4 + i, to = paws?.[i], at = paw.at(k);
    if (to) {
      // A paw leaves the ground from where it stood.
      if (reach[k] < .02) at.copy(toRoot(GrizzlyLegs.planted.at(k)));
      at.lerp(to, quick);
      reach[k] += (1 - reach[k]) * quick;
    } else if (reach[k] > 0) {
      if (reach[k] === 1 || reach[k] > .98) GrizzlyLegs.planted.at(k).copy(homeOf(i));
      reach[k] = max(0, reach[k] - dt * 5);
    }
  }
}

// ---- The paws that carry it
const ankle = .09, turned = new Quaternion(), up = v(0, 1, 0);
const homes = [v(-.25, ankle, -.50), v(.25, ankle, -.50), v(-.21, ankle, .56), v(.21, ankle, .56)];
const fromRoot = (p: Vector3) => p.multiplyScalar(grizzlySize).applyQuaternion(turned.setFromAxisAngle(up, Facing.yaw[grizzly])).add(Position.at(grizzly));
const toRoot = (p: Vector3) => p.clone().sub(Position.at(grizzly)).applyQuaternion(turned.setFromAxisAngle(up, -Facing.yaw[grizzly])).divideScalar(grizzlySize);
const homeOf = (i: number) => fromRoot(homes[i].clone());
export function standGrizzly() {
  for (let i = 0; i < 4; i++) {
    const k = grizzly * 4 + i;
    GrizzlyLegs.planted.at(k).copy(homeOf(i));
    GrizzlyLegs.step[k] = 0;
  }
}
// Step wherever a paw has been left too far behind. `velocity` is that of the
// root, in metres a second.
export function walkGrizzly(velocity: Vector3, dt: number) {
  const { planted, from, to, step } = GrizzlyLegs, first = grizzly * 4, speed = velocity.length();
  const seconds = clamp(.62 - .038 * speed, .20, .62), stance = clamp(.72 - .05 * speed, .12, .7);
  const goal = (i: number, left: number) => homeOf(i).addScaledVector(velocity, left * seconds + stance * .5);
  let moving = 0;
  for (let i = 0; i < 4; i++) {
    const k = first + i;
    if (!step[k]) continue;
    moving++;
    step[k] = min(1, step[k] + dt / seconds);
    to.at(k).copy(goal(i, 1 - step[k]));
    if (step[k] < 1) continue;
    planted.at(k).copy(to.at(k));
    step[k] = 0;
    moving--;
    if (GrizzlyPose.reach[k] < .5 && dial("rise") < .5) fx.grizzlyPaw(planted.at(k), speed > 9 ? "push" : "step", Facing.yaw[grizzly], speed);
  }
  const room = speed > 10 ? 3 : speed > 4.6 ? 2 : 1, slack = .38 + min(1.1, .13 * speed);
  while (moving < room) {
    let worst = -1, most = slack;
    for (let i = 0; i < 4; i++) {
      const k = first + i;
      // The other leg of a pair keeps its hold, unless it gallops.
      if (step[k] || (speed < 10 && step[first + (i ^ 1)]) || (i < 2 && GrizzlyPose.reach[k] > .4)) continue;
      const home = homeOf(i), off = hypot(planted.x[k] - home.x, planted.z[k] - home.z);
      if (off > most) { most = off; worst = i; }
    }
    if (worst < 0) break;
    from.at(first + worst).copy(planted.at(first + worst));
    to.at(first + worst).copy(goal(worst, 1));
    step[first + worst] = 1e-6;
    moving++;
  }
}

// All four paws come along through the air, the hind ones trailing.
export function leapGrizzly() {
  for (let i = 0; i < 4; i++) {
    const k = grizzly * 4 + i, home = homes[i].clone();
    if (i > 1) home.z += .30;
    GrizzlyLegs.planted.at(k).copy(fromRoot(home));
    GrizzlyLegs.step[k] = 0;
  }
}

// ---- The skeleton
const target = v(), pole = v(), arm = v(), trail = v(), swing = v(), flat = new Quaternion(), above = new Quaternion(), tilt = new Quaternion(), right = v(1, 0, 0);
export function poseGrizzly() {
  const { bones, parts: { root, pelvis, chest, neck, head, jaw, legs, fingers } } = grizzlyRig(), { reach, paw } = GrizzlyPose;
  bones.rest();
  root.position.copy(Position.at(grizzly));
  root.rotation.y = Facing.yaw[grizzly];
  const rise = dial("rise"), age = now - GrizzlyMind.since[grizzly], breath = sin(age * (2.1 + .5 * GrizzlyMind.stage[grizzly])), first = grizzly * 4;
  // The back dips over the paws that are in the air, more on the bad side.
  let bob = 0, lean = 0;
  for (const { i, side, rear } of legs) {
    const s = GrizzlyLegs.step[first + i], lift = s ? sin(Math.PI * s) : 0;
    bob += lift * (rear ? .006 : .010) * (GrizzlyMind.stage[grizzly] === 2 && i === 0 ? 5 : 1);
    lean += lift * side * .022;
  }
  const kick = impactPulse(GrizzlyPose.kickAge[grizzly], 0, .5), push = GrizzlyPose.kick.at(grizzly);
  pelvis.position.set(pelvisAt.x + dial("sway"), pelvisAt.y - dial("crouch") - bob * (1 - rise) - .05 * rise, pelvisAt.z + dial("surge") + .05 * rise);
  pelvis.rotation.set(dial("pitch") + 1.24 * rise + kick * .16 * push.z, kick * .10 * push.x, dial("roll") - lean - kick * .20 * push.x);
  chest.rotation.set(dial("chestPitch") + .10 * rise + .012 * breath + kick * .12 * push.z, dial("chestYaw"), -lean * .8 - kick * .12 * push.x);
  neck.position.copy(neckAt);
  neck.rotation.set(dial("neckPitch") - .55 * rise - .014 * breath + kick * .3 * push.z, dial("neckYaw") * .55 + kick * .26 * push.x, 0);
  head.position.copy(headAt);
  head.rotation.set(dial("headPitch") - .72 * rise, dial("headYaw") + dial("neckYaw") * .45 + kick * .30 * push.x, dial("headRoll"));
  jaw.rotation.x = -dial("jaw") - .02 * breath;
  root.updateWorldMatrix(false, true);
  for (const leg of legs) {
    const { i, rear, upper, lower, paw: foot, side } = leg, k = first + i, s = GrizzlyLegs.step[k], hold = upper.parent!;
    target.copy(GrizzlyLegs.planted.at(k));
    let roll = 0;
    if (s) {
      target.lerpVectors(GrizzlyLegs.from.at(k), GrizzlyLegs.to.at(k), ease(s, 0, 1));
      target.y += sin(Math.PI * s) * (rear ? .34 : .44);
      roll = sin(2 * Math.PI * min(1, s * 1.1)) * .55;
    }
    const free = i < 2 ? ease(reach[k], 0, 1) : 0;
    if (free) target.lerp(root.localToWorld(swing.copy(paw.at(k))), free);
    // Elbows bend back, or down once it stands on two legs, and knees forward.
    pole.set(side * (rear ? .22 : .30), rear ? .15 : -.9 * max(rise, free * .4), rear ? -1 : 1 - .7 * rise);
    pole.applyQuaternion(root.quaternion);
    const swipe = free * dial("swipe");
    if (swipe) {
      // In a swipe the elbow trails outside the arc, and the claws lead.
      arm.copy(target).sub(hold.localToWorld(swing.copy(upper.position)));
      trail.set(-arm.z, 0, arm.x).multiplyScalar(side).normalize().setY(-.35);
      pole.normalize().lerp(trail, swipe);
    }
    pole.applyQuaternion(hold.getWorldQuaternion(above).invert());
    reachWith(leg, hold.worldToLocal(target), pole.normalize());
    if (swipe) lower.quaternion.multiply(tilt.setFromAxisAngle(up, side * swipe * Math.PI / 2));
    upper.updateWorldMatrix(false, true);
    // The sole lies flat, and claws that reach out follow the arm.
    flat.setFromAxisAngle(up, Facing.yaw[grizzly] - side * .10).multiply(tilt.setFromAxisAngle(right, -roll));
    foot.quaternion.copy(lower.getWorldQuaternion(above).invert()).multiply(flat);
    if (free) foot.quaternion.slerp(tilt.setFromAxisAngle(right, -.95 - .35 * dial("swipe")), free);
    if (swipe) foot.quaternion.premultiply(tilt.setFromAxisAngle(up, side * swipe * Math.PI / 2));
    // Hands hang half closed, and spread to seize. On the ground the fingers
    // push off last.
    if (i < 2) fingers[i].rotation.x = lerp(.35 * roll, lerp(lerp(-.75, .30, clamp((dial("jaw") - .25) / .25, 0, 1)), -.38, dial("swipe")), free);
  }
  placeJoints(bones);
}
