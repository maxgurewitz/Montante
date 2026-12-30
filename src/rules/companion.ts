import { Vector2 } from "three";
import { rageAttackRate } from "../motion";
import { liftSelectable } from "../keeperVisit";
import { fixtureOf } from "./fixtures";
import { beginSpin, braceForBombs, fly, plunge, spin, usePistol } from "./companionGifts";
import { between, type Foe, foesOf, gap, halt, toward } from "./companionSenses";
import type { Entity } from "./ecs";
import { healthOf, isOffBalance, isStanding, liftOf, mateOf, owns, swingOf } from "./fighter";
import { face, heading } from "./footing";
import { grizzlyLandsIn, grizzlyLives } from "./grizzly";
import { sharingGifts } from "./gifts";
import { type Act, type Input, viewOf } from "./input";
import { roll } from "./luck";
import { arena, Companion, Downed, Facing, fighterAt, GiftWalk, Health, Leaping, LeapMemory, Lift, Position, Rage, Run, type Seat, seatOf,
  Study, Whirling } from "./schema";
import { approaching } from "./shots";
import { now, step } from "./time";

// Plays the second fighter with the same controls as a person: a direction to
// walk, a direction to swing, a leap, a gift to take, and whatever each gift
// adds to that (companionGifts.ts). It sees only what is on the field, and
// thinks on every tick, so every machine that plays a tick gives it the same
// thoughts.
const incoming = new Vector2();
// The grafted point is a blade's half longer. Let them come no closer than that.
const reachOf = (f: Entity) => owns(f, "grafted-point") ? 2.6 : 1.75;

export function companionInput(seat: Seat): Input {
  const f = fighterAt(seat), partner = mateOf(f), acts: Act[] = [];
  Companion.hold[f] = 0;
  if (!isStanding(f) || !partner || Run.stage.of(arena) === "falling") halt(f);
  else {
    chooseGift(f, acts);
    think(f, partner, acts);
  }
  return { x: Companion.x[f], z: Companion.z[f], jump: Companion.hold[f] === 1, acts };
}

// Look over the cloth for a moment, then take whatever seems nice.
function chooseGift(f: Entity, acts: Act[]) {
  const lift = liftOf(f);
  if (!Lift.has(lift)) { Companion.dawdle[f] = 0; return; }
  if (!liftSelectable(Lift, lift) || GiftWalk.has(f) || (Companion.dawdle[f] += step) <= 1.6) return;
  Companion.dawdle[f] = 0;
  const { offers } = Lift, chosen = lift * offers.room + Math.floor(roll(f) * offers.count[lift]);
  acts.push({ k: "take", gift: offers.gift.of(chosen) });
}

function swing(f: Entity, foe: Foe, acts: Act[]) {
  Companion.heading[f] = heading(foe.x - Position.x[f], foe.z - Position.z[f]);
  // Armbands quicken the arm, and the wait between two cuts with it.
  Companion.rest[f] = (.16 + .42 * roll(f)) / (Rage.has(f) ? rageAttackRate(Rage, f, now) : 1);
  acts.push({ k: "strike", heading: Companion.heading[f] });
}

