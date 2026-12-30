import { cyclopsLandsIn, cyclopsLives } from "./cyclops";
import { Vector2, type Vector3 } from "three";
import { bestiary, strikeBeat } from "../bestiary";
import { liftSelectable } from "../keeperVisit";
import { chimeraLandsIn, chimeraLives } from "./chimera";
import type { Entity } from "./ecs";
import { isOffBalance, isStanding, liftOf, mateOf, swingOf } from "./fighter";
import { heading } from "./footing";
import { sharingGifts } from "./gifts";
import { type Act, type Input, viewOf } from "./input";
import { roll } from "./luck";
import { cyclops, arena, Attacking, BossStory, chimera, Companion, Crawler, Downed, Enemy, fighterAt, GiftWalk, Leaping, LeapMemory, Lift,
  living, Lunging, Melee, PartOf, Position, Run, type Seat, seatOf } from "./schema";
import { approaching } from "./shots";
import { now, step } from "./time";
import { chimeraSize } from "../chimeraRig";

// Plays the second fighter with the same controls as a person: a direction to
// walk, a direction to swing, a leap, and a gift to take. It sees only what is
// on the field, and thinks on every tick, so every machine that plays a tick
// gives it the same thoughts.
type Spot = { x: number; z: number };
type Foe = Spot & {
  id: Entity;
  radius: number;
  // Seconds until its current attack lands. Undefined while it isn't attacking.
  landsIn?: number;
  huntsMe: boolean;
};

const reach = 1.75, incoming = new Vector2();

function foesOf(f: Entity, at: Vector3) {
  const foes: Foe[] = [];
  for (const e of living.enemies) {
    const { x, z } = Position.at(e), form = Enemy.form[e], { size, recoverAt, contactAt, attackTime } = bestiary[form];
    // Shots are dodged on their way, not while they are drawn.
    const beat = Melee.has(e) ? strikeBeat(form, Attacking.cycle[e]) : undefined;
    foes.push({ id: e, x, z, radius: .42 * size, huntsMe: Enemy.prey[e] === f,
      landsIn: beat && beat.phase < recoverAt ? Math.max(0, (contactAt - beat.phase) * attackTime * beat.span) : undefined });
  }
  const huntsMe = BossStory.prey[arena] === f;
  if (chimeraLives()) {
    const { x, z } = Position.at(chimera);
    foes.push({ id: chimera, x, z, radius: 1.15 * chimeraSize, huntsMe, landsIn: chimeraLandsIn() });
  }
  if (cyclopsLives()) {
    const { x, z } = Position.at(cyclops);
    foes.push({ id: cyclops, x, z, radius: 1.35, huntsMe, landsIn: cyclopsLandsIn() });
  }
  for (const e of living.crawlers) {
    const windup = Lunging.windup[e], age = Lunging.age[e], lunges = Lunging.has(e) && age < windup + .2;
    let near = 0, best = Infinity;
    for (const ring of PartOf.from(e)) {
      const distance = Position.at(ring).distanceToSquared(at);
      if (distance < best) { best = distance; near = ring; }
    }
    foes.push({ id: e, x: Position.x[near], z: Position.z[near], radius: .5 * Crawler.scale[e], huntsMe,
      landsIn: lunges ? Math.max(0, windup - age) : undefined });
  }
  return foes;
}

