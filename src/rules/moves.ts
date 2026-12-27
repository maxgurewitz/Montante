import { MathUtils, Vector2, Vector3 } from "three";
import { greatsword } from "../greatsword";
import { featherJump, LeapArc, normalLeapCeiling } from "../leapArc";
import { armArc, cutEnd, cutStart, slashArc, slashDriveStart, sprintSpeed, swingTiming } from "../motion";
import { strikeTurn, SwingRedirect } from "../swingRedirect";
import { WheelingStroke } from "../wheelingStroke";
import { DizzySteps, Whirlwind, whirlwindCooldown } from "../whirlwind";
import { clearBombCast, pistolAiming, pistolCancel, pistolHold, pistolLift, pistolPress, pistolRecovering, startBombCast } from "./arsenal";
import { livingCentipede } from "./centipede";
import { livingChimera } from "./chimera";
import { fx } from "./effects";
import { finishWounds } from "./enemies";
import { nextStrike, type Fighter } from "./fighter";
import { catchFoot, heading, releaseTurnPlant, turnTo } from "./footing";
import { cancelPickup, waitingForLift, walkToGift } from "./gifts";
import type { Act } from "./input";
import { arena, DizzyWalk, Leaping, living, place, Redirecting, Run, Staggered, Study, Swinging, Wheeling, Whirling } from "./schema";
import { now } from "./time";

const { clamp } = MathUtils;
export const spinLock = .12;
export const slamCutLead = { slam: .15, backSlam: .12 };
export const jumpInvincibilitySeconds = .5;

export function perform(f: Fighter, act: Act) {
  switch (act.k) {
    case "strike": f.sword.owned = strike(f, act.heading); return;
    case "aim": if (f.sword.owned) refineAim(f, act.heading); return;
    case "leap": leap(f); return;
    case "whirl": whirl(f, act.way); return;
    case "sustain": f.whirl?.sustain(); return;
    case "press":
      if (f.has("wheellock") && canAct(f) && !f.leap && !f.giftWalk && !f.offBalance && !f.whirl) pistolPress(f);
      return;
    case "hold": if (!f.whirl) pistolHold(f, act.x, act.y, act.heading); return;
    case "lift":
      if (act.fired) pistolLift(f, true);
      else if (!pistolRecovering(f)) pistolCancel(f);
      f.whirl?.release();
      f.sword.owned = false;
      return;
    case "take": walkToGift(f, act.gift); return;
  }
}

// A grounded slab has to clear the dirt before a dodge or movement cancel.
export const recoveryExitPhase = (f: Fighter) => f.special ? cutEnd + (1 - cutEnd) * .70 : cutEnd;
export function canAct(f: Fighter) {
  const { stage } = Run.of(arena);
  return (stage === "playing" || stage === "waiting") && !Study.of(arena).frozen && !waitingForLift(f) && !pistolRecovering(f);
}

