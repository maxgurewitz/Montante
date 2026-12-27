import { Vector2, Vector3 } from "three";
import type { ChimeraBody } from "../chimeraBody";
import { haloRadius } from "../fairyLight";
import { HeavyStumble, lethalLaunch, type StaggerImpact } from "../heavyAttack";
import { cutEnd } from "../motion";
import { PlayerKnockdown } from "../playerKnockdown";
import { ObstacleStumble } from "../stumble";
import { clearBombCast, pistolCancel } from "./arsenal";
import { fx } from "./effects";
import { finishWounds } from "./enemies";
import { incomingDamageScale, maxHealth, type Fighter, type HeroHit } from "./fighter";
import { bodyRadius, catchFoot, endLeap, releaseTurnPlant, startTrip } from "./footing";
import { finishRefill } from "./gifts";
import { stopWhirl } from "./moves";
import { Downed, Fallen, Health, HeavySteps, Knocked, LeapMemory, Staggered } from "./schema";
import { now } from "./time";
import { runLost } from "./waves";
import { wood } from "./wood";

const travel = new Vector3(), pushed = new Vector2(), carriedAcross = new Vector2();

export function hurtFighter(f: Fighter, damage: number, from: Vector3, yaw: number,
    { strength, direction, weight, staggers = true }: HeroHit): boolean {
  const { id, run } = f;
  if (!f.standing || f.health === 0 || now < run.invincibleUntil || f.knocked?.rolling) return false;
  finishRefill(f);
  run.struckAt = now;
  const health = Health.of(id), before = health.left;
  health.left = Math.max(0, before - damage * incomingDamageScale);
  if (direction) travel.set(direction.x, 0, direction.y);
  else travel.copy(f.at).sub(from);
  fx.hurt(id, before - health.left, !!weight, !!weight?.launch, from, travel.normalize());
  const alive = health.left > 0;
  if (alive) f.rage?.takeHit(now, before - health.left);
  // While the partner still stands, or may be back in a moment, a fall is not
  // the end of the run.
  const waits = !alive && !!f.partner?.here && (f.partner.standing || f.partner.away);
  if (waits) {
    Downed.add(id);
    fx.down(id);
  } else if (!alive) Fallen.add(id, { at: now });
  // Resolve any contact the sword already made before it leaves the fighter's hands.
  if (!alive) finishWounds(id, 0, true);
  if (staggers || !alive) receiveImpact(f, from, yaw, strength, direction, weight, !alive && !waits);
  if (!alive && !waits) {
    // Whoever was waiting on the ground has nobody left to help them.
    const { partner } = f;
    if (partner?.downed) giveIn(partner, pushed.set(Math.sin(partner.yaw), Math.cos(partner.yaw)), { speed: .15, lift: .2, spin: .1 });
    runLost();
  }
  return true;
}

function giveIn(f: Fighter, direction: Vector2, launch: NonNullable<StaggerImpact["launch"]>) {
  Downed.remove(f.id);
  Fallen.add(f.id, { at: now });
  Knocked.add(f.id, new PlayerKnockdown(f.rig, direction, launch, carriedAcross.set(0, 0), 0, 0, f.sword.side, true));
}

