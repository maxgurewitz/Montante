import type { Vector3 } from "three";
import type { Entity } from "./ecs";
import { arena, BossStory, living, Position } from "./schema";
import { now } from "./time";

// A boss hunts one fighter at a time. It changes its mind only every few
// seconds, so one fighter can draw it off the other, and never mid-attack.
export function bossPrey(committed: boolean, at: Vector3): Entity {
  const able = living.standing.list();
  // With nobody left standing it stays over the last one it caught.
  if (!able.length) return BossStory.prey[arena] ||= living.fighters.first;
  if (!able.includes(BossStory.prey[arena])) return BossStory.prey[arena] = nearest(able, at);
  if (!committed && able.length > 1 && now > BossStory.decidedUntil[arena]) {
    const near = nearest(able, at);
    if (near !== BossStory.prey[arena]) BossStory.decidedUntil[arena] = now + 5;
    BossStory.prey[arena] = near;
  }
  return BossStory.prey[arena];
}
export function nearest(among: readonly Entity[], at: Vector3): Entity {
  let best = Infinity, found = 0;
  for (const e of among) {
    const distance = Position.at(e).distanceToSquared(at);
    if (distance < best) { best = distance; found = e; }
  }
  return found;
}
