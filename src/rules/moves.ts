import { MathUtils, Vector2, Vector3 } from "three";
import { greatsword } from "../greatsword";
import { arcRemaining, beginArc, boostArc, featherJump, leapArc, normalLeapCeiling, slamDamage } from "../leapArc";
import { armArc, cutEnd, cutStart, rageAttackRate, slashArc, slashDriveStart, sprintSpeed, swingTiming } from "../motion";
import { aimBodyHeading, aimRedirect, aimSweepDirection, aimTurning, beginAim, beginRedirect, guideRedirect, redirectAwaitsCatch,
  redirectGuardAt, redirectTurnsBody, steerAim, steerRedirect, strikeTurn, takeAimTurn, turnRedirect } from "../swingRedirect";
import { beginWheel, setCourse, turnHaste, wheelFending, wheelParting, type FlowMove, linkWheel, steerWheel, wheelDriving, goesOn, wheelFlowing, wheelOverhead, wheelPommel, wheelThrusting } from "../wheelingStroke";
import { drillHeading, drillSetsOff } from "./drill";
import { bossAimPoint, diveNeeded, hasteFor, lungeNeeded, nobodyNear, pushNeeded, readMoment, stepNeeded } from "./situation";
import { beginWhirl, dizzyContacts, dizzyDistance, glovesRemaining, releaseWhirl, sustainWhirl, whirlwindCooldown } from "../whirlwind";
import { clearBombCast, pistolAiming, pistolBusy, pistolCancel, pistolHold, pistolHurry, pistolLift, pistolPress, pistolRecovering,
  pistolStowed, startBombCast } from "./arsenal";
import { grizzlyHolds, struggle } from "./grizzly";
import { fx } from "./effects";
import { actsAlone, asked, breakFlow, setOut } from "./flow";
import { finishWounds } from "./enemies";
import { isOffBalance, isUnwinding, nextStrike, owns, rigOf, setSwing, steady, swingOf } from "./fighter";
import { catchFoot, heading, releaseTurnPlant, turnTo } from "./footing";
import { cancelPickup, waitingForLift, walkToGift } from "./gifts";
import type { Act } from "./input";
import { Held, arena, BombBelt, BombCast, DizzyWalk, Drawing, Facing, Footwork, Gait, GiftWalk, Gloves, HeavySteps, Knocked, Leaping, LeapMemory,
  living, Position, Rage, Redirecting, Run, Runner, Staggered, Study, Swinging, Sword, TripSteps, Wheeling, Whirling } from "./schema";
import { now } from "./time";
import type { Entity } from "./ecs";
import { copyRow, group, missing, putRow, table } from "./columns";
import { requestRoll } from "../playerKnockdown";
import { beginPivot, beginSteps } from "../slashSteps";
import { setWhirlwindBlade } from "../swordsmanPose";
import { alongLine, plantSteps } from "../stumble";

const { clamp } = MathUtils;
export const spinLock = .12;
export const slamCutLead = { slam: .15, backSlam: .12 };
export const jumpInvincibilitySeconds = .5;

export function perform(f: Entity, act: Act) {
  if (act.k === "strike") act = { ...act, heading: drillHeading(f) ?? act.heading };
  if (act.k === "strike") asked(f);
  else if (act.k === "leap" || act.k === "whirl" || act.k === "press" || act.k === "take") breakFlow(f);
  switch (act.k) {
    case "strike":
      if (drillSetsOff()) return;
      if (grizzlyHolds(f)) { struggle(); return; }
      if (drawsInstead(f)) {
        putRow(Drawing.held, f, { heading: act.heading, at: now });
        Sword.owned[f] = 1;
        return;
      }
      Sword.owned[f] = Number(strike(f, act.heading)); return;
    case "aim":
      if (!Sword.owned[f]) return;
      if (Drawing.has(f) && Drawing.held.on[f]) Drawing.held.heading[f] = act.heading;
      else if (Drawing.has(f) && Drawing.swing.on[f]) Drawing.swing.heading[f] = act.heading;
      else refineAim(f, act.heading);
      return;
    case "leap": leap(f); return;
    case "whirl": whirl(f, act.way); return;
    case "sustain": if (Whirling.has(f)) sustainWhirl(Whirling, f); return;
    case "press":
      if (pistolRecovering(f) || pistolBusy(f) || canDraw(f)) pistolPress(f);
      return;
    case "hold": if (!Whirling.has(f)) pistolHold(f, act.x, act.y, act.heading); return;
    case "lift": {
      const clicked = act.fired && Drawing.has(f) && Drawing.held.on[f] === 1 && now - Drawing.held.at[f] < longestClick, heading = Drawing.held.heading[f];
      pistolLift(f, act.fired);
      if (clicked) strike(f, missing(heading) ? undefined : heading);
      if (Whirling.has(f)) releaseWhirl(Whirling, f);
      Sword.owned[f] = 0;
      return;
    }
    case "take": walkToGift(f, act.gift); return;
  }
}

