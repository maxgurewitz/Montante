import { MathUtils, Vector3 } from "three";
import { pointStandZ } from "./greatsword";
import { clothLength, clothZ } from "./rewardCanvas";
import { choice, group, list, num, oneOf, struct, vec3 } from "./rules/columns";
import { step } from "./rules/time";
import { groundY } from "./world";

// The keeper's visit, from the first tremor to the closed ground. Everything
// about it follows from how long they have been here, and since when they have
// been packing up. The rules keep both numbers, and the screen poses from them.

export const giftIds = ["feathered-moccasins", "feather-cloak", "sanguine-amethyst", "gale-gloves", "wheellock", "cinder-bombs",
  "berserker-armbands", "grafted-point"] as const;
export type GiftId = typeof giftIds[number];
// Still being worked on. They stay with whoever has them.
export const pausedGifts: ReadonlySet<GiftId> = new Set(["berserker-armbands"]);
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

export class KeeperVisit extends struct({
  at: vec3(), yaw: num(),
  // "victory" follows a boss, and "opening" holds the camera and the fighter.
  arrival: choice("opening", "sharing", "victory"), waited: num(),
  age: num(), retreat: num(-1),
  offers: list(group({ gift: choice(...giftIds), offset: num() }), 3), claimed: oneOf(...giftIds),
}) {
  // Nothing has moved yet: the victory has its moment first.
  get waiting() { return this.arrival === "victory" && this.age === 0; }
  get holdingOpeningShot() { return this.arrival === "opening" && this.age < stirsAt; }
  get empty() { return this.offers.length === 0; }
  get selectable() { return this.age >= offerReadyAt && this.retreat < 0 && !this.empty; }
  get guiding() { return this.retreat < 0 && this.age > unpacking.placed - .31; }
  get descending() { return this.retreat >= packing.descend; }
  get finished() { return this.retreat >= packing.buried + .18; }
  get soilRise() { return soilRise(this.age, this.retreat); }

  advance(dt: number, victoryPlaying: boolean) {
    if (this.waiting) {
      this.waited += dt;
      const hold = victoryPlaying ? maxVictoryHold : victoryHold;
      if (this.waited <= hold) return;
      dt = Math.min(dt, this.waited - hold);
    }
    this.age += dt;
    if (this.retreat >= 0) this.retreat += dt;
    else if (this.empty && this.age > emptyRetreatAt) this.retreat = 0;
  }
  lay(gifts: readonly GiftId[]) {
    this.offers.clear();
    for (const [i, gift] of gifts.entries()) this.offers.push({ gift, offset: (i + .5 - gifts.length / 2) * 2.24 / gifts.length });
  }
  offer(gift: GiftId) { return this.offers.find(offer => offer.gift === gift); }
  claim(gift: GiftId) {
    if (!this.selectable || !this.offer(gift)) return false;
    this.claimed = gift;
    this.retreat = 0;
    return true;
  }
  // Somebody has waited long enough. The keeper packs up without a choice.
  withdraw() { if (this.selectable) this.retreat = 0; }

  // From the keeper's own frame, whose cloth lies towards +Z, to the field.
  local(x: number, y: number, z: number, out = new Vector3()) {
    const c = Math.cos(this.yaw), s = Math.sin(this.yaw);
    return out.set(this.at.x + x * c + z * s, groundY + y, this.at.z - x * s + z * c);
  }
  opening(out?: Vector3) { return this.local(0, 0, hatchZ, out); }
  mark(gift: GiftId, offset: number, out?: Vector3) { return this.local(offset, .142, giftZ(gift), out); }
  // Where a fighter stands to put it on.
  stand(gift: GiftId, offset: number, out?: Vector3) {
    return gift === "grafted-point" ? this.local(offset - .075, 0, pointStandZ, out) : this.local(offset + .12, 0, 1.51, out);
  }
}
export const giftZ = (gift: GiftId) => gift === "grafted-point" ? .98 : 1.08;

// ---- Putting a gift on
// Each of a pair is drawn on separately, and gloves need the sword put down.
export const fitting = { half: 1.80, fastened: 1.36, gloveSetDown: .72, cloakFastened: 2.12, beltFastened: 1.92, belted: 2.35 };
const pair = (setDown = 0) => ({ claimAt: setDown + fitting.half + fitting.fastened, doneAt: 2 * setDown + 2 * fitting.half + .32 });
const belt = { claimAt: fitting.beltFastened, doneAt: fitting.belted };
// When the gift is the fighter's own, and when their hands are free again.
export const fittingTimes: Readonly<Record<GiftId, { claimAt: number; doneAt: number }>> = {
  "feathered-moccasins": pair(), "gale-gloves": pair(fitting.gloveSetDown), "berserker-armbands": pair(),
  "feather-cloak": { claimAt: fitting.cloakFastened, doneAt: 2.56 }, "wheellock": belt, "cinder-bombs": belt,
  "sanguine-amethyst": { claimAt: 1.33, doneAt: 1.65 }, "grafted-point": { claimAt: 1.30, doneAt: 2.08 },
};
