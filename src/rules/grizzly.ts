import { MathUtils, Vector2, Vector3 } from "three";
import { grizzlyWords, type Moment, moments } from "../grizzlyScript";
import type { PawContact } from "../groundDirt";
import { bossStagger, heavyAttacks, type StaggerImpact } from "../heavyAttack";
import { cutEnd, slashArc, sprintSpeed } from "../motion";
import { carryFall, fallenPelvis, dropFall, fallCarried } from "../playerKnockdown";
import type { Blow } from "../sever";
import { missing } from "./columns";
import { destroy, type Entity } from "./ecs";
import { fx } from "./effects";
import { everyFighter, healthOf, isStanding, isUnwinding, mateOf, swingOf } from "./fighter";
import { drawBlood } from "./gifts";
import { leapGrizzly, standGrizzly, walkGrizzly } from "./grizzlyGait";
import { type Dial, dial, grizzlyRig, holdGrizzly, type Posture, poseGrizzly, resting } from "./grizzlyPose";
import type { GrizzlyWound } from "./grizzlyWounds";
import { resolveMovingBoss, separateKnocked } from "./harm";
import { blowIn, strikeHero } from "./hits";
import { nearest } from "./hunt";
import { giveLuck, roll } from "./luck";
import { posed } from "./posing";
import { arena, BossStory, Drawing, Facing, Gait, grizzly, grizzlyAttacks, GrizzlyDying, GrizzlyEntrance, GrizzlyGait, GrizzlyLegs, GrizzlyMind,
  GrizzlyPose, Knocked, Leaping, living, Mauling, Position, Run, Runner, seatOf, Wave, Whirling } from "./schema";
import { now } from "./time";
import { finishBossEncounter } from "./waves";
import { wood } from "./wood";

// The Hungry Bear: a bear with somebody alive inside it. The
// person looks out through its face, never takes their eyes off you, and begs to
// be fed.
//
//   watch           whom it hunts
//   act             one of: walk in, stalk, wind, strike, rest, reel, maul
//   holdGrizzly     the posture that goes with it
//   walkGrizzly     paws that keep up with the body
//   poseGrizzly     columns -> Joints
//
// What the fighters do to it is in grizzlyWounds.ts.

export type GrizzlyAttack = typeof grizzlyAttacks[number];
export type MaulStage = "caught" | "whip" | "slam" | "escaped";
export interface GrizzlyCues {
  grizzlyPaw(at: Vector3, kind: PawContact, yaw: number, pace: number): void;
  grizzlyAttack(move: GrizzlyAttack, stage: "windup" | "release", at: Vector3, skin: number): void;
  grizzlyScream(at: Vector3, skin: number): void;
  // The one inside it speaks: line `pick` for this moment. The voice need not
  // come from where the bear is.
  grizzlyVoice(moment: Moment, pick: number, at: Vector3): void;
  grizzlyMaul(who: Entity, stage: MaulStage, at: Vector3): void;
  // Both paws come down, and the ground shakes this far.
  grizzlyQuake(at: Vector3, radius: number): void;
  grizzlyOak(at: Vector3): void;
  grizzlyWound(by: Entity, wound: GrizzlyWound): void;
  grizzlyFell(by: Entity, blow: Blow, skin: number, velocity: Vector3, strike: number): void;
}

const v = (x = 0, y = 0, z = 0) => new Vector3(x, y, z);
const { sin, cos, atan2, hypot, max, min, PI } = Math, { smootherstep: ease, clamp, damp, lerp } = MathUtils;
const signedAngle = (a: number) => atan2(sin(a), cos(a));
const Mind = GrizzlyMind, g = grizzly;

// ---- Its attacks
interface Profile { wind: number; strike: number; rest: number; damage: number }
export const grizzlyProfiles: Record<GrizzlyAttack, Profile> = {
  rake:   { wind: .95, strike: .36, rest: 1.05, damage: 20 },
  bite:   { wind: 1.2, strike: .34, rest: 1.4, damage: 18 },
  charge: { wind: 1.75, strike: 1.2, rest: 1.5, damage: 30 },
  slam:   { wind: 3.1, strike: .30, rest: 1.8, damage: 28 },
  voice:  { wind: 3, strike: .70, rest: 1.7, damage: 26 },
  keen:   { wind: 2.1, strike: 1.4, rest: 1.6, damage: 8 },
};
export const grizzlyVitality = 48, quakeRadius = 9;
export const quakeSpeed = 15;
const stareDistance = 16, screamEnd = 4.4;
export const grizzlyEntryDistance = 24;
// The aim holds still for the last part of every tell.
const aimed = .8;
// The slam settles on its spot long before that, once it stands at its full
// height, and the ground there begins to give. Its hands come down this far in
// front of it.
const slamSettles = 1.6, slamReach = 3.06;
// It draws breath, stops turning, and then the scream rolls out from it.
const keenSettles = .9, breathReach = 13, breathSpeed = 18.5, breathHalf = .36;
const profileOf = () => grizzlyProfiles[Mind.attack.of(g)];
const restSeconds = () => profileOf().rest * (Mind.stage[g] === 2 ? 4 / 3 : 1);

// ---- Who is there
// While a blow can still reach it.
export const grizzlyLives = () => Mind.has(g) && !GrizzlyDying.has(g);
export const grizzlyMaximum = () => Mind.strength[g] * grizzlyVitality;
export const grizzlyHealth = () => grizzlyLives() ? Mind.left[g] : 0;
export const grizzlyWalksIn = () => GrizzlyEntrance.has(g) && !GrizzlyEntrance.screamed[g];
type State = ReturnType<typeof Mind.state.of>;
const isState = (...states: State[]) => states.includes(Mind.state.of(g));
export const isKeening = () => grizzlyLives() && isState("wind", "strike") && Mind.attack.of(g) === "keen";
// Seconds until the current attack connects.
export const grizzlyLandsIn = () => isState("wind") ? max(0, profileOf().wind - Mind.timer[g]) : isState("strike") ? 0 : undefined;

// The same for its rake, which can be turned aside.
export const rakeLandsIn = () => Mind.attack.of(g) !== "rake" ? undefined : isState("wind") ? profileOf().wind - Mind.timer[g] + .28 * profileOf().strike
  : isState("strike") && !Mind.hit[g] ? max(0, .28 * profileOf().strike - Mind.timer[g]) : undefined;

// Where its hands will come down, how far the shock will run from there, and how
// much of the warning has passed. Nothing until it has settled on the spot.
export function grizzlySlamGround() {
  if (!grizzlyLives() || !isState("wind", "strike") || Mind.attack.of(g) !== "slam") return;
  const { wind, strike } = grizzlyProfiles.slam, passed = Mind.timer[g] + (isState("strike") ? wind : 0) - slamSettles;
  return passed < 0 ? undefined : { at: Mind.aim.at(g), radius: quakeRadius, share: min(1, passed / (wind + strike - slamSettles)) };
}