// With nobody in reach of the sword, now or in a moment, a press that is held
// only draws the pistol. Which it is shows when it is let go.
const longestClick = .25;
const drawsInstead = (f: Entity) => Drawing.has(f) && !Drawing.released[f] && !pistolAiming(f) && !Drawing.held.on[f] &&
  swingOf(f) < 0 && !Leaping.has(f) && !BombCast.has(f) && now > LeapMemory.slamUntil[f] && nobodyNear(f);
const canDraw = (f: Entity) => canAct(f) && !Held.has(f) && !Leaping.has(f) && !GiftWalk.has(f) && !isOffBalance(f) && !Whirling.has(f);
// What the player asked for while the pistol kept a hand busy.
export function resumeAfterShot(f: Entity) {
  if (!Drawing.has(f)) return;
  const waiting = Drawing.swing.on[f] === 1 && !swingWaits(f), heading = Drawing.swing.heading[f];
  const stowed = pistolStowed(f), again = Drawing.again[f] === 1, { x, y } = Drawing.thumb.at(f);
  if (waiting) Drawing.swing.on[f] = 0;
  if (stowed) {
    pistolCancel(f);
    if (again && canDraw(f)) {
      pistolPress(f);
      pistolHold(f, x, y);
    }
  }
  if (waiting && !strike(f, missing(heading) ? undefined : heading)) Sword.owned[f] = 0;
}
const throwsBombs = (f: Entity) => Leaping.has(f) && Leaping.kind.of(f) === "back" && BombBelt.has(f) && now >= BombBelt.readyAt[f];
// The hand that puts the pistol away is also the one that throws.
const swingWaits = (f: Entity) => pistolBusy(f) || (pistolRecovering(f) && !pistolStowed(f) && swingOf(f) < 0 && throwsBombs(f));

// A grounded slab has to clear the dirt before a dodge or movement cancel.
export const recoveryExitPhase = (f: Entity) => Gait.special.of(f) ? cutEnd + (1 - cutEnd) * .70 : cutEnd;
export function canAct(f: Entity) {
  const stage = Run.stage.of(arena);
  return (stage === "playing" || stage === "waiting") && !waitingForLift(f);
}

