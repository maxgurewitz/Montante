import { MathUtils, Vector2, Vector3 } from "three";
import { cutStart, resetSkid, type RunPose, turnSkid, updateSkid } from "../motion";
import { advanceTripPath, alongLine, obstacleStumble, plantSteps, startTripCatch, stepsPlanted, stepsTouchdown, stumbleFeet,
  tripDistance, tripFromImpact, tripSpeedAt } from "../stumble";
import { pistolKnocked } from "./arsenal";
import { centipedeBody, centipedeLives } from "./centipede";
import { chimeraLives } from "./chimera";
import { chimeraRig } from "./chimeraPose";
import { cyclopsBody, cyclopsLives } from "./cyclops";
import { grizzlyLives } from "./grizzly";
import { grizzlyRig } from "./grizzlyPose";
import { fx } from "./effects";
import { DizzyWalk, Facing, Gait, Ground, HeavySteps, Leaping, LeapMemory, Position, Runner, Staggered, Swinging, TripSteps,
  TurnPlant } from "./schema";
import { now } from "./time";
import { wood } from "./wood";
import type { Entity } from "./ecs";
import { rigOf, setYaw, steady } from "./fighter";
import { copyRow, group, table } from "./columns";
import { heavyContacts, heavyDistance, heavyStepHeight } from "../heavyAttack";
import { dizzyStepHeight } from "../whirlwind";

const { clamp, lerp, smoothstep } = MathUtils;
export const heading = (x: number, z: number) => Math.atan2(-x, -z);
export const turnTo = (from: number, to: number) => Math.atan2(Math.sin(to - from), Math.cos(to - from));
export function face(f: Entity, target: number, share: number) {
  setYaw(f, Facing.yaw[f] + turnTo(Facing.yaw[f], target) * Math.min(share, 1));
}

export const bodyRadius = .24;
// Whatever large body is on the field and still stands in the way.
export const livingBossBody = () => chimeraLives() ? chimeraRig().solid : centipedeLives() ? centipedeBody : cyclopsLives() ? cyclopsBody : grizzlyLives() ? grizzlyRig().solid : undefined;

export function shift(f: Entity, x: number, z: number) {
  Position.x[f] += x;
  Position.z[f] += z;
  wood.slide(Position.at(f), bodyRadius);
  if (livingBossBody()?.separate(Position.at(f))) wood.slide(Position.at(f), bodyRadius);
}

const toe = new Vector3();
// Where the ball of a boot touches the ground.
export const bootContact = (f: Entity, foot: number, out = toe) => {
  return rigOf(f).feet[foot].localToWorld(out.set(0, -.045, -.11));
};
export function plantStep(f: Entity, foot: number, load: number) {
  const point = bootContact(f, foot);
  fx.step(f, foot, load, point);
  return point;
}

// ---- Turning at speed
export function releaseTurnPlant(f: Entity) {
  TurnPlant.remove(f);
  resetSkid(Ground.skid, f);
}
const forward = new Vector2();
export function turnLimit(f: Entity, dt: number, freeLimit: number, winged: boolean) {
  const velocity = Runner.velocity.at(f), motion = Runner.motion.at(f), plant = TurnPlant;
  if (!plant.has(f)) {
    const skid = updateSkid(Ground.skid, f, now, velocity, motion, winged);
    if (!skid) return freeLimit;
    forward.copy(velocity).normalize();
    // A left turn loads the right boot.
    const outside = skid.sign;
    plant.add(f, { ...skid, foot: outside < 0 ? 0 : 1, anchor: Position.at(f) });
    plant.anchor.x[f] += forward.x * .34 - forward.y * outside * .18;
    plant.anchor.z[f] += forward.y * .34 + forward.x * outside * .18;
  }
  // Follow a rolling thumb through the first quarter-second of the plant.
  // Keep the loaded boot and incoming bearing as the turn deepens.
  if (plant.elapsed[f] < Math.min(.25, plant.duration[f] * .45) && motion.lengthSq() > .12) {
    const skid = turnSkid(plant.entrySpeed[f], Math.abs(turnTo(plant.entryHeading[f], heading(motion.x, motion.y))), winged);
    if (skid) {
      plant.duration[f] = Math.max(plant.duration[f], skid.duration);
      plant.exitSpeed[f] = Math.min(plant.exitSpeed[f], skid.exitSpeed);
    }
  }
  const t = plant.elapsed[f] / plant.duration[f];
  const cap = lerp(plant.entrySpeed[f], plant.exitSpeed[f], smoothstep(t, 0, .78));
  plant.elapsed[f] += dt;
  if (t >= 1) TurnPlant.remove(f);
  return Math.min(cap, freeLimit);
}

