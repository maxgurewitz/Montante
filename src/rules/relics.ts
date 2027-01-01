import { MathUtils, Plane, Vector2, type Vector3 } from "three";
import { bestiary } from "../bestiary";
import type { Blow } from "../sever";
import { sprintSpeed } from "../motion";
import { aimSlide, pinnedUntil, wheelDrinking, wheelSkewering, wheelSliding } from "../wheelingStroke";
import { dropAttack } from "./attacks";
import { Selection, type Entity } from "./ecs";
import { fx } from "./effects";
import { healthOf, isUnwinding, maxHealth, owns } from "./fighter";
import { bodyRadius, heading, livingBossBody, turnTo } from "./footing";
import { cutOf, type Hit, strike } from "./hits";
import { Acting, arena, Enemy, Facing, living, Pinned, Position, Reeling, Runner, Sliding, Staggered, Study, Swinging, Sword, TripSteps, TurnPlant, Velocity, Wheeling } from "./schema";
import { wood } from "./wood";

// What the keeper's gifts do to a strike. Each has one moment of its own, and the
// rest of the time he strikes as he always does (src/rules/situation.ts).
//
//   sanguine amethyst   | he is hurt, and somebody is right up against him: the stone
//                       | goes into their skull and stays there for a moment
//   grafted point       | two stand one behind the other: a deep lunge through both,
//                       | and out of them sideways
//   feathered moccasins | he runs at somebody taller than he is: a slide past their
//                       | legs, with a cut on the way, and he comes up behind them
//
// The damage is that of any strike, and nothing else changes. Only the fixture that
// shows them has them for now.
const shown = (f: Entity) => Study.relics[arena] === 1 && Study.wheel[arena] === 1;

// ---- The amethyst
export const thirsty = (f: Entity) => shown(f) && owns(f, "sanguine-amethyst") && healthOf(f) < maxHealth;

// ---- The point
// Nobody this near is on the blade, and nobody is behind somebody closer than that.
const besideTheHilt = 1.5, behindAtLeast = .35;
// How far from the line the second one can stand, for its size.
const slack = .27, aimedAt = MathUtils.degToRad(25);
const from = (f: Entity, e: Entity) => ({ x: Position.x[e] - Position.x[f], z: Position.z[e] - Position.z[f] });
const sizeOf = (e: Entity) => bestiary[Enemy.form[e]].size;
function nearestAhead(f: Entity, toward: number, within: number, cone: number): Entity {
  let best = within, found = 0;
  for (const e of living.enemies) {
    const { x, z } = from(f, e), gap = Math.hypot(x, z);
    if (gap < best && Math.abs(turnTo(toward, heading(x, z))) < cone) { best = gap; found = e; }
  }
  return found;
}
// Whoever is closest, if somebody else stands right behind them. `reach` is how far
// the point gets with the longest lunge. The spot is between the two.
export type Line = { first: Entity; second: Entity; gap: number; far: number; x: number; z: number };
export function linedUp(f: Entity, toward: number, reach: number): Line | undefined {
  if (!shown(f) || !owns(f, "grafted-point")) return;
  const first = nearestAhead(f, toward, reach, aimedAt);
  if (!first) return;
  const { x, z } = from(f, first), gap = Math.hypot(x, z);
  if (gap < besideTheHilt) return;
  let second = 0, far = reach;
  for (const e of living.enemies) {
    if (e === first) continue;
    const other = from(f, e), along = (other.x * x + other.z * z) / gap, off = Math.abs(other.x * z - other.z * x) / gap;
    if (along > gap + behindAtLeast && along < far && off < slack * (sizeOf(e) + sizeOf(first))) { far = along; second = e; }
  }
  if (!second) return;
  const other = from(f, second);
  return { first, second, gap, far, x: Position.x[f] + .5 * (x + other.x), z: Position.z[f] + .5 * (z + other.z) };
}