const direction = new Vector2();
export function leap(f: Fighter) {
  if (!canAct(f)) return;
  pistolCancel(f);
  if (f.knocked) { f.knocked.requestRoll(now); return; }
  if (f.whirl || f.offBalance) return;
  const { gait, velocity, memory, run, at } = f, flying = f.leap;
  if (flying) {
    if (f.swing < 0 && (!f.bombCast || f.bombCast.released) && flying.arc.boost()) {
      run.invincibleUntil = now + jumpInvincibilitySeconds;
      clearBombCast(f);
      if (flying.kind === "back") {
        const speed = flying.travel.length();
        flying.travel.set(-Math.sin(f.yaw) * speed, -Math.cos(f.yaw) * speed);
        flying.kind = "forward";
        flying.backPoseAtKick = gait.evadePose;
        if (f.trip) f.steady();
      }
      fx.featherBeat(f.id);
    }
    return;
  }
  const { swing } = f, windingUp = swing >= 0 && swing < cutStart && !f.special;
  if (now < memory.next || (swing >= 0 && !windingUp && swing < recoveryExitPhase(f))) return;
  if (swing >= 0) {
    if (f.redirect) f.sword.side = f.redirect.guardAt(f.yaw);
    else if (!windingUp) f.sword.side *= -1;
    f.swing = -1;
    f.sword.spinTravel = 0;
  }
  clearBombCast(f);
  if (f.trip) f.steady();
  cancelPickup(f);
  const speed = velocity.length(), forward = speed >= sprintSpeed * .12;
  const feathered = f.has("feather-cloak");
  const baseHeight = forward ? .83 + (normalLeapCeiling - .83) * Math.min(1, speed / sprintSpeed) : .94;
  // Ballistic flight with the same strong downward acceleration for both jumps.
  const arc = new LeapArc(baseHeight * (feathered ? featherJump.heightMultiplier : 1), feathered);
  const distance = (forward ? 1.04 * speed : 3.2) * (feathered ? 1.40 : 1);
  if (forward) direction.copy(velocity).normalize();
  else direction.set(Math.sin(f.yaw), Math.cos(f.yaw));
  // Run through the last contact. Split the existing range between the board
  // stride and the airborne arc so takeoff speed scales with the approach.
  const plantTime = forward ? .14 : .1, entrySpeed = forward ? speed : 1;
  // The last 60% of ground contact ramps from entry speed to 120% of
  // average flight speed. Integrate that push when budgeting leap distance.
  const airSpeed = (distance - .7 * entrySpeed * plantTime) / (arc.duration + .36 * plantTime);
  const boots = f.boots.map(foot => foot.getWorldPosition(new Vector3()));
  const foot = (boots[1].x - boots[0].x) * direction.x + (boots[1].z - boots[0].z) * direction.y > 0 ? 1 : 0;
  if (!forward) memory.backLead = 1 - foot; // Direction of travel is behind the fighter.
  const contact = boots[foot];
  const ahead = (contact.x - at.x) * direction.x + (contact.z - at.z) * direction.y;
  const placement = speed * plantTime * .44 - ahead;
  contact.x += direction.x * placement;
  contact.z += direction.y * placement;
  Leaping.add(f.id, { kind: forward ? "forward" : "back", plantTime, approachRatio: entrySpeed / airSpeed, foot, contact, arc,
    travel: direction.multiplyScalar(airSpeed) });
  memory.slamUntil = memory.forwardLanding = memory.backLanding = -Infinity;
  gait.evadePose = undefined;
  gait.special = undefined;
  releaseTurnPlant(f);
  run.invincibleUntil = now + jumpInvincibilitySeconds;
}

export const lastArc = (f: Fighter) => f.leap?.arc ?? f.memory.arc;

