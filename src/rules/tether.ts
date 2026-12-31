import { MathUtils, Vector2 } from "three";
import type { Entity } from "./ecs";
import { fx } from "./effects";
import { everyFighter, isHere, isStanding, isUnwinding, mateOf } from "./fighter";
import { heading, releaseTurnPlant } from "./footing";
import { waitingForLift } from "./gifts";
import { inputOf } from "./input";
import { arena, BombCast, Drawing, Gait, GiftWalk, Held, Knocked, Leaping, Position, Refill, Run, Runner, seatOf, Shoved, Staggered,
  Swinging, Whirling } from "./schema";

const { damp, lerp, smootherstep } = MathUtils;

// The pack, the trees and the camera all live around the fighters. Two people
// can split up, but not walk out of each other's world. Whoever walks off is
// met by their own fairy, who pushes them back with both hands on the
// forehead. The other one is never moved.
export const farthestApart = 30;
// How long she takes to fly round in front of them, where she means to meet
// them, and how near she wants them before she lets go.
export const shoveArrival = .42;
const meetAt = 27.5, letGoAt = 24.6, longestShove = 2.6, shoveSpeed = 2.5;
// She brings them to a stand before she takes her hands away.
const letGo = .18;
// She is small. It goes in heaves.
export const heave = (pushing: number) => .5 - .5 * Math.cos(pushing * 13);

const out = new Vector2(), partnerOut = new Vector2();
// Which way leads away from the partner, and how far off they are.
function awayFrom(f: Entity, partner: Entity) {
  out.set(Position.x[f] - Position.x[partner], Position.z[f] - Position.z[partner]);
  const gap = out.length();
  out.divideScalar(gap || 1);
  return gap;
}
const companyOf = (f: Entity) => {
  const partner = mateOf(f);
  return partner && isHere(partner) && Run.stage.of(arena) !== "falling" ? partner : undefined;
};
// She doesn't get in the way of a stroke, a leap or a fall, and she has only
// two hands. An attack or a leap shakes her off.
const canShove = (f: Entity) => isStanding(f) && !Leaping.has(f) && !Knocked.has(f) && !Staggered.has(f) && !Held.has(f) && !GiftWalk.has(f) &&
  !(Swinging.has(f) && !isUnwinding(f)) && !Whirling.has(f) && !BombCast.has(f) && !Drawing.has(f) && !Refill.has(f) && !waitingForLift(f);

// Her hands are on them.
export const isShoved = (f: Entity) => Shoved.has(f) && Shoved.age[f] >= shoveArrival;

export function turnBack(dt: number) {
  for (const f of everyFighter()) {
    watch(f, dt);
    Gait.pushed[f] = damp(Gait.pushed[f], isShoved(f) ? lerp(.7, 1, heave(Shoved.age[f] - shoveArrival)) : 0, 14, dt);
    if (Gait.pushed[f] < .001) Gait.pushed[f] = 0;
  }
}
function watch(f: Entity, dt: number) {
  const partner = companyOf(f);
  if (!partner || !canShove(f)) { Shoved.remove(f); return; }
  const gap = awayFrom(f, partner), velocity = Runner.velocity.at(f), { x, z } = inputOf(seatOf(f));
  // Whoever turns round, or only stands there, is left in peace.
  const outward = x * out.x + z * out.y, leaving = outward > .3;
  if (!Shoved.has(f)) {
    // She sets off early enough to be there in time.
    const speed = velocity.dot(out), parting = speed - Runner.velocity.at(partner).dot(out);
    if (!leaving || (gap < meetAt && (speed < .8 || gap + parting * shoveArrival < meetAt))) return;
    Shoved.add(f);
    fx.shooed(f);
  }
  const before = Shoved.age[f], age = Shoved.age[f] += dt;
  const enough = !leaving || age > shoveArrival + longestShove || (age > shoveArrival && gap < letGoAt);
  if (enough || Shoved.ending[f]) Shoved.ending[f] += dt;
  if (outward < -.3 || (enough && age < shoveArrival) || Shoved.ending[f] > letGo) { Shoved.remove(f); return; }
  Shoved.facing[f] = heading(out.x, out.y);
  if (before < shoveArrival && age >= shoveArrival) {
    Shoved.entry.at(f).copy(velocity);
    releaseTurnPlant(f);
    fx.shoved(f);
  }
}

// What her hands do to their run: it is stopped short, and then turned round.
export function shove(f: Entity, velocity: Vector2) {
  const pushing = Shoved.age[f] - shoveArrival, caught = smootherstep(pushing, 0, .24), yaw = Shoved.facing[f];
  const back = shoveSpeed * lerp(.55, 1.25, heave(pushing)) * (1 - Shoved.ending[f] / letGo);
  velocity.set(lerp(Shoved.entry.x[f], Math.sin(yaw) * back, caught), lerp(Shoved.entry.y[f], Math.cos(yaw) * back, caught));
}
// Near the end of the world they share, a run away from the partner dies down.
export function rein(f: Entity, velocity: Vector2) {
  const partner = companyOf(f);
  if (!partner) return;
  const gap = awayFrom(f, partner), speed = velocity.dot(out), most = Math.max(0, farthestApart - gap) * 4;
  if (speed > most) velocity.addScaledVector(out, most - speed);
}

// A leap or a blow may still carry them too far. Each goes back by what they
// themselves have added to the distance in this tick.
export function keepTogether() {
  const [f, partner] = everyFighter();
  if (!partner || !companyOf(f)) return;
  const past = awayFrom(f, partner) - farthestApart;
  if (past <= 0) return;
  partnerOut.copy(out).negate();
  const mine = strayed(f, out), theirs = strayed(partner, partnerOut), both = mine + theirs;
  if (!both) return;
  const share = Math.min(1, past / both);
  for (const [who, way, added] of [[f, out, mine], [partner, partnerOut, theirs]] as const) {
    Position.x[who] -= way.x * added * share;
    Position.z[who] -= way.y * added * share;
  }
}
const strayed = (f: Entity, way: Vector2) =>
  Math.max(0, (Position.x[f] - Runner.before.x[f]) * way.x + (Position.z[f] - Runner.before.z[f]) * way.y);
