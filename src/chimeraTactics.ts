import { MathUtils, Vector3 } from "three";
import { type Columns, maybeName, num, optional, putRow, sign, tiny, vec3, name } from "./rules/columns";

const { clamp, smootherstep } = MathUtils;
const up = new Vector3(0, 1, 0);
const signedAngle = (a: number) => Math.atan2(Math.sin(a), Math.cos(a));
export type SwordPosture = "idle" | "windup" | "cut" | "recovery";

// A single ballistic bound. Distance and yaw are committed at the crouch.
// Horizontal velocity ramps up on the ground and bleeds off on touchdown.
export const leapKinds = ["retreat", "sidestep", "turnaround"] as const;
export type LeapKind = typeof leapKinds[number];
const push = .12, brake = .15;

export const chimeraLeap = {
  kind: name(...leapKinds), start: vec3(), end: vec3(), yaw: num(), landingYaw: num(),
};
export type ChimeraLeap = Columns<typeof chimeraLeap>;

export function beginBound(leap: ChimeraLeap, e: number, kind: LeapKind, start: Vector3, end: Vector3, yaw: number, landingYaw: number) {
  leap.kind.set(e, kind);
  leap.start.at(e).copy(start);
  leap.end.at(e).copy(end);
  leap.yaw[e] = yaw;
  leap.landingYaw[e] = landingYaw;
}

// The rest of the bound follows from where it begins and ends.
export function boundGather(leap: ChimeraLeap, e: number) { return leap.kind.of(e) === "sidestep" ? .23 : .32; }
export function boundTakeoff(leap: ChimeraLeap, e: number) { return boundGather(leap, e) + push; }
export function boundFlight(leap: ChimeraLeap, e: number) {
  const distance = leap.start.at(e).distanceTo(leap.end.at(e));
  return leap.kind.of(e) === "sidestep" ? .39 + .018 * distance
    : (leap.kind.of(e) === "turnaround" ? .55 : .43) + Math.min(distance, 7) * .024;
}
export function boundTouchdown(leap: ChimeraLeap, e: number) { return boundTakeoff(leap, e) + boundFlight(leap, e); }
export function boundFinish(leap: ChimeraLeap, e: number) { return boundTouchdown(leap, e) + (leap.kind.of(e) === "sidestep" ? .34 : .46); }
export function boundSpeed(leap: ChimeraLeap, e: number) { return leap.start.at(e).distanceTo(leap.end.at(e)) / (.5 * push + boundFlight(leap, e) + .5 * brake); }
export function boundDirection(leap: ChimeraLeap, e: number) { return leap.end.at(e).clone().sub(leap.start.at(e)).normalize(); }
export function boundTravelYaw(leap: ChimeraLeap, e: number) { const { x, z } = boundDirection(leap, e); return Math.atan2(-x, -z); }
export function boundLocalTravel(leap: ChimeraLeap, e: number) { return boundDirection(leap, e).applyAxisAngle(up, -leap.yaw[e]); }
export function boundLandingTravel(leap: ChimeraLeap, e: number) {
  return leap.kind.of(e) === "turnaround" ? boundDirection(leap, e).applyAxisAngle(up, -leap.landingYaw[e]) : boundLocalTravel(leap, e);
}
export function boundApex(leap: ChimeraLeap, e: number) { return 29 * boundFlight(leap, e) ** 2 / 8; }
export function boundYawChange(leap: ChimeraLeap, e: number) {
  const turn = signedAngle(leap.landingYaw[e] - leap.yaw[e]);
  return leap.kind.of(e) === "turnaround" ? turn : clamp(turn, -.94, .94);
}

export function boundDistance(leap: ChimeraLeap, e: number, t: number) {
  const pushing = clamp(t - boundGather(leap, e), 0, push);
  const flight = clamp(t - boundTakeoff(leap, e), 0, boundFlight(leap, e));
  const braking = clamp(t - boundTouchdown(leap, e), 0, brake);
  return boundSpeed(leap, e) * (.5 * pushing * pushing / push + flight + braking * (1 - .5 * braking / brake));
}

export function boundFacing(leap: ChimeraLeap, e: number, t: number) {
  if (leap.kind.of(e) === "turnaround") {
    const pivot = .10*smootherstep(t,.08,boundTakeoff(leap, e)) + .90*smootherstep(t,boundTakeoff(leap, e)-.07,boundTouchdown(leap, e));
    return leap.yaw[e] + boundYawChange(leap, e)*pivot;
  }
  return leap.yaw[e] + boundYawChange(leap, e) * smootherstep(t, .10, boundTouchdown(leap, e) + .08);
}