// ---- The moccasins
// He has to be at a sprint, and they have to be as far ahead as he gets while he goes
// down and brings the sword round.
const running = .8 * sprintSpeed, soonest = .24, latest = .58, abreast = .45, squarely = MathUtils.degToRad(30);
const taller = 1.75, runsOut = 2.2, fastest = 13.2, slowest = 8.5;
// How far beside them he goes by.
const clearOf = (e: Entity) => .42 + .36 * sizeOf(e);
type Slide = { past: Entity; yaw: number; speed: number };
export function slidePast(f: Entity, toward: number, side: number): Slide | undefined {
  if (!shown(f) || !owns(f, "feathered-moccasins")) return;
  const velocity = Runner.velocity.at(f), speed = velocity.length();
  if (speed < running || Math.abs(turnTo(toward, heading(velocity.x, velocity.y))) > squarely) return;
  const past = nearestAhead(f, toward, latest * speed + abreast, squarely);
  if (!past || 1.7 * sizeOf(past) < taller) return;
  const { x, z } = from(f, past), gap = Math.hypot(x, z);
  if (gap < soonest * speed + abreast) return;
  // With the sword on his right he goes by on their right, so that it gets them on
  // its way to the left.
  const yaw = heading(x, z) - side * Math.asin(Math.min(.5, clearOf(past) / gap)), length = gap + runsOut;
  // There has to be room for him all the way.
  const dx = -Math.sin(yaw) * length, dz = -Math.cos(yaw) * length, at = Position.at(f);
  if (wood.firstImpact(at, dx, dz, bodyRadius + .15) || livingBossBody()?.firstImpact(at, dx, dz)) return;
  return { past, yaw, speed: MathUtils.clamp(speed, slowest, fastest) };
}
export function beginSlide(f: Entity, toward: number) {
  const slide = slidePast(f, toward, Sword.side[f]);
  Sliding.add(f, slide ?? { past: 0, yaw: Facing.yaw[f], speed: Math.max(slowest, Runner.velocity.at(f).length()) });
  Sliding.side[f] = Sword.side[f];
  TurnPlant.remove(f);
  aimSlide(Wheeling, f, Sliding.yaw[f], Sliding.yaw[f] + Sliding.side[f] * 2.6, 1);
}
// Before he moves. Until he has gone by he keeps his speed, and then the ground
// takes it from him.
export function slideOn(f: Entity, velocity: Vector2, dt: number) {
  const { past, yaw, speed, side } = Sliding, e = past[f];
  const there = e && Enemy.has(e) ? from(f, e) : undefined, fx = -Math.sin(yaw[f]), fz = -Math.cos(yaw[f]);
  const ahead = there ? there.x * fx + there.z * fz : -1;
  if (ahead < .1) Sliding.gone[f] = 1;
  speed[f] *= Math.exp(-dt * (Sliding.gone[f] ? 3.9 : .25));
  velocity.set(fx, fz).multiplyScalar(speed[f]);
  // The edge arrives when he does.
  const left = .5 - Wheeling.clock[f], needed = (ahead - abreast) / speed[f];
  const rate = left > 0 && !Sliding.gone[f] ? MathUtils.clamp(left / Math.max(.02, needed), .7, 3) : 1.12;
  // He comes round to face them.
  const back = there ? heading(there.x, there.z) : yaw[f] + side[f] * 2.6;
  const round = MathUtils.clamp(((turnTo(yaw[f], back) * side[f]) + 2 * Math.PI) % (2 * Math.PI), 1.7, 3.5);
  aimSlide(Wheeling, f, yaw[f], yaw[f] + side[f] * round, rate);
}
const sliders = new Selection(Sliding);
export function settleSlides() {
  for (const f of sliders) {
    const goes = Wheeling.has(f) && Swinging.has(f) && !isUnwinding(f) && wheelSliding(Wheeling, f) && Wheeling.phase[f] < .9 &&
      !Staggered.has(f) && !TripSteps.has(f);
    if (!goes) Sliding.remove(f);
  }
}

// ---- Held on the sword
// Whoever the stone or the point has gone into stays on it until he pulls it out.
// That is when the blow counts.
export const pins = (f: Entity) => Wheeling.has(f) && (wheelDrinking(Wheeling, f) || wheelSkewering(Wheeling, f)) && Wheeling.phase[f] < pinnedUntil(Wheeling, f);
const held = new Selection(Pinned), out = new Vector2();
export function pin(e: Entity, f: Entity, blow: Blow, joint: number, damage: number) {
  const drinks = wheelDrinking(Wheeling, f), yaw = Facing.yaw[e], c = Math.cos(yaw), s = Math.sin(yaw);
  Sword.struck.add(f, e);
  Pinned.add(e, { by: f, drinks, strike: Sword.strike[f], skin: joint, damage, ...cutOf(blow) });
  // It gives way to the blow, and gets no further.
  out.set(-Math.sin(Facing.yaw[f]), -Math.cos(Facing.yaw[f]));
  Reeling.add(e, { duration: .5, distance: 0, direction: out, x: out.x * c - out.y * s, z: out.x * s + out.y * c, strength: drinks ? .55 : .8, drop: drinks ? .7 : 0, air: 0 });
  dropAttack(e);
  Acting.remove(e);
  Enemy.pursuit[e] = 0;
  Enemy.timer[e] = .6;
  if (drinks) fx.pommel(f, e, blow.point, out);
  else fx.pierced(f, e, blow);
}
// `blowOut` says how the blade moves now, at whoever is on it.
export function releasePins(blowOut: (f: Entity, at: Vector3) => Blow | undefined) {
  for (const e of held) {
    const f = Pinned.by[e];
    if (pins(f) && Sword.strike[f] === Pinned.strike[e] && Swinging.has(f) && !isUnwinding(f)) {
      Reeling.age[e] = Math.min(Reeling.age[e], .3 * Reeling.duration[e]);
      Velocity.at(e).set(0, 0, 0);
      continue;
    }
    const drinks = Pinned.drinks[e] === 1, { point, normal, constant, travel, speed, edgeFraction, edgeSide } = Pinned;
    const went: Blow = { point: point.at(e).clone(), plane: new Plane(normal.at(e).clone(), constant[e]), sweep: [], travel: travel.at(e).clone(), speed: speed[e],
      edgeFraction: edgeFraction[e], edgeSide: edgeSide[e] };
    const blow = !drinks && blowOut(f, went.point) || went;
    const how: Hit = { source: drinks ? "pommel" : "sword", strike: Pinned.strike[e], joint: Pinned.skin[e], carry: Sword.carry[f],
      push: { x: Position.x[e] - Position.x[f], y: Position.z[e] - Position.z[f] } };
    if (drinks) fx.pierced(f, e, went);
    strike(e, f, Pinned.damage[e], blow, how);
  }
}
