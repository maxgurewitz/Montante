import { everyFighter, healthOf, isHere, maxHealth, rigOf, setYaw, steady } from "./fighter";
import { closeLift } from "./gifts";
import { type Act, viewOf } from "./input";
import { land } from "./land";
import { giveLuck } from "./luck";
import { arena, Away, Belongings, Downed, Facing, fighterAt, Footwork, Gait, Gone, Ground, Health, Knocked, LeapMemory, living,
  OwedGift, Position, Run, Runner, type Seat, seatOf, Seeing, Stance, Sword, Wave } from "./schema";
import { now } from "./time";
import { runLost } from "./waves";
import { wood } from "./wood";
import type { Entity } from "./ecs";
import { fitSwordPoint, forgetStance, keepStance, poseSwordsman } from "../swordsmanPose";
import { heading } from "./footing";

// How long a place is kept for a player whose line dropped.
export const graceSeconds = 60;

// ---- Joining
export function stand(seat: Seat, x: number, z: number, yaw = 0): Entity {
  const f = fighterAt(seat);
  Position.add(f, { x, y: 0, z });
  Facing.add(f);
  Runner.add(f, { before: { x, y: 0, z } });
  Health.add(f, { left: maxHealth, most: maxHealth });
  Gait.add(f);
  Stance.add(f);
  Ground.add(f);
  Sword.add(f);
  Footwork.add(f);
  LeapMemory.add(f);
  Belongings.add(f);
  // They kept their eyes open while they were out of the game.
  Seeing.ensure(f);
  giveLuck(f, Run.seed[arena], Wave.number[arena]);
  const rig = rigOf(f);
  setYaw(f, yaw);
  fitSwordPoint(rig, false);
  forgetStance(rig);
  poseSwordsman(rig, now, 0, -1, 1, 0);
  keepStance(rig);
  return f;
}
// Walk in from just out of sight of a partner who is here already.
export function walkIn(f: Entity, beside: Entity) {
  const { yaw } = viewOf(seatOf(beside)), c = Math.cos(yaw), s = Math.sin(yaw);
  for (const [aside, behind] of [[13, 3], [12, 8], [-13, 3], [-12, 8], [7, 11], [0, 13]]) {
    Position.at(f).set(Position.x[beside] + aside * c + behind * s, 0, Position.z[beside] - aside * s + behind * c);
    if (land().depth(Position.x[f], Position.z[f]) < -.4) break;
  }
  wood.slide(Position.at(f), .4);
  setYaw(f, heading(Position.x[beside] - Position.x[f], Position.z[beside] - Position.z[f]));
  Runner.before.at(f).copy(Position.at(f));
}

// ---- Dropping out, and coming back
export function attend(f: Entity, act: Act) {
  if (act.k === "away") {
    if (isHere(f)) Away.add(f, { since: act.leaving ? -Infinity : now });
    else if (Gone.has(f)) Gone.returning[f] = 0;
  } else if (act.k === "back") {
    if (Gone.has(f)) Gone.returning[f] = 1;
    else if (Away.has(f)) {
      Away.remove(f);
      Runner.invincibleUntil[f] = now + 1.5;
    }
  }
}
// Their player is on the line, whether or not they are in the fight yet.
export const isAttending = (f: Entity) => isHere(f) ? !Away.has(f) : Gone.has(f) && Gone.returning[f] === 1;
export function stepPresence() {
  for (const f of everyFighter()) {
    if (!Away.has(f) || now - Away.since[f] < graceSeconds) continue;
    // Before the run there is nothing to miss. The room says how long it waits.
    if (Run.stage.of(arena) === "waiting" && Away.since[f] > -Infinity) continue;
    Away.remove(f);
    Downed.remove(f);
    Knocked.remove(f);
    OwedGift.remove(f);
    closeLift(f);
    steady(f);
    Gone.add(f, { since: now });
    // Nobody is left to help the one on the ground.
    if (!living.standing.count) runLost();
  }
}
// Everyone waits while the only ones who could go on are off the line.
export const held = () => Run.stage.of(arena) === "playing" && !living.standing.count && everyFighter().some(f => Away.has(f));

// The least that somebody has who was gone for a while.
const returnHealth = 40;
export function welcomeBack() {
  for (const seat of [0, 1] as const) {
    const f = fighterAt(seat);
    if (!Gone.has(f) || !Gone.returning[f]) continue;
    const kept = [...Belongings.gifts.list(f)], health = Math.max(healthOf(f), returnHealth);
    const [partner] = everyFighter();
    Gone.remove(f);
    stand(seat, 0, 0);
    for (const gift of kept) Belongings.gifts.add(f, gift);
    Health.left[f] = health;
    if (partner) walkIn(f, partner);
  }
}