// The breath it draws in and then screams out: a wedge that opens from where it
// stands. `front` is how far the scream has come, and nothing before it starts.
// `settled` is how long ago it stopped turning.
export function grizzlyBreath() {
  if (!isKeening() || GrizzlyEntrance.has(g)) return;
  const screaming = isState("strike"), t = Mind.timer[g], { wind } = grizzlyProfiles.keen;
  return { at: Position.at(g), yaw: Facing.yaw[g], half: breathHalf, reach: breathReach, drawn: screaming ? 1 : min(1, t / wind),
    settled: t + (screaming ? wind : 0) - keenSettles, front: screaming ? min(breathReach, breathSpeed * t) : undefined };
}
// Whoever stands behind a trunk is out of the wind. A trunk at their back is no help.
export function breathSheltered(at: Vector3) {
  const from = Position.at(g), way = v(at.x - from.x, 0, at.z - from.z), distance = way.length(), clear = distance - .7 - 1.2;
  if (clear <= 0) return false;
  way.divideScalar(distance);
  return !!wood.firstImpact(from.clone().addScaledVector(way, 1.2).setY(0), way.x * clear, way.z * clear, .15);
}

const parts = () => grizzlyRig().parts;
// Between its teeth.
export const jawPoint = () => parts().head.localToWorld(v(0, -.17, -.40));
const forward = () => v(-sin(Facing.yaw[g]), 0, -cos(Facing.yaw[g]));
const flat = (a: Vector3, b: Vector3) => hypot(a.x - b.x, a.z - b.z);
function begin(state: State, timer = 0) {
  Mind.state.set(g, state);
  Mind.timer[g] = timer;
}

// It goes through everything it could say at such a moment before it repeats
// itself, and starts somewhere else in every run.
function say(moment: Moment, at = jawPoint()) {
  const { length } = grizzlyWords[moment], k = g * moments.length + moments.indexOf(moment);
  fx.grizzlyVoice(moment, ((Run.seed[arena] >>> 0) + Mind.said[k]) % length, at);
  Mind.said[k] = (Mind.said[k] + 1) % length;
  Mind.speaksAt[g] = now + 5.5 + 3.5 * roll(g);
}

// ---- Coming and going
// `entranceSeconds` is how long the walk, the stare and the scream should take
// together. Left out, it walks until it is near enough.
export function raiseGrizzly(at: Vector3, yaw: number, strength = 1, entranceSeconds?: number) {
  dismissGrizzly();
  Position.add(g, at);
  Facing.add(g, { yaw });
  Mind.add(g, { left: strength * grizzlyVitality, since: now, strength, mark: at, state: "stalk" });
  for (const table of [GrizzlyPose, GrizzlyLegs, GrizzlyGait]) table.add(g);
  GrizzlyEntrance.add(g, { walkSeconds: entranceSeconds && entranceSeconds - screamEnd });
  giveLuck(g, Run.seed[arena], Wave.number[arena]);
  standGrizzly();
  holdGrizzly({}, 0);
  poseGrizzly();
  grizzlyRig().solid.capturePose();
  showGrizzly();
}
export function dismissGrizzly() { if (Mind.has(g)) destroy(g); }
// Before anything else in a tick is measured on it.
export function recallGrizzly() {
  if (!Mind.has(g)) return;
  poseGrizzly();
  grizzlyRig().solid.capturePose();
}
export function showGrizzly() { if (Mind.has(g)) posed(g, grizzlyRig().bones); }

// ---- After the run
// From the middle of it to its teeth, once they are in the grass.
export const grizzlyDragReach = 3.7;
const sniffs: Posture = { crouch: .08, neckPitch: -.34, headPitch: -.06, jaw: .38 };
const bites: Posture = { crouch: .27, surge: .02, pitch: -.13, chestPitch: -.20, neckPitch: -.62, headPitch: .10, jaw: .16 };
const pulls: Posture = { crouch: .22, surge: .08, pitch: -.11, chestPitch: -.18, neckPitch: -.52, headPitch: .06, jaw: .16 };
// It takes the boot in its teeth and backs away with it, tugging. Returns
// where its teeth are. This is a scene that plays after the run, on a game set
// aside for it.
export function haulGrizzly(dt: number, travel: Vector3, reach: number, lift: number) {
  Mind.state.set(g, "stalk");
  GrizzlyEntrance.remove(g);
  letGo();
  Position.y[g] = max(0, Position.y[g] - 9 * dt);
  velocity.copy(travel).divideScalar(dt).setY(0);
  walkGrizzly(velocity, dt, 0);
  const posture: Posture = { rate: reach ? 12 : 7 }, tug = lift * sin(now * 5.2);
  for (const name of ["crouch", "surge", "pitch", "chestPitch", "neckPitch", "headPitch", "jaw"] as const)
    posture[name] = lerp(lerp(sniffs[name] ?? 0, bites[name] ?? 0, reach), pulls[name] ?? 0, lift);
  // The mouth opens wide on the way down.
  posture.jaw! += .5 * sin(PI * min(1, reach * 1.15)) * (1 - lift);
  holdGrizzly({ ...posture, neckYaw: .10 * tug, headRoll: .09 * tug, neckPitch: posture.neckPitch! + .025 * tug }, dt);
  poseGrizzly();
  return jawPoint();
}

// ---- A tick
const before = v(), velocity = v();
export function stepGrizzly(dt: number) {
  if (!Mind.has(g)) return;
  GrizzlyPose.kickAge[g] += dt;
  if (GrizzlyDying.has(g)) {
    GrizzlyDying.age[g] += dt;
    if (GrizzlyDying.age[g] >= .085 || spent(GrizzlyDying.by[g])) fall();
    return;
  }
  const at = Position.at(g), { solid } = grizzlyRig();
  before.copy(at);
  Mind.timer[g] += dt;
  watch();
  const posture = act(dt);
  wood.slide(at, 1.9);
  velocity.subVectors(at, before).divideScalar(dt).setY(0);
  if (at.y > .02) leapGrizzly(); else walkGrizzly(velocity, dt, dial("rise"));
  holdGrizzly(posture, dt);
  poseGrizzly();
  land();
  if (Mauling.has(g)) shake(dt);
  for (const f of everyFighter()) {
    if (Mauling.has(g) && Mauling.who[g] === f) continue;
    if (isStanding(f)) resolveMovingBoss(f, solid, dt);
    else separateKnocked(f, solid);
  }
}
const spent = (f: Entity) => !Whirling.has(f) && (swingOf(f) < 0 || isUnwinding(f) || swingOf(f) >= (Gait.special.of(f) ? cutEnd : slashArc.end));
function fall() {
  const at = Position.at(g).clone().setY(0), by = GrizzlyDying.by[g];
  drawBlood(by);
  say("death", at.clone().setY(1.6));
  fx.grizzlyFell(by, blowIn(GrizzlyDying, g), GrizzlyDying.skin[g], velocity.set(0, 0, 0), GrizzlyDying.strike[g]);
  dismissGrizzly();
  finishBossEncounter("grizzly", at);
}

