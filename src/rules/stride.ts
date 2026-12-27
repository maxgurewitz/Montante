import { MathUtils, Matrix4, Vector2, Vector3 } from "three";
import { armArc, combatCadence, cutEnd, cutProgress, cutStart, recoverFacing, slashArc, slashDriveStart, sprintSpeed, steer, stepFrequency,
  swingPhase, swordContactInterval, wingedSprintSpeed } from "../motion";
import { rollPlants } from "../playerKnockdown";
import { catchArc, strikeTurn } from "../swingRedirect";
import { verticalAim } from "../verticalAim";
import { whirlwindBladeScale } from "../whirlwind";
import { pistolStats } from "../wheellock";
import { bombPose, clearBombCast, pistolAfterPose, pistolAiming, pistolPose, releaseBombCast } from "./arsenal";
import { traceBlade } from "./contact";
import { fx } from "./effects";
import { finishWounds, poseEnemy } from "./enemies";
import type { Fighter } from "./fighter";
import { advanceTrip, bodyRadius, bootContact, endLeap, face, heading, moveRunner, plantStep, poseImpact, shift, turnLimit, turnTo } from "./footing";
import { approachPickup, waitingForLift } from "./gifts";
import type { Input } from "./input";
import { beginBladePass, recoveryExitPhase, slamCutLead, spinLock, startRedirect, stopWhirl, updateAttackTiming } from "./moves";
import { arena, Knocked, living, place, Redirecting, Study, Swinging, Wheeling } from "./schema";
import { now } from "./time";
import { wood } from "./wood";

const { clamp, lerp, smoothstep, smootherstep } = MathUtils;
const heelBefore = new Matrix4(), heelAfter = new Matrix4(), interval = new Vector2(), tangent = new Vector2();
const fist = new Vector3();

