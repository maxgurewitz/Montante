import { Line3, MathUtils, Vector3 } from "three";
import { vitalityPerKill, vitalityReturned } from "../bloodReturn";
import { beginRefill, creditRefill, refillLevel, refillPhase } from "../fairyRefill";
import { pointStandZ } from "../greatsword";
import { advanceLift, claimGift, collaring, drawGifts, fittingTimes, type GiftId, giftMark, giftStand, holdingOpeningShot, layGifts,
  liftFinished, liftOpening, liftRadius, liftSelectable, offerOf, openingDistance } from "../keeperVisit";
import { sprintSpeed } from "../motion";
import { Navigation } from "../navigation";
import { groundY } from "../world";
import type { Entity } from "./ecs";
import { fx } from "./effects";
import { everyFighter, healthOf, isHere, isStanding, liftOf, mateOf, maxHealth, owns, rigOf } from "./fighter";
import { face, heading, turnTo } from "./footing";
import { callHound, collarSpot, fetchHound, houndWaits } from "./hounds";
import { cameraOf, inputOf, viewOf } from "./input";
import { type Country, land } from "./land";
import { giveLuck, roll } from "./luck";
import { arena, Belongings, BombBelt, Downed, DrawnBlood, Facing, fighterAt, GiftWalk, Gloves, Health, Lift, lifts, openLifts,
  Position, Rage, Refill, Run, Runner, Scarred, scarred, type Seat, seatOf, Study, Wave } from "./schema";
import { now } from "./time";
import { fixture } from "./waves";
import { wood } from "./wood";
import { fitSwordPoint } from "../swordsmanPose";
import { drop, push } from "./columns";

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
export function grant(f: Entity, gift: GiftId) {
  Belongings.gifts.add(f, gift);
  if (gift === "berserker-armbands") Rage.ensure(f);
  else if (gift === "gale-gloves") Gloves.ensure(f);
  else if (gift === "cinder-bombs") BombBelt.ensure(f);
  else if (gift === "dog-collar") callHound(f);
  else if (gift === "grafted-point") fitSwordPoint(rigOf(f), true);
}

// The strikes fixture puts the point on and takes it off.
export function graftPoint(f: Entity, on: boolean) {
  if (on === owns(f, "grafted-point")) return;
  if (on) return grant(f, "grafted-point");
  Belongings.gifts.delete(f, "grafted-point");
  fitSwordPoint(rigOf(f), false);
}

// ---- The keeper comes up
export const sharingGifts = () => openLifts.count > 0;
// The run opens on undisturbed ground. Nobody moves until it stirs.
export const waitingForLift = (f: Entity) => Lift.has(liftOf(f)) && holdingOpeningShot(Lift, liftOf(f));

// With a corpse, the lift rises near it. Without one, a run is about to begin.
export function beginReward(f: Entity, corpse?: Vector3) {
  const at = Position.at(f), partner = mateOf(f), lift = liftOf(f);
  // A run that is picked up here brings the same gifts again.
  giveLuck(f, Run.seed[arena], Wave.number[arena]);
  const alone = !corpse && !isHere(partner);
  const site = alone ? new Vector3(-Math.sin(Facing.yaw[f]), 0, -Math.cos(Facing.yaw[f])).multiplyScalar(openingDistance).add(at)
    // Both lifts rise at once, so each looks for its own clear ground.
    : liftSite(f, corpse ?? at.clone().setZ(at.z + 30));
  const yaw = alone ? Facing.yaw[f] : viewOf(seatOf(f)).yaw;
  const { offer } = fixture();
  Lift.add(lift, { at: site.setY(groundY), yaw, arrival: corpse ? "victory" : alone ? "opening" : "sharing" });
  layGifts(Lift, lift, alone && offer ? owns(f, offer) ? [] : [offer]
    : drawGifts({ has: gift => owns(f, gift) }, () => roll(f), corpse ? Study.gift.of(arena) : "sanguine-amethyst", !corpse));
  GiftWalk.remove(f);
  fx.liftCalled(f, site, yaw);
}

export function stepGifts(dt: number) {
  for (const e of openLifts) {
    const seat = (e - lifts.first) as Seat;
    advanceLift(Lift, e, dt, !!inputOf(seat).score?.victory);
    if (!liftFinished(Lift, e)) continue;
    Lift.remove(e);
    fx.liftGone(fighterAt(seat));
  }
}
// The fighter has left the game, and so does everything that was under way.
export function closeLift(f: Entity) {
  const e = liftOf(f);
  GiftWalk.remove(f);
  Refill.remove(f);
  DrawnBlood.remove(f);
  if (!Lift.has(e)) return;
  Lift.remove(e);
  fx.liftGone(f);
}

