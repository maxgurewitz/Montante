// Every game moves in steps of the same length, whatever the screen does.
export const ticksPerSecond = 60;
export const step = 1 / ticksPerSecond;

// The time at the start of the tick being played, in ticks and in seconds.
// advance() sets both from the game's own clock before any rule runs.
export let tick = 0;
export let now = 0;
// Counts every tick this machine plays, including one it plays again. What was
// worked out during a tick is only good until this changes.
export let pass = 0;
export function setTime(count: number) {
  pass++;
  tick = count;
  now = count / ticksPerSecond;
}
