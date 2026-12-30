import { MathUtils, Vector3 } from "three";
import { arcRemaining, featherJump, normalLeapCeiling, slamDamageFraction, slamRadius } from "../leapArc";
import { sprintSpeed } from "../motion";
import { glovesRemaining } from "../whirlwind";
import { pistolAiming, pistolBusy, pistolRecovering } from "./arsenal";
import { between, type Foe, gap, halt, soon, type Spot, toward } from "./companionSenses";
import type { Entity } from "./ecs";
import { healthOf, owns, swingOf } from "./fighter";
import { heading, turnTo } from "./footing";
import type { Act } from "./input";
import { roll } from "./luck";
import { BombBelt, BombCast, Companion, Drawing, Facing, Gait, Gloves, Leaping, LeapMemory, Position, Runner, Whirling } from "./schema";
import { now, step } from "./time";
import { wood } from "./wood";

// What the companion does with each gift. It has a player's hands and no more:
// bombs are thrown out of a backward leap, a spin is kept up and ends dizzy,
// and the pistol takes two steady seconds and can miss. A function that returns
// true has said where to go this tick.
//
// The moccasins, the armbands and the amethyst work by being worn, and the dog
// knows its own business.

// While the partner is on the ground, this is the place to defend.
export type Post = Spot | undefined;

const bearingOf = (from: Spot, to: Spot) => heading(to.x - from.x, to.z - from.z);
const worthNear = (foes: readonly Foe[], spot: Spot, reach: number, seconds: number) =>
  foes.reduce((sum, foe) => between(soon(foe, seconds), spot) < reach + foe.radius ? sum + foe.worth : sum, 0);
const stay = (f: Entity, at: Spot, post: Spot) => {
  if (between(at, post) > .9) toward(f, post.x - at.x, post.z - at.z); else halt(f);
};

// ---- Gale gloves
// A crowd is worth getting dizzy for. So is a boss that is busy with somebody
// else. Nothing can be dodged in the middle of a spin.
export function beginSpin(f: Entity, foes: readonly Foe[], post: Post, acts: Act[]) {
  if (!Gloves.has(f) || glovesRemaining(Gloves, f, now) > 0 || Gait.special.of(f) || BombCast.has(f) || pistolAiming(f) || pistolRecovering(f)) return;
  const at = Position.at(f);
  // A pack sends in two at a time while the others circle, so those count too.
  let crowd = 0, circling = 0;
  for (const foe of foes) {
    const distance = gap(at, foe);
    if (!foe.boss) { crowd += Number(distance < 2.4); circling += Number(distance < 4); }
    else if (distance < 1.8 && !foe.huntsMe && foe.landsIn === undefined) crowd += 2;
  }
  if (crowd < 2 && circling < (post || healthOf(f) < 45 ? 2 : 3)) { Companion.crowded[f] = 0; return; }
  // It takes as long as the circle takes a thumb.
  if ((Companion.crowded[f] += step) < .3) return;
  Companion.crowded[f] = 0;
  acts.push({ k: "whirl", way: Companion.flank[f] });
}
export function spin(f: Entity, foes: readonly Foe[], post: Post, acts: Act[]) {
  const at = Position.at(f), flank = Companion.flank[f];
  let near = 0, foe: Foe | undefined, least = Infinity, menace: Foe | undefined;
  for (const each of foes) {
    const distance = gap(at, each);
    // Stop before a boss that has turned around can catch them dizzy.
    if (distance < 4.2 && !(each.boss && each.huntsMe && Whirling.age[f] > 1.6)) near += each.worth;
    if (distance < least) { least = distance; foe = each; }
    if (each.boss && each.huntsMe && each.landsIn !== undefined && distance < 4) menace = each;
  }
  // Keep circling while it pays. The last one is easier with a plain cut.
  if (near >= 2 || (near && Whirling.age[f] < 1.6)) acts.push({ k: "sustain" });
  else if (!Whirling.released[f]) acts.push({ k: "lift", fired: false });
  if (post) stay(f, at, post);
  else if (menace) toward(f, at.x - menace.x, at.z - menace.z);
  else if (!foe) halt(f);
  else if (least > .9) toward(f, foe.x - at.x, foe.z - at.z);
  else toward(f, -(foe.z - at.z) * flank, (foe.x - at.x) * flank, .5);
}

