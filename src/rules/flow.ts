import { MathUtils, Vector3 } from "three";
import { cutEnd } from "../motion";
import { type FlowMove, flows, leadWheel, queueFlow, usesPommel, wheelDownright, wheelFlowing, wheelResting, wheelSpinning, wheelThrusting } from "../wheelingStroke";
import { pistolBusy, pistolRecovering } from "./arsenal";
import { bossesSeen } from "./companionSenses";
import type { Entity } from "./ecs";
import { finishWounds } from "./enemies";
import { isOffBalance, isStanding, isUnwinding, rigOf, setSwing, swingOf } from "./fighter";
import { heading, turnTo } from "./footing";
import { waitingForLift } from "./gifts";
import type { Wounder } from "./hits";
import { canAct, startMove } from "./moves";
import { arena, BombCast, Facing, Flow, Footwork, GiftWalk, Held, Leaping, living, Position, Redirecting, Runner, Study, Swinging, Sword,
  Wave, Wheeling, Whirling } from "./schema";
import { longestStep, pointReach, sureReach } from "./situation";
import { now, step } from "./time";

// A kill doesn't stop the sword. What the killing blow left of its swing takes it
// into the next one, and where they stand says how.
//
//   a cut         | on round behind him and through them the same way, or up over
//                 | his head for somebody on the other side
//   from overhead | it comes up through them from below
//   a thrust      | a second one, a step further on
//   a long way    | a long step with the blade low behind him
//   a spin        | once more round, through most of them
//   any           | he turns about to whoever is behind him
//   nobody near   | the sword goes up on his shoulder, or he is done and stands up
//
// All but the last are cuts like any other, with the same damage. He only begins
// one that gets there. One press is good for one of them more than it asks for.
// After that the next press keeps it going.

// Whoever is further away than this hasn't anything to do with him yet.
const near = 7.5;
const behind = MathUtils.degToRad(125), ahead = MathUtils.degToRad(35), pressedAt = MathUtils.degToRad(45), inFront = MathUtils.degToRad(50);
// From here on a cut needs a step to be sure of them, and from there the long one.
const withoutStep = sureReach - .5, strideFrom = sureReach + .3;
const reachOf = (move: FlowMove) => move === "walkThrough" ? pointReach + 1.9 : move === "turnOut" ? sureReach + 1 : sureReach + longestStep - .3;
// Kills as close together as this belong together.
const together = 3, loosest = 5;
// A kill is answered from here in the stroke on, or within a moment of it.
const answerFrom = .66, answerWithin = 1;
const easeSeconds = .18;

type Next = { id: Entity; x: number; z: number; far: number };
function others(f: Entity, within: number): Next[] {
  const at = Position.at(f), all: Next[] = [];
  for (const e of living.enemies) all.push({ id: e, x: Position.x[e], z: Position.z[e], far: Math.hypot(Position.x[e] - at.x, Position.z[e] - at.z) });
  for (const { id, x, z, radius } of bossesSeen(at)) all.push({ id, x, z, far: Math.hypot(x - at.x, z - at.z) - radius });
  return all.filter(({ far }) => far < within).sort((a, b) => a.far - b.far || a.id - b.id);
}
const headingTo = (f: Entity, { x, z }: { x: number; z: number }) => heading(x - Position.x[f], z - Position.z[f]);
// Whoever has the most others close beside them, as he sees it.
function thickest(f: Entity, all: Next[]) {
  const beside = (one: Next) => all.filter(other => Math.abs(turnTo(headingTo(f, one), headingTo(f, other))) < .6).length;
  return all.reduce((best, one) => beside(one) > beside(best) ? one : best);
}

// Somebody fell to his sword.
export function felled(by: Entity, source: Wounder) {
  // The gloves turn him as they always have.
  if (!Flow.has(by) || Whirling.has(by) || source !== "sword" && source !== "slam") return;
  Flow.chain[by] = now - Flow.felledAt[by] < together ? Math.min(loosest, Flow.chain[by] + 1) : 1;
  Flow.felledAt[by] = now;
  Flow.owed[by] = 1;
}

