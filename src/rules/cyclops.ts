import { MathUtils, Quaternion, type Triangle, Vector2, Vector3 } from "three";
import { blastContact, type Blast } from "../cinderBombs";
import { atRest, Posture, sideOf, type Measure } from "../cyclopsPosture";
import { CyclopsRig, cyclopsSkeleton, Jolt, joltedParts } from "../cyclopsRig";
import { cyclopsPalm } from "../cyclopsSculpt";
import { bossStagger, heavyAttacks, stompStagger, type StaggerImpact } from "../heavyAttack";
import type { Blow } from "../sever";
import { claimRows, Joints, placeJoints } from "../skeleton";
import { wavePace } from "../slamWave";
import type { BladeVolume } from "../swordHitbox";
import { groundY } from "../world";
import { drop, push } from "./columns";
import { destroy, type Entity } from "./ecs";
import { fx } from "./effects";
import { everyFighter, healthOf, isStanding, nextStrike, setYaw } from "./fighter";
import { bodyRadius } from "./footing";
import { drawBlood } from "./gifts";
import { letFall } from "./harm";
import { blowIn, Hits, shove, Shoves, strikeHero, trianglesOf, type Wounder } from "./hits";
import { bossPrey, nearest } from "./hunt";
import { inputOf } from "./input";
import { giveLuck, roll } from "./luck";
import { posed } from "./posing";
import { arena, BossStory, Cyclops, cyclops, type cyclopsMoves, type cyclopsStates, Drawing, Facing, Held, Knocked, Leaping, living,
  Position, Run, Runner, seatOf, Swinging, Tremor, Wave } from "./schema";
import { now } from "./time";
import { finishBossEncounter } from "./waves";
import { wood } from "./wood";

// The Mistaken Cyclops. He looks along +Z, like the centipede.
//
//   listen            what he hears, once he is blind
//   decide            roam -> attack
//   act               his place, his hands and whom they meet -> HeroHits
//   stepFeet          columns -> where each foot stands
//   settle, pose      columns -> Joints
//   carry             whoever is in his fist goes where it goes
//   woundCyclops      Hits, Shoves -> his blood, his eye, his footing
//
// Every blow makes his body give where it landed, on top of whatever he is
// doing, and a sword does no more than that. A leaping slam, a ball or a blast
// breaks off his attack and sends him reeling.

const { sin, cos, PI, hypot, atan2, exp, max, min, abs } = Math;
const { smoothstep: smooth, smootherstep: ease, clamp, lerp } = MathUtils;
const delta = (a: number, b: number) => atan2(sin(b - a), cos(b - a));
const bearing = (from: Vector3, to: Vector3) => atan2(to.x - from.x, to.z - from.z);
const flat = (a: Vector3, b: Vector3) => hypot(a.x - b.x, a.z - b.z);
const c = cyclops;

export type CyclopsMove = typeof cyclopsMoves[number];
type State = typeof cyclopsStates[number];
export type CyclopsVoice = "breath" | "groan" | "cry" | "warn" | "effort" | "hurt" | "blinded" | "stunned" | "death";
export interface CyclopsWound { joint: number; blow: Blow; a: Triangle; b: Triangle; damage: number; strike: number; source: Wounder }
export interface CyclopsOutcome { eye: boolean; blinded: boolean; killed: boolean }
export interface CyclopsCues {
  cyclopsVoice(cue: CyclopsVoice, at: Vector3): void;
  // A foot comes down, or a hand on the ground.
  cyclopsStep(at: Vector3, yaw: number, weight: number): void;
  cyclopsWhoosh(kind: "hand" | "fists" | "trunk", at: Vector3): void;
  cyclopsImpact(kind: "fists" | "landing" | "fall" | "oak" | "skid", at: Vector3, radius: number): void;
  cyclopsCaught(who: Entity, at: Vector3): void;
  // A jab at the hand that holds them.
  cyclopsPried(who: Entity, at: Vector3, strokes: number): void;
  cyclopsThrew(who: Entity, at: Vector3): void;
  cyclopsStruck(by: Entity, wound: CyclopsWound, outcome: CyclopsOutcome): void;
}

// ---- Fixed numbers
export const cyclopsHealthFull = 44.8;
export const cyclopsTempo = {
  // A quick one, for whoever is close already.
  grab: { windup: .95, strike: .35, recover: 1.3 },
  fists: { windup: 1.4, strike: .4, recover: 1.6 },
  // The shadow stops following .45 seconds before he lands.
  // He gathers himself for a good while before he leaves the ground.
  jump: { windup: 1.7, strike: 1.05, recover: 1.7 },
  sweep: { windup: .9, strike: .45, recover: .9 },
  stampede: { windup: 1.3, strike: 1.1, recover: 1.2 },
  // He runs for up to this long, and then throws himself at them.
  rush: { windup: .9, strike: 2, recover: 1.35 },
};
// How a rush goes. He is a little faster than a sprint, so that running away
// only puts it off. But the faster he goes the less he can turn, and near them
// not at all, so whoever goes away from his open hand, early or late, is left behind.
export const cyclopsRush = {
  speed: 8.8, turn: 2.4, turnAtSpeed: 1,
  // He leads them by `ahead` seconds, but takes `late` to notice a new course.
  late: .5, ahead: .36,
  // From here on he keeps to his line, whatever they do.
  commit: 4.5,
  // How near he throws himself at them, for how long, and how far away they
  // have to be for him to give up instead.
  lungeFrom: 2.8, lunge: .3, giveUp: 5,
  // How far his hand reaches around itself, past his middle, and out from it.
  hand: .95, inside: .6, outside: 1.5,
};
// How the quick one goes: he reaches ahead of whoever is on the move, with a long
// step. Whoever turns back at the last moment, or gets out of reach, is not there.
export const cyclopsGrab = { lead: .7, most: .5, turn: 2.6, step: 1.3, hand: 1 };
export const jumpLock = .6, holdSeconds = 1.6, strokesToBreak = 3;
export const cyclopsReach = { grab: 4.2, sweep: 4.2, sweepArc: 100 * PI / 180, underFists: 1.45, underfoot: 2.3, ring: 5 };
const crouchSeconds = 2.2, riseSeconds = 1.9, clutchSeconds = 3, stunnedSeconds = 3, reelSeconds = 1.25, throwSeconds = .75, throwAt = .36;
const recoilSeconds = 1.3, bodyWidth = 1.12, jumpHeight = 4.6, stampedeSpeed = 11.5;
// Raw blows. A fighter feels three quarters of them.
const harm = { grab: 22 / .75, breakFree: 6 / .75, fists: 22 / .75, jump: 28 / .75, ring: 9 / .75, sweep: 16 / .75, stampede: 22 / .75 };
const thrown: StaggerImpact = { knockback: 3.2, recovery: 1.5, launch: { speed: 12.5, lift: 4.6, spin: 4.2 } };
const dropped: StaggerImpact = { knockback: 2.2, recovery: 1.0, launch: { speed: 3.4, lift: 1.6, spin: 1.2 } };
const crushed: StaggerImpact = { knockback: 2.6, recovery: 1.5, launch: { speed: 3.8, lift: 3.2, spin: 2.4 } };
export const cyclopsEntryDistance = 12;
// In a run he comes up out of sight, and leaps the rest of the way. He lands
// this far in front of them.
const arrivalWalk = 2.5, arrivalGap = 8;
// From his last breath until only his bones are left, and the keeper may come.
export const cyclopsFallSeconds = 1.35, cyclopsBareSeconds = 4.1;

// ---- Who is there
export const cyclopsIn = () => Cyclops.has(c);
export const cyclopsLives = () => Cyclops.has(c) && Cyclops.left[c] > 0;
export const cyclopsFallen = () => Cyclops.has(c) && Cyclops.left[c] <= 0;
export const cyclopsFalling = () => cyclopsFallen() && Cyclops.age[c] < cyclopsBareSeconds;
export const cyclopsHealth = () => Cyclops.has(c) ? Cyclops.left[c] : 0;
export const cyclopsMaximum = () => cyclopsHealthFull * Cyclops.strength[c];
export const cyclopsWaking = () => cyclopsLives() && (Cyclops.leapsAt[c] > 0 || stateOf() === "crouch" || stateOf() === "rise");
const stateOf = () => Cyclops.state.of(c), moveOf = () => Cyclops.move.of(c);
const attacks = (move: CyclopsMove) => stateOf() === "attack" && moveOf() === move;
function enter(state: State) {
  Cyclops.state.set(c, state);
  Cyclops.age[c] = 0;
}
export const heldBy = () => living.fighters.list().find(f => Held.has(f)) ?? 0;

// ---- The skeleton
const rig = new CyclopsRig(Joints, claimRows(cyclopsSkeleton.length)), { bones, parts } = rig;
export const cyclopsRig = rig;
const touchable = bones.joints.filter(({ shape }) => (shape as typeof cyclopsSkeleton.shapes[number]).touchable && shape.name !== "root");
const eyeParts = [parts.upperLid, parts.eye, parts.lowerLid];

// He has been walking for a while when anybody first hears him. The roar that
// follows his landing ends after `seconds`, on the beat of the music.
export function bringCyclops(at: Vector3, yaw: number, strength: number, seconds: number) {
  const { windup, strike } = cyclopsTempo.jump, leapsAt = seconds - riseSeconds - strike - windup, back = arrivalWalk * leapsAt;
  raiseCyclops(lead.copy(at).add(lean.set(-sin(yaw) * back, 0, -cos(yaw) * back)), yaw, strength);
  enter("roam");
  Cyclops.leapsAt[c] = leapsAt;
  Cyclops.pace[c] = arrivalWalk;
}
export function raiseCyclops(at: Vector3, yaw: number, strength = 1) {
  Position.ensure(c); Facing.ensure(c);
  Position.at(c).copy(at).setY(0);
  wood.slide(Position.at(c), bodyWidth);
  Facing.yaw[c] = yaw;
  giveLuck(c, Run.seed[arena], 71 + Wave.number[arena]);
  Cyclops.ensure(c);
  Cyclops.add(c, { left: cyclopsHealthFull * strength, strength, state: "crouch", rest: .9 });
  Tremor.remove(c);
  wanted.stand();
  choosePosture();
  const { value, hands } = Cyclops;
  for (let i = 0; i < wanted.value.length; i++) value[c * wanted.value.length + i] = wanted.value[i];
  for (const i of [0, 1]) for (const part of ["wrist", "fingers", "palm"] as const) hands[part].at(c * 2 + i).copy(wanted.hands[i][part]);
  for (const i of [0, 1]) plantFoot(i);
  BossStory.burstAge[arena] = 0;
  pose();
}
export function dismissCyclops() {
  if (!Cyclops.has(c)) return;
  for (const f of living.fighters) Held.remove(f);
  destroy(c);
}
export function recallCyclops() { if (Cyclops.has(c)) pose(); }
export function showCyclops() { if (Cyclops.has(c)) posed(c, bones); }