// ---- Cinder bombs
// The fan is about a quarter turn to either side, and it is thrown from a step
// farther back than where they stand now.
const fan = .85, nearest = 1.2, farthest = 5.6;
function aimBombs(at: Spot, foes: readonly Foe[]) {
  let best = 0, toward: number | undefined;
  const seen = foes.map(foe => ({ foe, bearing: bearingOf(at, foe), distance: between(at, foe) })).filter(({ distance }) => distance > nearest && distance < farthest);
  for (const { bearing } of seen) {
    let worth = 0;
    for (const other of seen) if (Math.abs(turnTo(bearing, other.bearing)) < fan) worth += other.foe.worth;
    if (worth > best) { best = worth; toward = bearing; }
  }
  return { worth: best, toward };
}
const bombsReady = (f: Entity) => BombBelt.has(f) && now >= BombBelt.readyAt[f] && !BombCast.has(f);
// Slow to a stalking step so that the leap goes backward, face them, and go.
export function braceForBombs(f: Entity, foes: readonly Foe[], acts: Act[]) {
  if (!bombsReady(f) || now < LeapMemory.next[f] || swingOf(f) >= 0) { Companion.bracing[f] = 0; return false; }
  const at = Position.at(f), { worth, toward: bearing } = aimBombs(at, foes);
  if (worth < 2 || bearing === undefined) { Companion.bracing[f] = 0; return false; }
  if (Companion.bracing[f] <= 0) {
    // Not into somebody else's arms.
    const back = { x: at.x + 3.2 * Math.sin(bearing), z: at.z + 3.2 * Math.cos(bearing) };
    if (worthNear(foes, back, 1.2, .5)) return false;
    Companion.bracing[f] = .7;
  }
  if ((Companion.bracing[f] -= step) <= 0) return false;
  toward(f, -Math.sin(bearing), -Math.cos(bearing), .1);
  if (Runner.velocity.at(f).length() < .11 * sprintSpeed && Math.abs(turnTo(Facing.yaw[f], bearing)) < .4) {
    Companion.bracing[f] = 0;
    acts.push({ k: "leap" });
  }
  return true;
}

// ---- Wheellock pistol
const shotRange = 15, steadyHand = 2.4, chest = 1.2, eye = new Vector3(), mark = new Vector3();
// The bearing that takes the ball through the most of them with no tree in the way.
function lineOf(at: Spot, foes: readonly Foe[], along: number, close: number) {
  const lines = foes.flatMap(foe => {
    const distance = between(at, foe), bearing = bearingOf(at, foe);
    if (distance > shotRange || distance < .3) return [];
    let worth = -.03 * distance;
    for (const other of foes) {
      const away = between(at, other), off = turnTo(bearing, bearingOf(at, other));
      if (away < shotRange && Math.cos(off) > 0 && Math.abs(Math.sin(off)) * away < other.radius + .3) worth += other.worth;
    }
    // Somebody at arm's length comes first. Otherwise stay with a choice once it is made.
    if (close < 3) worth -= .9 * distance;
    else if (Math.abs(turnTo(along, bearing)) < .12) worth += .4;
    return [{ foe, bearing, worth }];
  }).sort((a, b) => b.worth - a.worth);
  eye.set(at.x, chest, at.z);
  return lines.slice(0, 3).find(({ foe }) => wood.projectileContact(eye, mark.set(foe.x, chest, foe.z), .2) > 1)?.bearing;
}
const thumb = (f: Entity): Act => ({ k: "hold", x: -Math.sin(Companion.aim[f]), y: -Math.cos(Companion.aim[f]), heading: Companion.aim[f] });
export function usePistol(f: Entity, foes: readonly Foe[], post: Post, acts: Act[]) {
  // Aiming slows them to a crawl, so somebody on the ground comes first.
  const at = Position.at(f), late = !!post && between(at, post) > 1.6;
  if (!owns(f, "wheellock") || (late && !Drawing.has(f))) return false;
  const flank = Companion.flank[f];
  let close = Infinity, foe: Foe | undefined, hunted = false;
  for (const each of foes) {
    const distance = gap(at, each);
    if (distance < close) { close = distance; foe = each; }
    hunted ||= each.huntsMe && distance < 9;
  }
  if (!Drawing.has(f)) {
    // There have to be two quiet seconds before anyone arrives.
    if ((Companion.drawIn[f] -= step) > 0 || !foe || swingOf(f) >= 0 || close < (hunted ? 5.5 : 3.6)) return false;
    const bearing = lineOf(at, foes, Companion.aim[f], close);
    if (bearing === undefined) { Companion.drawIn[f] = .4; return false; }
    Companion.aim[f] = bearing;
    Companion.waver[f] = .14 * (roll(f) - .5);
    acts.push({ k: "press" }, thumb(f));
    return false;
  }
  if (Drawing.released[f]) {
    if (!pistolBusy(f)) return false;
    halt(f);
    return true;
  }
  const ready = pistolAiming(f), left = Drawing.drawAt[f] - now;
  const putAway = (wait: number) => { acts.push({ k: "lift", fired: false }); Companion.drawIn[f] = wait; return false; };
  // Somebody got here first, and the sword is quicker.
  if (!foe || late || (!ready && close < 1.5 && left > .3)) return putAway(1.5);
  const bearing = lineOf(at, foes, Companion.aim[f], close);
  if (bearing === undefined && (ready ? now - Drawing.drawAt[f] > 1.5 : close < 3)) return putAway(1);
  if (bearing !== undefined) Companion.aim[f] += MathUtils.clamp(turnTo(Companion.aim[f], bearing + Companion.waver[f]), -steadyHand * step, steadyHand * step);
  acts.push(thumb(f));
  if (ready && bearing !== undefined && now - Drawing.drawAt[f] > .12 && Math.abs(turnTo(Companion.aim[f], bearing + Companion.waver[f])) < .03) {
    acts.push({ k: "lift", fired: true });
    Companion.drawIn[f] = 3 + 4 * roll(f);
  }
  const dx = foe.x - at.x, dz = foe.z - at.z;
  if (post) stay(f, at, post);
  else if (close < 4.5) toward(f, -dx - dz * flank * .5, -dz + dx * flank * .5, .85);
  else if (close > 11) toward(f, dx, dz, .7);
  else halt(f);
  return true;
}