// ---- Whom it hunts
export function noticeGrizzly(f: Entity) {
  BossStory.prey[arena] = f;
  Mind.mark.at(g).copy(Position.at(f)).setY(0);
}
const committed = () => isState("wind", "strike", "maul");
// It keeps its eyes on one of them, and turns to another who is plainly nearer.
function watch() {
  const able = living.standing.list(), at = Position.at(g), prey = BossStory.prey[arena];
  if (!able.length) { BossStory.prey[arena] ||= living.fighters.first; return; }
  const closest = nearest(able, at), change = !able.includes(prey) || (!committed() && flat(Position.at(closest), at) < flat(Position.at(prey), at) - 4);
  noticeGrizzly(change ? closest : prey);
}

// ---- Deciding
// Everything it can do, it can do at any time. These only say from where.
const within: Record<GrizzlyAttack, (distance: number, facing: number) => boolean> = {
  rake: (distance, facing) => distance < 8 && facing > .72,
  bite: (distance, facing) => distance < 9.5 && facing > .72 && now - Mind.mauledAt[g] > 12,
  slam: (distance, facing) => distance < 9.5 && facing > .72,
  charge: (distance, facing) => distance > 5 && distance < 22 && facing > .95,
  voice: distance => distance > 4.5 && distance < 20,
  keen: (distance, facing) => distance < 12 && facing > .8,
};
// It never does the same thing twice until two others have come between, and
// leans towards what it hasn't done for longest.
function choose(distance: number, facing: number): GrizzlyAttack | undefined {
  const usedAt = (attack: GrizzlyAttack) => Mind.usedAt[g * grizzlyAttacks.length + grizzlyAttacks.indexOf(attack)];
  const oldest = [...grizzlyAttacks].sort((a, b) => usedAt(a) < usedAt(b) ? -1 : usedAt(a) > usedAt(b) ? 1 : 0);
  const ready = oldest.filter((attack, i) => within[attack](distance, facing) && (i < 4 || usedAt(attack) === -Infinity));
  return ready[Math.floor(roll(g) * min(2, ready.length))];
}
function commit(attack: GrizzlyAttack) {
  Mind.attack.set(g, attack);
  Mind.usedAt[g * grizzlyAttacks.length + grizzlyAttacks.indexOf(attack)] = now;
  Mind.hit[g] = Mind.partnerHit[g] = Mind.again[g] = Mind.warned[g] = 0;
  Mind.lead[g] = attack === "rake" ? -Mind.lead[g] : Mind.lead[g];
  Mind.aim.at(g).copy(Mind.mark.at(g));
  Mind.from.at(g).copy(Position.at(g));
  if (attack === "voice") Mind.side[g] = roll(g) < .5 ? -1 : 1;
  begin("wind");
}

// ---- Acting
type Keys = readonly (readonly [number, Partial<Record<Dial, number>>, ...(readonly (Vector3 | undefined)[])])[];
// The posture at a moment between a few drawn ones.
function between(t: number, keys: Keys, rate = 15): Posture {
  let i = 0;
  while (i < keys.length - 2 && t >= keys[i + 1][0]) i++;
  const [from, a, ...pawsA] = keys[i], [to, b, ...pawsB] = keys[min(i + 1, keys.length - 1)], k = to > from ? ease(t, from, to) : 1;
  const posture: Posture = { rate, paws: [0, 1].map(j => {
    const p = pawsA[j], q = pawsB[j];
    return p && q ? p.clone().lerp(q, k) : k < .5 ? p : q;
  }) };
  for (const name of new Set([...Object.keys(a), ...Object.keys(b)]) as Set<Dial>) posture[name] = lerp(a[name] ?? resting[name], b[name] ?? resting[name], k);
  return posture;
}
function turnTowards(yaw: number, rate: number, dt: number) {
  const turn = signedAngle(yaw - Facing.yaw[g]);
  Facing.yaw[g] += clamp(turn * 4, -rate, rate) * dt;
  return turn;
}
const yawTo = (p: Vector3) => atan2(Position.x[g] - p.x, Position.z[g] - p.z);
const advanceBy = (distance: number) => { Position.at(g).addScaledVector(forward(), distance); };

