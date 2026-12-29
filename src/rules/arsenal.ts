import { MathUtils, Plane, Triangle, Vector2, Vector3 } from "three";
import { bestiary } from "../bestiary";
import { assistLanding, blastBlow, blastContact, bombCooldown, bombDamage, bombLanding, fixtureBlast, flightTime, lanes, mainBlast,
  throwPose, type Blast, type BombTarget } from "../cinderBombs";
import type { Blow } from "../sever";
import { waveHeight, wavePace } from "../slamWave";
import { Holster, PistolSweep, pistolStats } from "../wheellock";
import { livingCentipede, strikeCentipede } from "./centipede";
import { livingChimera, woundChimera } from "./chimera";
import { destroy, spawn, type Entity } from "./ecs";
import { fx } from "./effects";
import { damageEnemy, poseEnemy, staggerEnemy } from "./enemies";
import { everyFighter, fighterOf, nextStrike, type Fighter } from "./fighter";
import { turnTo } from "./footing";
import { sharingGifts } from "./gifts";
import { roll } from "./luck";
import { arena, Bomb, BombCast, bombs, chimera, Drawing, Enemy, flying, living, place, Position, Round, rounds, SlamWave, Study,
  Velocity } from "./schema";
import { now } from "./time";
import { wood } from "./wood";

export interface ArsenalCues {
  // Four vials leave the fist at once.
  bombsThrown(who: Entity, from: Vector3): void;
  // `time` is when it landed, somewhere within the last tick.
  bombBurst(who: Entity, slot: number, at: Vector3, blast: Blast, time: number): void;
  // `span` is how far the ball can fly from the muzzle before it meets a tree.
  shot(who: Entity, muzzle: Vector3, direction: Vector3, span: number): void;
}

const { clamp } = MathUtils;
const everywhere = () => true, noHeads: ReadonlySet<number> = new Set();
const mass = (e: Entity) => bestiary[Enemy.of(e).form].mass;

// ---- Cinder bombs
export function startBombCast(f: Fighter, windup: number, heading: number) { BombCast.add(f.id, { windup, heading }); }
export function clearBombCast(f: Fighter) { BombCast.remove(f.id); }

export function bombPose(f: Fighter, dt: number, rate: number) {
  const { bombCast: cast, belt } = f;
  if (!cast) return;
  cast.elapsed += dt;
  const pose = belt && throwPose(now, cast.elapsed / cast.windup, belt, rate);
  if (!pose) { clearBombCast(f); return; }
  return { draw: pose.draw, reach: pose.reach, aim: -turnTo(f.yaw, cast.heading) };
}

export const blast = () => Study.of(arena).smallBlast ? fixtureBlast : mainBlast;
function targets() {
  const found: BombTarget[] = [];
  for (const e of living.enemies) found.push({ position: place(e), velocity: Velocity.of(e).of });
  if (livingChimera()) found.push({ position: place(chimera) });
  for (const body of livingCentipede()?.bodies ?? []) {
    if (body.hp > 0) for (const ring of body.segments) found.push({ position: ring.pos });
  }
  return found;
}
export function releaseBombCast(f: Fighter, palm: Vector3) {
  const { id, at, bombCast: cast, belt } = f;
  if (!cast || cast.released || !belt || now < belt.readyAt) return;
  cast.released = true;
  belt.thrownAt = now;
  belt.readyAt = now + bombCooldown;
  // One release pose and one look at the field for the entire fan. Individual
  // ranges and flight times still let the impacts spread out naturally.
  const strike = nextStrike(), seen = targets(), dice = () => roll(id), { radius } = blast();
  for (const [slot, lane] of lanes.entries()) {
    const target = bombLanding(palm, cast.heading, slot, dice), jitter = (dice() - .5) * .12;
    assistLanding(target, palm, cast.heading + lane, jitter, at, seen, radius);
    const e = spawn(bombs);
    if (e) Bomb.add(e, { by: id, slot, from: palm, target, thrownAt: now, duration: flightTime(palm.distanceTo(target), jitter), strike });
  }
  fx.bombsThrown(id, palm);
}

export function stepBombs(_dt: number) {
  for (const e of flying.bombs) {
    const { by, slot, target, thrownAt, duration, strike } = Bomb.of(e);
    if (now - thrownAt < duration) continue;
    const center = target.clone();
    destroy(e);
    detonate(fighterOf(by), slot, center, strike, thrownAt + duration);
  }
}