// ---- A tick
export function stepCyclops(dt: number) {
  if (!Cyclops.has(c)) return;
  Cyclops.time[c] += dt;
  Cyclops.age[c] += dt;
  Cyclops.wince[c] = max(0, Cyclops.wince[c] - dt / .45);
  runTremor(dt);
  settleJolts(dt);
  if (cyclopsFallen()) die(dt);
  else {
    const prey = bossPrey(stateOf() !== "roam" || Cyclops.leapsAt[c] > 0, Position.at(c));
    hear(dt);
    act(prey, dt);
  }
  stepFeet(dt);
  settle(dt);
  pose();
  carry(dt);
  if (!cyclopsLives() || airborne()) return;
  for (const f of everyFighter()) if (healthOf(f) > 0 && !Knocked.has(f) && !Held.has(f) && cyclopsBody.separate(Position.at(f))) wood.slide(Position.at(f), bodyRadius);
}
const airborne = () => Position.y[c] > .05;

// Taking a dead fighter away: he stoops for a boot, closes his fist on it and
// backs off with it, watching what he drags. This is a scene that plays after
// the run, on a game set aside for it, and it moves him itself. `going` is his
// speed over the ground and `boot` is where he should take hold.
export interface Haul { going: Vector2; boot: Vector3; reach: number }
export const cyclopsHaulReach = 2.55;
export function haulCyclops(dt: number, haul: Haul) {
  if (stateOf() !== "roam") enter("roam");
  Cyclops.time[c] += dt;
  Cyclops.age[c] += dt;
  Cyclops.leapsAt[c] = 0;
  // He may not have raised a hand yet.
  if (!parts.hands[Cyclops.arm[c]]) Cyclops.arm[c] = 0;
  Cyclops.wince[c] = max(0, Cyclops.wince[c] - dt / .45);
  Cyclops.pace[c] = haul.going.length();
  Position.y[c] = max(0, Position.y[c] - 9 * dt);
  for (const f of living.fighters) Held.remove(f);
  runTremor(dt);
  settleJolts(dt);
  stepFeet(dt, haul.going);
  settle(dt, haul);
  pose();
  return handAt(Cyclops.arm[c], palm);
}
function haulPosture(p: Posture, { boot, reach }: Haul) {
  if (!reach) return;
  const arm = Cyclops.arm[c], side = sideOf(arm), hand = parts.hands[arm];
  // His palm goes to the boot, and his wrist is as far from there as it was.
  const { x, y, z } = toLocal(handAt(arm, palm).sub(hand.getWorldPosition(lean)).negate().add(boot)), other = p.hands[1 - arm];
  const { wrist, fingers } = p.hands[arm], still = other.wrist.clone().multiplyScalar(1 - reach);
  p.hand(arm, between([wrist.x * side, wrist.y, wrist.z], [x * side, max(.42, y), z], reach), between([fingers.x * side, fingers.y, fingers.z], [-.10, -.52, .85], reach), [-.80, -.42, -.35]);
  p.hand(1 - arm, [1.62 * reach - still.x * side, 1.75 * reach + still.y, .55 * reach + still.z], [.05, -1, .15], atRest);
  const aside = p.get("aside"), tilt = p.get("tilt");
  p.set({ twist: -.40 * side * reach, lean: lerp(p.get("lean"), .92, reach), crouch: lerp(p.get("crouch"), .62, reach), aside: aside * (1 - .4 * reach), tilt: tilt * (1 - .4 * reach),
    nod: lerp(p.get("nod"), .20, reach), look: lerp(p.get("look"), .26 * side, reach), lift: lerp(p.get("lift"), .42, reach), curl: .03, [arm ? "grip1" : "grip0"]: lerp(.05, .74, smooth(reach, .8, 1)) });
  quick = 11;
}

// ---- What he knows of his prey
// Boots at a run, a leap, a stroke and a shot all carry. A walk does not.
export function noiseOf(f: Entity) {
  const speed = hypot(Runner.observed.x[f], Runner.observed.y[f]);
  let loud = smooth(speed, 3.2, 5.8);
  if (Leaping.has(f)) loud = max(loud, .9);
  if (Swinging.has(f)) loud = max(loud, 1);
  if (Drawing.has(f) && Drawing.fired.on[f]) loud = max(loud, 1.6);
  return loud;
}
function hear(dt: number) {
  if (!Cyclops.blind[c]) return;
  let best = .3, who = 0;
  for (const f of living.standing) {
    const loud = noiseOf(f) * (1.2 - .5 * smooth(flat(Position.at(f), Position.at(c)), 4, 24));
    if (loud > best) { best = loud; who = f; }
  }
  // His trunk finds whoever comes near enough to touch.
  if (!who) {
    const near = nearest(living.standing.list(), Position.at(c));
    if (near && flat(Position.at(near), Position.at(c)) < 2.1) who = near;
  }
  if (!who) return;
  Cyclops.heard.at(c).lerp(Position.at(who), 1 - exp(-14 * dt));
  if (flat(Cyclops.heard.at(c), Position.at(who)) > 4) Cyclops.heard.at(c).copy(Position.at(who));
  Cyclops.heardAt[c] = now;
}
const lead = new Vector3();
// Where he thinks they are.
const markOf = (prey: Entity) => Cyclops.blind[c] ? Cyclops.heard.at(c) : lead.copy(Position.at(prey)).setY(0);

// ---- Deciding
const suits: Record<CyclopsMove, readonly [near: number, far: number, weight: number, turn: number]> = {
  sweep: [0, 4.1, 1, 2.2], grab: [1.5, 4.2, 1.25, .6], rush: [4, 12, 1.7, .6], fists: [2, 6.2, 1.1, .55], jump: [4.6, 14, 1.15, .9], stampede: [5, 13, 1.5, .6],
};
export function suitableMoves(distance: number, off: number, blind: boolean, last?: CyclopsMove, streak = 0) {
  return (Object.keys(suits) as CyclopsMove[]).filter(move => {
    const [near, far, , turn] = suits[move];
    return distance >= near && distance <= far && off <= turn && (move !== "stampede" || blind) && (move !== "rush" || !blind) && !(move === last && streak >= 2);
  });
}
export function beginMove(move: CyclopsMove, mark: Vector3, prey?: Entity) {
  Cyclops.streak[c] = Cyclops.last.of(c) === move ? Cyclops.streak[c] + 1 : 1;
  Cyclops.last.set(c, move);
  Cyclops.move.set(c, move);
  Cyclops.struck.clear(c);
  Cyclops.spoiled[c] = Cyclops.lungeAt[c] = Cyclops.pace[c] = 0;
  const off = delta(Facing.yaw[c], bearing(Position.at(c), mark));
  Cyclops.arm[c] = abs(off) > .12 ? Number(off < 0) : Number(roll(c) < .5);
  if (move === "grab" && prey && !Cyclops.blind[c]) {
    // With the hand that they are running into.
    const yaw = Facing.yaw[c], across = Runner.velocity.x[prey] * cos(yaw) - Runner.velocity.y[prey] * sin(yaw);
    if (abs(across) > 1) Cyclops.arm[c] = Number(across * sideOf(1) > 0);
  }
  Cyclops.aim.at(c).copy(mark).setY(0);
  Cyclops.from.at(c).copy(move === "rush" ? lean.set(0, 0, 0) : Position.at(c));
  enter("attack");
  fx.cyclopsVoice(move === "rush" ? "cry" : "warn", mouth());
}
function roam(prey: Entity, dt: number) {
  const mark = markOf(prey), at = Position.at(c), distance = flat(at, mark), off = delta(Facing.yaw[c], bearing(at, mark));
  const deaf = Cyclops.blind[c] === 1 && now - Cyclops.heardAt[c] > 2.6;
  Cyclops.rest[c] -= dt;
  if (!living.standing.count) { Cyclops.pace[c] *= exp(-5 * dt); return; }
  if (deaf) {
    // Nothing. He stands and turns his head from side to side.
    Cyclops.pace[c] *= exp(-4 * dt);
    if (distance > 3) walk(mark, 1.1, dt);
    return;
  }
  turn(off, 1.75 - .35 * smooth(distance, 6, 12), dt);
  walk(mark, distance > 3.1 ? lerp(1.9, 3.3, smooth(distance, 6, 13)) * (1 - .8 * smooth(abs(off), .5, 1.6)) : 0, dt);
  if (Cyclops.rest[c] > 0) return;
  const able = suitableMoves(distance, abs(off), Cyclops.blind[c] === 1, Cyclops.last.of(c), Cyclops.streak[c]);
  if (!able.length) return;
  let pick = roll(c) * able.reduce((sum, move) => sum + suits[move][2], 0);
  beginMove(able.find(move => (pick -= suits[move][2]) <= 0) ?? able[0], mark, prey);
}
function turn(off: number, rate: number, dt: number) { Facing.yaw[c] += clamp(off * (1 - exp(-6 * dt)), -rate * dt, rate * dt); }
function walk(mark: Vector3, speed: number, dt: number) {
  const pace = Cyclops.pace[c] += (speed - Cyclops.pace[c]) * (1 - exp(-3.2 * dt)), yaw = bearing(Position.at(c), mark);
  go(sin(yaw) * pace * dt, cos(yaw) * pace * dt);
}
function go(x: number, z: number) {
  Position.x[c] += x;
  Position.z[c] += z;
  wood.slide(Position.at(c), bodyWidth);
}

