import { MathUtils, Vector2, Vector3 } from "three";
import { armArc, beginBladeTurn, combatCadence, cutEnd, cutProgress, cutStart, rageAttackRate, recoverFacing, slashArc,
  braceArc, slideArc, slashDriveStart, sprintSpeed, steer, stepFrequency, swingPhase, swordContactInterval, wingedSprintSpeed } from "../motion";
import { fallRollProgress, rollPlants, updateFall } from "../playerKnockdown";
import { clearRow, copyRow, flag, group, mat4, num, putRow, table, vec2, which } from "./columns";
import { type Doing, everyFighter, gaitOf, isOffBalance, isUnwinding, owns, rigOf, setSwing, setYaw, steady, swingOf } from "./fighter";
import { Held, arena, BombCast, Bracing, DizzyWalk, Facing, fighters, Flow, Footwork, Gait, GiftWalk, Gloves, HeavySteps, Knocked, Leaping, LeapMemory,
  living, Position, Rage, Redirecting, Runner, seatOf, Shoved, Sliding, Staggered, Study, Swinging, Sword, TripSteps, TurnPlant, Wheeling, Whirling } from "./schema";
import { isShoved, rein, shove } from "./tether";
import { now } from "./time";
import type { Entity } from "./ecs";
import { bombPose, pistolAfterPose, graspPistol, pistolAiming, pistolPose, releaseBombCast } from "./arsenal";
import { finishWounds } from "./enemies";
import { fx } from "./effects";
import { wood } from "./wood";
import { advanceTrip, bodyRadius, bootContact, endLeap, face, heading, impactOf, moveRunner, plantHeavySteps, plantStep, shift,
  turnLimit, turnTo } from "./footing";
import { keepStance, poseSwordsman, supportPalm } from "../swordsmanPose";
import { inputOf } from "./input";
import { approachPickup, waitingForLift } from "./gifts";
import { turnToHound } from "./hounds";
import { beginBladePass, committed, recoveryExitPhase, slamCutLead, spinLock, startRedirect, stopWhirl, updateAttackTiming, weighUp } from "./moves";
import { pistolStats } from "../wheellock";
import { stepsPlanted, stepsTouchdown } from "../stumble";
import { heavyDistance } from "../heavyAttack";
import { advanceWhirl, dizzyDistance, whirlFinished, whirlPass, whirlWeight, whirlwindBladeScale } from "../whirlwind";
import { beatCorrection, beginPivot, beginSteps, passTravel, timeFootfall, updatePivot } from "../slashSteps";
import { braced, wheelBracing, advanceWheel, reconsiderWheel, wheelHandWeight, wheelPassing, wheelStepHeading, wheelPommel, wheelSliding, wheelThrusting, wheelTurnSettled } from "../wheelingStroke";
import { type FlowMove, wheelGoesOn, wheelResting } from "../wheelingStroke";
import { stepInto } from "./into";
import { drillRun } from "./drill";
import { braceOn, kneels, slideOn } from "./relics";
import { easing, followKill } from "./flow";
import { supportLoad } from "../pivotSteps";
import { advanceRedirect, catchArc, redirectCanReturn, redirectTurnsBody, strikeTurn } from "../swingRedirect";
import { advanceArc, arcLandingReach, arcPhase, arcRemaining, steerGlide } from "../leapArc";

const { clamp, lerp, smoothstep, smootherstep } = MathUtils;
const tangent = new Vector2(), fist = new Vector3();

// How the fighters run, leap, swing and fall. Each part of their tick is a
// system of its own, and this is what one tells the next. It is worked out
// again every tick, so it isn't part of the game.
export const Stepping = table(group({
  aiming: flag(), airborne: flag(), landed: flag(),
  // The stroke leaves the body free to turn where it runs.
  freeFacing: flag(),
  speed: num(), cadence: num(), phaseBefore: num(),
  // The boot that caught the fighter's weight this tick, or -1.
  catching: which(),
  // The blade at the end of the last tick and of this one, and between which
  // moments of the tick its edge is live.
  cutting: flag(), from: mat4(), to: mat4(), interval: vec2(0, 1),
}), fighters.size, fighters.first);

const rateOf = (f: Entity) => Rage.has(f) ? rageAttackRate(Rage, f, now) : 1;

// ---- Before anything moves
// Strokes that something else has cut short are over.
export function settleSwords(dt: number) {
  for (const f of everyFighter()) {
    clearRow(Stepping, f);
    Sword.live[f] = 0;
    Runner.hurt[f] = Math.max(0, Runner.hurt[f] - dt * 3);
    const aiming = pistolAiming(f);
    Stepping.aiming[f] = Number(aiming);
    if (aiming && Swinging.has(f)) {
      // A thumb can cross the stick center and start another stroke just
      // before the hold matures. Release its footwork and sword contact.
      finishWounds(f, 0, true);
      setSwing(f, -1);
      Sword.spinTravel[f] = 0;
    }
    const swinging = Swinging.has(f), elsewhere = Leaping.has(f) || !!Gait.special.of(f) || Knocked.has(f);
    const directedGuard = Redirecting.has(f) && !swinging;
    if (!swinging || isUnwinding(f) || elsewhere) Redirecting.remove(f);
    if (!swinging || elsewhere || Whirling.has(f)) Wheeling.remove(f);
    if (Knocked.has(f)) continue;

    if (!Whirling.has(f)) Sword.lunge.at(f).set(0, 0);
    const limited = !Leaping.has(f) && !Gait.special.of(f) && !Whirling.has(f) && !GiftWalk.has(f) &&
      (swinging || directedGuard || (Gait.limited[f] === 1 && Sword.turn.limited[f] === 1));
    Gait.limited[f] = Number(limited);
    if (!Whirling.has(f) && !swinging && !limited) continue;
    const { bladeHeel } = rigOf(f), heel = Stepping.from.at(f);
    bladeHeel.updateWorldMatrix(true, false);
    heel.copy(bladeHeel.matrixWorld);
    if (limited) beginBladeTurn(Sword.turn, f, heel, dt, Facing.yaw[f]);
  }
}