// ---- Feather cloak, and whatever else happens in the air
const gravity = 38;
const flightOf = (rise: number) => 2 * Math.sqrt(2 * rise / gravity);
// Come down on them from a long leap. The slam reaches everyone around it.
export function plunge(f: Entity, foes: readonly Foe[], acts: Act[]) {
  if (!owns(f, "feather-cloak") || (Companion.plungeIn[f] -= step) > 0 || now < LeapMemory.next[f] || swingOf(f) >= 0) return false;
  const at = Position.at(f), velocity = Runner.velocity.at(f), speed = velocity.length(), effort = Math.min(1, speed / sprintSpeed);
  if (effort < .6 || foes.some(foe => gap(at, foe) < 3)) return false;
  const rise = (.83 + (normalLeapCeiling - .83) * effort) * featherJump.heightMultiplier, distance = 1.04 * speed * 1.4;
  const landing = { x: at.x + velocity.x / speed * distance, z: at.z + velocity.y / speed * distance };
  if (!worthNear(foes, landing, .6 * slamRadius(rise), .14 + flightOf(rise))) return false;
  // Not every time the chance is there.
  if (roll(f) > .65) { Companion.plungeIn[f] = 1.5; return false; }
  Companion.plungeIn[f] = 3 + 4 * roll(f);
  Companion.plunging[f] = 1;
  acts.push({ k: "leap" });
  return true;
}
export function fly(f: Entity, foes: readonly Foe[], post: Post, acts: Act[]) {
  const { arc } = Leaping, at = Position.at(f), travel = Leaping.travel.at(f);
  if (swingOf(f) >= 0) return;
  if (Leaping.kind.of(f) === "back" && bombsReady(f)) {
    // They may have hopped back only to dodge. Then keep the bombs for a group,
    // unless there is nobody else.
    const { worth, toward: bearing } = aimBombs(at, foes);
    if (bearing !== undefined && (worth >= 2 || foes.length === 1)) acts.push({ k: "strike", heading: bearing });
    return;
  }
  if (!arc.feathered[f] || !arc.age[f] || arc.vy[f] > 0 || BombCast.has(f)) return;
  const ahead = (seconds: number) => ({ x: at.x + .95 * travel.x * seconds, z: at.z + .95 * travel.y * seconds });
  const left = arcRemaining(arc, f), spot = ahead(left);
  if (Companion.plunging[f]) {
    const reach = (peak: number) => slamRadius(peak) * slamDamageFraction;
    const here = worthNear(foes, spot, reach(arc.peak[f]), left);
    if (!arc.doubled[f]) {
      // Another beat of the cloak comes down harder and farther on.
      const peak = arc.height[f] + featherJump.secondRise, longer = .5 * flightOf(featherJump.secondRise) + .5 * flightOf(peak);
      const beyond = worthNear(foes, ahead(longer), reach(peak), longer);
      if (beyond && beyond >= here) { acts.push({ k: "leap" }); return; }
    }
    Companion.plunging[f] = 0;
    if (!here) return;
    const target = foes.reduce((a, b) => between(soon(b, left), spot) < between(soon(a, left), spot) ? b : a);
    acts.push({ k: "strike", heading: bearingOf(at, soon(target, left)) });
    return;
  }
  // Somebody waits where this leap comes down. Climb away, then hang on the
  // wind and steer for open ground. With a partner on the ground there is no
  // time to be up there.
  if (post) return;
  let x = 0, z = 0, least = Infinity;
  for (const foe of foes) {
    const there = soon(foe, left), dx = spot.x - there.x, dz = spot.z - there.z, distance = Math.hypot(dx, dz);
    if (distance > foe.radius + 3.2) continue;
    least = Math.min(least, distance - foe.radius);
    x += dx / (distance || 1);
    z += dz / (distance || 1);
  }
  if (!x && !z) return;
  toward(f, x, z);
  if (!arc.doubled[f] && arc.height[f] < 1.3 && least < 2) acts.push({ k: "leap" });
  else Companion.hold[f] = 1;
}
