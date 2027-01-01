import { MathUtils, type Vector3 } from "three";
import { greatsword, swordPoint } from "../greatsword";
import { bestiary } from "../bestiary";
import { closestDive, lungeStance, shortestDive } from "../slashSteps";
import { pommelAim, type Situation } from "../wheelingStroke";
import { centipedeAimPoint } from "./centipede";
import { chimeraAimPoint } from "./chimeraWounds";
import { skullOf } from "./bodies";
import { bossesSeen } from "./companionSenses";
import { cyclopsAimPoint } from "./cyclops";
import type { Entity } from "./ecs";
import { owns, swingOf } from "./fighter";
import { linedUp, slidePast, thirsty } from "./relics";
import { heading, livingBossBody, turnTo } from "./footing";
import { grizzlyAimPoint } from "./grizzlyWounds";
import { arena, centipede, chimera, cyclops, Enemy, Exposed, Facing, grizzly, living, Position, Runner, Study, Sword, Wheeling } from "./schema";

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
// Who comes in faster than this hardly needs the step, and whoever ends up this
// near by running doesn’t need it at all.
const jogging = 1, ontoThem = 1.5;
const contactIn = .6, cone = .45, farthest = 6;
// An ordinary enemy is measured to its middle, a boss to its hide.
const hideToMiddle = .6;
// A strike at a target above this meets it from below.
const overhead = 2.3, shoulderHigh = 1.5, waistHigh = 1.25;
// The straight strikes only meet what is on their line. A wide cut has more to
// give when someone else stands this near the target, or inside its own sweep.
const elbowRoom = 1.2, tooNear = 2.5, sweep = 1.9;
// How far the point gets from the spot, and the most that a lunge adds to it.
export const pointReach = 3.3, longestLunge = 2.2;
// The same for the cut from overhead. It takes whoever is a step away, and the
// lunge whoever is further off.
const overheadReach = 3.35, longestDive = 1.4, stepAway = 4.5;
// With a head nearer than this there is no room for the blade, if it is in front
// of him. The pommel has to come down on it, so it can't be higher than his own.
// Whoever is taller than that still gets it while they duck.
export const upClose = 1.2, overTheirHead = 1.7;
// How far in front of him the pommel comes down without a step.
const pommelReach = .8, longestPush = .42;
// How far off to the side they are still the answer. Within reach any cut gets
// there, so only close to straight ahead. A step away they have the front, and
// the cut with a driving step has both sides. Past that nothing else reaches.
const slimmest = MathUtils.degToRad(7.5), slim = MathUtils.degToRad(20), widest = MathUtils.degToRad(75);
const straightWithin = (gap: number) => gap <= sureReach ? slimmest : gap < sureReach + longestStep ? slim : widest;
// A grafted point moves all of this further out. The steps stay as long. An
// ordinary cut slopes down, so not all of the extra length goes forward.
const graft = .81 * (swordPoint.tip - greatsword.tip);
const extraReach = (f: Entity) => Study.straight[arena] && owns(f, "grafted-point") ? graft : 0;
// The spin is for this many at once. Whoever is this near counts, since they
// close in while he turns.
const crowd = 2, crowdRoom = 5;
// How long a boss stays open once its attack is over.
const openSeconds = 1.1;

// Nobody can get to the sword before a swing that begins now is over. Each has
// its own distance, from the pace it walks at and how far it springs, with a good
// margin. A boss is as far as its longest rush.
const roomToDraw = 6, swingLasts = .8, springShare = .25;
const bossRoom = { [chimera]: 13, [centipede]: 20, [cyclops]: 15, [grizzly]: 14 } as Record<Entity, number>;
export function nobodyNear(f: Entity) {
  const at = Position.at(f), extra = extraReach(f);
  for (const e of living.enemies) {
    const { pace, lunge } = bestiary[Enemy.form[e]], p = Position.at(e);
    if (Math.hypot(p.x - at.x, p.z - at.z) < roomToDraw + swingLasts * pace + springShare * lunge + extra) return false;
  }
  return bossesSeen(at).every(({ id, x, z, radius }) => Math.hypot(x - at.x, z - at.z) - radius > (bossRoom[id] ?? bossRoom[centipede]) + extra);
}

// How tall an enemy stands, whatever it is doing at the moment.
const tall = (e: Entity) => 1.7 * bestiary[Enemy.form[e]].size;

function aloneAt(at: { x: number; z: number }, toward: number, spot: { x: number; z: number }, room: number, who?: Entity) {
  for (const e of living.enemies) {
    if (e === who) continue;
    const p = Position.at(e), x = p.x - at.x, z = p.z - at.z;
    if (Math.hypot(p.x - spot.x, p.z - spot.z) < elbowRoom) return false;
    if (Math.hypot(x, z) < room && Math.abs(turnTo(toward, heading(x, z))) < sweep) return false;
  }
  return true;
}

