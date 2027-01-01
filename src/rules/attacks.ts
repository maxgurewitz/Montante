import { MathUtils, Quaternion, Vector2, Vector3 } from "three";
import { acidReleased, attackOf, attackTravel, bestiary, creepTravel, crocAims, crocAside, crocCoilsFrom, crocCreep, crocForm, windupShare, crocStrikes, greatbow, jackalMelee, monkeyThrow, timingOf, ramForm, strikeBeat, turnRate,
  vultureSpit, type JackalMelee } from "../bestiary";
import { meleePoints } from "../beastPose";
import { wolfFolk } from "../beastfolk";
import { trackGreatarrow } from "../greatbow";
import { advanceAttack, heavyAttacks, stompStagger } from "../heavyAttack";
import { jackalMeleeTravel } from "../jackalMotion";
import { stumbleTravel } from "../ramButt";
import { fighterContact, trackAcid } from "../shotMotion";
import { groundY } from "../world";
import { emitDrop, openStream } from "./acid";
import { bodyOf, fighterOf, isHeavy, kindOf, nextMeleeCycle, strikingSide, sweepsTail, tipOf } from "./bodies";
import { Selection, type Entity } from "./ecs";
import { fx } from "./effects";
import { everyFighter } from "./fighter";
import { heading, turnTo } from "./footing";
import { strikeHero } from "./hits";
import { roll } from "./luck";
import { arena, Attacking, attacks, Backhand, Bow, Enemy, Facing, Leaping, living, Melee, Position, Runner, Spit, Stomp, Study, Temper, Throw,
  Velocity, type AttackKind } from "./schema";
import { shootArrow, throwRock } from "./shots";
import { missed, restOf } from "./ways";

// What an attacking enemy does. Which attack it is follows from the component
// it carries, and each kind has one system before the body moves and one after.
//
//   advanceAttacks    how far it has come, where it aims -> Velocity
//   releaseAttacks    the new pose -> HeroHits, drops, stones and arrows

const { clamp, smootherstep } = MathUtils;
const melees = new Selection(Attacking, Melee), spits = new Selection(Attacking, Spit), bows = new Selection(Attacking, Bow),
  throws = new Selection(Attacking, Throw), stomps = new Selection(Attacking, Stomp), backhands = new Selection(Attacking, Backhand);

const turn = (e: Entity, target: number, share: number) => {
  const most = turnRate(Enemy.form[e]) * share / 8;
  Facing.yaw[e] += clamp(turnTo(Facing.yaw[e], target) * Math.min(share, 1), -most, most);
};
const toPrey = (e: Entity) => { const prey = Enemy.prey[e]; return heading(Position.x[prey] - Position.x[e], Position.z[prey] - Position.z[e]); };
// Straight ahead, as far as this in one tick.
function surge(e: Entity, distance: number, dt: number) {
  const yaw = Facing.yaw[e];
  Velocity.at(e).set(-Math.sin(yaw) * distance / dt, 0, -Math.cos(yaw) * distance / dt);
}
const passed = (e: Entity, moment: number) => Attacking.before[e] < moment && Attacking.cycle[e] >= moment;
function advance(e: Entity, cycle: number) {
  Attacking.before[e] = Attacking.cycle[e];
  Attacking.cycle[e] = Math.min(1, cycle);
}

// ---- Beginning and ending
// Pick once on commitment. A heavy is always separated from the next by at
// least one ordinary attack, even if the player interrupts it.
function isHeavyTurn(e: Entity) {
  const form = kindOf(e);
  if (form > 1) return false;
  if (Temper.springs[e]) Enemy.ordinaryBeforeHeavy[e] = 0;
  if (Enemy.ordinaryBeforeHeavy[e] > 0) { Enemy.ordinaryBeforeHeavy[e]--; return false; }
  Enemy.ordinaryBeforeHeavy[e] = (form === 0 ? 1 : 2) + Math.floor(roll(e) * 2);
  return true;
}
// The large crocodile falls on whoever is near. From farther off it springs at them as often.
const heavyKind = (e: Entity, distance: number) => Enemy.form[e] === crocForm ? distance > crocCoilsFrom && (Temper.springs[e] || roll(e) < .55) ? "coil" : "slam"
  : kindOf(e) === 0 ? "horn" : "jaws";
