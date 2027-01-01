import { MathUtils } from "three";
import { hyenaFolk, wolfFolk } from "../beastfolk";
import { cutEnd } from "../motion";
import { cycled, faked, pawing } from "../moodPose";
import { type Entity } from "./ecs";
import { fx } from "./effects";
import { isStanding, swingOf } from "./fighter";
import { heading, turnTo } from "./footing";
import { roll } from "./luck";
import { Acting, type ActKind, arena, Attacking, Enemy, Facing, Health, Knocked, LeapMemory, living, Position, Reeling, Runner, Study, Sword,
  Temper, Wave } from "./schema";
import { now } from "./time";
import { afterWay, bereave, calm, commits, considerWay, goOnWay, isApe, isCroc, isRam, turnsAway, wayMove } from "./ways";

// What the enemies are like between their attacks. This is the wolf and the
// hyena, and the other four are in ways.ts. The wolf is proud: it stalks,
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
export const actSeconds: Record<ActKind, number> = { howl: 1.8, glare: 1, feint: .78, cackle: 1.25, shy: .44, bolt: 1.2, sniff: 2.1, cringe: 1.2,
  taunt: 1.9, clap: 1.3, fake: 1.1, tantrum: 1.5, scamper: 1.0, paw: 1.25, charge: 1.45, skid: .75, daze: 2.4, duel: 1.9, shove: .7, bellow: 1.5, lurk: 9 };
const isWolf = (e: Entity) => Enemy.form[e] === wolfFolk, isHyena = (e: Entity) => Enemy.form[e] === hyenaFolk;
export const hasTemper = (e: Entity) => isWolf(e) || isHyena(e);
export const actOf = (e: Entity) => Acting.has(e) ? Acting.act.of(e) : undefined;
export const actShare = (e: Entity) => min(1, Acting.age[e] / Acting.length[e]);

export function act(e: Entity, kind: ActKind, length = actSeconds[kind]) {
  Acting.add(e, { act: kind, length, way: roll(e) < .5 ? 1 : -1 });
  Temper.pending.set(e, undefined);
  Temper.actIn[e] = 2.6 + 3 * roll(e);
  // A cry comes with the breath behind it, a little after the body.
  fx.enemyActs(e, kind);
}
// It will do this in a moment. Nobody answers at once, and no two together.
export function soon(e: Entity, kind: ActKind, after: number) {
  Temper.pending.set(e, kind);
  Temper.pendingIn[e] = after;
}

