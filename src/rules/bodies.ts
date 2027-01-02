import { Vector3 } from "three";
import { advanceMelee, bestiary, crocForm, gazeOf, headSizeOf, jackalForm, type JackalMove, ramFolk, strikeBeat } from "../bestiary";
import { type BeastMoment, BeastRig, forgetPose, headCenter, meleePoints, poseBeast, type Recoil, tossed } from "../beastPose";
import { mainBlast } from "../cinderBombs";
import { heavyAttacks } from "../heavyAttack";
import { rhythmOf } from "../motion";
import { skeletonOf } from "../rig";
import { claimRows, Joints, placeJoints } from "../skeleton";
import { type Mood } from "../moodPose";
import { num, readRow, table } from "./columns";
import type { Entity } from "./ecs";
import { everyFighter } from "./fighter";
import { heading, turnTo } from "./footing";
import { posed } from "./posing";
import { Acting, Archer, Attacking, Backhand, Beast, Bomb, Bow, enemies, Enemy, Facing, flying, living, Melee, Position, Reeling, Spit,
  Stomp, Temper, Throw, Wounded } from "./schema";
import { actCycle, actOf, actShare, throwCycle } from "./temper";
import { now, pass, step } from "./time";

// The bodies of the enemies: from their columns to the table of joints.

// ---- Rows
// Each place in the table of enemies has its own run of joints, long enough
// for the kind that has the most.
const longest = Math.max(...bestiary.map((_, form) => skeletonOf(form).length));
const firsts = Array.from({ length: enemies.size }, () => claimRows(longest));
const rigs: BeastRig[][] = firsts.map(() => []);
// The joints of an enemy, as the last pose left them. Ask isPosed() first.
export function bodyOf(e: Entity) {
  const slot = e - enemies.first, form = Enemy.form[e];
  return rigs[slot][form] ??= new BeastRig(form, Joints, firsts[slot], Position.at(e));
}
// The tail of a crocodile follows its jaws, unless those are stuck in the ground.
export const sweepsTail = (e: Entity, phase: number) => Enemy.form[e] === crocForm && phase >= .65 && !Melee.heavy.of(e);
// Which tick each was posed in. Others may have worn the same rows since.
const posedIn = table(num(-1), enemies.size, enemies.first);
export const isPosed = (e: Entity) => posedIn[e] === pass;

// ---- What a body shows
// Animals of a kind don't breathe together.
export const poseTime = (e: Entity) => now + Enemy.variant[e] * .7;
export const moveOf = (e: Entity): JackalMove | undefined => Bow.has(e) ? "bow" : Backhand.has(e) ? "backhand" : Stomp.has(e) ? "stomp" : undefined;
export const isHeavy = (e: Entity) => Spit.has(e) || (Melee.has(e) && Melee.heavy.of(e) !== undefined);
// The bill follows the spray, off the line of the shoulders.
const billYaw = (e: Entity) => turnTo(Facing.yaw[e], heading(Spit.aim.x[e] - Position.x[e], Spit.aim.z[e] - Position.z[e]));
export const spitYawOf = (e: Entity) => Spit.has(e) ? billYaw(e) : Reeling.has(e) ? Reeling.spitYaw[e] : 0;
export function recoilOf(e: Entity): Recoil | undefined {
  if (!Reeling.has(e)) return;
  const { x, z, strength, drop, air, interruptedSpit, toss } = readRow(Reeling, e) as Omit<Recoil, "phase">, t = Reeling.age[e] / Reeling.duration[e];
  // It flies first, and its knees give when it is down.
  if (toss) return { x, z, strength: t < tossed ? 0 : 1, drop: 1, air: 0, interruptedSpit, toss: t < tossed ? toss : 0, phase: t < tossed ? t / tossed : (t - tossed) / (1 - tossed) };
  return { x, z, strength, drop, air, interruptedSpit, phase: Reeling.age[e] / Reeling.duration[e] };
}
const moment: BeastMoment = { stride: Beast, archer: Archer, e: 0, time: 0, last: NaN, cycle: -1, side: 1, throwPhase: -1, heavy: false,
  spitYaw: 0, rhythm: 0 };
