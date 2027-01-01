import type { Entity } from "./ecs";
import { Luck } from "./schema";

// Each entity rolls its own dice. When the browser's guess about one fight
// was wrong, every other fight still rolls what it rolled before.
const scatter = (a: number, b: number) => (Math.imul(a ^ 0x9e3779b9, 0x85ebca6b) + Math.imul(b + 1, 0xc2b2ae35)) | 0;

// The ground of the run that follows this one, for two browsers that have to
// agree on it.
export const nextGround = (seed: number, played: number) => scatter(seed, played);
export function giveLuck(e: Entity, seed: number, salt: number) {
  Luck.add(e, { state: scatter(scatter(seed, salt), e) });
}
// A number from 0 up to 1.
export function roll(e: Entity) {
  const state = Luck.state[e] = (Luck.state[e] + 0x6d2b79f5) | 0;
  let t = Math.imul(state ^ (state >>> 15), 1 | state);
  t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
  return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
}