// ---- On the ground
// Thrown down, and up again by a roll or on their knees.
export function tumble(dt: number) {
  for (const f of living.thrown) {
    const rig = rigOf(f), wasGrounded = Knocked.landed[f], rollBefore = fallRollProgress(Knocked, f);
    const finished = updateFall(Knocked, f, rig, dt, now);
    Facing.yaw[f] = rig.root.rotation.y;
    if (!wasGrounded && Knocked.landed[f]) fx.thrown(f, Knocked.landingPoint.at(f), Knocked.direction.at(f));
    const roll = fallRollProgress(Knocked, f);
    if (roll > 0) {
      wood.slide(Position.at(f), bodyRadius);
      for (const foot of [0, 1]) {
        if (rollBefore >= rollPlants[foot] || roll < rollPlants[foot]) continue;
        plantStep(f, foot, foot ? .62 : .89);
        fx.rollPlant(f, foot, bootContact(f, foot));
      }
    }
    if (finished) Knocked.remove(f);
    keepStance(rig);
  }
}

// ---- The feet
export function runFighters(dt: number) {
  for (const f of living.upright) {
    const input = inputOf(seatOf(f)), at = Position.at(f), velocity = Runner.velocity.at(f), motion = Runner.motion.at(f);
    if (GiftWalk.has(f) || waitingForLift(f) || Held.has(f)) motion.set(0, 0);
    else {
      const { x, z } = drillRun(f) ?? input;
      motion.set(x, z).clampLength(0, 1);
    }
    if (Held.has(f)) velocity.set(0, 0);
    // Nobody stands on air. Without a leap, a hop or a fist to keep them up,
    // they come down.
    else if (at.y > 0 && !Leaping.has(f) && !hopping(f)) at.y = Math.max(0, at.y - 9 * dt);
    if (GiftWalk.has(f) && !Leaping.has(f) && !Staggered.has(f) && !Swinging.has(f)) approachPickup(f, dt);
    turnToHound(f, dt);
    const stroke = swingOf(f), special = Gait.special.of(f), speedBefore = velocity.length();
    if (!Redirecting.has(f) && !Wheeling.has(f) && !special && stroke >= 0 && !isUnwinding(f) && stroke < spinLock) updateAttackTiming(f);
    Stepping.freeFacing[f] = Number(stroke < 0 || isUnwinding(f) || stroke >= (special ? cutEnd : slashArc.end));

    // How fast they may go.
    const winged = owns(f, "feathered-moccasins");
    const topSpeed = (winged ? wingedSprintSpeed : sprintSpeed) * (Stepping.aiming[f] ? pistolStats.aimSpeed : 1);
    // Read all through this tick, even once the boots are down again.
    const airborne = Leaping.has(f);
    Stepping.airborne[f] = Number(airborne);
    const struck = Staggered.has(f), since = struck ? Staggered.age[f] / Staggered.duration[f] : 1;
    const regain = struck && HeavySteps.has(f) ? smoothstep(since, .76, .98) : 1;
    const recovery = struck ? smoothstep(since, .12, .88) : 1;
    const cap = airborne ? topSpeed
      : struck ? topSpeed * (DizzyWalk.has(f) ? smoothstep(recovery, .58, 1) : HeavySteps.has(f) ? regain : .36 + .64 * recovery)
      : isShoved(f) || Sliding.has(f) ? topSpeed
      : turnLimit(f, dt, topSpeed, winged);
    const sliding = TurnPlant.has(f) && TurnPlant.elapsed[f] < TurnPlant.duration[f] * lerp(.18, .78, TurnPlant.load[f]);

    // Which way they go.
    let turn = 0;
    Gait.glide[f] = Gait.airKick[f] = Gait.air[f] = Gait.landingReach[f] = 0;
    const backAge = now - LeapMemory.backLanding[f];
    putRow(Gait.evadePose, f, backAge < .31 ? { phase: 1, lead: LeapMemory.backLead[f], weight: 1 - smootherstep(backAge, .055, .31),
      settle: Math.sin(Math.PI * Math.min(1, backAge / .24)) } : undefined);
    const sinceLanding = now - LeapMemory.forwardLanding[f];
    putRow(Gait.launchPose, f, sinceLanding < .36 ? { weight: 1 - smootherstep(sinceLanding, 0, .16),
      crouch: .55 * Math.sin(Math.PI * Math.min(sinceLanding / .18, 1)), overhead: 1 - smootherstep(sinceLanding, .09, .36) } : undefined);
    if (Sliding.has(f) && !TripSteps.has(f)) slideOn(f, velocity, dt);
    else if (kneels(f) && !TripSteps.has(f)) velocity.multiplyScalar(Math.exp(-17 * dt));
    else if (airborne) turn = fly(f, dt, input.jump);
    else if (TripSteps.has(f) || (HeavySteps.has(f) && regain === 0)) velocity.set(0, 0);
    else if (isShoved(f)) shove(f, velocity);
    else if (sliding) {
      // Boots skid under the runner before they regain lateral grip. Retain
      // the incoming velocity, spending it on friction even on a reversal.
      const grip = 1 - Math.exp(-dt * lerp(1.65, .34, TurnPlant.load[f]));
      velocity.multiplyScalar(1 - grip).addScaledVector(motion, grip * Math.min(speedBefore, cap)).clampLength(0, cap);
    } else {
      turn = steer(velocity, motion, cap, dt, TurnPlant.has(f) ? TurnPlant.load[f] : undefined, winged);
      // Keep shedding the incoming speed as the planted foot regains steering.
      // A short catch can finish before ordinary steering brakes to its exit speed.
      if (TurnPlant.has(f)) velocity.clampLength(0, cap);
    }
    if (!airborne) rein(f, velocity);
    const oldX = at.x, oldZ = at.z;
    const catchTime = moveRunner(f, velocity.x * dt, velocity.y * dt, dt, airborne);
    if (TripSteps.has(f)) {
      Stepping.catching[f] = airborne && !Leaping.has(f) ? advanceTrip(f, 0, .8 * Leaping.travel.at(f).length()) : advanceTrip(f, catchTime);
    } else if (Staggered.has(f)) reelBack(f, dt);
    const landed = airborne && !Leaping.has(f);
    Stepping.landed[f] = Number(landed);
    if (landed && !TripSteps.has(f)) velocity.multiplyScalar(Leaping.kind.of(f) === "back" ? 0 : .94);
    stride(f, dt, turn, speedBefore, sliding, Math.hypot(at.x - oldX, at.z - oldZ), at.x - oldX, at.z - oldZ);
  }
}

