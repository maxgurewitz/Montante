import { MathUtils, Vector2, Vector3 } from "three";
import { apeFolk, bestiary, bullForm, crocForm, ramFolk } from "../bestiary";
import { fighterContact } from "../shotMotion";
import type { Entity } from "./ecs";
import { fx } from "./effects";
import { everyFighter, isStanding } from "./fighter";
import { heading, turnTo } from "./footing";
import { shove, strikeHero } from "./hits";
import { land } from "./land";
import { inPicture, inView, looksNow } from "./hunting";
import { roll } from "./luck";
import { Acting, type ActKind, arena, Attacking, type AttackKind, Clock, Enemy, Facing, Health, living, Position, Reeling, Runner, seatOf, Temper, Velocity } from "./schema";
import { act, actOf, actSeconds, actShare, distanceTo, type Move, offFront, soon } from "./temper";
import { now } from "./time";
import { wood } from "./wood";

// What the other four are like, apart from the wolf and the hyena.
//
//   The macaque heckles. It hides behind the large ones, mocks you, pretends to
//   throw and loses its temper when nothing works.
//   The ram bears a grudge. It paws the ground and charges in a straight line,
//   into you, into a tree or into its own kind.
//   The Minotaur is proud. It walks, and the small ones get out of its way or are
//   put out of it. Every wound makes it worse.
//   The crocodile lies in wait in the tall grass.
//
//   considerWay   what it does next, if nothing holds it
//   goOnWay       what an act brings about while it lasts
//   overture      what comes before an attack, or in its place
//   wayMove       which way it goes
//   collide       whom a charge has run into

const { clamp, damp, smoothstep } = MathUtils, { cos, hypot, max, min, PI, sin } = Math;
export const isApe = (e: Entity) => Enemy.form[e] === apeFolk;
export const isRam = (e: Entity) => Enemy.form[e] === ramFolk;
export const isBull = (e: Entity) => Enemy.form[e] === bullForm;
export const isCroc = (e: Entity) => Enemy.form[e] === crocForm;
const sizeOf = (e: Entity) => bestiary[Enemy.form[e]].size;
const idle = (e: Entity) => !Acting.has(e) && !Attacking.has(e) && !Reeling.has(e);
const toward = (e: Entity, x: number, z: number) => heading(x - Position.x[e], z - Position.z[e]);
// How fast the fighter comes at it.
const comes = (e: Entity, prey: Entity) => {
  const { observed } = Runner, dx = Position.x[e] - Position.x[prey], dz = Position.z[e] - Position.z[prey];
  return (dx * observed.x[prey] + dz * observed.y[prey]) / max(.1, hypot(dx, dz));
};

// ---- What others take note of
// Acts that are half an attack, so they take one of the two turns.
export const commits = (e: Entity) => { const kind = actOf(e); return kind === "feint" || kind === "fake" || kind === "paw" || kind === "charge"; };
// Nothing makes way for it, and it makes way for nobody.
export const ploughs = (e: Entity) => { const kind = actOf(e); return kind === "charge" || kind === "duel"; };
// It has left itself open, and a cut goes twice as deep.
export const openness = (e: Entity) => { const kind = actOf(e); return (kind === "daze" || kind === "stumble" || kind === "taunt" || kind === "clap") ? 2 : 1; };
// The temper in which it walks up to you.
export const spirit = (e: Entity) => isBull(e) ? 1.06 + .2 * Temper.rage[e] : 1;
export const restOf = (e: Entity, rest: number) => isBull(e) ? rest * (1 - .33 * Temper.rage[e]) : isRam(e) ? rest * (1 - .2 * Temper.grudge[e]) : isApe(e) && Temper.raves[e] > 0 ? .3 * rest : rest;
export const raves = (e: Entity) => isApe(e) && Temper.raves[e] > 0;
// From here a ram begins its run, and not its blow.
export const chargesFrom = 11, buttsFrom = 3.5, runsFrom = 7;

