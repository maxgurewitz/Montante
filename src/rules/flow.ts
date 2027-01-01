import { MathUtils, Vector3 } from "three";
import { cutEnd } from "../motion";
import { type FlowMove, flows, leadWheel, queueFlow, wheelDriving, wheelDownright, wheelFlowing, wheelMeeting, wheelSpinning, wheelThrusting } from "../wheelingStroke";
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
import { now, step } from "./time";

// A kill doesn't stop him. What the killing blow left of its swing takes him
// into the next move, and where the next enemy stands says which one that is.
//
//   a cut         | the blade goes on round to them, or over his head to the other side
//   from overhead | it comes up again in front, and he steps past the body
//   a thrust      | he walks through, with the point on the next one
//   a long step   | and another one
//   a spin        | the turning runs out towards most of them
//   any           | he turns about to whoever is behind him
//   nobody near   | the sword goes up on his shoulder, or he is done and stands up
//
// It is only to be looked at. None of these cut anybody, and whatever the player
// does next comes at once.

// Whoever is further away than this hasn't anything to do with him yet.
const near = 7.5, strideFrom = 3.4;
const behind = MathUtils.degToRad(125);
// Kills as close together as this belong together.
const together = 3, loosest = 5;
// A kill is answered from here in the stroke on, or within a moment of it.
const answerFrom = .70, answerWithin = 1;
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
  if (!Study.flow[arena] || !Flow.has(by) || source !== "sword" && source !== "slam") return;
  Flow.chain[by] = now - Flow.felledAt[by] < together ? Math.min(loosest, Flow.chain[by] + 1) : 1;
  Flow.felledAt[by] = now;
  Flow.owed[by] = 1;
}

const goes = (f: Entity) => Runner.motion.at(f).lengthSq() > .06;
function choose(f: Entity): { move: FlowMove; toward: number; next: Entity } | undefined {
  const around = others(f, near), next = around[0], yaw = Facing.yaw[f], swinging = swingOf(f) >= 0;
  if (!next) {
    // Neither of these is for somebody on the run.
    if (goes(f)) return;
    const [far] = others(f, Infinity);
    return far || Wave.queued[arena] ? { move: "shoulder", toward: far ? headingTo(f, far) : yaw, next: far?.id ?? 0 } : { move: "salute", toward: yaw, next: 0 };
  }
  const spun = swinging && wheelSpinning(Wheeling, f);
  const to = spun && around.length > 1 ? thickest(f, around) : next, toward = headingTo(f, to), off = turnTo(yaw, toward);
  const move: FlowMove = spun && around.length > 1 ? "windOut"
    : Math.abs(off) > behind ? "turnOut"
    : !swinging || wheelDownright(Wheeling, f) ? "rebound"
    : wheelThrusting(Wheeling, f) ? "walkThrough"
    : wheelDriving(Wheeling, f) && next.far > strideFrom ? "stride"
    // The blade went to his left if it came from the right.
    : off * Sword.side[f] > -.3 ? "carryOn" : "rollOver";
  return { move, toward, next: to.id };
}
const size = (f: Entity) => (Math.max(1, Flow.chain[f]) - 1) / (loosest - 1);
const idle = (f: Entity) => swingOf(f) < 0 && canAct(f) && isStanding(f) && !isOffBalance(f) && !Leaping.has(f) && !Whirling.has(f) && !Held.has(f) &&
  !GiftWalk.has(f) && !BombCast.has(f) && !pistolBusy(f) && !pistolRecovering(f) && !waitingForLift(f);

// Before his sword moves.
export function followKill(f: Entity) {
  if (!Study.flow[arena] && !Study.counter[arena]) { Flow.remove(f); return; }
  Flow.ensure(f);
  if (Flow.owed[f]) {
    const stroke = swingOf(f), wheel = Wheeling.has(f);
    if (now - Flow.felledAt[f] > answerWithin) Flow.owed[f] = 0;
    else if (wheel ? !isUnwinding(f) && !Wheeling.queued.of(f) && !wheelFlowing(Wheeling, f) && stroke >= answerFrom : idle(f)) {
      const chosen = choose(f);
      if (chosen) {
        Flow.owed[f] = 0;
        Flow.next[f] = chosen.next;
        if (wheel) queueFlow(Wheeling, f, chosen.move, chosen.toward, size(f));
        else {
          easeOver(f);
          startMove(f, chosen.toward, chosen.move);
          Wheeling.size[f] = size(f);
          setOut(f);
        }
      }
    }
  }
  if (!Wheeling.has(f) || !wheelFlowing(Wheeling, f)) return;
  // Whoever he turned to has gone somewhere else. He doesn't wait for them.
  if (Wheeling.phase[f] < 1) Flow.waits[f] = 0;
  else if ((Flow.waits[f] += step) > .15) { breakFlow(f); return; }
  const move = Wheeling.attack.of(f);
  if (goes(f)) {
    // His legs are the player's. The sword goes its own way meanwhile.
    if (move === "shoulder" || move === "salute") breakFlow(f);
    else leadWheel(Wheeling, f, heading(Runner.motion.x[f], Runner.motion.y[f]));
  } else if (Wheeling.phase[f] < .7 && move !== "salute") {
    const all = others(f, Infinity), to = all.find(({ id }) => id === Flow.next[f]) ?? all[0];
    // A turn that is under way can only be bent a little.
    if (to && Math.abs(turnTo(Wheeling.target[f], headingTo(f, to))) < .9) leadWheel(Wheeling, f, headingTo(f, to));
  }
}
// How far he steps with it. Never up against the next one, and not at all while
// the player moves him.
const strides: Partial<Record<FlowMove, number>> = { rebound: .75, walkThrough: .80, stride: 1.25, carryOn: .30, windOut: .20 };
export function setOut(f: Entity) {
  const [next] = others(f, near), far = strides[Wheeling.attack.of(f) as FlowMove] ?? 0;
  Footwork.steps.lunge[f] = goes(f) ? 0 : Math.min(far, Math.max(0, next ? next.far - 2.4 : far));
}

// The player has no hand in this stroke: its aim is its own.
export const actsAlone = (f: Entity) => Wheeling.has(f) && (wheelFlowing(Wheeling, f) || wheelMeeting(Wheeling, f));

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
  if (Flow.has(f)) { easeOver(f); Flow.foe[f] = 0; }
}
export function breakFlow(f: Entity) {
  if (!Flow.has(f)) return;
  Flow.owed[f] = 0;
  if (!Wheeling.has(f)) return;
  if (wheelFlowing(Wheeling, f)) cutShort(f);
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
  breakFlow(f);
  Flow.chain[f] = 0;
  Flow.foe[f] = 0;
}
export function easing(f: Entity) {
  if (!Flow.has(f)) return;
  const age = now - Flow.easedAt[f];
  return { entry: Flow.entry, age: age < easeSeconds ? age * .30 / easeSeconds : undefined };
}