// Integrate a short external impulse independently of stick velocity so
// steering cannot erase the knockback or turn the player to face away.
function reelBack(f: Entity, dt: number) {
  const direction = Staggered.direction.at(f), duration = Staggered.duration[f], before = Staggered.age[f];
  const heavy = HeavySteps.has(f);
  if (heavy && !stepsPlanted(HeavySteps, f) && !Leaping.has(f)) {
    plantHeavySteps(f);
    Runner.velocity.at(f).set(0, 0);
  }
  const end = Math.min(duration, before + (heavy && !stepsPlanted(HeavySteps, f) ? 0 : dt));
  let travel: number;
  if (heavy) travel = heavyDistance(HeavySteps, f, end / duration) - heavyDistance(HeavySteps, f, before / duration);
  else if (DizzyWalk.has(f)) travel = dizzyDistance(DizzyWalk, f, end / duration) - dizzyDistance(DizzyWalk, f, before / duration);
  else travel = .88 * Staggered.strength[f] * (Math.exp(-8 * before) - Math.exp(-8 * end));
  if (heavy || DizzyWalk.has(f)) Stepping.catching[f] = stepsTouchdown(heavy ? HeavySteps : DizzyWalk, f, before / duration, end / duration);
  shift(f, direction.x * travel, direction.y * travel);
  Staggered.age[f] = end;
  if (end >= duration) steady(f);
}