// Which way it turns, if that is neither where it goes nor its prey.
export function yawFor(e: Entity): number | undefined {
  const kind = actOf(e);
  if (kind === "charge") return Temper.aim[e];
  if (kind === "skid" || kind === "daze" || kind === "stumble") return Facing.yaw[e];
  if (kind === "lurk") return Acting.age[e] > 0 ? toward(e, Position.x[Enemy.prey[e]], Position.z[Enemy.prey[e]]) : undefined;
  if (kind === "duel" || kind === "shove") { const other = Temper.rival[e]; return Enemy.has(other) ? toward(e, Position.x[other], Position.z[other]) : Facing.yaw[e]; }
  // It shows you its behind, and looks round at you.
  if (kind === "taunt") { const prey = Enemy.prey[e]; return toward(e, Position.x[prey], Position.z[prey]) + (actShare(e) < .56 ? 2.35 * Acting.way[e] : 0); }
}
export const turnsAway = (e: Entity) => { const kind = actOf(e); return kind === "scamper" || (kind === "lurk" && Acting.age[e] <= 0); };

// ---- What it does next
export function considerWay(e: Entity, prey: Entity, pack: readonly Entity[]) {
  const d = distanceTo(e, prey);
  if (isApe(e)) heckle(e, prey, d);
  else if (isRam(e)) brood(e, prey, d, pack);
  else if (isBull(e)) lordIt(e, prey, d, pack);
  else if (isCroc(e)) prowl(e, prey, d);
}
function heckle(e: Entity, prey: Entity, d: number) {
  if (!isStanding(prey)) { if (Temper.actIn[e] <= 0) act(e, roll(e) < .5 ? "taunt" : "clap"); return; }
  if (Temper.raves[e] > 0) return;
  if (Temper.misses[e] >= 2) { Temper.misses[e] = 0; act(e, "tantrum"); return; }
  if (Temper.shyIn[e] <= 0 && (d < 2.5 || (d < 4.4 && comes(e, prey) > 1.2 && offFront(prey, e) < 1.1))) {
    Temper.shyIn[e] = 2.8 + 1.4 * roll(e);
    act(e, "scamper");
    return;
  }
  if (Temper.actIn[e] <= 0 && Enemy.timer[e] > .25 && d > 4.4 && d < 10)
    if (roll(e) < .65) act(e, "taunt"); else Temper.actIn[e] = 1 + 2 * roll(e);
}
function brood(e: Entity, prey: Entity, d: number, pack: readonly Entity[]) {
  if (Temper.wayIn[e] > 0 || d < 4.6 || !isStanding(prey)) return;
  // Who goes first? That has to be settled between the two of them.
  const other = pack.find(o => o !== e && isRam(o) && Enemy.prey[o] === prey && idle(o) && distanceTo(e, o) < 7 && distanceTo(o, prey) > 4.6);
  if (!other) return;
  for (const one of [e, other]) Temper.wayIn[one] = 13 + 5 * roll(one);
  if (roll(e) > .7) return;
  Temper.rival[e] = other; Temper.rival[other] = e;
  act(e, "duel"); act(other, "duel");
}
function lordIt(e: Entity, prey: Entity, d: number, pack: readonly Entity[]) {
  const wounds = min(2, Health.most[e] - Math.ceil(Health.left[e]));
  if (wounds > Temper.rage[e]) { Temper.rage[e] = wounds; act(e, "bellow"); return; }
  if (Temper.wayIn[e] > 0 || d < 2.5) return;
  // Somebody small stands between it and you.
  const ahead = toward(e, Position.x[prey], Position.z[prey]);
  const small = pack.find(o => o !== e && sizeOf(o) < .95 * sizeOf(e) && !isCroc(o) && !Reeling.has(o) && !Attacking.has(o) && distanceTo(e, o) < 1.3 + .6 * sizeOf(e) && Math.abs(turnTo(ahead, toward(e, Position.x[o], Position.z[o]))) < .8);
  if (!small) return;
  Temper.wayIn[e] = 3 + 2 * roll(e);
  Temper.rival[e] = small;
  act(e, "shove");
}
function prowl(e: Entity, prey: Entity, d: number) {
  if (Temper.wayIn[e] > 0 || d < 4.8 || !isStanding(prey)) return;
  Temper.wayIn[e] = 2.5;
  // Where the grass is high, not far out of its way, and where you may come past.
  const { course, observed } = Runner, runs = hypot(observed.x[prey], observed.y[prey]), from = runs > 1.5 ? course[prey] : Math.atan2(Position.z[e] - Position.z[prey], Position.x[e] - Position.x[prey]);
  let best = .4, found = false;
  for (let i = 0; i < 12; i++) {
    const a = from + (runs > 1.5 ? .28 : .45) * (i % 2 ? 1 : -1) * Math.ceil(i / 2) * .5, r = 6 + 1.5 * (i % 3) + .5 * runs;
    const x = Position.x[prey] + r * cos(a), z = Position.z[prey] + r * sin(a), far = hypot(x - Position.x[e], z - Position.z[e]);
    if (far > 11 || !wood.open(x, z, 1)) continue;
    const worth = land().tallGrass(x, z, 1.5) - .018 * far;
    if (worth > best) { best = worth; found = true; Temper.grave.x[e] = x; Temper.grave.z[e] = z; }
  }
  if (found) act(e, "lurk");
}
// A fighter has been hurt, by whomever.
export function relish(f: Entity) {
  for (const e of living.enemies) if (isApe(e) && Enemy.prey[e] === f && idle(e) && !Temper.pending.of(e) && Temper.nerveIn[e] <= 0 && distanceTo(e, f) > 3.2 && roll(e) < .85) {
    Temper.nerveIn[e] = 4;
    soon(e, "clap", .15 + .35 * roll(e));
  }
}
// Somebody has fallen. Whoever hid behind them is beside itself.
export function bereave(fallen: Entity) {
  for (const e of living.enemies) {
    if (e === fallen || !isApe(e) || Temper.cover[e] !== fallen) continue;
    Temper.cover[e] = 0;
    if (!Attacking.has(e) && Temper.raves[e] <= 0) soon(e, "tantrum", .2 + .25 * roll(e));
  }
  // It was still laughing. That gives the rest something to think about.
  if (isApe(fallen) && openness(fallen) > 1) for (const e of living.enemies) if (e !== fallen && distanceTo(e, fallen) < 9) Enemy.timer[e] = max(Enemy.timer[e], 1.1);
}
// A stone or a leap came to nothing.
export function missed(e: Entity, hit: boolean) { 
  if (!Enemy.has(e)) return;
  if (isApe(e)) Temper.misses[e] = hit ? 0 : Temper.misses[e] + 1;
  else if (isRam(e)) Temper.grudge[e] = hit ? 0 : min(3, Temper.grudge[e] + 1);
}

