import { MathUtils, type Matrix4, Plane, Triangle, Vector3 } from "three";
import { bestiary } from "../bestiary";
import { slamDamageFraction, slamRadius } from "../leapArc";
import { bladeBlow, type Blow } from "../sever";
import { bladeContact } from "../skin";
import { BladeSweepPath, PommelHitbox, SwordHitbox } from "../swordHitbox";
import { groundY } from "../world";
import { startSlamWave } from "./arsenal";
import { bodyOf, isPosed, poseEnemy } from "./bodies";
import { cutCentipede } from "./centipede";
import { cutCyclops } from "./cyclops";
import type { Entity } from "./ecs";
import { fx } from "./effects";
import { finishWounds, woundDeeply } from "./enemies";
import { cutGrizzly } from "./grizzlyWounds";
import { everyFighter, owns, rigOf } from "./fighter";
import { strike } from "./hits";
import { lastArc, withinArmReach } from "./moves";
import { wheelPommel } from "../wheelingStroke";
import { pin, pins, releasePins } from "./relics";
import { Enemy, Facing, Gait, Health, living, Position, SlamWave, Sword, Whirling, Wheeling, Wounded } from "./schema";
import { Stepping } from "./stride";
import { openness } from "./ways";
import { wood } from "./wood";
import { cutChimera, jostleHeads } from "./chimeraWounds";
import { whirlWeight } from "../whirlwind";

// The blade against everything that it can cut.
//
// Every body has its pose for this tick, and the blade has its place at the end
// of the last one and of this one. What it met on the way goes into the table
// of hits. Nothing is hurt here.

// The patch that the edge crossed this step: from heel, from tip, to tip,
// and the other half. Every contact is tested against it.
const start = new Triangle(), finish = new Triangle(), patch = [start, finish] as const;
const path = new BladeSweepPath(), hitbox = new SwordHitbox();
const across = new Vector3(), edgeAxis = new Vector3(), landing = new Vector3();

export function sweepBlades(dt: number) {
  for (const f of everyFighter()) if (Stepping.cutting[f])
    path.trace(Stepping.from.at(f), Stepping.to.at(f), Stepping.interval.at(f), dt, (from, to, time) => Wheeling.has(f) && wheelPommel(Wheeling, f) ? drivePommel(f, from, to, time) : sweepStep(f, from, to, time));
}

// A blade takes a few ticks to go through a body, and one that has stopped is
// through already. Then the deepest cut it made on the way counts.
export function finishCuts(dt: number) {
  for (const f of everyFighter()) finishWounds(f, dt, !Stepping.cutting[f] || Stepping.interval.y[f] < 1);
}

function swordBlow(f: Entity, point: Vector3, dt: number): Blow {
  const blow = bladeBlow(start, finish, point, dt);
  if (Gait.special.of(f)) {
    const yaw = Facing.yaw[f] - Gait.armAim[f];
    blow.plane = new Plane().setFromNormalAndCoplanarPoint(across.set(Math.cos(yaw), 0, -Math.sin(yaw)), point);
  }
  return blow;
}

// The blunt end goes into one of them, whoever it meets first.
const knob = new PommelHitbox();
function drivePommel(f: Entity, from: Matrix4, to: Matrix4, dt: number) {
  if (Sword.spent[f]) return;
  start.a.copy(knob.grip).applyMatrix4(from);
  start.b.copy(knob.end).applyMatrix4(from);
  start.c.copy(knob.end).applyMatrix4(to);
  finish.a.copy(start.a);
  finish.b.copy(start.c);
  finish.c.copy(knob.grip).applyMatrix4(to);
  knob.sweep(from, to);
  const near = [...living.enemies.list()].sort((a, b) => Position.at(a).distanceTo(Position.at(f)) - Position.at(b).distanceTo(Position.at(f)));
  for (const e of near) {
    if (knob.bounds.distanceToPoint(Position.at(e)) > 3 * bestiary[Enemy.form[e]].size) continue;
    if (!isPosed(e)) poseEnemy(e);
    // The head, if it gets there.
    const { joints } = bodyOf(e).bones, order = [...joints.entries()].sort(([, a], [, b]) => Number(b.name === "head") - Number(a.name === "head"));
    for (const [i, joint] of order) {
      const hit = joint.skin && bladeContact(joint, start, finish, knob);
      if (!hit) continue;
      const blow = bladeBlow(start, finish, hit.point, dt);
      Sword.spent[f] = 1;
      if (pins(f)) { pin(e, f, blow, i, openness(e)); return; }
      Sword.struck.add(f, e);
      strike(e, f, openness(e), blow, { source: "pommel", strike: Sword.strike[f], joint: i, carry: Sword.carry[f],
        push: { x: Position.x[e] - Position.x[f], y: Position.z[e] - Position.z[f] } });
      return;
    }
  }
}

// Where the edge has gone in this time.
function span(f: Entity, from: Matrix4, to: Matrix4) {
  const length = rigOf(f).restingBladeLength;
  start.a.setFromMatrixPosition(from);
  start.b.set(0, length, 0).applyMatrix4(from);
  start.c.set(0, length, 0).applyMatrix4(to);
  finish.c.setFromMatrixPosition(to);
  finish.a.copy(start.a);
  finish.b.copy(start.c);
}
// Whoever is on the sword comes off it, the way that the blade goes out.
export function pullOut(dt: number) {
  releasePins((f, at) => {
    if (!Stepping.cutting[f]) return;
    span(f, Stepping.from.at(f), Stepping.to.at(f));
    const edge = across.copy(finish.b).sub(finish.c), along = MathUtils.clamp(at.clone().sub(finish.c).dot(edge) / edge.lengthSq(), 0, 1);
    return swordBlow(f, finish.c.clone().addScaledVector(edge, along), dt);
  });
}

