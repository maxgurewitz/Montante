import assert from "node:assert/strict";
import { after, before, test } from "node:test";
import { createServer } from "vite";

let server, compareCosts;
before(async () => {
  server = await createServer({ server: { middlewareMode: true, hmr: false, ws: false, watch: null }, appType: "custom" });
  ({ compareCosts } = await server.ssrLoadModule("/src/frameCost.ts"));
});
after(() => server?.close());

test("what something costs comes out right on a card that speeds up meanwhile", () => {
  const on = { dear: 1, free: 1 };
  let drawn = 0, seed = 7;
  const noise = () => (seed = seed * 16807 % 2147483647) / 2147483647 - .5;
  // It begins at 8 ms and ends near 5, like a laptop that wakes up.
  const time = () => 5 + 3 * Math.exp(-drawn++ / 60) + .8 * on.dear + .2 * noise() + (drawn % 37 ? 0 : 6);
  const off = part => () => { on[part] = 0; return () => { on[part] = 1; }; };
  const { all, costs } = compareCosts(time, { dear: off("dear"), free: off("free") }, 40);
  assert.ok(Math.abs(costs.dear.ms - .8) < .06, JSON.stringify(costs));
  assert.ok(Math.abs(costs.free.ms) < .06, JSON.stringify(costs));
  assert.ok(costs.dear.give < .15 && costs.free.give < .15, JSON.stringify(costs));
  assert.ok(all > 5.7 && all < 7);
  assert.deepEqual(on, { dear: 1, free: 1 });
});
