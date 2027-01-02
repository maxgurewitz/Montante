import assert from "node:assert/strict";
import { after, test } from "node:test";
import { createServer } from "vite";

const server = await createServer({ server: { middlewareMode: true }, appType: "custom", logLevel: "silent" });
const { edges, fallAway, lookout, setBrow, sightOf } = await server.ssrLoadModule("/src/brow.ts");
after(() => server.close());
const steepness = (d, height) => (height - fallAway(d, 0) - lookout.height) / (d + lookout.back);

test("whatever comes into view rises from behind the horizon, wherever that is", () => {
  for (let edge = edges.nearest; edge <= edges.farthest; edge++) {
    setBrow(0, 0, edge, 1);
    let land = -Infinity, horizon = 0;
    for (let d = 0; d < 120; d += .1) if (steepness(d, 0) > land) { land = steepness(d, 0); horizon = d; }
    assert.ok(Math.abs(horizon - edge) < 3, "the land ends where the slider says");
    // An oak with its crown, tall grass, and flowers, each from where it is first drawn.
    for (const height of [7.2, 1.75, .6]) for (let d = sightOf(height, 0); d < 120; d += .5)
      assert.ok(steepness(d, height) < land + 1e-3, `${height} m at ${d} m, edge ${edge}`);
    assert.ok(sightOf(1.75, 0) <= 50.5, "the tall grass reaches that far");
  }
});

test("without a brow the land is flat", () => {
  setBrow(0, 0, undefined, 0);
  assert.equal(fallAway(80, 0), 0);
  assert.equal(sightOf(1, 27), 27);
});
