import { MathUtils, Vector3 } from "three";
import { pointStandZ } from "./greatsword";
import { clothLength, clothZ } from "./rewardCanvas";
import { type Columns, list, maybeName, num, push, vec3, name } from "./rules/columns";
import { step } from "./rules/time";
import { groundY } from "./world";

// The keeper's visit, from the first tremor to the closed ground. Everything
// about it follows from how long they have been here, and since when they have
// been packing up. The rules keep both numbers, and the screen poses from them.

export const giftIds = ["feathered-moccasins", "feather-cloak", "sanguine-amethyst", "gale-gloves", "wheellock", "cinder-bombs",
  "berserker-armbands", "grafted-point", "dog-collar"] as const;
export type GiftId = typeof giftIds[number];
// Still being worked on. They stay with whoever has them.
export const pausedGifts: ReadonlySet<GiftId> = new Set(["berserker-armbands", "dog-collar"]);
// These bring controls of their own. The keeper holds them back until a boss has fallen.
export const complexGifts: ReadonlySet<GiftId> = new Set(["gale-gloves", "wheellock", "cinder-bombs"]);
// Up to three that aren't owned yet, one of which can be asked for.
export function drawGifts(owned: { has(gift: GiftId): boolean }, dice: () => number, wanted?: GiftId, simpleOnly = false) {
  const left = giftIds.filter(gift => !owned.has(gift) && !pausedGifts.has(gift) && !(simpleOnly && complexGifts.has(gift)));
  for (let i = left.length - 1; i > 0; i--) {
    const j = Math.floor(dice() * (i + 1));
    [left[i], left[j]] = [left[j], left[i]];
  }
  const offer = left.slice(0, 3);
  if (wanted && left.includes(wanted) && !offer.includes(wanted)) offer[Math.floor(dice() * offer.length)] = wanted;
  return offer;
}

export const liftRadius = 1.19, liftRoof = 2.68;
export const hatchZ = -1.53, nearEdgeZ = clothZ + clothLength;
// Leave room to walk up to the cloth's nearest edge even if the fighter stays
// still through the reveal.
export const openingDistance = nearEdgeZ + 1.75, openingLiftDistance = openingDistance - hatchZ;
export const liftStartsAt = .32, liftRattle = .018;
// Allow a beat to find the undisturbed ground. A late music download must
// never leave the lift waiting underground.
const victoryHold = 1.8, maxVictoryHold = 3.5;
// Reach into the coat as the last crawl settles, draw the roll through the
// opening, then swing it down to the ground and push it open.
export const unpacking = { reach: 4.80, grip: 5.36, drawn: 6.10, placed: 7.00, open: 8.31, present: 8.16, presented: 8.71 };
export const packing = { grip: .55, rolled: 1.83, tuck: 2.82, stowed: 3.48, back: 3.57,
  inside: 5.50, close: 5.58, shut: 6.34, descend: 6.40, buried: 8.40 };
export const offerReadyAt = 8.53;
const emptyRetreatAt = 9.82;

const ease = MathUtils.smootherstep;
export const liftHeight = (age: number, retreat = -1) =>
  ease(age, liftStartsAt, 2.51) * (1 - ease(retreat, packing.descend, packing.buried));
export const liftTremble = (age: number, lift: number) =>
  (ease(age, 0, .15) * (1 - ease(age, .45, .75)) + Math.sin(lift * Math.PI) * .40) * liftRattle * Math.sin(age * 47);
const soilRise = (age: number, retreat = -1) => {
  const lift = liftHeight(age, retreat);
  return Math.max(0, lift * liftRoof + liftTremble(age, lift));
};
// The opening shot is held until the soil travels past its first tremble.
const stirsAt = (() => { let age = 0; while (soilRise(age) <= liftRattle) age += step; return age; })();

export const keeperVisit = {
  at: vec3(), yaw: num(),
  // "victory" follows a boss, and "opening" holds the camera and the fighter.
  arrival: name("opening", "sharing", "victory"), waited: num(),
  age: num(), retreat: num(-1),
  offers: list({ gift: name(...giftIds), offset: num() }, 3), claimed: maybeName(...giftIds),
};
export type KeeperVisit = Columns<typeof keeperVisit>;

// Nothing has moved yet: the victory has its moment first.
export function liftWaiting(lift: KeeperVisit, e: number) { return lift.arrival.of(e) === "victory" && lift.age[e] === 0; }
export function holdingOpeningShot(lift: KeeperVisit, e: number) { return lift.arrival.of(e) === "opening" && lift.age[e] < stirsAt; }
export function liftEmpty(lift: KeeperVisit, e: number) { return lift.offers.count[e] === 0; }
export function liftSelectable(lift: KeeperVisit, e: number) { return lift.age[e] >= offerReadyAt && lift.retreat[e] < 0 && !liftEmpty(lift, e); }
export function liftGuiding(lift: KeeperVisit, e: number) { return lift.retreat[e] < 0 && lift.age[e] > unpacking.placed - .31; }
export function liftDescending(lift: KeeperVisit, e: number) { return lift.retreat[e] >= packing.descend; }
export function liftFinished(lift: KeeperVisit, e: number) { return lift.retreat[e] >= packing.buried + .18; }

