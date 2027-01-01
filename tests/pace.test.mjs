import assert from "node:assert/strict";
import { test } from "node:test";
import { createServer } from "vite";

test("work behind the title is done piece by piece, and only when it is its turn", async t => {
  const server = await createServer({ server: { middlewareMode: true, hmr: false, ws: false, watch: null }, appType: "custom" });
  t.after(() => server.close());
  const { Pace } = await server.ssrLoadModule("/src/pace.ts");
  const pace = new Pace({ fenceSync: () => null, flush() {}, deleteSync() {}, isContextLost: () => false });
  const list = Array.from({ length: 20 }, (_, i) => i), parts = [];
  for await (const few of pace.share(list)) parts.push(few);
  assert.deepEqual(parts.flat(), list);
  assert.ok(parts[0].length > 1, "the loading screen takes several at once");

  let calm = true, waited = 0;
  pace.turn = async () => { while (!calm) { waited++; await new Promise(done => setTimeout(done, 1)); } };
  const seen = [];
  for await (const few of pace.share(list)) {
    assert.ok(calm && few.length === 1);
    seen.push(...few);
    // A fight begins, and ends a little later.
    if (seen.length === 7) { calm = false; setTimeout(() => { assert.equal(seen.length, 7); calm = true; }, 30); }
  }
  assert.deepEqual(seen, list);
  assert.ok(waited);
});
