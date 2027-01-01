import assert from "node:assert/strict";
import { test } from "node:test";
import { Triangle, Vector3 } from "three";
import { createServer } from "vite";

const server = await createServer({ server: { middlewareMode: true, hmr: false, ws: false, watch: null }, appType: "custom", optimizeDeps: { noDiscovery: true } });
const { nearPatch } = await server.ssrLoadModule("/src/sever.ts");
await server.close();

test("the quick answer to what a blade has reached is the right one", () => {
  let seed = 5;
  const any = (size = 1) => ((seed = seed * 16807 % 2147483647) / 2147483647 - .5) * 2 * size, spot = size => new Vector3(any(size), any(size), any(size));
  const closest = new Vector3(), told = [0, 0];
  for (let i = 0; i < 300; i++) {
    const patch = new Triangle(spot(1), spot(1), spot(1));
    // A blade that hardly moves sweeps almost nothing.
    if (i % 10 === 0) patch.c.copy(patch.a).lerp(patch.b, .5);
    if (i % 30 === 0) patch.b.copy(patch.a);
    const near = nearPatch(patch, .14);
    for (let j = 0; j < 200; j++) {
      const p = spot(1.2), expected = patch.closestPointToPoint(p, closest).distanceTo(p) < .14;
      assert.equal(near(p), expected, `${i} ${j}`);
      told[+expected]++;
    }
  }
  assert.ok(told.every(n => n > 1000), `${told}`);
});