export function poseBound(leap: ChimeraLeap, e: number, t: number) {
  const u = clamp((t - boundTakeoff(leap, e)) / boundFlight(leap, e), 0, 1);
  const arc = 4 * u * (1 - u);
  const gather = smootherstep(t, 0, boundGather(leap, e)) * (1 - smootherstep(t, boundGather(leap, e), boundTakeoff(leap, e) + .04));
  const catchWeight = smootherstep(t, boundTouchdown(leap, e) - .07, boundTouchdown(leap, e) + .09)
    * (1 - smootherstep(t, boundTouchdown(leap, e) + .11, boundFinish(leap, e)));
  return { u, arc, height: boundApex(leap, e) * arc, gather, catchWeight };
}


// What it remembers of the fight so far, and of how the player moves.
const change = new Vector3();
export const chimeraTactics = {
  previous: optional({ at: vec3() }), velocity: vec3(), recentBlows: num(), missed: num(), threatTime: num(), rearTime: num(), cooldown: num(),
  lastSide: sign(0), lastLeap: maybeName(...leapKinds), closingSpeed: num(), chargeCooldown: num(), consecutiveBites: tiny(),
  circlingSpeed: num(),
};
export type ChimeraTactics = Columns<typeof chimeraTactics>;

export function needsTurnaround(tactics: ChimeraTactics, e: number) { return tactics.rearTime[e] >= .24 && (tactics.lastLeap.of(e) !== "turnaround" || tactics.cooldown[e] <= 0); }
export function seeksClaws(tactics: ChimeraTactics, e: number) { return tactics.consecutiveBites[e] >= 2; }
export function noteRelease(tactics: ChimeraTactics, e: number, lionBite: boolean) {
  tactics.consecutiveBites[e] = lionBite ? Math.min(2, tactics.consecutiveBites[e] + 1) : 0;
}
export function chargeReady(tactics: ChimeraTactics, e: number) { return tactics.chargeCooldown[e] <= 0; }
export function noteCharge(tactics: ChimeraTactics, e: number) { tactics.chargeCooldown[e] = 10.5; }

export function observePrey(tactics: ChimeraTactics, e: number, dt: number, player: Vector3, boss: Vector3, posture: SwordPosture, exposedRear: boolean, playerYaw?: number) {
  if (dt <= 0) return;
  tactics.rearTime[e] = exposedRear ? tactics.rearTime[e] + dt : 0;
  if (tactics.previous.on[e]) {
    change.subVectors(player, tactics.previous.at.at(e)).setY(0);
    // Fixture resets and teleports are discontinuities, not sprint velocity.
    if (change.length() > Math.max(.9, 26 * dt)) tactics.velocity.at(e).set(0, 0, 0);
    else tactics.velocity.at(e).lerp(change.multiplyScalar(1 / dt), -Math.expm1(-6 * dt));
    tactics.previous.at.at(e).copy(player);
  } else putRow(tactics.previous, e, { at: player });

  change.subVectors(boss, player).setY(0);
  const range = change.length();
  change.divideScalar(range || 1);
  tactics.closingSpeed[e] = tactics.velocity.at(e).dot(change);
  tactics.circlingSpeed[e] = Math.abs(change.x * tactics.velocity.z[e] - change.z * tactics.velocity.x[e]);
  const facingBoss = playerYaw === undefined || -Math.sin(playerYaw) * change.x - Math.cos(playerYaw) * change.z > .25;
  const threatening = (range < 4.9 && facingBoss && (posture === "windup" || posture === "cut"))
    || (range < 6.5 && tactics.closingSpeed[e] > 4.2);
  tactics.threatTime[e] = clamp(tactics.threatTime[e] + (threatening ? dt : -2 * dt), 0, .55);
  tactics.recentBlows[e] *= Math.exp(-dt / 3.8);
  tactics.missed[e] *= Math.exp(-dt / 4.2);
  tactics.cooldown[e] = Math.max(0, tactics.cooldown[e] - dt);
  tactics.chargeCooldown[e] = Math.max(0, tactics.chargeCooldown[e] - dt);
}

export function noteWound(tactics: ChimeraTactics, e: number) { tactics.recentBlows[e] = Math.min(3, tactics.recentBlows[e] + 1); }
export function noteFinish(tactics: ChimeraTactics, e: number, connected: boolean) { tactics.missed[e] = connected ? 0 : Math.min(2, tactics.missed[e] + 1); }

export function pursuitYaw(tactics: ChimeraTactics, e: number, dx: number, dz: number, range: number) {
  // Cut across a runner's arc while stalking. Any subsequent attack gets
  // its own shorter, locked prediction during its windup.
  const lookAhead = .34 * smootherstep(range, 3.8, 8) * smootherstep(tactics.circlingSpeed[e], 1.2, 4);
  const lead = Math.min(lookAhead, 1.8 / Math.max(1, tactics.velocity.at(e).length()));
  return Math.atan2(-dx - lead * tactics.velocity.x[e], -dz - lead * tactics.velocity.z[e]);
}