export function advanceLift(lift: KeeperVisit, e: number, dt: number, victoryPlaying: boolean) {
  if (liftWaiting(lift, e)) {
    lift.waited[e] += dt;
    const hold = victoryPlaying ? maxVictoryHold : victoryHold;
    if (lift.waited[e] <= hold) return;
    dt = Math.min(dt, lift.waited[e] - hold);
  }
  lift.age[e] += dt;
  if (lift.retreat[e] >= 0) lift.retreat[e] += dt;
  else if (liftEmpty(lift, e) && lift.age[e] > emptyRetreatAt) lift.retreat[e] = 0;
}
export function layGifts(lift: KeeperVisit, e: number, gifts: readonly GiftId[]) {
  lift.offers.count[e] = 0;
  for (const [i, gift] of gifts.entries()) push(lift.offers, e, { gift, offset: (i + .5 - gifts.length / 2) * 2.24 / gifts.length });
}
// Which of the offers it is, or -1.
export function offerOf({ offers }: KeeperVisit, e: number, gift: GiftId) {
  for (let k = e * offers.room, end = k + offers.count[e]; k < end; k++) if (offers.gift.of(k) === gift) return k;
  return -1;
}
export function claimGift(lift: KeeperVisit, e: number, gift: GiftId) {
  if (!liftSelectable(lift, e) || offerOf(lift, e, gift) < 0) return false;
  lift.claimed.set(e, gift);
  lift.retreat[e] = 0;
  return true;
}
// Somebody has waited long enough. The keeper packs up without a choice.
export function withdrawLift(lift: KeeperVisit, e: number) { if (liftSelectable(lift, e)) lift.retreat[e] = 0; }

// From the keeper's own frame, whose cloth lies towards +Z, to the field.
export function liftLocal(lift: KeeperVisit, e: number, x: number, y: number, z: number, out = new Vector3()) {
  const c = Math.cos(lift.yaw[e]), s = Math.sin(lift.yaw[e]);
  return out.set(lift.at.x[e] + x * c + z * s, groundY + y, lift.at.z[e] - x * s + z * c);
}
export function liftOpening(lift: KeeperVisit, e: number, out?: Vector3) { return liftLocal(lift, e, 0, 0, hatchZ, out); }
export function giftMark(lift: KeeperVisit, e: number, gift: GiftId, offset: number, out?: Vector3) { return liftLocal(lift, e, offset, .142, giftZ(gift), out); }
// Where a fighter stands to put it on.
export function giftStand(lift: KeeperVisit, e: number, gift: GiftId, offset: number, out?: Vector3) {
  return gift === "grafted-point" ? liftLocal(lift, e, offset - .075, 0, pointStandZ, out) : liftLocal(lift, e, offset + .12, 0, 1.51, out);
}

export const giftZ = (gift: GiftId) => gift === "grafted-point" ? .98 : 1.08;

// ---- Putting a gift on
// Each of a pair is drawn on separately, and gloves need the sword put down.
export const fitting = { half: 1.80, fastened: 1.36, gloveSetDown: .72, cloakFastened: 2.12, beltFastened: 1.92, belted: 2.35 };
// The collar is lifted off the cloth, and then its fighter waits for the dog. It
// goes over the dog's head and is fastened, and there is time for a pat.
export const collaring = { called: .30, lifted: 1.15, awaited: 1.55, kneeling: 2.20, slipped: 2.78, fastened: 2.95, patted: 3.75, done: 4.35 };
const pair = (setDown = 0) => ({ claimAt: setDown + fitting.half + fitting.fastened, doneAt: 2 * setDown + 2 * fitting.half + .32 });
const belt = { claimAt: fitting.beltFastened, doneAt: fitting.belted };
// When the gift is the fighter's own, and when their hands are free again.
export const fittingTimes: Readonly<Record<GiftId, { claimAt: number; doneAt: number }>> = {
  "feathered-moccasins": pair(), "gale-gloves": pair(fitting.gloveSetDown), "berserker-armbands": pair(),
  "feather-cloak": { claimAt: fitting.cloakFastened, doneAt: 2.56 }, "wheellock": belt, "cinder-bombs": belt,
  "sanguine-amethyst": { claimAt: 1.33, doneAt: 1.65 }, "grafted-point": { claimAt: 1.30, doneAt: 2.08 },
  "dog-collar": { claimAt: collaring.fastened, doneAt: collaring.done },
};
