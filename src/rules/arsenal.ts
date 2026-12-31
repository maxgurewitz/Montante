import { MathUtils, Plane, Triangle, Vector2, Vector3 } from "three";
import { bestiary } from "../bestiary";
import { assistLanding, type Blast, blastBlow, blastContact, bombCooldown, bombDamage, bombLanding, type BombTarget, fixtureBlast,
  flightTime, lanes, mainBlast, throwPose } from "../cinderBombs";
import type { Blow } from "../sever";
import { waveHeight, wavePace } from "../slamWave";
import { Holster, type PistolDraw, pistolStats, PistolSweep, stowAge } from "../wheellock";
import { bodyOf, isPosed, poseEnemy } from "./bodies";
import { blastCentipede, cutCentipede, shakeCentipede } from "./centipede";
import { blastCyclops, cutCyclops, cyclopsLives, shakeCyclops } from "./cyclops";
import { chimeraLives } from "./chimera";
import { putRow, readRow } from "./columns";
import { destroy, type Entity, spawn } from "./ecs";
import { fx } from "./effects";
import { cutEnd } from "../motion";
import { glovesRemaining } from "../whirlwind";
import { everyFighter, healthOf, nextStrike, owns, rigOf } from "./fighter";
import { turnTo } from "./footing";
import { sharingGifts } from "./gifts";
import { shove, strike } from "./hits";
import { roll } from "./luck";
import { cyclops, arena, Bomb, BombBelt, BombCast, bombs, chimera, Drawing, Enemy, Facing, flying, Gait, GiftWalk, Gloves, grizzly, Knocked, Leaping, living, PartOf, Position,
  Round, rounds, seatOf, SlamWave, Study, Swinging, Sword, Velocity, Wheeling, Whirling } from "./schema";
import { now } from "./time";
import { wood } from "./wood";
import { supportPalm } from "../swordsmanPose";
import { grizzlyLives } from "./grizzly";
import { blastGrizzly, cutGrizzly, shakeGrizzly } from "./grizzlyWounds";
import { blastChimera, cutChimera, shakeChimera } from "./chimeraWounds";

export interface ArsenalCues {
  // Four vials leave the fist at once.
  bombsThrown(who: Entity, from: Vector3): void;
  // `time` is when it landed, somewhere within the last tick.
  bombBurst(who: Entity, slot: number, at: Vector3, blast: Blast, time: number): void;
  // `span` is how far the ball can fly from the muzzle before it meets a tree.
  // The lock is made ready on the belt, just before the draw.
  cocked(who: Entity, at: Vector3): void;
  // A blow has knocked the hand off it, and unsteady aim has made it slip.
  pistolLost(who: Entity, at: Vector3): void;
  pistolSlipped(who: Entity, at: Vector3): void;
  shot(who: Entity, muzzle: Vector3, direction: Vector3, span: number): void;
}

const { clamp } = MathUtils;
const everywhere = () => true;
const mass = (e: Entity) => bestiary[Enemy.form[e]].mass;

// ---- Cinder bombs
export function startBombCast(f: Entity, windup: number, heading: number) { BombCast.add(f, { windup, heading }); }
export function clearBombCast(f: Entity) { BombCast.remove(f); }

const reload = { readyAt: 0, thrownAt: 0 };
export function bombPose(f: Entity, dt: number, rate: number) {
  if (!BombCast.has(f)) return;
  BombCast.elapsed[f] += dt;
  reload.readyAt = BombBelt.readyAt[f];
  reload.thrownAt = BombBelt.thrownAt[f];
  const pose = BombBelt.has(f) && throwPose(now, BombCast.elapsed[f] / BombCast.windup[f], reload, rate);
  if (!pose) { clearBombCast(f); return; }
  return { draw: pose.draw, reach: pose.reach, aim: -turnTo(Facing.yaw[f], BombCast.heading[f]) };
}

