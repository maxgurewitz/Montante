import { MathUtils } from "three";
import { hyenaFolk, wolfFolk } from "../beastfolk";
import { cutEnd } from "../motion";
import { cycled } from "../moodPose";
import { type Entity } from "./ecs";
import { fx } from "./effects";
import { isStanding, swingOf } from "./fighter";
import { heading, turnTo } from "./footing";
import { roll } from "./luck";
import { Acting, type ActKind, arena, Attacking, Enemy, Facing, Health, Knocked, LeapMemory, living, Position, Reeling, Runner, Study, Sword,
  Temper, Wave } from "./schema";
import { now } from "./time";

// What the enemies are like between their attacks. The wolf is proud: it stalks,
// feints and howls the pack on. The hyena is a starved coward: it darts in and
// out behind your back, laughs, bolts when one of them falls and creeps back to
// smell the dead.
//
//   stepTempers    what each feels, and what it does about it -> Acting
//   openingOf      whether this is the moment to strike
//   planMove       which way it goes while it waits, and how fast
//   witness        one of them has fallen
//
// None of it touches an attack. An act ends as soon as its actor is hit.

const { clamp, damp, smoothstep } = MathUtils, { atan2, cos, floor, hypot, max, min, PI, sin } = Math;
export const hasWits = () => Study.wits[arena] === 1;
// How many seconds each act takes. A hyena first has to walk to what it smells.
export const actSeconds: Record<ActKind, number> = { howl: 1.8, glare: 1, feint: .78, cackle: 1.25, shy: .44, bolt: 1.2, sniff: 2.1, cringe: 1.2 };
const isWolf = (e: Entity) => Enemy.form[e] === wolfFolk, isHyena = (e: Entity) => Enemy.form[e] === hyenaFolk;
export const hasTemper = (e: Entity) => isWolf(e) || isHyena(e);
export const actOf = (e: Entity) => Acting.has(e) ? Acting.act.of(e) : undefined;
export const actShare = (e: Entity) => min(1, Acting.age[e] / Acting.length[e]);

function act(e: Entity, kind: ActKind) {
  Acting.add(e, { act: kind, length: actSeconds[kind], way: roll(e) < .5 ? 1 : -1 });
  Temper.pending.set(e, undefined);
  Temper.actIn[e] = 2.6 + 3 * roll(e);
  // A cry comes with the breath behind it, a little after the body.
  fx.enemyActs(e, kind);
}
// It will do this in a moment. Nobody answers at once, and no two together.
function soon(e: Entity, kind: ActKind, after: number) {
  Temper.pending.set(e, kind);
  Temper.pendingIn[e] = after;
}

const distanceTo = (e: Entity, p: Entity) => hypot(Position.x[p] - Position.x[e], Position.z[p] - Position.z[e]);
// How far off the way that the fighter faces an enemy stands. Pi is right behind.
const offFront = (prey: Entity, e: Entity) => Math.abs(turnTo(Facing.yaw[prey], heading(Position.x[e] - Position.x[prey], Position.z[e] - Position.z[prey])));
const weak = (prey: Entity) => Health.has(prey) && Health.left[prey] < .35 * Health.most[prey];

// ---- When to strike
// A cut that has met nobody, a landing, a turned back or standing about.
export function openingOf(e: Entity, prey: Entity) {
  if (Knocked.has(prey)) return false;
  const swing = swingOf(prey);
  if (swing >= cutEnd && !Sword.struck.list(prey).length) return true;
  if (swing >= 0) return false;
  return now - LeapMemory.forwardLanding[prey] < .3 || Temper.still[e] > 1.4 || offFront(prey, e) > 2.1;
}
// Who of those that are ready goes first.
export const eagerness = (e: Entity, prey: Entity) =>
  (openingOf(e, prey) ? 1.5 : 0) + offFront(prey, e) / PI + min(1, -.6 * Enemy.timer[e]) + (Temper.roused[e] > 0 ? .3 : 0);