// Whether enough of them are near, on whichever side, to turn the sword
// round on all of them. A boss is one of them.
function crowdedAt(at: Vector3, reach: number) {
  let near = 0;
  for (const e of living.enemies) if (Math.hypot(Position.x[e] - at.x, Position.z[e] - at.z) < reach) near++;
  for (const { x, z, radius } of bossesSeen(at)) if (Math.hypot(x - at.x, z - at.z) - radius < reach - hideToMiddle) near++;
  return near >= crowd;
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
  const at = Position.at(f), dx = -Math.sin(toward), dz = -Math.cos(toward), extra = extraReach(f), room = tooNear + extra, limit = farthest + extra;
  const ahead = (p: { x: number; z: number }) => Math.abs(turnTo(toward, heading(p.x - at.x, p.z - at.z))) < cone;
  let target: Target | undefined, nearest: Entity | undefined;
  for (const e of living.enemies) {
    const p = Position.at(e), gap = Math.hypot(p.x - at.x, p.z - at.z);
    if (gap < (target?.gap ?? limit) && ahead(p)) {
      target = { gap, height: tall(e), boss: false, beside: false, open: false, alone: false };
      nearest = e;
    }
  }
  if (target) target.alone = aloneAt(at, toward, Position.at(nearest!), room, nearest);
  const bosses = bossesSeen(at);
  if (!bosses.length) return target;
  const part = bossAimPoint(at, limit, ahead), hide = livingBossBody()?.firstImpact(at, dx * limit, dz * limit);
  const gap = Math.min(part ? Math.hypot(part.x - at.x, part.z - at.z) : Infinity, hide ? hide.fraction * limit + hideToMiddle : Infinity);
  if (gap >= (target?.gap ?? limit)) return target;
  const spot = part ?? { x: at.x + dx * gap, z: at.z + dz * gap };
  const boss = bosses.reduce((a, b) => Math.hypot(b.x - spot.x, b.z - spot.z) < Math.hypot(a.x - spot.x, a.z - spot.z) ? b : a);
  const round = Math.abs(turnTo(Facing.yaw[boss.body], heading(at.x - boss.x, at.z - boss.z)));
  return { gap, height: part ? part.y - at.y : shoulderHigh, boss: true, beside: round > .9 && round < 2.4,
    open: Exposed.has(boss.id) && !Exposed.striking[boss.id] && Exposed.left[boss.id] > 0, alone: aloneAt(at, toward, spot, room) };
}
const closing = (f: Entity, toward: number) => {
  const velocity = Runner.velocity.at(f);
  return -Math.sin(toward) * velocity.x - Math.cos(toward) * velocity.y;
};
const gapAtContact = (f: Entity, toward: number, gap: number) => gap - contactIn * Math.max(0, closing(f, toward));

// The side that the sword is on when this strike begins. The one before it may
// still be on its way there.
const nextSide = (f: Entity) => Wheeling.has(f) && Wheeling.clock[f] > 0 ? -Sword.side[f] : Sword.side[f];

