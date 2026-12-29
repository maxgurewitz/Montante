import { Line3, MathUtils, Vector3 } from "three";
import { vitalityPerKill, vitalityReturned } from "../bloodReturn";
import type { FairyRefill } from "../fairyRefill";
import { pointStandZ } from "../greatsword";
import { drawGifts, fittingTimes, liftRadius, openingDistance, type GiftId } from "../keeperVisit";
import { sprintSpeed } from "../motion";
import { Navigation } from "../navigation";
import { groundY } from "../world";
import { nth, type Entity } from "./ecs";
import { fx } from "./effects";
import { everyFighter, fighterIn, maxHealth, type Fighter } from "./fighter";
import { face, heading, turnTo } from "./footing";
import { cameraOf, inputOf, viewOf } from "./input";
import { land, type Country } from "./land";
import { giveLuck, roll } from "./luck";
import { arena, BombBelt, DrawnBlood, GiftWalk, Gloves, Lift, lifts, openLifts, Rage, Refill, Run, Scarred, scarred, Study, Wave,
  type Seat } from "./schema";
import { now } from "./time";
import { fixture } from "./waves";
import { wood } from "./wood";

// The rows say where the keeper is, what lies on the cloth, how far a gift has
// been put on and how full the refill is. These only mark the turns.
export interface GiftCues {
  // A lift is on its way up, and its site is settled.
  liftCalled(who: Entity, at: Vector3, yaw: number): void;
  // The ground has closed again.
  liftGone(who: Entity): void;
  giftChosen(who: Entity, gift: GiftId): void;
  // They turned away before it was theirs. It lies on the cloth again.
  giftDropped(who: Entity, gift: GiftId): void;
  giftTaken(who: Entity, gift: GiftId): void;
}

const { clamp } = MathUtils;

// ---- What a fighter owns
export function grant(f: Fighter, gift: GiftId) {
  f.belongings.gifts.add(gift);
  if (gift === "berserker-armbands") Rage.ensure(f.id);
  else if (gift === "gale-gloves") Gloves.ensure(f.id);
  else if (gift === "cinder-bombs") BombBelt.ensure(f.id);
  else if (gift === "grafted-point") f.rig.setSwordPoint(true);
}

// ---- The keeper comes up
export const sharingGifts = () => openLifts.count > 0;
// The run opens on undisturbed ground. Nobody moves until it stirs.
export const waitingForLift = (f: Fighter) => !!f.lift?.holdingOpeningShot;

// With a corpse, the lift rises near it. Without one, a run is about to begin.
export function beginReward(f: Fighter, corpse?: Vector3) {
  const { id, at, partner } = f, { seed } = Run.of(arena), dice = () => roll(id);
  // A run that is picked up here brings the same gifts again.
  giveLuck(id, seed, Wave.of(arena).number);
  const alone = !corpse && !partner?.here;
  const site = alone ? new Vector3(-Math.sin(f.yaw), 0, -Math.cos(f.yaw)).multiplyScalar(openingDistance).add(at)
    // Both lifts rise at once, so each looks for its own clear ground.
    : liftSite(f, corpse ?? at.clone().setZ(at.z + 30));
  const yaw = alone ? f.yaw : viewOf(f.seat).yaw;
  const lift = Lift.add(nth(lifts, f.seat), { yaw, arrival: corpse ? "victory" : alone ? "opening" : "sharing" });
  lift.at.set(site.x, groundY, site.z);
  if (alone && fixture().id === "wheellock") lift.lay(f.has("wheellock") ? [] : ["wheellock"]);
  else lift.lay(drawGifts(f.belongings.gifts, dice, corpse ? Study.of(arena).gift : "sanguine-amethyst", !corpse));
  GiftWalk.remove(id);
  fx.liftCalled(id, lift.at, yaw);
}

export function stepGifts(dt: number) {
  for (const e of openLifts) {
    const lift = Lift.of(e), seat = (e - lifts.first) as Seat;
    lift.advance(dt, !!inputOf(seat).score?.victory);
    if (!lift.finished) continue;
    Lift.remove(e);
    fx.liftGone(fighterIn(seat).id);
  }
}
// The fighter has left the game, and so does everything that was under way.
export function closeLift(f: Fighter) {
  const e = nth(lifts, f.seat);
  GiftWalk.remove(f.id);
  Refill.remove(f.id);
  DrawnBlood.remove(f.id);
  if (!Lift.has(e)) return;
  Lift.remove(e);
  fx.liftGone(f.id);
}

