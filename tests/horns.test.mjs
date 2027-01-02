import assert from "node:assert/strict";
import { after, before, mock, test } from "node:test";
import { Texture, TextureLoader } from "three";
import { openRules } from "./rules.support.mjs";

let r, Figure, bestiary, Chimera;
before(async () => {
  mock.method(TextureLoader.prototype, "load", () => new Texture());
  r = await openRules();
  ({ Figure } = await r.load("/src/figures.ts"));
  ({ bestiary } = await r.load("/src/bestiary.ts"));
  ({ Chimera } = await r.load("/src/chimera.ts"));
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
  for (const [species, kinds] of [["goat", [1, 2]], ["wolf", [2, 3]], ["hyena", [2, 3]], ["crocodile", [2, 3]], ["bull", [1, 2]], ["jackal", [2]]]) has(figure(species), species, kinds);
  has(new Chimera().root, "chimera", [1, 2]);
});