const goes = (f: Entity) => Runner.motion.at(f).lengthSq() > .06;
type Chosen = { move: FlowMove; toward: number; next: Entity };
// `pressed` is where the player has asked for the next strike.
function chooseCut(f: Entity, pressed: number | undefined): Chosen | undefined {
  const around = others(f, near).filter(one => pressed === undefined || Math.abs(turnTo(pressed, headingTo(f, one))) < pressedAt);
  if (!around.length) return;
  const swinging = swingOf(f) >= 0, spun = swinging && wheelSpinning(Wheeling, f) && around.length > 1;
  const to = spun ? thickest(f, around) : around[0], toward = headingTo(f, to), off = turnTo(Facing.yaw[f], toward);
  const move: FlowMove = spun ? "windOut"
    : Math.abs(off) > behind ? "turnOut"
    : swinging && wheelThrusting(Wheeling, f) && Math.abs(off) < ahead ? "walkThrough"
    : (!swinging || wheelDownright(Wheeling, f)) && Math.abs(off) < pressedAt ? "rebound"
    : to.far > strideFrom && Math.abs(off) < inFront ? "stride"
    // The blade went to his left if it came from the right.
    : off * Sword.side[f] > -.3 ? "carryOn" : "rollOver";
  return to.far <= reachOf(move) ? { move, toward, next: to.id } : undefined;
}
function chooseRest(f: Entity): Chosen | undefined {
  // Neither of these is for somebody on the run.
  if (goes(f) || others(f, near).length) return;
  const [far] = others(f, Infinity);
  return far || Wave.queued[arena] ? { move: "shoulder", toward: far ? headingTo(f, far) : Facing.yaw[f], next: far?.id ?? 0 } : { move: "salute", toward: Facing.yaw[f], next: 0 };
}
const isRest = (move: string) => move === "shoulder" || move === "salute";
const size = (f: Entity) => (Math.max(1, Flow.chain[f]) - 1) / (loosest - 1);
const idle = (f: Entity) => swingOf(f) < 0 && canAct(f) && isStanding(f) && !isOffBalance(f) && !Leaping.has(f) && !Whirling.has(f) && !Held.has(f) &&
  !GiftWalk.has(f) && !BombCast.has(f) && !pistolBusy(f) && !pistolRecovering(f) && !waitingForLift(f);

// Before his sword moves.
export function followKill(f: Entity) {
  if (!Study.wheel[arena]) { Flow.remove(f); return; }
  Flow.ensure(f);
  const wheel = Wheeling.has(f);
  if (Flow.owed[f]) {
    if (now - Flow.felledAt[f] > answerWithin) Flow.owed[f] = 0;
    // Somebody right up against him gets the pommel, whoever fell before that.
    else if (wheel && swingOf(f) >= answerFrom && usesPommel(Wheeling.queued.of(f))) Flow.owed[f] = 0;
    else if (wheel ? !isUnwinding(f) && !queuesFlow(f) && swingOf(f) >= answerFrom : idle(f)) {
      const pressed = wheel && Wheeling.queued.of(f) ? Wheeling.inputHeading[f] : undefined;
      const chosen = pressed === undefined && !Flow.spare[f] ? chooseRest(f) : chooseCut(f, pressed) ?? (pressed === undefined ? chooseRest(f) : undefined);
      if (chosen) {
        const { move, toward, next } = chosen;
        Flow.next[f] = next;
        Flow.given[f] = Number(pressed === undefined);
        if (pressed === undefined && !isRest(move)) Flow.spare[f] = 0;
        if (wheel) queueFlow(Wheeling, f, move, toward, size(f));
        else {
          easeOver(f);
          startMove(f, toward, move);
          Wheeling.size[f] = size(f);
        }
      }
      // They may still come near enough before he is done.
      if (chosen || swingOf(f) > .9 || !wheel) Flow.owed[f] = 0;
    }
  }
  if (!Wheeling.has(f) || !wheelFlowing(Wheeling, f)) return;
  // Whoever he turned to has gone somewhere else. He doesn't wait for them.
  if (Wheeling.phase[f] < 1) Flow.waits[f] = 0;
  else if ((Flow.waits[f] += step) > .15) { cutShort(f); return; }
  if (wheelResting(Wheeling, f) && goes(f)) { cutShort(f); return; }
  if (Wheeling.phase[f] > (wheelResting(Wheeling, f) ? .7 : .5) || Wheeling.attack.of(f) === "salute") return;
  const all = others(f, Infinity), to = all.find(({ id }) => id === Flow.next[f]) ?? (wheelResting(Wheeling, f) ? all[0] : undefined);
  // A turn that is under way can only be bent a little.
  if (to && Math.abs(turnTo(Wheeling.target[f], headingTo(f, to))) < .9) leadWheel(Wheeling, f, headingTo(f, to));
}
// How far he steps with it: as far as it takes to be sure of them.
export function setOut(f: Entity) {
  if (wheelResting(Wheeling, f)) return;
  const next = others(f, near).find(({ id }) => id === Flow.next[f]), far = next ? next.far : 0;
  const closing = goes(f) ? .5 * Math.max(0, -Math.sin(Wheeling.inputHeading[f]) * Runner.motion.x[f] - Math.cos(Wheeling.inputHeading[f]) * Runner.motion.y[f]) : 0;
  Footwork.steps.lunge[f] = wheelThrusting(Wheeling, f) ? MathUtils.clamp(far - closing - pointReach + .7, .6, 2.5)
    : goes(f) && far - closing < withoutStep ? 0 : MathUtils.clamp(far - closing - withoutStep, Wheeling.attack.of(f) === "stride" ? .7 : .25, longestStep);
}