// ---- While it lasts
export function goOnWay(e: Entity, kind: ActKind, before: number, dt: number): boolean {
  const t = actShare(e), prey = Enemy.prey[e], crosses = (moment: number) => before < moment && t >= moment;
  if (kind === "paw") {
    // It makes up its mind a good moment before it goes, both which way and how
    // far. The angrier, the less carefully it aims.
    const left = (1 - t) * Acting.length[e];
    if (left > decides) {
      const yaw = meets(e, prey, left, leads) + .04 * Temper.grudge[e] * Acting.way[e], far = max(shortest, meets.far);
      Temper.aim[e] = yaw;
      Temper.grave.x[e] = Position.x[e] - far * sin(yaw);
      Temper.grave.z[e] = Position.z[e] - far * cos(yaw);
    }
    if (t < 1) return false;
    act(e, "charge");
    return true;
  }
  if (kind === "charge") {
    const { x, z } = Position, { grave } = Temper, yaw = Temper.aim[e], ahead = -(x[prey] - x[e]) * sin(yaw) - (z[prey] - z[e]) * cos(yaw);
    const left = -(grave.x[e] - x[e]) * sin(yaw) - (grave.z[e] - z[e]) * cos(yaw);
    // It bends its line a little as it comes. Near you it can't any more, and that
    // is the moment to step aside.
    if (ahead < commitsAt) Acting.walked[e] = 1;
    if (!Acting.walked[e]) Temper.aim[e] += clamp(turnTo(yaw, meets(e, prey, 0, leads)), -bends * dt, bends * dt);
    // It brakes where it thought you would be, and slides a little way on. Whoever
    // stepped aside then stands right next to it.
    if (left > 0 && t < 1) return false;
    Temper.grudge[e] = min(3, Temper.grudge[e] + 1);
    act(e, "skid");
    return true;
  }
  if (kind === "duel") return duel(e, before, t, dt);
  if (kind === "shove" && crosses(.42)) {
    const other = Temper.rival[e];
    if (Enemy.has(other) && distanceTo(e, other) < 1.9 + .6 * sizeOf(e)) aside(e, other, toward(e, Position.x[prey], Position.z[prey]), 1.15);
  }
  if (kind === "bellow" && crosses(.74)) {
    fx.enemyStomps(e, Position.at(e), 1.6);
    for (const f of living.standing) if (distanceTo(e, f) < 2.7) {
      const yaw = toward(e, Position.x[f], Position.z[f]);
      strikeHero(f, e, Math.round(.45 * Enemy.damage[e]), Position.at(e), yaw, { strength: .9, direction: push.set(-sin(yaw), -cos(yaw)) });
    }
    for (const f of everyFighter()) { const felt = max(0, 1 - distanceTo(e, f) / 9); if (felt) fx.shake(f, .16 * felt); }
    // Nobody small wants to stand there now.
    for (const o of living.enemies) if (o !== e && idle(o) && sizeOf(o) < .9 && distanceTo(e, o) < 5) soon(o, isApe(o) ? "scamper" : "shy", .05 + .2 * roll(o));
  }
  if (kind === "lurk") return lurk(e, prey, dt);
  return false;
}
// Where it has to go to meet you, if you go on as you do now, and how far that
// is. Of the way that you will have gone by then it turns to only this `share`.
function meets(e: Entity, prey: Entity, wait: number, share: number) {
  const { observed } = Runner, { x, z } = Position;
  let after = wait;
  for (let i = 0; i < 3; i++) after = min(1.9, wait + hypot(x[prey] + after * observed.x[prey] - x[e], z[prey] + after * observed.y[prey] - z[e]) / runsAt(e));
  meets.far = hypot(x[prey] + after * observed.x[prey] - x[e], z[prey] + after * observed.y[prey] - z[e]);
  return toward(e, x[prey] + share * after * observed.x[prey], z[prey] + share * after * observed.y[prey]);
}
meets.far = 0;
const decides = .33, leads = .5, shortest = 3, commitsAt = 6, bends = .3, patience = 7;
function lurk(e: Entity, prey: Entity, dt: number) {
  const { x, z } = Temper.grave, d = distanceTo(e, prey), leave = (after: number) => { Acting.remove(e); Temper.wayIn[e] = after; return true; };
  if (!isStanding(prey)) return leave(3);
  // Still on the way there.
  if (Acting.age[e] <= 0) {
    Acting.walked[e] += dt;
    if (hypot(Position.x[e] - x[e], Position.z[e] - z[e]) > .7) return Acting.walked[e] > 6 || d < 3.2 ? leave(5) : false;
  }
  if (d > 12.5) return leave(.5);
  const aims = Math.abs(turnTo(Facing.yaw[e], toward(e, Position.x[prey], Position.z[prey]))) < .45;
  // Nobody came. It doesn't try that again for a while.
  if (Acting.age[e] > patience) return leave(18 + 8 * roll(e));
  if (Acting.age[e] < .7 || d > 6.3 || !aims || !looksNow()) return false;
  // Out of the picture it would spring from nowhere. It gives you a moment to come
  // into view, and then goes at you without an ambush.
  if (!inPicture(prey, e)) return Acting.age[e] > 1.5 && leave(8 + 4 * roll(e));
  // Out it comes. Its own windup is the warning.
  Temper.springs[e] = 1;
  Enemy.timer[e] = 0;
  return leave(8 + 4 * roll(e));
}
function duel(e: Entity, before: number, t: number, dt: number) {
  const other = Temper.rival[e];
  // It has been settled, and the winner has a moment to himself.
  if (before >= .5) return false;
  if (!Enemy.has(other) || actOf(other) !== "duel" || Temper.rival[other] !== e) { Acting.remove(e); return true; }
  if (e > other) return false;
  if (Acting.age[e] <= 0) {
    Acting.walked[e] += dt;
    if (distanceTo(e, other) < 2.7) Acting.age[e] = Acting.age[other] = dt;
    else if (Acting.walked[e] > 3.2) { Acting.remove(e); Acting.remove(other); return true; }
    return false;
  }
  if (t < .5) return false;
  const [winner, loser] = roll(e) < .5 ? [e, other] : [other, e], at = spot.addVectors(Position.at(e), Position.at(other)).multiplyScalar(.5);
  fx.enemyStomps(e, at, .9);
  act(loser, "daze", 1.5);
  Temper.roused[winner] = 5;
  Enemy.timer[winner] = .5; Enemy.timer[loser] = 1.9;
  return loser === e;
}
const spot = new Vector3();
// Put somebody out of the way, to whichever side of the line they stand on.
function aside(e: Entity, other: Entity, yaw: number, response: number) {
  const ax = -sin(yaw), az = -cos(yaw), dx = Position.x[other] - Position.x[e], dz = Position.z[other] - Position.z[e], side = ax * dz - az * dx >= 0 ? 1 : -1;
  push.set(.45 * ax - side * az, .45 * az + side * ax).normalize();
  shove(other, "wave", { from: Position.at(e), direction: push, response, drop: .25 });
}
const push = new Vector2();