export const blast = () => Study.smallBlast[arena] ? fixtureBlast : mainBlast;
function targets() {
  const found: BombTarget[] = [];
  for (const e of living.enemies) found.push({ position: Position.at(e), velocity: Velocity.at(e) });
  if (chimeraLives()) found.push({ position: Position.at(chimera) });
  if (grizzlyLives()) found.push({ position: Position.at(grizzly) });
  if (cyclopsLives()) found.push({ position: Position.at(cyclops) });
  for (const e of living.crawlers) for (const ring of PartOf.from(e)) found.push({ position: Position.at(ring) });
  return found;
}
export function releaseBombCast(f: Entity, palm: Vector3) {
  if (!BombCast.has(f) || BombCast.released[f] || !BombBelt.has(f) || now < BombBelt.readyAt[f]) return;
  BombCast.released[f] = 1;
  BombBelt.thrownAt[f] = now;
  BombBelt.readyAt[f] = now + bombCooldown;
  // One release pose and one look at the field for the entire fan. Individual
  // ranges and flight times still let the impacts spread out naturally.
  const at = Position.at(f), number = nextStrike(), seen = targets(), dice = () => roll(f), { radius } = blast();
  for (const [slot, lane] of lanes.entries()) {
    const target = bombLanding(palm, BombCast.heading[f], slot, dice), jitter = (dice() - .5) * .12;
    assistLanding(target, palm, BombCast.heading[f] + lane, jitter, at, seen, radius);
    const e = spawn(bombs);
    if (e) Bomb.add(e, { by: f, slot, from: palm, target, thrownAt: now, duration: flightTime(palm.distanceTo(target), jitter), strike: number });
  }
  fx.bombsThrown(f, palm);
}

export function stepBombs() {
  for (const e of flying.bombs) {
    const landsAt = Bomb.thrownAt[e] + Bomb.duration[e];
    if (now < landsAt) continue;
    detonate(Bomb.by[e], Bomb.slot[e], Bomb.target.at(e).clone(), Bomb.strike[e], landsAt);
    destroy(e);
  }
}

const away = new Vector2();
function detonate(f: Entity, slot: number, center: Vector3, number: number, time: number) {
  const size = blast(), { staggerRadius } = size, carry = Sword.carry[f];
  fx.bombBurst(f, slot, center, size, time);
  // A fallen fighter's last volley, and one that outlasts the fight, is spent.
  if (healthOf(f) <= 0 || sharingGifts()) return;
  for (const e of living.enemies) {
    const at = Position.at(e);
    if (at.distanceTo(center) > staggerRadius + 4.5) continue;
    if (!isPosed(e)) poseEnemy(e);
    const hit = blastContact(bodyOf(e).bones.joints, center, size);
    if (!hit) continue;
    const dx = at.x - center.x, dz = at.z - center.z;
    if (hit.damaging) {
      const { blow, patch } = blastBlow(center, hit.point);
      strike(e, f, bombDamage, blow, { source: "blast", strike: number, joint: hit.index, patch: [patch, patch], depth: bombDamage, carry,
        push: { x: dx, y: dz } });
      continue;
    }
    away.set(dx, dz);
    if (away.lengthSq() < 1e-6) away.set(hit.point.x - center.x, hit.point.z - center.z);
    if (away.lengthSq() < 1e-6) away.set(0, 1);
    shove(e, "blast", { from: center, direction: away.normalize(), response: hit.pressure / mass(e) ** .78 });
  }
  // The bosses see to those of their parts that a blast only shook.
  for (const { who, joint, point } of [...blastCentipede(center, size), ...blastCyclops(center, size), ...blastChimera(center, size), ...blastGrizzly(center, size)]) {
    const { blow, patch } = blastBlow(center, point);
    strike(who, f, bombDamage, blow, { source: "blast", strike: number, joint, patch: [patch, patch] });
  }
}

// ---- The wheellock
const holsters: Holster[] = [];
function holsterOf(f: Entity) {
  const rig = rigOf(f);
  return holsters[seatOf(f)] ??= new Holster({ root: rig.root, hip: rig.hip, thigh: rig.thighs[0], palm: out => supportPalm(rig, out) });
}
// How far the draw has come, for whoever has to pose it.
export const drawOf = (f: Entity) => readRow(Drawing, f) as unknown as PistolDraw;

export const pistolAiming = (f: Entity) => Drawing.has(f) && !Drawing.fired.on[f] && now >= Drawing.drawAt[f];
export const pistolRecovering = (f: Entity) => Drawing.has(f) && Drawing.fired.on[f] === 1;
// From the release until the recoil has passed, both hands belong to the shot.
export const pistolBusy = (f: Entity) => Drawing.has(f) && Drawing.released[f] === 1 &&
  !(Drawing.fired.on[f] && now - Drawing.fired.at[f] >= pistolStats.recoilSeconds);
export const pistolStowed = (f: Entity) => pistolRecovering(f) &&
  stowAge(now, Drawing.fired.at[f], Drawing.fired.hurriedAt[f]) >= pistolStats.recoverySeconds;