// The wolf makes up its mind after every attack: pounce from where it is, or
// run all the way in and use its claws.
function rakes(e: Entity) {
  if (Enemy.form[e] !== wolfFolk) return 0;
  const claws = Enemy.closes[e];
  Enemy.closes[e] = Number(roll(e) < .55);
  return claws;
}
// Which of its strikes that one is making.
const crocStrike = (e: Entity) => {
  const heavy = Melee.heavy.of(e);
  return crocStrikes[heavy === "slam" || heavy === "coil" ? heavy : "lash"];
};
export function beginAttack(e: Entity, choice: AttackKind, distance: number, prey: Entity) {
  const heavy = isHeavyTurn(e), target = Position.at(prey);
  Enemy.attackSide[e] *= -1;
  Velocity.at(e).set(0, 0, 0);
  Enemy.pursuit[e] = 0;
  Attacking.add(e, { distance: choice === "backhand" ? clamp(distance - 2.05, -.60, 1.65) : 0 });
  if (choice === "melee") Melee.add(e, { heavy: heavy ? heavyKind(e, distance) : undefined, claws: rakes(e) });
  else if (choice === "spit") Spit.add(e, { aim: target, stream: openStream(Enemy.damage[e]) });
  else if (choice === "bow") Bow.add(e, { aim: target });
  else if (choice === "throw") Throw.add(e, { aim: { x: target.x, y: target.y + .95, z: target.z } });
  else {
    attacks[choice].add(e);
    Enemy.lastMove.set(e, choice);
  }
  Temper.springs[e] = 0;
  fx.enemyWarns(e, choice, heavy);
}
export function dropAttack(e: Entity) {
  Attacking.remove(e);
  for (const kind of Object.values(attacks)) kind.remove(e);
}
function finish(e: Entity, rest: number) {
  Temper.gloats[e] = Attacking.hit[e];
  if (Melee.has(e)) missed(e, Attacking.hit[e] === 1);
  dropAttack(e);
  Enemy.timer[e] = restOf(e, rest);
}