// The gait follows from how far the body really went.
function stride(f: Entity, dt: number, turn: number, speedBefore: number, sliding: boolean, travelled: number, dx: number, dz: number) {
  const velocity = Runner.velocity.at(f), motion = Runner.motion.at(f), airborne = Stepping.airborne[f] === 1;
  const speed = Stepping.speed[f] = velocity.length(), pace = Runner.stride[f] = Math.min(1, speed / sprintSpeed);
  const acceleration = dt > 0 ? clamp((speed - speedBefore) / (dt * 7), -1, 1) : 0;
  Gait.lean[f] += (pace * .42 + acceleration * .16 - Gait.lean[f]) * (1 - Math.exp(-dt * 9));
  Gait.plant.on[f] = 0;
  Gait.skid[f] = 0;
  let bankTarget = turn * (.18 + .35 * pace);
  const planted = TurnPlant.has(f);
  if (planted) {
    const t = TurnPlant.elapsed[f] / TurnPlant.duration[f], load = TurnPlant.load[f];
    const weight = load * smoothstep(t, 0, .16) * (1 - smoothstep(t, .63, 1));
    const slip = 1 - smoothstep(t, .72, .96);
    TurnPlant.distance[f] += travelled * slip;
    TurnPlant.anchor.x[f] += dx * slip;
    TurnPlant.anchor.z[f] += dz * slip;
    Gait.skid[f] = weight * slip;
    bankTarget = TurnPlant.sign[f] * .76 * weight;
    putRow(Gait.plant, f, { foot: TurnPlant.foot[f], weight, load, entrySpeed: TurnPlant.entrySpeed[f], distance: TurnPlant.distance[f] });
  }
  Gait.bank[f] += (bankTarget - Gait.bank[f]) * (1 - Math.exp(-dt * 16));
  const guardStep = (Wheeling.has(f) || Gait.wheelGuard[f] === 1) && !airborne && !planted && !Staggered.has(f);
  const bearing = turnTo(Facing.yaw[f], heading(velocity.x, velocity.y));
  // When moving out of a standstill, release the outboard foot first.
  // Never restart the stride of a runner who is already mid-step.
  if (Wheeling.has(f) && speedBefore === 0 && speed > 0 && Math.abs(Math.sin(bearing)) > .5) Gait.phase[f] = Math.sin(bearing) > 0 ? Math.PI : 0;
  Stepping.phaseBefore[f] = Gait.phase[f];
  const cadenceBoost = (1 + .32 * smoothstep(speed, sprintSpeed, wingedSprintSpeed)) * (guardStep ? combatCadence(bearing, pace) : 1);
  const cadence = Stepping.cadence[f] = stepFrequency(pace) * cadenceBoost;
  if (airborne && Leaping.arc.age[f] > 0) {
    // The opposite heel catches a forward leap. Hold its contact phase
    // throughout flight so horizontal travel can't cycle the legs in midair.
    if (Leaping.kind.of(f) === "forward") Gait.phase[f] = (1 - Leaping.foot[f]) * Math.PI;
  } else if (pace > 0) {
    const normalStep = dt * cadence;
    const correction = Footwork.active[f] && !isUnwinding(f) && !Staggered.has(f) && !planted ? beatCorrection(Footwork.steps, f, now, dt) : 0;
    const phaseStep = normalStep + correction * smoothstep(speed, .25, 1.5);
    Gait.strideScale[f] = Math.max(1, speed / sprintSpeed) / cadenceBoost * (phaseStep > 0 ? normalStep / phaseStep : 1);
    Gait.phase[f] = (Gait.phase[f] + phaseStep * (1 - .88 * Gait.skid[f])) % (Math.PI * 2);
  }
  if (Stepping.aiming[f] || Wheeling.has(f) || Redirecting.has(f) || Whirling.has(f) || !Stepping.freeFacing[f] || pace <= .04 || Leaping.has(f)) return;
  if ((!TripSteps.has(f) && isOffBalance(f)) || armArc(Gait.special.of(f))) return;
  // Eye to eye with her, whichever way the boots go.
  if (isShoved(f)) { face(f, Shoved.facing[f], dt * 12); return; }
  const travel = heading(velocity.x, velocity.y);
  const lead = sliding && motion.lengthSq() > .01 ? clamp(turnTo(travel, heading(motion.x, motion.y)), -1.35, 1.35) : 0;
  if (guardStep) setYaw(f, recoverFacing(Facing.yaw[f], travel, dt));
  else face(f, travel + lead, dt * (sliding ? 3.8 : TripSteps.has(f) ? 7 : 14));
}

