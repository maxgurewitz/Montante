import { MathUtils, Vector2, Vector3 } from "three";
import { jackalMelee, kin, strikeBeat } from "../bestiary";
import { advanceAttack } from "../heavyAttack";
import { leadWheel, type MasterCut, metAt, wheelMeeting } from "../wheelingStroke";
import { fighterOf, kindOf, nextMeleeCycle, sweepsTail } from "./bodies";
import { pawLandsIn } from "./chimera";
import type { Entity } from "./ecs";
import { fx } from "./effects";
import { dropAttack } from "./attacks";
import { stagger } from "./enemies";
import { isUnwinding, rigOf, swingOf } from "./fighter";
import { heading, turnTo } from "./footing";
import { rakeLandsIn } from "./grizzly";
import { bestiary } from "../bestiary";
import { arena, Attacking, Backhand, chimera, Enemy, Exposed, Facing, Flow, Gait, grizzly, Leaping, living, Melee, Parried, Position, Stomp, Study, Sword,
  Velocity, Wheeling } from "./schema";
import { bossAimPoint } from "./situation";
import { step } from "./time";

// Cuts into an attack, after the master cuts of the German long sword. Strike at
// somebody a moment before their own blow lands, and the sword meets that first.
//
//   from above  | Zwerchhau: caught flat above the head, a step out from under it, and round into them
//   from a side | Zornhau: straight down through the limb
//   low, ahead  | Krumphau: a step off the line, the head beaten past, and up behind it
//
// There is no button for it, only the moment. Too soon or too late it is an
// ordinary strike. Rushes, grabs, the heavy blows that are roared at him first,
// and everything that flies can't be met like this.

// A blade needs this long to get there at all. The window opens on top of it.
export const soonest = .15;
const within = MathUtils.degToRad(45), closeBy = 5;
// Before this the blade is busy with the blow, and can't wound anybody.
export const meetsUntil = .34;
const holdSeconds = .085, openSeconds = 1.5, missesBy = 3.9, catchUp = .05;

export type Threat = { id: Entity; cut: MasterCut; landsIn: number; heading: number };
// Until an ordinary enemy's blow lands, if it is one that can be met.
function enemyLandsIn(e: Entity) {
  if (!Attacking.has(e)) return;
  let cycle = Attacking.cycle[e];
  const until = (next: () => number, contact: number) => {
    for (let t = 0; t < 75; t++) { if (cycle >= contact) return t * step; cycle = next(); }
  };
  if (Melee.has(e)) {
    if (Melee.heavy.of(e)) return;
    const form = fighterOf(e), { contactAt } = bestiary[form], { beat, phase } = strikeBeat(form, cycle);
    if (phase >= contactAt) return;
    const was = Attacking.cycle[e];
    const left = until(() => { Attacking.cycle[e] = cycle; return nextMeleeCycle(e, step); }, beatStart(form, beat, contactAt));
    Attacking.cycle[e] = was;
    return left;
  }
  const move = Stomp.has(e) ? "stomp" : Backhand.has(e) ? "backhand" : undefined;
  if (!move) return;
  const { duration, release, contact } = jackalMelee[move];
  return cycle >= contact ? undefined : until(() => advanceAttack(cycle, step, duration, release), contact);
}
// Where in the whole attack this beat touches.
function beatStart(form: number, beat: number, contactAt: number) {
  let low = 0, high = 1;
  for (let i = 0; i < 24; i++) {
    const at = (low + high) / 2, here = strikeBeat(form, at);
    if (here.beat > beat || here.beat === beat && here.phase >= contactAt) high = at; else low = at;
  }
  return high;
}
const wolf = 3, monkey = bestiary.findIndex(({ species }) => species === "monkey"), hyena = 4;
function answerTo(e: Entity): MasterCut {
  const kind = kin[kindOf(e)];
  if (Stomp.has(e)) return "thwart";
  if (Backhand.has(e) || kind === hyena || Melee.claws[e] || sweepsTail(e, strikeBeat(fighterOf(e), Attacking.cycle[e]).phase)) return "wrath";
  return kind === wolf || kind === monkey ? "thwart" : "crooked";
}

