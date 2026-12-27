// Rolls that decide what happens in a fight draw from their own stream, so
// the number of sparks or footsteps on screen can never change an outcome.
// The stream restarts at every wave. A run resumed from a checkpoint meets
// the same pack it would have met without the interruption.
let state: number | undefined;

export function seedChance(seed: number, wave: number) {
  state = (Math.imul(seed ^ 0x9e3779b9, 0x85ebca6b) + Math.imul(wave + 1, 0xc2b2ae35)) | 0;
}

export function chance() {
  if (state === undefined) return Math.random();
  state = (state + 0x6d2b79f5) | 0;
  let t = Math.imul(state ^ (state >>> 15), 1 | state);
  t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
  return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
}
