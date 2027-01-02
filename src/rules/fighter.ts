import type { Vector2, Vector3 } from "three";
import type { SwordPosture } from "../chimeraTactics";
import { cutEnd, cutStart, type RunPose } from "../motion";
import { human, skeletonOf } from "../rig";
import type { Blow } from "../sever";
import { claimRows, Joints } from "../skeleton";
import { fitSwordPoint, HeroRig, takeStance } from "../swordsmanPose";
import { type FlowMove, wheelResting } from "../wheelingStroke";
import { readRow } from "./columns";
import { type Entity, nth } from "./ecs";
import { arena, Away, Belongings, DizzyWalk, Downed, Facing, Fallen, Footwork, Gait, type GiftId, Gloves, Gone, Health,
  HeavySteps, Knocked, Leaping, lifts, living, partnerOf, Position, Redirecting, Run, Runner, seatOf, Staggered, Stance, Swinging,
  Sword, TripSteps, Wheeling, Whirling } from "./schema";
import { stepsPlanted } from "../stumble";

export const maxHealth = 100;
// A full bar absorbs 133⅓ points of incoming damage.
export const incomingDamageScale = 3 / 4;

export interface FighterCues {
  // A boot takes weight. `kind` tells a step from a catch or a landing.
  step(who: Entity, foot: number, load: number, at: Vector3): void;
  catchStep(who: Entity, foot: number, heading: Vector2, strength: number): void;
  takeoff(who: Entity, foot: number, forward: boolean, travel: Vector2): void;
  landed(who: Entity, travel: Vector2): void;
  featherBeat(who: Entity): void;
  windup(who: Entity): void;
  swing(who: Entity, slam: boolean, carry: number, side: number): void;
  // The same for a move that cuts nobody.
  flourish(who: Entity, move: FlowMove, side: number): void;
  // He cut into an attack of `into`, or of a boss. It goes on past him this way.
  cutInto(who: Entity, into: Entity, past: Vector2): void;
  // Enemy number `into` ran onto his blade, and he threw it past him this way.
  heaved(who: Entity, into: number, past: Vector2, large: boolean): void;
  // The pommel came down on a head here, and its owner goes back this way.
  pommel(who: Entity, into: Entity, at: Vector3, past: Vector2): void;
  // The blade crossed this much air in `dt`: its heel and tip before and after.
  blade(who: Entity, heel: Vector3, tip: Vector3, nextHeel: Vector3, nextTip: Vector3, spin: number, dt: number): void;
  slam(who: Entity, at: Vector3, tip: Vector3, radius: number, reach: number): void;
  bump(who: Entity, tree: boolean, strength: number): void;
  hurt(who: Entity, lost: number, heavy: boolean, launched: boolean, from: Vector3, travel: Vector3): void;
  thrown(who: Entity, at: Vector3, direction: Vector2): void;
  rollPlant(who: Entity, foot: number, at: Vector3): void;
  down(who: Entity): void;
  revived(who: Entity): void;
  // They are leaving their partner behind. Their fairy sets off, and then has
  // her hands on them.
  shooed(who: Entity): void;
  shoved(who: Entity): void;
  rage(who: Entity, tier: 1 | 2 | 3, velocity: Vector2): void;
  // The blade met something: flesh, shell or bark.
  cut(who: Entity, blow: Blow, lethal: boolean, first: boolean): void;
  // The player began a stroke. The fairy need not explain how any more.
  attacked(who: Entity): void;
  shake(who: Entity, strength: number): void;
}

