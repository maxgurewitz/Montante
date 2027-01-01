import { Plane, Triangle, type Vector2, type Vector3 } from "three";
import type { StaggerImpact } from "../heavyAttack";
import type { Blow } from "../sever";
import { entity, fixed, flag, int, list, name, num, optional, push, table, vec2, vec3 } from "./columns";
import type { Entity } from "./ecs";

// What met what this tick.
//
// Claws, arrows, blades and blasts only write a row here. Once everybody has
// moved, one system goes down the rows of each table and works out what they
// did. So nobody is struck halfway through a tick, and it makes no difference
// who had their turn first. The rows are gone when the tick is over.

// ---- On a fighter
export const HeroHits = table(list({
  // The enemy, the boss or the stream of acid that it came from.
  who: entity(), by: entity(),
  damage: num(), from: vec3(), yaw: num(), strength: num(),
  // Which way it throws them. Without one, away from where it came.
  direction: optional({ x: num(), y: num() }),
  // A heavy blow leaves them reeling, or throws them down.
  weight: optional({ knockback: num(), recovery: num(), launch: optional({ speed: num(), lift: num(), spin: num() }) }),
  staggers: flag(true),
}, 64), 1);
export interface HeroHit { strength: number; direction?: Vector2; weight?: StaggerImpact; staggers?: boolean }
export function strikeHero(who: Entity, by: Entity, damage: number, from: Vector3, yaw: number, hit: HeroHit) {
  push(HeroHits, 0, { who, by, damage, from, yaw, ...hit });
}

// ---- By a fighter
// A cut, a ball, a blast or a hound's bite that opened the skin of an enemy or a boss. `who`
// is an enemy, a head or the body of the Chimera, or a ring of a centipede.
export const wounders = ["sword", "slam", "shot", "blast", "bite", "pommel"] as const;
export type Wounder = typeof wounders[number];
export const Hits = table(list({
  who: entity(), by: entity(), source: name(...wounders), damage: num(), strike: int(),
  // Which joint wears the skin that it opened, how deep it went, and how far
  // the blow follows through.
  joint: int(), depth: num(), carry: num(),
  // Away from whatever struck.
  push: vec2(),
  // It has touched another part of the same beast already.
  again: flag(),
  point: vec3(), normal: vec3(), constant: num(), travel: vec3(), speed: num(), edgeFraction: num(), edgeSide: num(),
  // The two triangles that crossed it. A wound that has run its course has none.
  patched: flag(), patch: fixed(vec3(), 6),
}, 96), 1);
export interface Hit {
  source: Wounder; strike: number; joint: number; push?: { x: number; y: number };
  depth?: number; carry?: number; again?: boolean;
  patch?: readonly [Triangle, Triangle];
}
export function strike(who: Entity, by: Entity, damage: number, blow: Blow, { patch, ...hit }: Hit) {
  push(Hits, 0, { who, by, damage, ...hit, ...cutOf(blow), patched: !!patch, patch: patch?.flatMap(({ a, b, c }) => [a, b, c]) });
}
// How a cut lies and how fast it went, in the columns that keep one.
export const cutOf = ({ point, plane: { normal, constant }, travel, speed, edgeFraction, edgeSide }: Blow) =>
  ({ point, normal, constant, travel, speed, edgeFraction, edgeSide });
// The same the other way round. The air that the blade crossed was in the
// `blade` cues, so its sweep is empty.
type Cuts = Pick<typeof Hits, "point" | "normal" | "constant" | "travel" | "speed" | "edgeFraction" | "edgeSide">;
export const blowIn = (cuts: Cuts, i: number): Blow => ({
  point: cuts.point.at(i).clone(), plane: new Plane(cuts.normal.at(i).clone(), cuts.constant[i]), sweep: [], travel: cuts.travel.at(i).clone(),
  speed: cuts.speed[i], edgeFraction: cuts.edgeFraction[i], edgeSide: cuts.edgeSide[i],
});

// The two triangles again, for the screen.
export const trianglesOf = (i: number) => [0, 3].map(first =>
  new Triangle(...[0, 1, 2].map(k => Hits.patch.at(i * 6 + first + k).clone()) as [Vector3, Vector3, Vector3])) as [Triangle, Triangle];

// Shaken, without a wound: by the ground wave of a slam, or the edge of a
// blast. `who` is an enemy, the Chimera or a crawler.
export const Shoves = table(list({
  who: entity(), source: name("wave", "blast"), from: vec3(), direction: vec2(), response: num(), drop: num(),
  // Where it caught the skin, and which joint wears that.
  joint: int(), point: vec3(),
}, 48), 1);
export interface Shove { from: Vector3; direction?: Vector2; response?: number; drop?: number; joint?: number; point?: Vector3 }
export function shove(who: Entity, source: "wave" | "blast", how: Shove) { push(Shoves, 0, { who, source, ...how }); }

export function clearHits() { HeroHits.count[0] = Hits.count[0] = Shoves.count[0] = 0; }