const away = new Vector2();
function detonate(f: Fighter, slot: number, center: Vector3, strike: number, time: number) {
  const size = blast(), { radius, staggerRadius } = size;
  fx.bombBurst(f.id, slot, center, size, time);
  // A fallen fighter's last volley, and one that outlasts the fight, is spent.
  if (f.health <= 0 || sharingGifts()) return;
  for (const e of living.enemies) {
    const at = place(e);
    if (at.distanceTo(center) > staggerRadius + 4.5) continue;
    const { bones } = poseEnemy(e), hit = blastContact(bones, center, size);
    if (!hit) continue;
    const dx = at.x - center.x, dz = at.z - center.z;
    if (!hit.damaging) {
      away.set(dx, dz);
      if (away.lengthSq() < 1e-6) away.set(hit.point.x - center.x, hit.point.z - center.z);
      if (away.lengthSq() < 1e-6) away.set(0, 1);
      staggerEnemy(e, away.normalize(), hit.pressure / mass(e) ** .78, 1, 0);
      continue;
    }
    const { blow, patch } = blastBlow(center, hit.point);
    damageEnemy(e, f, dx, dz, blow, bombDamage,
      { skin: bones.findIndex(bone => bone.node.children[0] === hit.mesh), a: patch, b: patch, depth: bombDamage, strike });
  }
  // The rig throws back whatever the blast only shook.
  for (const hit of livingCentipede()?.blastContacts(center, radius, staggerRadius) ?? []) {
    const { blow, patch } = blastBlow(center, hit.point);
    strikeCentipede(hit, bombDamage, blow, patch, patch, strike, "blast", f.id);
  }
  const lion = livingChimera(), hit = lion && blastContact(lion.bones, center, size);
  if (!lion || !hit) return;
  if (hit.damaging) {
    const { blow, patch } = blastBlow(center, hit.point);
    woundChimera({ mesh: hit.mesh, point: hit.point, head: lion.livingHeadAt(hit.mesh) }, bombDamage, blow, patch, patch, true, "blast", f.id, strike);
  } else lion.reactToImpact(hit, hit.point.clone().sub(center).normalize(), .52 * hit.pressure, "blast");
}

// ---- The wheellock
const holsters: Holster[] = [];
const holsterOf = (f: Fighter) => holsters[f.seat] ??= new Holster(f.rig);

export const pistolAiming = ({ pistol }: Fighter) => !!pistol && !pistol.fired && now >= pistol.drawAt;
export const pistolRecovering = ({ pistol }: Fighter) => !!pistol?.fired;
export function pistolCancel(f: Fighter) { Drawing.remove(f.id); }

export function pistolPress(f: Fighter) { if (f.has("wheellock") && !f.pistol) Drawing.add(f.id); }
// x and y are where the thumb is on the blade stick. The heading is where that
// points in the world.
export function pistolHold(f: Fighter, x: number, y: number, heading?: number) {
  const draw = f.pistol;
  if (!draw || draw.released) return;
  if (now < draw.drawAt) settleHold(draw, x, y);
  if (heading !== undefined) draw.yaw = heading;
}
function settleHold(draw: NonNullable<Fighter["pistol"]>, x: number, y: number) {
  // Use the stick's engagement and release thresholds for both controls.
  const radius = Math.hypot(x, y), waiting = draw.drawAt === Infinity;
  if (radius < .25) { draw.drawAt = Infinity; return; }
  if (waiting && radius <= .38) return;
  // The thumb drags a narrow cone around the stick, in screen space. The draw
  // starts over only when the cone would have to turn too fast to keep up.
  const { holdTolerance, holdSeconds, turnRate, turnSlack } = pistolStats, direction = Math.atan2(y, x);
  if (!waiting) {
    draw.slack = Math.min(turnSlack, draw.slack + turnRate * (now - draw.sampledAt));
    draw.sampledAt = now;
    const offset = turnTo(draw.anchor, direction), excess = Math.abs(offset) - holdTolerance;
    if (excess <= 0) return;
    if (excess <= draw.slack) {
      draw.slack -= excess;
      draw.anchor += Math.sign(offset) * excess;
      return;
    }
  }
  draw.anchor = direction;
  draw.slack = turnSlack;
  draw.sampledAt = now;
  draw.drawAt = now + holdSeconds;
}
export function pistolLift(f: Fighter, fired: boolean) {
  const draw = f.pistol;
  if (!draw || draw.released) return;
  // If the hand is still lifting, keep this heading until the bore is level.
  if (fired && now >= draw.drawAt) draw.released = true;
  else pistolCancel(f);
}

export function pistolPose(f: Fighter, sight?: number) {
  const draw = f.pistol;
  if (!draw || now < draw.drawAt) return;
  if (draw.fired && now - draw.fired.at >= pistolStats.recoverySeconds) { pistolCancel(f); return; }
  // Camera follow and strafing can change the screen bearing without a new
  // sample. Keep the preview on the same bearing as the release.
  if (sight !== undefined && !draw.released) draw.yaw = sight;
  return holsterOf(f).poseAt(now, draw);
}
export function pistolAfterPose(f: Fighter) {
  const draw = f.pistol, holster = holsterOf(f);
  if (!draw || !holster.carry(now, draw) || !draw.released) return;
  const { muzzle, from, direction, limit, offset, span } = holster.bore(draw.yaw, wood.projectileContact);
  draw.fired = { at: now, yawOffset: draw.yaw - f.yaw };
  const e = spawn(rounds);
  if (e) {
    Position.add(e, { at: from });
    Round.add(e, { by: f.id, direction, limit, muzzle: offset, strike: nextStrike() });
  }
  fx.shot(f.id, muzzle, direction, span);
}