const ahead = new Vector3(), right = new Vector3(), spot = new Vector3(), roof = new Vector3(), screen = new Vector3(), corner = new Vector3();
// How far a cloth and a shaft stay from the middle of somebody on the ground,
// which leaves the ring of light around them free to whoever wakes them.
const sickbed = 3.4;
const fitting = new Vector3(), stance = new Vector3(), crown = new Vector3(), nearest = new Vector3(), sightline = new Line3();
// Keep the lift and the walk to the canvas clear of trees, water and any
// fallen boss, and in view of the fighter it is for.
function liftSite(f: Entity, corpse: Vector3) {
  const at = Position.at(f), partner = mateOf(f), { yaw } = viewOf(seatOf(f)), camera = cameraOf(seatOf(f)), country = land(), { ponds } = country;
  const best = at.clone(), oaks = [...wood.standing(at, 32)], grafting = !owns(f, "grafted-point");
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
    if (isHere(partner)) {
      if (Lift.has(liftOf(partner))) clear -= 6 * Math.max(0, 5 - spot.distanceTo(Lift.at.at(liftOf(partner))));
      clear -= 3 * Math.max(0, 2 - spot.distanceTo(Position.at(partner)));
    }
    let crowding = 0;
    for (const who of everyFighter()) if (Downed.has(who)) {
      const x = Position.x[who], z = Position.z[who];
      crowding += Math.max(0, sickbed - Math.min(Math.hypot(spot.x - x, spot.z - z), Math.hypot(roof.x - x, roof.z - z)));
    }
    let outside = 0;
    for (const side of [-1, 1]) for (const back of [true, false]) {
      corner.copy(spot).addScaledVector(ahead, back ? 2.63 : -1.58).addScaledVector(right, side * 1.3).setY(back ? 2.54 : .06).project(camera);
      outside = Math.max(outside, Math.abs(corner.x) - .91, corner.y - .74, -corner.y - .87);
    }
    const score = Math.min(3, clear) - 8 * crowding + 32 * Math.min(0, fittingSpace) - distance * .14 - Math.abs(screen.x) * .75 - 16 * outside +
      .8 * dirt - 2.5 * Math.sqrt(stalks);
    if (score > most) { most = score; best.copy(spot); }
  }
  return best;
}

// ---- A fighter takes a gift
export function walkToGift(f: Entity, gift: GiftId) {
  const lift = liftOf(f), offer = Lift.has(lift) && liftSelectable(Lift, lift) ? offerOf(Lift, lift, gift) : -1;
  if (offer < 0 || GiftWalk.has(f) || owns(f, gift) || !isStanding(f)) return;
  const offset = Lift.offers.offset[offer];
  GiftWalk.add(f, { gift, stand: giftStand(Lift, lift, gift, offset), mark: giftMark(Lift, lift, gift, offset) });
  fx.giftChosen(f, gift);
}
export function cancelPickup(f: Entity) {
  if (!GiftWalk.has(f)) return;
  const gift = GiftWalk.gift.of(f), claimed = GiftWalk.claimed[f];
  GiftWalk.remove(f);
  if (!claimed) fx.giftDropped(f, gift);
}

// Around the open shaft and between the trees. A route is only kept to save
// time: the same clearing and the same goal always give the same one.
const routes: { key: string; country: Country; way: Navigation }[] = [];
const opening = new Vector3();
function wayTo(f: Entity, goal: Vector3) {
  const country = land();
  liftOpening(Lift, liftOf(f), opening);
  let key = [opening.x, opening.z, goal.x, goal.z].join();
  for (const e of scarred) if (Scarred.felled.on[e]) key += `;${Scarred.column[e]},${Scarred.row[e]}`;
  let route = routes.find(known => known.key === key && known.country === country);
  if (!route) {
    const { x: hx, z: hz } = opening;
    const way = new Navigation((x, z, r) => Math.hypot(x - hx, z - hz) > 1.16 + r && wood.open(x, z, r), .47);
    routes.unshift(route = { key, country, way });
    if (routes.length > 8) routes.pop();
  }
  return route.way.direction(Position.x[f], Position.z[f], goal.x, goal.z);
}

