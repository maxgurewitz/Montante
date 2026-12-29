import { Box3, MathUtils, Triangle, Vector3, type Vector2 } from "three";
import type { Blow } from "../sever";
import { BladeVolume } from "../swordHitbox";
import { fallSeconds, slideOffTrunks, trunkContact, trunkFlight, trunkImpact, type Oak, type TrunkImpact } from "../trunk";
import { type MembersColumn, push, putRow } from "./columns";
import { destroy, spawn, type Entity } from "./ecs";
import { fx } from "./effects";
import { land } from "./land";
import { living, Position, scarred, Scarred, trees } from "./schema";
import { now } from "./time";

// The oaks. Where they stand follows from the seed, and only those that a blade
// has touched have a row. A tree is named by its cell of the planting grid.

export interface WoodCues {
  // A blade bit into an oak. Splinters fly outward, and the crown sways along
  // the push, which is in the tree's own frame.
  bark(column: number, row: number, blow: Blow, outward: Vector3, push: Vector3, strength: number, felled: boolean): void;
  // Somebody ran into it.
  treeShaken(column: number, row: number, push: Vector3, strength: number): void;
  // A severed crown has reached the ground.
  treeDown(column: number, row: number, at: Vector3): void;
}

// The widest trunk, and room for a rounding error.
const girth = .5;
// Beyond this, nothing in the fight can meet a tree or hide behind it.
const surroundings = 45;
const up = new Vector3(0, 1, 0);

function scarOn({ column, row }: Oak): Entity {
  for (const e of scarred) if (Scarred.column[e] === column && Scarred.row[e] === row) return e;
  return 0;
}
const isFelled = (oak: Oak) => { const e = scarOn(oak); return e > 0 && Scarred.felled.on[e] === 1; };

function* between(left: number, right: number, near: number, far: number) {
  for (const oak of land().oaksWithin(left, right, near, far)) if (!isFelled(oak)) yield oak;
}
const around = (x: number, z: number, reach: number) => between(x - reach, x + reach, z - reach, z + reach);

// A tree's row, from its first cut on. If the wood has more scars than there
// are rows, the tree that is farthest from everyone heals.
function scarFor(oak: Oak): Entity {
  const known = scarOn(oak);
  if (known) return known;
  let e = spawn(trees);
  if (!e) {
    let farthest = -1, forgotten = 0;
    for (const old of scarred) {
      const column = Scarred.column[old], row = Scarred.row[old], { position } = land().oak(column, row);
      const distance = Math.min(...living.fighters.list().map(who => Position.at(who).distanceToSquared(position)));
      if (distance > farthest) { farthest = distance; forgotten = old; }
    }
    destroy(forgotten);
    e = spawn(trees);
  }
  Scarred.add(e, { column: oak.column, row: oak.row });
  return e;
}

const bounds = new Box3(), localBlade = new BladeVolume(), localStart = new Triangle(), localFinish = new Triangle(), scratch = new Vector3();
function intoTree(from: Triangle, to: Triangle, { inverse }: Oak) {
  to.a.copy(from.a).applyMatrix4(inverse); to.b.copy(from.b).applyMatrix4(inverse); to.c.copy(from.c).applyMatrix4(inverse);
  return to;
}