// ---- Before an attack, or in its place
export function overture(e: Entity, choice: AttackKind, distance: number, prey: Entity): boolean {
  if (isRam(e)) {
    if (distance <= buttsFrom) return false;
    if (!seen(e, prey) || (!Temper.grudge[e] && blocked(e, prey) && roll(e) < .75) || (distance < runsFrom && roll(e) < .9)) { Enemy.timer[e] = .35; return true; }
    act(e, "paw", actSeconds.paw * (1 - .13 * Temper.grudge[e]));
    return true;
  }
  if (isApe(e) && choice === "throw") {
    if (Temper.feinted[e]) { Temper.feinted[e] = 0; return false; }
    if (roll(e) > .4) return false;
    Temper.feinted[e] = 1;
    act(e, "fake");
    Enemy.timer[e] = actSeconds.fake + .15 + .3 * roll(e);
    return true;
  }
  return false;
}
const seen = (e: Entity, prey: Entity) => inView(seatOf(prey), Position.at(e), .9);
// It won't run over its own kind, unless it is angry enough.
function blocked(e: Entity, prey: Entity) {
  const dx = Position.x[prey] - Position.x[e], dz = Position.z[prey] - Position.z[e], d = max(.1, hypot(dx, dz));
  for (const o of living.enemies) {
    if (o === e) continue;
    const x = Position.x[o] - Position.x[e], z = Position.z[o] - Position.z[e], along = (x * dx + z * dz) / d;
    if (along > .3 && along < d - .2 && Math.abs(x * dz - z * dx) / d < .55 + .4 * sizeOf(o)) return true;
  }
  return false;
}