const sweep = new PistolSweep(), contact = new Vector3();
// The ball passes through each body once. Sweep the full step in the ground
// plane so that small enemies don't slip through a gap.
export function stepRounds(dt: number) {
  for (const e of flying.rounds) {
    const ball = Round.of(e), origin = place(e), { direction, limit, strike } = ball, f = fighterOf(ball.by);
    const start = ball.start = ball.distance;
    // Include the span of the outstretched arm on the first step so a
    // point-blank enemy between the shooter and the muzzle can still be hit.
    const reached = ball.distance = Math.min(limit, Math.max(start, ball.muzzle) + dt * pistolStats.speed);
    for (const enemy of living.enemies) {
      if (ball.struck.has(enemy)) continue;
      const at = place(enemy), dx = at.x - origin.x, dz = at.z - origin.z, along = dx * direction.x + dz * direction.z;
      if (along < 0 || along > limit) continue;
      // Widen only across the shot so the ball still reaches each target on time.
      const t = clamp(along, start, reached), across = dx * direction.z - dz * direction.x;
      if (Math.hypot(across / pistolStats.hitWidthScale, along - t) > .21 + .34 * bestiary[Enemy.of(enemy).form].size) continue;
      ball.struck.add(enemy);
      shoot(enemy, f, contact.copy(origin).addScaledVector(direction, t), direction, strike);
    }
    if (reached > start) {
      const volume = sweep.sweep(origin, direction, start, reached);
      const [hit] = ball.hitChimera ? [] : livingChimera()?.contacts(volume.bore, volume.bore, false, noHeads, everywhere, volume) ?? [];
      if (hit) {
        ball.hitChimera = true;
        const { blow, patch } = ballBlow(direction, hit.point);
        woundChimera(hit, pistolStats.damage, blow, patch, patch, true, "slam", f.id, strike);
      }
      // Each crawler the ball strikes passes the shot's number to both halves.
      for (const wound of livingCentipede()?.bladeContacts(volume, strike, everywhere) ?? []) {
        const { blow, patch } = ballBlow(direction, wound.point);
        strikeCentipede(wound, pistolStats.damage, blow, patch, patch, strike, "shot", f.id);
      }
    }
    if (reached >= limit) destroy(e);
  }
}
function ballBlow(direction: Vector3, point: Vector3) {
  const travel = direction.clone().normalize(), across = new Vector3(-travel.z, 0, travel.x).multiplyScalar(.09);
  const patch = new Triangle(point.clone().sub(across), point.clone().add(across), point.clone().addScaledVector(travel, .2));
  const plane = new Plane().setFromNormalAndCoplanarPoint(across.cross(travel).normalize(), point);
  const blow: Blow = { point, travel, sweep: [patch], plane, speed: 32, edgeFraction: .5, edgeSide: 1 };
  return { blow, patch };
}
function shoot(e: Entity, f: Fighter, point: Vector3, direction: Vector3, strike: number) {
  // After the cheap swept test, place the wound on the animated skin.
  const { bones } = poseEnemy(e), hit = blastContact(bones, point, { radius: 2, staggerRadius: 2 });
  const { blow, patch } = ballBlow(direction, hit?.point ?? point.clone()), { damage } = pistolStats;
  const skin = hit ? bones.findIndex(bone => bone.node.children[0] === hit.mesh) : 0;
  damageEnemy(e, f, blow.travel.x, blow.travel.z, blow, damage, { skin, a: patch, b: patch, depth: damage, strike, slamStagger: true });
}

// ---- The ring of pressure that a slam sends along the ground
export function startSlamWave(f: Fighter, at: Vector3, radius: number) {
  SlamWave.add(f.id, { radius, strike: f.sword.strike }).center.copy(at).y = waveHeight;
}
export function stepSlamWaves(dt: number) {
  for (const f of everyFighter()) {
    const wave = f.slamWave;
    if (!wave) continue;
    const { center, radius, struck } = wave, previous = wave.front;
    wave.age += dt;
    const { t, progress } = wavePace(wave.age, radius), front = wave.front = progress * radius;
    for (const e of living.enemies) {
      if (struck.has(e)) continue;
      const at = place(e), dx = at.x - center.x, dz = at.z - center.z, distance = Math.hypot(dx, dz);
      if (distance > front + .22 || distance < previous - .48) continue;
      if (distance > .001) away.set(dx / distance, dz / distance);
      else away.set(0, 1);
      staggerEnemy(e, away, (.7 + .90 * (1 - Math.min(1, distance / radius))) / mass(e), 1, .10);
      struck.add(e);
    }
    if (!wave.bossStruck && livingChimera()?.catchGroundWave(center, previous, front)) wave.bossStruck = true;
    livingCentipede()?.shockwave(center, previous, front, wave.strike);
    if (t >= 1) SlamWave.remove(f.id);
  }
}