// ---- The sword
export function swingSwords(dt: number) {
  for (const f of living.upright) {
    followKill(f);
    stepInto(f, dt);
    const rate = rateOf(f), attackDt = dt * rate;
    if (Whirling.has(f)) whirlOn(f, dt, rate);
    else if (Swinging.has(f)) {
      if (Swinging.unwinding[f]) unwind(f, attackDt);
      else if (Gait.special.of(f) && Swinging.phase[f] >= recoveryExitPhase(f) && (Swinging.leaving[f] || Runner.motion.at(f).lengthSq() > .06)) leaveSlam(f, attackDt);
      else if (Wheeling.has(f)) wheelOn(f, dt, attackDt);
      else swingOn(f, dt, attackDt, rate);
    }
    followThrough(f, dt);
  }
}
// The body goes along with a cut.
function cutStep(f: Entity, dt: number, distance: number, toward: number) {
  if (!distance || TripSteps.has(f)) return;
  const at = Position.at(f), fromX = at.x, fromZ = at.z;
  const left = moveRunner(f, -Math.sin(toward) * distance, -Math.cos(toward) * distance, dt);
  if (Gloves.has(f) && !Gait.special.of(f) && !TripSteps.has(f)) Sword.lunge.at(f).set((at.x - fromX) / dt, (at.z - fromZ) / dt).clampLength(0, 10);
  if (TripSteps.has(f)) Stepping.catching[f] = advanceTrip(f, left);
}
function whirlOn(f: Entity, dt: number, rate: number) {
  const pass = whirlPass(Whirling, f), lunge = Sword.lunge.at(f);
  setYaw(f, Facing.yaw[f] + advanceWhirl(Whirling, f, dt, rate));
  const carry = Whirling.carryStep[f];
  if (carry && lunge.lengthSq() && !Runner.motion.at(f).lengthSq() && !TripSteps.has(f)) {
    const left = moveRunner(f, lunge.x * carry, lunge.y * carry, dt);
    if (TripSteps.has(f)) {
      lunge.set(0, 0);
      Stepping.catching[f] = advanceTrip(f, left);
    }
  }
  if (whirlPass(Whirling, f) !== pass) {
    finishWounds(f, 0, true);
    beginBladePass(f);
    fx.swing(f, false, .82, Whirling.direction[f]);
  }
  Stepping.cutting[f] = Number(whirlWeight(Whirling, f) > .16);
}
function unwind(f: Entity, attackDt: number) {
  Swinging.phase[f] = Math.max(0, Swinging.phase[f] - attackDt * cutStart / .14);
  if (Wheeling.has(f)) Wheeling.phase[f] = Swinging.phase[f];
  if (Swinging.phase[f] === 0) setSwing(f, -1);
}
// Blend back into the opposite guard while resuming locomotion.
function leaveSlam(f: Entity, attackDt: number) {
  const previous = Swinging.phase[f], next = Math.min(1, previous + attackDt * (1 - cutEnd) / .30);
  Swinging.leaving[f] = 1;
  Swinging.phase[f] = next;
  Sword.time[f] += attackDt;
  Stepping.cutting[f] = Number(swordContactInterval(previous, next, Gait.special.of(f), Stepping.interval.at(f)));
  if (next >= 1) {
    setSwing(f, -1);
    Sword.side[f] *= -1;
  }
}
function wheelOn(f: Entity, dt: number, attackDt: number) {
  const { steps } = Footwork, { root, feet } = rigOf(f), speed = Stepping.speed[f], pass = Wheeling.pass[f];
  let previous = Swinging.phase[f];
  if (Wheeling.queued.of(f)) {
    weighUp(f, Wheeling.inputHeading[f], false);
    reconsiderWheel(Wheeling, f);
  }
  if (Bracing.has(f)) braceOn(f, dt, attackDt / dt);
  advanceWheel(Wheeling, f, attackDt, Sword.carry[f], Sword.brace[f], steps.pivotWeight[f] * (2 * supportLoad(steps.pivotFeet, f) - 1));
  if (Wheeling.pass[f] !== pass) {
    finishWounds(f, 0, true);
    beginBladePass(f);
    if (!wheelGoesOn(Wheeling, f)) Sword.side[f] *= -1;
    previous = 0;
    Sword.entry.at(f).copy(Runner.velocity.at(f));
    updateAttackTiming(f);
    beginSteps(steps, f, feet, Gait.phase[f], speed, Sword.side[f], true);
    committed(f);
  }
  const next = Swinging.phase[f] = Wheeling.phase[f], resting = wheelResting(Wheeling, f);
  // The lunge and the dive move both boots anyway, and those steps take the turn
  // along. On the way back from them he may already turn to the next one.
  const stepping = (steps.thrust[f] || steps.dives[f]) && next < .66 || wheelSliding(Wheeling, f) && next < .74 || wheelBracing(Wheeling, f);
  if (Math.abs(Wheeling.yawRate[f]) > 1.15 && !stepping) beginPivot(steps, f, root, feet, Wheeling.yawRate[f], Wheeling);
  setYaw(f, Wheeling.facing[f]);
  if (!resting && !Bracing.has(f)) cutStep(f, dt, passTravel(steps, f, speed, previous, next), wheelStepHeading(Wheeling, f));
  const drives = wheelBracing(Wheeling, f) ? braced.until : slashDriveStart;
  if (previous < drives && next >= drives) {
    if (resting) fx.flourish(f, Wheeling.attack.of(f) as FlowMove, Sword.side[f]);
    else fx.swing(f, false, Sword.carry[f], Sword.side[f]);
  }
  Stepping.cutting[f] = Number(!resting && swordContactInterval(previous, next, undefined, Stepping.interval.at(f), !!wheelPassing(Wheeling, f), wheelThrusting(Wheeling, f), wheelPommel(Wheeling, f),
    wheelSliding(Wheeling, f) ? slideArc : wheelBracing(Wheeling, f) ? braceArc : undefined));
  if (next >= 1 && wheelTurnSettled(Wheeling, f) && steps.pivotWeight[f] < .08) {
    Sword.side[f] *= -1;
    setSwing(f, -1);
  }
}

// What a stroke does to the rest of the body: the turn of the hips, the feet
// that pivot under it, and the hop of a slam.
function followThrough(f: Entity, dt: number) {
  const at = Position.at(f), velocity = Runner.velocity.at(f), yaw = Facing.yaw[f], c = Math.cos(yaw), s = Math.sin(yaw);
  Gait.travelAngle[f] = Runner.stride[f] > .01 ? turnTo(yaw, heading(velocity.x, velocity.y)) : 0;
  if (TurnPlant.has(f) && Gait.plant.on[f]) {
    const dx = TurnPlant.anchor.x[f] - at.x, dz = TurnPlant.anchor.z[f] - at.z;
    Gait.plant.x[f] = dx * c - dz * s;
    Gait.plant.z[f] = dx * s + dz * c;
  }
  const swing = swingOf(f), wheeling = Wheeling.has(f), redirecting = Redirecting.has(f), spinning = Sword.spinTravel[f];
  Gait.spin[f] = wheeling ? clamp(Wheeling.yawRate[f] / 7, -1, 1)
    : redirecting ? lerp(Redirecting.entrySpin[f], .7 * clamp(Redirecting.pivotRate[f] / 8, -1, 1), smootherstep(Redirecting.age[f], 0, .13))
    : spinning && swing > spinLock && swing < cutEnd ? Math.sign(spinning) * Math.sin(Math.PI * (swing - spinLock) / (cutEnd - spinLock)) : 0;
  if (Footwork.active[f]) {
    const turning = wheeling ? Math.abs(Wheeling.yawRate[f]) > .3 : redirecting ? redirectTurnsBody(Redirecting, f) : spinning !== 0 && swing < cutEnd;
    updatePivot(Footwork.steps, f, rigOf(f).root, dt, turning && !isUnwinding(f) && !Gait.plant.on[f] && !Staggered.has(f) && swing >= 0,
      wheeling ? wheelHandWeight(Wheeling, f) : 0, wheeling ? Wheeling : undefined);
  }
  if (hopping(f)) {
    at.y = .52 * Math.sin(Math.PI * clamp(swing / cutEnd, 0, 1));
    Gait.air[f] = at.y / .7;
  }
  if (swing < 0) {
    Wheeling.remove(f);
    Footwork.active[f] = 0;
    Gait.special.set(f, undefined);
  }
  if (Stepping.airborne[f] && Gait.launchPose.on[f] && Gait.launchPose.contactWeight[f]) {
    const dx = Leaping.contact.x[f] - at.x, dz = Leaping.contact.z[f] - at.z;
    Gait.launchPose.contactX[f] = dx * c - dz * s;
    Gait.launchPose.contactZ[f] = clamp(dx * s + dz * c, -.55, .55);
  }
}
// A slam from the ground.
const hopping = (f: Entity) => Swinging.has(f) && Swinging.rebound[f] === 1 && !Leaping.has(f);