const direction = new Vector2();
const Rising = table(group(leapArc), 1);
export function leap(f: Entity) {
  if (!canAct(f) || Held.has(f)) return;
  if (!pistolRecovering(f)) pistolCancel(f);
  if (Knocked.has(f)) { requestRoll(Knocked, f, rigOf(f), now); return; }
  if (Whirling.has(f) || isOffBalance(f)) return;
  const velocity = Runner.velocity.at(f), at = Position.at(f), flying = Leaping.has(f);
  if (flying) {
    if (swingOf(f) < 0 && (!BombCast.has(f) || BombCast.released[f]) && boostArc(Leaping.arc, f)) {
      Runner.invincibleUntil[f] = now + jumpInvincibilitySeconds;
      clearBombCast(f);
      if (Leaping.kind.of(f) === "back") {
        const speed = Leaping.travel.at(f).length();
        Leaping.travel.at(f).set(-Math.sin(Facing.yaw[f]) * speed, -Math.cos(Facing.yaw[f]) * speed);
        Leaping.kind.set(f, "forward");
        copyRow(Leaping.backPoseAtKick, f, Gait.evadePose, f);
        if (TripSteps.has(f)) steady(f);
      }
      fx.featherBeat(f);
    }
    return;
  }
  const swing = swingOf(f), windingUp = swing >= 0 && swing < cutStart && !Gait.special.of(f);
  if (now < LeapMemory.next[f] || (swing >= 0 && !windingUp && swing < recoveryExitPhase(f))) return;
  if (swing >= 0) {
    if (Redirecting.has(f)) Sword.side[f] = redirectGuardAt(Redirecting, f, Facing.yaw[f]);
    else if (!windingUp) Sword.side[f] *= -1;
    setSwing(f, -1);
    Sword.spinTravel[f] = 0;
  }
  clearBombCast(f);
  if (TripSteps.has(f)) steady(f);
  cancelPickup(f);
  const speed = velocity.length(), forward = speed >= sprintSpeed * .12;
  const feathered = owns(f, "feather-cloak");
  const baseHeight = forward ? .83 + (normalLeapCeiling - .83) * Math.min(1, speed / sprintSpeed) : .94;
  const distance = (forward ? 1.04 * speed : 3.2) * (feathered ? 1.40 : 1);
  if (forward) direction.copy(velocity).normalize();
  else direction.set(Math.sin(Facing.yaw[f]), Math.cos(Facing.yaw[f]));
  // Ballistic flight with the same strong downward acceleration for both jumps.
  const rise = baseHeight * (feathered ? featherJump.heightMultiplier : 1);
  beginArc(Rising, 0, rise, feathered);
  // Run through the last contact. Split the existing range between the board
  // stride and the airborne arc so takeoff speed scales with the approach.
  const plantTime = forward ? .14 : .1, entrySpeed = forward ? speed : 1;
  // The last 60% of ground contact ramps from entry speed to 120% of
  // average flight speed. Integrate that push when budgeting leap distance.
  const airSpeed = (distance - .7 * entrySpeed * plantTime) / (Rising.duration[0] + .36 * plantTime);
  const boots = rigOf(f).feet.map(foot => foot.getWorldPosition(new Vector3()));
  const foot = (boots[1].x - boots[0].x) * direction.x + (boots[1].z - boots[0].z) * direction.y > 0 ? 1 : 0;
  if (!forward) LeapMemory.backLead[f] = 1 - foot; // Direction of travel is behind the fighter.
  const contact = boots[foot];
  const ahead = (contact.x - at.x) * direction.x + (contact.z - at.z) * direction.y;
  const placement = speed * plantTime * .44 - ahead;
  contact.x += direction.x * placement;
  contact.z += direction.y * placement;
  pistolHurry(f);
  Leaping.add(f, { kind: forward ? "forward" : "back", plantTime, approachRatio: entrySpeed / airSpeed, foot, contact,
    travel: direction.multiplyScalar(airSpeed) });
  beginArc(Leaping.arc, f, rise, feathered);
  LeapMemory.slamUntil[f] = LeapMemory.forwardLanding[f] = LeapMemory.backLanding[f] = -Infinity;
  Gait.evadePose.on[f] = 0;
  Gait.special.set(f, undefined);
  releaseTurnPlant(f);
  Runner.invincibleUntil[f] = now + jumpInvincibilitySeconds;
}

// The arc they are on, or the last one there was.
export const lastArc = (f: Entity) => Leaping.has(f) ? Leaping.arc : LeapMemory.arc;