// ---- Which way it goes
const move: Move = { x: 0, z: 0, pace: 1, quick: 4 };
const along = (yaw: number, pace: number, quick: number) => { move.x = -sin(yaw); move.z = -cos(yaw); move.pace = pace; move.quick = quick; return move; };
const stay = () => along(0, 0, 10);
function goTo(e: Entity, x: number, z: number, pace: number, quick: number) {
  const dx = x - Position.x[e], dz = z - Position.z[e], far = max(.05, hypot(dx, dz));
  move.x = dx / far; move.z = dz / far; move.pace = pace * smoothstep(far, .05, .8); move.quick = quick;
  return move;
}
export const chargeSpeed = 7.8;
const runsAt = (e: Entity) => chargeSpeed + .5 * Temper.grudge[e];
export function wayMove(e: Entity, prey: Entity): Move | undefined {
  const kind = actOf(e), t = kind ? actShare(e) : 0, own = Enemy.pace[e], d = distanceTo(e, prey), at = toward(e, Position.x[prey], Position.z[prey]);
  if (kind === "charge") return along(Temper.aim[e], runsAt(e) / own, 7);
  if (kind === "skid") return along(Temper.aim[e], .9 * (1 - smoothstep(t, 0, .45)), 12);
  if (kind === "scamper") return along(at + PI + .4 * Acting.way[e] * sin(6 * t), 1.75 * (1 - .8 * smoothstep(t, .7, 1)), 16);
  if (kind === "lurk") return Acting.age[e] > 0 ? stay() : goTo(e, Temper.grave.x[e], Temper.grave.z[e], 1.35, 5);
  if (kind === "duel") {
    const other = Temper.rival[e], yaw = toward(e, Position.x[other], Position.z[other]), gap = distanceTo(e, other);
    if (Acting.age[e] <= 0) return along(yaw, 1.25, 6);
    return t < .36 ? along(yaw, -.42 * smoothstep(t, 0, .1), 8) : t < .5 && gap > 1.95 ? along(yaw, 2.1, 22) : along(yaw, gap < 1.9 ? -.5 : 0, 20);
  }
  // It stamps from one foot to the other.
  if (kind === "tantrum") return along(at + PI / 2 * (sin(2 * PI * 2.4 * Acting.age[e]) < 0 ? -1 : 1), .55 * (1 - smoothstep(t, .8, 1)), 30);
  if (kind) return stay();
  // Nobody is run down by something that they can't see.
  if (isRam(e)) {
    if (Temper.called[e] && d > buttsFrom) return runUp(e, prey);
    Temper.grave.x[e] = Temper.grave.z[e] = 0;
    return;
  }
  if (isApe(e)) return Temper.raves[e] > 0 ? along(at + .35 * sin(6 * now + e), 1.5, 12) : hide(e, prey, d);
  if (isBull(e) && !Temper.called[e]) {
    // No hurry, and no detours.
    const keeps = 5 - .7 * Temper.rage[e], radial = clamp((d - keeps) * .8, -.7, 1);
    move.x = -sin(at) * radial - .32 * cos(at) * Temper.round[e]; move.z = -cos(at) * radial + .32 * sin(at) * Temper.round[e];
    move.pace = .88 * spirit(e) * (1 + .8 * smoothstep(d, 6, 10)); move.quick = 3;
    return move;
  }
}
// It backs off for a good long run, from the nearest place where you can see it.
const place = new Vector3();
function runUp(e: Entity, prey: Entity) {
  // It keeps to that place, seen from you, and looks for a better one twice a
  // second. Each look asks for your picture, which costs a partner far away time.
  const { x, z } = Position, { grave } = Temper, from = Math.atan2(z[e] - z[prey], x[e] - x[prey]);
  if ((grave.x[e] || grave.z[e]) && Clock.tick[arena] % 30) return goTo(e, x[prey] + grave.x[e], z[prey] + grave.z[e], 1.5, 6);
  for (const r of [9, 7.5, 6]) for (let i = 0; i < 15; i++) {
    const a = from + .22 * Math.ceil(i / 2) * (i % 2 ? 1 : -1);
    place.set(x[prey] + r * cos(a), 0, z[prey] + r * sin(a));
    if (!inView(seatOf(prey), place, .9)) continue;
    grave.x[e] = place.x - x[prey]; grave.z[e] = place.z - z[prey];
    return goTo(e, place.x, place.z, 1.5, 6);
  }
}
// Behind the broadest back there is, seen from the fighter.
function hide(e: Entity, prey: Entity, d: number) {
  const fits = (o: Entity) => Enemy.has(o) && !isApe(o) && sizeOf(o) >= 1 && actOf(o) !== "lurk" && distanceTo(o, prey) < 9;
  if (!fits(Temper.cover[e])) {
    let best = 0;
    for (const o of living.enemies) if (fits(o) && (!best || sizeOf(o) - .08 * distanceTo(e, o) > sizeOf(best) - .08 * distanceTo(e, best))) best = o;
    Temper.cover[e] = best;
  }
  const o = Temper.cover[e], x = Position.x[prey], z = Position.z[prey];
  // Two of them don't stand in the same place.
  let rank = 0;
  for (const other of living.enemies) if (other < e && isApe(other)) rank++;
  if (o) {
    const a = Math.atan2(Position.z[o] - z, Position.x[o] - x) + [0, .24, -.24][rank % 3], r = max(5.2, distanceTo(o, prey) + 1.1 + .7 * sizeOf(o));
    return goTo(e, x + r * cos(a), z + r * sin(a), 1.45, 7);
  }
  const a = Math.atan2(Position.z[e] - z, Position.x[e] - x) + .30 * Temper.round[e], r = 6.6 + .6 * sin(.8 * now + 2 * rank);
  return goTo(e, x + r * cos(a), z + r * sin(a), d < 5 ? 1.4 : .9, 7);
}