// ---- The pose
export function poseFighters(dt: number) {
  for (const f of living.upright) {
    const rig = rigOf(f), rate = rateOf(f), hopped = hopping(f);
    graspPistol(f, dt);
    const doing: Doing = { impact: impactOf(f), bombCast: bombPose(f, dt * rate, rate), pistol: pistolPose(f, inputOf(seatOf(f)).sight) };
    if (doing.pistol && Stepping.aiming[f]) face(f, doing.pistol.aim, 1 - Math.exp(-dt * 18));
    Gait.wheelGuard[f] = Number(Study.wheel[arena] === 1 && !Swinging.has(f) && !Leaping.has(f) && !Whirling.has(f) && !BombCast.has(f) &&
      !doing.impact && !GiftWalk.has(f));
    poseSwordsman(rig, now, Runner.stride[f], swingOf(f), Sword.side[f], Runner.hurt[f], gaitOf(f, { ...doing, ease: easing(f), deep: Flow.has(f) ? Flow.deep[f] : 0 }));
    if (doing.pistol) pistolAfterPose(f);
    if (BombCast.has(f) && !BombCast.released[f] && BombCast.elapsed[f] >= BombCast.windup[f] && Leaping.has(f) && Leaping.arc.height[f] > 0)
      releaseBombCast(f, supportPalm(rig, fist));
    touchGround(f, hopped);
    if (Stepping.cutting[f]) {
      Sword.live[f] = 1;
      const to = Stepping.to.at(f);
      rig.bladeHeel.updateWorldMatrix(true, false);
      to.copy(rig.bladeHeel.matrixWorld);
      if (Whirling.has(f) && !owns(f, "grafted-point")) {
        Stepping.from.at(f).scale(whirlwindBladeScale);
        to.scale(whirlwindBladeScale);
      }
    }
    if (Whirling.has(f) && whirlFinished(Whirling, f)) stopWhirl(f, true);
    keepStance(rig);
  }
}

// Boots on the ground. runningFoot puts each heel down as its half-cycle
// starts. Use the animated phase so skids, jumps and planted combat stances
// stay quiet.
function touchGround(f: Entity, hopped: boolean) {
  const at = Position.at(f), speed = Stepping.speed[f], airborne = Stepping.airborne[f], catching = Stepping.catching[f], planted = Gait.plant.on[f];
  const pivotFoot = Whirling.has(f) && whirlWeight(Whirling, f) > .2 ? Whirling.feet.landed[f] : -1, struck = Staggered.has(f);
  if (catching >= 0 && struck) {
    const tripped = TripSteps.has(f);
    plantStep(f, catching, .42);
    fx.catchStep(f, catching, tripped ? TripSteps.heading.at(f) : Staggered.direction.at(f),
      (tripped ? TripSteps.strength[f] : 1) * (1 - Staggered.age[f] / Staggered.duration[f]));
  } else if (pivotFoot >= 0) {
    const sole = plantStep(f, pivotFoot, .68);
    fx.catchStep(f, pivotFoot, tangent.set(sole.z - at.z, at.x - sole.x).normalize().multiplyScalar(Whirling.direction[f]), .46);
  } else if ((Sliding.has(f) || kneels(f)) && Wheeling.phase[f] > .06) {
    // Neither boot takes a step.
  } else if (Footwork.active[f] && !struck && !planted) {
    const { landed } = Footwork.steps;
    if (landed[f] >= 0) plantStep(f, landed[f], Math.max(.32, speed / sprintSpeed));
  } else if (!Whirling.has(f) && !airborne && !struck && !planted && !hopped && Runner.stride[f] > .045 &&
      Math.floor(Stepping.phaseBefore[f] / Math.PI) !== Math.floor(Gait.phase[f] / Math.PI)) {
    plantStep(f, Gait.phase[f] < Math.PI ? 0 : 1, speed / sprintSpeed);
  }
  if (Stepping.landed[f]) fx.landed(f, Leaping.travel.at(f));
}

