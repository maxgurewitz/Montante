import { MathUtils, Quaternion, Vector2, Vector3 } from "three";
import { greatbow } from "../bestiary";
import type { ShotView } from "../enemyProjectiles";
import { arrowFlightTime, arrowGravity, pointArrow } from "../greatbow";
import { greatarrowImpact } from "../heavyAttack";
import { fighterContact, greatarrowRadius, launchVelocity, rockGravity, rockRadius } from "../shotMotion";
import { groundY } from "../world";
import { destroy, serial, spawn, type Entity } from "./ecs";
import { fx } from "./effects";
import { heading } from "./footing";
import { strikeHero } from "./hits";
import { flying, Knocked, living, Position, Runner, Shot, shots, Stuck, stuckArrows, Velocity } from "./schema";
import { missed } from "./ways";
import { wood } from "./wood";

// Stones and arrows, from the hand or the string to whatever stops them.

export type ShotKind = "rock" | "greatarrow";
export interface ShotCues {
  // `travel` is how it was flying when it struck.
  shotLanded(shot: Entity, kind: ShotKind, surface: "fighter" | "tree" | "ground", at: Vector3, travel: Vector3): void;
}

// How long an arrow stands where it landed, in seconds.
const inSoil = 9, inBark = 2.2;
const next = new Vector3(), before = new Vector3(), axis = new Vector3(), feet = new Vector3(), along = new Vector2();
const spin = new Quaternion(), axisX = new Vector3(1, 0, 0), axisZ = new Vector3(0, 0, 1);

function loose(kind: ShotKind, from: Vector3, damage: number): Entity {
  let e = spawn(shots);
  if (!e) {
    // The arrow that has stood the longest makes room.
    let oldest = 0;
    for (const each of stuckArrows) if (!oldest || Stuck.left[each] < Stuck.left[oldest]) oldest = each;
    if (!oldest) return 0;
    destroy(oldest);
    e = spawn(shots);
  }
  Shot.add(e, { kind, damage });
  Position.add(e, from);
  Velocity.add(e);
  return e;
}
export function throwRock(from: Vector3, target: Vector3, damage: number, turn: Quaternion, by: Entity) {
  const e = loose("rock", from, damage);
  if (!e) return;
  Shot.by[e] = by;
  Shot.turn.at(e).copy(turn);
  launchVelocity(from, target, Velocity.at(e));
}
export function shootArrow(from: Vector3, target: Vector3, damage: number) {
  const e = loose("greatarrow", from, damage);
  if (!e) return;
  const v = Velocity.at(e).subVectors(target, from), time = arrowFlightTime(Math.hypot(v.x, v.z));
  v.multiplyScalar(1 / time);
  v.y += .5 * arrowGravity * time;
  pointArrow(Shot.turn.at(e), v, axis);
}

export function stepShots(dt: number) {
  for (const e of stuckArrows) {
    Stuck.left[e] -= dt;
    if (Stuck.left[e] <= 0) destroy(e);
  }
  for (const e of flying.shots) fly(e, dt);
}

function fly(e: Entity, dt: number) {
  const kind = Shot.kind.of(e), damage = Shot.damage[e], p = Position.at(e), v = Velocity.at(e);
  const arrow = kind === "greatarrow", radius = arrow ? greatarrowRadius : rockRadius, g = arrow ? arrowGravity : rockGravity;
  before.copy(p);
  next.copy(p).addScaledVector(v, dt);
  next.y -= .5 * g * dt * dt;
  let caught = 0, fighterHit = Infinity;
  for (const f of living.standing) {
    const hit = fighterContact(p, next, Runner.before.at(f), Position.at(f), radius);
    if (hit < fighterHit) { fighterHit = hit; caught = f; }
  }
  const treeHit = wood.projectileContact(p, next, radius), floor = groundY + (arrow ? 0 : radius);
  const groundHit = next.y <= floor && next.y < p.y ? Math.max(0, (floor - p.y) / (next.y - p.y)) : Infinity;
  const t = Math.min(groundHit, treeHit, fighterHit), fraction = Math.min(1, t);
  p.lerp(next, fraction);
  v.y -= g * dt * fraction;
  if (arrow) {
    pointArrow(Shot.turn.at(e), v, axis);
    Shot.distance[e] += Math.hypot(p.x - before.x, p.z - before.z);
  } else Shot.turn.at(e).multiply(spin.setFromAxisAngle(axisX, 12 * dt * fraction)).multiply(spin.setFromAxisAngle(axisZ, 4 * dt * fraction));
  if (t > 1) return;

  const surface = t === treeHit ? "tree" : t === groundHit ? "ground" : "fighter";
  fx.shotLanded(e, kind, surface, p, v);
  if (!arrow) missed(Shot.by[e], surface === "fighter");
  const yaw = heading(v.x, v.z);
  if (surface === "fighter") {
    const direction = along.set(v.x, v.z).normalize();
    strikeHero(caught, e, damage, p, yaw, arrow
      ? { strength: 1.1, direction, weight: greatarrowImpact(!Knocked.has(caught) && Position.y[caught] > 0) }
      : { strength: .50, direction, staggers: false });
  } else if (arrow && surface === "ground") {
    // Resolve the burst at contact, before the shaft embeds and before
    // a fighter finishes this tick's movement. A high jump clears it.
    for (const f of living.standing) {
      const distance = feet.lerpVectors(Runner.before.at(f), Position.at(f), t).distanceTo(p);
      if (distance >= greatbow.blastRadius) continue;
      const edge = MathUtils.smoothstep(distance, 0, greatbow.blastRadius);
      strikeHero(f, e, Math.round(damage * MathUtils.lerp(.6, .25, edge)), p, yaw, { strength: .64 });
    }
  }
  if (!arrow || surface === "fighter") { destroy(e); return; }
  // From here on it is only something to look at.
  p.addScaledVector(axis.copy(v).normalize(), .13);
  Shot.remove(e);
  Stuck.add(e, { left: surface === "ground" ? inSoil : inBark, inSoil: surface === "ground" });
}

// Finds a shot that will pass within reach soon, and the way it is flying.
export function approaching(at: Vector3, within: number, direction: Vector2) {
  for (const e of flying.shots) {
    const p = Position.at(e), v = Velocity.at(e), x = p.x - at.x, z = p.z - at.z, speed = v.x * v.x + v.z * v.z;
    if (speed < 1) continue;
    const time = -(x * v.x + z * v.z) / speed;
    if (time <= 0 || time > within || Math.hypot(x + v.x * time, z + v.z * time) > 1.1) continue;
    direction.set(v.x, v.z).normalize();
    return true;
  }
  return false;
}

// For the screen: every stone and arrow there is to see.
export function* shotViews(): Generator<ShotView> {
  for (const e of flying.shots) {
    const kind = Shot.kind.of(e), turn = Shot.turn.at(e), distance = Shot.distance[e];
    yield { serial: serial(e), kind, at: Position.at(e), velocity: Velocity.at(e), turn, distance };
  }
  for (const e of stuckArrows) {
    // It still points the way it flew.
    const velocity = Velocity.at(e), turn = new Quaternion();
    pointArrow(turn, velocity, axis);
    yield { serial: serial(e), kind: "greatarrow", at: Position.at(e), velocity, turn, distance: 0, stuck: { left: Stuck.left[e], inSoil: Stuck.inSoil[e] === 1 } };
  }
}
