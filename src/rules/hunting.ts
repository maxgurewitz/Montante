import { MathUtils, Vector2, Vector3 } from "three";
import { apeFolk, bestiary, bullForm, crocBitesFrom, crocForm, greatbow, hyenaFolk, jackalAttack, jackalForm, meleeAttacks, meleeTiming, monkeyAttack, monkeyThrow, turnRate, vultureForm, vultureSpit, wolfClawsFrom, wolfFolk } from "../bestiary";
import { advanceBeastFeet, stepCount } from "../beastPose";
import { cutEnd, rhythmOf } from "../motion";
import { bodyOf, moveOf } from "./bodies";
import { beginAttack } from "./attacks";
import { entity, flag, group, maybeName, num, table, vec2 } from "./columns";
import { destroy, Selection, without, type Entity } from "./ecs";
import { fx } from "./effects";
import { isStanding, swingOf } from "./fighter";
import { heading, turnTo } from "./footing";
import { nearest } from "./hunt";
import { cameraOf, viewOf } from "./input";
import { Acting, arena, Attacking, Clock, Beast, Archer, enemies, Enemy, Facing, Health, living, Melee, partnerOf, Position, Reeling, Runner, seatOf,
  Velocity, Wave, Whirling, type AttackKind, Temper } from "./schema";
import { eagerness, facesAway, feints, hasTemper, openingOf, planMove, prowlTurn, slippedAway } from "./temper";
import { buttsFrom, chargesFrom, commits, isApe, isBull, isRam, overture, ploughs, raves, spirit, yawFor } from "./ways";
import { wood } from "./wood";

// How the ordinary enemies pick someone, close in and move.
//
//   chooseTargets       who, and with what
//   grantAttackSlots    who may
//   steer, slideBack    Velocity
//   moveEnemies         Velocity -> Position

const { clamp, damp, lerp, smoothstep } = MathUtils;
const hunting = new Selection(Enemy, Health, without(Attacking, Reeling));
const reeling = new Selection(Enemy, Health, Reeling);
const attacking = new Selection(Enemy, Health, Attacking);

// What each enemy makes of its prey this tick.
const kinds = ["melee", "spit", "bow", "throw", "stomp", "backhand"] as const satisfies readonly AttackKind[];
const Hunt = table(group({
  // From the enemy to its prey.
  dx: num(), dz: num(), distance: num(),
  // The attack that suits this distance, and how far it carries.
  choice: maybeName(...kinds), range: num(),
  // Near enough to square up to its prey, giving a live blade room, and set to
  // strike as soon as it may.
  close: flag(), evading: flag(), ready: flag(),
  // The rest of the pack leaves it no turn.
  waits: flag(),
  // Where it stood at the start of the tick.
  from: vec2(), prey: entity(),
}), enemies.size, enemies.first);

const sizeOf = (e: Entity) => bestiary[Enemy.form[e]].size;
const turn = (e: Entity, target: number, share: number) => {
  const most = turnRate(Enemy.form[e]) * share / 8;
  Facing.yaw[e] += clamp(turnTo(Facing.yaw[e], target) * Math.min(share, 1), -most, most);
};