// ---- Aim
export function setStrikeHeading(f: Entity, toward: number) {
  const arc = armArc(Gait.special.of(f));
  const offset = arc ? clamp(turnTo(Sword.spinStart[f], toward), -arc.aim, arc.aim) : 0;
  Gait.armAim[f] = -offset; // Local blade +X is negative world yaw.
  Sword.aim[f] = arc ? Sword.spinStart[f] + offset : toward;
}
export function withinArmReach(f: Entity, point: Vector3) {
  const arc = armArc(Gait.special.of(f));
  return !arc || Math.abs(turnTo(Sword.spinStart[f], heading(point.x - Position.x[f], point.z - Position.z[f]))) <= arc.reach;
}
export function startRedirect(f: Entity, toward: number, heldTurn = 0) {
  const rig = rigOf(f);
  const loadedSide = Math.abs(Sword.turn.bodyRate[f]) > 1.4 ? Math.sign(Sword.turn.bodyRate[f]) : Sword.side[f];
  const turn = heldTurn || strikeTurn(Facing.yaw[f], toward, loadedSide, Runner.velocity.at(f).length());
  rig.bladeHeel.updateWorldMatrix(true, false);
  if (!Redirecting.has(f)) {
    Redirecting.add(f);
    beginRedirect(Redirecting, f, rig.bladeHeel.matrixWorld, Sword.turn.velocity.at(f), Sword.turn.bodyRate[f], Gait.spin[f], -Sword.side[f]);
  }
  if (turn) {
    turnRedirect(Redirecting, f, Facing.yaw[f], turn, !!heldTurn);
    beginPivot(Footwork.steps, f, rig.root, rig.feet, turn);
  } else aimRedirect(Redirecting, f, toward, Sword.side[f]);
  setStrikeHeading(f, toward);
  Sword.spinTravel[f] = 0;
}
export function weighUp(f: Entity, toward: number, pressed = true, facing = Wheeling.inputFacing[f]) {
  const { situation, high, crowded } = readMoment(f, facing, toward);
  Wheeling.situation.set(f, situation);
  Wheeling.high[f] = Number(high);
  if (pressed) Wheeling.spins[f] = Number(crowded);
}
// This strike is under way.
export function committed(f: Entity) {
  const { steps } = Footwork, toward = Wheeling.inputHeading[f];
  Wheeling.haste[f] = wheelFending(Wheeling, f) ? hasteFor(f, toward) : wheelParting(Wheeling, f) ? turnHaste(Wheeling, f) : 1;
  steps.turns[f] = Number(wheelParting(Wheeling, f));
  steps.dives[f] = Number(wheelOverhead(Wheeling, f));
  steps.thrust[f] = Number(wheelThrusting(Wheeling, f));
  if (wheelFlowing(Wheeling, f)) setOut(f);
  else if (steps.thrust[f]) steps.lunge[f] = lungeNeeded(f, toward);
  else if (steps.dives[f]) steps.lunge[f] = diveNeeded(f, toward);
  else if (wheelPommel(Wheeling, f)) steps.lunge[f] = pushNeeded(f, toward);
  else if (wheelDriving(Wheeling, f)) steps.lunge[f] = stepNeeded(f, toward);
}
function redirectStrike(f: Entity, toward: number | undefined) {
  const redirect = Redirecting.has(f), swing = swingOf(f);
  if (!Footwork.active[f] || swing < 0 || isUnwinding(f) || Leaping.has(f) || Gait.special.of(f) || isOffBalance(f) || toward === undefined) return false;
  beginAim(Sword.stroke, f, toward);
  if (Wheeling.has(f)) {
    weighUp(f, toward);
    linkWheel(Wheeling, f, toward);
    setStrikeHeading(f, toward);
    return true;
  }
  // A repeated press at the same target asks for one backhand out of the
  // catch. Another press replaces that intention, even while braking.
  Swinging.returnOnCatch[f] = Number(!(redirect && redirectAwaitsCatch(Redirecting, f)) && Math.abs(turnTo(Sword.aim[f], toward)) < .09);
  if (!Swinging.returnOnCatch[f]) {
    const continuing = redirect && redirectTurnsBody(Redirecting, f) && Math.abs(turnTo(Sword.aim[f], toward)) < .55 && guideRedirect(Redirecting, f, toward);
    if (continuing || (!redirect && swing < spinLock)) setStrikeHeading(f, toward);
    else startRedirect(f, toward);
  }
  return true;
}
export function refineAim(f: Entity, toward: number) {
  const redirect = Redirecting.has(f), swing = swingOf(f);
  if (swing < 0 || isUnwinding(f) || Whirling.has(f) || actsAlone(f)) return;
  if (Gait.special.of(f)) {
    if (swing < spinLock) setStrikeHeading(f, toward);
    return;
  }
  if (!Footwork.active[f] || isOffBalance(f) || Leaping.has(f)) return;
  const steered = steerAim(Sword.stroke, f, toward);
  if (Wheeling.has(f)) {
    // The wheel follows the actual drag through the whole pass. StrokeAim
    // retains the one-turn limit for a single held gesture.
    const bearing = aimBodyHeading(Sword.stroke, f);
    steerWheel(Wheeling, f, turnTo(Sword.aim[f], bearing));
    setStrikeHeading(f, bearing);
    return;
  }
  if (!Sword.spinTravel[f] && !aimTurning(Sword.stroke, f) && swing < slashArc.end) {
    const raw = aimBodyHeading(Sword.stroke, f), offset = turnTo(Facing.yaw[f], raw);
    if (Math.abs(offset) > .68 && offset * aimSweepDirection(Sword.stroke, f) > 0 && takeAimTurn(Sword.stroke, f)) {
      Swinging.returnOnCatch[f] = 0;
      startRedirect(f, raw, offset);
      return;
    }
  }
  if (aimTurning(Sword.stroke, f) && redirect && redirectTurnsBody(Redirecting, f)) {
    if (guideRedirect(Redirecting, f, aimBodyHeading(Sword.stroke, f))) setStrikeHeading(f, aimBodyHeading(Sword.stroke, f));
  } else if (redirect ? steerRedirect(Redirecting, f, steered) : swing < slashDriveStart) {
    if (Sword.spinTravel[f]) Sword.spinTravel[f] += turnTo(Sword.aim[f], steered);
    setStrikeHeading(f, steered);
  }
}