// The wolf goes down as if to pounce, to see what you do about it.
export function feints(e: Entity, prey: Entity) {
  if (!isWolf(e) || Enemy.closes[e] || Temper.feinted[e] || offFront(prey, e) > 1.1 || openingOf(e, prey)) { Temper.feinted[e] = 0; return false; }
  if (roll(e) > .5) return false;
  Temper.feinted[e] = 1;
  act(e, "feint");
  // The real one is not long in coming.
  Enemy.timer[e] = actSeconds.feint + .25 + .55 * roll(e);
  return true;
}

// ---- What it feels
const pack: Entity[] = [];
export function stepTempers(dt: number) {
  if (!hasWits()) return;
  pack.length = 0;
  pack.push(...living.enemies.list());
  for (const e of pack) {
    const prey = Enemy.prey[e], busy = Attacking.has(e) || Reeling.has(e);
    for (const clock of [Temper.actIn, Temper.shyIn, Temper.nerveIn, Temper.howlIn, Temper.roused, Temper.pendingIn]) clock[e] = max(0, clock[e] - dt);
    Temper.still[e] = hypot(Runner.observed.x[prey], Runner.observed.y[prey]) < .5 && swingOf(prey) < 0 ? Temper.still[e] + dt : 0;
    if (Temper.roused[e] > 0 && !busy) Enemy.timer[e] -= .8 * dt;
    if (Acting.has(e)) goOn(e, dt);
    else if (!busy && hasTemper(e)) consider(e, prey);
    carry(e, prey, dt);
  }
}
function goOn(e: Entity, dt: number) {
  const kind = Acting.act.of(e), before = actShare(e);
  // It has to come to the dead first, and loses heart if you do as well.
  if (kind === "sniff") {
    const { x, z } = Temper.grave, prey = Enemy.prey[e];
    if (hypot(Position.x[prey] - x[e], Position.z[prey] - z[e]) < 2.6 || distanceTo(e, prey) < 2.4) { Acting.remove(e); return; }
    if (hypot(Position.x[e] - x[e], Position.z[e] - z[e]) > .75 && Acting.age[e] <= 0) {
      Acting.walked[e] += dt;
      if (Acting.walked[e] > 4) Acting.remove(e);
      return;
    }
  }
  Acting.age[e] += dt;
  if (kind === "howl" && before < .5 && actShare(e) >= .5) rouse(e);
  if (Acting.age[e] >= Acting.length[e]) {
    Acting.remove(e);
    // Whoever has mourned or trembled for long enough goes at you in earnest.
    if (kind === "glare" || kind === "cringe") { Temper.roused[e] = max(Temper.roused[e], 5); Enemy.timer[e] = min(Enemy.timer[e], .2); }
  }
}
const hears = 14;
function rouse(e: Entity) {
  for (const other of pack) {
    if (!Enemy.has(other) || distanceTo(e, other) > hears) continue;
    Temper.roused[other] = 6;
    if (isWolf(other)) Temper.howlIn[other] = 15 + 4 * roll(other);
    else if (isHyena(other) && !Acting.has(other) && roll(other) < .6) soon(other, "cackle", .2 + .8 * roll(other));
  }
}
const howling = (e: Entity) => pack.some(other => other !== e && actOf(other) === "howl");
function consider(e: Entity, prey: Entity) {
  const d = distanceTo(e, prey), wolf = isWolf(e), pending = Temper.pending.of(e);
  if (pending) {
    if (Temper.pendingIn[e] <= 0) act(e, pending);
    return;
  }
  // Nobody is left to fight.
  if (!isStanding(prey)) {
    if (Temper.actIn[e] <= 0 && !(wolf && howling(e))) act(e, wolf ? "howl" : "cackle");
    return;
  }
  const alone = pack.length === 1 && !Wave.queued[arena] && Wave.size[arena] > 1;
  if (alone && !Temper.stands[e] && d < 9) {
    Temper.stands[e] = 1;
    act(e, wolf ? "howl" : "cringe");
    return;
  }
  if (wolf) {
    // Somebody else has to be there to keep you busy meanwhile.
    if (Temper.howlIn[e] <= 0 && Enemy.timer[e] > .3 && d > 4.2 && d < 9 && (pack.length > 1 || !Temper.stands[e]) && !howling(e)) act(e, "howl");
    return;
  }
  // The laugh is for a bite that went home, or for nothing at all.
  if (Temper.gloats[e]) {
    Temper.gloats[e] = 0;
    if (roll(e) < .7) act(e, "cackle");
    return;
  }
  if (Temper.fled[e] && Temper.actIn[e] <= 0) {
    Temper.fled[e] = 0;
    const { x, z } = Temper.grave, clear = hypot(Position.x[prey] - x[e], Position.z[prey] - z[e]) > 3.6;
    if (clear && !pack.some(other => actOf(other) === "sniff")) { act(e, "sniff"); return; }
  }
  const { observed } = Runner, comes = ((Position.x[e] - Position.x[prey]) * observed.x[prey] + (Position.z[e] - Position.z[prey]) * observed.y[prey]) / max(.1, d);
  if (Temper.shyIn[e] <= 0 && d < 3.3 && comes > 2 && offFront(prey, e) < .5 && !weak(prey) && Temper.roused[e] <= 0) {
    Temper.shyIn[e] = 4 + 2 * roll(e);
    act(e, "shy");
    return;
  }
  if (Temper.actIn[e] <= 0 && Enemy.timer[e] > .5 && d > 3.4 && d < 9) {
    if (roll(e) < .3) act(e, "cackle"); else Temper.actIn[e] = 1.5 + 2 * roll(e);
  }
}
// The head is on you before the body is. This is what the pose is made from.
function carry(e: Entity, prey: Entity, dt: number) {
  const d = distanceTo(e, prey), toward = heading(Position.x[prey] - Position.x[e], Position.z[prey] - Position.z[e]), wolf = isWolf(e);
  const watches = !Attacking.has(e) && !Reeling.has(e) && d < 12 && isStanding(prey), kind = actOf(e);
  // On the run it takes one look over its shoulder.
  const share = kind ? actShare(e) : 0, glances = share > .3 && share < .62;
  const look = watches && kind !== "sniff" && kind !== "howl" && (kind !== "bolt" || glances) ? clamp(turnTo(Facing.yaw[e], toward), -1.15, 1.15) : 0;
  Temper.look[e] = damp(Temper.look[e], look, 6.5, dt);
  const stalks = wolf && watches && d < 7.5 && !kind && Enemy.timer[e] > .3;
  Temper.stalk[e] = damp(Temper.stalk[e], Number(stalks), 5, dt);
  const afraid = isHyena(e) && watches && !kind && d < 5.5 && offFront(prey, e) < .9 && !weak(prey) && Temper.roused[e] <= 0;
  Temper.fear[e] = damp(Temper.fear[e], Number(afraid), 6, dt);
}