// ---- Aim
export function setStrikeHeading(f: Fighter, toward: number) {
  const { sword } = f, arc = armArc(f.special);
  const offset = arc ? clamp(turnTo(sword.spinStart, toward), -arc.aim, arc.aim) : 0;
  f.gait.armAim = -offset; // Local blade +X is negative world yaw.
  sword.aim = arc ? sword.spinStart + offset : toward;
}
export function withinArmReach(f: Fighter, point: Vector3) {
  const arc = armArc(f.special);
  return !arc || Math.abs(turnTo(f.sword.spinStart, heading(point.x - f.at.x, point.z - f.at.z))) <= arc.reach;
}
export function startRedirect(f: Fighter, toward: number, heldTurn = 0) {
  const { sword, rig, gait } = f, { turn: blade } = sword;
  const loadedSide = Math.abs(blade.bodyRate) > 1.4 ? Math.sign(blade.bodyRate) : sword.side;
  const turn = heldTurn || strikeTurn(f.yaw, toward, loadedSide, f.velocity.length());
  rig.bladeHeel.updateWorldMatrix(true, false);
  const redirect = f.redirect ?? Redirecting.add(f.id,
    new SwingRedirect(rig.bladeHeel.matrixWorld, blade.velocity, blade.bodyRate, gait.spin, -sword.side));
  if (turn) {
    redirect.turnWithBody(f.yaw, turn, !!heldTurn);
    f.footwork.steps.beginPivot(rig.root, f.boots, turn);
  } else redirect.aim(toward, sword.side);
  setStrikeHeading(f, toward);
  sword.spinTravel = 0;
}
function redirectStrike(f: Fighter, toward: number | undefined) {
  const { sword, stroke, redirect, wheel, swing } = f;
  if (!f.gait.slash || !stroke || stroke.unwinding || f.leap || f.special || f.offBalance || toward === undefined) return false;
  sword.stroke.begin(toward);
  if (wheel) {
    wheel.link(toward);
    setStrikeHeading(f, toward);
    return true;
  }
  // A repeated press at the same target asks for one backhand out of the
  // catch. Another press replaces that intention, even while braking.
  stroke.returnOnCatch = !redirect?.awaitingCatch && Math.abs(turnTo(sword.aim, toward)) < .09;
  if (!stroke.returnOnCatch) {
    const continuing = redirect?.bodyTurn && Math.abs(turnTo(sword.aim, toward)) < .55 && redirect.guideTurn(toward);
    if (continuing || (!redirect && swing < spinLock)) setStrikeHeading(f, toward);
    else startRedirect(f, toward);
  }
  return true;
}
export function refineAim(f: Fighter, toward: number) {
  const { sword, stroke, redirect, wheel, swing } = f;
  if (!stroke || stroke.unwinding || f.whirl || Study.of(arena).frozen) return;
  if (f.special) {
    if (swing < spinLock) setStrikeHeading(f, toward);
    return;
  }
  if (!f.gait.slash || f.offBalance || f.leap) return;
  const aim = sword.stroke, steered = aim.steer(toward);
  if (wheel) {
    // The wheel follows the actual drag through the whole pass. StrokeAim
    // retains the one-turn limit for a single held gesture.
    const bearing = aim.bodyHeading;
    wheel.steer(turnTo(sword.aim, bearing));
    setStrikeHeading(f, bearing);
    return;
  }
  if (!sword.spinTravel && !aim.turning && swing < slashArc.end) {
    const raw = aim.bodyHeading, offset = turnTo(f.yaw, raw);
    if (Math.abs(offset) > .68 && offset * aim.sweepDirection > 0 && aim.takeTurn()) {
      stroke.returnOnCatch = false;
      startRedirect(f, raw, offset);
      return;
    }
  }
  if (aim.turning && redirect?.bodyTurn) {
    if (redirect.guideTurn(aim.bodyHeading)) setStrikeHeading(f, aim.bodyHeading);
  } else if (redirect ? redirect.steer(steered) : swing < slashDriveStart) {
    if (sword.spinTravel) sword.spinTravel += turnTo(sword.aim, steered);
    setStrikeHeading(f, steered);
  }
}

