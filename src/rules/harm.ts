import { Vector2, Vector3 } from "three";
import type { SolidBody } from "../chimeraBody";
import { haloRadius } from "../fairyLight";
import { beginHeavySteps, lethalLaunch, type StaggerImpact } from "../heavyAttack";
import { cutEnd, feedRage } from "../motion";
import { beginFall, fallRolling, pelvisVelocity, separateFall, torsoAtRest } from "../playerKnockdown";
import { bestiary } from "../bestiary";
import { redirectGuardAt } from "../swingRedirect";
import { HeroHits } from "./hits";
import { now } from "./time";
import { relish } from "./ways";
import { wood } from "./wood";
import { readRow } from "./columns";
import { AcidStream, Away, Downed, Enemy, Facing, Fallen, Gait, Health, HeavySteps, Knocked, Leaping, LeapMemory, Position, Rage,
  Redirecting, Runner, Staggered, Swinging, Sword, TripSteps } from "./schema";
import type { Entity } from "./ecs";
import { healthOf, incomingDamageScale, isHere, isOffBalance, isStanding, mateOf, maxHealth, rigOf, steady, swingOf } from "./fighter";
import { finishRefill } from "./gifts";
import { turnsAside } from "./counter";
import { fx } from "./effects";
import { spoilFlow } from "./flow";
import { finishWounds } from "./enemies";
import { runLost } from "./waves";
import { clearBombCast, pistolCancel, pistolKnocked } from "./arsenal";
import { stopWhirl } from "./moves";
import { bodyRadius, catchFoot, endLeap, plantHeavySteps, releaseTurnPlant, startTrip, Tripping, trips } from "./footing";
import { keepStance } from "../swordsmanPose";

const travel = new Vector3(), pushed = new Vector2(), carriedAcross = new Vector2(), direction = new Vector2();

// ---- What the hits on the fighters did
export function hurtFighters() {
  const { count, who, by, weight, direction: thrown } = HeroHits;
  for (let i = 0; i < count[0]; i++) {
    const heading = thrown.on[i] ? pushed.set(thrown.x[i], thrown.y[i]) : undefined;
    if (hurt(who[i], i, heading, readRow(weight, i) as StaggerImpact | undefined) && AcidStream.has(by[i])) AcidStream.hits[by[i]]++;
  }
}
function hurt(f: Entity, i: number, heading: Vector2 | undefined, weight: StaggerImpact | undefined): boolean {
  if (!isStanding(f) || healthOf(f) === 0 || now < Runner.invincibleUntil[f] || (Knocked.has(f) && fallRolling(Knocked, f))) return false;
  if (turnsAside(f, HeroHits.by[i])) return false;
  spoilFlow(f);
  finishRefill(f);
  Runner.struckAt[f] = now;
  const by = HeroHits.by[i], from = HeroHits.from.at(i), before = Health.left[f], left = Health.left[f] = Math.max(0, before - HeroHits.damage[i] * incomingDamageScale);
  if (heading) travel.set(heading.x, 0, heading.y);
  else travel.copy(Position.at(f)).sub(from);
  fx.hurt(f, before - left, !!weight, !!weight?.launch, from, travel.normalize());
  const alive = left > 0, mate = mateOf(f);
  relish(f);
  if (alive && Rage.has(f)) feedRage(Rage, f, now, before - left);
  // While the partner still stands, or may be back in a moment, a fall is not
  // the end of the run.
  const waits = !alive && isHere(mate) && (isStanding(mate) || Away.has(mate));
  if (waits) {
    Downed.add(f);
    fx.down(f);
  } else if (!alive) Fallen.add(f, { at: now });
  // Resolve any contact the sword already made before it leaves the fighter's hands.
  if (!alive) finishWounds(f, 0, true);
  if (HeroHits.staggers[i] || !alive) receiveImpact(f, from, HeroHits.yaw[i], HeroHits.strength[i], heading, weight, !alive && !waits, jostles(by, weight));
  if (!alive && !waits) {
    // Whoever was waiting on the ground has nobody left to help them.
    if (Downed.has(mate)) giveIn(mate);
    runLost();
  }
  return true;
}