// ---- Acting
const spot = new Vector3(), palm = new Vector3(), toward = new Vector2(), lean = new Vector3();
const face = () => parts.eye.getWorldPosition(spot);
const mouth = () => parts.jaw.getWorldPosition(spot);
const passes = (moment: number, dt: number) => Cyclops.age[c] >= moment && Cyclops.age[c] - dt < moment;
function rest(least = .75) {
  enter("roam");
  Cyclops.pace[c] = 0;
  Cyclops.rest[c] = (least + .6 * roll(c)) / Cyclops.strength[c];
}
function act(prey: Entity, dt: number) {
  const age = Cyclops.age[c], at = Position.at(c);
  switch (stateOf()) {
    case "crouch":
      if (passes(.7, dt)) fx.cyclopsVoice("breath", mouth());
      if (age >= crouchSeconds || flat(at, Position.at(prey)) < 5.5) enter("rise");
      return;
    case "rise":
      turn(delta(Facing.yaw[c], bearing(at, Position.at(prey))), .8, dt);
      if (passes(.05, dt)) fx.cyclopsVoice("groan", mouth());
      if (passes(.85, dt)) fx.cyclopsVoice("cry", mouth());
      if (age < riseSeconds) return;
      Cyclops.leapsAt[c] = 0;
      rest(.3);
      return;
    case "roam":
      if (Cyclops.leapsAt[c]) arrive(prey, dt);
      else roam(prey, dt);
      return;
    case "attack": attack(prey, dt); return;
    case "hold": hold(dt); return;
    case "throw":
      if (passes(throwAt, dt)) hurl();
      if (age >= throwSeconds) rest(.9);
      return;
    case "clutch":
      if (age >= clutchSeconds) {
        Cyclops.heard.at(c).copy(Position.at(prey));
        rest(.4);
      }
      return;
    case "recoil": if (age >= recoilSeconds) rest(); return;
    case "stunned": if (age >= stunnedSeconds) rest(); return;
    case "reel": {
      const driven = Cyclops.driven.at(c), way = -Math.expm1(-4.5 * dt) / 4.5;
      go(driven.x * way, driven.z * way);
      driven.multiplyScalar(exp(-4.5 * dt));
      if (age >= reelSeconds) rest(.35);
      return;
    }
  }
}

function arrive(prey: Entity, dt: number) {
  const mark = markOf(prey);
  turn(delta(Facing.yaw[c], bearing(Position.at(c), mark)), 1.4, dt);
  walk(mark, arrivalWalk, dt);
  if (Cyclops.age[c] >= Cyclops.leapsAt[c]) beginMove("jump", mark);
}

function attack(prey: Entity, dt: number) {
  if (moveOf() === "rush") { rush(prey, dt); return; }
  const move = moveOf(), { windup, strike, recover } = cyclopsTempo[move], age = Cyclops.age[c], aim = Cyclops.aim.at(c), at = Position.at(c);
  const mark = markOf(prey), u = (age - windup) / strike, yaw = Facing.yaw[c];
  // He follows them through most of a warning, and then he is committed.
  const follows = age < windup * (move === "jump" ? 1 : move === "stampede" ? .7 : .8);
  if (follows) {
    aim.copy(mark).setY(0);
    // His hand goes to where they will be when it gets there, if they go on as they do.
    if (move === "grab" && !Cyclops.blind[c]) aim.add(lean.set(Runner.velocity.x[prey], 0, Runner.velocity.y[prey]).multiplyScalar(cyclopsGrab.lead * min(cyclopsGrab.most, windup + .6 * strike - age)));
    turn(delta(yaw, bearing(at, aim)), move === "sweep" ? .9 : move === "grab" ? cyclopsGrab.turn : 1.7, dt);
  }
  if (passes(windup, dt)) {
    Cyclops.from.at(c).copy(at);
    Cyclops.launchYaw[c] = Facing.yaw[c];
    fx.cyclopsVoice("effort", mouth());
    if (move !== "stampede" && move !== "jump") fx.cyclopsWhoosh(move === "sweep" ? "trunk" : move === "grab" ? "hand" : "fists", handAt(Cyclops.arm[c], palm));
  }
  if (age >= windup + strike + recover) { rest(); return; }
  switch (move) {
    case "grab":
      // A step goes into the reach.
      if (u > 0 && u <= 1) { stepInto(cyclopsGrab.step, 2.2, dt / strike); grasp(u); }
      return;
    case "fists":
      if (u > 0 && u <= 1) stepInto(1.2, 2.7, dt / strike);
      if (passes(windup + strike, dt)) {
        const down = fistsAt(aim);
        fx.cyclopsImpact("fists", down, cyclopsReach.ring);
        crush(down, cyclopsReach.underFists, harm.fists, crushed);
        shakeGround(down);
      }
      return;
    case "sweep": if (u > 0 && u <= 1) sweep(u, u - dt / strike); return;
    case "jump": leap(mark, age - windup, dt); return;
    case "stampede": stampede(u, dt); return;
  }
}
// Close in on the aim, up to `most` metres and no nearer than `near`.
function stepInto(most: number, near: number, share: number) {
  const from = Cyclops.from.at(c), aim = Cyclops.aim.at(c), yaw = Facing.yaw[c], way = clamp(flat(from, aim) - near, 0, most) * share;
  go(sin(yaw) * way, cos(yaw) * way);
}
// Somebody who can be hurt here and now. A leap gets them out of the way.
const open = (f: Entity) => isStanding(f) && healthOf(f) > 0 && !Held.has(f) && !Cyclops.struck.has(c, f);
const dodging = (f: Entity) => now < Runner.invincibleUntil[f];

// ---- Grab and throw
export function handAt(i: number, out: Vector3) {
  return parts.hands[i].localToWorld(out.set(sideOf(i) * cyclopsPalm[0], cyclopsPalm[1], cyclopsPalm[2]));
}
function grasp(u: number) {
  if (u < .22 || heldBy()) return;
  const at = Position.at(c), yaw = Facing.yaw[c];
  handAt(Cyclops.arm[c], palm);
  for (const f of living.standing) {
    const to = Position.at(f), distance = flat(at, to);
    // The palm runs along the grass, so a leap doesn't clear it.
    if (!open(f) || (dodging(f) && !Leaping.has(f)) || Knocked.has(f) || to.y > 1.9 || distance > cyclopsReach.grab + bodyRadius) continue;
    if (abs(delta(yaw, bearing(at, to))) > .95 || flat(palm, to) > cyclopsGrab.hand) continue;
    seize(f);
    return;
  }
}