const ahead = new Vector3(), right = new Vector3(), spot = new Vector3(), roof = new Vector3(), screen = new Vector3(), corner = new Vector3();
const fitting = new Vector3(), stance = new Vector3(), crown = new Vector3(), nearest = new Vector3(), sightline = new Line3();
// Keep the lift and the walk to the canvas clear of trees, water and any
// fallen boss, and in view of the fighter it is for.
function liftSite(f: Fighter, corpse: Vector3) {
  const { at, partner } = f, { yaw } = viewOf(f.seat), camera = cameraOf(f.seat), country = land(), { ponds } = country;
  const best = at.clone(), oaks = [...wood.standing(at, 32)], grafting = !f.has("grafted-point");
  let most = -Infinity;
  ahead.set(-Math.sin(yaw), 0, -Math.cos(yaw));
  right.set(Math.cos(yaw), 0, -Math.sin(yaw));
  // Consider farther sites along the bank if the fight ends in a pond.
  for (const distance of [1.25, 2.4, 3.6, 5, 7, 9, 11, 13]) for (const lateral of [0, 1.8, -1.8, 3.3, -3.3, 5.5, -5.5, 8, -8, 11, -11]) {
    if (!ponds && (distance > 5 || Math.abs(lateral) > 3.3)) continue;
    if (distance < 2 && Math.abs(lateral) < 1.5) continue;
    spot.copy(at).addScaledVector(ahead, distance).addScaledVector(right, lateral).setY(0);
    if (ponds && !ponds.dryClearing(spot, ahead)) continue;
    roof.copy(spot).addScaledVector(ahead, 1.5);
    // Prefer bare soil across the lift's footprint, and stay out of tall grass.
    const stalks = country.tallGrass(roof.x, roof.z, liftRadius + .25), dirt = country.dirt(roof.x, roof.z);
    roof.y = 2.54;
    screen.copy(roof).project(camera);
    sightline.set(camera.position, roof);
    fitting.copy(spot).addScaledVector(ahead, -pointStandZ);
    let clear = Math.min(spot.distanceTo(corpse) - 2, 6), fittingSpace = Infinity;
    for (const { position: trunk, scale } of oaks) {
      // Allow for the three positions along the cloth and the fighter's radius.
      if (grafting) {
        const width = clamp(right.dot(stance.copy(trunk).sub(fitting)), -.85, .85);
        fittingSpace = Math.min(fittingSpace, stance.copy(fitting).addScaledVector(right, width).distanceTo(trunk) - .60 - .34 * scale);
      }
      crown.copy(trunk).y += 3.4 * scale;
      sightline.closestPointToPoint(crown, true, nearest);
      clear = Math.min(clear, spot.distanceTo(trunk) - 2, nearest.distanceTo(crown) - 2.8 * scale);
    }
    // Each fighter has a lift, and neither should come up under the other.
    if (partner?.here) {
      if (partner.lift) clear -= 6 * Math.max(0, 5 - spot.distanceTo(partner.lift.at));
      clear -= 3 * Math.max(0, 2 - spot.distanceTo(partner.at));
    }
    let outside = 0;
    for (const side of [-1, 1]) for (const back of [true, false]) {
      corner.copy(spot).addScaledVector(ahead, back ? 2.63 : -1.58).addScaledVector(right, side * 1.3).setY(back ? 2.54 : .06).project(camera);
      outside = Math.max(outside, Math.abs(corner.x) - .91, corner.y - .74, -corner.y - .87);
    }
    const score = Math.min(3, clear) + 32 * Math.min(0, fittingSpace) - distance * .14 - Math.abs(screen.x) * .75 - 16 * outside +
      .8 * dirt - 2.5 * Math.sqrt(stalks);
    if (score > most) { most = score; best.copy(spot); }
  }
  return best;
}

// ---- A fighter takes a gift
export function walkToGift(f: Fighter, gift: GiftId) {
  const { lift } = f, offer = lift?.offer(gift);
  if (!offer || !lift?.selectable || f.giftWalk || f.has(gift) || !f.standing) return;
  const walk = GiftWalk.add(f.id, { gift });
  lift.stand(gift, offer.offset, walk.stand);
  lift.mark(gift, offer.offset, walk.mark);
  fx.giftChosen(f.id, gift);
}
export function cancelPickup(f: Fighter) {
  const walk = f.giftWalk;
  if (!walk) return;
  const { gift, claimed } = walk;
  GiftWalk.remove(f.id);
  if (!claimed) fx.giftDropped(f.id, gift);
}

