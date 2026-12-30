import type { Vector3 } from "three";
import { bestiary, strikeBeat } from "../bestiary";
import { chimeraSize } from "../chimeraRig";
import { chimeraLandsIn, chimeraLives } from "./chimera";
import { cyclopsLandsIn, cyclopsLives } from "./cyclops";
import type { Entity } from "./ecs";
import { grizzlyLandsIn, grizzlyLives } from "./grizzly";
import { arena, Attacking, BossStory, chimera, Companion, Crawler, cyclops, Enemy, grizzly, Health, living, Lunging, Melee, PartOf, Position } from "./schema";

// What the companion can see on the field, and the legs it answers with.
export type Spot = { x: number; z: number };
export type Foe = Spot & {
  id: Entity;
  radius: number;
  // Seconds until its current attack lands. Undefined while it isn't attacking.
  landsIn?: number;
  // Whom it is after, and how fast it follows them.
  prey: Entity;
  huntsMe: boolean;
  pace: number;
  boss: boolean;
  // How many ordinary enemies it is as good as, for a blow that hits many.
  worth: number;
};

export function foesOf(f: Entity, at: Vector3) {
  const foes: Foe[] = [];
  for (const e of living.enemies) {
    const { x, z } = Position.at(e), form = Enemy.form[e], { size, recoverAt, contactAt, attackTime } = bestiary[form], prey = Enemy.prey[e];
    // Shots are dodged on their way, not while they are drawn.
    const beat = Melee.has(e) ? strikeBeat(form, Attacking.cycle[e]) : undefined;
    foes.push({ id: e, x, z, radius: .42 * size, prey, huntsMe: prey === f, pace: Enemy.pace[e], boss: false, worth: Health.left[e] > 2 ? 1.5 : 1,
      landsIn: beat && beat.phase < recoverAt ? Math.max(0, (contactAt - beat.phase) * attackTime * beat.span) : undefined });
  }
  const prey = BossStory.prey[arena], boss = { prey, huntsMe: prey === f, pace: 2, boss: true, worth: 2 };
  if (chimeraLives()) {
    const { x, z } = Position.at(chimera);
    foes.push({ ...boss, id: chimera, x, z, radius: 1.15 * chimeraSize, landsIn: chimeraLandsIn() });
  }
  if (cyclopsLives()) {
    const { x, z } = Position.at(cyclops);
    foes.push({ ...boss, id: cyclops, x, z, radius: 1.35, landsIn: cyclopsLandsIn() });
  }
  if (grizzlyLives()) {
    const { x, z } = Position.at(grizzly);
    foes.push({ ...boss, id: grizzly, x, z, radius: 3.4, landsIn: grizzlyLandsIn() });
  }
  for (const e of living.crawlers) {
    const windup = Lunging.windup[e], age = Lunging.age[e], lunges = Lunging.has(e) && age < windup + .2;
    let near = 0, best = Infinity;
    for (const ring of PartOf.from(e)) {
      const distance = Position.at(ring).distanceToSquared(at);
      if (distance < best) { best = distance; near = ring; }
    }
    foes.push({ ...boss, id: e, x: Position.x[near], z: Position.z[near], radius: .5 * Crawler.scale[e],
      landsIn: lunges ? Math.max(0, windup - age) : undefined });
  }
  return foes;
}
export const between = (a: Spot, b: Spot) => Math.hypot(a.x - b.x, a.z - b.z);
// From skin to skin, nearly.
export const gap = (at: Spot, foe: Foe) => between(at, foe) - foe.radius;

// Where it will be if it keeps after its prey. It stops at arm's length.
export function soon(foe: Foe, seconds: number): Spot {
  if (!foe.prey || foe.landsIn !== undefined) return foe;
  const prey = Position.at(foe.prey), dx = prey.x - foe.x, dz = prey.z - foe.z, far = Math.hypot(dx, dz);
  const share = Math.max(0, Math.min(foe.pace * seconds, far - 1.5 - foe.radius)) / (far || 1);
  return { x: foe.x + dx * share, z: foe.z + dz * share };
}

// ---- The left stick
export const halt = (f: Entity) => { Companion.x[f] = Companion.z[f] = 0; };
export function toward(f: Entity, dx: number, dz: number, pace = 1) {
  const length = Math.hypot(dx, dz) || 1;
  Companion.x[f] = dx / length * pace;
  Companion.z[f] = dz / length * pace;
}
