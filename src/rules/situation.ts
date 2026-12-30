import type { Vector3 } from "three";
import { bestiary } from "../bestiary";
import { lungeStance, shortestDive } from "../slashSteps";
import { directionalAttack, type Situation } from "../wheelingStroke";
import { centipedeAimPoint } from "./centipede";
import { chimeraAimPoint } from "./chimeraWounds";
import { bossesSeen } from "./companionSenses";
import { cyclopsAimPoint } from "./cyclops";
import type { Entity } from "./ecs";
import { heading, livingBossBody, turnTo } from "./footing";
import { grizzlyAimPoint } from "./grizzlyWounds";
import { arena, Enemy, Exposed, Facing, living, Position, Runner, Study } from "./schema";

// What a strike has to answer. The player says where. What lies there, and
// which way the fighter is going, say how. The same moment always gets the same
// strike, from whichever side the sword is on.
//
// Every boss is asked the same questions, and none of them has rules of its own:
// where its parts are, how near its body is, which way it faces, and when its
// next blow lands.

// A plain cut is sure of what is nearer than this, and a driving step makes up
// for the rest. The edge gets there a moment after the press.
export const sureReach = 3.4, longestStep = 1.5;
const contactIn = .6, cone = .45, farthest = 6;
// An ordinary enemy is measured to its middle, a boss to its hide.
const hideToMiddle = .6;
// A strike at a target above this meets it from below.
const overhead = 2.3, shoulderHigh = 1.5;
// The straight strikes only meet what is on their line. A wide cut has more to
// give when someone else stands this near the target, or inside its own sweep.
const elbowRoom = 1.7, sweep = 1.9;
// How far the point gets from the spot, and the most that a lunge adds to it.
const pointReach = 3.3, longestLunge = 1.9;
// The same for the cut from overhead. It takes whoever is a step away, and the
// lunge whoever is further off.
const overheadReach = 3.35, longestDive = 1.2, stepAway = 4.2;
// How long a boss stays open once its attack is over.
const openSeconds = 1.1;

// How tall an enemy stands, whatever it is doing at the moment.
const tall = (e: Entity) => 1.7 * bestiary[Enemy.form[e]].size;

function aloneAt(at: { x: number; z: number }, toward: number, spot: { x: number; z: number }, who?: Entity) {
  for (const e of living.enemies) {
    if (e === who) continue;
    const p = Position.at(e), x = p.x - at.x, z = p.z - at.z;
    if (Math.hypot(p.x - spot.x, p.z - spot.z) < elbowRoom) return false;
    if (Math.hypot(x, z) < sureReach && Math.abs(turnTo(toward, heading(x, z))) < sweep) return false;
  }
  return true;
}

export function bossAimPoint(from: Vector3, reach: number, within: (point: Vector3) => boolean) {
  return chimeraAimPoint(from, reach, within) ?? centipedeAimPoint(from, reach, within) ?? cyclopsAimPoint(from, reach, within) ?? grizzlyAimPoint(from, reach, within);
}

// An attack that is over, or that was broken off, leaves its boss open.
export function exposeBosses(dt: number) {
  if (!Study.answers[arena]) return;
  for (const { id, landsIn } of bossesSeen()) {
    Exposed.ensure(id);
    if (landsIn !== undefined) Exposed.left[id] = openSeconds;
    else Exposed.left[id] = Math.max(0, Exposed.left[id] - dt);
    Exposed.striking[id] = Number(landsIn !== undefined);
  }
}

