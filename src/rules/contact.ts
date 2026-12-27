import { MathUtils, Matrix4, Mesh, Plane, Triangle, Vector2, Vector3 } from "three";
import { slamDamageFraction, slamRadius } from "../leapArc";
import { bladeBlow, bladeContact, type Blow } from "../sever";
import { BladeSweepPath, SwordHitbox } from "../swordHitbox";
import { groundY } from "../world";
import { startSlamWave } from "./arsenal";
import { livingCentipede, strikeCentipede } from "./centipede";
import { livingChimera, woundChimera } from "./chimera";
import { fx } from "./effects";
import { damageEnemy, poseEnemy, woundEnemy } from "./enemies";
import type { Fighter } from "./fighter";
import { lastArc, withinArmReach } from "./moves";
import { chimera, Health, living, place, Wounded } from "./schema";
import { wood } from "./wood";

// The patch that the edge crossed this step: from heel, from tip, to tip,
// and the other half. Every contact is tested against it.
const start = new Triangle(), finish = new Triangle();
const path = new BladeSweepPath(), hitbox = new SwordHitbox();
const across = new Vector3(), edgeAxis = new Vector3(), landing = new Vector3();

export function traceBlade(f: Fighter, from: Matrix4, to: Matrix4, interval: Vector2, dt: number) {
  path.trace(from, to, interval, dt, (a, b, stepTime) => traceStep(f, a, b, stepTime));
}

function swordBlow(f: Fighter, point: Vector3, dt: number): Blow {
  const blow = bladeBlow(start, finish, point, dt);
  if (f.special) {
    const yaw = f.yaw - (f.gait.armAim ?? 0);
    blow.plane = new Plane().setFromNormalAndCoplanarPoint(across.set(Math.cos(yaw), 0, -Math.sin(yaw)), point);
  }
  return blow;
}

function traceStep(f: Fighter, from: Matrix4, to: Matrix4, dt: number) {
  const { sword, whirl, special } = f, length = f.rig.restingBladeLength;
  start.a.setFromMatrixPosition(from);
  start.b.set(0, length, 0).applyMatrix4(from);
  start.c.set(0, length, 0).applyMatrix4(to);
  finish.c.setFromMatrixPosition(to);
  finish.a.copy(start.a);
  finish.b.copy(start.c);
  fx.blade(f.id, start.a, start.b, finish.c, finish.b, whirl ? whirl.direction * whirl.weight : 0, dt);
  const falling = special && !sword.slamImpact;
  const radius = falling ? slamRadius(lastArc(f).peak) : 0, reach = radius * slamDamageFraction;
  let impact: Vector3 | undefined;
  if (falling && start.c.y <= groundY + .04) {
    const tip = start.c, heel = finish.c;
    const t = MathUtils.clamp((heel.y - groundY) / Math.max(.001, heel.y - tip.y), 0, 1);
    impact = landing.copy(heel).lerp(tip, t);
    if (radius) startSlamWave(f, impact, radius);
    fx.slam(f.id, impact, start.b, radius, reach);
    fx.shake(f.id, .23 + .018 * radius);
    sword.slamImpact = true;
  }
  bladeContacts(f, from, to, dt, reach, impact);
  const wave = f.slamWave;
  if (special && sword.slamImpact && wave) {
    // A target already hit by the blade keeps its stronger hit reaction.
    for (const e of sword.struck) wave.struck.add(e);
    for (const e of living.enemies) if (Wounded.get(e)?.by === f.id) wave.struck.add(e);
    if (sword.bossHit) wave.bossStruck = true;
  }
}

function bladeContacts(f: Fighter, from: Matrix4, to: Matrix4, dt: number, slamReach: number, impact?: Vector3) {
  const { sword, special } = f, source = special ? "slam" : "sword";
  hitbox.sweep(from, to, f.has("grafted-point"), slamReach, impact);
  // Backsteps still aim through the fighter's limited arm arc. At touchdown
  // the pressure spreads to either side of the point where the blade landed.
  const inReach = (p: Vector3) => withinArmReach(f, p) ||
    (!!impact && slamReach > 0 && Math.hypot(p.x - impact.x, p.z - impact.z) <= slamReach);
  const bark = wood.strike(start, finish, sword.damage, point => swordBlow(f, point, dt), inReach, sword.trees, hitbox);
  if (bark) fx.shake(f.id, bark === "felled" ? .12 : .045);

  const centipede = livingCentipede();
  if (centipede) for (const hit of centipede.bladeContacts(hitbox, sword.strike, inReach)) {
    const blow = swordBlow(f, hit.point, dt);
    strikeCentipede(hit, sword.damage, blow, start, finish, sword.strike, source, f.id);
  }
  const lion = livingChimera();
  if (lion && hitbox.bounds.distanceToPoint(place(chimera)) < 4 * lion.size + .6) {
    lion.jostleHeads(start, finish, dt, sword.jostled, inReach, hitbox);
    for (const hit of lion.contacts(start, finish, sword.bossHit, sword.headsHit, inReach, hitbox)) {
      const blow = swordBlow(f, hit.point, dt), first = !sword.bossHit;
      const fallen = woundChimera(hit, sword.damage, blow, start, finish, first, source, f.id, sword.strike);
      sword.bossHit = true;
      if (hit.head !== undefined) sword.headsHit.add(hit.head);
      const dead = !livingChimera();
      fx.cut(f.id, blow, dead || fallen !== undefined, first);
      fx.shake(f.id, dead || fallen !== undefined ? .18 : .08);
      if (fallen !== undefined && hit.head !== undefined) sword.jostled.add(hit.head);
      if (dead) break;
    }
  }

  // Grounded swings count once against ordinary enemies even at a sprint.
  const damage = special ? sword.damage : 1;
  for (const e of living.enemies) {
    const wounded = Wounded.get(e);
    // A partner's blade is already through it.
    if (sword.struck.has(e) || (wounded && wounded.by !== f.id)) continue;
    const at = place(e);
    if (hitbox.bounds.distanceToPoint(at) > 3 * 1.5) continue;
    const rig = poseEnemy(e);
    if (hitbox.bounds.distanceToPoint(at) > 3 * rig.root.scale.x) continue;
    for (const [skin, bone] of rig.bones.entries()) {
      const hit = bladeContact(bone.node.children[0] as Mesh, start, finish, hitbox);
      if (!hit || !inReach(hit.point)) continue;
      const blow = swordBlow(f, hit.point, dt), { left } = Health.of(e);
      blow.edgeSide = Math.sign(blow.travel.dot(edgeAxis.setFromMatrixColumn(to, 0).normalize()));
      if (!Wounded.has(e)) fx.cut(f.id, blow, left <= damage, true);
      if (left > damage) {
        const dx = at.x - f.at.x, dz = at.z - f.at.z;
        sword.struck.add(e);
        damageEnemy(e, f, dx, dz, blow, damage, { skin, a: start, b: finish, depth: sword.damage, carry: sword.carry });
        break;
      }
      woundEnemy(e, f, { blow, damage, skin, score: hit.depth * (bone.node.name === "spine" || bone.node.name === "hip" ? 1.6 : 1) });
    }
  }
}
