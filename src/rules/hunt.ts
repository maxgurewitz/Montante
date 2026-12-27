import type { Vector3 } from "three";
import type { Entity } from "./ecs";
import { arena, BossStory, living, place } from "./schema";
import { now } from "./time";

// A boss hunts one fighter at a time. It changes its mind only every few
// seconds, so one fighter can draw it off the other, and never mid-attack.
export function bossPrey(committed: boolean, at: Vector3): Entity {
  const story = BossStory.of(arena), able = living.standing.list();
  // With nobody left standing it stays over the last one it caught.
  if (!able.length) return story.prey ||= living.fighters.first;
  if (!able.includes(story.prey)) return story.prey = nearest(able, at);
  if (!committed && able.length > 1 && now > story.decidedUntil) {
    const near = nearest(able, at);
    if (near !== story.prey) story.decidedUntil = now + 5;
    story.prey = near;
  }
  return story.prey;
}
export function nearest(among: readonly Entity[], at: Vector3): Entity {
  let best = Infinity, found = 0;
  for (const e of among) {
    const distance = place(e).distanceToSquared(at);
    if (distance < best) { best = distance; found = e; }
  }
  return found;
}