// A leap, a paw and a pair of horns are already there this long before the moment
// that they are timed for.
const touchesEarly: Record<MasterCut, number> = { thwart: .18, wrath: .09, crooked: .06 };

// Everybody whose blow he could meet by striking now, or within `ahead` seconds.
export function* threats(f: Entity, ahead = 0): Generator<Threat> {
  const at = Position.at(f), latest = soonest + Study.window[arena] + ahead;
  const fits = (landsIn: number | undefined): landsIn is number => landsIn !== undefined && landsIn >= soonest - 1e-6 && landsIn <= latest;
  for (const e of living.enemies) {
    if (Enemy.prey[e] !== f) continue;
    const dx = Position.x[e] - at.x, dz = Position.z[e] - at.z;
    if (Math.hypot(dx, dz) > closeBy) continue;
    const due = enemyLandsIn(e), cut = answerTo(e), landsIn = due && Math.max(0, due - touchesEarly[cut]);
    if (fits(landsIn)) yield { id: e, cut, landsIn, heading: heading(dx, dz) };
  }
  for (const [boss, landsIn] of [[chimera, pawLandsIn()], [grizzly, rakeLandsIn()]] as const) {
    if (!fits(landsIn)) continue;
    const part = bossAimPoint(at, closeBy, () => true) ?? Position.at(boss);
    yield { id: boss, cut: "wrath", landsIn, heading: heading(part.x - at.x, part.z - at.z) };
  }
}
// Not out of a cut that is already coming down.
const free = (f: Entity) => { const swing = swingOf(f); return !Leaping.has(f) && !Gait.special.of(f) && !isUnwinding(f) && (swing < .36 || swing > .60) && !(Wheeling.has(f) && wheelMeeting(Wheeling, f) && swing < .8); };
export function threatTo(f: Entity, toward: number | undefined): Threat | undefined {
  if (!Flow.has(f) || !free(f)) return;
  let first: Threat | undefined;
  for (const threat of threats(f)) {
    if (Math.abs(turnTo(toward ?? Facing.yaw[f], threat.heading)) > within) continue;
    if (!first || threat.landsIn < first.landsIn) first = threat;
  }
  return first;
}

// The sword sets off to meet it.
export function meetAttack(f: Entity, { id, cut, landsIn }: Threat) {
  Flow.foe[f] = id;
  Flow.cut.set(f, cut);
  Flow.met[f] = Flow.touched[f] = Flow.holds[f] = 0;
  Wheeling.meets[f] = landsIn;
}
const asides: Record<MasterCut, number> = { thwart: .50, wrath: 0, crooked: -.50 };
// How far he steps out of the line, to his right if he cuts from there.
export const sideStep = (f: Entity) => Wheeling.has(f) && wheelMeeting(Wheeling, f) ? asides[Wheeling.attack.of(f) as MasterCut] * Sword.side[f] : 0;