// ---- Running into things
export function catchFoot(f: Entity, direction: Vector2) {
  const localX = direction.x * Math.cos(Facing.yaw[f]) - direction.y * Math.sin(Facing.yaw[f]);
  const foot = Math.abs(localX) > .25 ? Number(localX > 0) : Number(Math.sin(Gait.phase[f]) > 0);
  // The other boot carries the weight while this one catches it.
  const support = rigOf(f).feet[foot === 1 ? 0 : 1].getWorldPosition(new Vector3());
  return { foot, support };
}

function followTrip(f: Entity, distance: number, speed: number) {
  const step = advanceTripPath(TripSteps, f, distance);
  shift(f, step.x, step.y);
  Runner.velocity.at(f).copy(TripSteps.heading.at(f)).multiplyScalar(speed);
}
function followTripInFlight(f: Entity, dt: number, speed: number, retained = 1) {
  const travel = Leaping.travel.at(f), flightSpeed = travel.length() * retained;
  followTrip(f, dt * speed, speed);
  travel.copy(TripSteps.heading.at(f)).multiplyScalar(flightSpeed);
}

const incoming = new Vector2();
// Returns the time left after an impact so the first catch starts at the
// actual contact, even when the runner crosses the surface between two ticks.
export function moveRunner(f: Entity, x: number, z: number, dt: number, airborne = Leaping.has(f)) {
  const at = Position.at(f), velocity = Runner.velocity.at(f);
  if (airborne && TripSteps.has(f)) {
    followTripInFlight(f, dt, velocity.length());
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
  if (HeavySteps.has(f) || !trips(f, incoming, normal, hit.radius)) {
    // A near-stationary push uses only the tangent, so holding the stick
    // into bark cannot repeatedly trigger a fresh stumble.
    incoming.addScaledVector(normal, -incoming.dot(normal));
    shift(f, incoming.x * remaining, incoming.y * remaining);
    velocity.addScaledVector(normal, -Math.min(0, velocity.dot(normal)));
    return dt;
  }
  if (hit === treeHit) wood.bump(treeHit, normal, -incoming.dot(normal));
  else Runner.brushing[f] = 1;
  fx.bump(f, hit === treeHit, Tripping.strength[0]);
  const speed = incoming.length();
  startTrip(f, normal, airborne);
  if (airborne) {
    followTripInFlight(f, remaining, TripSteps.entrySpeed[f], TripSteps.entrySpeed[f] / speed);
    return 0;
  }
  return remaining;
}

// Does running into this throw them off their feet? If so, `Tripping` says how,
// and startTrip() sets them off.
export const Tripping = table(group(obstacleStumble), 1);
export const trips = (f: Entity, velocity: Vector2, normal: Vector2, radius: number, surface?: Vector2) =>
  tripFromImpact(() => ({ trip: Tripping, e: 0 }), velocity, normal, radius, Runner.motion.at(f), surface);
export function startTrip(f: Entity, normal: Vector2, airborne: boolean) {
  // Only a stroke that hasn't begun to cut is given up.
  if (Swinging.has(f) && !Gait.special.of(f) && Swinging.phase[f] < cutStart) Swinging.unwinding[f] = 1;
  pistolKnocked(f, normal);
  releaseTurnPlant(f);
  const { foot, support } = catchFoot(f, Tripping.heading.at(0));
  steady(f);
  TripSteps.add(f);
  copyRow(TripSteps, f, Tripping, 0);
  Staggered.add(f, { foot, support, direction: normal, strength: TripSteps.strength[f], duration: TripSteps.duration[f] });
  Runner.velocity.at(f).copy(TripSteps.heading.at(f)).multiplyScalar(TripSteps.entrySpeed[f]);
  if (!airborne) startTripCatch(TripSteps, f, rigOf(f).root, rigOf(f).feet, foot);
}

// The steps of a heavy stagger, once there is ground to take them on.
export function plantHeavySteps(f: Entity) {
  const { root, feet } = rigOf(f);
  plantSteps(HeavySteps, f, feet, Staggered.foot[f], heavyContacts, t => heavyDistance(HeavySteps, f, t), alongLine(root, Staggered.direction.at(f)));
}

// Returns the foot that caught the weight during this step, or -1.
export function advanceTrip(f: Entity, dt: number, landingSpeed?: number) {
  if (!Staggered.has(f) || !TripSteps.has(f) || Leaping.has(f)) return -1;
  if (!stepsPlanted(TripSteps, f)) startTripCatch(TripSteps, f, rigOf(f).root, rigOf(f).feet, Staggered.foot[f], landingSpeed);
  const from = Staggered.age[f] / Staggered.duration[f];
  Staggered.age[f] = Math.min(Staggered.duration[f], Staggered.age[f] + dt);
  const to = Staggered.age[f] / Staggered.duration[f];
  followTrip(f, tripDistance(TripSteps, f, to) - tripDistance(TripSteps, f, from), tripSpeedAt(TripSteps, f, to));
  const foot = stepsTouchdown(TripSteps, f, from, to);
  if (to >= 1) steady(f);
  return foot;
}

// How far the body is thrown off by a hit, for this tick's pose.
export function impactOf(f: Entity): RunPose["impact"] {
  if (!Staggered.has(f)) return;
  const heavy = HeavySteps.has(f), trip = TripSteps.has(f), dizzy = DizzyWalk.has(f), strength = Staggered.strength[f];
  const support = Staggered.support.at(f);
  const direction = (trip ? TripSteps.heading.at(f) : Staggered.direction.at(f));
  const t = Staggered.age[f] / Staggered.duration[f], c = Math.cos(Facing.yaw[f]), s = Math.sin(Facing.yaw[f]);
  const dx = support.x - Position.x[f], dz = support.z - Position.z[f];
  const steps = heavy ? HeavySteps : trip ? TripSteps : dizzy ? DizzyWalk : undefined;
  const height = heavy ? heavyStepHeight : trip ? TripSteps.lift[f] : dizzyStepHeight;
  return {
    steps: steps && stepsPlanted(steps, f) ? stumbleFeet(steps, f, t, height, rigOf(f).root) : undefined,
    guard: !heavy ? undefined : { blade: HeavySteps.blade.at(f), grip: HeavySteps.grip.at(f), entry: 1 - MathUtils.smootherstep(t, 0, .24),
      weight: 1 - MathUtils.smootherstep(t, .70, .97) },
    x: direction.x * c - direction.y * s,
    z: direction.x * s + direction.y * c,
    recoil: strength * (heavy ? 1.48 : 1) * (.27 + .73 * smoothstep(t, 0, .16)) * (1 - smoothstep(t, .18, .82)),
    catch: strength * (heavy ? 1.15 : 1) * smoothstep(t, .08, .55) * (1 - smoothstep(t, .6, 1)),
    lift: strength * Math.sin(Math.PI * clamp((t - .06) / .52, 0, 1)),
    foot: Staggered.foot[f],
    supportX: dx * c - dz * s,
    supportZ: dx * s + dz * c,
    grounded: !Leaping.has(f) && Position.y[f] < .08,
  };
}

// The arc of the last leap is still wanted for a while after landing.
export function endLeap(f: Entity) {
  if (!Leaping.has(f)) return;
  LeapMemory.ensure(f);
  copyRow(LeapMemory.arc, f, Leaping.arc, f);
  Leaping.remove(f);
}