// ---- Deciding
// Go for the nearer fighter, but don't turn back and forth between two at
// a similar distance. An attack in progress is always finished.
function pickPrey(e: Entity): Entity {
  const at = Position.at(e), able = living.standing.list(), prey = Enemy.prey[e];
  // With nobody left standing it stays over the last one it hunted.
  if (!able.length) return prey || living.fighters.first;
  if (!able.includes(prey)) return nearest(able, at);
  if (able.length > 1 && !Attacking.has(e)) {
    const other = partnerOf(prey);
    if (Position.at(other).distanceTo(at) < .62 * Position.at(prey).distanceTo(at) - .4) return other;
  }
  return prey;
}
const leftBehind = 35, slipsAway = 13;
// No part of it is on anybody's screen.
const outOfSight = (e: Entity) => living.fighters.list().every(f => {
  onScreen.copy(Position.at(e)).setY(1).project(cameraOf(seatOf(f)));
  return Math.abs(onScreen.x) > 1.3 || Math.abs(onScreen.y) > 1.35;
});
export function chooseTargets(dt: number) {
  // Two who play together don't know each other's picture at once, and a look
  // at it can mean playing the last moments again. So look now and then only.
  const looks = Clock.tick[arena] % 30 === 0;
  for (const e of living.enemies) {
    const prey = Hunt.prey[e] = Enemy.prey[e] = pickPrey(e);
    const dx = Hunt.dx[e] = Position.x[prey] - Position.x[e], dz = Hunt.dz[e] = Position.z[prey] - Position.z[e];
    Hunt.distance[e] = Math.max(.01, Math.hypot(dx, dz));
    Hunt.from.x[e] = Position.x[e];
    Hunt.from.y[e] = Position.z[e];
    Hunt.ready[e] = 0;
    if (Hunt.distance[e] <= leftBehind && !(looks && Hunt.distance[e] > slipsAway && slippedAway(e) && outOfSight(e))) { Enemy.timer[e] -= dt; continue; }
    // Too far behind to matter. Another comes later in its place.
    destroy(e);
    Wave.queued[arena]++;
  }
}
const onScreen = new Vector3();
export function inView(seat: number, at: Vector3, height: number) {
  onScreen.set(at.x, at.y + height, at.z).project(cameraOf(seat));
  return Math.abs(onScreen.x) < .87 && Math.abs(onScreen.y) < .74 && Math.abs(onScreen.z) < 1;
}
// Nobody is struck by something that they had no chance to see coming. Whoever
// means to run, bite or pounce winds up inside the picture, and until then comes
// closer, as the fighter is always in the middle of it. Anyone who throws or shoots
// has to be in it as well.
//
//   about to strike ──► in the picture? ──► yes: winds up
//                          ▲                no: comes straight in (see steer)
//                          └── looks again six times a second
//
// A look at a partner's picture can mean playing the last moments again, so all of
// them look on the same ticks.
export const looksNow = () => Clock.tick[arena] % 10 === 0;
export function inPicture(prey: Entity, e: Entity) {
  onScreen.copy(Position.at(e)).setY(Position.y[e] + .9).project(cameraOf(seatOf(prey)));
  return Math.abs(onScreen.x) < .92 && Math.abs(onScreen.y) < .88;
}
const comesInto = 1.5;
// Look the prey over: which attack would reach, and is this the moment?
export function sizeUp(dt: number) {
  for (const e of hunting) {
    const prey = Hunt.prey[e], form = Enemy.form[e], distance = Hunt.distance[e];
    if (!isStanding(prey)) continue;
    const bird = form === vultureForm, jackal = form === jackalForm, monkey = form === apeFolk;
    const choice = bird ? "spit" : jackal ? jackalAttack(distance, Enemy.lastMove.of(e)) : monkey ? raves(e) ? "melee" : monkeyAttack(distance) : undefined;
    const range = bird ? vultureSpit.range : jackal ? greatbow.range : monkey ? raves(e) ? monkeyThrow.meleeRange : monkeyThrow.throwRange : isRam(e) ? chargesFrom : Enemy.closes[e] ? wolfClawsFrom
      : Enemy.form[e] === crocForm && Enemy.ordinaryBeforeHeavy[e] > 0 && !Temper.springs[e] ? crocBitesFrom : meleeAttacks[Enemy.form[e]].range;
    // Approach from off screen before throwing, especially on narrow phone
    // displays. The camera only matters once the fighter is near enough.
    const held = yawFor(e), close = held !== undefined || !facesAway(e) && distance < (hasTemper(e) ? 6.4 : range + 1.4) &&
      (!(bird || jackal || monkey) || inView(seatOf(prey), Position.at(e), jackal ? 2.7 : bird ? 1.8 : .9));
    // The smaller hunters give an active sword cut room, then punish its recovery.
    const swing = swingOf(prey), evading = (form === wolfFolk || form === hyenaFolk) && distance < 3.15 &&
      (Whirling.has(prey) || (swing >= 0 && swing < cutEnd));
    const toward = heading(Hunt.dx[e], Hunt.dz[e]), byHand = choice === "melee" || choice === "backhand" || choice === "stomp";
    // The Minotaur is in no hurry to turn round, either.
    const quick = isBull(e) ? 4.5 : 8;
    if (held !== undefined) turn(e, held, dt * quick);
    else if (close) turn(e, toward + prowlTurn(e), dt * quick);
    if (distance < range + (hasTemper(e) ? 2.6 : .8) && Enemy.timer[e] > .1 && Enemy.timer[e] < 1.1 && openingOf(e, prey)) Enemy.timer[e] = .1;
    Hunt.choice.set(e, choice);
    Hunt.range[e] = range;
    Hunt.close[e] = Number(close);
    Hunt.evading[e] = Number(evading);
    // From farther off a ram has its own way to do this (see runUp).
    const strikes = (!choice || byHand) && distance <= (isRam(e) ? buttsFrom : range) && Enemy.timer[e] < .5 && !Acting.has(e);
    if (!strikes) Enemy.sight[e] = 0;
    else if (looksNow()) Enemy.sight[e] = inPicture(prey, e) ? 1 : 2;
    Hunt.ready[e] = Number(distance <= range && (close || byHand) && (!strikes || Enemy.sight[e] === 1) && Wave.packLead[arena] <= 0 && Enemy.timer[e] <= 0 && !evading && !Acting.has(e) &&
      Math.abs(turnTo(Facing.yaw[e], toward)) < .5);
  }
}