// ---- Strokes
export function updateAttackTiming(f: Fighter) {
  const { sword, gait } = f, { entry } = sword, speed = entry.length();
  const alignment = speed ? (-Math.sin(sword.aim) * entry.x - Math.cos(sword.aim) * entry.y) / speed : 0;
  const next = swingTiming(Math.min(1, speed / sprintSpeed), alignment);
  // Refining aim preserves the amount of windup already animated.
  sword.time *= next.windup / sword.windup;
  Object.assign(sword, next);
  gait.carry = next.carry;
  gait.brace = next.brace;
}
export function beginBladePass(f: Fighter) {
  const { sword } = f;
  sword.strike = nextStrike();
  sword.struck.clear();
  sword.jostled.clear();
  sword.headsHit.clear();
  sword.bossHit = false;
  sword.trees.clear();
}
// The nearest thing worth swinging at when the player gave no direction.
function nearestTarget(f: Fighter) {
  const { at } = f, inReach = (p: Vector3) => withinArmReach(f, p);
  let best = 3.6 + (f.rig.bladeTip.position.y - greatsword.tip), toward = f.yaw;
  const target = (livingChimera() ?? livingCentipede())?.aimPoint(at, best, inReach);
  if (target) {
    best = at.distanceTo(target);
    toward = heading(target.x - at.x, target.z - at.z);
  }
  for (const e of living.enemies) {
    const p = place(e), distance = p.distanceTo(at);
    if (distance < best && inReach(p)) {
      best = distance;
      toward = heading(p.x - at.x, p.z - at.z);
    }
  }
  return toward;
}
export function strike(f: Fighter, toward?: number): boolean {
  if (!canAct(f) || f.whirl || f.offBalance || pistolAiming(f)) return false;
  if (f.swing >= 0) return redirectStrike(f, toward);
  if (f.bombCast) {
    if (f.leap || !f.bombCast.released) return false;
    clearBombCast(f);
  }
  const { sword, gait, memory, velocity, footwork } = f, flying = f.leap;
  // A dodge can cancel the previous swing between physics steps.
  finishWounds(f.id, 0, true);
  cancelPickup(f);
  sword.spinStart = f.yaw;
  Redirecting.remove(f.id);
  Wheeling.remove(f.id);
  footwork.active = false;
  gait.special = flying ? flying.kind === "back" ? "backSlam" : "slam" : now <= memory.slamUntil ? "slam" : undefined;
  memory.slamUntil = -Infinity;
  const aim = toward ?? nearestTarget(f);
  setStrikeHeading(f, aim);
  sword.stroke.begin(aim);
  fx.attacked(f.id);
  const airtime = flying ? Math.max(0, flying.plantTime - flying.elapsed) + flying.arc.remaining() : 0;
  if (gait.special === "backSlam" && flying && f.belt && now >= f.belt.readyAt) {
    startBombCast(f, clamp(airtime * .55, .035, .19), sword.aim);
    gait.special = undefined;
    return true;
  }
  sword.spinTravel = 0;
  sword.entry.copy(velocity);
  sword.time = 0;
  updateAttackTiming(f);
  const stroke = Swinging.add(f.id);
  stroke.rebound = gait.special === "slam" && !flying;
  sword.slamImpact = false;
  if (gait.special) {
    const back = gait.special === "backSlam";
    sword.carry = 1;
    sword.brace = 0;
    sword.damage = lastArc(f).slamDamage;
    sword.windup = Math.max(back ? .28 : .22, airtime - slamCutLead[gait.special]);
    sword.cut = back ? .16 : .22;
    sword.follow = .50;
    gait.carry = 1;
    gait.brace = 0;
  } else {
    if (!f.limited) { sword.turn.velocity.set(0, 0); sword.turn.bodyRate = 0; }
    footwork.steps.begin(f.boots, gait.phase, sword.entry.length(), sword.side);
    footwork.active = true;
    const study = Study.of(arena);
    // Keep the old orbit only in the dedicated footwork comparison.
    if (study.wheel) Wheeling.add(f.id, new WheelingStroke(sword.spinStart, sword.aim, sword.side, study.rearStep));
  }
  fx.windup(f.id);
  beginBladePass(f);
  return true;
}

// ---- The gale gloves
function whirl(f: Fighter, way: number) {
  const { sword, gait, gloves } = f;
  if (!canAct(f) || f.whirl || !gloves || gloves.remaining(now) > 0 || pistolAiming(f) || f.leap || f.special || f.bombCast ||
    f.offBalance || f.giftWalk) return;
  const spin = Whirling.add(f.id, new Whirlwind(gloves.entry, Math.sign(way) || 1, f.rig.root, f.rage?.attackRate(now)));
  pistolCancel(f);
  if (f.swing < 0) sword.lunge.set(0, 0);
  finishWounds(f.id, 0, true);
  f.swing = -1;
  sword.side = spin.flank;
  sword.spinTravel = 0;
  Object.assign(sword, swingTiming(0, 0));
  gait.carry = gait.brace = 0;
  beginBladePass(f);
  fx.swing(f.id, false, .82, -spin.direction);
}
export function stopWhirl(f: Fighter, dizzy: boolean) {
  const { whirl: spin, gloves, velocity } = f;
  if (!spin) return;
  Whirling.remove(f.id);
  gloves!.readyAt = now + whirlwindCooldown;
  f.rig.setWhirlwindBlade(0);
  if (!dizzy || f.trip || f.heavy) return;
  const way = spin.direction;
  direction.set(way * Math.cos(f.yaw), -way * Math.sin(f.yaw)).addScaledVector(velocity, .33).normalize();
  const steps = DizzyWalk.add(f.id, new DizzySteps(.55 + .065 * velocity.length()));
  const { foot, support } = catchFoot(f, direction);
  steps.plant(f.rig.root, direction, foot);
  Staggered.add(f.id, { direction, foot, support, strength: .74, duration: .8 });
  velocity.multiplyScalar(.28);
}