// ---- Strokes
export function updateAttackTiming(f: Entity) {
  const entry = Sword.entry.at(f), speed = entry.length();
  const alignment = speed ? (-Math.sin(Sword.aim[f]) * entry.x - Math.cos(Sword.aim[f]) * entry.y) / speed : 0;
  const next = swingTiming(Math.min(1, speed / sprintSpeed), alignment);
  // Refining aim preserves the amount of windup already animated.
  Sword.time[f] *= next.windup / Sword.windup[f];
  putRow(Sword, f, next);
  Gait.carry[f] = next.carry;
  Gait.brace[f] = next.brace;
}
export function beginBladePass(f: Entity) {
  Sword.strike[f] = nextStrike();
  Sword.struck.clear(f);
  Sword.spent[f] = 0;
  Sword.jostled.clear(f);
  Sword.headsHit.clear(f);
  Sword.bossHit[f] = 0;
  Sword.trees.clear(f);
}
// The nearest thing worth swinging at when the player gave no direction.
function nearestTarget(f: Entity) {
  const at = Position.at(f), inReach = (p: Vector3) => withinArmReach(f, p);
  let best = 3.6 + (rigOf(f).bladeTip.position.y - greatsword.tip), toward = Facing.yaw[f];
  const target = bossAimPoint(at, best, inReach);
  if (target) {
    best = at.distanceTo(target);
    toward = heading(target.x - at.x, target.z - at.z);
  }
  for (const e of living.enemies) {
    const p = Position.at(e), distance = p.distanceTo(at);
    if (distance < best && inReach(p)) {
      best = distance;
      toward = heading(p.x - at.x, p.z - at.z);
    }
  }
  return toward;
}
export function strike(f: Entity, toward?: number): boolean {
  if (!canAct(f) || Whirling.has(f) || isOffBalance(f)) return false;
  if (swingWaits(f)) {
    putRow(Drawing.swing, f, { heading: toward });
    return true;
  }
  if (pistolAiming(f)) return false;
  pistolHurry(f);
  if (swingOf(f) >= 0) return redirectStrike(f, toward);
  if (BombCast.has(f)) {
    if (Leaping.has(f) || !BombCast.released[f]) return false;
    clearBombCast(f);
  }
  const velocity = Runner.velocity.at(f), flying = Leaping.has(f);
  // A dodge can cancel the previous swing between physics steps.
  finishWounds(f, 0, true);
  cancelPickup(f);
  Sword.spinStart[f] = Facing.yaw[f];
  Redirecting.remove(f);
  Wheeling.remove(f);
  Footwork.active[f] = 0;
  Gait.special.set(f, flying ? Leaping.kind.of(f) === "back" ? "backSlam" : "slam" : now <= LeapMemory.slamUntil[f] ? "slam" : undefined);
  LeapMemory.slamUntil[f] = -Infinity;
  const aim = toward ?? nearestTarget(f);
  setStrikeHeading(f, aim);
  beginAim(Sword.stroke, f, aim);
  fx.attacked(f);
  const airtime = flying ? Math.max(0, Leaping.plantTime[f] - Leaping.elapsed[f]) + arcRemaining(Leaping.arc, f) : 0;
  if (throwsBombs(f)) {
    startBombCast(f, clamp(airtime * .55, .035, .19), Sword.aim[f]);
    Gait.special.set(f, undefined);
    return true;
  }
  Sword.spinTravel[f] = 0;
  Sword.entry.at(f).copy(velocity);
  Sword.time[f] = 0;
  updateAttackTiming(f);
  Swinging.add(f, { rebound: Gait.special.of(f) === "slam" && !flying });
  Sword.slamImpact[f] = 0;
  if (Gait.special.of(f)) {
    const back = Gait.special.of(f) === "backSlam";
    Sword.carry[f] = 1;
    Sword.brace[f] = 0;
    Sword.damage[f] = slamDamage(lastArc(f), f);
    Sword.windup[f] = Math.max(back ? .28 : .22, airtime - slamCutLead[back ? "backSlam" : "slam"]);
    Sword.cut[f] = back ? .16 : .22;
    Sword.follow[f] = .50;
    Gait.carry[f] = 1;
    Gait.brace[f] = 0;
  } else {
    if (!Gait.limited[f]) { Sword.turn.velocity.at(f).set(0, 0); Sword.turn.bodyRate[f] = 0; }
    beginSteps(Footwork.steps, f, rigOf(f).feet, Gait.phase[f], Sword.entry.at(f).length(), Sword.side[f]);
    Footwork.active[f] = 1;
    // Keep the old orbit only in the dedicated footwork comparison.
    if (Study.wheel[arena]) {
      Wheeling.add(f);
      weighUp(f, Sword.aim[f], true, Sword.spinStart[f]);
      setCourse(Wheeling, f, heading(Runner.velocity.x[f], Runner.velocity.y[f]));
      beginWheel(Wheeling, f, Sword.spinStart[f], Sword.aim[f], Sword.side[f], Study.rearStep[arena] === 1);
      committed(f);
    }
  }
  fx.windup(f);
  beginBladePass(f);
  return true;
}

