import { MathUtils, Quaternion, Vector3 } from "three";
import { impactPulse } from "../chimeraImpact";
import { GrizzlyRig, grizzlySize, grizzlySkeleton, chestAt, headAt, mounts, neckAt, pelvisAt, reachWith } from "../grizzlyRig";
import { claimRows, Joints, placeJoints } from "../skeleton";
import { fromRoot, homes, plantAgain, toRoot } from "./grizzlyGait";
import { Facing, grizzly, grizzlyDials, GrizzlyGait, GrizzlyLegs, GrizzlyMind, GrizzlyPose, Position } from "./schema";
import { now } from "./time";

// How the grizzly stands and moves.
//
// `holdGrizzly` turns the dials towards a posture, grizzlyGait.ts moves the
// paws that carry it, and `poseGrizzly` works out the skeleton from both. Hips
// and shoulders each ride on their own two legs, and the back bends between them.
const v = (x = 0, y = 0, z = 0) => new Vector3(x, y, z);
const { smootherstep: ease, clamp, lerp } = MathUtils, { sin, cos, exp, sqrt, max, min, PI } = Math;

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
export const resting: Record<Dial, number> = { rise: 0, crouch: .03, surge: 0, sway: 0, pitch: 0, roll: 0, chestPitch: 0, chestYaw: 0, neckPitch: .10, neckYaw: 0,
  headPitch: -.16, headYaw: 0, headRoll: 0, jaw: .10, swipe: 0, squat: .03, arch: .02 };
// It is heavy. A movement starts in the hips, runs up the back and reaches the
// head last, and each part swings a little past where it was going.
const eager: Partial<Record<Dial, number>> = { arch: 1.8, chestPitch: 1.75, chestYaw: 1.75, neckPitch: 1.6, neckYaw: 1.55, headPitch: 1.5, headYaw: 1.5, headRoll: 1.3 };
const firm: Partial<Record<Dial, number>> = { rise: .92, swipe: .98, jaw: .85, neckPitch: .68, headPitch: .66, headRoll: .6 };
function swingDial(at: number, to: number, omega: number, zeta: number, dt: number) {
  const { dial, drive } = GrizzlyPose, root = sqrt(1 - zeta * zeta), e = exp(-zeta * omega * dt), c = cos(omega * root * dt), s = sin(omega * root * dt) / root;
  const x = dial[at] - to, speed = drive[at];
  dial[at] = to + e * (x * (c + zeta * s) + speed / omega * s);
  drive[at] = e * (speed * (c - zeta * s) - x * omega * s);
}
export function holdGrizzly(posture: Posture, dt: number) {
  const { rate = 7, pawRate = rate * 1.6, paws } = posture, quick = dt ? -Math.expm1(-pawRate * dt) : 1;
  const { dial, drive, reach, paw } = GrizzlyPose;
  for (const name of grizzlyDials) {
    const at = dialAt[name];
    const to = posture[name] ?? resting[name];
    if (dt) swingDial(at, to, rate * (eager[name] ?? 1.95), firm[name] ?? .76, dt); else { dial[at] = to; drive[at] = 0; }
  }
  for (let i = 0; i < 2; i++) {
    const k = grizzly * 4 + i, to = paws?.[i], at = paw.at(k);
    if (to) {
      // A paw leaves the ground from where it stood.
      if (reach[k] < .02) at.copy(toRoot(GrizzlyLegs.planted.at(k)));
      at.lerp(to, quick);
      reach[k] += (1 - reach[k]) * quick;
    } else if (reach[k] > 0) {
      if (reach[k] === 1 || reach[k] > .98) plantAgain(i);
      reach[k] = max(0, reach[k] - dt * 5);
    }
  }
}