// Something else has begun, so the pistol goes home faster.
export function pistolHurry(f: Entity) {
  if (pistolRecovering(f)) Drawing.fired.hurriedAt[f] = Math.min(Drawing.fired.hurriedAt[f], now);
}
export function pistolCancel(f: Entity) { Drawing.remove(f); }
// Something struck him while he was at it.
export function pistolKnocked(f: Entity, thrown: Vector2) {
  if (Study.handling[arena] && Drawing.has(f) && !Drawing.fired.on[f] && (Gait.grasp[f] > .3 || pistolAiming(f))) {
    const yaw = Facing.yaw[f];
    Gait.knockedAt[f] = now;
    // Backwards, unless it came from behind.
    Gait.knockWay[f] = thrown.x * Math.sin(yaw) + thrown.y * Math.cos(yaw) < -.3 ? -1 : 1;
    Gait.knockOut[f] = Number(pistolAiming(f));
    Gait.slip[f] = 0;
    fx.pistolLost(f, holsterOf(f).socket.getWorldPosition(contact));
  }
  pistolCancel(f);
}
// How far the arm is flung out, from the blow until both hands have the sword.
const knockSeconds = .6;
const knockOf = (f: Entity) => {
  const age = now - Gait.knockedAt[f];
  return age < 0 || age > knockSeconds || Knocked.has(f) ? 0 : MathUtils.smootherstep(age, -.02, .08) * (1 - MathUtils.smootherstep(age, .27, knockSeconds));
};

export function pistolPress(f: Entity) {
  if (!owns(f, "wheellock")) return;
  if (!Drawing.has(f)) Drawing.add(f);
  else if (Drawing.released[f]) {
    Drawing.again[f] = 1;
    Drawing.thumb.at(f).set(0, 0);
  }
}
// x and y are where the thumb is on the blade stick. The heading is where that
// points in the world.
export function pistolHold(f: Entity, x: number, y: number, heading?: number) {
  if (!Drawing.has(f)) return;
  if (Drawing.released[f]) { Drawing.thumb.at(f).set(x, y); return; }
  if (now < Drawing.drawAt[f]) settleHold(f, x, y);
  if (heading !== undefined) Drawing.yaw[f] = heading;
}
function settleHold(f: Entity, x: number, y: number) {
  // Use the stick's engagement and release thresholds for both controls.
  const radius = Math.hypot(x, y), waiting = Drawing.drawAt[f] === Infinity;
  if (radius < .25) { Drawing.drawAt[f] = Infinity; return; }
  if (waiting && radius <= .38) return;
  // The thumb drags a narrow cone around the stick, in screen space. The draw
  // starts over only when the cone would have to turn too fast to keep up.
  const { holdTolerance, holdSeconds, turnRate, turnSlack } = pistolStats, direction = Math.atan2(y, x);
  if (!waiting) {
    const slack = Math.min(turnSlack, Drawing.slack[f] + turnRate * (now - Drawing.sampledAt[f]));
    const offset = turnTo(Drawing.anchor[f], direction), excess = Math.abs(offset) - holdTolerance;
    Drawing.slack[f] = slack;
    Drawing.sampledAt[f] = now;
    if (excess <= 0) return;
    if (excess <= slack) {
      Drawing.slack[f] = slack - excess;
      Drawing.anchor[f] += Math.sign(offset) * excess;
      return;
    }
  }
  // The gloves have their own answer to a hand that goes round fast.
  if (!waiting && Study.handling[arena] && Gait.grasp[f] > .5 && !(Gloves.has(f) && glovesRemaining(Gloves, f, now) <= 0)) {
    if (now - Gait.slippedAt[f] > .35) fx.pistolSlipped(f, holsterOf(f).socket.getWorldPosition(contact));
    Gait.slippedAt[f] = now;
  }
  Drawing.anchor[f] = direction;
  Drawing.slack[f] = turnSlack;
  Drawing.sampledAt[f] = now;
  Drawing.drawAt[f] = now + holdSeconds;
}
export function pistolLift(f: Entity, fired: boolean) {
  if (!Drawing.has(f)) return;
  Drawing.again[f] = 0;
  if (Drawing.released[f]) return;
  // If the hand is still lifting, keep this heading until the bore is level.
  if (fired && now >= Drawing.drawAt[f]) Drawing.released[f] = 1;
  else pistolCancel(f);
}

// The arm takes all of the charge to come round, and is there this long before
// the draw. A late start makes it quicker, and a charge that starts over sends
// it back to the front.
const { coilSeconds } = pistolStats, wayBack = .34;
function sweepArm(f: Entity, left: number, dt: number) {
  const at = Gait.sweep[f];
  if (!Gait.grasp[f]) Gait.sweep[f] = 0;
  else if (Drawing.has(f) && !Drawing.fired.on[f] && left < Infinity) {
    const { holdSeconds } = pistolStats, due = 1 - (left - coilSeconds) / (holdSeconds - coilSeconds);
    Gait.sweep[f] = at > Math.max(0, due) + .12 ? Math.max(0, at - dt / wayBack) : Math.min(1, at + (1 - at) * Math.min(1, dt / Math.max(dt, left - coilSeconds)));
  }
}