// ---- Before the body moves
const origin = new Vector3();
export function advanceAttacks(dt: number) {
  for (const e of melees) {
    const form = fighterOf(e), last = Attacking.cycle[e], cycle = nextMeleeCycle(e, dt);
    aimMelee(e, last < timingOf(form).release ? dt : (cycle - last) * bestiary[form].attackTime);
    advance(e, cycle);
    const distance = Attacking.distance[e], stumbles = form === ramForm && !Attacking.hit[e];
    const travel = (at: number) => distance * attackTravel(form, at) + (stumbles ? stumbleTravel(at) : 0);
    // It does not creep any nearer than it needs to.
    const creeps = form === crocForm && !Melee.heavy.of(e) ? MathUtils.smoothstep(near(e), 1.7, 2.5) * (creepTravel(windupShare(form, Attacking.cycle[e])) - creepTravel(windupShare(form, last))) : 0;
    surge(e, creeps + Math.max(0, travel(Attacking.cycle[e]) - travel(last)), dt);
  }
  for (const e of spits) {
    const last = Attacking.cycle[e], aim = Spit.aim.at(e), prey = Enemy.prey[e], { duration, release, count } = vultureSpit;
    if (last < release) {
      aim.copy(Position.at(prey)).y += .86;
      turn(e, toPrey(e), dt * 8);
    } else if (acidReleased(last) < count)
      trackAcid(aim, Position.at(e), tipOf(e, 0, Position.at(e), origin), Position.at(prey), Runner.observed.at(prey), dt);
    advance(e, advanceAttack(last, dt, duration, release, heavyAttacks.acid));
    surge(e, 0, dt);
  }
  for (const e of bows) {
    const last = Attacking.cycle[e], aim = Bow.aim.at(e), prey = Enemy.prey[e], { duration, release, aimLock } = greatbow;
    const cycle = Math.min(1, advanceAttack(last, dt, duration, release));
    if (last < aimLock) {
      trackGreatarrow(aim, tipOf(e, 0, Position.at(e), origin), Position.at(prey), Runner.observed.at(prey), cycle, Study.aimLead[arena],
        Leaping.has(prey) ? Leaping.arc : undefined, prey);
      turn(e, heading(aim.x - Position.x[e], aim.z - Position.z[e]), dt * 4.5);
    }
    advance(e, cycle);
    surge(e, 0, dt);
    if (cycle < greatbow.meleeCancelUntil && near(e) < greatbow.meleeRange) finish(e, .08);
  }
  for (const e of throws) {
    const last = Attacking.cycle[e], aim = Throw.aim.at(e), { duration, release, aimLock, meleeRange } = monkeyThrow;
    if (last < aimLock) {
      aim.copy(Position.at(Enemy.prey[e])).y += .95;
      turn(e, heading(aim.x - Position.x[e], aim.z - Position.z[e]), dt * 9);
    }
    advance(e, advanceAttack(last, dt, duration, release));
    surge(e, 0, dt);
    if (Attacking.cycle[e] < .30 && near(e) < meleeRange) finish(e, .08);
  }
  // Up close the jackal stamps, or strikes with the back of its hand.
  for (const e of stomps) clout(e, "stomp", .42, dt);
  for (const e of backhands) clout(e, "backhand", Attacking.distance[e], dt);
}
const near = (e: Entity) => {
  const prey = Enemy.prey[e];
  return Math.hypot(Position.x[prey] - Position.x[e], Position.z[prey] - Position.z[e]);
};
function clout(e: Entity, move: JackalMelee, travel: number, dt: number) {
  const last = Attacking.cycle[e], { duration, release } = jackalMelee[move];
  if (last < .42) turn(e, toPrey(e), dt * 6);
  advance(e, advanceAttack(last, dt, duration, release));
  const cycle = Attacking.cycle[e];
  surge(e, travel * (travel < 0 ? smootherstep(cycle, .03, .32) - smootherstep(last, .03, .32)
    : jackalMeleeTravel(move, cycle) - jackalMeleeTravel(move, last)), dt);
}
function aimMelee(e: Entity, dt: number) {
  const form = fighterOf(e), croc = form === crocForm ? crocStrike(e) : undefined, prey = Enemy.prey[e], species = bestiary[form], observed = Runner.observed.at(prey), cycle = Attacking.cycle[e];
  const beat = strikeBeat(form, cycle), bull = form === 0, steering = beat.phase >= species.releaseAt;
  // Commit to a line as the feet set. A sidestep during the visible
  // windup can evade the rush, even before a leaper leaves the ground.
  if (beat.beat === 0 && !steering && cycle >= timingOf(form).plant) return;
  if (steering && (!bull || beat.phase > .59)) return;
  const remaining = (species.contactAt - beat.phase) * species.attackTime * beat.span;
  const maxLead = bull ? 3.8 : form === 3 ? 3 : 2.25, lead = Math.min(remaining + .07, maxLead / Math.max(1, observed.length()));
  const dx = Position.x[prey] - Position.x[e] + lead * observed.x, dz = Position.z[prey] - Position.z[e] + lead * observed.y;
  const yaw = heading(dx, dz) + (form === 1 ? Enemy.attackSide[e] * .32 : croc === crocStrikes.lash ? -Enemy.attackSide[e] * crocAside : 0), limit = (steering ? .85 : bull ? 4 : croc ? crocAims : 8) * dt;
  Facing.yaw[e] += clamp(turnTo(Facing.yaw[e], yaw), -limit, limit);
  if (steering) return;
  // Those drawn larger than the old animal strike from farther off.
  const grown = bestiary[Enemy.form[e]].size / species.size, ahead = croc === crocStrikes.lash ? crocCreep - creepTravel(windupShare(form, cycle)) : 0, reach = Math.hypot(dx, dz) - ahead - (croc ?? attackOf(form)).reach * grown;
  Attacking.distance[e] = clamp(bull ? Math.max(4.5, reach * 1.8) : reach * (form === ramForm ? 1 : form === 4 ? 1.1 : 1.28), .12, (croc ?? species).lunge - (croc === crocStrikes.lash ? crocCreep : 0)) * beat.count;
}