// One fighter, one tick: feet first, then the sword, then the pose, and last
// whatever the blade crossed on its way from the previous pose to this one.
export function stepFighter(f: Fighter, dt: number, input: Input) {
  const { id, at, velocity, motion, gait, sword, memory, run, footwork, rig } = f;
  const study = Study.of(arena);
  run.hurt = Math.max(0, run.hurt - dt * 3);
  const aiming = pistolAiming(f);
  if (aiming && f.swing >= 0) {
    // A thumb can cross the stick center and start another stroke just
    // before the hold matures. Release its footwork and sword contact.
    finishWounds(id, 0, true);
    f.swing = -1;
    sword.spinTravel = 0;
  }
  const directedGuard = !!f.redirect && f.swing < 0;
  if (f.swing < 0 || f.unwinding || f.leap || f.special || f.knocked) Redirecting.remove(id);
  if (f.swing < 0 || f.leap || f.special || f.knocked || f.whirl) Wheeling.remove(id);
  if (f.knocked) return tumble(f, dt);

  let cutting = false, catching: number | undefined;
  if (!f.whirl) sword.lunge.set(0, 0);
  const limited = !f.leap && !f.special && !f.whirl && !f.giftWalk &&
    (f.swing >= 0 || directedGuard || (f.limited && sword.turn.limited));
  f.limited = limited;
  if (f.whirl || f.swing >= 0 || limited) {
    rig.bladeHeel.updateWorldMatrix(true, false);
    heelBefore.copy(rig.bladeHeel.matrixWorld);
    if (limited) sword.turn.begin(heelBefore, dt, f.yaw);
  }
  if (f.giftWalk || waitingForLift(f)) motion.set(0, 0);
  else motion.set(input.x, input.z).clampLength(0, 1);
  if (f.giftWalk && !f.leap && !f.stagger && f.swing < 0) approachPickup(f, dt);
  if (!f.redirect && !f.wheel && !f.special && f.swing >= 0 && !f.unwinding && f.swing < spinLock) updateAttackTiming(f);
  const freeFacing = f.swing < 0 || f.unwinding || f.swing >= (f.special ? cutEnd : slashArc.end);
  const speedBefore = velocity.length();
  const winged = f.has("feathered-moccasins");
  const topSpeed = (winged ? wingedSprintSpeed : sprintSpeed) * (aiming ? pistolStats.aimSpeed : 1);
  // Read all through this tick, even once the boots are down again.
  const airborne = f.leap;
  sword.live = false;
  const struck = f.stagger;
  const regain = struck && f.heavy ? smoothstep(struck.age / struck.duration, .76, .98) : 1;
  const recovery = struck ? smoothstep(struck.age / struck.duration, .12, .88) : 1;
  const cap = airborne ? topSpeed
    : struck ? topSpeed * (f.dizzy ? smoothstep(recovery, .58, 1) : f.heavy ? regain : .36 + .64 * recovery)
    : turnLimit(f, dt, topSpeed, winged);
  const planting = f.turnPlant;
  const sliding = planting && planting.elapsed < planting.duration * lerp(.18, .78, planting.load) ? planting : undefined;
  let turn = 0;
  gait.glide = gait.airKick = gait.air = gait.landingReach = 0;
  const backAge = now - memory.backLanding;
  gait.evadePose = backAge < .31 ? { phase: 1, lead: memory.backLead, weight: 1 - smootherstep(backAge, .055, .31),
    settle: Math.sin(Math.PI * Math.min(1, backAge / .24)) } : undefined;
  const sinceLanding = now - memory.forwardLanding;
  gait.launchPose = sinceLanding < .36 ? { weight: 1 - smootherstep(sinceLanding, 0, .16),
    crouch: .55 * Math.sin(Math.PI * Math.min(sinceLanding / .18, 1)), overhead: 1 - smootherstep(sinceLanding, .09, .36) } : undefined;
  if (airborne) turn = fly(f, dt, input);
  else if (f.trip || (f.heavy && regain === 0)) velocity.set(0, 0);
  else if (sliding) {
    // Boots skid under the runner before they regain lateral grip. Retain
    // the incoming velocity, spending it on friction even on a reversal.
    const grip = 1 - Math.exp(-dt * lerp(1.65, .34, sliding.load));
    velocity.multiplyScalar(1 - grip).addScaledVector(motion, grip * Math.min(speedBefore, cap)).clampLength(0, cap);
  } else {
    turn = steer(velocity, motion, cap, dt, f.turnPlant?.load, winged);
    // Keep shedding the incoming speed as the planted foot regains steering.
    // A short catch can finish before ordinary steering brakes to its exit speed.
    if (f.turnPlant) velocity.clampLength(0, cap);
  }
  const oldX = at.x, oldZ = at.z;
  const catchTime = moveRunner(f, velocity.x * dt, velocity.y * dt, dt, !!airborne);
  if (f.trip) {
    catching = airborne && !f.leap ? advanceTrip(f, 0, .8 * airborne.travel.length()) : advanceTrip(f, catchTime);
  } else if (f.stagger) {
    // Integrate a short external impulse independently of stick velocity so
    // steering cannot erase the knockback or turn the player to face away.
    const { stagger, heavy } = f;
    if (heavy && !heavy.planted && !f.leap) {
      heavy.plant(rig.root, stagger.direction, stagger.foot);
      velocity.set(0, 0);
    }
    const end = Math.min(stagger.duration, stagger.age + (heavy && !heavy.planted ? 0 : dt));
    const steps = heavy ?? f.dizzy;
    const travel = steps ? steps.distance(end / stagger.duration) - steps.distance(stagger.age / stagger.duration)
      : .88 * stagger.strength * (Math.exp(-8 * stagger.age) - Math.exp(-8 * end));
    catching = steps?.touchdown(stagger.age / stagger.duration, end / stagger.duration);
    shift(f, stagger.direction.x * travel, stagger.direction.y * travel);
    stagger.age = end;
    if (end >= stagger.duration) f.steady();
  }
  const landed = airborne && !f.leap;
  if (landed && !f.trip) velocity.multiplyScalar(airborne.kind === "back" ? 0 : .94);

  // ---- Stride
  const speed = velocity.length(), stride = run.stride = Math.min(1, speed / sprintSpeed);
  const response = 1 - Math.exp(-dt * 9);
  const acceleration = dt > 0 ? clamp((speed - speedBefore) / (dt * 7), -1, 1) : 0;
  gait.lean += (stride * .42 + acceleration * .16 - gait.lean) * response;
  gait.plant = undefined;
  gait.skid = 0;
  let bankTarget = turn * (.18 + .35 * stride);
  const plant = f.turnPlant;
  if (plant) {
    const t = plant.elapsed / plant.duration;
    const weight = plant.load * smoothstep(t, 0, .16) * (1 - smoothstep(t, .63, 1));
    const slip = 1 - smoothstep(t, .72, .96);
    plant.distance += Math.hypot(at.x - oldX, at.z - oldZ) * slip;
    plant.anchor.x += (at.x - oldX) * slip;
    plant.anchor.z += (at.z - oldZ) * slip;
    gait.skid = weight * slip;
    bankTarget = plant.sign * .76 * weight;
    gait.plant = { foot: plant.foot, weight, load: plant.load, entrySpeed: plant.entrySpeed, distance: plant.distance, x: 0, z: 0 };
  }
  gait.bank += (bankTarget - gait.bank) * (1 - Math.exp(-dt * 16));
  const guardStep = (!!f.wheel || gait.wheelGuard) && !airborne && !plant && !f.stagger;
  const bearing = turnTo(f.yaw, heading(velocity.x, velocity.y));
  // When moving out of a standstill, release the outboard foot first.
  // Never restart the stride of a runner who is already mid-step.
  if (f.wheel && speedBefore === 0 && speed > 0 && Math.abs(Math.sin(bearing)) > .5) gait.phase = Math.sin(bearing) > 0 ? Math.PI : 0;
  const phaseBefore = gait.phase;
  const cadenceBoost = (1 + .32 * smoothstep(speed, sprintSpeed, wingedSprintSpeed)) * (guardStep ? combatCadence(bearing, stride) : 1);
  const cadence = stepFrequency(stride) * cadenceBoost;
  if (airborne && airborne.arc.age > 0) {
    // The opposite heel catches a forward leap. Hold its contact phase
    // throughout flight so horizontal travel can't cycle the legs in midair.
    if (airborne.kind === "forward") gait.phase = (1 - airborne.foot) * Math.PI;
  } else if (stride > 0) {
    const normalStep = dt * cadence;
    const correction = !f.unwinding && !f.stagger && !plant ? gait.slash?.beatCorrection(now, dt) ?? 0 : 0;
    const phaseStep = normalStep + correction * smoothstep(speed, .25, 1.5);
    gait.strideScale = Math.max(1, speed / sprintSpeed) / cadenceBoost * (phaseStep > 0 ? normalStep / phaseStep : 1);
    gait.phase = (gait.phase + phaseStep * (1 - .88 * (gait.skid ?? 0))) % (Math.PI * 2);
  }
  if (!aiming && !f.wheel && !f.redirect && !f.whirl && freeFacing && (f.trip || !f.offBalance) && !armArc(f.special) && stride > .04 && !f.leap) {
    const travel = heading(velocity.x, velocity.y);
    const lead = sliding && motion.lengthSq() > .01 ? clamp(turnTo(travel, heading(motion.x, motion.y)), -1.35, 1.35) : 0;
    if (guardStep) f.yaw = recoverFacing(f.yaw, travel, dt);
    else face(f, travel + lead, dt * (sliding ? 3.8 : f.trip ? 7 : 14));
  }

  // ---- Sword
  const rate = f.rage?.attackRate(now) ?? 1, attackDt = dt * rate;
  const cutStep = (distance: number, toward: number) => {
    if (!distance || f.trip) return;
    const fromX = at.x, fromZ = at.z;
    const left = moveRunner(f, -Math.sin(toward) * distance, -Math.cos(toward) * distance, dt);
    if (f.gloves && !f.special && !f.trip) sword.lunge.set((at.x - fromX) / dt, (at.z - fromZ) / dt).clampLength(0, 10);
    if (f.trip) catching = advanceTrip(f, left);
  };
  const { whirl, wheel, stroke } = f;
  if (whirl) {
    const { pass } = whirl;
    f.yaw += whirl.advance(dt, rate);
    if (whirl.carryStep && sword.lunge.lengthSq() && !motion.lengthSq() && !f.trip) {
      const left = moveRunner(f, sword.lunge.x * whirl.carryStep, sword.lunge.y * whirl.carryStep, dt);
      if (f.trip) {
        sword.lunge.set(0, 0);
        catching = advanceTrip(f, left);
      }
    }
    if (whirl.pass !== pass) {
      finishWounds(id, 0, true);
      beginBladePass(f);
      fx.swing(id, false, .82, whirl.direction);
    }
    cutting = whirl.weight > .16;
    interval.set(0, 1);
  } else if (stroke?.unwinding) {
    stroke.phase = Math.max(0, stroke.phase - attackDt * cutStart / .14);
    if (wheel) wheel.phase = stroke.phase;
    if (stroke.phase === 0) f.swing = -1;
  } else if (stroke && f.special && stroke.phase >= recoveryExitPhase(f) && (stroke.leaving || motion.lengthSq() > .06)) {
    stroke.leaving = true;
    const previous = stroke.phase;
    // Blend back into the opposite guard while resuming locomotion.
    const next = stroke.phase = Math.min(1, previous + attackDt * (1 - cutEnd) / .30);
    sword.time += attackDt;
    cutting = swordContactInterval(previous, next, f.special, interval);
    if (next >= 1) {
      f.swing = -1;
      sword.side *= -1;
    }
  } else if (stroke && wheel) {
    const { steps } = footwork, { pass } = wheel;
    let previous = stroke.phase;
    wheel.advance(attackDt, sword.carry, sword.brace, steps.pivotWeight * (2 * steps.pivotFeet.supportLoad - 1));
    if (wheel.pass !== pass) {
      finishWounds(id, 0, true);
      beginBladePass(f);
      sword.side *= -1;
      previous = 0;
      sword.entry.copy(velocity);
      updateAttackTiming(f);
      steps.begin(f.boots, gait.phase, speed, sword.side, true);
    }
    if (wheel.preparingCut && study.aimHeight) wheel.aimHeight(verticalAim(at, wheel.aimHeading, rig.restingBladeLength + 1.35,
      living.enemies.list().map(e => ({ at: place(e), pose: () => poseEnemy(e) }))), dt);
    const next = stroke.phase = wheel.phase;
    if (Math.abs(wheel.yawRate) > 1.15) steps.beginPivot(rig.root, f.boots, wheel.yawRate, wheel);
    f.yaw = wheel.facing;
    cutStep((cutProgress(next) - cutProgress(previous)) * steps.passDistance(speed), wheel.stepHeading);
    if (previous < slashDriveStart && next >= slashDriveStart) fx.swing(id, false, sword.carry, sword.side);
    cutting = swordContactInterval(previous, next, undefined, interval, wheel.passing);
    if (next >= 1 && wheel.turnSettled && steps.pivotWeight < .08) {
      sword.side *= -1;
      f.swing = -1;
    }
  } else if (stroke) cutting = swingOn(f, dt, attackDt, rate, freeFacing, speed, cadence, cutStep);

  gait.travelAngle = stride > .01 ? turnTo(f.yaw, heading(velocity.x, velocity.y)) : 0;
  if (f.turnPlant && gait.plant) {
    const { anchor } = f.turnPlant, dx = anchor.x - at.x, dz = anchor.z - at.z, c = Math.cos(f.yaw), s = Math.sin(f.yaw);
    gait.plant.x = dx * c - dz * s;
    gait.plant.z = dx * s + dz * c;
  }
  const { swing, redirect } = f;
  gait.spin = f.wheel ? clamp(f.wheel.yawRate / 7, -1, 1)
    : redirect ? lerp(redirect.entrySpin, .7 * clamp(redirect.pivotRate / 8, -1, 1), smootherstep(redirect.age, 0, .13))
    : sword.spinTravel && swing > spinLock && swing < cutEnd ? Math.sign(sword.spinTravel) * Math.sin(Math.PI * (swing - spinLock) / (cutEnd - spinLock)) : 0;
  gait.slash?.updatePivot(rig.root, dt, !f.unwinding && !gait.plant && !f.stagger && swing >= 0 &&
    (f.wheel ? Math.abs(f.wheel.yawRate) > .3 : redirect ? redirect.bodyTurn : !!sword.spinTravel && swing < cutEnd),
    f.wheel?.handWeight ?? 0, f.wheel);
  const rebound = Swinging.get(id)?.rebound && !f.leap;
  if (rebound) {
    at.y = .52 * Math.sin(Math.PI * clamp(swing / cutEnd, 0, 1));
    gait.air = at.y / .7;
  }
  if (swing < 0) {
    Wheeling.remove(id);
    footwork.active = false;
    gait.special = undefined;
  }
  if (airborne && gait.launchPose?.contactWeight) {
    const dx = airborne.contact.x - at.x, dz = airborne.contact.z - at.z, c = Math.cos(f.yaw), s = Math.sin(f.yaw);
    gait.launchPose.contactX = dx * c - dz * s;
    gait.launchPose.contactZ = clamp(dx * s + dz * c, -.55, .55);
  }

  // ---- Pose
  poseImpact(f);
  gait.pickup = undefined;
  gait.bombCast = bombPose(f, attackDt, rate);
  gait.pistol = pistolPose(f, input.sight);
  if (gait.pistol && aiming) face(f, gait.pistol.aim, 1 - Math.exp(-dt * 18));
  gait.wheelGuard = study.wheel && f.swing < 0 && !f.leap && !f.whirl && !f.bombCast && !gait.impact && !f.giftWalk;
  rig.animate(now, stride, f.swing, sword.side, run.hurt, gait);
  if (gait.pistol) pistolAfterPose(f);
  if (f.bombCast && !f.bombCast.released && f.bombCast.elapsed >= f.bombCast.windup && f.leap && f.leap.arc.height > 0)
    releaseBombCast(f, rig.supportPalm(fist));

  // ---- Boots on the ground
  // runningFoot puts each heel down as its half-cycle starts. Use the
  // animated phase so skids, jumps and planted combat stances stay quiet.
  const pivotFoot = f.whirl && f.whirl.weight > .2 ? f.whirl.feet.landed : undefined;
  if (catching !== undefined && f.stagger) {
    plantStep(f, catching, .42);
    fx.catchStep(id, catching, f.trip?.heading ?? f.stagger.direction, (f.trip?.strength ?? 1) * (1 - f.stagger.age / f.stagger.duration));
  } else if (pivotFoot !== undefined) {
    const sole = plantStep(f, pivotFoot, .68);
    fx.catchStep(id, pivotFoot, tangent.set(sole.z - at.z, at.x - sole.x).normalize().multiplyScalar(f.whirl!.direction), .46);
  } else if (gait.slash && !f.stagger && !gait.plant) {
    if (gait.slash.landed !== undefined) plantStep(f, gait.slash.landed, Math.max(.32, speed / sprintSpeed));
  } else if (!f.whirl && !airborne && !f.stagger && !gait.plant && !rebound && stride > .045 &&
      Math.floor(phaseBefore / Math.PI) !== Math.floor(gait.phase / Math.PI)) {
    plantStep(f, gait.phase < Math.PI ? 0 : 1, speed / sprintSpeed);
  }
  if (landed) fx.landed(id, airborne.travel);

  // ---- Contact
  sword.live = cutting;
  if (cutting) {
    rig.bladeHeel.updateWorldMatrix(true, false);
    heelAfter.copy(rig.bladeHeel.matrixWorld);
    if (f.whirl && !f.has("grafted-point")) {
      heelBefore.scale(whirlwindBladeScale);
      heelAfter.scale(whirlwindBladeScale);
    }
    traceBlade(f, heelBefore, heelAfter, interval, dt);
  }
  finishWounds(id, dt, !cutting || interval.y < 1);
  if (f.whirl?.finished) stopWhirl(f, true);
  f.keep();
}