// ---- In the air
// Along the leap's arc. Returns the lean into a glide's turn.
function fly(f: Entity, dt: number, jump: boolean) {
  const velocity = Runner.velocity.at(f), motion = Runner.motion.at(f);
  let turn = 0;
  const previous = Leaping.elapsed[f], hold = jump && !Gait.special.of(f);
  const groundTime = Math.min(dt, Math.max(0, Leaping.plantTime[f] - previous)), oldAir = Leaping.arc.age[f];
  const airTime = dt > groundTime ? advanceArc(Leaping.arc, f, dt - groundTime, hold) : 0;
  // A last-instant attack can have less than one simulation step left.
  // Use the last airborne palm before applying the landing pose.
  if (BombCast.has(f) && !BombCast.released[f] && Leaping.arc.age[f] > 0 && Leaping.arc.height[f] === 0) releaseBombCast(f, supportPalm(rigOf(f), fist));
  Leaping.elapsed[f] += groundTime + airTime;
  const t = Leaping.arc.doubled[f] ? .23 + .77 * arcPhase(Leaping.arc, f) : arcPhase(Leaping.arc, f);
  const plant = Math.min(1, Leaping.elapsed[f] / Leaping.plantTime[f]), prevPlant = Math.min(1, previous / Leaping.plantTime[f]);
  // Difference of integrated speeds, so a long frame crossing liftoff
  // samples exactly the same trajectory as several short frames.
  const approach = Leaping.approachRatio[f];
  const groundTravel = (u: number) => approach * u + (1.2 - approach) * Math.max(0, u - .4) ** 2 / 1.2;
  const groundStep = Leaping.plantTime[f] * (groundTravel(plant) - groundTravel(prevPlant));
  const airTravel = (age: number) => {
    const brisk = Math.min(age, Leaping.arc.duration[f]);
    return brisk * (1.2 - .2 * brisk / Leaping.arc.duration[f]) + .8 * (age - brisk);
  };
  const airStep = airTravel(Leaping.arc.age[f]) - airTravel(oldAir);
  const residual = Leaping.kind.of(f) === "forward" ? Math.max(0, dt - (Leaping.elapsed[f] - previous)) : 0;
  const step = groundStep + airStep + .8 * residual;
  velocity.copy(Leaping.travel.at(f));
  const yaw = airTime > 0 && !Staggered.has(f) ? steerGlide(Leaping.arc, f, Leaping.travel.at(f), motion) : 0;
  if (yaw) {
    // Only the gliding portion curves through the old and new headings.
    // A tick can also contain straight ascent before it or carry after landing.
    const glideStep = airTravel(Leaping.arc.age[f]) - airTravel(Leaping.arc.age[f] - Leaping.arc.glideSeconds[f]);
    velocity.lerp(Leaping.travel.at(f), (.5 * glideStep + .8 * residual) / step);
    setYaw(f, Facing.yaw[f] + yaw);
    const bank = clamp(yaw * Leaping.travel.at(f).length() / (9 * dt), -1, 1);
    turn = Leaping.kind.of(f) === "back" ? -bank : bank;
  }
  velocity.multiplyScalar(dt > 0 ? step / dt : 0);
  if (previous < Leaping.plantTime[f] && Leaping.elapsed[f] >= Leaping.plantTime[f])
    fx.takeoff(f, Leaping.kind.of(f) === "back" ? LeapMemory.backLead[f] : Leaping.foot[f], Leaping.kind.of(f) === "forward", Leaping.travel.at(f));
  Position.y[f] = Leaping.arc.height[f];
  Gait.air[f] = (Leaping.kind.of(f) === "forward" ? 1 : -1) * Math.min(1, Leaping.arc.height[f] / Leaping.arc.rise[f]);
  Gait.glide[f] = Leaping.arc.glide[f];
  Gait.landingReach[f] = arcLandingReach(Leaping.arc, f);
  Gait.airKick[f] = Leaping.arc.kickAge[f] < .36 ? Math.sin(Math.PI * Leaping.arc.kickAge[f] / .36) : 0;
  if (Leaping.kind.of(f) === "forward") {
    // The impulse changes course on the press. Give the hips, knees and
    // sword a few frames to follow through from the airborne backstep.
    const { backPoseAtKick } = Leaping, blend = backPoseAtKick.on[f] ? smootherstep(Leaping.arc.kickAge[f], 0, .15) : 1;
    if (blend < 1) {
      copyRow(Gait.evadePose, f, backPoseAtKick, f);
      Gait.evadePose.weight[f] *= 1 - blend;
    }
    putRow(Gait.launchPose, f, {
      weight: blend * smoothstep(plant, 0, .24),
      pushFoot: Leaping.foot[f],
      contactWeight: 1 - smoothstep(t, 0, .14),
      contactX: 0,
      contactZ: 0,
      drive: blend * smoothstep(plant, 0, 1) * (1 - smoothstep(t, .52, 1)),
      crouch: .7 * smootherstep(plant, 0, .43) * (1 - smootherstep(plant, .5, 1)),
      overhead: blend * smootherstep(t, 0, .28),
    });
  } else {
    putRow(Gait.launchPose, f, {
      weight: smoothstep(plant, 0, .35) * (1 - smoothstep(t, 0, .15)),
      overhead: 0,
      crouch: .75 * smootherstep(plant, 0, .46) * (1 - smootherstep(plant, .52, 1)),
    });
    putRow(Gait.evadePose, f, { phase: t, weight: smoothstep(t, 0, .14), settle: 0, lead: LeapMemory.backLead[f] });
  }
  if (Leaping.arc.age[f] > 0 && Leaping.arc.height[f] === 0) {
    LeapMemory.next[f] = now + .18;
    if (Leaping.kind.of(f) === "back") LeapMemory.backLanding[f] = now;
    else {
      LeapMemory.forwardLanding[f] = now;
      if (!Gait.special.of(f)) LeapMemory.slamUntil[f] = now + .38;
    }
    endLeap(f);
  }
  return turn;
}