function act(dt: number): Posture {
  if (GrizzlyEntrance.has(g)) return walkIn(dt);
  if (Mauling.has(g)) return maul();
  if (isState("wind")) return wind(dt);
  if (isState("strike")) return strike(dt);
  if (isState("rest")) return rest(dt);
  if (isState("reel")) return reel(dt);
  return stalk(dt);
}
const hanging = [v(-.30, 1.72, -.46), v(.30, 1.72, -.46)] as const;
function walkIn(dt: number): Posture {
  const { time, screamed, walkSeconds } = GrizzlyEntrance, seconds = walkSeconds[g], prey = Position.at(BossStory.prey[arena]), was = time[g];
  // `time` runs from the first word, and again from the moment it stops.
  time[g] += dt;
  const calls = (t: number) => was < t && time[g] >= t;
  if (!screamed[g]) {
    if (calls(.35)) say("arrive", Position.at(g).clone().setY(3));
    const left = flat(prey, Position.at(g)) - stareDistance, limit = missing(seconds) ? 6.5 : seconds;
    if (left > 0 && time[g] < limit) {
      turnTowards(yawTo(prey), 1.2, dt);
      // In a run it stops on the beat of the music.
      Mind.pace[g] = damp(Mind.pace[g], missing(seconds) ? 3.4 : clamp(left / max(.2, limit - time[g]), .6, 5), 3, dt);
      advanceBy(Mind.pace[g] * dt);
      return prowling(.10);
    }
    screamed[g] = 1;
    time[g] = 0;
  }
  Mind.pace[g] = 0;
  turnTowards(yawTo(prey), .8, dt);
  if (calls(2.1)) fx.grizzlyScream(jawPoint(), parts().head.index);
  if (time[g] >= screamEnd) {
    GrizzlyEntrance.remove(g);
    begin("stalk");
  }
  // It cocks its head at the silence, then rears up and screams.
  return between(time[g], [
    [0, { neckPitch: .02, headYaw: .1 }], [.7, { headYaw: .42, headRoll: .22, neckPitch: .16, jaw: .05 }], [1.3, { headYaw: -.36, headRoll: -.16, neckPitch: .12, jaw: .05 }],
    [1.6, { crouch: .10, squat: .16, arch: .16, surge: .10, neckPitch: -.24, jaw: .1 }], [2.2, { rise: 1, neckPitch: .12, headPitch: .10, jaw: .80 }, v(-.52, 1.95, -.44), v(.52, 1.95, -.44)],
    [3.3, { rise: 1, neckPitch: .22, headPitch: .16, headRoll: .1, jaw: .92 }, v(-.62, 2.0, -.34), v(.62, 2.0, -.34)],
    [3.6, { rise: .92, neckPitch: .1, jaw: .5 }, ...hanging], [4.0, { crouch: .12, squat: -.10, arch: .10, neckPitch: -.3, jaw: .3 }], [4.3, {}],
  ], 9);
}
const breathing = () => now - Mind.since[g];
function prowling(low: number): Posture {
  const t = breathing();
  // Its head hangs below the hump and swings from side to side for the scent.
  return { crouch: .01 + low * .6, squat: -.02 - low * .3, arch: .03 + .03 * sin(.6 * t), neckPitch: -.34 - 1.6 * low + .05 * sin(.8 * t), headPitch: .13 + low, neckYaw: .20 * sin(.9 * t) + .06 * sin(2.1 * t),
    headRoll: .09 * sin(.9 * t - .6), jaw: .16 + .05 * sin(2.3 * t), rate: 6 };
}
function stalk(dt: number): Posture {
  const mark = Mind.mark.at(g), distance = flat(mark, Position.at(g)), turn = signedAngle(yawTo(mark) - Facing.yaw[g]);
  if (!isStanding(BossStory.prey[arena])) { Mind.pace[g] = 0; return { neckPitch: -.4, headPitch: -.2, jaw: .1, rate: 3 }; }
  const limp = Mind.stage[g] === 2 ? .72 : 1;
  // Whoever keeps to its flank is not safe there. It gives ground and whips
  // round, the faster the longer they stay.
  const pestered = clamp(Mind.timer[g] - .7, 0, 1.2) * (distance < 4.5 ? 1 : 0);
  const pace = distance < 3.4 && pestered ? -2.6 * limp : distance < 5.8 ? 0 : distance > 20 ? 7.6 : distance > 10 ? 4.8 : 3.2;
  turnTowards(yawTo(mark), 2.1 + 2.4 * pestered, dt);
  Mind.pace[g] = damp(Mind.pace[g], pace < 0 ? pace : pace * limp * max(.12, cos(turn)), 4, dt);
  advanceBy(Mind.pace[g] * dt);
  const choice = Mind.timer[g] > (.62 + .3 * (Mind.stage[g] === 2 ? 1 : 0)) / Mind.strength[g] ? choose(distance, cos(turn)) : undefined;
  if (choice) commit(choice);
  else if (now > Mind.speaksAt[g]) say(distance > 13 ? "far" : "stalk");
  return prowling(.06 + .03 * min(1, Mind.pace[g] / 6));
}

function wind(dt: number): Posture {
  const attack = Mind.attack.of(g), { wind: seconds } = profileOf(), t = Mind.timer[g], k = t / seconds, aim = Mind.aim.at(g), lead = Mind.lead[g];
  // The tick on which it begins to gather.
  if (!Mind.warned[g]) fx.grizzlyAttack(attack, "windup", jawPoint(), parts().head.index);
  Mind.warned[g] = 1;
  const settles = attack === "slam" ? slamSettles : attack === "keen" ? keenSettles : aimed * seconds;
  if (t < settles && attack !== "voice") aim.copy(Mind.mark.at(g));
  if (attack === "voice") return prowlRound(t, seconds, dt);
  Mind.pace[g] = damp(Mind.pace[g], 0, 7, dt);
  advanceBy(Mind.pace[g] * dt);
  if (t < settles) turnTowards(yawTo(aim), 2.4, dt);
  else if (attack === "slam" && t - dt < settles) aim.copy(Position.at(g)).addScaledVector(forward(), slamReach + clamp(flat(aim, Position.at(g)) - 4.8, 0, 1.8)).setY(0);
  if (t >= seconds) release();
  switch (attack) {
    // One arm goes far out and back, and the weight follows it.
    case "rake": return { ...between(t, [[0, {}], [.5 * seconds, { crouch: .05, squat: .12, arch: .10, sway: -.05 * lead, chestYaw: -.34 * lead, roll: -.08 * lead, neckYaw: .34 * lead, jaw: .30, swipe: 1 }],
      [seconds, { crouch: .07, squat: .19, arch: .13, surge: .10, sway: -.08 * lead, chestYaw: -.58 * lead, chestPitch: .10, roll: -.15 * lead, neckYaw: .50 * lead, jaw: .42, swipe: 1 }]], 10), paws: swung(lead, lerp(.9, 1.95, ease(k, .1, .9)), lerp(.55, 1.22, ease(k, 0, .7)), lerp(.66, .84, ease(k, .3, 1))) };
    case "bite": return between(t, [[0, {}], [.5 * seconds, { crouch: .11, squat: .06, arch: .12, surge: .12, neckPitch: -.16, headPitch: .06, jaw: .20 }],
      [seconds, { crouch: .13, squat: .17, arch: .24, surge: .20, neckPitch: .34, headPitch: -.16, headRoll: .16 * lead, jaw: .95 }]], 9);
    case "charge": {
      // It scrapes the ground with one paw.
      const scrape = max(0, sin(t * PI * 2 / .58)), paw = v(lead * .27, .10 + .12 * scrape, -.62 + .34 * cos(t * PI * 2 / .58));
      return { ...between(t, [[0, {}], [.4, { crouch: .11, squat: -.10, neckPitch: -.42, headPitch: .16, jaw: .22 }], [.55 * seconds, { crouch: .17, squat: -.17, arch: -.04, surge: .07, sway: .05 * lead, neckPitch: -.50, headPitch: .30, jaw: .35 }],
        [seconds, { crouch: .15, squat: .12, arch: .24, surge: .20, neckPitch: -.46, headPitch: .34, jaw: .45 }]], 8),
        paws: k < .86 ? (lead < 0 ? [paw] : [undefined, paw]) : [] };
    }
    case "slam": return between(t, [[0, {}], [.7, { crouch: .15, squat: .12, arch: .24, surge: .12, neckPitch: -.40, jaw: .25 }], [.95, { crouch: .17, squat: .20, arch: .28, surge: .15, neckPitch: -.44, jaw: .25 }], [1.75, { rise: .96, neckPitch: .10, jaw: .5 }, v(-.40, 2.05, -.52), v(.40, 2.05, -.52)],
      // It stands over its prey, and its arms go up and back, shaking.
      [2.3, { rise: .94, crouch: .11 + .02 * sin(t * 4.6), neckPitch: -.20, headPitch: .04, jaw: .6, chestPitch: -.16 + .05 * sin(t * 4.6), chestYaw: .10 * sin(t * 3.1), sway: .035 * sin(t * 3.1) }, v(-.50, 1.92, -.44), v(.50, 1.92, -.44)],
      [seconds, { rise: 1.05, crouch: -.03, neckPitch: .24, headPitch: .1, chestPitch: .30, pitch: .06, jaw: .95, sway: .008 * sin(t * 19) }, v(-.36, 2.54, -.14), v(.36, 2.54, -.14)]], 8);
    case "keen": return between(t, [[0, {}], [.35, { crouch: .11, squat: -.08, arch: .22, neckPitch: -.36, headPitch: -.2, jaw: .20 }],
      // Its ribs fill and shudder. Then the breath catches, and it holds it.
      [keenSettles, { crouch: .03, squat: .10, arch: -.10, surge: .08, chestPitch: .07, neckPitch: .20, headPitch: .10, jaw: .62, sway: .006 * sin(t * 21) }], [1.15, { crouch: .04, squat: .13, arch: -.08, surge: .09, chestPitch: .07, neckPitch: .20, headPitch: .10, jaw: .30 }],
      [seconds, { crouch: .03, squat: .22, arch: -.16, surge: .16, chestPitch: .12, neckPitch: .58, headPitch: .22, jaw: .72, sway: .007 * sin(t * 23) }]], 8);
  }
}
// A hand at the end of an arm that swings about its shoulder, `out` radians to
// its own side of straight ahead.
const swung = (lead: number, out: number, height: number, length: number) => {
  const hand = v(lead * (.265 + sin(out) * length), height, -.42 - cos(out) * length);
  return lead < 0 ? [hand] : [undefined, hand];
};