// ---- Whom it has run into
const from = new Vector3(), to = new Vector3();
// Horns have a wide bearing, and whoever leaps high enough clears them.
function horns(e: Entity, dt: number, reach: number) {
  const yaw = Facing.yaw[e], v = Velocity.at(e);
  to.copy(Position.at(e)).add(push3.set(-reach * sin(yaw), .95, -reach * cos(yaw)));
  from.copy(to).addScaledVector(v, -dt);
}
const push3 = new Vector3();
export function collide(dt: number) {
  for (const e of living.enemies) {
    // What stands in the way of the Minotaur flies out of it.
    if (isBull(e) && Attacking.has(e) && hypot(Velocity.x[e], Velocity.z[e]) > 3.5) {
      horns(e, dt, .8);
      for (const o of living.enemies) if (o !== e && sizeOf(o) < .95 * sizeOf(e) && !isCroc(o) && !Reeling.has(o) && hypot(Position.x[o] - to.x, Position.z[o] - to.z) < .75 + .4 * sizeOf(o)) aside(e, o, Facing.yaw[e], 1.35);
      continue;
    }
    if (actOf(e) !== "charge" || Acting.age[e] < .12) continue;
    const size = sizeOf(e), yaw = Temper.aim[e], at = Position.at(e);
    horns(e, dt, .85 * size);
    for (const f of living.standing) {
      if (actOf(e) !== "charge" || fighterContact(from, to, Runner.before.at(f), Position.at(f), .30) > 1) continue;
      strikeHero(f, e, Math.round(1.1 * Enemy.damage[e]), at, yaw, { strength: 1.1, direction: push.set(-sin(yaw), -cos(yaw)), weight: { knockback: 2.5, recovery: 1.25 } });
      fx.enemyLands(e, at);
      Temper.grudge[e] = 0;
      act(e, "skid");
      Enemy.timer[e] = 1.6 + .6 * roll(e);
    }
    if (actOf(e) !== "charge") continue;
    for (const o of living.enemies) {
      if (o === e || Acting.met.has(e, o) || hypot(Position.x[o] - to.x, Position.z[o] - to.z) > .42 + .42 * sizeOf(o)) continue;
      Acting.met.add(e, o);
      fx.enemyStomps(e, Position.at(o), .7);
      // The small ones are bowled over, and it runs on. A large one stops it.
      aside(e, o, yaw, sizeOf(o) < 1 ? 1.5 : 1.2);
      if (sizeOf(o) < 1) continue;
      // It never does your work for you: the last stroke is yours.
      Health.left[o] = max(1, Health.left[o] - 1);
      crash(e, 1.5);
      break;
    }
    if (actOf(e) !== "charge") continue;
    const tree = wood.firstImpact(at, -.3 * sin(yaw), -.3 * cos(yaw), .5 * size);
    if (!tree || -tree.normal.x * sin(yaw) - tree.normal.y * cos(yaw) > -.55) continue;
    wood.bump(tree, tree.normal, runsAt(e));
    fx.enemyStomps(e, to.setY(0), .8);
    crash(e, 2.4);
  }
}
function crash(e: Entity, seconds: number) {
  Temper.grudge[e] = min(3, Temper.grudge[e] + 1);
  act(e, "daze", seconds);
  Enemy.timer[e] = seconds + .5;
}
// What is left of an act once it is over.
export function afterWay(e: Entity, kind: ActKind) {
  if (kind === "tantrum") { Temper.raves[e] = 6; Enemy.timer[e] = 0; }
  else if (kind === "skid" && Temper.grudge[e]) {
    // It missed. Its anger makes it quick to go again, but never cuts this short.
    act(e, "stumble");
    Enemy.timer[e] = actSeconds.stumble + max(.15, .9 - .25 * Temper.grudge[e]);
  }
  else if (kind === "bellow") Enemy.timer[e] = min(Enemy.timer[e], .1);
  else if (kind === "duel") Enemy.timer[e] = min(Enemy.timer[e], .2);
}
export const calm = (e: Entity, dt: number) => {
  Temper.raves[e] = max(0, Temper.raves[e] - dt);
  Temper.wayIn[e] = max(0, Temper.wayIn[e] - dt);
  if (Temper.raves[e] > 0) Enemy.timer[e] -= dt;
  Temper.heat[e] = damp(Temper.heat[e], isBull(e) ? .5 * Temper.rage[e] : isRam(e) ? .33 * Temper.grudge[e] : Number(Temper.raves[e] > 0), 3, dt);
};
