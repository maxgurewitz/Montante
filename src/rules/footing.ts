import { MathUtils, Vector2, Vector3 } from "three";
import { cutStart, turnSkid } from "../motion";
import { ObstacleStumble } from "../stumble";
import { pistolCancel } from "./arsenal";
import { livingCentipede } from "./centipede";
import { livingChimera } from "./chimera";
import { fx } from "./effects";
import type { Fighter } from "./fighter";
import { Leaping, LeapMemory, Staggered, TripSteps, TurnPlant } from "./schema";
import { now } from "./time";
import { wood } from "./wood";

const { clamp, lerp, smoothstep } = MathUtils;
export const heading = (x: number, z: number) => Math.atan2(-x, -z);
export const turnTo = (from: number, to: number) => Math.atan2(Math.sin(to - from), Math.cos(to - from));
export function face(f: Fighter, target: number, share: number) { f.yaw += turnTo(f.yaw, target) * Math.min(share, 1); }

export const bodyRadius = .24;
// Whatever large body is on the field and still stands in the way.
export const livingBossBody = () => livingChimera()?.solid ?? livingCentipede();

export function shift(f: Fighter, x: number, z: number) {
  f.at.x += x;
  f.at.z += z;
  wood.slide(f.at, bodyRadius);
  if (livingBossBody()?.separate(f.at)) wood.slide(f.at, bodyRadius);
}

const toe = new Vector3();
// Where the ball of a boot touches the ground.
export const bootContact = (f: Fighter, foot: number, out = toe) => {
  f.boots[foot].updateWorldMatrix(true, false);
  return f.boots[foot].localToWorld(out.set(0, -.045, -.11));
};
export function plantStep(f: Fighter, foot: number, load: number) {
  const point = bootContact(f, foot);
  fx.step(f.id, foot, load, point);
  return point;
}

// ---- Turning at speed
export function releaseTurnPlant(f: Fighter) {
  TurnPlant.remove(f.id);
  f.ground.skid.reset();
}
const forward = new Vector2();
export function turnLimit(f: Fighter, dt: number, freeLimit: number, winged: boolean) {
  const { velocity, motion } = f;
  let plant = f.turnPlant;
  if (!plant) {
    const skid = f.ground.skid.update(now, velocity, motion, winged);
    if (!skid) return freeLimit;
    forward.copy(velocity).normalize();
    // A left turn loads the right boot.
    const outside = skid.sign;
    plant = TurnPlant.add(f.id, { ...skid, foot: outside < 0 ? 0 : 1 });
    plant.anchor.copy(f.at);
    plant.anchor.x += forward.x * .34 - forward.y * outside * .18;
    plant.anchor.z += forward.y * .34 + forward.x * outside * .18;
  }
  // Follow a rolling thumb through the first quarter-second of the plant.
  // Keep the loaded boot and incoming bearing as the turn deepens.
  if (plant.elapsed < Math.min(.25, plant.duration * .45) && motion.lengthSq() > .12) {
    const skid = turnSkid(plant.entrySpeed, Math.abs(turnTo(plant.entryHeading, heading(motion.x, motion.y))), winged);
    if (skid) {
      plant.duration = Math.max(plant.duration, skid.duration);
      plant.exitSpeed = Math.min(plant.exitSpeed, skid.exitSpeed);
    }
  }
  const t = plant.elapsed / plant.duration;
  const cap = lerp(plant.entrySpeed, plant.exitSpeed, smoothstep(t, 0, .78));
  plant.elapsed += dt;
  if (t >= 1) TurnPlant.remove(f.id);
  return Math.min(cap, freeLimit);
}

// ---- Running into things
export function catchFoot(f: Fighter, direction: Vector2) {
  const localX = direction.x * Math.cos(f.yaw) - direction.y * Math.sin(f.yaw);
  const foot = Math.abs(localX) > .25 ? Number(localX > 0) : Number(Math.sin(f.gait.phase) > 0);
  // The other boot carries the weight while this one catches it.
  const support = f.boots[foot === 1 ? 0 : 1].getWorldPosition(new Vector3());
  return { foot, support };
}

function followTrip(f: Fighter, trip: ObstacleStumble, distance: number, speed: number) {
  const step = trip.advance(distance);
  shift(f, step.x, step.y);
  f.velocity.copy(trip.heading).multiplyScalar(speed);
}
function followTripInFlight(f: Fighter, trip: ObstacleStumble, travel: Vector2, dt: number, speed: number, retained = 1) {
  const flightSpeed = travel.length() * retained;
  followTrip(f, trip, dt * speed, speed);
  travel.copy(trip.heading).multiplyScalar(flightSpeed);
}