function sweepStep(f: Entity, from: Matrix4, to: Matrix4, dt: number) {
  const special = Gait.special.of(f);
  span(f, from, to);
  fx.blade(f, start.a, start.b, finish.c, finish.b, Whirling.has(f) ? Whirling.direction[f] * whirlWeight(Whirling, f) : 0, dt);
  const falling = !!special && !Sword.slamImpact[f];
  const radius = falling ? slamRadius(lastArc(f).peak[f]) : 0, reach = radius * slamDamageFraction;
  let impact: Vector3 | undefined;
  if (falling && start.c.y <= groundY + .04) {
    const tip = start.c, heel = finish.c;
    const t = MathUtils.clamp((heel.y - groundY) / Math.max(.001, heel.y - tip.y), 0, 1);
    impact = landing.copy(heel).lerp(tip, t);
    if (radius) startSlamWave(f, impact, radius);
    fx.slam(f, impact, start.b, radius, reach);
    fx.shake(f, .23 + .018 * radius);
    Sword.slamImpact[f] = 1;
  }
  findHits(f, from, to, dt, reach, impact);
  if (!special || !Sword.slamImpact[f] || !SlamWave.has(f)) return;
  // A target already hit by the blade keeps its stronger hit reaction.
  for (const e of living.enemies) if (Sword.struck.has(f, e) || (Wounded.has(e) && Wounded.by[e] === f)) SlamWave.struck.add(f, e);
  if (Sword.bossHit[f]) SlamWave.bossStruck[f] = 1;
}

function findHits(f: Entity, from: Matrix4, to: Matrix4, dt: number, slamReach: number, impact?: Vector3) {
  const special = !!Gait.special.of(f), source = special ? "slam" : "sword", number = Sword.strike[f];
  hitbox.sweep(from, to, owns(f, "grafted-point"), slamReach, impact);
  // Backsteps still aim through the fighter's limited arm arc. At touchdown
  // the pressure spreads to either side of the point where the blade landed.
  const inReach = (p: Vector3) => withinArmReach(f, p) ||
    (!!impact && slamReach > 0 && Math.hypot(p.x - impact.x, p.z - impact.z) <= slamReach);
  const bark = wood.strike(start, finish, Sword.damage[f], point => swordBlow(f, point, dt), inReach, Sword.trees, f, hitbox);
  if (bark) fx.shake(f, bark === "felled" ? .12 : .045);

  for (const { who, joint, point } of [...cutCentipede(hitbox, number, inReach), ...cutCyclops(hitbox, number, inReach)])
    strike(who, f, Sword.damage[f], swordBlow(f, point, dt), { source, strike: number, joint, patch });
  jostleHeads(start, finish, dt, f, inReach, hitbox);
  for (const { who, joint, point } of cutChimera(start, finish, inReach, hitbox, f)) {
    strike(who, f, Sword.damage[f], swordBlow(f, point, dt), { source, strike: number, joint, again: Sword.bossHit[f] === 1, patch });
    Sword.bossHit[f] = 1;
  }

  for (const { who, joint, point } of cutGrizzly(start, finish, inReach, hitbox, f)) {
    strike(who, f, Sword.damage[f], swordBlow(f, point, dt), { source, strike: number, joint, patch });
    Sword.bossHit[f] = 1;
  }

  // Grounded swings count once against ordinary enemies even at a sprint.
  const damage = special ? Sword.damage[f] : 1;
  for (const e of living.enemies) {
    // A partner's blade is already through it.
    if (Sword.struck.has(f, e) || (Wounded.has(e) && Wounded.by[e] !== f)) continue;
    const at = Position.at(e);
    if (hitbox.bounds.distanceToPoint(at) > 3 * bestiary[Enemy.form[e]].size) continue;
    if (!isPosed(e)) poseEnemy(e);
    const { joints } = bodyOf(e).bones;
    for (const [i, joint] of joints.entries()) {
      const hit = joint.skin && bladeContact(joint, start, finish, hitbox);
      if (!hit || !inReach(hit.point)) continue;
      const blow = swordBlow(f, hit.point, dt), hurt = damage * openness(e), survives = Health.left[e] > hurt;
      blow.edgeSide = Math.sign(blow.travel.dot(edgeAxis.setFromMatrixColumn(to, 0).normalize()));
      // Anybody on the line of the thrust is on the blade now.
      if (pins(f)) { pin(e, f, blow, i, hurt); break; }
      if (!Wounded.has(e)) fx.cut(f, blow, !survives, true);
      if (survives) {
        Sword.struck.add(f, e);
        strike(e, f, hurt, blow, { source, strike: number, joint: i, patch, depth: Sword.damage[f], carry: Sword.carry[f],
          push: { x: at.x - Position.x[f], y: at.z - Position.z[f] } });
        break;
      }
      woundDeeply(e, f, { blow, damage: hurt, skin: i, score: hit.depth * (joint.name === "spine" || joint.name === "hip" ? 1.6 : 1) });
    }
  }
}