// ---- The rush
// He calls out, drops his shoulder and opens one hand out to the side. Then he
// runs them down, and scoops them up as he goes by.
const lungeEnds = () => Cyclops.lungeAt[c] + cyclopsRush.lunge;
function rush(prey: Entity, dt: number) {
  const { windup, strike, recover } = cyclopsTempo.rush, { speed, late, ahead: lead, turn: nimble, turnAtSpeed, lungeFrom, lunge, giveUp, commit } = cyclopsRush;
  const age = Cyclops.age[c], at = Position.at(c), aim = Cyclops.aim.at(c), mark = markOf(prey), lungedAt = Cyclops.lungeAt[c];
  if (!lungedAt) {
    // He runs for where they will be, if they go on as they have been going.
    const going = Cyclops.from.at(c), velocity = Runner.velocity.at(prey);
    going.lerp(lean.set(velocity.x, 0, velocity.y), 1 - exp(-dt / late));
    aim.copy(mark).addScaledVector(going, lead);
    const pace = Cyclops.pace[c];
    if (age < windup || flat(at, mark) > commit) turn(delta(Facing.yaw[c], bearing(at, aim)), lerp(nimble, turnAtSpeed, smooth(pace, .3 * speed, speed)), dt);
    if (age < windup) return;
    if (passes(windup, dt)) fx.cyclopsVoice("effort", mouth());
    Cyclops.pace[c] += (speed - pace) * (1 - exp(-6 * dt));
    if (!charge(Cyclops.pace[c] * dt, 0)) return;
    const distance = flat(at, mark), spent = age >= windup + strike, off = abs(delta(Facing.yaw[c], bearing(at, mark)));
    if (spent && distance > giveUp) {
      // Out of breath. He walks it off.
      const pace = Cyclops.pace[c];
      rest(.2);
      Cyclops.pace[c] = pace;
      return;
    }
    // He also grabs at whoever he is about to run past.
    if (!spent && distance > lungeFrom && !(off > 1.1 && distance < 6)) return;
    Cyclops.lungeAt[c] = age;
    fx.cyclopsWhoosh("hand", handAt(Cyclops.arm[c], palm));
    return;
  }
  const u = (age - lungedAt) / lunge;
  if (u <= 1) {
    if (charge(Cyclops.pace[c] * dt, 0)) scoop(u);
    return;
  }
  // Nothing. All of that weight carries him past them.
  if (passes(lungeEnds(), dt)) fx.cyclopsImpact("skid", at, 1.5);
  Cyclops.pace[c] *= exp(-3.4 * dt);
  if (!charge(Cyclops.pace[c] * dt, 5)) return;
  if (age >= lungeEnds() + recover) rest(.4);
}
// The whole arm comes round with it. There is much room for it on the side of
// the open hand, and little on the other.
function scoop(u: number) {
  if (u < .12 || heldBy()) return;
  const at = Position.at(c), yaw = Facing.yaw[c], side = sideOf(Cyclops.arm[c]);
  handAt(Cyclops.arm[c], palm);
  for (const f of living.standing) {
    const to = Position.at(f), dx = to.x - at.x, dz = to.z - at.z;
    if (!open(f) || (dodging(f) && !Leaping.has(f)) || Knocked.has(f) || to.y > 1.9) continue;
    const across = (dx * cos(yaw) - dz * sin(yaw)) * side, ahead = dx * sin(yaw) + dz * cos(yaw);
    if (across < -cyclopsRush.inside || across > cyclopsRush.outside || ahead < .2 || flat(palm, to) > cyclopsRush.hand) continue;
    seize(f);
    return;
  }
}
// Straight on, whatever is in the way. Says whether he is still on his feet: an
// oak stops him, if he meets it with more than `least` metres per second.
function charge(way: number, least: number) {
  const at = Position.at(c), yaw = Facing.yaw[c], dx = sin(yaw) * way, dz = cos(yaw) * way;
  if (Cyclops.pace[c] < least) { go(dx, dz); return true; }
  const oak = wood.firstImpact(at, dx, dz, bodyWidth);
  if (!oak) { at.x += dx; at.z += dz; return true; }
  at.x += dx * oak.fraction;
  at.z += dz * oak.fraction;
  wood.bump(oak, oak.normal, 14);
  Cyclops.aim.at(c).copy(at);
  Cyclops.pace[c] = 0;
  enter("stunned");
  fx.cyclopsImpact("oak", spot.set(at.x + sin(yaw) * .9, 1.6, at.z + cos(yaw) * .9), 2);
  fx.cyclopsVoice("stunned", mouth());
  return false;
}
export function seize(f: Entity) {
  Held.add(f, { readyAt: now + .2 });
  Leaping.remove(f);
  Runner.velocity.at(f).set(0, 0);
  enter("hold");
  fx.cyclopsCaught(f, handAt(Cyclops.arm[c], palm));
  fx.shake(f, .5);
}
function hold(dt: number) {
  const f = heldBy();
  if (!f) { rest(); return; }
  // He may have caught them at a run.
  const yaw = Facing.yaw[c], pace = Cyclops.pace[c] *= exp(-5 * dt);
  go(sin(yaw) * pace * dt, cos(yaw) * pace * dt);
  if (!isStanding(f) || Knocked.has(f)) { Held.remove(f); rest(); return; }
  if (passes(.75, dt)) fx.cyclopsVoice("breath", mouth());
  // There is no room to swing in there. Every press is a jab at his fingers.
  if (now >= Held.readyAt[f] && inputOf(seatOf(f)).acts.some(({ k }) => k === "strike")) {
    Held.readyAt[f] = now + .24;
    Held.strokes[f]++;
    fx.cyclopsPried(f, handAt(Cyclops.arm[c], palm), Held.strokes[f]);
    Cyclops.wince[c] = 1;
    if (Held.strokes[f] >= strokesToBreak) {
      letGo(f, harm.breakFree);
      enter("recoil");
      fx.cyclopsVoice("hurt", mouth());
      return;
    }
  }
  if (Cyclops.age[c] < holdSeconds) return;
  enter("throw");
  // Out over open ground, away from the nearest trunks if he can.
  let best = -Infinity;
  for (let i = -3; i <= 3; i++) {
    const yaw = Facing.yaw[c] + i * .32;
    let clear = -.15 * abs(i) + .3 * roll(c);
    for (const far of [3, 5, 7, 9]) if (wood.open(Position.x[c] + sin(yaw) * far, Position.z[c] + cos(yaw) * far, .6)) clear += 1;
    if (clear > best) { best = clear; Cyclops.launchYaw[c] = yaw; }
  }
}
function hurl() {
  const f = heldBy();
  if (!f) return;
  const yaw = Cyclops.launchYaw[c];
  Held.remove(f);
  Runner.invincibleUntil[f] = min(Runner.invincibleUntil[f], now);
  strikeHero(f, c, harm.grab * Cyclops.strength[c], face(), yaw - PI, { strength: 1.4, direction: toward.set(sin(yaw), cos(yaw)), weight: thrown });
  fx.cyclopsThrew(f, Position.at(f));
  fx.cyclopsVoice("effort", mouth());
}
// They drop out of his fist. He can be made to let go at any point of a tick,
// also after the hits on the fighters have been dealt with, so the fall itself
// must not be one of those.
function letGo(f: Entity, damage = 0) {
  Held.remove(f);
  const yaw = Facing.yaw[c] + .35 * sideOf(Cyclops.arm[c]), from = handAt(Cyclops.arm[c], palm);
  Runner.invincibleUntil[f] = min(Runner.invincibleUntil[f], now);
  if (damage) strikeHero(f, c, damage, from, yaw - PI, { strength: .8, direction: toward.set(sin(yaw), cos(yaw)), staggers: false });
  letFall(f, from, yaw - PI, .8, toward.set(sin(yaw), cos(yaw)), dropped);
}
const grip = new Vector3();
// Whoever he holds hangs from his fist, and faces him.
function carry(dt: number) {
  const f = heldBy();
  if (!f) return;
  handAt(Cyclops.arm[c], grip);
  Position.at(f).set(grip.x, max(0, grip.y - 1.12), grip.z);
  Runner.velocity.at(f).set(0, 0);
  const eye = face(), yaw = atan2(-(eye.x - grip.x), -(eye.z - grip.z));
  setYaw(f, Facing.yaw[f] + delta(Facing.yaw[f], yaw) * (1 - exp(-9 * dt)));
}

// ---- Fists, feet and the ring they send out
const fistsAt = (aim: Vector3) => {
  const at = Position.at(c), yaw = Facing.yaw[c], far = clamp(flat(at, aim), 2.1, 3.3);
  return spot.set(at.x + sin(yaw) * far, 0, at.z + cos(yaw) * far);
};
function crush(center: Vector3, radius: number, damage: number, weight: StaggerImpact) {
  for (const f of living.standing) {
    const at = Position.at(f), distance = flat(at, center);
    if (!open(f) || dodging(f) || distance > radius + bodyRadius || at.y > 2.2) continue;
    Cyclops.struck.add(c, f);
    toward.set(at.x - center.x, at.z - center.z);
    if (toward.lengthSq() < .01) toward.set(sin(Facing.yaw[c]), cos(Facing.yaw[c]));
    strikeHero(f, c, damage * Cyclops.strength[c], center, 0, { strength: 1.25, direction: toward.normalize(), weight });
  }
}
function shakeGround(center: Vector3) {
  Tremor.ensure(c);
  Tremor.add(c, { center: lean.copy(center).setY(groundY + .052), radius: cyclopsReach.ring, strike: nextStrike(), struck: Cyclops.struck.list(c) });
  for (const f of everyFighter()) fx.shake(f, .85 * (1 - smooth(flat(Position.at(f), center), 5, 26)));
}
function runTremor(dt: number) {
  if (!Tremor.has(c)) return;
  Tremor.age[c] += dt;
  const { t, progress } = wavePace(Tremor.age[c], Tremor.radius[c]), before = Tremor.front[c], front = Tremor.front[c] = progress * Tremor.radius[c];
  const center = Tremor.center.at(c);
  for (const f of living.standing) {
    const at = Position.at(f), distance = flat(at, center);
    if (Tremor.struck.has(c, f) || distance > front + .2 || distance < before - .5 || at.y > .3 || dodging(f) || Knocked.has(f) || Held.has(f)) continue;
    Tremor.struck.add(c, f);
    strikeHero(f, c, harm.ring * Cyclops.strength[c], center, 0, { strength: .8, weight: bossStagger });
  }
  if (t >= 1) Tremor.remove(c);
}
function leap(mark: Vector3, flown: number, dt: number) {
  const { strike } = cyclopsTempo.jump, at = Position.at(c), from = Cyclops.from.at(c), aim = Cyclops.aim.at(c);
  if (flown < 0) return;
  if (Cyclops.leapsAt[c] && flown < dt) {
    // The first time, he only means to be seen.
    aim.copy(mark).setY(0);
    aim.add(lean.copy(from).sub(aim).clampLength(0, arrivalGap));
    wood.slide(aim, bodyWidth);
  } else if (!Cyclops.leapsAt[c] && flown < jumpLock) {
    // The shadow slides after them until he starts to fall.
    lead.copy(mark).setY(0).sub(from).clampLength(0, 14).add(from);
    aim.lerp(lead, 1 - exp(-4.5 * dt));
    wood.slide(aim, bodyWidth);
  }
  if (flown < strike) {
    const u = flown / strike, travel = smooth(u, 0, .92);
    at.set(lerp(from.x, aim.x, travel), jumpHeight * 4 * u * (1 - u), lerp(from.z, aim.z, travel));
    if (flat(from, aim) > .5) turn(delta(Facing.yaw[c], bearing(from, aim)), 4, dt);
    return;
  }
  at.y = 0;
  if (!passes(cyclopsTempo.jump.windup + strike, dt)) return;
  at.set(aim.x, 0, aim.z);
  fx.cyclopsImpact("landing", at, cyclopsReach.ring);
  if (Cyclops.spoiled[c]) { reel(); return; }
  if (Cyclops.leapsAt[c]) { enter("rise"); return; }
  crush(at, cyclopsReach.underfoot, harm.jump, crushed);
  shakeGround(at);
}

// ---- The trunk, and the blind rush
// The bearing of his trunk from straight ahead, from one side round to the other.
const sweepAt = (u: number) => sideOf(Cyclops.arm[c]) * cyclopsReach.sweepArc * (1 - 2 * smooth(u, 0, 1));
function sweep(u: number, before: number) {
  const at = Position.at(c), yaw = Facing.yaw[c], from = sweepAt(max(0, before)), to = sweepAt(u), way = Math.sign(to - from);
  for (const f of living.standing) {
    const p = Position.at(f), off = delta(yaw, bearing(at, p)), distance = flat(at, p);
    // It passes at the height of a knee.
    if (!open(f) || dodging(f) || p.y > .55 || distance > cyclopsReach.sweep + bodyRadius) continue;
    if (off < min(from, to) - .08 || off > max(from, to) + .08) continue;
    Cyclops.struck.add(c, f);
    const push = bearing(at, p) + way * .95;
    strikeHero(f, c, harm.sweep * Cyclops.strength[c], at, 0, { strength: 1.1, direction: toward.set(sin(push), cos(push)), weight: stompStagger });
  }
}
function stampede(u: number, dt: number) {
  if (u <= 0) return;
  const at = Position.at(c), yaw = Facing.yaw[c], { windup, strike } = cyclopsTempo.stampede;
  if (u <= 1) {
    if (!charge(stampedeSpeed * smooth(u, 0, .18) * dt, 0)) return;
    for (const f of living.standing) {
      const p = Position.at(f);
      if (!open(f) || dodging(f) || p.y > 2 || flat(p, at) > 1.5 + bodyRadius) continue;
      Cyclops.struck.add(c, f);
      const off = delta(yaw, bearing(at, p)), push = yaw + clamp(off, -.7, .7);
      strikeHero(f, c, harm.stampede * Cyclops.strength[c], at, 0, { strength: 1.3, direction: toward.set(sin(push), cos(push)), weight: heavyAttacks.charge });
    }
  } else {
    const slide = stampedeSpeed * exp(-5.5 * (u - 1) * strike) * dt;
    go(sin(yaw) * slide, cos(yaw) * slide);
  }
  if (passes(windup + strike, dt)) fx.cyclopsImpact("skid", at, 1.5);
}