const incoming = new Vector2();
// Returns the time left after an impact so the first catch starts at the
// actual contact, even when the runner crosses the surface between two ticks.
export function moveRunner(f: Fighter, x: number, z: number, dt: number, airborne = Leaping.has(f.id)) {
  const { at, velocity } = f, leap = airborne ? Leaping.of(f.id) : undefined;
  if (leap && f.trip) {
    followTripInFlight(f, f.trip, leap.travel, dt, velocity.length());
    return 0;
  }
  wood.slide(at, bodyRadius);
  const body = livingBossBody();
  if (body?.separate(at)) wood.slide(at, bodyRadius);
  const treeHit = wood.firstImpact(at, x, z, bodyRadius);
  const bodyHit = body?.firstImpact(at, x, z);
  const hit = bodyHit && bodyHit.fraction < (treeHit?.fraction ?? Infinity) ? bodyHit : treeHit;
  if (!hit || dt <= 0) {
    at.x += x;
    at.z += z;
    return dt;
  }
  const { fraction, normal } = hit;
  at.x += x * fraction;
  at.z += z * fraction;
  const remaining = dt * (1 - fraction);
  incoming.set(x / dt, z / dt);
  const trip = f.heavy ? undefined : ObstacleStumble.fromImpact(incoming, normal, hit.radius, f.motion);
  if (!trip) {
    // A near-stationary push uses only the tangent, so holding the stick
    // into bark cannot repeatedly trigger a fresh stumble.
    incoming.addScaledVector(normal, -incoming.dot(normal));
    shift(f, incoming.x * remaining, incoming.y * remaining);
    velocity.addScaledVector(normal, -Math.min(0, velocity.dot(normal)));
    return dt;
  }
  if (hit === treeHit) wood.bump(treeHit, normal, -incoming.dot(normal));
  else f.run.brushing = true;
  fx.bump(f.id, hit === treeHit, trip.strength);
  const speed = incoming.length();
  startTrip(f, trip, normal, airborne);
  if (leap) {
    followTripInFlight(f, f.trip!, leap.travel, remaining, trip.entrySpeed, trip.entrySpeed / speed);
    return 0;
  }
  return remaining;
}

export function startTrip(f: Fighter, trip: ObstacleStumble, normal: Vector2, airborne: boolean) {
  // Only a stroke that hasn't begun to cut is given up.
  const { stroke } = f;
  if (stroke && !f.special && stroke.phase < cutStart) stroke.unwinding = true;
  pistolCancel(f);
  releaseTurnPlant(f);
  const { foot, support } = catchFoot(f, trip.heading);
  f.steady();
  Staggered.add(f.id, { foot, support, direction: normal, strength: trip.strength, duration: trip.duration });
  const held = TripSteps.add(f.id, trip);
  f.velocity.copy(held.heading).multiplyScalar(held.entrySpeed);
  if (!airborne) held.startCatch(f.rig.root, foot);
}

export function advanceTrip(f: Fighter, dt: number, landingSpeed?: number) {
  const hit = f.stagger, trip = f.trip;
  if (!hit || !trip || f.leap) return;
  if (!trip.planted) trip.startCatch(f.rig.root, hit.foot, landingSpeed);
  const from = hit.age / hit.duration;
  hit.age = Math.min(hit.duration, hit.age + dt);
  const to = hit.age / hit.duration;
  followTrip(f, trip, trip.distance(to) - trip.distance(from), trip.speedAt(to));
  const foot = trip.touchdown(from, to);
  if (to >= 1) f.steady();
  return foot;
}

// How far the body is thrown off by a hit, for this tick's pose.
export function poseImpact(f: Fighter) {
  const { stagger } = f;
  if (!stagger) { f.gait.impact = undefined; return; }
  const { heavy, trip, dizzy } = f, { age, duration, strength, foot, support } = stagger;
  const direction = trip?.heading ?? stagger.direction;
  const t = age / duration, c = Math.cos(f.yaw), s = Math.sin(f.yaw);
  const dx = support.x - f.at.x, dz = support.z - f.at.z;
  const footwork = heavy ?? trip ?? dizzy;
  f.gait.impact = {
    steps: footwork?.planted ? footwork.feet(t, f.rig.root) : undefined,
    guard: heavy && { blade: heavy.blade, grip: heavy.grip, entry: 1 - MathUtils.smootherstep(t, 0, .24),
      weight: 1 - MathUtils.smootherstep(t, .70, .97) },
    x: direction.x * c - direction.y * s,
    z: direction.x * s + direction.y * c,
    recoil: strength * (heavy ? 1.48 : 1) * (.27 + .73 * smoothstep(t, 0, .16)) * (1 - smoothstep(t, .18, .82)),
    catch: strength * (heavy ? 1.15 : 1) * smoothstep(t, .08, .55) * (1 - smoothstep(t, .6, 1)),
    lift: strength * Math.sin(Math.PI * clamp((t - .06) / .52, 0, 1)),
    foot,
    supportX: dx * c - dz * s,
    supportZ: dx * s + dz * c,
    grounded: !f.leap && f.at.y < .08,
  };
}

// The arc of the last leap is still wanted for a while after landing.
export function endLeap(f: Fighter) {
  const { leap } = f;
  if (!leap) return;
  LeapMemory.ensure(f.id).arc = leap.arc;
  Leaping.remove(f.id);
}
