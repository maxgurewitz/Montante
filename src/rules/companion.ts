import { Vector2 } from "three";
import { bestiary, strikeBeat } from "../bestiary";
import { livingChimera } from "./chimera";
import type { Entity } from "./ecs";
import { fighterIn, type Fighter } from "./fighter";
import { heading } from "./footing";
import { sharingGifts } from "./gifts";
import { viewOf, type Act, type Input } from "./input";
import { roll } from "./luck";
import { arena, Attacking, BossStory, chimera, Companion, Crawler, Enemy, living, Lunging, PartOf, place, Run, type Seat } from "./schema";
import { approaching } from "./shots";
import { now, step } from "./time";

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
type Mind = NonNullable<ReturnType<typeof Companion.get>>;

const reach = 1.75, incoming = new Vector2();

function foesOf({ id, at }: Fighter) {
  const foes: Foe[] = [];
  for (const e of living.enemies) {
    const { x, z } = place(e), { form, prey } = Enemy.of(e), attack = Attacking.get(e), { size, recoverAt, contactAt, attackTime } = bestiary[form];
    // Shots are dodged on their way, not while they are drawn.
    const beat = attack && !shoots(attack.choice) ? strikeBeat(form, attack.cycle) : undefined;
    foes.push({ id: e, x, z, radius: .42 * size, huntsMe: prey === id,
      landsIn: beat && beat.phase < recoverAt ? Math.max(0, (contactAt - beat.phase) * attackTime * beat.span) : undefined });
  }
  const { prey } = BossStory.of(arena), lion = livingChimera();
  if (lion) {
    const { x, z } = place(chimera);
    foes.push({ id: chimera, x, z, radius: 1.15 * lion.size, huntsMe: prey === id, landsIn: lion.landsIn });
  }
  for (const e of living.crawlers) {
    const lunge = Lunging.get(e), rings = PartOf.from(e).map(place);
    const { x, z } = rings.reduce((near, ring) => ring.distanceToSquared(at) < near.distanceToSquared(at) ? ring : near);
    foes.push({ id: e, x, z, radius: .5 * Crawler.of(e).scale, huntsMe: prey === id,
      landsIn: lunge && lunge.age < lunge.windup + .2 ? Math.max(0, lunge.windup - lunge.age) : undefined });
  }
  return foes;
}
const shoots = (choice: string) => choice === "spit" || choice === "bow" || choice === "throw";

export function companionInput(seat: Seat): Input {
  const f = fighterIn(seat), mind = Companion.of(f.id), partner = f.partner, acts: Act[] = [];
  if (!f.standing || !partner || Run.of(arena).stage === "falling") mind.x = mind.z = 0;
  else {
    chooseGift(f, mind, acts);
    think(f, partner, mind, acts);
  }
  // It has no screen of its own. New enemies come from beyond its partner's.
  return { x: mind.x, z: mind.z, jump: false, get view() { return viewOf(1 - seat); }, acts };
}

// Look over the cloth for a moment, then take whatever seems nice.
function chooseGift(f: Fighter, mind: Mind, acts: Act[]) {
  const { lift } = f;
  if (!lift) { mind.dawdle = 0; return; }
  if (!lift.selectable || f.giftWalk || (mind.dawdle += step) <= 1.6) return;
  mind.dawdle = 0;
  acts.push({ k: "take", gift: lift.offers.at(Math.floor(roll(f.id) * lift.offers.length))!.gift });
}

function toward(mind: Mind, dx: number, dz: number, pace = 1) {
  const length = Math.hypot(dx, dz) || 1;
  mind.x = dx / length * pace;
  mind.z = dz / length * pace;
}
function swing(f: Fighter, mind: Mind, foe: Foe, acts: Act[]) {
  mind.heading = heading(foe.x - f.at.x, foe.z - f.at.z);
  mind.rest = .16 + .42 * roll(f.id);
  acts.push({ k: "strike", heading: mind.heading });
}

function think(f: Fighter, partner: Fighter, mind: Mind, acts: Act[]) {
  const { id, at } = f, mate = partner.at, foes = foesOf(f), swinging = f.swing >= 0, airborne = !!f.leap;
  mind.rest = Math.max(0, mind.rest - step);
  mind.evading = Math.max(0, mind.evading - step);
  if ((mind.flankFor -= step) <= 0) {
    mind.flank = roll(id) < .5 ? -1 : 1;
    mind.flankFor = 1.6 + 2.4 * roll(id);
  }
  const { flank } = mind;
  if (f.offBalance || f.giftWalk) { mind.x = mind.z = 0; return; }
  const from = (p: Spot) => Math.hypot(p.x - at.x, p.z - at.z), apart = from(mate), down = !!partner.downed;

  // Get out of the way of a blow it has noticed. It misreads about one in
  // three, so it takes hits like anyone else.
  const danger = foes.find(foe => foe.huntsMe && foe.landsIn !== undefined && foe.landsIn < .30 && from(foe) < foe.radius + 2.2);
  if (!danger) mind.judged = 0;
  else if (mind.judged !== danger.id) {
    mind.judged = danger.id;
    mind.dodges = roll(id) < .68;
  }
  if (danger && mind.dodges && !airborne && !swinging) {
    const dx = at.x - danger.x, dz = at.z - danger.z;
    toward(mind, dx * .35 - dz * flank, dz * .35 + dx * flank);
    if (mind.evading === 0 && now >= f.memory.next) {
      mind.evading = .7;
      acts.push({ k: "leap" });
    }
    return;
  }
  if (mind.evading > .35) return;
  // A shot in the air that will pass close by.
  if (!airborne && approaching(at, .55, incoming)) {
    toward(mind, -incoming.y * flank, incoming.x * flank);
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
    if (apart > 1.15) toward(mind, mate.x - at.x, mate.z - at.z);
    else mind.x = mind.z = 0;
    if (foe && !swinging && from(foe) < foe.radius + reach) swing(f, mind, foe, acts);
    return;
  }
  // With nothing to fight, stand at the partner's right hand.
  const waits = Run.of(arena).stage === "waiting" || sharingGifts() || apart > 5;
  if (foe && (from(foe) < 15 || !waits)) {
    const distance = from(foe), dx = foe.x - at.x, dz = foe.z - at.z, range = foe.radius + reach;
    if (distance > range) {
      // Curve in rather than running straight down the line of its attack.
      const curve = distance < 7 ? .34 * flank : 0;
      toward(mind, dx - dz * curve, dz + dx * curve);
    } else if (swinging) toward(mind, -dz * flank, dx * flank, .45);
    else if (mind.rest > 0) toward(mind, -dx * .55 - dz * flank, -dz * .55 + dx * flank, .8);
    if (distance < range + .55 && !swinging && mind.rest === 0) swing(f, mind, foe, acts);
    return;
  }
  if (!waits) { mind.x = mind.z = 0; return; }
  const { yaw } = viewOf(partner.seat);
  const dx = mate.x + 2.5 * Math.cos(yaw) - at.x, dz = mate.z - 2.5 * Math.sin(yaw) - at.z, distance = Math.hypot(dx, dz);
  if (distance > .55) toward(mind, dx, dz, Math.min(1, .28 + distance * .16));
  else mind.x = mind.z = 0;
}