// One of the pack has fallen here.
export function witness(x: number, z: number, fallen: Entity) {
  if (!hasWits()) return;
  for (const e of living.enemies) {
    const d = hypot(Position.x[e] - x, Position.z[e] - z);
    if (e === fallen || d > 9 || Attacking.has(e) || !hasTemper(e) || Temper.nerveIn[e] > 0) continue;
    Temper.nerveIn[e] = 8 + 3 * roll(e);
    const prey = Enemy.prey[e];
    if (isWolf(e)) { if (distanceTo(e, prey) > 2.8) soon(e, "glare", .15 + .3 * roll(e)); continue; }
    Temper.grave.x[e] = x;
    Temper.grave.z[e] = z;
    Acting.remove(e);
    if (weak(prey)) { soon(e, "cackle", .5 + .5 * roll(e)); continue; }
    Temper.fled[e] = 1;
    soon(e, "bolt", .04 + .22 * roll(e));
  }
}

// ---- Which way it goes
export interface Move { x: number; z: number; pace: number; quick: number }
const move: Move = { x: 0, z: 0, pace: 1, quick: 4 };
// Away from the nearest of the pack, round the fighter. Above nought is one way
// round, below it the other.
function spread(e: Entity, prey: Entity) {
  const bearing = (o: Entity) => atan2(Position.z[o] - Position.z[prey], Position.x[o] - Position.x[prey]), mine = bearing(e);
  let push = 0;
  for (const o of pack) {
    if (o === e || !Enemy.has(o) || Enemy.prey[o] !== prey || distanceTo(o, prey) > 9) continue;
    const off = turnTo(bearing(o), mine), near = max(0, 1.5 - Math.abs(off));
    push += (off < 0 ? -1 : 1) * near;
  }
  return clamp(push, -1.4, 1.4);
}
// How far it is squared up to its prey, or turned the way it prowls.
export const prowlTurn = (e: Entity) => isWolf(e) && !Acting.has(e) ? -.62 * Temper.stalk[e] * Temper.round[e] * smoothstep(Enemy.timer[e], .2, .7) : 0;
export const facesAway = (e: Entity) => { const kind = actOf(e); return kind === "bolt" || (kind === "sniff" && Acting.age[e] <= 0); };
// Those without a temper of their own only take care to come from every side.
export function spreadOut(e: Entity, prey: Entity, velocity: { x: number; z: number }) {
  const d = max(.1, distanceTo(e, prey)), push = .55 * spread(e, prey), rx = Position.x[e] - Position.x[prey], rz = Position.z[e] - Position.z[prey];
  velocity.x -= push * rz / d;
  velocity.z += push * rx / d;
}
export function planMove(e: Entity, prey: Entity, range: number, waits: boolean): Move | undefined {
  const wolf = isWolf(e), kind = actOf(e);
  if (!wolf && !isHyena(e)) return;
  const dx = Position.x[prey] - Position.x[e], dz = Position.z[prey] - Position.z[e], d = max(.05, hypot(dx, dz)), ux = dx / d, uz = dz / d;
  const go = (radial: number, round: number, pace: number, quick = 4) => {
    move.x = ux * radial + uz * round; move.z = uz * radial - ux * round; move.pace = pace; move.quick = quick;
    return move;
  };
  if (kind) {
    const t = actShare(e), way = Acting.way[e];
    if (kind === "feint") return t < .52 ? go(1, 0, .28 * (1 - t), 9) : go(-.35, way, 1.75 * (1 - smoothstep(t, .8, 1)), 26);
    if (kind === "shy") return go(-1, .3 * way, 1.9 * (1 - smoothstep(t, .6, 1)), 26);
    if (kind === "bolt") return go(-1, .55 * way * sin(5 * t), 1.95 * (1 - .75 * smoothstep(t, .75, 1)), 16);
    if (kind === "sniff" && Acting.age[e] <= 0) {
      const gx = Temper.grave.x[e] - Position.x[e], gz = Temper.grave.z[e] - Position.z[e], far = max(.05, hypot(gx, gz));
      move.x = gx / far; move.z = gz / far; move.pace = .62; move.quick = 5;
      return move;
    }
    return go(0, 0, kind === "cackle" ? .25 : 0, 9);
  }
  const roused = Temper.roused[e] > 0 ? 1.15 : 1, comes = Enemy.timer[e] < .75 && !waits, apart = spread(e, prey);
  if (wolf) {
    const at = comes ? .78 * range : 4.4;
    // It keeps going round one way until another of them is there.
    if (Math.abs(apart) > .5) Temper.round[e] = Math.sign(apart);
    const near = 1 - smoothstep(d, at + 1.2, at + 3);
    return go(clamp((d - at) * .8, -1, 1), near * (comes ? .25 * Temper.round[e] : .62 * Temper.round[e] + .35 * apart), roused * (comes ? 1.25 : 1 - .5 * near), comes ? 6 : 4);
  }
  // Behind you, and in short runs with a stop to see whether you have noticed.
  const back = Facing.yaw[prey], behind = turnTo(atan2(-dz, -dx), atan2(cos(back), sin(back)));
  const at = comes ? .8 * range : 3.6, near = 1 - smoothstep(d, at + 1.5, at + 3.5);
  const beat = now / 1.02 + .37 * (Enemy.variant[e] % 17), runs = comes || beat - floor(beat) < .56;
  return go(clamp((d - at) * .9, -1, 1), near * (comes ? .4 : 1) * clamp(-.9 * behind - .5 * apart, -1.1, 1.1), roused * (comes ? 1.5 : near > .5 ? runs ? 1.6 : .06 : 1.1), 15);
}
export const actCycle = (e: Entity) => actOf(e) === "feint" ? cycled(actShare(e)) : -1;