// It slips round behind its prey while the voice calls from the other side.
const voiceArc = 2.5;
function prowlRound(t: number, seconds: number, dt: number): Posture {
  const aim = Mind.aim.at(g), at = Position.at(g), start = Mind.from.at(g), side = Mind.side[g];
  if (t < seconds * .72) aim.lerp(Mind.mark.at(g), 1 - Math.exp(-3 * dt));
  const angle = atan2(start.x - aim.x, start.z - aim.z), far = clamp(flat(start, aim), 10.5, 13), last = angle + side * voiceArc;
  if (t - dt < .3 && t >= .3) say("lure", v(aim.x - sin(last) * 10, 2.5, aim.z - cos(last) * 10));
  const k = ease(t, .15, seconds * .84), goal = v(aim.x + sin(angle + side * voiceArc * k) * far, 0, aim.z + cos(angle + side * voiceArc * k) * far);
  goal.sub(at);
  const step = min(goal.length(), 13 * dt);
  if (step > 1e-4) at.addScaledVector(goal.normalize(), step);
  turnTowards(t < seconds * .72 && step > .02 ? atan2(-goal.x, -goal.z) : yawTo(aim), 5, dt);
  if (t >= seconds) release();
  return t < seconds * .8 ? { crouch: .15, squat: -.03, neckPitch: -.40, headPitch: .26, jaw: .05, rate: 6 }
    : { crouch: .18, squat: .16, arch: .28, surge: .22, neckPitch: .06, headPitch: -.04, jaw: .6, rate: 9 };
}
function release() {
  fx.grizzlyAttack(Mind.attack.of(g), "release", jawPoint(), parts().head.index);
  Mind.from.at(g).copy(Position.at(g));
  Mind.aimYaw[g] = yawTo(Mind.aim.at(g));
  Mind.hit[g] = Mind.partnerHit[g] = 0;
  begin("strike");
  if (Mind.attack.of(g) === "keen") say("keen");
}

