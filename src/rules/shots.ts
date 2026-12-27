import { MathUtils, Quaternion, Vector2, Vector3 } from "three";
import { greatbow } from "../bestiary";
import type { ShotView } from "../enemyProjectiles";
import { arrowFlightTime, arrowGravity, pointArrow } from "../greatbow";
import { greatarrowImpact } from "../heavyAttack";
import { fighterContact, greatarrowRadius, launchVelocity, rockGravity, rockRadius } from "../shotMotion";
import { groundY } from "../world";
import { destroy, serial, spawn, type Entity } from "./ecs";
import { fx } from "./effects";
import { fighterOf, type Fighter } from "./fighter";
import { heading } from "./footing";
import { hurtFighter } from "./harm";
import { flying, living, place, Position, Shot, shots, Stuck, stuckArrows, Velocity } from "./schema";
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
    for (const each of stuckArrows) if (!oldest || Stuck.of(each).left < Stuck.of(oldest).left) oldest = each;
    if (!oldest) return 0;
    destroy(oldest);
    e = spawn(shots);
  }
  Shot.add(e, { kind, damage });
  Position.add(e).at.copy(from);
  Velocity.add(e);
  return e;
}
export function throwRock(from: Vector3, target: Vector3, damage: number, turn: Quaternion) {
  const e = loose("rock", from, damage);
  if (!e) return;
  Shot.of(e).turn.copy(turn);
  launchVelocity(from, target, Velocity.of(e).of);
}
export function shootArrow(from: Vector3, target: Vector3, damage: number) {
  const e = loose("greatarrow", from, damage);
  if (!e) return;
  const v = Velocity.of(e).of.subVectors(target, from), time = arrowFlightTime(Math.hypot(v.x, v.z));
  v.multiplyScalar(1 / time);
  v.y += .5 * arrowGravity * time;
  pointArrow(Shot.of(e).turn, v, axis);
}

export function stepShots(dt: number) {
  for (const e of stuckArrows) {
    const stuck = Stuck.of(e);
    stuck.left -= dt;
    if (stuck.left <= 0) destroy(e);
  }
  for (const e of flying.shots) fly(e, dt);
}

function fly(e: Entity, dt: number) {
  const shot = Shot.of(e), { kind, damage } = shot, p = place(e), v = Velocity.of(e).of;
  const arrow = kind === "greatarrow", radius = arrow ? greatarrowRadius : rockRadius, g = arrow ? arrowGravity : rockGravity;
  before.copy(p);
  next.copy(p).addScaledVector(v, dt);
  next.y -= .5 * g * dt * dt;
  let caught: Fighter | undefined, fighterHit = Infinity;
  for (const id of living.standing) {
    const f = fighterOf(id), hit = fighterContact(p, next, f.run.before, f.at, radius);
    if (hit < fighterHit) { fighterHit = hit; caught = f; }
  }
  const treeHit = wood.projectileContact(p, next, radius), floor = groundY + (arrow ? 0 : radius);
  const groundHit = next.y <= floor && next.y < p.y ? Math.max(0, (floor - p.y) / (next.y - p.y)) : Infinity;
  const t = Math.min(groundHit, treeHit, fighterHit), fraction = Math.min(1, t);
  p.lerp(next, fraction);
  v.y -= g * dt * fraction;
  if (arrow) {
    pointArrow(shot.turn, v, axis);
    shot.distance += Math.hypot(p.x - before.x, p.z - before.z);
  } else shot.turn.multiply(spin.setFromAxisAngle(axisX, 12 * dt * fraction)).multiply(spin.setFromAxisAngle(axisZ, 4 * dt * fraction));
  if (t > 1) return;

  const surface = t === treeHit ? "tree" : t === groundHit ? "ground" : "fighter";
  fx.shotLanded(e, kind, surface, p, v);
  const yaw = heading(v.x, v.z);
  if (surface === "fighter") {
    const direction = along.set(v.x, v.z).normalize();
    hurtFighter(caught!, damage, p, yaw, arrow
      ? { strength: 1.1, direction, weight: greatarrowImpact(!caught!.knocked && caught!.at.y > 0) }
      : { strength: .50, direction, staggers: false });
  } else if (arrow && surface === "ground") {
    // Resolve the burst at contact, before the shaft embeds and before
    // a fighter finishes this tick's movement. A high jump clears it.
    for (const id of living.standing) {
      const f = fighterOf(id), distance = feet.lerpVectors(f.run.before, f.at, t).distanceTo(p);
      if (distance >= greatbow.blastRadius) continue;
      const edge = MathUtils.smoothstep(distance, 0, greatbow.blastRadius);
      hurtFighter(f, Math.round(damage * MathUtils.lerp(.6, .25, edge)), p, yaw, { strength: .64 });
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
    const p = place(e), v = Velocity.of(e).of, x = p.x - at.x, z = p.z - at.z, speed = v.x * v.x + v.z * v.z;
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
    const { kind, turn, distance } = Shot.of(e);
    yield { serial: serial(e), kind, at: place(e), velocity: Velocity.of(e).of, turn, distance };
  }
  for (const e of stuckArrows) {
    // It still points the way it flew.
    const velocity = Velocity.of(e).of, turn = new Quaternion();
    pointArrow(turn, velocity, axis);
    yield { serial: serial(e), kind: "greatarrow", at: place(e), velocity, turn, distance: 0, stuck: Stuck.of(e) };
  }
}
