import assert from "node:assert/strict";
import { after, before, test } from "node:test";
import { createServer } from "vite";

let server, DayNightCycle;
before(async () => {
  server = await createServer({ server: { middlewareMode: true, hmr: false, ws: false, watch: null }, appType: "custom" });
  ({ DayNightCycle } = await server.ssrLoadModule("/src/dayNight.ts"));
});
after(() => server?.close());

const late = (from, to) => Math.abs((to - from + 36) % 24 - 12);
// How fast the shadows swing at most, in metres for each metre of height (it was 20 a
// second once), and how long until the clock is there.
function kill(from, to, hz = 60) {
  const cycle = new DayNightCycle();
  cycle.setHour(from);
  let fastest = 0, seconds = 0;
  while (late(cycle.hour, to) > .02 && seconds < 60) {
    const was = cycle.shadowSlope.clone();
    cycle.approachHour(to, 1 / hz);
    fastest = Math.max(fastest, was.distanceTo(cycle.shadowSlope) * hz);
    seconds += 1 / hz;
  }
  return { fastest, seconds };
}

test("no kill sends the shadows racing over whatever lies on the ground", () => {
  for (const hz of [30, 60, 120]) for (const [from, to] of [[18.25, 18.35], [18.35, 18.87], [18.87, 19.38], [17.65, 18.35], [5, 5.6], [5.4, 5.75], [5.75, 5.9]]) {
    const { fastest, seconds } = kill(from, to, hz);
    assert.ok(fastest < 1.2, `${from} to ${to}: ${fastest} a second`);
    assert.ok(seconds < 20, `${from} to ${to}: ${seconds} s`);
  }
});

test("by day the clock is as quick as ever, and it also stands still", () => {
  assert.ok(kill(12, 12.3).seconds < 1.6);
  const cycle = new DayNightCycle();
  cycle.setHour(18.5);
  cycle.approachHour(18.5, 1 / 60);
  assert.equal(cycle.hour, 18.5);
});
