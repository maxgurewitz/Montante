import { MathUtils, Vector2, Vector3, type Object3D } from "three";
import { vultureSpit } from "../bestiary";
import { heavyAttacks } from "../heavyAttack";
import { acidGravity, acidLife, acidRadius, fighterContact, sprayVelocity } from "../shotMotion";
import type { AcidView } from "../vultureAcid";
import { groundY } from "../world";
import { destroy, Selection, serial, spawn, type Entity } from "./ecs";
import { fx } from "./effects";
import { heading } from "./footing";
import { strikeHero } from "./hits";
import { AcidStream, Attacking, Drop, drops, flying, living, Position, Runner, Spit, streams, Velocity } from "./schema";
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
const spraying = new Selection(Attacking, Spit);

export function openStream(damage: number): Entity {
  const e = spawn(streams);
  if (e) AcidStream.add(e, { damage });
  return e;
}
export function emitDrop(stream: Entity, from: Vector3, target: Vector3, index: number) {
  const e = stream ? spawn(drops) : 0;
  if (!e) return;
  Drop.add(e, { stream, index, life: acidLife });
  Position.add(e, from);
  Velocity.add(e);
  fx.acidEmitted(serial(stream), from, sprayVelocity(from, target, index, Velocity.at(e)), index);
}

export function stepAcid(dt: number) {
  for (const e of flying.drops) fall(e, dt);
  // A stream lasts while its bird sprays, and until its last drop is down.
  for (const e of flying.streams) {
    if (!spraying.list().some(bird => Spit.stream[bird] === e) && !flying.drops.list().some(drop => Drop.stream[drop] === e)) destroy(e);
  }
}
function fall(e: Entity, dt: number) {
  const p = Position.at(e), v = Velocity.at(e), radius = acidRadius(Drop.index[e]), stream = Drop.stream[e];
  Drop.life[e] -= dt;
  if (Drop.life[e] <= 0) { destroy(e); return; }
  next.copy(p).addScaledVector(v, dt);
  next.y -= .5 * acidGravity * dt * dt;
  const floor = next.y <= groundY && next.y < p.y ? (groundY - p.y) / (next.y - p.y) : Infinity;
  const tree = wood.projectileContact(p, next, radius);
  let caught = 0, fighter = Infinity;
  for (const f of living.standing) {
    const hit = fighterContact(p, next, Runner.before.at(f), Position.at(f), radius);
    if (hit < fighter) { fighter = hit; caught = f; }
  }
  const hit = Math.min(floor, tree, fighter);
  p.lerp(next, MathUtils.clamp(hit, 0, 1));
  v.y -= acidGravity * dt * Math.min(hit, 1);
  if (hit > 1) return;

  fx.acidSplashed(serial(stream), p, v, hit === floor);
  if (fighter < tree && fighter < floor && now >= AcidStream.nextHit[stream] && AcidStream.hits[stream] < maxHits) {
    AcidStream.nextHit[stream] = now + vultureSpit.damageInterval;
    // Launch once per spray. Dodging through its leading drops
    // leaves the knockdown available for the first damaging hit.
    const staggers = AcidStream.hits[stream] === 0;
    strikeHero(caught, stream, AcidStream.damage[stream], p, heading(v.x, v.z), { strength: 1, direction: along.set(v.x, v.z).normalize(),
      staggers, weight: staggers ? heavyAttacks.acid : undefined });
  }
  destroy(e);
}

// For the screen: every drop in the air. `billOf` finds the open bill of the
// bird that is on it, so the stream stays joined to it.
export function* acidViews(billOf: (bird: Entity) => Object3D | undefined): Generator<AcidView> {
  for (const e of flying.drops) {
    const stream = Drop.stream[e], bird = spraying.list().find(each => Spit.stream[each] === stream);
    yield { slot: e - drops.first, stream: serial(stream), index: Drop.index[e], at: Position.at(e), velocity: Velocity.at(e),
      age: acidLife - Drop.life[e], mouth: bird ? billOf(bird) : undefined };
  }
}