export const wood = {
  // The oaks that still stand near a point, or around the fighters.
  *standing(at?: Vector3, reach = surroundings): Generator<Oak> {
    if (at) { yield* around(at.x, at.z, reach); return; }
    const places = living.fighters.list().map(f => Position.at(f)), xs = places.map(p => p.x), zs = places.map(p => p.z);
    yield* between(Math.min(...xs) - reach, Math.max(...xs) + reach, Math.min(...zs) - reach, Math.max(...zs) + reach);
  },
  // For finding a way: no trunk stands in this circle.
  open(x: number, z: number, radius: number) {
    for (const oak of around(x, z, radius + girth)) if (Math.hypot(x - oak.x, z - oak.z) <= oak.radius + radius) return false;
    return true;
  },

  slide(position: Vector3, bodyRadius: number) {
    slideOffTrunks(around(position.x, position.z, bodyRadius + girth), position, bodyRadius);
  },
  firstImpact(position: Vector3, dx: number, dz: number, bodyRadius: number): TrunkImpact | undefined {
    const reach = bodyRadius + girth;
    return trunkImpact(between(position.x + Math.min(0, dx) - reach, position.x + Math.max(0, dx) + reach,
      position.z + Math.min(0, dz) - reach, position.z + Math.max(0, dz) + reach), position, dx, dz, bodyRadius);
  },
  // How far along its path a shot meets bark, from 0 to 1. Infinity is a clear path.
  projectileContact(from: Vector3, to: Vector3, radius: number) {
    // Boughs lean out over the roots.
    const reach = radius + 2.5;
    return trunkFlight(between(Math.min(from.x, to.x) - reach, Math.max(from.x, to.x) + reach,
      Math.min(from.z, to.z) - reach, Math.max(from.z, to.z) + reach), from, to, radius);
  },

  // The normal points from the trunk to whoever ran into it.
  bump({ oak }: TrunkImpact, normal: Vector2, inwardSpeed: number) {
    if (inwardSpeed < 1.2 || isFelled(oak)) return;
    fx.treeShaken(oak.column, oak.row, scratch.set(-normal.x, 0, -normal.y).transformDirection(oak.inverse),
      .10 + .31 * MathUtils.clamp(inwardSpeed / 7.5, 0, 1));
  },

  // The blade crossed the patch between two triangles. Each tree is cut once in
  // a pass, so row `f` of `struck` remembers those this pass has met.
  strike(a: Triangle, b: Triangle, damage: number, makeBlow: (point: Vector3) => Blow, withinReach: (p: Vector3) => boolean,
      struck: MembersColumn, f: Entity, volume?: BladeVolume): "cut" | "felled" | undefined {
    let result: "cut" | "felled" | undefined;
    if (volume) bounds.copy(volume.bounds); else bounds.setFromPoints([a.a, a.b, a.c, b.c]);
    const { min, max } = bounds.expandByScalar(.8);
    for (const oak of between(min.x, max.x, min.z, max.z)) {
      if (struck.has(f, scarOn(oak))) continue;
      const { inverse, matrix, rings } = oak;
      const hit = trunkContact(rings, intoTree(a, localStart, oak), intoTree(b, localFinish, oak),
        volume && localBlade.mapFrom(volume, p => scratch.copy(p).applyMatrix4(inverse)));
      if (!hit) continue;
      const point = hit.point.clone().applyMatrix4(matrix);
      if (!withinReach(point)) continue;
      const blow = makeBlow(point), normal = blow.plane.normal.clone().transformDirection(inverse);
      if (normal.lengthSq() < .01) normal.copy(up);

      const e = scarFor(oak), travel = blow.travel.clone().transformDirection(inverse);
      struck.add(f, e);
      Scarred.damage[e] += MathUtils.clamp(damage, 1, 1.65);
      push(Scarred.marks, e, { point: hit.point, normal, size: .32 + .10 * Math.min(2, damage) });
      const felled = Scarred.damage[e] >= 3;
      // From here the fall is only a matter of time. Its pose follows from these four.
      if (felled) putRow(Scarred.felled, e, { ring: rings.indexOf(hit.ring), travel, speed: blow.speed, at: now });

      const outward = hit.point.clone().sub(hit.ring.center).setY(0).transformDirection(matrix);
      const swayed = travel.clone().setY(0);
      if (swayed.lengthSq() < .04) swayed.subVectors(hit.ring.center, hit.point).setY(0);
      fx.bark(oak.column, oak.row, blow, outward, swayed.normalize(),
        .50 + .24 * Math.min(damage, 2) + .20 * Math.min(1, blow.speed / 15) + (felled ? .30 : 0), felled);
      if (felled) result = "felled"; else result ??= "cut";
    }
    return result;
  },

  // A falling crown touches nobody, so there is only its landing to announce.
  tick(dt: number) {
    for (const e of scarred) {
      if (!Scarred.felled.on[e]) continue;
      const column = Scarred.column[e], row = Scarred.row[e];
      const left = Scarred.felled.at[e] + fallSeconds(Scarred.felled.speed[e]) - now;
      if (left > 0 && left <= dt) fx.treeDown(column, row, land().oak(column, row).position);
    }
  },
};