// The left hand waits at the belt for the last part of the charge. It leaves
// the sword only when no stroke needs it, and goes back when the charge is lost.
export function graspPistol(f: Entity, dt: number) {
  const { holdSeconds, graspAfter, graspSeconds, releaseSeconds, cockBefore } = pistolStats, before = Gait.grasp[f];
  const handling = Study.handling[arena] === 1;
  // Only the blow needs both hands. One of them can bring the sword back.
  const cutting = Swinging.has(f) && !(handling && Swinging.phase[f] > cutEnd && !Gait.special.of(f) && !(Wheeling.has(f) && Wheeling.queued.of(f)));
  // After a slip the hand stays near, and comes down again once the aim is steady.
  const slipped = handling && Drawing.has(f) && now - Gait.slippedAt[f] < .5;
  Gait.slip[f] = clamp(Gait.slip[f] + (Drawing.has(f) && now - Gait.slippedAt[f] < .2 ? dt / .07 : -dt / .13), 0, 1);
  const busy = cutting || Leaping.has(f) || Knocked.has(f) || Whirling.has(f) || BombCast.has(f) || GiftWalk.has(f);
  // With the thumb still down after a shot, the hand stays where it is.
  const left = Drawing.has(f) ? Drawing.drawAt[f] - now : Infinity;
  const wanted = Drawing.has(f) && !busy && (Drawing.fired.on[f] ? Drawing.again[f] === 1 && Drawing.fired.hurriedAt[f] === Infinity : slipped && left < Infinity || left < holdSeconds - (handling ? .1 : graspAfter));
  if (handling) sweepArm(f, left, dt);
  const next = Gait.grasp[f] = clamp(before + (wanted ? dt / graspSeconds : -dt / releaseSeconds), 0, 1);
  if (Drawing.has(f) && !Drawing.fired.on[f] && left <= cockBefore && left + dt > cockBefore && next > .5 && (!handling || Gait.sweep[f] > .9)) fx.cocked(f, holsterOf(f).socket.getWorldPosition(contact));
}
// The camera is high up, so the new way of handling it is played for the back row.
function act(f: Entity, draw?: PistolDraw) {
  const holster = holsterOf(f), { pose } = holster;
  pose.bold = Study.handling[arena];
  pose.sweep = Gait.sweep[f];
  holster.poseAt(now, draw, Gait.grasp[f]);
  pose.knock = knockOf(f);
  pose.knockWay = Gait.knockWay[f];
  pose.slip = MathUtils.smoothstep(Gait.slip[f], 0, 1);
  return pose;
}
export function pistolPose(f: Entity, sight?: number) {
  if (!Drawing.has(f) || now < Drawing.drawAt[f])
    return Gait.grasp[f] > 0 || knockOf(f) ? act(f, Drawing.has(f) ? drawOf(f) : undefined) : undefined;
  if (pistolStowed(f)) { pistolCancel(f); return; }
  // Camera follow and strafing can change the screen bearing without a new
  // sample. Keep the preview on the same bearing as the release.
  if (sight !== undefined && !Drawing.released[f]) Drawing.yaw[f] = sight;
  return act(f, drawOf(f));
}
export function pistolAfterPose(f: Entity) {
  if (!Drawing.has(f) || now < Drawing.drawAt[f]) return;
  const holster = holsterOf(f);
  if (!holster.carry(now, drawOf(f)) || !Drawing.released[f]) return;
  const { muzzle, from, direction, limit, offset, span } = holster.bore(Drawing.yaw[f], wood.projectileContact);
  putRow(Drawing.fired, f, { at: now, yawOffset: Drawing.yaw[f] - Facing.yaw[f], hurriedAt: Infinity });
  const e = spawn(rounds);
  if (e) {
    Position.add(e, from);
    Round.add(e, { by: f, direction, limit, muzzle: offset, strike: nextStrike() });
  }
  fx.shot(f, muzzle, direction, span);
}

