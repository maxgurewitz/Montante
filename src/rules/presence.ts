import { everyFighter, fighterIn, maxHealth, type Fighter } from "./fighter";
import { closeLift } from "./gifts";
import { revivedHealth } from "./harm";
import { viewOf, type Act } from "./input";
import { land } from "./land";
import { giveLuck } from "./luck";
import { arena, Away, Belongings, Downed, Facing, Footwork, Gait, Gone, Ground, Health, Knocked, LeapMemory, living, OwedGift,
  Position, Run, Runner, Seeing, Stance, Sword, Wave, type Seat } from "./schema";
import { now } from "./time";
import { runLost } from "./waves";
import { wood } from "./wood";

// How long a place is kept for a player whose line dropped.
export const graceSeconds = 60;

// ---- Joining
export function stand(seat: Seat, x: number, z: number, yaw = 0) {
  const f = fighterIn(seat), { id } = f;
  Position.add(id).at.set(x, 0, z);
  Facing.add(id);
  Runner.add(id);
  Health.add(id, { left: maxHealth, most: maxHealth });
  Gait.add(id);
  Stance.add(id);
  Ground.add(id);
  Sword.add(id);
  Footwork.add(id);
  LeapMemory.add(id);
  Belongings.add(id);
  // They kept their eyes open while they were out of the game.
  Seeing.ensure(id);
  giveLuck(id, Run.of(arena).seed, Wave.of(arena).number);
  f.run.before.copy(f.at);
  f.yaw = yaw;
  f.rig.setSwordPoint(false);
  f.rig.forgetStance();
  f.rig.animate(now, 0, -1, 1, 0);
  f.keep();
  return f;
}
// Walk in from just out of sight of a partner who is here already.
export function walkIn(f: Fighter, beside: Fighter) {
  const { yaw } = viewOf(beside.seat), c = Math.cos(yaw), s = Math.sin(yaw);
  for (const [aside, behind] of [[13, 3], [12, 8], [-13, 3], [-12, 8], [7, 11], [0, 13]]) {
    f.at.set(beside.at.x + aside * c + behind * s, 0, beside.at.z - aside * s + behind * c);
    if (land().depth(f.at.x, f.at.z) < -.4) break;
  }
  wood.slide(f.at, .4);
  f.yaw = Math.atan2(-(beside.at.x - f.at.x), -(beside.at.z - f.at.z));
  f.run.before.copy(f.at);
}

// ---- Dropping out, and coming back
export function attend(f: Fighter, act: Act) {
  if (act.k === "away") { if (f.here) Away.add(f.id, { since: act.leaving ? -Infinity : now }); }
  else if (act.k === "back") {
    const gone = Gone.get(f.id);
    if (gone) gone.returning = true;
    else if (Away.has(f.id)) {
      Away.remove(f.id);
      f.run.invincibleUntil = now + 1.5;
    }
  }
}
export function stepPresence() {
  for (const f of everyFighter()) {
    const away = Away.get(f.id);
    if (!away || now - away.since < graceSeconds) continue;
    Away.remove(f.id);
    Downed.remove(f.id);
    Knocked.remove(f.id);
    OwedGift.remove(f.id);
    closeLift(f);
    f.steady();
    Gone.add(f.id, { since: now });
    // Nobody is left to help the one on the ground.
    if (!living.standing.count) runLost();
  }
}
// Everyone waits while the only ones who could go on are off the line.
export const held = () => Run.of(arena).stage === "playing" && !living.standing.count && everyFighter().some(f => f.away);

export function welcomeBack() {
  for (const seat of [0, 1] as const) {
    const f = fighterIn(seat);
    if (!Gone.get(f.id)?.returning) continue;
    const { gifts } = f.belongings, kept = [...gifts], health = Math.max(f.health, revivedHealth);
    const partner = [...everyFighter()][0];
    Gone.remove(f.id);
    stand(seat, 0, 0);
    for (const gift of kept) f.belongings.gifts.add(gift);
    f.health = health;
    if (partner) walkIn(f, partner);
  }
}