// ---- Once the body has its new pose
// The points that strike, before and after this tick.
const from = Array.from({ length: 8 }, () => new Vector3()), to = from.map(() => new Vector3());
const last = new Vector3(), direction = new Vector2(), turned = new Quaternion();
// Where it stood before it moved.
const stoodAt = (e: Entity, dt: number) => last.copy(Position.at(e)).addScaledVector(Velocity.at(e), -dt);

export function releaseAttacks(dt: number) {
  for (const e of melees) {
    const form = fighterOf(e), { contactAt } = bestiary[form], at = Position.at(e);
    if (passed(e, timingOf(form).release)) fx.enemyStrikes(e, "melee", isHeavy(e));
    if (passed(e, contactAt)) Melee.heavy.of(e) === "slam" ? quake(e) : fx.enemyLands(e, at);
    // The bull switches from strides to two posed braking steps.
    const done = Attacking.cycle[e] >= 1;
    if (form === 0 && (passed(e, (contactAt + 1) / 2) || done)) fx.enemyBrakes(e, at, done);
    sweepClaws(e, dt);
    if (done) finish(e, 1.05 + roll(e) * .95);
  }
  for (const e of spits) {
    const first = acidReleased(Attacking.before[e]), end = acidReleased(Attacking.cycle[e]);
    if (end > first) bodyOf(e).acidMouth!.getWorldPosition(origin);
    for (let i = first; i < end; i++) emitDrop(Spit.stream[e], origin, Spit.aim.at(e), i);
    if (Attacking.cycle[e] >= 1) finish(e, (1.25 + roll(e) * .65) * 1.3);
  }
  for (const e of bows) {
    if (passed(e, greatbow.release)) {
      bodyOf(e).bow!.releaseTip.getWorldPosition(origin);
      shootArrow(origin, Bow.aim.at(e), Math.round(Enemy.damage[e] * greatbow.damageMultiplier));
      fx.enemyLooses(e, "greatarrow", origin);
    }
    if (Attacking.cycle[e] >= 1) finish(e, 1.3 + roll(e) * .85);
  }
  for (const e of throws) {
    if (passed(e, monkeyThrow.release)) {
      const stone = bodyOf(e).handStone!;
      stone.getWorldPosition(origin);
      throwRock(origin, Throw.aim.at(e), Enemy.damage[e], stone.getWorldQuaternion(turned), e);
      fx.enemyLooses(e, "rock", origin);
    }
    if (Attacking.cycle[e] >= 1) finish(e, 1.3 + roll(e) * .85);
  }
  for (const e of stomps) {
    if (passed(e, .245)) fx.enemyStrikes(e, "stomp", false);
    if (passed(e, jackalMelee.stomp.contact)) stamp(e);
    if (Attacking.cycle[e] >= 1) finish(e, .78 + roll(e) * .55);
  }
  for (const e of backhands) {
    if (passed(e, .38)) fx.enemyStrikes(e, "backhand", false);
    if (Attacking.cycle[e] >= .47 && Attacking.before[e] <= .75 && !Attacking.hit[e]) slap(e, dt);
    if (Attacking.cycle[e] >= 1) finish(e, .78 + roll(e) * .55);
  }
}

