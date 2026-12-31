import type { Entity } from "./ecs";
import { everyFighter } from "./fighter";
import { steer } from "./input";
import { isAttending } from "./presence";
import { routeTo } from "./routes";
import { begin } from "./run";
import { arena, Entering, fighterAt, Position, Ready, Run, Runner, seatOf } from "./schema";
import { now, step } from "./time";

// Before a run for two, the clearing itself is the waiting room. A place beside
// the host is kept for a partner, who walks there without being steered, as
// there are no sticks on a phone yet. The run begins by itself once both are in
// their places and have said that they are ready.
export const partnersPlace = { x: 2.5, z: 3 };
// The ring around the partner's place takes this long to close. Until then
// either of them can still say "not yet".
export const closingSeconds = .9;
// Whatever may be in the way, nobody walks for longer than this.
const longestWalk = 8;

export function sayReady(f: Entity, on: boolean) {
  if (Run.stage.of(arena) !== "waiting" || !Runner.has(f)) return;
  if (on) Ready.ensure(f); else Ready.remove(f);
}
export function gather() {
  if (Run.stage.of(arena) !== "waiting") return;
  const pair = everyFighter();
  for (const f of pair) if (Entering.has(f)) walkUp(f);
  const set = pair.length > 1 && pair.every(f => Ready.has(f) && !Entering.has(f) && isAttending(f));
  Run.closing[arena] = set ? Run.closing[arena] + step : 0;
  if (Run.closing[arena] >= closingSeconds) begin();
}
// How far the ring has closed, from 0 to 1. It is half closed by one of them.
export function ringClosed() {
  const ready = ([0, 1] as const).filter(seat => Ready.has(fighterAt(seat))).length;
  return Math.min(1, .5 * Math.min(1, ready) + .5 * Run.closing[arena] / closingSeconds);
}

function walkUp(f: Entity) {
  const at = Position.at(f), distance = Math.hypot(partnersPlace.x - at.x, partnersPlace.z - at.z);
  if (distance < .3 || now - Entering.since[f] > longestWalk) { Entering.remove(f); return; }
  const way = routeTo(at, partnersPlace), pace = Math.min(1, .16 + distance * .2);
  steer(seatOf(f), way.x * pace, way.y * pace);
}
