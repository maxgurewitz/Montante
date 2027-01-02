import assert from "node:assert/strict";
import { after, test } from "node:test";
import { createServer } from "vite";

const server = await createServer({ server: { middlewareMode: true }, appType: "custom", logLevel: "silent" });
const { browStart, fallAway, horizon, lookout, setBrow, sightOf } = await server.ssrLoadModule("/src/brow.ts");
after(() => server.close());
const steepness = (d, height) => (height - fallAway(d, 0) - lookout.height) / (d + lookout.back);

test("whatever comes into view rises from behind the horizon, on every slope", () => {
  let before = Infinity;
  for (const bend of [5e-4, .1, .2, .4, .6, 1, 2, 3]) {
    setBrow(0, 0, .02 * bend, 1);
    let land = -Infinity;
    for (let d = 0; d < 120; d += .1) land = Math.max(land, steepness(d, 0));
    // An oak with its crown, tall grass, and flowers, each from where it is first drawn.
    for (const height of [7.2, 1.75, .6]) for (let d = sightOf(height, 0); d < 120; d += .5)
      assert.ok(steepness(d, height) < land + 1e-3, `${height} m at ${d} m, curve ${bend}`);
    assert.ok(sightOf(7.2, 0) + 3.5 < 52, "the trees reach that far");
    assert.ok(horizon() <= before && horizon() > browStart);
    before = horizon();
  }
});

test("without a brow the land is flat", () => {
  setBrow(0, 0, 0, 0);
  assert.equal(fallAway(80, 0), 0);
  assert.equal(sightOf(1, 27), 27);
});