function giveIn(f: Entity) {
  const yaw = Facing.yaw[f];
  Downed.remove(f);
  Fallen.add(f, { at: now });
  throwDown(f, pushed.set(Math.sin(yaw), Math.cos(yaw)), { speed: .15, lift: .2, spin: .1 }, carriedAcross.set(0, 0), 0, 0, true);
}
function throwDown(f: Entity, direction: Vector2, launch: NonNullable<StaggerImpact["launch"]>, across: Vector2, rising: number,
    recovery: number, fatal: boolean, falling?: Vector3) {
  Knocked.add(f);
  beginFall(Knocked, f, rigOf(f), direction, launch, across, rising, recovery, Sword.side[f], fatal, falling);
}

// Whoever was held up in the air and is let go falls to the ground from there.
// This is no hit: it takes nothing, nothing can turn it aside, and it happens
// at once, whenever in the tick it is called.
export function letFall(f: Entity, from: Vector3, yaw: number, strength: number, way: Vector2, weight: StaggerImpact) {
  if (isStanding(f)) receiveImpact(f, from, yaw, strength, way, weight, false);
}

// The small ones only jostle him. It takes more to put the pistol out of his hand.
const jostles = (by: Entity, weight: StaggerImpact | undefined) => !weight && Enemy.has(by) && bestiary[Enemy.form[by]].sizeClass === "small";

function receiveImpact(f: Entity, from: Vector3, yaw: number, strength: number, strikeDirection: Vector2 | undefined,
    weight: StaggerImpact | undefined, fatal: boolean, jostled = false) {
  const velocity = Runner.velocity.at(f), rig = rigOf(f), downed = Downed.has(f);
  Runner.hurt[f] = 1;
  clearBombCast(f);
  // The pistol is out of the hand either way. Below, it is seen to go.
  const losesPistol = !jostled || fatal || downed || Knocked.has(f);
  // A fresh launch can catch the fighter on the ground or halfway through rising.
  // Lighter follow-ups deal damage while the current fall continues.
  if (!fatal && !downed && (Knocked.has(f) && !weight?.launch || !weight && HeavySteps.has(f) && isOffBalance(f))) {
    if (losesPistol) pistolCancel(f);
    return;
  }

  if (strikeDirection) direction.copy(strikeDirection);
  else if (weight) direction.set(-Math.sin(yaw), -Math.cos(yaw));
  else direction.set(Position.x[f] - from.x, Position.z[f] - from.z);
  if (direction.lengthSq() < .0001) direction.set(-Math.sin(yaw), -Math.cos(yaw));
  direction.normalize();
  if (losesPistol) pistolKnocked(f, direction);

  const launch = fatal || downed ? lethalLaunch(strength, weight) : weight?.launch;
  if (weight || fatal || downed) {
    stopWhirl(f, false);
    if (Redirecting.has(f)) Sword.side[f] = redirectGuardAt(Redirecting, f, Facing.yaw[f]);
    else if (swingOf(f) >= cutEnd) Sword.side[f] *= -1;
    if (launch) {
      const carried = Knocked.has(f) ? pelvisVelocity(Knocked, f) : undefined;
      const rising = Leaping.has(f) && Leaping.elapsed[f] >= Leaping.plantTime[f] ? Leaping.arc.vy[f] : 0;
      throwDown(f, direction, launch, carried ? carriedAcross.set(carried.x, carried.z) : velocity, carried?.y ?? rising,
        weight?.recovery ?? (downed ? 1.5 : 0), fatal, fatal ? carried : undefined);
      Knocked.held[f] = Number(downed);
    }
    if (Swinging.has(f) && Swinging.rebound[f] && !Leaping.has(f) && !Knocked.has(f)) Position.y[f] = 0;
    Swinging.remove(f);
    Sword.spinTravel[f] = 0;
    Gait.special.set(f, undefined);
    LeapMemory.slamUntil[f] = -Infinity;
    velocity.set(0, 0);
  }
  releaseTurnPlant(f);
  if (Knocked.has(f)) {
    steady(f);
    endLeap(f);
    LeapMemory.backLanding[f] = LeapMemory.forwardLanding[f] = -Infinity;
    Gait.launchPose.on[f] = Gait.evadePose.on[f] = Gait.plant.on[f] = 0;
    Gait.airKick[f] = Gait.glide[f] = Gait.landingReach[f] = 0;
    Gait.air[f] = Gait.spin[f] = Gait.skid[f] = 0;
    Gait.lean[f] = Gait.bank[f] = Runner.stride[f] = 0;
    Runner.motion.at(f).set(0, 0);
    return;
  }
  const { foot, support } = catchFoot(f, direction);
  steady(f);
  Staggered.add(f, { direction, strength, duration: weight?.recovery ?? (.34 + .14 * strength), foot, support });
  if (weight) {
    HeavySteps.add(f);
    beginHeavySteps(HeavySteps, f, weight, rig);
    if (!Leaping.has(f)) plantHeavySteps(f);
  }
  velocity.multiplyScalar(1 - .45 * strength);
}