// ---- The skeleton
const target = v(), pole = v(), arm = v(), trail = v(), swing = v(), flat = new Quaternion(), above = new Quaternion(), tilt = new Quaternion(), right = v(1, 0, 0), up = v(0, 1, 0);
const round = 2 * PI, barrel = -chestAt.z - mounts[0].z;
// What a pair of legs does to the end of the body that it carries.
interface End { sway: number; roll: number; yaw: number; high: number }
const stood = v();
function carried(i: number, walking: number): End {
  const { planted, lift, u } = GrizzlyLegs, k = grizzly * 4 + i, held = (j: number) => i ? 0 : ease(GrizzlyPose.reach[k + j], 0, 1);
  let sway = 0, loads = 0, yaw = 0, roll = 0;
  for (const j of [0, 1]) {
    // The weight goes over to the leg that stands.
    const side = 2 * j - 1, off = lift[k + j] / .15, load = 1 - .85 * min(1, max(off, held(j))), at = stood.copy(toRoot(planted.at(k + j)));
    sway += load * lerp(at.x, homes[i + j].x, held(j));
    yaw -= side * (1 - held(j)) * (at.z - homes[i + j].z);
    roll -= side * min(1, off);
    loads += load;
  }
  // It rises over each leg in turn, and sinks from one to the next.
  return { sway: clamp(.40 * sway / loads, -.10, .10), yaw: clamp(.30 * yaw, -.20, .20), roll, high: walking * cos(2 * round * (u[k] - .5 * GrizzlyGait.stand[grizzly])) };
}
export function poseGrizzly() {
  const { bones, parts: { root, pelvis, chest, neck, head, jaw, legs, fingers } } = grizzlyRig(), { reach, paw } = GrizzlyPose, g = grizzly, G = GrizzlyGait;
  bones.rest();
  root.position.copy(Position.at(g));
  root.rotation.y = Facing.yaw[g];
  const rise = dial("rise"), low = 1 - clamp(rise, 0, 1), age = now - GrizzlyMind.since[g], first = g * 4, limping = GrizzlyMind.stage[g] === 2;
  const breath = sin(age * (2.1 + .5 * GrizzlyMind.stage[g])), kick = impactPulse(GrizzlyPose.kickAge[g], 0, .5), push = GrizzlyPose.kick.at(g);
  const go = G.go[g] * low, gallop = go * G.run[g], walking = go - gallop, still = low - go, p = G.phase[g], bend = G.bend[g] * low;
  const fore = carried(0, walking), hind = carried(2, walking);
  // At rest it shifts its weight from one side to the other.
  const idle = still * (.6 * sin(.71 * age) + .4 * sin(.43 * age + 1.3)), settle = still * sin(.52 * age + .8);
  // In a gallop the back folds as the hind paws come under, and stretches as they push.
  const fold = gallop * cos(round * (p - .97)), rock = gallop * cos(round * (p - .20)), leap = gallop * cos(round * (p - .90));
  const arch = (dial("arch") + .34 * fold) * low + .018 * breath + .03 * settle, squat = (dial("squat") + .035 * settle) * low;
  const hips = .046 * hind.high - squat, shoulders = .044 * fore.high - (limping ? .05 * min(1, GrizzlyLegs.lift[first] / .15 + GrizzlyLegs.lift[first + 1] / .3) : 0);
  const slope = (shoulders - hips) / barrel + .17 * rock;
  pelvis.position.set(pelvisAt.x + dial("sway") + low * hind.sway + .055 * idle, pelvisAt.y - dial("crouch") + hips + .065 * leap - .02 * low - .05 * rise, pelvisAt.z + dial("surge") + .05 * rise + .03 * fold);
  pelvis.rotation.set(dial("pitch") + 1.24 * rise + slope + arch + kick * .16 * push.z,
    hind.yaw * low - .55 * bend - .34 * dial("chestYaw") + kick * .10 * push.x, dial("roll") + .085 * hind.roll * low - .060 * idle - kick * .20 * push.x);
  // What the shoulders do, seen from the hips.
  const turn = (fore.yaw - hind.yaw) * low + 1.15 * bend, across = (fore.sway - hind.sway) * low;
  chest.position.copy(chestAt);
  chest.position.x += .5 * across + .03 * idle;
  chest.rotation.set(dial("chestPitch") + .10 * rise + .020 * breath - 2 * arch + kick * .12 * push.z, dial("chestYaw") * 1.34 + turn - .6 * across,
    (.085 * fore.roll - .085 * hind.roll) * low + .085 * idle - kick * .12 * push.x);
  // The head stays level while the back moves under it, and nods with every hand
  // that comes down.
  const level = .72 * (slope - arch), nod = .085 * walking * cos(2 * round * (GrizzlyLegs.u[first] - .5 * G.stand[g]) - 1.1) + .10 * gallop * cos(round * (p - .62)), roam = walking * sin(round * p - .7);
  neck.position.copy(neckAt);
  neck.rotation.set(dial("neckPitch") - .55 * rise - .022 * breath - level - nod + kick * .3 * push.z,
    dial("neckYaw") * .55 - .75 * (fore.yaw * low) + .75 * bend + .06 * roam + kick * .26 * push.x, .05 * roam - .5 * .085 * fore.roll * low);
  head.position.copy(headAt);
  head.rotation.set(dial("headPitch") - .72 * rise + .5 * nod, dial("headYaw") + dial("neckYaw") * .45 + .45 * bend + .05 * roam + kick * .30 * push.x, dial("headRoll") + .05 * idle - .04 * roam);
  jaw.rotation.x = -dial("jaw") - .02 * breath - .05 * max(0, nod) * 10 * go;
  root.updateWorldMatrix(false, true);
  for (const leg of legs) {
    const { i, rear, upper, lower, paw: foot, side } = leg, k = first + i, hold = upper.parent!, tip = GrizzlyLegs.tip[k], lift = GrizzlyLegs.lift[k];
    target.copy(GrizzlyLegs.planted.at(k));
    // The shoulder blade slides over the ribs: forward with the hand, and up
    // under the weight. The hips have less to give.
    const ahead = clamp(homes[i].z - toRoot(target).z, -.4, .4), slide = low * (1 - (i < 2 ? ease(reach[k], 0, 1) : 0));
    upper.position.copy(mounts[i]);
    upper.position.z -= slide * (rear ? .10 : .24) * ahead;
    upper.position.y += slide * go * (rear ? .02 : .042) * (1 - 2 * min(1, lift / .15));
    // As the heel comes up it goes on over the toes.
    target.y += (lift + (rear ? .15 : .13) * sin(clamp(tip, 0, 1.3))) * grizzlySize;
    const roll = tip;
    const free = i < 2 ? ease(reach[k], 0, 1) : 0;
    if (free) target.lerp(root.localToWorld(swing.copy(paw.at(k))), free);
    // Elbows bend back, or down once it stands on two legs, and knees forward and
    // out over the toes.
    pole.set(side * (rear ? .34 + .5 * squat : .30), rear ? .15 : -.9 * max(rise, free * .4), rear ? -1 : 1 - .7 * rise);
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
    flat.setFromAxisAngle(up, lerp(GrizzlyLegs.yaw[k], Facing.yaw[g], free) + side * (rear ? -.16 : .14)).multiply(tilt.setFromAxisAngle(right, -roll));
    foot.quaternion.copy(lower.getWorldQuaternion(above).invert()).multiply(flat);
    if (free) foot.quaternion.slerp(tilt.setFromAxisAngle(right, -.95 - .35 * dial("swipe")), free);
    if (swipe) foot.quaternion.premultiply(tilt.setFromAxisAngle(up, side * swipe * Math.PI / 2));
    // Hands hang half closed, and spread to seize. On the ground the fingers
    // push off last.
    if (i < 2) fingers[i].rotation.x = lerp(roll > 0 && !lift ? .55 * roll : -.30 * max(0, roll), lerp(lerp(-.75, .30, clamp((dial("jaw") - .25) / .25, 0, 1)), -.38, dial("swipe")), free);
  }
  placeJoints(bones);
}