// An ordinary stroke or a slam.
function swingOn(f: Entity, dt: number, attackDt: number, rate: number) {
  const { steps } = Footwork, { root, feet } = rigOf(f), special = Gait.special.of(f), slash = Footwork.active[f] === 1;
  const speed = Stepping.speed[f], interval = Stepping.interval.at(f);
  const previous = Swinging.phase[f];
  Sword.time[f] += attackDt;
  // A faster lift reaches the overhead pose sooner. Hold there until the
  // accelerated downstroke can meet the ground on this leap's descent.
  if (Leaping.has(f) && special && rate > 1 && previous <= cutStart && Sword.time[f] >= Sword.windup[f]) {
    const remaining = Math.max(0, Leaping.plantTime[f] - Leaping.elapsed[f]) + arcRemaining(Leaping.arc, f);
    Sword.time[f] = Math.min(Sword.time[f], Sword.windup[f] + Math.max(0, slamCutLead[special] - remaining * rate));
  }
  const next = Swinging.phase[f] = Math.max(previous, swingPhase(Sword.time[f], { windup: Sword.windup[f], cut: Sword.cut[f], follow: Sword.follow[f] }));
  if (Swinging.returnOnCatch[f] && slash && next >= slashArc.start) {
    const edge = Stepping.from.at(f).elements;
    const cleared = (Redirecting.has(f) ? redirectCanReturn(Redirecting, f) : (next >= slashDriveStart && -Sword.side[f] * turnTo(-Sword.aim[f], Math.atan2(edge[4], -edge[6])) >= catchArc));
    if (cleared) {
      Swinging.returnOnCatch[f] = 0;
      startRedirect(f, Sword.aim[f]);
    }
  }
  if (!Redirecting.has(f) && !special && previous < spinLock && next >= spinLock) {
    Sword.spinTravel[f] = strikeTurn(Sword.spinStart[f], Sword.aim[f], Sword.side[f], Sword.entry.at(f).length());
    if (Sword.spinTravel[f]) {
      beginPivot(steps, f, root, feet, Sword.spinTravel[f]);
      // Give a full revolution time to read. Preserve the current pose
      // when extending its windup so a running entry cannot skip frames.
      const windup = Math.max(Sword.windup[f], Math.abs(Sword.spinTravel[f]) * .31);
      Sword.time[f] *= windup / Sword.windup[f];
      Sword.windup[f] = windup;
    }
    if (slash && speed > .25) {
      const untilCut = (Sword.windup[f] + .5 * Sword.cut[f] - Sword.time[f]) / rate;
      if (untilCut > 0) timeFootfall(steps, f, Gait.phase[f], Stepping.cadence[f], now, untilCut);
    }
  }
  const redirect = Redirecting.has(f);
  if (redirect) {
    const pass = Redirecting.pass[f];
    setYaw(f, advanceRedirect(Redirecting, f, dt, Facing.yaw[f], next, rate, Sword.turn.rightGuard.at(f)));
    if (Redirecting.pass[f] !== pass && next >= slashArc.start) {
      finishWounds(f, 0, true);
      beginBladePass(f);
      if (previous >= slashDriveStart) fx.swing(f, false, Sword.carry[f], Redirecting.flank[f]);
    }
  } else if (Sword.spinTravel[f] && previous < cutEnd) {
    // Arrive facing the target at mid-cut. The torso brakes as the arms
    // accelerate, so their angular speeds do not peak together.
    setYaw(f, Sword.spinStart[f] + Sword.spinTravel[f] *
      smootherstep(Sword.time[f], Sword.windup[f] * spinLock / cutStart, Sword.windup[f] + .5 * Sword.cut[f]));
  } else if (!armArc(special) && (next >= spinLock || special) && !Stepping.freeFacing[f]) face(f, Sword.aim[f], attackDt * 14);
  cutStep(f, dt, slash ? passTravel(steps, f, speed, previous, next) : 0, redirect ? Facing.yaw[f] : Sword.aim[f]);
  // Let the air crest meet the fastest part of the cut. Slams keep their
  // separate downstroke cue from the moment the sword starts descending.
  const swish = special ? cutStart : slashDriveStart;
  if (previous < swish && next >= swish) fx.swing(f, !!special, Sword.carry[f], Sword.side[f]);
  let cutting = swordContactInterval(previous, next, special, interval);
  if (redirect && next >= slashArc.start) {
    // A late correction can carry the blade past the authored recovery.
    // Its return stroke stays live even after the authored animation ends.
    cutting = Redirecting.velocity.at(f).length() > 1.15;
    if (cutting) interval.set(previous < slashArc.start ? (slashArc.start - previous) / (next - previous) : 0, 1);
  }
  if (next >= 1 && (!redirect || Redirecting.done[f])) {
    Sword.side[f] = (redirect ? Redirecting.flank[f] : -Sword.side[f]);
    setSwing(f, -1);
  }
  Stepping.cutting[f] = Number(cutting);
}
