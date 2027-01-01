import { MathUtils, Vector2 } from "three";
import { bestiary, jackalMelee, strikeBeat } from "../bestiary";
import { advanceAttack } from "../heavyAttack";
import { wheelResting } from "../wheelingStroke";
import { nextMeleeCycle } from "./bodies";
import { bossesSeen } from "./companionSenses";
import type { Entity } from "./ecs";
import { fx } from "./effects";
import { isUnwinding } from "./fighter";
import { heading, turnTo } from "./footing";
import { arena, Attacking, Backhand, Enemy, Facing, Flow, living, Melee, Position, Reeling, Stomp, Study, Swinging, Sword, Wheeling } from "./schema";
import { step } from "./time";

// A cut into somebody who is swinging at him. It is the same strike, chosen as
// always, with the same moment of contact, the same damage and the same risk:
// too late, and the blow lands. Only it is done with more of the body.
//
//   before | he sinks and leans out of the line, towards the side the sword is on
//   at it  | more of the speed comes at once, and time catches on the blade
//   after  | they go on past him, and he goes down into the end of the cut
const aimed = MathUtils.degToRad(50), closeBy = 5.2, decidedBy = .50;

// Their blow is on its way.
const swings = (e: Entity) => {
  if (!Attacking.has(e) || Attacking.hit[e] || !(Melee.has(e) || Stomp.has(e) || Backhand.has(e))) return false;
  if (!Melee.has(e) || Melee.heavy.of(e)) return true;
  const form = Enemy.form[e], { beat, phase } = strikeBeat(form, Attacking.cycle[e]);
  return beat === 0 || phase < bestiary[form].contactAt;
};
function findOne(f: Entity): Entity {
  const at = Position.at(f), toward = Wheeling.target[f];
  let best = closeBy, found = 0;
  const consider = (e: Entity, x: number, z: number, radius = 0) => {
    const far = Math.hypot(x - at.x, z - at.z) - radius;
    if (far < best && Math.abs(turnTo(toward, heading(x - at.x, z - at.z))) < aimed) { best = far; found = e; }
  };
  for (const e of living.enemies) if (swings(e)) consider(e, Position.x[e], Position.z[e]);
  for (const { id, x, z, radius, landsIn } of bossesSeen(at)) if (landsIn !== undefined) consider(id, x, z, radius);
  return found;
}

// Before the sword moves.
export function stepInto(f: Entity, dt: number) {
  if (!Flow.has(f)) return;
  const cuts = Study.into[arena] === 1 && Wheeling.has(f) && Swinging.has(f) && !isUnwinding(f) && !wheelResting(Wheeling, f);
  if (!cuts || Flow.pass[f] !== Sword.strike[f]) { Flow.into[f] = 0; Flow.pass[f] = Sword.strike[f]; }
  if (cuts && !Flow.into[f] && Wheeling.phase[f] < decidedBy) Flow.into[f] = findOne(f);
  // A boss has no row to lose. Its hide was opened by this pass.
  if (Flow.into[f] && Flow.into[f] !== Flow.marked[f] && !Enemy.has(Flow.into[f]) && Sword.bossHit[f]) {
    Flow.marked[f] = Flow.into[f];
    fx.cutInto(f, 0, past.set(0, 0));
  }
  if (!Flow.into[f]) Flow.marked[f] = 0;
  Flow.deep[f] = MathUtils.damp(Flow.deep[f], Number(Flow.into[f] !== 0), Flow.into[f] ? 13 : 8, dt);
  if (Flow.deep[f] < .002) Flow.deep[f] = 0;
  if (Wheeling.has(f)) Wheeling.snap[f] = Flow.deep[f];
}

// The edge is in one of them, who was still on the way to him. Returns where that
// takes them: on past him, along the side that he has left.
const past = new Vector2();
export function cutInto(by: Entity, e: Entity): Vector2 | undefined {
  if (!Study.into[arena] || !Flow.has(by) || !Wheeling.has(by) || !swings(e)) return;
  const yaw = Facing.yaw[e], mine = Facing.yaw[by], side = Sword.side[by];
  past.set(-Math.sin(yaw) - .75 * side * Math.cos(mine), -Math.cos(yaw) + .75 * side * Math.sin(mine)).normalize();
  fx.cutInto(by, e, past);
  return past;
}
// Whoever lives through it stumbles further than from another cut.
export function carryPast(e: Entity) { if (Reeling.has(e)) Reeling.distance[e] *= 1.7; }

// Until an ordinary blow lands. The drill waits for this.
export function blowLandsIn(e: Entity) {
  if (!Attacking.has(e)) return;
  let cycle = Attacking.cycle[e];
  const until = (next: () => number, contact: number) => {
    for (let t = 0; t < 150; t++) { if (cycle >= contact) return t * step; cycle = next(); }
  };
  if (Melee.has(e)) {
    const form = Enemy.form[e], { contactAt } = bestiary[form], was = Attacking.cycle[e];
    const left = until(() => { Attacking.cycle[e] = cycle; return nextMeleeCycle(e, step); }, firstContact(form, contactAt));
    Attacking.cycle[e] = was;
    return left;
  }
  const move = Stomp.has(e) ? "stomp" : Backhand.has(e) ? "backhand" : undefined;
  if (!move) return;
  const { duration, release, contact } = jackalMelee[move];
  return until(() => advanceAttack(cycle, step, duration, release), contact);
}
function firstContact(form: number, contactAt: number) {
  for (let at = 0; at <= 1; at += .002) { const { beat, phase } = strikeBeat(form, at); if (beat > 0 || phase >= contactAt) return at; }
  return 1;
}