// The first of these that holds.
export function readMoment(f: Entity, facing: number, toward: number): { situation: Situation; high: boolean; crowded: boolean } {
  if (!Study.answers[arena]) return { situation: "plain", high: false, crowded: true };
  const target = targetOf(f, toward), speed = Runner.velocity.at(f).length();
  const high = !target || target.height > shoulderHigh, gap = target ? gapAtContact(f, toward, target.gap) : Infinity;
  const extra = extraReach(f), sure = sureReach + extra, step = stepAway + extra;
  // The spin is kept for a crowd.
  const crowded = !Study.straight[arena] || crowdedAt(Position.at(f), crowdRoom + extra);
  const aside = Math.abs(turnTo(facing, toward));
  const straight = !!Study.straight[arena] && !!target?.alone && aside < straightWithin(target.gap - extra);
  const situation: Situation =
    target?.open && gap <= sure ? "open"
    : speed > 1 && closing(f, toward) < -.4 * speed ? "yielding"
    : aside < (swingOf(f) > 0 ? turnsInto : pommelAim) && skullInReach(f, toward) ? thirsty(f) ? "thirsty" : "tight"
    : aside < widest && slidePast(f, toward, nextSide(f)) ? "running"
    : aside < widest && twoInLine(f, toward) ? "linedUp"
    // His distance at the press decides between the two, however fast he is met.
    : straight && target!.gap > sure && target!.gap <= step ? "near"
    : straight && target!.gap > step && gap < pointReach + longestLunge + extra ? "lone"
    // Here as well, or whoever runs in would hardly ever take the step. But it
    // comes up too late for someone upright whom the run alone takes him to.
    : target && target.gap > sure && gap < sure + longestStep && (!high || target.gap - contactIn * speed > ontoThem) ? "far"
    : aside > 1 && crowded ? "across"
    : target?.beside ? "beside"
    : target?.boss && target.height > overhead ? "raised"
    : straight && target!.gap <= sure ? "near"
    : "plain";
  // The cut that comes down is too late for whoever runs in. The one that comes
  // up is low from the start.
  return { situation, high: high || situation === "far" && closing(f, toward) > jogging, crowded };
}
// Which way the target of a straight strike lies: whoever is closest to the
// line of the aim, not whoever is nearest.
export function targetAlong(f: Entity, toward: number, within: number): { x: number; z: number } | undefined {
  const at = Position.at(f), limit = farthest + extraReach(f);
  const off = (p: { x: number; z: number }) => Math.abs(turnTo(toward, heading(p.x - at.x, p.z - at.z)));
  let best = within, found: { x: number; z: number } | undefined;
  const consider = (p: { x: number; z: number }) => { if (off(p) < best) { best = off(p); found = p; } };
  for (const e of living.enemies) if (Math.hypot(Position.x[e] - at.x, Position.z[e] - at.z) < limit) consider(Position.at(e));
  // A boss gives its nearest part, so ask close to the line first.
  for (const share of [.25, .5, 1]) {
    const part = bossAimPoint(at, limit, p => off(p) < share * within);
    if (part) { consider(part); break; }
  }
  return found;
}
export function stepNeeded(f: Entity, toward: number) {
  const target = targetOf(f, toward);
  // A blade that has to come down to a macaque doesn't get as far forward.
  const lower = target && target.height < waistHigh ? .3 : 0;
  // A little to spare, for someone at the very edge who is off to the side.
  return Math.min(longestStep + .1, Math.max(closing(f, toward) > jogging ? .05 : .6, (target ? gapAtContact(f, toward, target.gap) : 0) - extraReach(f) - sureReach + .4)) + lower;
}
// A short shove of the whole body, as far as it takes to get to them.
// The higher the head, the closer he has to be.
export function pushNeeded(f: Entity, toward: number) {
  const skull = skullInReach(f, toward);
  return MathUtils.clamp((skull ? gapAtContact(f, toward, skull.away) : 0) - pommelReach + (skull ? .25 * MathUtils.clamp((skull.height - 1.5) / .4, 0, 1) : 0), .04, longestPush);
}
// In the middle of a combination he is turning already, and has the whole way up
// to come round to them.
const turnsInto = MathUtils.degToRad(85);
// The head that the pommel can come down on: the nearest one in front of him.
export function skullInReach(f: Entity, toward: number, reach = upClose): { x: number; z: number; height: number; away: number } | undefined {
  const at = Position.at(f);
  let best = reach, found: ReturnType<typeof skullInReach>;
  for (const e of living.enemies) {
    if (Math.hypot(Position.x[e] - at.x, Position.z[e] - at.z) > reach + 2.2) continue;
    const { x, y, z } = skullOf(e), away = Math.hypot(x - at.x, z - at.z), height = y - at.y;
    if (away >= best || height > overTheirHead || Math.abs(turnTo(toward, heading(x - at.x, z - at.z))) > pommelAim) continue;
    best = away;
    found = { x, z, height, away };
  }
  return found;
}
// Two of them that one thrust goes through. It gets a little further than a stab.
export function twoInLine(f: Entity, toward: number) {
  return linedUp(f, toward, pointReach + extraReach(f) + longestLunge);
}
// So deep that the point comes out behind the second one.
export function skewerNeeded(f: Entity, toward: number) {
  const line = twoInLine(f, toward), deepest = longestLunge + .25;
  return lungeStance + (line ? MathUtils.clamp(line.far - contactIn * Math.max(0, closing(f, toward)) - extraReach(f) - pointReach + .75, .7, deepest) : .7);
}
export function diveNeeded(f: Entity, toward: number) {
  const target = targetOf(f, toward);
  const gap = (target ? gapAtContact(f, toward, target.gap) : 0) - extraReach(f);
  // Someone within reach gets no more than the step of an ordinary cut.
  if (gap < sureReach) return MathUtils.lerp(closestDive, shortestDive, MathUtils.clamp(gap - sureReach + 1, 0, 1));
  return Math.min(longestDive, Math.max(shortestDive, gap - overheadReach + .3));
}
export function lungeNeeded(f: Entity, toward: number) {
  const target = targetOf(f, toward);
  return lungeStance + Math.min(longestLunge, Math.max(.3, (target ? gapAtContact(f, toward, target.gap) : 0) - extraReach(f) - pointReach + .4));
}