// Attack volumes resolve first. A body check can displace the fighter during
// a dodge or stagger, while the ram and jaws retain their own hit reactions.
export function resolveMovingBoss(f: Entity, body: SolidBody, dt: number) {
  if (Knocked.has(f)) { separateKnocked(f, body); return; }
  const at = Position.at(f), velocity = Runner.velocity.at(f);
  if (Runner.brushing[f] && !body.touching(at, .10)) Runner.brushing[f] = 0;
  const hit = body.separate(at);
  if (!hit) return;
  wood.slide(at, bodyRadius);
  if (dt <= 0 || Runner.brushing[f] || HeavySteps.has(f) || TripSteps.has(f)) return;
  const surface = hit.surfaceTravel.multiplyScalar(1 / dt);
  if (!trips(f, velocity.clone().sub(surface), hit.normal, hit.radius, surface)) return;
  Runner.brushing[f] = 1;
  fx.bump(f, false, Tripping.strength[0]);
  startTrip(f, hit.normal, Leaping.has(f));
  if (Leaping.has(f)) Leaping.travel.at(f).copy(velocity);
}
export function separateKnocked(f: Entity, body: SolidBody) {
  // The dead come to rest and stay there.
  if (!Knocked.has(f) || (!isStanding(f) && torsoAtRest(Knocked, f))) return;
  separateFall(Knocked, f, rigOf(f), body);
  keepStance(rigOf(f));
}

// ---- Getting a partner back on their feet
// The ring of light on the grass shows how near is near enough.
export const reviveReach = haloRadius + .1, reviveSeconds = 4, revivedHealth = Math.round(maxHealth * 2 / 3);
export function stepRevival(f: Entity, dt: number) {
  const partner = mateOf(f);
  // Someone who dropped out is safe, and can't be reached until they return.
  if (!Downed.has(f) || Away.has(f)) return;
  const helped = isStanding(partner) && !Knocked.has(partner) && Position.at(f).distanceTo(Position.at(partner)) < reviveReach;
  // A blow to the rescuer holds the count for a moment. Walking off loses it slowly.
  if (!helped) Downed.revival[f] = Math.max(0, Downed.revival[f] - dt / 12);
  else if (now - Runner.struckAt[partner] > 1) Downed.revival[f] = Math.min(1, Downed.revival[f] + dt / reviveSeconds);
  if (Downed.revival[f] >= 1) rise(f);
}
export function rise(f: Entity) {
  Downed.remove(f);
  Runner.lives[f]++;
  Runner.wokeAt[f] = now;
  Runner.invincibleUntil[f] = now + 3.2;
  Health.left[f] = revivedHealth;
  if (Knocked.has(f)) Knocked.held[f] = 0;
  fx.revived(f);
}