// ---- His feet
const homeOf = (i: number, out: Vector3, wide = .64) => {
  const yaw = Facing.yaw[c], side = sideOf(i) * wide;
  return out.set(Position.x[c] + cos(yaw) * side, 0, Position.z[c] - sin(yaw) * side);
};
const foot = (i: number) => c * 2 + i;
function plantFoot(i: number) {
  const { feet } = Cyclops;
  homeOf(i, feet.at.at(foot(i)));
  feet.yaw[foot(i)] = Facing.yaw[c] + sideOf(i) * .14;
  feet.t[foot(i)] = 1;
}
const home = new Vector3();
function stepFeet(dt: number, hauled?: Vector2) {
  const { feet, step } = Cyclops, state = stateOf();
  if (airborne()) {
    for (const i of [0, 1]) {
      plantFoot(i);
      // Drawn up under him, and stretched out again to come down.
      const tuck = attacks("jump") ? .38 * sin(PI * clamp((Cyclops.age[c] - cyclopsTempo.jump.windup) / cyclopsTempo.jump.strike, 0, 1)) : 0;
      feet.at.at(foot(i)).y = Position.y[c] + tuck;
    }
    return;
  }
  const running = attacks("rush"), rushing = attacks("stampede") && Cyclops.age[c] > cyclopsTempo.stampede.windup || running && Cyclops.pace[c] > 3;
  const wide = state === "stunned" || state === "clutch" || state === "reel" || attacks("fists") || attacks("jump") ? .82 : .64;
  let lifted = false;
  for (const i of [0, 1]) {
    const k = foot(i);
    if (feet.t[k] >= 1) { feet.at.at(k).y = 0; continue; }
    lifted = true;
    feet.t[k] = min(1, feet.t[k] + dt / feet.span[k]);
    const t = feet.t[k];
    feet.at.at(k).lerpVectors(feet.from.at(k), feet.to.at(k), smooth(t, 0, 1)).y = (rushing ? .34 : .27) * sin(PI * t);
    feet.yaw[k] = feet.fromYaw[k] + delta(feet.fromYaw[k], feet.toYaw[k]) * smooth(t, 0, 1);
    if (t < 1) continue;
    feet.at.at(k).y = 0;
    if (cyclopsLives()) fx.cyclopsStep(feet.at.at(k), feet.yaw[k], rushing ? 1.4 : 1);
  }
  if (lifted && !rushing) return;
  // The foot that is furthest from where it belongs goes next.
  let next = -1, worst = rushing ? .5 : .20;
  for (const i of [0, 1]) {
    const k = foot(i);
    if (feet.t[k] < 1) continue;
    const drift = flat(homeOf(i, home, wide), feet.at.at(k)) + .45 * abs(delta(feet.yaw[k], Facing.yaw[c] + sideOf(i) * .14)) + (i === step[c] ? 0 : .06);
    if (drift > worst) { worst = drift; next = i; }
  }
  if (next < 0 || (rushing && lifted && feet.t[foot(1 - next)] < .5)) return;
  const k = foot(next), span = rushing ? .24 : lerp(.52, hauled ? .32 : .40, smooth(Cyclops.pace[c], 1, 3.4)), yaw = Facing.yaw[c];
  const speed = running || state === "roam" || state === "hold" ? Cyclops.pace[c] : rushing ? stampedeSpeed : 0;
  feet.from.at(k).copy(feet.at.at(k));
  feet.fromYaw[k] = feet.yaw[k];
  homeOf(next, home, wide);
  home.x += (hauled ? hauled.x : sin(yaw) * speed) * span * 1.45;
  home.z += (hauled ? hauled.y : cos(yaw) * speed) * span * 1.45;
  feet.to.at(k).copy(home);
  feet.toYaw[k] = yaw + sideOf(next) * .14;
  feet.t[k] = 0;
  feet.span[k] = span;
  step[c] = 1 - next;
}

// ---- How he holds himself
const wanted = new Posture();
// How fast each part of him takes up a new posture.
let quick = 4;
const local = new Vector3();
const toLocal = (p: Vector3) => {
  const yaw = Facing.yaw[c], x = p.x - Position.x[c], z = p.z - Position.z[c];
  return local.set(x * cos(yaw) - z * sin(yaw), p.y, x * sin(yaw) + z * cos(yaw));
};
type Place = readonly [number, number, number];
const between = (a: Place, b: Place, t: number): Place => [lerp(a[0], b[0], t), lerp(a[1], b[1], t), lerp(a[2], b[2], t)];
// Two hands on the ground, or on his face.
const hands = (wrist: Place, fingers: Place, palm: Place) => { for (const i of [0, 1]) wanted.hand(i, wrist, fingers, palm); };

