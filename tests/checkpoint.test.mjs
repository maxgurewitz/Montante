import assert from "node:assert/strict";
import { after, before, test } from "node:test";
import { openRules } from "./rules.support.mjs";

let rules, readCheckpoint;
before(async () => {
  rules = await openRules();
  ({ readCheckpoint } = await rules.load("/src/checkpoint.ts"));
  new rules.Game().enter();
});
after(() => rules?.close());

// The arena's own dice decide who comes in a wave, and when.
const seedChance = (seed, wave) => rules.giveLuck(rules.arena, seed, wave);
const chance = () => rules.roll(rules.arena);

const save = { version: 1, seed: -7, wave: 6, stage: "fight", health: 42.5, kills: 31, played: 90210,
  owned: ["gale-gloves"], defeated: ["chimera"], lastBoss: "chimera" };

test("a saved run survives the round trip", () => {
  assert.deepEqual(readCheckpoint(JSON.stringify(save)), save);
});
test("damaged, foreign and finished runs are ignored", () => {
  for (const text of [null, "", "{", "null", "[]", "{}"]) assert.equal(readCheckpoint(text), undefined);
  for (const change of [{ version: 2 }, { wave: 0 }, { wave: 1.5 }, { health: 0 }, { health: 101 }, { seed: "x" },
    { stage: "boss" }, { owned: "all" }, { kills: -1 }, { played: -1 }, { played: 1.5 }])
    assert.equal(readCheckpoint(JSON.stringify({ ...save, ...change })), undefined, JSON.stringify(change));
});
test("a shared run keeps both halves", () => {
  const pair = { ...save, partner: { health: 40, owned: ["feather-cloak"] } };
  assert.deepEqual(readCheckpoint(JSON.stringify(pair)), pair);
  for (const partner of [null, {}, { health: 0, owned: [] }, { health: 50 }])
    assert.equal(readCheckpoint(JSON.stringify({ ...save, partner })), undefined, JSON.stringify(partner));
});
test("a run saved before play was counted has none", () => {
  const { played, ...old } = save;
  assert.deepEqual(readCheckpoint(JSON.stringify(old)), { ...old, played: 0 });
});
test("retired gifts are dropped without losing the run", () => {
  const read = readCheckpoint(JSON.stringify({ ...save, owned: ["gale-gloves", "old-boots", "gale-gloves"], defeated: ["hydra"], lastBoss: "hydra" }));
  assert.deepEqual(read.owned, ["gale-gloves"]);
  assert.deepEqual(read.defeated, []);
  assert.equal(read.lastBoss, undefined);
});
test("a wave rolls the same way every time, and unlike its neighbours", () => {
  const rolls = (seed, wave) => { seedChance(seed, wave); return Array.from({ length: 50 }, chance); };
  assert.deepEqual(rolls(7189, 4), rolls(7189, 4));
  assert.notDeepEqual(rolls(7189, 4), rolls(7189, 5));
  assert.notDeepEqual(rolls(7189, 4), rolls(7190, 4));
  const many = Array.from({ length: 4000 }, chance);
  assert.ok(many.every(n => n >= 0 && n < 1));
  assert.ok(Math.abs(many.reduce((a, b) => a + b) / many.length - .5) < .03);
});