// Thrown to the ground, and up again by a roll or on their knees.
export function tumble(f: Fighter, dt: number) {
  const fall = f.knocked!, wasGrounded = fall.landed, rollBefore = fall.rollProgress;
  const finished = fall.update(dt, now);
  f.yaw = f.rig.root.rotation.y;
  if (!wasGrounded && fall.landed) fx.thrown(f.id, fall.landingPoint, fall.direction);
  f.sword.live = false;
  if (fall.rollProgress > 0) {
    wood.slide(f.at, bodyRadius);
    for (const foot of [0, 1]) {
      const plant = rollPlants[foot];
      if (rollBefore < plant && fall.rollProgress >= plant) {
        plantStep(f, foot, foot ? .62 : .89);
        fx.rollPlant(f.id, foot, bootContact(f, foot));
      }
    }
  }
  finishWounds(f.id, dt, true);
  if (finished) Knocked.remove(f.id);
  f.keep();
}

// Along the leap's arc. Returns the lean into a glide's turn.
function fly(f: Fighter, dt: number, input: Input) {
  const { gait, velocity, motion, memory } = f, flight = f.leap!, { arc } = flight;
  let turn = 0;
  const previous = flight.elapsed, hold = input.jump && !f.special;
  const groundTime = Math.min(dt, Math.max(0, flight.plantTime - previous)), oldAir = arc.age;
  const airTime = dt > groundTime ? arc.advance(dt - groundTime, hold) : 0;
  // A last-instant attack can have less than one simulation step left.
  // Use the last airborne palm before applying the landing pose.
  if (f.bombCast && !f.bombCast.released && arc.age > 0 && arc.height === 0) releaseBombCast(f, f.rig.supportPalm(fist));
  flight.elapsed += groundTime + airTime;
  const t = arc.doubled ? .23 + .77 * arc.phase : arc.phase;
  const plant = Math.min(1, flight.elapsed / flight.plantTime), prevPlant = Math.min(1, previous / flight.plantTime);
  // Difference of integrated speeds, so a long frame crossing liftoff
  // samples exactly the same trajectory as several short frames.
  const approach = flight.approachRatio;
  const groundTravel = (u: number) => approach * u + (1.2 - approach) * Math.max(0, u - .4) ** 2 / 1.2;
  const groundStep = flight.plantTime * (groundTravel(plant) - groundTravel(prevPlant));
  const airTravel = (age: number) => {
    const brisk = Math.min(age, arc.duration);
    return brisk * (1.2 - .2 * brisk / arc.duration) + .8 * (age - brisk);
  };
  const airStep = airTravel(arc.age) - airTravel(oldAir);
  const residual = flight.kind === "forward" ? Math.max(0, dt - (flight.elapsed - previous)) : 0;
  const step = groundStep + airStep + .8 * residual;
  velocity.copy(flight.travel);
  const yaw = airTime > 0 && !f.stagger ? arc.steerGlide(flight.travel, motion) : 0;
  if (yaw) {
    // Only the gliding portion curves through the old and new headings.
    // A tick can also contain straight ascent before it or carry after landing.
    const glideStep = airTravel(arc.age) - airTravel(arc.age - arc.glideSeconds);
    velocity.lerp(flight.travel, (.5 * glideStep + .8 * residual) / step);
    f.yaw += yaw;
    const bank = clamp(yaw * flight.travel.length() / (9 * dt), -1, 1);
    turn = flight.kind === "back" ? -bank : bank;
  }
  velocity.multiplyScalar(dt > 0 ? step / dt : 0);
  if (previous < flight.plantTime && flight.elapsed >= flight.plantTime)
    fx.takeoff(f.id, flight.kind === "back" ? memory.backLead : flight.foot, flight.kind === "forward", flight.travel);
  f.at.y = arc.height;
  gait.air = (flight.kind === "forward" ? 1 : -1) * Math.min(1, arc.height / arc.rise);
  gait.glide = arc.glide;
  gait.landingReach = arc.landingReach;
  gait.airKick = arc.kickAge < .36 ? Math.sin(Math.PI * arc.kickAge / .36) : 0;
  if (flight.kind === "forward") {
    // The impulse changes course on the press. Give the hips, knees and
    // sword a few frames to follow through from the airborne backstep.
    const pose = flight.backPoseAtKick, blend = pose ? smootherstep(arc.kickAge, 0, .15) : 1;
    if (pose && blend < 1) gait.evadePose = { phase: pose.phase, settle: pose.settle, lead: pose.lead, weight: pose.weight * (1 - blend) };
    gait.launchPose = {
      weight: blend * smoothstep(plant, 0, .24),
      pushFoot: flight.foot,
      contactWeight: 1 - smoothstep(t, 0, .14),
      contactX: 0,
      contactZ: 0,
      drive: blend * smoothstep(plant, 0, 1) * (1 - smoothstep(t, .52, 1)),
      crouch: .7 * smootherstep(plant, 0, .43) * (1 - smootherstep(plant, .5, 1)),
      overhead: blend * smootherstep(t, 0, .28),
    };
  } else {
    gait.launchPose = {
      weight: smoothstep(plant, 0, .35) * (1 - smoothstep(t, 0, .15)),
      overhead: 0,
      crouch: .75 * smootherstep(plant, 0, .46) * (1 - smootherstep(plant, .52, 1)),
    };
    gait.evadePose = { phase: t, weight: smoothstep(t, 0, .14), settle: 0, lead: memory.backLead };
  }
  if (arc.age > 0 && arc.height === 0) {
    memory.next = now + .18;
    if (flight.kind === "back") memory.backLanding = now;
    else {
      memory.forwardLanding = now;
      if (!f.special) memory.slamUntil = now + .38;
    }
    endLeap(f);
  }
  return turn;
}