const sweep = new PistolSweep(), contact = new Vector3();
// The ball passes through each body once. Sweep the full step in the ground
// plane so that small enemies don't slip through a gap.
export function stepRounds(dt: number) {
  for (const e of flying.rounds) {
    const origin = Position.at(e), direction = Round.direction.at(e), limit = Round.limit[e], number = Round.strike[e], f = Round.by[e];
    const start = Round.start[e] = Round.distance[e];
    // Include the span of the outstretched arm on the first step so a
    // point-blank enemy between the shooter and the muzzle can still be hit.
    const reached = Round.distance[e] = Math.min(limit, Math.max(start, Round.muzzle[e]) + dt * pistolStats.speed);
    for (const enemy of living.enemies) {
      if (Round.struck.has(e, enemy)) continue;
      const at = Position.at(enemy), dx = at.x - origin.x, dz = at.z - origin.z, along = dx * direction.x + dz * direction.z;
      if (along < 0 || along > limit) continue;
      // Widen only across the shot so the ball still reaches each target on time.
      const t = clamp(along, start, reached), across = dx * direction.z - dz * direction.x;
      if (Math.hypot(across / pistolStats.hitWidthScale, along - t) > .21 + .34 * bestiary[Enemy.form[enemy]].size) continue;
      Round.struck.add(e, enemy);
      shoot(enemy, f, contact.copy(origin).addScaledVector(direction, t), direction, number);
    }
    if (reached > start) {
      const volume = sweep.sweep(origin, direction, start, reached), { bore } = volume;
      const [hit] = Round.hitChimera[e] ? [] : [...cutChimera(bore, bore, everywhere, volume), ...cutGrizzly(bore, bore, everywhere, volume)];
      if (hit) Round.hitChimera[e] = 1;
      // Each crawler the ball strikes passes the shot's number to both halves.
      for (const { who, joint, point } of [...(hit ? [hit] : []), ...cutCentipede(volume, number, everywhere), ...cutCyclops(volume, number, everywhere)]) {
        const { blow, patch } = ballBlow(direction, point);
        strike(who, f, pistolStats.damage, blow, { source: "shot", strike: number, joint, patch: [patch, patch] });
      }
    }
    if (reached >= limit) destroy(e);
  }
}
function ballBlow(direction: Vector3, point: Vector3) {
  const travel = direction.clone().normalize(), across = new Vector3(-travel.z, 0, travel.x).multiplyScalar(.09);
  const patch = new Triangle(point.clone().sub(across), point.clone().add(across), point.clone().addScaledVector(travel, .2));
  const plane = new Plane().setFromNormalAndCoplanarPoint(across.cross(travel).normalize(), point);
  const blow: Blow = { point, travel, sweep: [patch], plane, speed: 32, edgeFraction: .5, edgeSide: 1 };
  return { blow, patch };
}
function shoot(e: Entity, f: Entity, point: Vector3, direction: Vector3, number: number) {
  // After the cheap swept test, place the wound on the animated skin.
  if (!isPosed(e)) poseEnemy(e);
  const hit = blastContact(bodyOf(e).bones.joints, point, { radius: 2, staggerRadius: 2 });
  const { blow, patch } = ballBlow(direction, hit?.point ?? point.clone()), { damage } = pistolStats;
  strike(e, f, damage, blow, { source: "shot", strike: number, joint: hit?.index ?? 1, patch: [patch, patch], depth: damage,
    carry: Sword.carry[f], push: { x: blow.travel.x, y: blow.travel.z } });
}

// ---- The ring of pressure that a slam sends along the ground
export function startSlamWave(f: Entity, at: Vector3, radius: number) {
  SlamWave.add(f, { radius, strike: Sword.strike[f], center: { x: at.x, y: waveHeight, z: at.z } });
}
export function stepSlamWaves(dt: number) {
  for (const f of everyFighter()) {
    if (!SlamWave.has(f)) continue;
    const center = SlamWave.center.at(f), radius = SlamWave.radius[f], previous = SlamWave.front[f];
    SlamWave.age[f] += dt;
    const { t, progress } = wavePace(SlamWave.age[f], radius), front = SlamWave.front[f] = progress * radius;
    for (const e of living.enemies) {
      if (SlamWave.struck.has(f, e)) continue;
      const dx = Position.x[e] - center.x, dz = Position.z[e] - center.z, distance = Math.hypot(dx, dz);
      if (distance > front + .22 || distance < previous - .48) continue;
      if (distance > .001) away.set(dx / distance, dz / distance);
      else away.set(0, 1);
      shove(e, "wave", { from: center, direction: away, response: (.7 + .90 * (1 - Math.min(1, distance / radius))) / mass(e), drop: .10 });
      SlamWave.struck.add(f, e);
    }
    if (!SlamWave.bossStruck[f] && (shakeChimera(center, previous, front) || shakeGrizzly(center, previous, front) || shakeCyclops(center, previous, front))) SlamWave.bossStruck[f] = 1;
    shakeCentipede(center, previous, front, SlamWave.strike[f]);
    if (t >= 1) SlamWave.remove(f);
  }
}