const lungeOf = (reach: number, most: number) => clamp(flat(Mind.aim.at(g), Mind.from.at(g)) - reach, 0, most);
function strike(dt: number): Posture {
  const attack = Mind.attack.of(g), { strike: seconds } = profileOf(), t = Mind.timer[g], k = min(1, t / seconds), last = min(1, max(0, t - dt) / seconds), lead = Mind.lead[g];
  const lunge = (distance: number, until = .8) => advanceBy(distance * (ease(k, 0, until) - ease(last, 0, until)));
  let posture: Posture;
  switch (attack) {
    case "rake":
      lunge(lungeOf(5, 2.8));
      // The hand goes round in a wide arc, from behind the shoulder down across the chest.
      posture = { ...between(t, [[0, { chestYaw: -.58 * lead, squat: .12, arch: .08, sway: -.06 * lead, roll: -.15 * lead, neckYaw: .50 * lead, jaw: .5, swipe: 1 }], [.55 * seconds, { surge: -.12, squat: -.06, arch: -.08, chestYaw: .06 * lead, crouch: .08, jaw: .7, swipe: 1 }],
        [seconds, { surge: -.18, squat: -.13, sway: .05 * lead, chestYaw: .56 * lead, roll: .12 * lead, crouch: .12, neckYaw: -.3 * lead, jaw: .4, swipe: 1 }]], 30), paws: swung(lead, lerp(1.95, -.72, ease(k, 0, 1)), lerp(1.22, .34, ease(k, 0, .75)), .89) };
      break;
    case "bite":
      lunge(lungeOf(5.8, 3.8));
      posture = between(t, [[0, { crouch: .13, squat: .10, arch: .16, surge: .16, neckPitch: .30, jaw: 1 }], [.6 * seconds, { surge: -.24, squat: -.10, arch: -.12, crouch: .10, neckPitch: -.20, headPitch: .06, jaw: .95 }], [seconds, { surge: -.30, squat: -.15, crouch: .16, neckPitch: -.52, headPitch: -.10, jaw: .18 }]], 30);
      break;
    case "charge": posture = charge(t, k, dt); break;
    case "slam":
      lunge(lungeOf(slamReach, 1.8));
      posture = between(t, [[0, { rise: 1.05, neckPitch: .24, jaw: .85 }, v(-.36, 2.52, -.2), v(.36, 2.52, -.2)], [.5 * seconds, { rise: .55, chestPitch: -.26, neckPitch: .10, jaw: .8 }, v(-.32, 1.75, -.95), v(.32, 1.75, -.95)],
        [seconds, { rise: 0, crouch: .16, squat: -.16, arch: .10, surge: -.10, neckPitch: -.42, jaw: .6 }, v(-.26, .09, -.86), v(.26, .09, -.86)]], 34);
      break;
    case "voice": {
      const to = Mind.aim.at(g).clone().addScaledVector(v(-sin(Mind.aimYaw[g]), 0, -cos(Mind.aimYaw[g])), -3.8), from = Mind.from.at(g);
      Position.at(g).lerpVectors(from, to, k).setY(k < 1 ? 2.1 * 4 * k * (1 - k) : 0);
      Facing.yaw[g] = Mind.aimYaw[g];
      posture = between(t, [[0, { crouch: .16, squat: .14, arch: .24, surge: .2, jaw: .8 }], [.4 * seconds, { pitch: .34, arch: -.22, neckPitch: .1, jaw: 1 }, v(-.42, 1.35, -1.05), v(.42, 1.35, -1.05)],
        [seconds, { pitch: -.26, arch: .12, crouch: .06, neckPitch: -.05, jaw: .7 }, v(-.30, .30, -1.12), v(.30, .30, -1.12)]], 22);
      if (k >= 1) for (const { i, rear, side } of parts().legs) if (!rear || side) fx.grizzlyPaw(GrizzlyLegs.planted.at(g * 4 + i), "land", Facing.yaw[g], 9);
      break;
    }
    case "keen":
      posture = { crouch: .19, squat: -.13, arch: -.06, surge: -.12, chestPitch: -.10, neckPitch: -.24 + .025 * sin(t * 27), headPitch: .58 + .03 * sin(t * 8.3), neckYaw: .10 * sin(t * 4.4 + .5), headYaw: .22 * sin(t * 4.4), headRoll: .10 * sin(t * 6.1), jaw: 1.12 - .06 * sin(t * 11), rate: 16 };
  }
  if (t >= seconds && isState("strike")) finish();
  return posture;
}
function charge(t: number, k: number, dt: number): Posture {
  const pace = 17 * (.35 + .65 * ease(t, 0, .22)) * (1 - .75 * ease(k, .82, 1)), at = Position.at(g), way = forward();
  const step = pace * dt, trunk = wood.firstImpact(v().copy(at).addScaledVector(way, 1.8), way.x * step, way.z * step, 1.15);
  if (trunk) {
    const where = at.clone().addScaledVector(way, 3.6);
    wood.bump(trunk, trunk.normal, 9);
    fx.grizzlyOak(where);
    for (const f of everyFighter()) if (flat(Position.at(f), where) < 20) fx.shake(f, .2);
    Mind.drift.at(g).copy(way).multiplyScalar(-4.6);
    stagger(2.6);
  } else advanceBy(step);
  Mind.pace[g] = pace;
  // The gallop itself is in its paws and its back. At the end it digs in.
  const brake = ease(k, .80, 1);
  return { crouch: lerp(.05, .10, brake), squat: .16 * brake, arch: lerp(0, .16, brake), surge: .10 * brake, neckPitch: lerp(-.40, -.14, brake), headPitch: .30, jaw: .5, rate: 14 };
}
function finish() {
  const attack = Mind.attack.of(g), prey = BossStory.prey[arena];
  if (attack === "slam") {
    const at = Mind.aim.at(g).clone();
    Mind.from.at(g).copy(at);
    fx.grizzlyQuake(at, quakeRadius);
    for (const f of everyFighter()) if (flat(Position.at(f), at) < 20) fx.shake(f, .30);
  }
  if (attack === "bite" && !Mauling.has(g)) for (const f of everyFighter()) if (flat(Position.at(f), Position.at(g)) < 12) fx.shake(f, .07);
  if (attack === "bite" && !Mauling.has(g) && !Mind.hit[g] && !Mind.partnerHit[g] && roll(g) < .6) say("miss");
  // The other paw goes after somebody who is still within reach.
  if (attack === "rake" && !Mind.again[g] && isStanding(prey) && flat(Position.at(prey), Position.at(g)) < 9) {
    Mind.lead[g] *= -1;
    Mind.again[g] = 1;
    Mind.warned[g] = 0;
    begin("wind", .42);
    return;
  }
  if (Mind.reeling[g]) stagger(Mind.reeling[g]);
  else if (!Mauling.has(g)) begin("rest");
}
function rest(dt: number): Posture {
  const attack = Mind.attack.of(g), t = Mind.timer[g], seconds = restSeconds(), heave = .03 * sin(t * 7), lead = Mind.lead[g];
  Mind.pace[g] = 0;
  if (t >= seconds) begin("stalk");
  else if (t > seconds * .7) turnTowards(yawTo(Mind.mark.at(g)), 1.4, dt);
  const up = seconds * .72;
  switch (attack) {
    // The teeth are in the dirt.
    case "bite": return between(t, [[0, { surge: -.26, crouch: .18, squat: -.17, neckPitch: -.66, headPitch: -.22, jaw: .12 }], [up * .55, { surge: -.04, crouch: .14, squat: .05, arch: .10, neckPitch: -.62, headPitch: -.30, headYaw: .3 * sin(t * 13), jaw: .10 }],
      [up, { crouch: .05, chestYaw: .10 * sin(t * 9 - .7), roll: .05 * sin(t * 9 - 1.4), neckPitch: -.1, headRoll: .28 * sin(t * 9), jaw: .3 }], [seconds, {}]], 11);
    case "slam": return between(t, [[0, { crouch: .20, squat: -.22, arch: .08, surge: -.08, neckPitch: -.44, jaw: .5 }], [.28, { crouch: .13, squat: -.10, neckPitch: -.30, jaw: .5 }], [.6, { crouch: .15, squat: .10, arch: .16, neckPitch: -.46, jaw: .45 }],
      [up, { crouch: .13 + heave, squat: .06, arch: .14 - heave, neckPitch: -.38 + heave, jaw: .42 }], [seconds, {}]], 9);
    case "charge": case "voice": return between(t, [[0, { crouch: .17, squat: -.16, arch: .06, neckPitch: -.28, jaw: .5 }], [.3, { crouch: .12, squat: .17, arch: .20, surge: .08, neckPitch: -.44, jaw: .5 }], [up, { crouch: .09 + heave, squat: .05, arch: .12 - heave, neckPitch: -.30, jaw: .45 }], [seconds, {}]], 8);
    case "keen": return between(t, [[0, { neckPitch: .1, jaw: .7 }], [up * .5, { crouch: .13 + heave, squat: .08, arch: .20 - heave, neckPitch: -.55, headPitch: -.25, jaw: .35 }], [up, { crouch: .11 + heave, squat: .06, arch: .16 - heave, neckPitch: -.5, headPitch: -.2, jaw: .35 }], [seconds, {}]], 6);
    default: return between(t, [[0, { sway: -.06 * lead, chestYaw: .46 * lead, roll: .08 * lead, crouch: .12, jaw: .35, swipe: 1 }, ...swung(lead, -.72, .28, .89)], [.16, { sway: -.05 * lead, chestYaw: .42 * lead, crouch: .12, jaw: .35, swipe: 1 }, ...swung(lead, -.66, .12, .89)], [up, { crouch: .08 + heave, neckPitch: -.2, chestYaw: .1 * lead, jaw: .4 }], [seconds, {}]], 8);
  }
}
// Knocked silly, by an oak or by a blow to the throat.
export function stagger(seconds: number) {
  if (Mauling.has(g)) letGo(v(0, .5, 0));
  Position.y[g] = 0;
  Mind.reeling[g] = seconds;
  begin("reel");
}
// Whatever it is doing, a heavy blow breaks it off and drives it back. In
// mid-leap it comes down first, and hurts nobody.
export function interrupt(travel: Vector3, force: number) {
  const seconds = .55 + .3 * force;
  Mind.hit[g] = Mind.partnerHit[g] = 1;
  if (Position.y[g] > .02) { Mind.reeling[g] = seconds; return; }
  if (isState("reel") && Mind.reeling[g] - Mind.timer[g] > seconds) return;
  Mind.drift.at(g).addScaledVector(travel, 4.2 * force).setY(0).clampLength(0, 5);
  Mind.pace[g] = 0;
  stagger(seconds);
}
function reel(dt: number): Posture {
  const t = Mind.timer[g], seconds = Mind.reeling[g], fade = 1 - ease(t, seconds * .65, seconds), drift = Mind.drift.at(g);
  Position.at(g).addScaledVector(drift, dt);
  drift.multiplyScalar(Math.exp(-4 * dt));
  if (t >= seconds) { drift.set(0, 0, 0); Mind.reeling[g] = 0; begin("stalk"); }
  return { crouch: .11 * fade, squat: (.10 + .10 * sin(t * 4.1 + 1.8)) * fade, arch: .10 * sin(t * 3.3) * fade, chestYaw: .16 * sin(t * 4.1 - .8) * fade, sway: .10 * sin(t * 4.1) * fade, roll: .12 * sin(t * 4.1 + .6) * fade, neckPitch: -.35 * fade, headRoll: .45 * sin(t * 5.3) * fade, headYaw: .35 * sin(t * 7.1) * fade, jaw: .1 + .35 * fade, rate: 9 };
}