// Around the open shaft and between the trees. A route is only kept to save
// time: the same clearing and the same goal always give the same one.
const routes: { key: string; country: Country; way: Navigation }[] = [];
const opening = new Vector3();
function wayTo(f: Fighter, goal: Vector3) {
  const country = land();
  f.lift!.opening(opening);
  let key = [opening.x, opening.z, goal.x, goal.z].join();
  for (const e of scarred) { const { felled, column, row } = Scarred.of(e); if (felled) key += `;${column},${row}`; }
  let route = routes.find(known => known.key === key && known.country === country);
  if (!route) {
    const { x: hx, z: hz } = opening;
    const way = new Navigation((x, z, r) => Math.hypot(x - hx, z - hz) > 1.16 + r && wood.open(x, z, r), .47);
    routes.unshift(route = { key, country, way });
    if (routes.length > 8) routes.pop();
  }
  return route.way.direction(f.at.x, f.at.z, goal.x, goal.z);
}

// Walks the fighter up to the cloth and puts the gift on them. The screen poses
// their hands from the time since they got there.
export function approachPickup(f: Fighter, dt: number) {
  const walk = f.giftWalk, { at, motion, velocity } = f;
  if (!walk) return;
  if (!f.lift) { cancelPickup(f); return; }
  const { gift, stand, mark } = walk, distance = Math.hypot(stand.x - at.x, stand.z - at.z);
  if (walk.elapsed < 0 && (distance > .075 || velocity.length() > .18)) {
    motion.copy(wayTo(f, stand)).multiplyScalar(Math.min(1.48, distance * 5) / sprintSpeed);
    return;
  }
  motion.set(0, 0);
  const toward = heading(mark.x - at.x, mark.z - at.z);
  face(f, toward, 1 - Math.exp(-dt * 14));
  if (Math.abs(turnTo(f.yaw, toward)) > .19) return;
  walk.elapsed = Math.max(0, walk.elapsed) + dt;
  const { claimAt, doneAt } = fittingTimes[gift];
  if (!walk.claimed && walk.elapsed >= claimAt) {
    if (!f.lift.claim(gift)) { cancelPickup(f); return; }
    walk.claimed = true;
    grant(f, gift);
    fx.giftTaken(f.id, gift);
  }
  if (walk.elapsed >= doneAt) GiftWalk.remove(f.id);
}

// ---- Healing
export function startRefill(f: Fighter, reason: Parameters<FairyRefill["begin"]>[2], target = maxHealth) {
  const { health } = f;
  if (health > 0 && health < target && !Refill.has(f.id)) Refill.add(f.id).begin(health, target, reason);
}
export function finishRefill(f: Fighter) { Refill.remove(f.id); }

// Somebody who wears the sanguine amethyst has killed. Without a name, the
// blood belongs to nobody's blow, and every amethyst drinks from it.
export function drawBlood(who?: Entity) {
  for (const f of everyFighter())
    if ((!who || f.id === who) && f.health > 0 && f.has("sanguine-amethyst")) DrawnBlood.ensure(f.id).kills.push({ at: now });
}
function drink(f: Fighter) {
  const blood = DrawnBlood.get(f.id);
  if (!blood) return;
  // Nothing returns to the dead.
  if (f.health <= 0) { DrawnBlood.remove(f.id); return; }
  const { drunk } = blood;
  let points = 0;
  for (const { at } of blood.kills) points += vitalityReturned(now - at) - vitalityReturned(drunk - at);
  blood.drunk = now;
  blood.kills.keep(({ at }) => vitalityReturned(now - at) < vitalityPerKill);
  if (!blood.kills.length) DrawnBlood.remove(f.id);
  const gain = Math.min(maxHealth - f.health, points);
  if (gain <= 0) return;
  Refill.get(f.id)?.credit(gain);
  f.health += gain;
  if (f.health >= maxHealth) finishRefill(f);
}
export function stepRefill(f: Fighter, dt: number) {
  drink(f);
  const refill = Refill.get(f.id);
  if (!refill) return;
  refill.age += dt;
  // The fairy is still on her way to a shoulder.
  if (!refill.phase) return;
  f.health = Math.min(maxHealth, refill.level);
  if (refill.phase >= 1) finishRefill(f);
}