function choosePosture() {
  const p = wanted.stand(), state = stateOf(), age = Cyclops.age[c], time = Cyclops.time[c], arm = Cyclops.arm[c], side = sideOf(arm);
  const wince = Cyclops.wince[c], blind = Cyclops.blind[c] === 1;
  quick = 4;
  p.set({ crouch: .10, lid: blind ? .10 : .74 - .6 * wince, ears: blind ? .9 : .12 + .1 * sin(time * .7), nod: -.10 * wince, cock: blind ? .22 * sin(time * 1.3) : 0 });
  // A slow blink.
  if (!blind && (time % 4.7) < .16) p.set({ lid: 0 });
  switch (state) {
    case "crouch": {
      // Feeling through the grass, half asleep.
      hands([.98, 1.20, 1.15], [-.25, -.70, .66], [-.2, -.66, -.72]);
      const stir = smooth(age, 1.5, 2.2);
      p.set({ crouch: .98, lean: .82 - .1 * stir, nod: .30 - .35 * stir, lid: lerp(.16, 1, stir), ears: lerp(-.2, .8, stir), lift: .02, curl: -.02, tip: .5 - .9 * sin(time * 1.6),
        sweep: .13 * sin(time * 1.1), look: .16 * sin(time * .6), tail: .5 });
      break;
    }
    case "rise": {
      const up = smooth(age, 0, .9), cry = smooth(age, .7, 1) * (1 - smooth(age, 1.55, 1.9));
      hands(between([.98, 1.20, 1.15], [1.75, 2.15, .5], up), [-.05, -1, .2], atRest);
      p.set({ crouch: lerp(.98, .06, up), lean: lerp(.72, -.10, up) - .14 * cry, nod: lerp(0, -.42, cry), lid: 1.05, ears: 1, jaw: .25 * up + .5 * cry,
        lift: .1 + 1.75 * cry, curl: .02 + .10 * cry, tip: .9 - .4 * cry, grip0: .1, grip1: .1 });
      quick = 5;
      break;
    }
    case "roam": {
      const mark = blind ? Cyclops.heard.at(c) : lead.copy(Position.at(BossStory.prey[arena] || living.fighters.first)), look = toLocal(mark);
      const pace = smooth(Cyclops.pace[c], .2, 2.4), { feet } = Cyclops;
      // His arms swing against his feet, and his weight goes over whichever is down.
      const stride = (feet.t[foot(0)] < 1 ? sin(PI * feet.t[foot(0)]) : 0) - (feet.t[foot(1)] < 1 ? sin(PI * feet.t[foot(1)]) : 0);
      for (const i of [0, 1]) p.hand(i, [1.50, 1.74 + .10 * pace, .26 - sideOf(i) * stride * .50], [-.10, -1, .14], atRest);
      p.set({ look: blind ? .7 * sin(time * 1.05) : clamp(atan2(look.x, look.z), -1, 1), lean: .10 + .10 * pace, aside: -.11 * stride, tilt: -.045 * stride, twist: .07 * stride,
        nod: .06 + .16 * (1 - smooth(hypot(look.x, look.z), 3, 9)), crouch: .10 + .05 * pace - .03 * abs(stride) });
      if (blind) p.set({ lift: .75 + .25 * sin(time * 1.9), curl: .02, sweep: .10 * sin(time * 1.4), swing: .5 * sin(time * 1.05) });
      break;
    }
    case "attack": attackPosture(p); break;
    case "hold": {
      // Up to the eye, to see what he has caught.
      const near = smooth(age, 0, .5), shake = age > .9 ? .05 * sin(age * 21) : 0;
      p.hand(arm, [.42 + shake, lerp(1.5, 4.02, near), lerp(2.4, 1.62, near)], [-.55, .12, .82], [-.80, .05, -.60]);
      p.hand(1 - arm, [1.45, 1.75, .55], [-.04, -1, .2], atRest);
      p.set({ crouch: .22 * (1 - near) + .08, lean: .45 * (1 - near) + .10, twist: -.12 * side, lid: 1.12 - .5 * wince, ears: .55, cock: -.22 * side * smooth(age, .4, .9),
        look: .10 * side, nod: .10, lift: .55, curl: .16, tip: 1.4, swing: -.30 * side, [arm ? "grip1" : "grip0"]: .74 });
      quick = 8;
      break;
    }
    case "throw": {
      const back = smooth(age, 0, .2) * (1 - smooth(age, .22, throwAt)), out = smooth(age, .22, throwAt + .04), off = delta(Facing.yaw[c], Cyclops.launchYaw[c]) * side;
      p.hand(arm, out > 0 ? between([1.55, 4.2, -.35], [.35 + off, 3.7, 2.15], out) : [1.55, 4.25, -.35], [0, .55 - .5 * out, .84], [-.25, -.2 - .75 * out, .95 - .75 * out]);
      p.hand(1 - arm, [1.6, 2.2, lerp(.9, -.4, out)], [0, -1, .3], atRest);
      p.set({ twist: side * (.75 * back - .62 * out), lean: -.16 * back + .42 * out, crouch: .16 + .1 * out, lid: 1, jaw: .5 * out, ears: .8, lift: .7, curl: .1,
        [arm ? "grip1" : "grip0"]: age < throwAt ? .72 : .06 });
      quick = 17;
      break;
    }
    case "recoil": {
      // The hand that was cut is held against his chest.
      const back = 1 - smooth(age, .9, 1.3);
      p.hand(arm, [.45, 3.2, 1.15], [-.8, .4, .2], [0, .1, -1]);
      p.set({ lean: -.22 * back, crouch: .18, nod: .3 * back, jaw: .55 * back, lid: .5, ears: -.2, twist: .25 * side, lift: .9 * back, curl: .22 });
      quick = 8;
      break;
    }
    case "clutch": {
      // Both hands over it.
      const wild = sin(time * 6.1), out = smooth(age, clutchSeconds - .5, clutchSeconds);
      for (const i of [0, 1]) p.hand(i, [.62 - .08 * out, 4.05 - out * 1.6 + .10 * wild * sideOf(i), 1.42], [-.32, .94, -.10], [-.12, .05, -1]);
      p.set({ twist: .30 * sin(time * 2.7), lean: .30 + .16 * sin(time * 1.9), crouch: .35 + .10 * sin(time * 2.3), nod: .28, lid: 0, jaw: .75, ears: .3 + .5 * wild,
        lift: 1.0 + .4 * sin(time * 3.7), curl: .18, sweep: .12 * sin(time * 4.3), tilt: .12 * sin(time * 2.1), grip0: .28, grip1: .28 });
      quick = 9;
      break;
    }
    case "stunned": {
      const up = smooth(age, 2.3, 3), jolt = 1 - smooth(age, 0, .35);
      hands(between([1.02, .52, 1.72], [1.5, 1.7, .6], up), [-.1, -.12, 1], [0, -1, -.1]);
      p.set({ crouch: lerp(1.05, .2, up), lean: lerp(1.28, .2, up) - .5 * jolt, nod: .42 * (1 - up), cock: .28 * sin(time * 2.1), look: .22 * sin(time * 1.6), lid: .05, jaw: .4,
        ears: -.3, lift: .05, curl: 0, tip: .2, grip0: .05, grip1: .05 });
      quick = 7;
      break;
    }
    case "reel": {
      // Thrown off his balance. His arms fly out to catch it.
      const back = 1 - smooth(age, .62, reelSeconds), { x, z } = Cyclops.driven.at(c), yaw = Facing.yaw[c], wild = sin(age * 9) * back;
      const way = hypot(x, z) || 1, ahead = (x * sin(yaw) + z * cos(yaw)) / way, across = (x * cos(yaw) - z * sin(yaw)) / way;
      for (const i of [0, 1]) p.hand(i, between([1.5, 1.74, .26], [1.95, 2.75 + .45 * wild * sideOf(i) + .5 * across * sideOf(i), .75], back), between([-.1, -1, .14], [.45, -.55, .55], back), [-.75, -.55, .1]);
      p.set({ crouch: .10 + .42 * back, lean: .10 + .42 * ahead * back, tilt: -.26 * across * back, twist: .20 * across * back, aside: .16 * across * back, nod: (.34 - .5 * max(0, -ahead)) * back, cock: -.18 * across * back,
        jaw: .55 * back, lid: blind ? .08 : lerp(.74, .28, back), ears: .9 * back, lift: .95 * back, curl: .08, sweep: .10 * wild, tail: .32 + .5 * back, grip0: .05, grip1: .05 });
      quick = 10;
      break;
    }
    case "dying": {
      // On his knees, and then on his face. What is left of him sinks.
      const knees = smooth(age, 0, .75), flatOut = smooth(age, .65, cyclopsFallSeconds), sunk = smooth(age, 1.9, 3.7);
      hands(between([1.0, 2.6, .9], [1.25, .16, 1.9], flatOut), [-.1, -.1, 1], [0, -1, -.05]);
      p.set({ crouch: lerp(.1, 1.02, knees) + .33 * flatOut + .16 * sunk, lean: lerp(.05, .45, knees) + 1.06 * flatOut, nod: .35 * knees * (1 - flatOut) - .42 * flatOut, lid: .22, jaw: .35 * (1 - sunk),
        ears: -.35, lift: .9 * flatOut, curl: .02, tip: 0, tail: .9, cock: .10 * flatOut, grip0: .2, grip1: .2 });
      quick = 9;
      break;
    }
  }
}
function attackPosture(p: Posture) {
  const move = moveOf(), { windup, strike, recover } = cyclopsTempo[move], age = Cyclops.age[c], arm = Cyclops.arm[c], side = sideOf(arm);
  // A rush ends as any other grab does, only later.
  const lunges = move === "rush" && Cyclops.lungeAt[c] > 0, begins = lunges ? Cyclops.lungeAt[c] : windup, long = lunges ? cyclopsRush.lunge : strike;
  const w = clamp(age / windup, 0, 1), u = clamp((age - begins) / long, 0, 1), r = clamp((age - begins - long) / recover, 0, 1), hits = age >= begins;
  const aim = toLocal(Cyclops.aim.at(c)), gripName: Measure = arm ? "grip1" : "grip0";
  p.set({ lid: Cyclops.blind[c] ? .08 : 1 - .5 * Cyclops.wince[c], ears: .7 });
  quick = hits ? 20 : 6;
  if (hits && r > 0) quick = 6;
  switch (lunges ? "grab" : move) {
    case "grab": {
      const far = clamp(hypot(aim.x, aim.z), 1.9, 4), x = clamp(aim.x * side, -.9, 1.4), z = Math.sqrt(max(.5, far * far - x * x));
      if (!hits) {
        // Out wide and low, open, and never behind him.
        p.hand(arm, [2.0, 1.45 - .35 * w, .70 - .15 * w], [.25, -.80, .45], [-.62, .05, .78]);
        p.hand(1 - arm, [1.55, 2.25, .95], [-.2, -.35, .9], [-.55, -.8, .1]);
        p.set({ twist: side * .72 * w, lean: .34 * w, crouch: .1 + .34 * w, look: -.45 * side * w, lift: .85 * w, curl: .02, tip: .3, [gripName]: .02 });
      } else {
        // Out low from the side, along the grass, and up.
        const back = smooth(r, .72, 1), low = lerp(.62, 1.7, back);
        p.hand(arm, between([1.9, .55, .7], [x + .12, low, lerp(z - .55, .7, back)], smooth(u, 0, .85)), between([.55, -.1, .8], [-.25, -.04, 1], u), [-.35, .85 - .5 * back, .15]);
        // The other hand is ready at his knee as he stoops.
        p.hand(1 - arm, between([1.30, 1.45, 1.20], [1.55, 1.9, .45], back), between([-.15, -.75, .60], [-.05, -1, .1], back), [-.60, -.45, -.35]);
        p.set({ twist: side * lerp(.5, -.42 * (1 - back), u), lean: lerp(1.02, .2, back), crouch: lerp(.68, .14, back), nod: .16, look: .2 * side * (1 - back), lift: .4, curl: .02,
          [gripName]: lerp(.05, .62, smooth(u, .7, 1)) });
      }
      break;
    }
    case "rush": {
      // The open hand is out wide and low all the way, so that they can see
      // which side to stay clear of. The other arm pumps as he runs.
      const run = smooth(Cyclops.pace[c], 1, 7), beat = sin(age * 12), paw = sin(age * 10) * (1 - run);
      p.hand(arm, between([2.05, 1.40 - .35 * w, .45], [2.0, 1.25, .75 + .12 * beat], run), [.30, -.62, .62], [-.62, .05, .78]);
      p.hand(1 - arm, between([1.45, 1.75, .95 + .2 * paw], [1.15, 2.15, .95 + .75 * beat], run), between([-.1, -.8, .5], [-.1, -.1, 1], run), [-.75, -.5, -.1]);
      p.set({ twist: side * lerp(.55 * w, .34, run) - .10 * beat * run, lean: lerp(.50 * w, .60, run), crouch: lerp(.1 + .42 * w, .34 + .05 * abs(beat), run), look: -.40 * side * w * (1 - .4 * run), nod: -.12,
        aside: .10 * side * w * (1 - run) + .05 * beat * run, tilt: .05 * beat * run, ears: 1, jaw: lerp(.6 * w, .5, run), lift: lerp(1.2 * w, .85, run), curl: .04, tail: .5 + .5 * run, [gripName]: .02 });
      quick = run ? 11 : 9;
      break;
    }
    case "fists": {
      const far = clamp(hypot(aim.x, aim.z), 2.1, 3.3), back = smooth(r, .66, 1);
      if (!hits) {
        const up = smooth(w, .05, .7);
        for (const i of [0, 1]) p.hand(i, between([1.35, 2.5, 1.35 + .2 * sin(PI * up)], [.52, 5.85, .62], up), between([-.4, .2, .9], [-.42, .88, -.22], up), [-1, 0, -.1]);
        p.set({ lean: lerp(.1, -.30, up), crouch: .12 + .1 * w, nod: .30 * up, jaw: .35 * up, lift: .5 * up, curl: .20, grip0: 1, grip1: 1 });
        quick = 7;
      } else {
        const fall = smooth(u, 0, 1);
        for (const i of [0, 1]) p.hand(i, back ? between([.27, .44, far - .62], [1.3, 1.8, .9], back) : between([.50, 5.4, 1.5], [.27, .44, far - .62], fall),
          between([-.2, .6, .8], [-.10, -.22, .97], fall), [-1, 0, 0]);
        p.set({ lean: lerp(-.1, lerp(1.30, .2, back), fall), crouch: lerp(.2, lerp(.92, .15, back), fall), nod: .34 * (1 - back), jaw: .4 * (1 - r), lift: .15, curl: 0,
          grip0: 1 - .7 * back, grip1: 1 - .7 * back });
        if (!r) quick = 24;
      }
      break;
    }
    case "jump":
      if (!hits) {
        // He drops into a squat, then winds himself down further and further,
        // with his arms drawn back, until all of him shakes with it.
        const squat = smooth(w, 0, .35), coil = smooth(w, .3, .95), shake = coil * coil * sin(age * 46);
        hands(between([1.45, 1.35, .15], [1.52, 1.05, -.95], coil), between([0, -1, 0], [.08, -.72, -.70], coil), atRest);
        p.set({ crouch: .1 + .55 * squat + .33 * coil + .014 * shake, lean: .34 * squat + .36 * coil, nod: -.30 - .10 * coil, aside: .012 * shake, tilt: .010 * shake,
          ears: .7 - .9 * coil, jaw: .30 * coil, lift: .3 - .2 * coil, curl: .10 * coil, tail: .7 + .4 * coil, grip0: .75 * coil, grip1: .75 * coil });
        quick = 9;
      } else if (u < 1) {
        const falls = smooth(u, .5, .9);
        hands(between([1.75, 5.0, .35], [1.95, 4.4, .75], falls), [.2, .9, .2], [-.3, .1, .95]);
        p.set({ crouch: lerp(-.02, .20, falls), lean: lerp(-.12, .20, falls), nod: .42 * falls, jaw: .6, ears: 1, lift: lerp(.2, 1.5, falls), curl: .05, tail: lerp(.1, 1.2, falls), grip0: .05, grip1: .05 });
        quick = 14;
      } else {
        // Winded, on his hands, with his eye in reach.
        const back = smooth(r, .70, 1);
        hands(between([.95, .50, 1.72], [1.5, 1.7, .6], back), [-.1, -.12, 1], [0, -1, -.1]);
        p.set({ crouch: lerp(1.05, .15, back), lean: lerp(1.30, .15, back), nod: .46 * (1 - back), jaw: .45 * (1 - back), ears: .1, lift: .10, curl: 0, tip: .3, lid: Cyclops.blind[c] ? .08 : .62, grip0: .05, grip1: .05 });
        quick = r < .15 ? 17 : 6;
      }
      break;
    case "sweep": {
      const at = hits ? sweepAt(u) * (1 - smooth(r, .35, 1)) : side * cyclopsReach.sweepArc * smooth(w, .1, .8), down = hits ? 1 - smooth(r, .4, 1) : smooth(w, .1, .8);
      // His arms hang from his shoulders as he stoops, and trail his turn.
      hands(between([1.6, 1.7, .2], [1.55, .92, 1.10], down), [.2, -.95, .2], atRest);
      p.set({ twist: .40 * at, look: .28 * at, swing: .32 * at, lean: .78 * down, crouch: .1 + .72 * down, nod: .22 * down, lift: .72 * down, curl: -.02 * down, tip: hits ? -.5 * (1 - r) : .8,
        stretch: 1 + .34 * down, sweep: hits && u < 1 ? .07 * side : 0, jaw: .25 });
      quick = hits ? 30 : 7;
      if (r > .3) quick = 7;
      break;
    }
    case "stampede":
      if (!hits) {
        const paw = sin(age * 9);
        hands([1.35, 1.5, .9 + .3 * paw], [0, -.7, .7], [-.80, -.45, -.35]);
        p.set({ lean: .62 * w, crouch: .1 + .38 * w, nod: .12, ears: 1, jaw: .3, lift: .2, cock: .12 * paw, aside: .08 * paw });
      } else {
        const run = sin(age * 13), over = smooth(r, 0, .3);
        for (const i of [0, 1]) p.hand(i, [1.05, 2.35, 1.95 + .3 * run * sideOf(i)], [-.1, .35, .93], [-.3, -.6, .7]);
        p.set({ lean: lerp(.66, -.14, over), crouch: lerp(.32, .45, over), nod: .1, ears: 1, jaw: .6, lift: .75, curl: .05, tilt: .06 * run, grip0: .15, grip1: .15 });
        quick = 11;
      }
      break;
  }
}
// An idle arm goes round with his back, and doesn't fold up on it.
const upright = new Vector3(0, 1, 0);
function carried(p: Posture, i: number) {
  const { wrist, fingers, palm } = p.hands[i], turn = p.get("twist");
  for (const part of [wrist, fingers, palm]) part.applyAxisAngle(upright, turn);
}
const measured = new Posture();
function settle(dt: number, haul?: Haul) {
  choosePosture();
  if (haul) haulPosture(wanted, haul);
  if (stateOf() === "attack" && moveOf() === "sweep") for (const i of [0, 1]) carried(wanted, i);
  if (stateOf() === "attack" && (moveOf() === "grab" || moveOf() === "rush") || stateOf() === "throw" || stateOf() === "hold") carried(wanted, 1 - Cyclops.arm[c]);
  const { value } = Cyclops, count = wanted.value.length, blend = 1 - exp(-quick * dt);
  for (let i = 0; i < count; i++) value[c * count + i] += (wanted.value[i] - value[c * count + i]) * blend;
  for (const i of [0, 1]) {
    const { wrist, fingers, palm } = wanted.hands[i], k = c * 2 + i;
    Cyclops.hands.wrist.at(k).lerp(wrist, blend);
    Cyclops.hands.fingers.at(k).lerp(fingers, blend).normalize();
    Cyclops.hands.palm.at(k).lerp(palm, blend).normalize();
  }
}
const steps = [0, 1].map(() => ({ at: new Vector3(), yaw: 0, pitch: 0 }));
function pose() {
  const { value, feet } = Cyclops, count = measured.value.length;
  for (let i = 0; i < count; i++) measured.value[i] = value[c * count + i];
  for (const i of [0, 1]) {
    const k = c * 2 + i;
    for (const part of ["wrist", "fingers", "palm"] as const) measured.hands[i][part].copy(Cyclops.hands[part].at(k));
    steps[i].at.copy(feet.at.at(k));
    steps[i].yaw = feet.yaw[k];
    const t = feet.t[k];
    steps[i].pitch = airborne() ? .55 : t < 1 ? .42 * sin(PI * t) * (1 - 1.4 * t) : 0;
  }
  bones.root.position.copy(Position.at(c));
  const effort = stateOf() === "attack" || stateOf() === "clutch" ? 1 : cyclopsLives() ? .25 : 0;
  rig.pose(Facing.yaw[c], measured, steps, Cyclops.time[c], effort, readJolts());
  placeJoints(bones);
}