// The player has no hand in this stroke, unless another one is on its way.
export const actsAlone = (f: Entity) => Wheeling.has(f) && (queuesFlow(f) || wheelFlowing(Wheeling, f) && !Wheeling.queued.of(f));
// Another strike is asked for. A cut runs on into it, as they always do. Whether
// that follows from a kill as well is settled when this one is over.
export function asked(f: Entity) {
  if (!Flow.has(f)) return;
  Flow.spare[f] = 1;
  if (!Wheeling.has(f)) return;
  if (wheelResting(Wheeling, f)) cutShort(f);
  else if (queuesFlow(f)) {
    Wheeling.queued.set(f, undefined);
    Flow.owed[f] = 1;
  }
}

// ---- Cut short
function easeOver(f: Entity) { if (now - Flow.easedAt[f] >= easeSeconds) Flow.easedAt[f] = now; }
// Let go of this stroke where it is, on the side that the blade is on.
export function cutShort(f: Entity) {
  finishWounds(f, 0, true);
  const { bladeTip, bladeHeel } = rigOf(f), yaw = Facing.yaw[f], steel = bladeTip.getWorldPosition(new Vector3()).add(bladeHeel.getWorldPosition(new Vector3())).multiplyScalar(.5).sub(Position.at(f));
  const across = steel.x * Math.cos(yaw) - steel.z * Math.sin(yaw);
  if (Math.abs(across) > .25) Sword.side[f] = across > 0 ? 1 : -1;
  else if (Swinging.has(f) && Swinging.phase[f] >= .5) Sword.side[f] *= -1;
  Redirecting.remove(f);
  Wheeling.remove(f);
  setSwing(f, -1);
  Footwork.active[f] = 0;
  if (Flow.has(f)) { easeOver(f); Flow.into[f] = 0; }
}
// Something else comes first. What nobody asked for makes way at once.
export function breakFlow(f: Entity, struck = false) {
  if (!Flow.has(f)) return;
  Flow.owed[f] = 0;
  if (!Wheeling.has(f)) return;
  if (wheelResting(Wheeling, f) || !struck && Flow.given[f] && wheelFlowing(Wheeling, f)) cutShort(f);
  // It hasn't begun yet. A stroke that is nearly over is over.
  else if (queuesFlow(f)) {
    Wheeling.queued.set(f, undefined);
    if (Swinging.phase[f] > cutEnd) cutShort(f);
  }
}
const queuesFlow = (f: Entity) => flows.some(move => move === Wheeling.queued.of(f));
// A blow takes him out of it, and out of his run of kills.
export function spoilFlow(f: Entity) {
  if (!Flow.has(f)) return;
  breakFlow(f, true);
  Flow.chain[f] = 0;
}
export function easing(f: Entity) {
  if (!Flow.has(f)) return;
  const age = now - Flow.easedAt[f];
  return { entry: Flow.entry, age: age < easeSeconds ? age * .30 / easeSeconds : undefined };
}