// The horn, the jaws, the claws: the body carries the blow.
function sweepClaws(e: Entity, dt: number) {
  const form = fighterOf(e), species = bestiary[form], { open } = attackOf(form), { radius, strength } = form === crocForm ? crocStrike(e) : attackOf(form), yaw = Facing.yaw[e];
  const beat = strikeBeat(form, Attacking.cycle[e]), previous = strikeBeat(form, Attacking.before[e]), tail = sweepsTail(e, beat.phase);
  if (beat.beat !== previous.beat || (tail && previous.phase < .65)) Attacking.hit[e] = 0;
  if (Attacking.hit[e] || beat.phase < (tail ? .65 : open) || previous.phase >= (tail ? .91 : species.recoverAt + .025)) return;
  const heavy = Melee.heavy.of(e), weight = heavy && !tail ? heavyAttacks[heavy] : undefined, start = stoodAt(e, dt);
  const count = meleePoints(bodyOf(e), to, strikingSide(e, beat.beat), tail, Melee.claws[e] === 1);
  for (let i = 0; i < count; i++) tipOf(e, i, start, from[i]);
  // A swing meant for one fighter can catch both.
  for (const f of living.standing) for (let i = 0; i < count; i++) {
    if (fighterContact(from[i], to[i], Runner.before.at(f), Position.at(f), tail ? (.28 - .015 * i) * (form === crocForm ? species.size : 1) : radius) > 1) continue;
    Attacking.hit[e] = 1;
    strikeHero(f, e, Enemy.damage[e], Position.at(e), yaw, { strength, weight });
    break;
  }
}
// The whole length of the crocodile comes down. The ground carries the blow to
// whoever stands near its snout, even if the jaws miss them.
function quake(e: Entity) {
  meleePoints(bodyOf(e), to, 0, false);
  const point = origin.copy(to[0]).setY(groundY), { shock } = crocStrikes.slam;
  fx.enemyStomps(e, point, shock);
  for (const f of everyFighter()) {
    const felt = Math.max(0, 1 - Math.hypot(point.x - Position.x[f], point.z - Position.z[f]) / 8);
    if (felt) fx.shake(f, .22 * felt);
  }
  if (Attacking.hit[e]) return;
  for (const f of living.standing) {
    direction.set(Position.x[f] - point.x, Position.z[f] - point.z);
    if (direction.length() > shock || Position.y[f] > .68) continue;
    Attacking.hit[e] = 1;
    strikeHero(f, e, Math.round(Enemy.damage[e] * .7), Position.at(e), Facing.yaw[e], { strength: 1, direction, weight: stompStagger });
  }
}
function slap(e: Entity, dt: number) {
  tipOf(e, 0, stoodAt(e, dt), from[0]);
  bodyOf(e).bow!.fist.getWorldPosition(to[0]);
  direction.set(to[0].x - from[0].x, to[0].z - from[0].z).normalize();
  for (const f of living.standing) {
    if (fighterContact(from[0], to[0], Runner.before.at(f), Position.at(f), .31) > 1) continue;
    Attacking.hit[e] = 1;
    strikeHero(f, e, Math.round(Enemy.damage[e] * .78), Position.at(e), Facing.yaw[e], { strength: .85, direction });
  }
}
function stamp(e: Entity) {
  const point = bodyOf(e).bow!.stampingFoot.getWorldPosition(origin), { radius } = jackalMelee.stomp;
  point.y = groundY;
  fx.enemyStomps(e, point, radius);
  for (const f of everyFighter()) {
    const felt = Math.max(0, 1 - Math.hypot(point.x - Position.x[f], point.z - Position.z[f]) / 5);
    if (felt) fx.shake(f, .13 * felt);
  }
  for (const f of living.standing) {
    direction.set(Position.x[f] - point.x, Position.z[f] - point.z);
    if (direction.length() < radius && Position.y[f] < .68)
      strikeHero(f, e, Enemy.damage[e], Position.at(e), Facing.yaw[e], { strength: 1, direction, weight: stompStagger });
  }
}