export function companionInput(seat: Seat): Input {
  const f = fighterAt(seat), partner = mateOf(f), acts: Act[] = [];
  if (!isStanding(f) || !partner || Run.stage.of(arena) === "falling") halt(f);
  else {
    chooseGift(f, acts);
    think(f, partner, acts);
  }
  return { x: Companion.x[f], z: Companion.z[f], jump: false, acts };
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

const halt = (f: Entity) => { Companion.x[f] = Companion.z[f] = 0; };
function toward(f: Entity, dx: number, dz: number, pace = 1) {
  const length = Math.hypot(dx, dz) || 1;
  Companion.x[f] = dx / length * pace;
  Companion.z[f] = dz / length * pace;
}
function swing(f: Entity, foe: Foe, acts: Act[]) {
  Companion.heading[f] = heading(foe.x - Position.x[f], foe.z - Position.z[f]);
  Companion.rest[f] = .16 + .42 * roll(f);
  acts.push({ k: "strike", heading: Companion.heading[f] });
}

function think(f: Entity, partner: Entity, acts: Act[]) {
  const at = Position.at(f), mate = Position.at(partner), foes = foesOf(f, at), swinging = swingOf(f) >= 0, airborne = Leaping.has(f);
  Companion.rest[f] = Math.max(0, Companion.rest[f] - step);
  Companion.evading[f] = Math.max(0, Companion.evading[f] - step);
  if ((Companion.flankFor[f] -= step) <= 0) {
    Companion.flank[f] = roll(f) < .5 ? -1 : 1;
    Companion.flankFor[f] = 1.6 + 2.4 * roll(f);
  }
  const flank = Companion.flank[f];
  if (isOffBalance(f) || GiftWalk.has(f)) { halt(f); return; }
  const from = (p: Spot) => Math.hypot(p.x - at.x, p.z - at.z), apart = from(mate), down = Downed.has(partner);

  // Get out of the way of a blow it has noticed. It misreads about one in
  // three, so it takes hits like anyone else.
  const danger = foes.find(foe => foe.huntsMe && foe.landsIn !== undefined && foe.landsIn < .30 && from(foe) < foe.radius + 2.2);
  if (!danger) Companion.judged[f] = 0;
  else if (Companion.judged[f] !== danger.id) {
    Companion.judged[f] = danger.id;
    Companion.dodges[f] = Number(roll(f) < .68);
  }
  if (danger && Companion.dodges[f] && !airborne && !swinging) {
    const dx = at.x - danger.x, dz = at.z - danger.z;
    toward(f, dx * .35 - dz * flank, dz * .35 + dx * flank);
    if (Companion.evading[f] === 0 && now >= LeapMemory.next[f]) {
      Companion.evading[f] = .7;
      acts.push({ k: "leap" });
    }
    return;
  }
  if (Companion.evading[f] > .35) return;
  // A shot in the air that will pass close by.
  if (!airborne && approaching(at, .55, incoming)) {
    toward(f, -incoming.y * flank, incoming.x * flank);
    return;
  }

  // Finish what is close, share out the pack, and guard a fallen partner.
  let foe: Foe | undefined, least = Infinity;
  for (const each of foes) {
    const near = Math.hypot(each.x - mate.x, each.z - mate.z);
    const cost = from(each) + (each.huntsMe ? -1.2 : 0) + (down ? .8 * near : apart > 13 ? near : 0);
    if (cost < least) { least = cost; foe = each; }
  }
  // Standing beside a fallen partner revives them. Swing at whatever comes
  // near without walking away from the body.
  if (down) {
    if (apart > 1.15) toward(f, mate.x - at.x, mate.z - at.z);
    else halt(f);
    if (foe && !swinging && from(foe) < foe.radius + reach) swing(f, foe, acts);
    return;
  }
  // With nothing to fight, stand at the partner's right hand.
  const waits = Run.stage.of(arena) === "waiting" || sharingGifts() || apart > 5;
  if (foe && (from(foe) < 15 || !waits)) {
    const distance = from(foe), dx = foe.x - at.x, dz = foe.z - at.z, range = foe.radius + reach, resting = Companion.rest[f] > 0;
    if (distance > range) {
      // Curve in rather than running straight down the line of its attack.
      const curve = distance < 7 ? .34 * flank : 0;
      toward(f, dx - dz * curve, dz + dx * curve);
    } else if (swinging) toward(f, -dz * flank, dx * flank, .45);
    else if (resting) toward(f, -dx * .55 - dz * flank, -dz * .55 + dx * flank, .8);
    if (distance < range + .55 && !swinging && !resting) swing(f, foe, acts);
    return;
  }
  if (!waits) { halt(f); return; }
  const { yaw } = viewOf(seatOf(partner));
  const dx = mate.x + 2.5 * Math.cos(yaw) - at.x, dz = mate.z - 2.5 * Math.sin(yaw) - at.z, distance = Math.hypot(dx, dz);
  if (distance > .55) toward(f, dx, dz, Math.min(1, .28 + distance * .16));
  else halt(f);
}