// An ordinary stroke or a slam. Returns whether the edge is live.
function swingOn(f: Fighter, dt: number, attackDt: number, rate: number, freeFacing: boolean, speed: number, cadence: number,
    cutStep: (distance: number, toward: number) => void) {
  const { id, gait, sword, rig, footwork: { steps } } = f, stroke = f.stroke!, flight = f.leap, { special } = f;
  const previous = stroke.phase;
  sword.time += attackDt;
  // A faster lift reaches the overhead pose sooner. Hold there until the
  // accelerated downstroke can meet the ground on this leap's descent.
  if (flight && special && rate > 1 && previous <= cutStart && sword.time >= sword.windup) {
    const remaining = Math.max(0, flight.plantTime - flight.elapsed) + flight.arc.remaining();
    sword.time = Math.min(sword.time, sword.windup + Math.max(0, slamCutLead[special] - remaining * rate));
  }
  const next = stroke.phase = Math.max(previous, swingPhase(sword.time, sword));
  if (stroke.returnOnCatch && gait.slash && next >= slashArc.start) {
    const edge = heelBefore.elements;
    const cleared = f.redirect?.canReturn() ??
      (next >= slashDriveStart && -sword.side * turnTo(-sword.aim, Math.atan2(edge[4], -edge[6])) >= catchArc);
    if (cleared) {
      stroke.returnOnCatch = false;
      startRedirect(f, sword.aim);
    }
  }
  if (!f.redirect && !special && previous < spinLock && next >= spinLock) {
    sword.spinTravel = strikeTurn(sword.spinStart, sword.aim, sword.side, sword.entry.length());
    if (sword.spinTravel) {
      steps.beginPivot(rig.root, f.boots, sword.spinTravel);
      // Give a full revolution time to read. Preserve the current pose
      // when extending its windup so a running entry cannot skip frames.
      const windup = Math.max(sword.windup, Math.abs(sword.spinTravel) * .31);
      sword.time *= windup / sword.windup;
      sword.windup = windup;
    }
    if (gait.slash && speed > .25) {
      const untilCut = (sword.windup + .5 * sword.cut - sword.time) / rate;
      if (untilCut > 0) steps.timeFootfall(gait.phase, cadence, now, untilCut);
    }
  }
  const { redirect } = f;
  if (redirect) {
    const { pass } = redirect;
    f.yaw = redirect.advance(dt, f.yaw, next, rate, sword.turn.rightGuard);
    if (redirect.pass !== pass && next >= slashArc.start) {
      finishWounds(id, 0, true);
      beginBladePass(f);
      if (previous >= slashDriveStart) fx.swing(id, false, sword.carry, redirect.flank);
    }
  } else if (sword.spinTravel && previous < cutEnd) {
    // Arrive facing the target at mid-cut. The torso brakes as the arms
    // accelerate, so their angular speeds do not peak together.
    f.yaw = sword.spinStart + sword.spinTravel *
      smootherstep(sword.time, sword.windup * spinLock / cutStart, sword.windup + .5 * sword.cut);
  } else if (!armArc(special) && (next >= spinLock || special) && !freeFacing) face(f, sword.aim, attackDt * 14);
  cutStep(gait.slash ? (cutProgress(next) - cutProgress(previous)) * steps.passDistance(speed) : 0, redirect ? f.yaw : sword.aim);
  // Let the air crest meet the fastest part of the cut. Slams keep their
  // separate downstroke cue from the moment the sword starts descending.
  const swish = special ? cutStart : slashDriveStart;
  if (previous < swish && next >= swish) fx.swing(id, !!special, sword.carry, sword.side);
  let cutting = swordContactInterval(previous, next, special, interval);
  if (redirect && next >= slashArc.start) {
    // A late correction can carry the blade past the authored recovery.
    // Its return stroke stays live even after the authored animation ends.
    cutting = redirect.velocity.length() > 1.15;
    if (cutting) interval.set(previous < slashArc.start ? (slashArc.start - previous) / (next - previous) : 0, 1);
  }
  if (next >= 1 && (!redirect || redirect.done)) {
    sword.side = redirect?.flank ?? -sword.side;
    f.swing = -1;
  }
  return cutting;
}