type Target = { gap: number; height: number; boss: boolean; beside: boolean; open: boolean; alone: boolean };
function targetOf(f: Entity, toward: number): Target | undefined {
  const at = Position.at(f), dx = -Math.sin(toward), dz = -Math.cos(toward);
  const ahead = (p: { x: number; z: number }) => Math.abs(turnTo(toward, heading(p.x - at.x, p.z - at.z))) < cone;
  let target: Target | undefined, nearest: Entity | undefined;
  for (const e of living.enemies) {
    const p = Position.at(e), gap = Math.hypot(p.x - at.x, p.z - at.z);
    if (gap < (target?.gap ?? farthest) && ahead(p)) {
      target = { gap, height: tall(e), boss: false, beside: false, open: false, alone: false };
      nearest = e;
    }
  }
  if (target) target.alone = aloneAt(at, toward, Position.at(nearest!), nearest);
  const bosses = bossesSeen(at);
  if (!bosses.length) return target;
  const part = bossAimPoint(at, farthest, ahead), hide = livingBossBody()?.firstImpact(at, dx * farthest, dz * farthest);
  const gap = Math.min(part ? Math.hypot(part.x - at.x, part.z - at.z) : Infinity, hide ? hide.fraction * farthest + hideToMiddle : Infinity);
  if (gap >= (target?.gap ?? farthest)) return target;
  const spot = part ?? { x: at.x + dx * gap, z: at.z + dz * gap };
  const boss = bosses.reduce((a, b) => Math.hypot(b.x - spot.x, b.z - spot.z) < Math.hypot(a.x - spot.x, a.z - spot.z) ? b : a);
  const round = Math.abs(turnTo(Facing.yaw[boss.body], heading(at.x - boss.x, at.z - boss.z)));
  return { gap, height: part ? part.y - at.y : shoulderHigh, boss: true, beside: round > .9 && round < 2.4,
    open: Exposed.has(boss.id) && !Exposed.striking[boss.id] && Exposed.left[boss.id] > 0, alone: aloneAt(at, toward, spot) };
}
const closing = (f: Entity, toward: number) => {
  const velocity = Runner.velocity.at(f);
  return -Math.sin(toward) * velocity.x - Math.cos(toward) * velocity.y;
};
const gapAtContact = (f: Entity, toward: number, gap: number) => gap - contactIn * Math.max(0, closing(f, toward));

// The first of these that holds.
export function readMoment(f: Entity, facing: number, toward: number): { situation: Situation; high: boolean } {
  if (!Study.answers[arena]) return { situation: "plain", high: false };
  const target = targetOf(f, toward), speed = Runner.velocity.at(f).length();
  const high = !target || target.height > shoulderHigh, gap = target ? gapAtContact(f, toward, target.gap) : Infinity;
  // Straight ahead, where the usual cut is the falling one.
  const straight = !!Study.straight[arena] && !!target?.alone && directionalAttack(facing, toward) === "falling";
  const situation: Situation =
    target?.open && gap <= sureReach ? "open"
    : speed > 1 && closing(f, toward) < -.4 * speed ? "yielding"
    // His distance at the press decides between the two, however fast he is met.
    : straight && target!.gap > sureReach && target!.gap <= stepAway ? "near"
    : straight && target!.gap > stepAway && gap < pointReach + longestLunge ? "lone"
    : gap > sureReach && gap < sureReach + longestStep ? "far"
    : Math.abs(turnTo(facing, toward)) > 1 ? "across"
    : target?.beside ? "beside"
    : target?.boss && target.height > overhead ? "raised"
    : "plain";
  return { situation, high };
}
export function stepNeeded(f: Entity, toward: number) {
  const target = targetOf(f, toward);
  return Math.min(longestStep, Math.max(.6, (target ? gapAtContact(f, toward, target.gap) : 0) - sureReach + .4));
}
export function diveNeeded(f: Entity, toward: number) {
  const target = targetOf(f, toward);
  return Math.min(longestDive, Math.max(shortestDive, (target ? gapAtContact(f, toward, target.gap) : 0) - overheadReach + .3));
}
export function lungeNeeded(f: Entity, toward: number) {
  const target = targetOf(f, toward);
  return lungeStance + Math.min(longestLunge, Math.max(.3, (target ? gapAtContact(f, toward, target.gap) : 0) - pointReach + .4));
}