// ---- What its attacks hit
const alreadyHit = (f: Entity) => seatOf(f) ? Mind.partnerHit : Mind.hit;
function hitWith(f: Entity, damage: number, direction: Vector3, weight: StaggerImpact = bossStagger) {
  alreadyHit(f)[g] = 1;
  strikeHero(f, g, damage * Mind.strength[g], Position.at(g), Facing.yaw[g], { strength: 1.15, direction: new Vector2(direction.x, direction.z).normalize(), weight });
}
const screamStagger: StaggerImpact = { knockback: 1.1, recovery: 2.0 };
function land() {
  const attack = Mind.attack.of(g), t = Mind.timer[g];
  if (attack === "slam" && isState("rest") && t < .6) { quake(t); return; }
  if (!isState("strike") || Mauling.has(g)) return;
  const { strike: seconds, damage } = profileOf(), k = t / seconds, way = forward(), { head, chest, legs } = parts();
  for (const f of everyFighter()) {
    if (!isStanding(f) || alreadyHit(f)[g] || GrizzlyEntrance.has(g)) continue;
    const at = Position.at(f), body = v().copy(at).setY(at.y + .9), near = (p: Vector3, reach: number) => flat(p, at) < reach && Math.abs(p.y - body.y) < 1.9;
    if (attack === "rake") {
      const paw = legs[Mind.lead[g] < 0 ? 0 : 1].paw.localToWorld(v(0, -.03, -.20));
      if (k > .15 && k < .95 && near(paw, 1.75)) hitWith(f, damage, way.clone().addScaledVector(v(cos(Facing.yaw[g]), 0, -sin(Facing.yaw[g])), -1.2 * Mind.lead[g]));
    } else if (attack === "bite") {
      if (k > .30 && near(jawPoint(), 1.6) && now >= Runner.invincibleUntil[f]) { bite(f); return; }
    } else if (attack === "charge") {
      // Its legs trample whoever its head passes over.
      const under = (p: Vector3, reach: number) => flat(p, at) < reach && at.y < 2;
      if (under(head.getWorldPosition(v()), 1.9) || under(chest.localToWorld(v(0, 0, -.3)), 1.9)) hitWith(f, damage, way, heavyAttacks.charge);
    } else if (attack === "voice") {
      if (k > .5 && (near(jawPoint(), 2.1) || near(chest.localToWorld(v(0, -.2, -.5)), 2.1))) hitWith(f, damage, way, heavyAttacks.pounce);
    } else if (attack === "slam") {
      const paws = legs.slice(0, 2).map(({ paw }) => paw.getWorldPosition(v()));
      if (k > .55 && paws.some(p => flat(p, at) < 2.1 && p.y < 3)) hitWith(f, damage, way, heavyAttacks.pounce);
    } else {
      const breath = grizzlyBreath()!, angle = Math.abs(signedAngle(yawTo(at) - breath.yaw)), distance = flat(at, breath.at);
      if (distance < breath.front! && angle < breath.half && !breathSheltered(at)) hitWith(f, damage, v().subVectors(at, Position.at(g)), screamStagger);
    }
  }
}
// The shock runs along the ground. Someone in the air is clear of it.
function quake(t: number) {
  const center = Mind.from.at(g), front = min(quakeRadius, 2.4 + t * quakeSpeed);
  for (const f of everyFighter()) {
    if (!isStanding(f) || alreadyHit(f)[g] || Position.y[f] > .25 || flat(Position.at(f), center) > front || front >= quakeRadius) continue;
    hitWith(f, 14, v().subVectors(Position.at(f), center), { knockback: 1.7, recovery: .95 });
  }
}

