import assert from "node:assert/strict";
import { after, before, mock, test } from "node:test";
import { LOD, Texture, TextureLoader } from "three";
import { openRules } from "./rules.support.mjs";

let r, Figure, Coat, bestiary;
before(async () => {
  mock.method(TextureLoader.prototype, "load", () => new Texture());
  r = await openRules();
  ({ Figure } = await r.load("/src/figures.ts"));
  ({ Coat } = await r.load("/src/coatLayer.ts"));
  ({ bestiary } = await r.load("/src/bestiary.ts"));
});
after(async () => { mock.restoreAll(); await r?.close?.(); });

const drawn = figure => figure.bones.flatMap(({ node }) => {
  const surface = node.children[0], lod = surface.children.find(child => child instanceof LOD);
  return lod ? lod.levels.map(({ object }) => object) : [surface];
});
const finishes = ({ geometry }) => { const { array } = geometry.getAttribute("finish"); return Array.from({ length: array.length / 2 }, (_, i) => array[2 * i]); };

test("the skin of every animal is solid, and its hair is drawn over it once all skin is there", () => {
  // The coats of those drawn anew are in beast-hair.test.mjs.
  for (let form = 0; form < bestiary.length; form++) {
    if (bestiary[form].species.startsWith("folk-")) continue;
    const figure = new Figure(true, form);
    let worn = 0;
    for (const skin of drawn(figure)) {
      const { material } = skin, coats = skin.children.filter(child => child instanceof Coat), pass = material.uniforms.coatPass;
      // Without a number of its own it would be drawn as whatever came before.
      assert.ok(pass, `${bestiary[form].name}: every part says which pass it is`);
      const hairy = finishes(skin).filter(f => f === -1 || f < -8.5).length;
      if (!hairy || material.defines.JACKAL_COAT) { assert.equal(coats.length, 0); assert.equal(pass.value, 0); continue; }
      assert.equal(coats.length, 1);
      const [coat] = coats;
      worn++;
      assert.equal(coat.geometry.instanceCount, hairy);
      assert.equal(coat.material, material, "so that it shares every wound");
      assert.equal(pass.value, 1);
      coat.onBeforeRender();
      assert.equal(pass.value, 2);
      assert.ok(coat.renderOrder > skin.renderOrder);
      coat.onAfterRender();
      assert.equal(pass.value, 1, "and leaves the skin as it was");
    }
    if (!bestiary[form].species.startsWith("croc")) assert.ok(worn, bestiary[form].name + " has hair or feathers");
    figure.dispose();
  }
});