const spot = new Vector3(), way = new Vector2();
const isHere = (id: Entity) => Enemy.has(id) || id === chimera && pawLandsIn() !== undefined || id === grizzly && rakeLandsIn() !== undefined;
function meet(f: Entity) {
  const foe = Flow.foe[f], yaw = Facing.yaw[f], side = Sword.side[f], cut = Flow.cut.of(f)!;
  Flow.met[f] = 1;
  Flow.holds[f] = holdSeconds;
  Wheeling.meets[f] = 0;
  Wheeling.clock[f] = Wheeling.phase[f] = Math.max(metAt, Wheeling.clock[f]);
  // The Krumphau sends the head past him on the side that the sword came from.
  // The others take the limb along the way they go.
  const push = (cut === "crooked" ? 1 : -1) * side;
  way.set(Math.cos(yaw) * push, -Math.sin(yaw) * push);
  const { bladeTip, bladeHeel } = rigOf(f);
  // Where the steel is nearest to them.
  const heel = bladeHeel.getWorldPosition(new Vector3()), steel = bladeTip.getWorldPosition(new Vector3()).sub(heel), body = Position.at(foe);
  spot.copy(body).setY(heel.y).sub(heel);
  spot.copy(heel).addScaledVector(steel, MathUtils.clamp(spot.dot(steel) / steel.lengthSq(), .22, .62));
  fx.parried(f, foe, spot, way);
  fx.shake(f, .16);
  if (!Enemy.has(foe)) {
    Exposed.ensure(foe);
    Exposed.turned[foe] = openSeconds;
    return;
  }
  Attacking.hit[foe] = 1;
  Parried.add(foe, { cycle: Attacking.cycle[foe], by: f, direction: { x: .9 * way.x - .35 * Math.sin(yaw), y: .9 * way.y - .35 * Math.cos(yaw) }, turn: push * 1.75 });
}
// Before the sword moves: towards them, and on time.
export function stepMeeting(f: Entity, _dt: number) {
  if (!Flow.has(f) || !Flow.foe[f]) return;
  const foe = Flow.foe[f];
  if (!Wheeling.has(f) || !wheelMeeting(Wheeling, f)) { Flow.foe[f] = 0; return; }
  if (Wheeling.phase[f] < .42 && Enemy.has(foe)) leadWheel(Wheeling, f, heading(Position.x[foe] - Position.x[f], Position.z[foe] - Position.z[f]));
  if (Flow.met[f] || Wheeling.meets[f] > 0 || Wheeling.clock[f] < metAt - 1e-3) return;
  // By now it has arrived, or it went somewhere else.
  const attacks = Flow.touched[f] || (Enemy.has(foe) ? Attacking.has(foe) && Math.hypot(Position.x[foe] - Position.x[f], Position.z[foe] - Position.z[f]) < missesBy : isHere(foe));
  if (attacks) meet(f); else Flow.met[f] = 1;
}
// A blow of this one reaches him. If the sword is on its way to it, or has just
// been there, it does nothing.
export function turnsAside(f: Entity, by: Entity) {
  if (!Flow.has(f) || Flow.foe[f] !== by || !by) return false;
  // It waits there for the sword, which has hardly any way left to go.
  if (!Flow.met[f]) {
    Flow.touched[f] = 1;
    Wheeling.meets[f] = Math.min(Wheeling.meets[f], catchUp);
    if (Enemy.has(by) && !Parried.has(by)) Parried.add(by, { age: -4 * catchUp, cycle: Attacking.cycle[by], by: f });
  }
  return true;
}

// ---- On the other side of it
// It hangs on the blade with him. Then the limb flies out, and it is turned half
// round by it.
const turnSeconds = .30;
export function stepParried(dt: number) {
  for (const e of living.enemies) {
    if (!Parried.has(e)) continue;
    const before = Parried.age[e], age = Parried.age[e] += dt;
    if (age < holdSeconds) {
      if (Attacking.has(e)) Attacking.before[e] = Attacking.cycle[e] = Parried.cycle[e];
      Velocity.at(e).set(0, 0, 0);
      continue;
    }
    if (before < holdSeconds) {
      stagger(e, way.copy(Parried.direction.at(e)).normalize(), 1.35, .25, 0);
      dropAttack(e);
      Enemy.timer[e] = Math.max(Enemy.timer[e], 1.1);
    }
    const turned = Parried.turn[e] * MathUtils.smootherstep(age, holdSeconds - .02, holdSeconds + turnSeconds);
    Facing.yaw[e] += turned - Parried.turned[e];
    Parried.turned[e] = turned;
    if (age > holdSeconds + turnSeconds) Parried.remove(e);
  }
}
