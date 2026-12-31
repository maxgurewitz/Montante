import assert from "node:assert/strict";
import { after, before, mock, test } from "node:test";
import { Texture, TextureLoader } from "three";
import { openRules } from "./rules.support.mjs";

let r, Figure, bestiary, horned, pickFight, Chimera, chimeraLives, grizzlyLives, cyclopsLives, centipedeLives;
before(async () => {
  mock.method(TextureLoader.prototype, "load", () => new Texture());
  r = await openRules();
  ({ Figure } = await r.load("/src/figures.ts"));
  ({ bestiary } = await r.load("/src/bestiary.ts"));
  ({ horned } = await r.load("/src/rules/fixtures.ts"));
  ({ pickFight } = await r.load("/src/rules/waves.ts"));
  ({ Chimera } = await r.load("/src/chimera.ts"));
  ({ chimeraLives } = await r.load("/src/rules/chimera.ts"));
  ({ grizzlyLives } = await r.load("/src/rules/grizzly.ts"));
  ({ cyclopsLives } = await r.load("/src/rules/cyclops.ts"));
  ({ centipedeLives } = await r.load("/src/rules/centipede.ts"));
});
after(async () => { mock.restoreAll(); await r?.close?.(); });

const grains = root => {
  const found = [];
  root.traverse(node => {
    const grain = node.geometry?.getAttribute("hornGrain");
    if (!grain) return;
    // Whatever has horn on it is told so, and only that.
    if (node.name !== "loose") assert.equal(node.material.defines.HORN_GRAIN, 1);
    for (let i = 0; i < grain.count; i++) if (grain.getW(i)) found.push([grain.getX(i), grain.getY(i), grain.getZ(i), grain.getW(i)]);
  });
  return found;
};
const kindOf = w => Math.floor(w / 2), tipOf = w => w - 2 * kindOf(w);
test("horns, teeth and claws say which way they grow and where their tip is", () => {
  const has = (root, name, kinds) => {
    const all = grains(root);
    for (const kind of kinds) {
      const some = all.filter(([, , , w]) => kindOf(w) === kind), tips = some.map(([, , , w]) => tipOf(w));
      assert.ok(some.length > 20, `${name} has ${some.length} bits of kind ${kind}`);
      assert.ok(Math.min(...tips) < .3 && Math.max(...tips) > .7, `${name}, kind ${kind}: ${Math.min(...tips)} to ${Math.max(...tips)}`);
      for (const [x, y, z] of some) assert.ok(Math.abs(Math.hypot(x, y, z) - 1) < .01);
    }
  };
  const figure = species => new Figure(true, bestiary.findIndex(kind => kind.species === species)).root;
  for (const [species, kinds] of [["folk-goat", [1, 2]], ["folk-wolf", [2, 3]], ["folk-hyena", [2, 3]], ["folk-crocodile", [2, 3]], ["bull", [1, 2]], ["jackal", [2]]]) has(figure(species), species, kinds);
  has(new Chimera().root, "chimera", [1, 2]);
});

test("in the study everybody stands still in the sun until they are let loose", () => {
  const game = new r.Game().enter();
  r.setInputs([r.idle()]);
  r.layRun({ seed: 5, players: 1, fixture: "horns", study: { still: true } });
  const step = n => { for (let i = 0; i < n; i++) { game.enter(); r.Health.left[r.fighterAt(0)] = 100; r.advance([{ ...r.idle(), acts: [] }]); } };
  r.advance([{ ...r.idle(), acts: [{ k: "begin" }] }]);
  const pack = () => r.living.enemies.list().map(e => bestiary[r.Enemy.form[e]].species.replace("folk-", "")), places = () => r.living.enemies.list().map(e => r.Position.at(e).toArray());
  assert.deepEqual(pack(), [...horned]);
  const before = places();
  step(120);
  assert.deepEqual(places(), before);
  pickFight("goat", 3);
  assert.deepEqual(pack(), ["goat", "goat", "goat"]);
  const stood = places();
  r.Study.still[r.arena] = 0;
  step(120);
  assert.notDeepEqual(places(), stood);
  r.Study.still[r.arena] = 1;
  for (const [boss, lives] of [["chimera", chimeraLives], ["grizzly", grizzlyLives], ["cyclops", cyclopsLives], ["centipede", centipedeLives]]) {
    pickFight(boss, 1);
    step(30);
    assert.ok(lives(), boss);
    assert.equal(r.living.enemies.count, 0);
  }
});
