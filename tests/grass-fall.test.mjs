import assert from "node:assert/strict";
import { after, before, test } from "node:test";
import { createServer } from "vite";
import { Vector3 } from "three";

let server, kinds, grassFall, bentNow;
before(async () => {
  server = await createServer({ server: { middlewareMode: true, hmr: false, ws: false, watch: null }, appType: "custom" });
  const { LawnGrid } = await server.ssrLoadModule("/src/lawn.ts"), { MeadowGrid } = await server.ssrLoadModule("/src/meadow.ts");
  const { tallGive, shortGive, ...module } = await server.ssrLoadModule("/src/grassFall.ts");
  ({ grassFall, bentNow } = module);
  kinds = [["tall", MeadowGrid, tallGive], ["short", LawnGrid, shortGive]];
});
after(async () => { await server?.close(); });

const lush = { cover: { sample: (_x, _z, out) => out.set(.72, 0, .5, .5) }, samplePatches: (_x, _z, _field, out) => out.set(.85, .3, 0) };
const at = new Vector3(1, 0, 1), start = 10;
function field(Grid, falls) {
  grassFall.on = falls;
  const grid = new Grid(7189, lush);
  grid.stream(0, 0);
  return grid;
}
// How far every stalk near the blow is seen to bend, and how far it will.
const stalks = (grid, give, now) => [...grid.tiles.values()].flatMap(({ plant, track, fall, geometry }) =>
  Array.from({ length: geometry.instanceCount }, (_, k) => ({ d: Math.hypot(plant.getX(k) - at.x, plant.getY(k) - at.z), bend: Math.hypot(...bentNow(track, fall, k, now, give)), goal: Math.hypot(track.getX(k), track.getY(k)) })))
  .filter(({ d }) => d < 1.2);
const mean = (all, key) => all.reduce((sum, one) => sum + one[key], 0) / all.length;

test("without the new fall every blade is where it will be at once", () => {
  for (const [, Grid, give] of kinds) {
    const grid = field(Grid, false);
    grid.press(at, 0, 0, 1.28, 1.14, start, 1);
    for (const { bend, goal } of stalks(grid, give, start)) assert.ok(Math.abs(bend - goal) < 1e-6);
    for (const { fall } of grid.tiles.values()) assert.ok(fall.array.every(n => !n));
  }
});

test("a landing runs out through the grass, which goes down in a few pictures and swings a little too far", () => {
  for (const [name, Grid, give] of kinds) {
    const grid = field(Grid, true);
    grid.press(at, 0, 0, 1.28, 1.14, start, 1);
    const after = ms => stalks(grid, give, start + ms / 1000), whole = all => mean(all, "bend") / mean(all, "goal");
    assert.ok(after(0).length > 30);
    assert.ok(whole(after(0)) < 1e-6, `${name} stands when it is touched`);
    const inner = after(50).filter(({ d }) => d < .4), outer = after(50).filter(({ d }) => d > .75);
    assert.ok(whole(inner) > .35 && whole(outer) < .5 * whole(inner), `${name}: ${whole(inner)} within, ${whole(outer)} without`);
    let before = 0;
    for (const ms of [17, 33, 50, 67, 83, 100]) { const now = whole(after(ms)); assert.ok(now > before && now - before < .4, `${name} at ${ms}: ${now}`); before = now; }
    assert.ok(whole(after(170)) > .85, `${name} is down in time`);
    const edge = [120, 150, 180, 210, 240, 270].map(ms => whole(after(ms).filter(({ d }) => d > .8)));
    assert.ok(Math.max(...edge) > 1.03 && Math.max(...edge) < 1.3, `${name} swings to ${Math.max(...edge)}`);
    // It ends as it always did.
    const old = field(Grid, false);
    old.press(at, 0, 0, 1.28, 1.14, start, 1);
    const [now, was] = [grid, old].map(grid => stalks(grid, give, start + .8));
    now.forEach(({ bend }, i) => assert.ok(Math.abs(bend - was[i].bend) < .01));
  }
});

test("a second landing does not raise what lies flat, and steps press it down at any frame rate", () => {
  for (const [name, Grid, give] of kinds) {
    const grid = field(Grid, true);
    grid.press(at, 0, 0, 1.28, 1.14, start, 1);
    const flat = stalks(grid, give, start + .4).map(({ bend }) => bend);
    grid.press(at, 0, 0, 1.6, 1.24, start + .4, 1.6);
    for (const ms of [0, 10, 30, 60]) stalks(grid, give, start + .4 + ms / 1000).forEach(({ bend, d }, i) => assert.ok(d > .5 || bend > flat[i] - .02, `${name} rises`));
    const walked = [30, 60, 120].map(hz => {
      const grid = field(Grid, true);
      for (let i = 0; i <= .1 * hz; i++) grid.press(at, 2, 0, .8, 1, start + i / hz);
      return mean(stalks(grid, give, start + .1).filter(({ d }) => d < .4), "bend");
    });
    assert.ok(Math.min(...walked) > .7 && Math.max(...walked) - Math.min(...walked) < .05, `${name}: ${walked}`);
  }
});