// Everything an animal's pose depends on, in one place. The screen asks for it
// too, for its own figure of an animal that the rules didn't pose.
export function momentOf(e: Entity): BeastMoment {
  moment.e = e;
  moment.time = poseTime(e);
  moment.cycle = Attacking.has(e) ? Attacking.cycle[e] : actCycle(e);
  moment.side = Enemy.attackSide[e];
  moment.throwPhase = Throw.has(e) || Spit.has(e) ? Attacking.cycle[e] : throwCycle(e);
  moment.heavy = isHeavy(e);
  moment.claws = Melee.has(e) && Melee.claws[e] === 1;
  moment.coils = Melee.has(e) && Melee.heavy.of(e) === "coil";
  moment.spitYaw = spitYawOf(e);
  moment.rhythm = rhythmOf(Enemy.variant[e]);
  moment.move = moveOf(e);
  moment.aim = Bow.has(e) ? Bow.aim.at(e) : undefined;
  moment.recoil = recoilOf(e);
  moment.butt = Melee.has(e) && Enemy.form[e] === ramFolk ? { distance: Attacking.distance[e], missed: !Attacking.hit[e] } : undefined;
  moment.headSize = headSizeOf(Enemy.form[e]);
  moment.gaze = gazeOf(Enemy.form[e]);
  moment.mood = Temper.has(e) ? moodOf(e) : undefined;
  return moment;
}
const mood: Mood = { t: 0, age: 0, look: 0, stalk: 0, fear: 0, way: 1, heat: 0 };
function moodOf(e: Entity) {
  mood.act = actOf(e);
  // On the way to what it wants to smell it does nothing yet.
  mood.t = mood.act ? actShare(e) : 0;
  mood.age = mood.act ? Acting.age[e] : 0;
  mood.way = mood.act ? Acting.way[e] : 1;
  mood.look = Temper.look[e]; mood.stalk = Temper.stalk[e]; mood.fear = Temper.fear[e]; mood.heat = Temper.heat[e];
  return mood;
}

// ---- Posing
export function poseEnemy(e: Entity, bend?: (rig: BeastRig) => void) {
  const rig = bodyOf(e), { bones, root } = rig;
  bones.rest();
  root.rotation.set(0, Facing.yaw[e], 0);
  poseBeast(rig, momentOf(e));
  bend?.(rig);
  placeJoints(bones);
  posedIn[e] = pass;
  if (Attacking.has(e)) keepTips(e, rig);
  posed(e, bones);
}

// Nobody can reach an enemy from farther away than this, so it walks without a
// pose. A ball or a blast can, and somebody may be watching what it does.
const reachable = 7, blastReach = mainBlast.staggerRadius + 4.5;
function matters(e: Entity) {
  if (Attacking.has(e) || Reeling.has(e) || Wounded.has(e) || flying.rounds.count) return true;
  const x = Position.x[e], z = Position.z[e], near = (p: Vector3, reach: number) => Math.hypot(p.x - x, p.z - z) < reach;
  return everyFighter().some(f => near(Position.at(f), reachable)) || flying.bombs.list().some(bomb => near(Bomb.target.at(bomb), blastReach));
}
export function poseEnemies() {
  for (const e of living.enemies) {
    if (matters(e)) poseEnemy(e);
    else forgetPose({ stride: Beast, archer: Archer, e }, Enemy.form[e] === jackalForm);
  }
}

// ---- The points that strike
// Where the horns, the claws, the bill or the bow are now, kept in the body's
// own frame. The next tick sweeps from here, turned the way the body has
// turned since.
const tips = Array.from({ length: 8 }, () => new Vector3()), up = new Vector3(0, 1, 0);
function keepTips(e: Entity, rig: BeastRig) {
  let count = 1;
  if (Melee.has(e)) {
    const form = Enemy.form[e], next = strikeBeat(form, nextMeleeCycle(e, step));
    count = meleePoints(rig, tips, strikingSide(e, next.beat), sweepsTail(e, next.phase));
  } else if (Spit.has(e)) rig.acidMouth!.getWorldPosition(tips[0]);
  else if (Bow.has(e)) rig.bow!.releaseTip.getWorldPosition(tips[0]);
  else if (Backhand.has(e)) rig.bow!.fist.getWorldPosition(tips[0]);
  else return;
  const at = Position.at(e), yaw = Facing.yaw[e];
  for (let i = 0; i < count; i++) Attacking.tips.at(e * 8 + i).copy(tips[i]).sub(at).applyAxisAngle(up, -yaw);
}
export const tipOf = (e: Entity, i: number, from: Vector3, out: Vector3) =>
  out.copy(Attacking.tips.at(e * 8 + i)).applyAxisAngle(up, Facing.yaw[e]).add(from);
// Every other beat comes from the other side.
export const strikingSide = (e: Entity, beat: number) => beat % 2 ? -Enemy.attackSide[e] : Enemy.attackSide[e];
export const nextMeleeCycle = (e: Entity, dt: number) => {
  const heavy = Melee.heavy.of(e);
  return advanceMelee(Enemy.form[e], Attacking.cycle[e], dt, heavy && heavyAttacks[heavy].windupExtra);
};

const skull = new Vector3();
// Where its head is now. It may be a good way in front of the rest of it.
export function skullOf(e: Entity) {
  if (!isPosed(e)) poseEnemy(e);
  return headCenter(bodyOf(e), skull);
}
export const skullHeight = (e: Entity) => headCenter(bodyOf(e), skull).y;