export function chooseBound(tactics: ChimeraTactics, e: number, range: number, facing: number, recovering: boolean, lion: boolean, serpent: boolean): LeapKind | undefined {
  if (tactics.rearTime[e] > 0) {
    if (needsTurnaround(tactics, e)) return "turnaround";
    return;
  }
  if (tactics.cooldown[e] > 0 || range > 7.4) return;
  // A hit string or a player tucked under the chest warrants making space.
  // Facing a sword in normal claw range is an opportunity to fight.
  if (range < 5.45 && tactics.recentBlows[e] > 1.30) {
    // If the attacker followed the previous retreat, go across their
    // approach on the next escape instead of jumping down the same lane.
    if (lion && facing > .38 && range > 2.2 &&
        (tactics.lastLeap.of(e) === "retreat" || tactics.closingSpeed[e] > 1.6)) return "sidestep";
    return "retreat";
  }
  if (range < 2.35 && tactics.threatTime[e] > .17) return "retreat";
  if (serpent && range < 5.2 && facing < .48) return;
  if (!lion && range < 4.6 && tactics.threatTime[e] > .25) return "retreat";
  if (facing < .25 || range < 2.35) return;
  const crossing = tactics.circlingSpeed[e] > 2.3 && range < 6.5;
  const rushing = tactics.closingSpeed[e] > 4.2 && tactics.threatTime[e] > .15 && range > 4.25;
  const counter = recovering && ((range < 6.6 && (tactics.threatTime[e] > .13 || tactics.missed[e] > .68))
    || (lion && seeksClaws(tactics, e) && range > 4.5));
  if (crossing || rushing || counter) return "sidestep";
}

export function predictPrey(tactics: ChimeraTactics, e: number, player: Vector3, seconds: number, limit: number) {
  return tactics.velocity.at(e).clone().multiplyScalar(seconds).clampLength(0, limit).add(player);
}

export function planBound(tactics: ChimeraTactics, leap: ChimeraLeap, e: number, kind: LeapKind, start: Vector3, yaw: number, player: Vector3, ram: boolean, lion: boolean, nextReach?: number) {
  const radial = start.clone().sub(player).setY(0);
  const distance = radial.length();
  if (distance < .01) radial.set(Math.sin(yaw), 0, Math.cos(yaw));
  else radial.divideScalar(distance);
  const forecast = predictPrey(tactics, e, player, .36, 1.45).setY(start.y);
  const tailOnly = !ram && !lion;
  const lateral = kind === "sidestep";
  const meleeRange = lion ? 5.8 : tailOnly ? 4.35 : 8.9;
  const strikingRange = nextReach ?? (tactics.recentBlows[e] > 1.30 ? meleeRange : distance);
  const range = lateral ? clamp(lion ? strikingRange : distance, 3.85, lion ? 6.15 : meleeRange) : meleeRange;

  // A sidestep cuts a chord around the player, maintaining striking range.
  // A retreat moves away along a narrow fan and makes room for a live head.
  const angles = lateral ? [-1, 1] : kind === "turnaround" ? [-.72, .72] : [0, -.42, .42];
  let bestScore = -Infinity;
  let bestEnd = start.clone(), bestYaw = yaw, bestSide = 0;
  for (const angle of angles) {
    let end: Vector3;
    if (lateral) {
      const arc = clamp(3.65 / Math.max(distance, 1), .48, .98);
      end = player.clone().setY(start.y).addScaledVector(radial.clone().applyAxisAngle(up, angle * arc), range);
    } else {
      const dir = radial.clone().applyAxisAngle(up, angle);
      const offset = start.clone().sub(forecast);
      const projection = offset.dot(dir);
      const travel = -projection + Math.sqrt(Math.max(0, projection ** 2 + range ** 2 - offset.lengthSq()));
      end = start.clone().addScaledVector(dir, clamp(travel, kind === "turnaround" ? 3 : tailOnly ? 1.7 : 2.1, lion ? 4.7 : 6.8));
    }
    const delta = forecast.clone().sub(end);
    const face = Math.atan2(-delta.x, -delta.z);
    const wanted = tailOnly ? face + (signedAngle(yaw - face) < 0 ? -1.4 : 1.4) : face;
    const turn = Math.abs(signedAngle(wanted - yaw));
    const lane = end.clone().sub(start).normalize().dot(tactics.velocity.at(e));
    const repeated = angle !== 0 && Math.sign(angle) === tactics.lastSide[e];
    const score = -Math.abs(delta.length() - range) - .45 * turn - .34 * Math.max(0, lane) - (repeated ? .42 : 0);
    if (score > bestScore) { bestScore = score; bestEnd = end; bestYaw = wanted; bestSide = Math.sign(angle); }
  }
  if (bestSide) tactics.lastSide[e] = bestSide;
  tactics.lastLeap.set(e, kind);
  tactics.cooldown[e] = lateral ? 6.0 : kind === "turnaround" ? 4.0 : 7.2;
  tactics.recentBlows[e] = tactics.missed[e] = tactics.threatTime[e] = 0;
  beginBound(leap, e, kind, start, bestEnd, yaw, bestYaw);
}