const beside = new Vector3();
// Walks the fighter up to the cloth and puts the gift on them. The screen poses
// their hands from the time since they got there.
export function approachPickup(f: Entity, dt: number) {
  if (!GiftWalk.has(f)) return;
  const at = Position.at(f), motion = Runner.motion.at(f), velocity = Runner.velocity.at(f), lift = liftOf(f);
  if (!Lift.has(lift)) { cancelPickup(f); return; }
  const gift = GiftWalk.gift.of(f), stand = GiftWalk.stand.at(f), mark = GiftWalk.mark.at(f), distance = Math.hypot(stand.x - at.x, stand.z - at.z);
  if (GiftWalk.elapsed[f] < 0 && (distance > .075 || velocity.length() > .18)) {
    motion.copy(wayTo(f, stand)).multiplyScalar(Math.min(1.48, distance * 5) / sprintSpeed);
    return;
  }
  motion.set(0, 0);
  // The collar isn't for them. They turn to whoever it is for.
  const forDog = gift === "dog-collar", turned = forDog && GiftWalk.elapsed[f] >= collaring.lifted;
  if (turned) collarSpot(f, beside); else beside.copy(mark);
  const toward = heading(beside.x - at.x, beside.z - at.z);
  face(f, toward, 1 - Math.exp(-dt * (turned ? 6 : 14)));
  if (Math.abs(turnTo(Facing.yaw[f], toward)) > .19) return;
  if (forDog && GiftWalk.elapsed[f] >= collaring.awaited && !houndWaits(f)) return;
  const before = GiftWalk.elapsed[f];
  GiftWalk.elapsed[f] = Math.max(0, before) + dt;
  if (forDog && before < collaring.called && GiftWalk.elapsed[f] >= collaring.called) fetchHound(f);
  const { claimAt, doneAt } = fittingTimes[gift];
  if (!GiftWalk.claimed[f] && GiftWalk.elapsed[f] >= claimAt) {
    if (!claimGift(Lift, lift, gift)) { cancelPickup(f); return; }
    GiftWalk.claimed[f] = 1;
    grant(f, gift);
    fx.giftTaken(f, gift);
  }
  if (GiftWalk.elapsed[f] >= doneAt) GiftWalk.remove(f);
}

// ---- Healing
export function startRefill(f: Entity, reason: Parameters<typeof beginRefill>[4], target = maxHealth) {
  const health = healthOf(f);
  if (health <= 0 || health >= target || Refill.has(f)) return;
  Refill.add(f);
  beginRefill(Refill, f, health, target, reason);
}
export function finishRefill(f: Entity) { Refill.remove(f); }

// Somebody who wears the sanguine amethyst has killed. Without a name, the
// blood belongs to nobody's blow, and every amethyst drinks from it.
export function drawBlood(who?: Entity) {
  for (const f of everyFighter()) {
    if ((who && f !== who) || healthOf(f) <= 0 || !owns(f, "sanguine-amethyst")) continue;
    DrawnBlood.ensure(f);
    push(DrawnBlood.kills, f, { at: now });
  }
}
function drink(f: Entity) {
  if (!DrawnBlood.has(f)) return;
  // Nothing returns to the dead.
  if (healthOf(f) <= 0) { DrawnBlood.remove(f); return; }
  const { kills, drunk } = DrawnBlood;
  let points = 0;
  for (let k = kills.count[f] - 1; k >= 0; k--) {
    const at = kills.at[f * kills.room + k], returned = vitalityReturned(now - at);
    points += returned - vitalityReturned(drunk[f] - at);
    if (returned >= vitalityPerKill) drop(kills, f, k);
  }
  drunk[f] = now;
  if (!kills.count[f]) DrawnBlood.remove(f);
  const gain = Math.min(maxHealth - healthOf(f), points);
  if (gain <= 0) return;
  if (Refill.has(f)) creditRefill(Refill, f, gain);
  Health.left[f] += gain;
  if (healthOf(f) >= maxHealth) finishRefill(f);
}
export function stepRefill(f: Entity, dt: number) {
  drink(f);
  if (!Refill.has(f)) return;
  Refill.age[f] += dt;
  // The fairy is still on her way to a shoulder.
  if (!refillPhase(Refill, f)) return;
  Health.left[f] = Math.min(maxHealth, refillLevel(Refill, f));
  if (refillPhase(Refill, f) >= 1) finishRefill(f);
}