function receiveImpact(f: Fighter, from: Vector3, yaw: number, strength: number, strikeDirection: Vector2 | undefined,
    weight: StaggerImpact | undefined, fatal: boolean) {
  const { id, run, gait, sword, velocity, rig } = f, downed = Downed.has(id);
  run.hurt = 1;
  clearBombCast(f);
  pistolCancel(f);
  // A fresh launch can catch the fighter on the ground or halfway through rising.
  // Lighter follow-ups deal damage while the current fall continues.
  if (!fatal && !downed && f.knocked && !weight?.launch) return;
  if (!fatal && !downed && !weight && f.heavy && f.offBalance) return;

  const direction = new Vector2();
  if (strikeDirection) direction.copy(strikeDirection);
  else if (weight) direction.set(-Math.sin(yaw), -Math.cos(yaw));
  else direction.set(f.at.x - from.x, f.at.z - from.z);
  if (direction.lengthSq() < .0001) direction.set(-Math.sin(yaw), -Math.cos(yaw));
  direction.normalize();

  let heavy: HeavyStumble | undefined;
  if (weight || fatal || downed) {
    stopWhirl(f, false);
    const { swing } = f;
    if (f.redirect) sword.side = f.redirect.guardAt(f.yaw);
    else if (swing >= cutEnd) sword.side *= -1;
    const launch = fatal || downed ? lethalLaunch(strength, weight) : weight?.launch;
    if (launch) {
      const carried = f.knocked?.pelvisVelocity(), flight = f.leap;
      const leapSpeed = flight && flight.elapsed >= flight.plantTime ? flight.arc.vy : 0;
      const fall = Knocked.add(id, new PlayerKnockdown(rig, direction, launch,
        carried ? carriedAcross.set(carried.x, carried.z) : velocity, carried?.y ?? leapSpeed,
        weight?.recovery ?? (downed ? 1.5 : 0), sword.side, fatal, fatal ? carried : undefined));
      fall.held = downed;
    } else if (weight) heavy = new HeavyStumble(weight, rig.bladeTip, rig.bladeHeel, rig.root);
    if (f.stroke?.rebound && !f.leap && !f.knocked) f.at.y = 0;
    f.swing = -1;
    sword.spinTravel = 0;
    gait.special = undefined;
    f.memory.slamUntil = -Infinity;
    velocity.set(0, 0);
  }
  releaseTurnPlant(f);
  if (f.knocked) {
    f.steady();
    endLeap(f);
    LeapMemory.of(id).backLanding = LeapMemory.of(id).forwardLanding = -Infinity;
    gait.launchPose = gait.evadePose = gait.plant = undefined;
    gait.airKick = gait.glide = gait.landingReach = 0;
    gait.air = gait.spin = gait.skid = 0;
    gait.lean = gait.bank = run.stride = 0;
    f.motion.set(0, 0);
    return;
  }
  const { foot, support } = catchFoot(f, direction);
  if (!f.leap) heavy?.plant(rig.root, direction, foot);
  f.steady();
  Staggered.add(id, { direction, strength, duration: weight?.recovery ?? (.34 + .14 * strength), foot, support });
  if (heavy) HeavySteps.add(id, heavy);
  velocity.multiplyScalar(1 - .45 * strength);
}

// Attack volumes resolve first. A body check can displace the fighter during
// a dodge or stagger, while the ram and jaws retain their own hit reactions.
export function resolveMovingBoss(f: Fighter, body: ChimeraBody, dt: number) {
  if (f.knocked) { separateKnocked(f, body); return; }
  const { run, at, velocity } = f;
  if (run.brushing && !body.touching(at, .10)) run.brushing = false;
  const hit = body.separate(at);
  if (!hit) return;
  wood.slide(at, bodyRadius);
  if (dt <= 0 || run.brushing || f.heavy || f.trip) return;
  const surface = hit.surfaceTravel.multiplyScalar(1 / dt);
  const trip = ObstacleStumble.fromImpact(velocity.clone().sub(surface), hit.normal, hit.radius, f.motion, surface);
  if (!trip) return;
  run.brushing = true;
  fx.bump(f.id, false, trip.strength);
  startTrip(f, trip, hit.normal, !!f.leap);
  f.leap?.travel.copy(velocity);
}
export function separateKnocked(f: Fighter, body: ChimeraBody) {
  const fall = f.knocked;
  // The dead come to rest and stay there.
  if (!fall || (!f.standing && fall.torsoAtRest)) return;
  fall.separateFrom(body);
  f.keep();
}

// ---- Getting a partner back on their feet
// The ring of light on the grass shows how near is near enough.
export const reviveReach = haloRadius + .1, reviveSeconds = 4, revivedHealth = 40;
export function stepRevival(f: Fighter, dt: number) {
  const { downed, partner } = f;
  // Someone who dropped out is safe, and can't be reached until they return.
  if (!downed || f.away) return;
  const helped = !!partner?.standing && !partner.knocked && f.at.distanceTo(partner.at) < reviveReach;
  // A blow to the rescuer holds the count for a moment. Walking off loses it slowly.
  if (!helped) downed.revival = Math.max(0, downed.revival - dt / 12);
  else if (now - partner.run.struckAt > 1) downed.revival = Math.min(1, downed.revival + dt / reviveSeconds);
  if (downed.revival >= 1) rise(f);
}
export function rise(f: Fighter) {
  const { run } = f;
  Downed.remove(f.id);
  run.lives++;
  run.wokeAt = now;
  run.invincibleUntil = now + 3.2;
  Health.of(f.id).left = Math.min(maxHealth, revivedHealth);
  if (f.knocked) f.knocked.held = false;
  fx.revived(f.id);
}
