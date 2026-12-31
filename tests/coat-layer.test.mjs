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

test("neither boss loses its coat: every skin says how much of its painted locks is drawn", async () => {
  const { Chimera } = await r.load("/src/chimera.ts"), { Grizzly } = await r.load("/src/grizzly.ts"), { BeastHair } = await r.load("/src/beastHair.ts");
  const locks = boss => {
    const shares = [];
    boss.root.traverse(({ material, geometry }) => {
      const finish = geometry?.getAttribute?.("finish");
      if (!finish || !material.defines || !(material.defines.REBUILT_CREATURE || material.defines.GRIZZLY_COAT)) return;
      assert.ok(material.uniforms.paintedLocks, "without a number the shader reads none at all");
      if (finishes({ geometry }).includes(-1)) shares.push(material.uniforms.paintedLocks.value);
    });
    return shares;
  };
  const chimera = locks(new Chimera());
  assert.ok(chimera.length && chimera.every(share => share === 1));
  // The bear wears real hair in place of them, wherever they grew.
  const bear = new Grizzly();
  assert.ok(locks(bear).every(share => share === 0));
  let hairs = 0;
  for (const { node } of bear.bones) {
    const skin = node.children[0], hair = BeastHair.of(skin);
    assert.equal(!!hair, finishes(skin).includes(-1), node.name);
    if (!hair) continue;
    hairs += hair.geometry.userData.hairs;
    assert.ok(hair.material.uniforms.cutCenters.value.every(({ w }) => w === 0), "nor does it start out wounded");
    if (skin.material.uniforms.fatSag) assert.equal(hair.material.uniforms.fatSag, skin.material.uniforms.fatSag, "it rides on the fat");
  }
  assert.ok(hairs > 40000 && hairs < 120000, `${hairs} hairs`);
  bear.dispose();
});