function think(f: Entity, partner: Entity, acts: Act[]) {
  const at = Position.at(f), mate = Position.at(partner), foes = foesOf(f, at), swinging = swingOf(f) >= 0;
  Companion.rest[f] = Math.max(0, Companion.rest[f] - step);
  Companion.evading[f] = Math.max(0, Companion.evading[f] - step);
  if ((Companion.flankFor[f] -= step) <= 0) {
    Companion.flank[f] = roll(f) < .5 ? -1 : 1;
    Companion.flankFor[f] = 1.6 + 2.4 * roll(f);
  }
  const flank = Companion.flank[f];
  if (isOffBalance(f) || GiftWalk.has(f)) { halt(f); return; }
  // Standing beside a fallen partner wakes them, and nothing comes before that.
  const down = Downed.has(partner), post = down ? mate : undefined, apart = between(at, mate);
  if (Whirling.has(f)) { spin(f, foes, post, acts); return; }
  if (Leaping.has(f)) { fly(f, foes, post, acts); return; }
  Companion.plunging[f] = 0;

  // Get out of the way of a blow it has noticed. It misreads about one in
  // three, so it takes hits like anyone else.
  const danger = foes.find(foe => foe.huntsMe && foe.landsIn !== undefined && foe.landsIn < .30 && gap(at, foe) < 2.2);
  if (!danger) Companion.judged[f] = 0;
  else if (Companion.judged[f] !== danger.id) {
    Companion.judged[f] = danger.id;
    Companion.dodges[f] = Number(roll(f) < .68);
  }
  // Once they are half awake it costs less to take a plain blow than to leave
  // them. A boss would only throw the two apart.
  const stays = down && Downed.revival[partner] > .5 && healthOf(f) > 35;
  if (danger && Companion.dodges[f] && !swinging && (!stays || danger.boss)) {
    const dx = at.x - danger.x, dz = at.z - danger.z;
    toward(f, dx * .35 - dz * flank, dz * .35 + dx * flank);
    if (Companion.evading[f] === 0 && now >= LeapMemory.next[f]) {
      Companion.evading[f] = .7;
      acts.push({ k: "leap" });
    }
    return;
  }
  if (Companion.evading[f] > .35 && !down) return;
  // A shot in the air that will pass close by.
  if (approaching(at, .55, incoming)) {
    toward(f, -incoming.y * flank, incoming.x * flank);
    return;
  }

  // The gifts, while there is a use for them.
  beginSpin(f, foes, post, acts);
  if (!down && braceForBombs(f, foes, acts)) return;
  if (usePistol(f, foes, post, acts)) return;

  // Finish what is close, share out the pack, and guard a fallen partner. With
  // the amethyst, one that is nearly dead is a drink.
  const thirsty = owns(f, "sanguine-amethyst") && healthOf(f) < 70;
  let foe: Foe | undefined, least = Infinity;
  for (const each of foes) {
    const near = between(each, mate);
    const cost = between(at, each) + (each.huntsMe ? -1.2 : 0) + (thirsty && Health.left[each.id] <= 1 ? -1.4 : 0) + (down ? .8 * near : apart > 13 ? near : 0);
    if (cost < least) { least = cost; foe = each; }
  }
  const range = reachOf(f);
  // Swing at whatever comes near without walking away from the body.
  if (down) {
    // Slow down in time, or feathered boots carry them past.
    if (apart > 1.15) toward(f, mate.x - at.x, mate.z - at.z, Math.min(1, .3 + apart * (owns(f, "feathered-moccasins") ? .1 : .25)));
    else halt(f);
    if (foe && !swinging && gap(at, foe) < range) swing(f, foe, acts);
    return;
  }
  // With nothing to fight, stand at the partner's right hand.
  const study = !!fixtureOf(Study.fixture.of(arena)).sun, waits = study || Run.stage.of(arena) === "waiting" || sharingGifts() || apart > 5;
  if (foe && (between(at, foe) < 15 || !waits)) {
    const distance = gap(at, foe), dx = foe.x - at.x, dz = foe.z - at.z, resting = Companion.rest[f] > 0;
    if (distance > range) {
      if (plunge(f, foes, acts)) return;
      // Curve in rather than running straight down the line of its attack.
      const curve = distance < 6.5 ? .34 * flank : 0;
      toward(f, dx - dz * curve, dz + dx * curve);
    } else if (swinging) toward(f, -dz * flank, dx * flank, .45);
    else if (resting) toward(f, -dx * .55 - dz * flank, -dz * .55 + dx * flank, .8);
    if (distance < range + .55 && !swinging && !resting) swing(f, foe, acts);
    return;
  }
  if (!waits) { halt(f); return; }
  // Where the clothes are looked at they stand closer, and stay there while the view goes round.
  const yaw = study ? Facing.yaw[partner] : viewOf(seatOf(partner)).yaw, aside = study ? 1.6 : 2.5;
  const dx = mate.x + aside * Math.cos(yaw) - at.x, dz = mate.z - aside * Math.sin(yaw) - at.z, distance = Math.hypot(dx, dz);
  if (distance > (study ? .2 : .55)) toward(f, dx, dz, Math.min(1, .28 + distance * .16));
  else {
    halt(f);
    if (study) face(f, Facing.yaw[partner], .12);
  }
}