// ---- How his body gives under a blow
const jolt = new Jolt();
const heightOf = { hips: 1.9, spine: 2.4, chest: 3.3, neck: 4.3, head: 4.9, trunk: 3.9 };
const givesBy = { hips: .13, spine: .22, chest: .27, neck: .34, head: .38, trunk: .10 };
const joltSeconds = (force: number) => .64 + .28 * force;
// Out, a little past where he was, and to rest. There is too much of him to go quickly.
function heavyPulse(age: number, seconds: number) {
  const t = age / seconds;
  return t <= 0 || t >= 1 ? 0 : ease(t, 0, .20) * (1 - ease(t, .22, .72)) - .14 * ease(t, .46, .74) * (1 - ease(t, .74, 1));
}
function settleJolts(dt: number) {
  const { jolts } = Cyclops, { room, count, age, force } = jolts;
  for (let k = count[c] - 1; k >= 0; k--) {
    const at = c * room + k;
    age[at] += dt;
    // It takes a moment to run through all of him.
    if (age[at] > joltSeconds(force[at]) + .25) drop(jolts, c, k);
  }
}
// Where every blow has him now. One runs through him from where it landed.
function readJolts() {
  const { room, count, age, force, joint, point, direction } = Cyclops.jolts;
  jolt.clear();
  if (!count[c]) return;
  const { turns, shift, arms, feet } = jolt;
  for (let at = c * room, end = at + count[c]; at < end; at++) {
    const p = point.at(at), d = direction.at(at), s = force[at], long = joltSeconds(s), struck = bones.joints[joint[at]];
    const pulse = (away: number) => s * heavyPulse(age[at] - .035 * away, long);
    for (const part of joltedParts) {
      const away = abs(p.y - heightOf[part]), give = pulse(away) * givesBy[part] / (1 + .42 * away);
      // He bends away from it, and turns if it caught him off his middle.
      turns[part].x += give * (d.z - .45 * d.y);
      turns[part].y += give * .8 * clamp(p.z * d.x - p.x * d.z, -1, 1);
      turns[part].z -= give * d.x;
    }
    const near = pulse(0), hips = pulse(abs(p.y - heightOf.hips));
    shift.x += .15 * hips * d.x;
    shift.z += .15 * hips * d.z;
    shift.y += .10 * hips * min(0, d.y);
    for (const i of [0, 1]) {
      const side = sideOf(i);
      if ([parts.thighs[i], parts.shins[i], parts.feet[i]].includes(struck)) {
        // The knee gives, and his weight drops onto that side.
        shift.y -= .24 * near;
        shift.x += .10 * near * side;
        turns.hips.z -= .16 * near * side;
        turns.chest.z += .12 * near * side;
        turns.head.x += .12 * near;
        feet[i].x += .34 * near * d.x;
        feet[i].z += .34 * near * d.z;
        feet[i].y += .13 * max(0, near);
      }
      const arm = [parts.upperArms[i], parts.forearms[i], parts.hands[i], parts.knuckles[i], parts.fingertips[i], parts.thumbs[i]].includes(struck);
      // An arm that was hit is flung aside, and its elbow folds. The others lag
      // behind his back a little.
      const flung = arm ? .55 * near : .12 * pulse(1);
      arms[i].x += flung * d.x * side + (arm ? .18 * max(0, near) : 0);
      arms[i].z += flung * d.z;
      arms[i].y += (arm ? .42 : .10) * max(0, near);
    }
    if (parts.trunk.includes(struck)) {
      turns.trunk.x -= .22 * near * d.z;
      turns.trunk.z += .22 * near * d.x;
    }
  }
  // Several at once don't fold him up.
  for (const part of joltedParts) turns[part].clampLength(0, .62 * givesBy[part]);
  shift.clampLength(0, .34);
  for (const foot of feet) foot.clampLength(0, .55);
  // An arm has room ahead of him and to the side, and hardly any behind him.
  for (const arm of arms) arm.set(clamp(arm.x, -.06, .42), clamp(arm.y, 0, .38), clamp(arm.z, -.08, .40));
  return jolt;
}
const inward = new Vector3(), pushed = new Vector3();
function give(struck: number, at: Vector3, travel: Vector3, force: number) {
  const { root } = parts, point = root.worldToLocal(jointAt.copy(at));
  // A blade mostly passes along him. What is left drives into him.
  inward.set(-point.x, 0, -point.z);
  if (inward.lengthSq() > 1e-6) inward.normalize();
  pushed.copy(travel).normalize().applyQuaternion(lookBack.copy(root.quaternion).invert());
  const down = pushed.y;
  pushed.setY(0).multiplyScalar(.8).addScaledVector(inward, .7).normalize().setY(clamp(down, -1, 1));
  push(Cyclops.jolts, c, { joint: struck, point, direction: pushed, force });
}
const lookBack = new Quaternion();
// What a heavy blow breaks off. Whoever lies stunned or has just been blinded
// is out of the fight for longer than that already, and so is whoever has
// just missed.
function stagger(from: Vector3, force: number) {
  const at = Position.at(c), driven = Cyclops.driven.at(c);
  if (airborne()) {
    // He still has to come down, but he lands badly and hurts nobody.
    if (Cyclops.leapsAt[c]) return;
    driven.set(at.x - from.x, 0, at.z - from.z).setLength(1.6 + force);
    Cyclops.spoiled[c] = 1;
    return;
  }
  const state = stateOf();
  if (state !== "roam" && state !== "attack" && state !== "hold" && state !== "throw" || Cyclops.leapsAt[c]) return;
  if (state === "attack") {
    const { windup, strike } = cyclopsTempo[moveOf()], rushed = moveOf() === "rush";
    if (rushed ? Cyclops.lungeAt[c] && Cyclops.age[c] >= lungeEnds() : Cyclops.age[c] >= windup + strike) return;
  }
  driven.set(at.x - from.x, 0, at.z - from.z);
  if (driven.lengthSq() < .01) driven.set(-sin(Facing.yaw[c]), 0, -cos(Facing.yaw[c]));
  driven.setLength(2.2 + 1.8 * force);
  reel();
}
function reel() {
  const f = heldBy();
  if (f) letGo(f);
  Cyclops.spoiled[c] = Cyclops.pace[c] = 0;
  enter("reel");
  fx.cyclopsVoice("hurt", mouth());
}
// The ground wave of a slam, or the edge of a blast.
export function shakeCyclops(center: Vector3, previous: number, front: number) {
  if (!cyclopsLives() || airborne()) return false;
  for (const foot of parts.feet) {
    const point = foot.getWorldPosition(new Vector3()), distance = flat(point, center);
    if (distance > front + .3 || distance < previous - .4) continue;
    shove(c, "wave", { from: center, joint: foot.index, point, response: .5 });
    return true;
  }
  return false;
}