// ---- Taking turns
// At most two of a pack go for the same fighter at once. The others circle and
// wait, so there is always a gap to step into.
export const attackersPerFighter = 2;
export function grantAttackSlots() {
  for (const prey of living.fighters) {
    let free = attackersPerFighter;
    for (const e of attacking) if (Enemy.prey[e] === prey) free--;
    // Whoever has the best of it goes first.
    const order = [...hunting].sort((a, b) => eagerness(b, prey) - eagerness(a, prey) || a - b);
    for (const e of hunting) if (Enemy.prey[e] === prey && commits(e)) free--;
    for (const e of order) {
      if (Hunt.prey[e] !== prey) continue;
      if (Hunt.ready[e] && free > 0) {
        const choice = Hunt.choice.of(e) ?? "melee";
        if (feints(e, prey) || overture(e, choice, Hunt.distance[e], prey)) { free--; continue; }
        beginAttack(e, choice, Hunt.distance[e], prey);
        free--;
      }
    }
    for (const e of hunting) if (Hunt.prey[e] === prey) Hunt.waits[e] = Number(free <= 0);
  }
}

// ---- Moving
// Close in, work around the fighter, and look for an opening.
export function steer(dt: number) {
  for (const e of hunting) {
    const velocity = Velocity.at(e), prey = Hunt.prey[e];
    // The killer finishes its committed motion. An idle pack stays downrange.
    if (!isStanding(prey)) {
      Enemy.pursuit[e] = 0;
      velocity.set(0, 0, 0);
      continue;
    }
    const at = Position.at(e), form = Enemy.form[e], dx = Hunt.dx[e], dz = Hunt.dz[e], d = Hunt.distance[e], range = Hunt.range[e];
    const side = Enemy.attackSide[e], close = Hunt.close[e] === 1, evading = Hunt.evading[e] === 1, jackal = form === jackalForm;
    let vx = dx / d, vz = dz / d;
    if (close) {
      // Work around the player while a packmate has the opening. After
      // striking, back out far enough to make another running approach.
      const preferred = form === vultureForm ? vultureSpit.preferredRange : jackal ? greatbow.preferredRange
        : form === apeFolk ? monkeyThrow.preferredRange : range * .78;
      const radial = evading ? -1 : clamp((d - preferred) * .95, -1, 1);
      const flank = side * (jackal ? .32 : form === bullForm ? .3 : form === hyenaFolk ? 1 : .72);
      vx = (dx * radial - dz * flank) / d;
      vz = (dz * radial + dx * flank) / d;
    }
    if (jackal && close && Hunt.choice.of(e) === "bow" && !Hunt.waits[e]) {
      // Circle to the next firing position and ease onto the lead paw
      // before the draw. The gait is driven by the actual distance moved.
      const travel = smoothstep(Enemy.timer[e], .16, .64), flank = .76 * side * travel;
      const approach = clamp((d - greatbow.preferredRange) * .35, -.38, .38) * travel;
      vx = (dx * approach - dz * flank) / d;
      vz = (dz * approach + dx * flank) / d;
    } else if (jackal && !close && d > greatbow.meleeRange && d < greatbow.range) {
      const lane = archerLane(prey, -dx, -dz, d, side);
      vx = lane.x; vz = lane.y;
    }
    if (!evading && (form === wolfFolk || (form === hyenaFolk && side > 0))) {
      const observed = Runner.observed.at(prey), speed = observed.length(), ahead = Math.min(.72, 4 / Math.max(1, speed));
      const x = dx + observed.x * ahead, z = dz + observed.y * ahead, length = Math.max(.1, Math.hypot(x, z));
      const blend = smoothstep(d, range * .65, range + 2) * smoothstep(speed, .5, 3);
      vx = lerp(vx, x / length, blend);
      vz = lerp(vz, z / length, blend);
    }
    const plan = !evading && (!Hunt.choice.of(e) || isApe(e)) ? planMove(e, prey, range) : undefined;
    if (plan) { vx = plan.x; vz = plan.z; }
    // It can't be seen from there.
    const comes = Enemy.sight[e] === 2 && !evading && (Temper.called[e] === 1 || isApe(e));
    if (comes) { const near = clamp((d - comesInto) * .95, 0, 1); vx = near * dx / d; vz = near * dz / d; }
    let crowded = 0;
    if (!ploughs(e)) for (const other of living.enemies) {
      if (other === e) continue;
      const ax = at.x - Position.x[other], az = at.z - Position.z[other], gap = Math.max(.025, Math.hypot(ax, az));
      const spacing = (plan ? 1.25 : .65) * (sizeOf(e) + sizeOf(other));
      if (gap >= spacing) continue;
      crowded = Math.max(crowded, 1 - gap / spacing);
      vx += ax / gap * (spacing - gap) * 2;
      vz += az / gap * (spacing - gap) * 2;
    }
    const pace = Enemy.pursuit[e] = damp(Enemy.pursuit[e], Enemy.pace[e] * (plan ? Math.max(plan.pace, Math.min(1.3, 4 * crowded)) : spirit(e)), plan?.quick ?? 4, dt);
    velocity.set(vx, 0, vz).multiplyScalar(pace / Math.max(1, Math.hypot(vx, vz)));
  }
}
// A tall bowman entering from the far edge of a phone screen can reach
// melee distance before its hands come into view. Work around the fighter
// toward the clearer side of the screen while preserving a shooting lane.
const lane = new Vector2();
function archerLane(prey: Entity, px: number, pz: number, distance: number, side: number) {
  const bearing = Math.atan2(pz, px), seat = seatOf(prey), camera = cameraOf(seat), { yaw } = viewOf(seat);
  let best = Infinity, bend = 0, chosen: number = greatbow.preferredRange;
  for (const radius of [greatbow.preferredRange, 6.3, 4.5]) for (let i = 0; i < 16; i++) {
    // Anchor candidates to the camera. Rotating a symmetric set of samples
    // with the approaching archer can make its chosen flank flip each step.
    const a = i * Math.PI / 8 - yaw, offset = turnTo(bearing, a);
    onScreen.set(Position.x[prey] + radius * Math.cos(a), 2.7, Position.z[prey] + radius * Math.sin(a)).project(camera);
    const border = Math.max(Math.abs(onScreen.x) / .87, Math.abs(onScreen.y) / .74);
    const cost = 12 * Math.max(0, border - .90) + .10 * (greatbow.preferredRange - radius) + .32 * Math.abs(offset) + (offset * side < 0 ? .05 : 0);
    if (cost < best) { best = cost; chosen = radius; bend = offset; }
  }
  const radial = clamp((chosen - distance) * .9, -1, 1), tangent = clamp(bend * 2, -1, 1);
  return lane.set((px * radial - pz * tangent) / distance, (pz * radial + px * tangent) / distance);
}

