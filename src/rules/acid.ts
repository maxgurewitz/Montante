import { MathUtils, Vector2, Vector3, type Object3D } from "three";
import { vultureSpit } from "../bestiary";
import { heavyAttacks } from "../heavyAttack";
import { acidGravity, acidLife, acidRadius, fighterContact, sprayVelocity } from "../shotMotion";
import type { AcidView } from "../vultureAcid";
import { groundY } from "../world";
import { destroy, serial, spawn, type Entity } from "./ecs";
import { fx } from "./effects";
import { fighterOf, type Fighter } from "./fighter";
import { heading } from "./footing";
import { hurtFighter } from "./harm";
import { AcidStream, Attacking, Drop, drops, flying, living, place, Position, streams, Velocity } from "./schema";
import { now } from "./time";
import { wood } from "./wood";

// The vulture's acid. It leaves the bill a drop at a time, and each drop flies
// by itself, but one breath can only burn so often.

export interface AcidCues {
  // Both name a stream by its serial number.
  acidEmitted(stream: number, from: Vector3, velocity: Vector3, index: number): void;
  acidSplashed(stream: number, at: Vector3, velocity: Vector3, ground: boolean): void;
}

// Knockback lengthens the last drops' flight. Keep the damage budget of
// the original stream even when that extra travel spans another interval.
const maxHits = 1 + Math.floor((vultureSpit.count - 1) * vultureSpit.interval / vultureSpit.damageInterval);
const next = new Vector3(), along = new Vector2();

export function openStream(damage: number): Entity {
  const e = spawn(streams);
  if (e) AcidStream.add(e, { damage });
  return e;
}
export function emitDrop(stream: Entity, from: Vector3, target: Vector3, index: number) {
  const e = stream ? spawn(drops) : 0;
  if (!e) return;
  Drop.add(e, { stream, index, life: acidLife });
  Position.add(e).at.copy(from);
  fx.acidEmitted(serial(stream), from, sprayVelocity(from, target, index, Velocity.add(e).of), index);
}

export function stepAcid(dt: number) {
  for (const e of flying.drops) fall(e, dt);
  for (const e of flying.streams) {
    const flows = living.enemies.list().some(enemy => Attacking.get(enemy)?.stream === e);
    if (!flows && !flying.drops.list().some(drop => Drop.of(drop).stream === e)) destroy(e);
  }
}
function fall(e: Entity, dt: number) {
  const drop = Drop.of(e), p = place(e), v = Velocity.of(e).of, radius = acidRadius(drop.index);
  drop.life -= dt;
  if (drop.life <= 0) { destroy(e); return; }
  next.copy(p).addScaledVector(v, dt);
  next.y -= .5 * acidGravity * dt * dt;
  const floor = next.y <= groundY && next.y < p.y ? (groundY - p.y) / (next.y - p.y) : Infinity;
  const tree = wood.projectileContact(p, next, radius);
  let caught: Fighter | undefined, fighter = Infinity;
  for (const id of living.standing) {
    const f = fighterOf(id), hit = fighterContact(p, next, f.run.before, f.at, radius);
    if (hit < fighter) { fighter = hit; caught = f; }
  }
  const hit = Math.min(floor, tree, fighter);
  p.lerp(next, MathUtils.clamp(hit, 0, 1));
  v.y -= acidGravity * dt * Math.min(hit, 1);
  if (hit > 1) return;
  const stream = AcidStream.of(drop.stream);
  fx.acidSplashed(serial(drop.stream), p, v, hit === floor);
  if (fighter < tree && fighter < floor && now >= stream.nextHit && stream.hits < maxHits) {
    stream.nextHit = now + vultureSpit.damageInterval;
    // Launch once per spray. Dodging through its leading drops
    // leaves the knockdown available for the first damaging hit.
    const staggers = stream.hits === 0;
    if (hurtFighter(caught!, stream.damage, p, heading(v.x, v.z), { strength: 1, direction: along.set(v.x, v.z).normalize(),
      staggers, weight: staggers ? heavyAttacks.acid : undefined })) stream.hits++;
  }
  destroy(e);
}

// For the screen: every drop in the air. `billOf` finds the open bill of the
// bird that is on it, so the stream stays joined to it.
export function* acidViews(billOf: (bird: Entity) => Object3D | undefined): Generator<AcidView> {
  const birds = living.enemies.list().filter(e => Attacking.get(e)?.choice === "spit");
  for (const e of flying.drops) {
    const { stream, index, life } = Drop.of(e), bird = birds.find(each => Attacking.of(each).stream === stream);
    yield { slot: e - drops.first, stream: serial(stream), index, at: place(e), velocity: Velocity.of(e).of,
      age: acidLife - life, mouth: bird ? billOf(bird) : undefined };
  }
}