export const distanceTo = (e: Entity, p: Entity) => hypot(Position.x[p] - Position.x[e], Position.z[p] - Position.z[e]);
// How far off the way that the fighter faces an enemy stands. Pi is right behind.
export const offFront = (prey: Entity, e: Entity) => Math.abs(turnTo(Facing.yaw[prey], heading(Position.x[e] - Position.x[prey], Position.z[e] - Position.z[prey])));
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
// ---- Where each belongs
// The pack has a ring of places round a fighter, that turns with the way they
// run. The first is right behind them, the others go forwards on both sides,
// and straight ahead there is always a way out.
//
// Places are dealt out in the order in which everybody stands already, so that
// nobody has to cross anybody else. Two are called in to strike. The rest hold
// their places until it is their turn.
const topSpeed = 6.3, foremost = 2.55;
function takePlaces(prey: Entity, dt: number) {
  const { course, observed } = Runner, x = observed.x[prey], z = observed.y[prey], speed = hypot(x, z);
  if (speed > 1.2) course[prey] += clamp(turnTo(course[prey], atan2(z, x)), -3.5 * dt, 3.5 * dt);
  const mine = pack.filter(e => Enemy.has(e) && Enemy.prey[e] === prey && !isApe(e) && actOf(e) !== "lurk"), back = course[prey] + PI;
  const side = new Map(mine.map(e => {
    let off = turnTo(back, atan2(Position.z[e] - Position.z[prey], Position.x[e] - Position.x[prey]));
    // Straight ahead is both the first and the last of the ring. It stays on its side.
    if (Math.abs(off) > 2.4 && off * Temper.place[e] < 0) off += off < 0 ? 2 * PI : -2 * PI;
    return [e, off];
  }));
  mine.sort((a, b) => side.get(a)! - side.get(b)! || a - b);
  const reach = min(foremost, .62 * mine.length);
  for (const [i, e] of mine.entries()) Temper.place[e] = damp(Temper.place[e], mine.length > 1 ? reach * (2 * i / (mine.length - 1) - 1) : clamp(side.get(e)!, -2, 2), 3, dt);
  let free = 2 - pack.filter(e => Enemy.has(e) && Enemy.prey[e] === prey && (Attacking.has(e) || commits(e))).length;
  const worth = (e: Entity) => eagerness(e, prey) - .22 * distanceTo(e, prey) + .5 * Temper.called[e];
  // The second comes from another side than the first.
  const busy = mine.filter(e => Attacking.has(e) || commits(e)), beside = (e: Entity) => busy.some(other => Math.abs(turnTo(side.get(e)!, side.get(other)!)) < 1.1);
  const able = mine.filter(e => !Attacking.has(e) && !Acting.has(e) && !Reeling.has(e) && Enemy.timer[e] < .75).sort((a, b) => worth(b) - worth(a) || a - b);
  for (const e of mine) Temper.called[e] = 0;
  for (const near of [false, true]) for (const e of able) if (free > 0 && !Temper.called[e] && (near || !beside(e))) { free--; Temper.called[e] = 1; busy.push(e); }
}
// Which way somebody comes from who arrives while the fighter runs, or nothing.
export const arrival = (prey: Entity, dice: () => number) => {
  if (!hasWits() || hypot(Runner.observed.x[prey], Runner.observed.y[prey]) < 2.5 || dice() > .75) return;
  const way = Runner.course[prey] + 1.7 * (dice() - .5);
  return atan2(cos(way), sin(way));
};
export function stepTempers(dt: number) {
  if (!hasWits()) return;
  pack.length = 0;
  pack.push(...living.enemies.list());
  for (const e of pack) {
    const prey = Enemy.prey[e], busy = Attacking.has(e) || Reeling.has(e);
    for (const clock of [Temper.actIn, Temper.shyIn, Temper.nerveIn, Temper.howlIn, Temper.roused, Temper.pendingIn]) clock[e] = max(0, clock[e] - dt);
    Temper.still[e] = hypot(Runner.observed.x[prey], Runner.observed.y[prey]) < .5 && swingOf(prey) < 0 ? Temper.still[e] + dt : 0;
    if (Temper.roused[e] > 0 && !busy) Enemy.timer[e] -= .8 * dt;
    calm(e, dt);
    if (Acting.has(e)) goOn(e, dt);
    else if (!busy) consider(e, prey);
    carry(e, prey, dt);
  }
  for (const f of living.fighters) takePlaces(f, dt);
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
  // On the way to another it has not begun yet.
  if (!((kind === "lurk" || kind === "duel") && waits(e))) Acting.age[e] += dt;
  if (goOnWay(e, kind, before, dt)) return;
  if (kind === "howl" && before < .5 && actShare(e) >= .5) rouse(e);
  if (Acting.age[e] >= Acting.length[e]) {
    Acting.remove(e);
    afterWay(e, kind);
    // Whoever has mourned or trembled for long enough goes at you in earnest.
    if (kind === "glare" || kind === "cringe") { Temper.roused[e] = max(Temper.roused[e], 5); Enemy.timer[e] = min(Enemy.timer[e], .2); }
  }
}
const waits = (e: Entity) => Acting.age[e] <= 0 && (actOf(e) === "duel" || hypot(Position.x[e] - Temper.grave.x[e], Position.z[e] - Temper.grave.z[e]) > .7);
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
  if (!hasTemper(e)) { considerWay(e, prey, pack); return; }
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
  if (Temper.shyIn[e] <= 0 && d < 4.4 && comes > 2 && offFront(prey, e) < .5 && !weak(prey) && Temper.roused[e] <= 0) {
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
  const look = watches && kind !== "sniff" && kind !== "howl" && (kind !== "bolt" && kind !== "scamper" || glances) ? clamp(turnTo(Facing.yaw[e], toward), -1.15, 1.15) : 0;
  Temper.look[e] = damp(Temper.look[e], look, 6.5, dt);
  const stalks = isCroc(e) ? kind === "lurk" && Acting.age[e] > 0 : wolf && watches && d < 7.5 && !kind && Enemy.timer[e] > .3;
  Temper.stalk[e] = damp(Temper.stalk[e], Number(stalks), 5, dt);
  const afraid = isHyena(e) && watches && !kind && d < 5.5 && offFront(prey, e) < .9 && !weak(prey) && Temper.roused[e] <= 0;
  Temper.fear[e] = damp(Temper.fear[e], Number(afraid), 6, dt);
}