// Thrown back by a blow: fast at first, then slower.
export function slideBack(dt: number) {
  for (const e of reeling) {
    const before = 1 - Reeling.age[e] / Reeling.duration[e];
    Reeling.age[e] = Math.min(Reeling.duration[e], Reeling.age[e] + dt);
    const left = 1 - Reeling.age[e] / Reeling.duration[e], speed = Reeling.distance[e] * (before * before * before - left * left * left) / dt;
    Velocity.at(e).set(Reeling.direction.x[e] * speed, 0, Reeling.direction.y[e] * speed);
  }
}

function walk(e: Entity, x: number, z: number) {
  Position.x[e] += x;
  Position.z[e] += z;
  wood.slide(Position.at(e), .48 * sizeOf(e));
}
// Everyone goes where their velocity takes them, around the trunks. What is
// left of it afterwards is how they really moved.
export function moveEnemies(dt: number) {
  for (const e of living.enemies) {
    const at = Position.at(e), velocity = Velocity.at(e), { x, z } = at, vx = velocity.x * dt, vz = velocity.z * dt, stride = Math.hypot(vx, vz);
    const attacks = Attacking.has(e), hunts = !attacks && !Reeling.has(e);
    if (stride > 0) walk(e, vx, vz);
    // Caught on a trunk: try along it instead.
    if (hunts && stride > 0 && Math.hypot(at.x - x, at.z - z) < stride * .2) walk(e, -vz, vx);
    const mx = at.x - x, mz = at.z - z, moved = Math.hypot(mx, mz);
    velocity.set(mx / dt, 0, mz / dt);
    if (!hunts || !moved) Enemy.pursuit[e] = damp(Enemy.pursuit[e], 0, 12, dt);
    if (hunts && !Hunt.close[e] && moved > .0001) turn(e, heading(mx, mz), dt * 8);
    // One that has just been thrown back stands again.
    if (Reeling.has(e) && Reeling.age[e] >= Reeling.duration[e]) Reeling.remove(e);
    stepFeet(e, mx, mz, hunts || attacks ? moved : 0, dt);
  }
}
// Paws follow the ground that really passed under them.
export function stepFeet(e: Entity, mx: number, mz: number, distance: number, dt: number) {
  const form = Enemy.form[e], yaw = Facing.yaw[e], c = Math.cos(yaw), s = Math.sin(yaw), rhythm = rhythmOf(Enemy.variant[e]);
  // The leapers have all four feet off the ground. The crocodile bites from where it stands.
  const airborne = Melee.has(e) && (form === wolfFolk || form === apeFolk || (form === crocForm && Melee.heavy.of(e) && Attacking.cycle[e] >= meleeTiming[crocForm].push));
  const memory = { stride: Beast, archer: Archer, e, move: moveOf(e), runs: !Attacking.has(e) && !Reeling.has(e) }, before = stepCount(memory, rhythm);
  const rig = bodyOf(e);
  // An animal of another size may have worn these joints last, in another game.
  rig.root.rest();
  rig.root.rotation.set(0, yaw, 0);
  advanceBeastFeet(rig, memory, airborne ? 0 : distance, dt, distance > 0 ? (mx * c - mz * s) / distance : 0,
    distance > 0 ? (-mx * s - mz * c) / distance : 1, rhythm);
  if (stepCount(memory, rhythm) !== before) fx.enemyStep(e, Position.at(e), Math.hypot(mx, mz) / dt, Attacking.has(e) ? Attacking.cycle[e] : -1);
}
