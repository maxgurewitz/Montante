import assert from "node:assert/strict";
import { after, before, test } from "node:test";
import { openSeeds, pick } from "../tools/find_seed.mjs";

let seeds;
before(async () => { seeds = await openSeeds(); });
after(() => seeds.close());

test("it finds worlds that begin as asked", () => {
  const wish = { items: ["dog-collar"], without: ["feather-cloak"], partnerItems: ["dog-collar"], season: "spring", pond: 25 };
  const found = seeds.find(wish, { count: 2 });
  assert.equal(found.length, 2);
  for (const world of found.map(seeds.describe)) {
    assert.ok(world.items.includes("dog-collar") && !world.items.includes("feather-cloak") && world.partnerItems.includes("dog-collar"));
    assert.equal(world.season, "spring");
    assert.ok(world.pond <= 25);
  }
  // The amethyst is always there, so three others never fit.
  assert.deepEqual(seeds.find({ items: ["dog-collar", "feather-cloak", "grafted-point"] }, { tries: 200 }), []);
});

test("part of a name is enough, unless it fits several", () => {
  assert.equal(pick(seeds.opening, "collar", "gift"), "dog-collar");
  assert.throws(() => pick(seeds.opening, "feather", "gift"), /could be feathered-moccasins or feather-cloak/);
  assert.throws(() => pick(seeds.opening, "wheellock", "gift"), /No gift/);
});