// ---- What the fighters hit
export interface PartHit { who: Entity; joint: number; point: Vector3 }
const middle = new Vector3(), jointAt = new Vector3();
// One stroke wounds him once. If the eye is anywhere in its way, that is where.
export function cutCyclops(volume: BladeVolume, number: number, within: (p: Vector3) => boolean): PartHit[] {
  if (!cyclopsLives() || Cyclops.lastSwing[c] === number) return [];
  volume.bounds.getCenter(middle);
  let found: PartHit | undefined, best = Infinity;
  for (const part of eyeParts) {
    const contact = volume.skinContact(part);
    if (contact && within(contact.point)) { found = { who: c, joint: part.index, point: contact.point }; break; }
  }
  if (!found) for (const part of touchable) {
    const score = jointAt.setFromMatrixPosition(part.matrixWorld).distanceToSquared(middle);
    if (score >= best) continue;
    const contact = volume.skinContact(part);
    if (!contact || !within(contact.point)) continue;
    best = score;
    found = { who: c, joint: part.index, point: contact.point };
  }
  if (!found) return [];
  Cyclops.lastSwing[c] = number;
  return [found];
}
export function blastCyclops(center: Vector3, size: Blast): PartHit[] {
  if (!cyclopsLives()) return [];
  const found = blastContact(touchable, center, size);
  if (!found) return [];
  const joint = touchable[found.index].index;
  if (found.damaging) return [{ who: c, joint, point: found.point }];
  shove(c, "blast", { from: center, joint, point: found.point, response: .6 * found.pressure });
  return [];
}
// The part of him that a fighter could be meant to swing at.
export function cyclopsAimPoint(from: Vector3, reach: number, inArc: (point: Vector3) => boolean) {
  if (!cyclopsLives()) return;
  let near = reach, found: Vector3 | undefined;
  const aimed = [parts.eye, ...parts.hands, ...parts.shins, parts.trunk[4], parts.trunk[7], parts.spine];
  for (const part of aimed) {
    const p = jointAt.setFromMatrixPosition(part.matrixWorld), d = hypot(p.x - from.x, p.z - from.z) + max(0, p.y - from.y - 2.4) * 2 - (part === parts.eye ? .8 : 0);
    if (d < near && inArc(p)) { near = d; found = p.clone(); }
  }
  return found;
}
// How long until his next blow lands, for a companion who means to dodge it.
export function cyclopsLandsIn() {
  if (stateOf() !== "attack") return;
  if (moveOf() === "rush") {
    if (Cyclops.age[c] < cyclopsTempo.rush.windup) return;
    const { lunge, lungeFrom, speed } = cyclopsRush, reach = .5 * lunge;
    const left = Cyclops.lungeAt[c] ? Cyclops.lungeAt[c] + reach - Cyclops.age[c] : reach + max(0, flat(Position.at(c), Cyclops.aim.at(c)) - lungeFrom) / speed;
    return left > 0 ? left : undefined;
  }
  const { windup, strike } = cyclopsTempo[moveOf()], left = windup + strike - Cyclops.age[c];
  return left > 0 ? left : undefined;
}
// His legs and his belly stand in the way.
export const cyclopsBody = {
  firstImpact(pos: Vector3, dx: number, dz: number) {
    const l2 = dx * dx + dz * dz;
    if (l2 < 1e-12 || !cyclopsLives() || airborne() || pos.y > 3.5) return;
    const radius = bodyWidth + bodyRadius, x = pos.x - Position.x[c], z = pos.z - Position.z[c], dot = dx * x + dz * z;
    const d = dot * dot - l2 * (x * x + z * z - radius * radius);
    if (dot >= 0 || d < 0) return;
    const fraction = max(0, (-dot - Math.sqrt(d)) / l2);
    if (fraction > 1) return;
    return { normal: new Vector2(x + fraction * dx, z + fraction * dz).normalize(), fraction, radius };
  },
  separate(pos: Vector3) {
    if (!cyclopsLives() || airborne() || pos.y > 3.5) return false;
    const radius = bodyWidth + bodyRadius, at = Position.at(c), d = flat(pos, at);
    if (d >= radius) return false;
    const yaw = d < .0001 ? Facing.yaw[c] : bearing(at, pos);
    pos.x = at.x + radius * sin(yaw);
    pos.z = at.z + radius * cos(yaw);
    return true;
  },
};

// ---- What that did to him
export function woundCyclops() {
  if (!Cyclops.has(c)) return;
  for (let i = 0; i < Hits.count[0]; i++) if (Hits.who[i] === c && cyclopsLives()) wound(i);
  for (let i = 0; i < Shoves.count[0]; i++) if (Shoves.who[i] === c && cyclopsLives()) {
    const point = Shoves.point.at(i), from = Shoves.from.at(i), blast = Shoves.source.of(i) === "blast";
    give(Shoves.joint[i], point, lean.copy(point).sub(from), Shoves.response[i]);
    if (blast) stagger(from, Shoves.response[i]);
  }
}
function wound(i: number) {
  const by = Hits.by[i], source = Hits.source.of(i), joint = Hits.joint[i], blow = blowIn(Hits, i), [a, b] = trianglesOf(i);
  const eye = eyeParts.some(part => part.index === joint), damage = Hits.damage[i] * (eye ? 2 : 1);
  const left = Cyclops.left[c] = max(0, Cyclops.left[c] - damage), killed = left === 0, blinded = !killed && !Cyclops.blind[c] && left <= cyclopsMaximum() / 2;
  const force = clamp(.42 + damage * .14 + blow.speed * .012, .55, 1.3);
  Cyclops.wince[c] = 1;
  give(joint, blow.point, blow.travel, force);
  if (killed) fall();
  else if (blinded) {
    Cyclops.blind[c] = 1;
    // So much blood that an amethyst drinks from it, as it would from a kill.
    drawBlood(by);
    const f = heldBy();
    if (f) letGo(f);
    if (!airborne()) {
      Cyclops.leapsAt[c] = 0;
      enter("clutch");
    }
    fx.cyclopsVoice("blinded", mouth());
  } else if (stateOf() === "crouch") {
    // Whoever strikes first doesn't have to wait for him to stand up.
    enter("rise");
    Cyclops.age[c] = .45;
  } else {
    const before = stateOf();
    if (source !== "sword" && source !== "bite") stagger(Position.has(by) ? Position.at(by) : blow.point, force);
    if (stateOf() === before && (eye || roll(c) < .3)) fx.cyclopsVoice("hurt", mouth());
  }
  if (killed) {
    Run.kills[arena]++;
    drawBlood(by);
  }
  fx.cyclopsStruck(by, { joint, blow, a, b, damage, strike: Hits.strike[i], source }, { eye, blinded, killed });
  fx.shake(by, killed ? .18 : eye || blinded ? .12 : .07);
}
function fall() {
  const f = heldBy();
  if (f) letGo(f);
  Tremor.remove(c);
  Cyclops.fallenAt.at(c).copy(Position.at(c)).setY(0);
  enter("dying");
  fx.cyclopsVoice("death", mouth());
}
function die(dt: number) {
  // Struck down in the middle of a jump, he drops.
  if (airborne()) {
    Position.y[c] = max(0, Position.y[c] - (2 + 14 * Cyclops.age[c]) * dt);
    if (!airborne()) Position.y[c] = 0;
  }
  if (passes(cyclopsFallSeconds - .1, dt)) {
    const yaw = Facing.yaw[c];
    fx.cyclopsImpact("fall", spot.set(Position.x[c] + sin(yaw) * 1.4, 0, Position.z[c] + cos(yaw) * 1.4), 3);
    for (const f of everyFighter()) fx.shake(f, .5);
  }
}
// How much of him has gone, from 0 to 1. `ahead` is the time since the last tick.
export const cyclopsWithered = (ahead = 0) => cyclopsFallen() ? smooth(Cyclops.age[c] + ahead, cyclopsFallSeconds + .45, cyclopsBareSeconds - .3) : 0;
// Where his shadow lies while he is in the air, and how near he is to it.
export function cyclopsShadow() {
  if (!cyclopsLives() || !attacks("jump")) return;
  const { windup, strike } = cyclopsTempo.jump, age = Cyclops.age[c] - windup;
  if (age < 0 || age >= strike) return;
  return { at: Cyclops.aim.at(c), radius: cyclopsReach.underfoot, near: age / strike, locked: age >= jumpLock };
}
// Only his bones are left. Whoever finds the skull will wonder what it was.
export function buryCyclops(dt: number) {
  if (!cyclopsFallen() || !passes(cyclopsBareSeconds, dt)) return;
  const { x, z } = Position.at(c);
  if (living.standing.count) finishBossEncounter("cyclops", lean.set(x, 0, z));
}
