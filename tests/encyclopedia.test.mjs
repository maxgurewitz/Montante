import assert from "node:assert/strict";
import { test } from "node:test";
import { readFileSync } from "node:fs";
import { createServer } from "vite";
import { sceneIds } from "../tools/encyclopedia/source.mjs";

const server = await createServer({ server: { middlewareMode: true, hmr: false, watch: null }, appType: "custom", logLevel: "error", optimizeDeps: { noDiscovery: true } });
test.after(() => server.close());
const { enemyWords, entries, hasControls, howTo } = await server.ssrLoadModule("/src/encyclopedia/entries.ts");

test("every entry has a scene, and the recorder finds them all", () => {
  const ids = entries.map(e => e.id), scenes = readFileSync(new URL("../tools/encyclopedia/scenes.ts", import.meta.url), "utf8");
  assert.equal(new Set(ids).size, ids.length);
  assert.deepEqual(sceneIds(), ids);
  for (const id of ids) assert.match(scenes, new RegExp(`^  "?${id}"?: \\{`, "m"), id);
});

test("nobody is told to use controls they don't have", () => {
  for (const entry of entries) {
    assert.doesNotMatch(howTo(entry, "touch"), /space|click|mouse|WASD/i, entry.id);
    assert.doesNotMatch(howTo(entry, "desktop"), /\btap|flick|stick\b/i, entry.id);
  }
});

test("enemies get a short story, everything else gets instructions", () => {
  for (const { id, kind, about, how } of entries) {
    assert.equal(!how, kind === "enemy", id);
    if (kind === "enemy") assert.ok(about.split(/\s+/).length <= enemyWords, id + " is too long");
  }
});

test("controls are drawn only for entries that have some of their own", () => {
  const without = entries.filter(e => !hasControls(e));
  assert.deepEqual(without.filter(e => e.kind !== "enemy").map(e => e.id), ["feathered-moccasins", "sanguine-amethyst", "grafted-point", "dog-collar"]);
  assert.ok(entries.every(e => e.kind !== "enemy" || !hasControls(e)));
});