// ---- Who is there
// Everyone in the game, the first seat first.
export const everyFighter = () => living.fighters.list().filter(isHere);
// Playing at all: not gone, and not waiting for the next wave.
export const isHere = (f: Entity) => Runner.has(f) && !Gone.has(f);
// Can fight, be hunted and be hurt.
export const isStanding = (f: Entity) => Health.has(f) && !Downed.has(f) && !Away.has(f) && !Gone.has(f) && !Fallen.has(f);
export const healthOf = (f: Entity) => Health.has(f) ? Health.left[f] : 0;
// The other one, or nobody.
export const mateOf = (f: Entity): Entity => Runner.has(partnerOf(f)) ? partnerOf(f) : 0;
export const owns = (f: Entity, gift: GiftId) => Belongings.gifts.has(f, gift);
// The keeper's lift that comes up for this fighter.
export const liftOf = (f: Entity) => nth(lifts, seatOf(f));
// Each stroke, shot and volley has its own number, so none counts twice.
export const nextStrike = () => ++Run.strikes[arena];

// ---- The stroke
// How far it has come, from 0 to 1, or -1 while the blade is at rest.
export const swingOf = (f: Entity) => Swinging.has(f) ? Swinging.phase[f] : -1;
export function setSwing(f: Entity, phase: number) {
  if (phase >= 0) { Swinging.ensure(f); Swinging.phase[f] = phase; return; }
  // A slam from the ground hops. Cutting it short puts the boots back down.
  if (Swinging.has(f) && Swinging.rebound[f] && !Leaping.has(f)) Position.y[f] = 0;
  Swinging.remove(f);
}
export const isUnwinding = (f: Entity) => Swinging.has(f) && Swinging.unwinding[f] === 1;
export function postureOf(f: Entity): SwordPosture {
  const swing = Wheeling.has(f) && wheelResting(Wheeling, f) ? -1 : swingOf(f);
  return Whirling.has(f) ? "cut" : swing < 0 ? "idle" : isUnwinding(f) || swing >= cutEnd ? "recovery" : swing < cutStart ? "windup" : "cut";
}

// ---- Thrown off balance
export function steady(f: Entity) { for (const trouble of [Staggered, HeavySteps, TripSteps, DizzyWalk]) trouble.remove(f); }
export function isOffBalance(f: Entity) {
  if (Knocked.has(f)) return true;
  if (!Staggered.has(f)) return false;
  const t = Staggered.age[f] / Staggered.duration[f];
  if (DizzyWalk.has(f)) return t < .70;
  if (HeavySteps.has(f)) return t < .86;
  return TripSteps.has(f) && stepsPlanted(TripSteps, f) && t < .38;
}

// ---- The skeleton
const rigs: HeroRig[] = [];
// Its joints are rows of the table that every pose is worked out in. It stands
// wherever the columns say.
export const rigOf = (f: Entity) => rigs[seatOf(f)] ??= new HeroRig(Stance, f, Joints, claimRows(skeletonOf(human).length), Position.at(f));
export function setYaw(f: Entity, yaw: number) {
  Facing.yaw[f] = yaw;
  rigOf(f).root.rotation.y = yaw;
}
// Put the joints back as they were at the end of the last tick. They may have
// been posed for another game since.
export function recallStance(f: Entity) {
  const rig = rigOf(f);
  rig.root.rotation.set(0, Facing.yaw[f], 0);
  fitSwordPoint(rig, owns(f, "grafted-point"));
  takeStance(rig);
  rig.root.updateMatrixWorld();
}

// What a pose needs to know, from the columns. Whatever only this tick can say
// comes along in `doing`.
export type Doing = Pick<RunPose, "impact" | "pistol" | "bombCast" | "ease" | "deep">;
export function gaitOf(f: Entity, doing: Doing): RunPose {
  return { ...readRow(Gait, f) as Omit<RunPose, "e">, e: f,
    slash: Footwork.active[f] ? Footwork.steps : undefined, bladeTurn: Gait.limited[f] ? Sword.turn : undefined,
    redirect: Redirecting.has(f) ? Redirecting : undefined, wheel: Wheeling.has(f) ? Wheeling : undefined,
    whirl: Whirling.has(f) ? Whirling : undefined, galeEntry: Gloves.has(f) ? Gloves.entry : undefined, ...doing };
}