// One of the pack has fallen here.
export function witness(x: number, z: number, fallen: Entity) {
  if (!hasWits()) return;
  bereave(fallen);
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

// One that you have outrun gives up the chase, and comes again from where you
// are going. A wounded one stays, so that nobody heals like that.
export const slippedAway = (e: Entity) => !Acting.has(e) && !Attacking.has(e) && !Reeling.has(e) && Health.left[e] === Health.most[e] &&
  hypot(Runner.observed.x[Enemy.prey[e]], Runner.observed.y[Enemy.prey[e]]) > 2.5;

// ---- Which way it goes
export interface Move { x: number; z: number; pace: number; quick: number }
const move: Move = { x: 0, z: 0, pace: 1, quick: 4 };
// How far it is squared up to its prey, or turned the way it prowls.
export const prowlTurn = (e: Entity) => isWolf(e) && !Acting.has(e) ? -.62 * Temper.stalk[e] * Temper.round[e] * smoothstep(Enemy.timer[e], .2, .7) : 0;
export const facesAway = (e: Entity) => { const kind = actOf(e); return kind === "bolt" || (kind === "sniff" && Acting.age[e] <= 0) || turnsAway(e); };
export function planMove(e: Entity, prey: Entity, range: number): Move | undefined {
  const wolf = isWolf(e), hyena = isHyena(e), kind = actOf(e);
  if (!wolf && !hyena) { const way = wayMove(e, prey); if (way) return way; }
  // The others have their own way of closing in, once it is their turn.
  if (!wolf && !hyena && Temper.called[e]) return;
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
  const roused = Temper.roused[e] > 0 ? 1.15 : 1, comes = Temper.called[e] === 1, { observed } = Runner;
  const runs = hypot(observed.x[prey], observed.y[prey]), chased = smoothstep(runs, 1.5, 4.5);
  // Whoever has a place in front or at the side goes to where you are going to be.
  const wide = smoothstep(Math.abs(Temper.place[e]), .5, 1.6), ahead = comes ? .3 : (.25 + .95 * wide) * smoothstep(d, 2, 6);
  const lx = Position.x[e] - Position.x[prey] - ahead * observed.x[prey], lz = Position.z[e] - Position.z[prey] - ahead * observed.y[prey], far = max(.05, hypot(lx, lz));
  const beat = now / 1.02 + .37 * (Enemy.variant[e] % 17), prowls = .30 * sin(.9 * now + 1.7 * (Enemy.variant[e] % 11));
  const hold = wolf ? 4.5 : hyena ? 3.9 : isRam(e) ? 6.4 : range + 1.6, off = turnTo(atan2(lz, lx), Runner.course[prey] + PI + Temper.place[e] + prowls * (1 - chased));
  // It comes straight in from its own side, and goes round in a wide arc to reach another.
  const at = comes ? (wolf ? .78 : .8) * range : hold + 1.1 * min(1, Math.abs(off) / 1.6), round = comes ? .3 * clamp(off, -.8, .8) : clamp(1.5 * off, -1.25, 1.25);
  const radial = clamp((far - at) * .8, -1, 1), rx = lx / far, rz = lz / far;
  move.x = -rx * radial - rz * round; move.z = -rz * radial + rx * round;
  if (!comes && Math.abs(off) > .12) Temper.round[e] = Math.sign(off);
  // It is never as fast as you are, but it cuts the corner.
  const lost = smoothstep(far * min(1.6, Math.abs(off)) + max(0, far - at), 1, 5), burst = min(topSpeed / Enemy.pace[e], 1 + 1.25 * lost * chased);
  const still = (1 - lost) * (1 - chased);
  // In its place the wolf prowls to and fro, and the hyena runs a little and stops.
  const idles = wolf ? 1 - .5 * still : hyena && still > .5 ? (beat - floor(beat) < .56 ? 1.5 : .06) : 1;
  move.pace = roused * (comes ? (wolf ? 1.25 : hyena ? 1.5 : 1) * max(1, .8 * burst) : idles * burst);
  move.pace = min(move.pace, topSpeed / Enemy.pace[e]);
  move.quick = hyena ? 12 : comes ? 6 : 4;
  return move;
}
// Acts that borrow the beginning or the end of an attack.
export const actCycle = (e: Entity) => {
  const kind = actOf(e), t = kind ? actShare(e) : 0;
  return kind === "feint" ? cycled(t) : kind === "paw" ? pawing(t) : -1;
};
export const throwCycle = (e: Entity) => actOf(e) === "fake" ? faked(actShare(e)) : -1;