// A move that follows from another one, without the player.
export function startMove(f: Entity, toward: number, act: FlowMove) {
  // The sword is still where the cut ended that this one repeats.
  if (goesOn(act)) Sword.side[f] *= -1;
  Sword.spinStart[f] = Facing.yaw[f];
  Redirecting.remove(f);
  Gait.special.set(f, undefined);
  Sword.aim[f] = toward;
  Sword.spinTravel[f] = Sword.time[f] = Sword.slamImpact[f] = 0;
  Sword.entry.at(f).copy(Runner.velocity.at(f));
  updateAttackTiming(f);
  Swinging.add(f);
  if (!Gait.limited[f]) { Sword.turn.velocity.at(f).set(0, 0); Sword.turn.bodyRate[f] = 0; }
  beginSteps(Footwork.steps, f, rigOf(f).feet, Gait.phase[f], Sword.entry.at(f).length(), Sword.side[f]);
  Footwork.active[f] = 1;
  Wheeling.add(f);
  beginWheel(Wheeling, f, Facing.yaw[f], toward, Sword.side[f], true, act);
  committed(f);
  beginBladePass(f);
}

// ---- The gale gloves
function whirl(f: Entity, way: number) {
  if (!canAct(f) || Held.has(f) || Whirling.has(f) || !Gloves.has(f) || glovesRemaining(Gloves, f, now) > 0 || pistolAiming(f) || pistolRecovering(f) || Leaping.has(f) || Gait.special.of(f) || BombCast.has(f) ||
    isOffBalance(f) || GiftWalk.has(f)) return;
  Whirling.add(f);
  beginWhirl(Whirling, f, Gloves.entry, Math.sign(way) || 1, rigOf(f).root, Rage.has(f) ? rageAttackRate(Rage, f, now) : 1);
  pistolCancel(f);
  if (swingOf(f) < 0) Sword.lunge.at(f).set(0, 0);
  finishWounds(f, 0, true);
  setSwing(f, -1);
  Sword.side[f] = Whirling.flank[f];
  Sword.spinTravel[f] = 0;
  putRow(Sword, f, swingTiming(0, 0));
  Gait.carry[f] = Gait.brace[f] = 0;
  beginBladePass(f);
  fx.swing(f, false, .82, -Whirling.direction[f]);
}
export function stopWhirl(f: Entity, dizzy: boolean) {
  if (!Whirling.has(f)) return;
  const velocity = Runner.velocity.at(f), way = Whirling.direction[f], rig = rigOf(f);
  Whirling.remove(f);
  Gloves.readyAt[f] = now + whirlwindCooldown;
  setWhirlwindBlade(rig, 0);
  if (!dizzy || TripSteps.has(f) || HeavySteps.has(f)) return;
  direction.set(way * Math.cos(Facing.yaw[f]), -way * Math.sin(Facing.yaw[f])).addScaledVector(velocity, .33).normalize();
  const { foot, support } = catchFoot(f, direction);
  DizzyWalk.add(f, { drift: .55 + .065 * velocity.length() });
  plantSteps(DizzyWalk, f, rig.feet, foot, dizzyContacts, t => dizzyDistance(DizzyWalk, f, t), alongLine(rig.root, direction));
  Staggered.add(f, { direction, foot, support, strength: .74, duration: .8 });
  velocity.multiplyScalar(.28);
}