// ---- The mauling
// It catches somebody by the waist, rears up, whips them from side to side and
// throws them down. Three presses of the attack, or a partner's heavy blow,
// open the jaws.
const lifted = .8, whipFrom = 1, whipSeconds = .42, whips = 4, held = whipFrom + whips * whipSeconds, thrownAt = held + .44, downAt = thrownAt + .14, maulSeconds = downAt + 1.3;
const caughtBy: StaggerImpact = { knockback: 1, recovery: 1.5, launch: { speed: .4, lift: 1.6, spin: .4 } };
export const grizzlyHolds = (f: Entity) => Mauling.has(g) && Mauling.who[g] === f && Mind.timer[g] < thrownAt;
function bite(f: Entity) {
  if (now - Mind.mauledAt[g] <= 12 || Knocked.has(f)) { hitWith(f, profileOf().damage, forward()); return; }
  alreadyHit(f)[g] = 1;
  strikeHero(f, g, 6 * Mind.strength[g], Position.at(g), Facing.yaw[g], { strength: 1, direction: new Vector2(-sin(Facing.yaw[g]), -cos(Facing.yaw[g])), weight: caughtBy });
  Mauling.add(g, { who: f });
  Mind.mauledAt[g] = now;
  Mind.pace[g] = 0;
  begin("maul");
  fx.grizzlyMaul(f, "caught", jawPoint());
  say("caught");
}
// How far the whip has gone, from one side to the other.
const swayAt = (t: number) => t < whipFrom || t > held ? 0 : sin((t - whipFrom) / whipSeconds * PI) * min(1, (held - t) * 6);
function maul(): Posture {
  const t = Mind.timer[g], side = Mind.lead[g], sway = swayAt(t) * side;
  if (t > thrownAt) return between(t, [[thrownAt, { rise: .3, chestPitch: -.1, neckPitch: -.3, jaw: .3 }, v(-.32, .7, -.9), v(.32, .7, -.9)],
    [downAt, { rise: 0, crouch: .15, squat: -.18, surge: -.16, neckPitch: -.66, headPitch: -.1, jaw: .75 }, v(-.27, .09, -.80), v(.27, .09, -.80)],
    [downAt + .5, { crouch: .13, squat: .08, arch: .14, neckPitch: -.5, jaw: .5 }], [maulSeconds, {}]], 26);
  if (t >= whipFrom && t < held) return { rise: .96, crouch: .07 * Math.abs(sway), sway: -.12 * sway, roll: .15 * sway, chestYaw: .50 * sway, chestPitch: -.12 * Math.abs(sway), neckYaw: .92 * sway, headRoll: -.55 * sway, neckPitch: .10, headPitch: .06, jaw: .30, rate: 26,
    paws: [v(-.44 - .1 * sway, 1.78, -.50), v(.44 - .1 * sway, 1.78, -.50)] };
  return between(t, [[0, { surge: -.24, crouch: .15, neckPitch: -.30, jaw: .5 }], [.16, { surge: -.12, crouch: .15, squat: .16, arch: .20, neckPitch: -.36, jaw: .30 }], [lifted, { rise: .95, neckPitch: .16, headPitch: .06, jaw: .30 }, ...hanging],
    [held, { rise: .98, neckPitch: .06, jaw: .30 }, ...hanging], [held + .16, { rise: 1.06, chestPitch: .16, neckPitch: .52, headPitch: .16, jaw: .30 }, v(-.40, 2.2, -.40), v(.40, 2.2, -.40)],
    [thrownAt, { rise: .3, chestPitch: -.1, neckPitch: -.3, jaw: .30 }, v(-.32, .7, -.9), v(.32, .7, -.9)]], t > held ? 24 : 14);
}
function shake(dt: number) {
  const f = Mauling.who[g], t = Mind.timer[g], was = t - dt;
  if (t < thrownAt) {
    if (t <= dt) return;
    // The bite may have met somebody that nothing could hurt just then.
    if (!isStanding(f) || !Knocked.has(f) || (t > 2.5 * dt && !fallCarried(Knocked, f))) { letGo(); begin("rest"); return; }
    if (Mauling.presses[g] >= 3) {
      fx.grizzlyMaul(f, "escaped", jawPoint());
      Runner.invincibleUntil[f] = max(Runner.invincibleUntil[f], now + .8);
      stagger(1.3);
      say("escaped");
      return;
    }
    // The teeth meet them where they are, and draw them in.
    carryFall(Knocked, f, fallenPelvis(Knocked, f).clone().lerp(jawPoint(), .22 + .78 * ease(t, 0, .22)));
    for (let i = 0; i < whips; i++) {
      const at = whipFrom + (i + .5) * whipSeconds;
      if (was >= at || t < at) continue;
      // Being shaken hurts, but only the ground can kill.
      const damage = min(4 * Mind.strength[g], max(0, healthOf(f) - 1));
      if (damage > 0) strikeHero(f, g, damage, Position.at(g), Facing.yaw[g], { strength: .4, staggers: false });
      fx.grizzlyMaul(f, "whip", jawPoint());
    }
    return;
  }
  if (was < thrownAt && fallCarried(Knocked, f)) dropFall(Knocked, f, forward().multiplyScalar(6).setY(-max(9, fallenPelvis(Knocked, f).y / (downAt - thrownAt))));
  if (was < downAt && t >= downAt) {
    if (isStanding(f)) strikeHero(f, g, 14 * Mind.strength[g], Position.at(g), Facing.yaw[g], { strength: 1.2, direction: new Vector2(-sin(Facing.yaw[g]), -cos(Facing.yaw[g])), staggers: false });
    fx.grizzlyMaul(f, "slam", v().copy(Position.at(f)).setY(0));
    fx.shake(f, .30);
  }
  if (t < maulSeconds) return;
  Mauling.remove(g);
  begin("stalk");
}
export function letGo(speed = v()) {
  if (!Mauling.has(g)) return;
  const f = Mauling.who[g];
  if (Knocked.has(f) && fallCarried(Knocked, f)) dropFall(Knocked, f, speed);
  Mauling.remove(g);
}
// Attack is pressed between its teeth.
export function struggle() { Mauling.presses[g]++; }
// A partner's heavy blow makes it drop whoever it holds.
export function breakHold(by: Entity) {
  const f = Mauling.who[g];
  if (!grizzlyHolds(f) || by === f || mateOf(f) !== by) return;
  fx.grizzlyMaul(f, "escaped", jawPoint());
  stagger(1.6);
  say("escaped");
}
// A hit before it has finished introducing itself starts the fight.
export function provoke() {
  if (!GrizzlyEntrance.has(g)) return;
  GrizzlyEntrance.remove(g);
  begin("stalk");
}
export const nextStage = () => {
  const share = Mind.left[g] / grizzlyMaximum(), stage = share > .65 ? 0 : share > .30 ? 1 : 2;
  if (stage <= Mind.stage[g]) return;
  if (!Mauling.has(g)) say("hurt");
  Mind.stage[g] = stage;
};
