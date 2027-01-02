import assert from "node:assert/strict";
import { test } from "node:test";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createServer } from "vite";
import { filmedIds, sceneIds, strayClips } from "../tools/encyclopedia/source.mjs";

const server = await createServer({ server: { middlewareMode: true, hmr: false, watch: null }, appType: "custom", logLevel: "error", optimizeDeps: { noDiscovery: true } });
test.after(() => server.close());
const { enemyWords, entries, hasControls, howTo, shown } = await server.ssrLoadModule("/src/encyclopedia/entries.ts");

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
  assert.deepEqual(without.filter(e => e.kind !== "enemy").map(e => e.id), ["feathered-moccasins", "sanguine-amethyst", "berserker-armbands", "grafted-point", "dog-collar"]);
  assert.ok(entries.every(e => e.kind !== "enemy" || !hasControls(e)));
});

test("no film is made for a gift that is put aside", async () => {
  const { pausedGifts } = await server.ssrLoadModule("/src/keeperVisit.ts");
  assert.deepEqual(sceneIds().filter(id => !filmedIds().includes(id)), [...pausedGifts]);
});

test("whatever the normal game doesn't have yet stays out of sight", async () => {
  const { giftIds, pausedGifts } = await server.ssrLoadModule("/src/keeperVisit.ts"), { bossOrder } = await server.ssrLoadModule("/src/bestiary.ts");
  const { bossKinds } = await server.ssrLoadModule("/src/rules/schema.ts"), ids = new Set(shown.map(e => e.id));
  // Everything is written, and only what can be met is shown.
  for (const id of [...giftIds, ...bossKinds]) assert.ok(entries.some(e => e.id === id), id + " has no entry");
  for (const id of giftIds) assert.equal(ids.has(id), !pausedGifts.has(id), id);
  for (const id of bossKinds) assert.equal(ids.has(id), bossOrder.includes(id), id);
});

test("a build leaves out the films of entries that are gone", t => {
  const folder = mkdtempSync(join(tmpdir(), "clips-"));
  t.after(() => rmSync(folder, { recursive: true }));
  for (const file of ["leap.mp4", "leap.jpg", "no-such-move.mp4", "no-such-move.json", "berserker-armbands.mp4"]) writeFileSync(join(folder, file), "");
  assert.deepEqual(strayClips(folder).sort(), ["berserker-armbands.mp4", "no-such-move.json", "no-such-move.mp4"]);
  assert.deepEqual(strayClips(join(folder, "nowhere")), []);
});
