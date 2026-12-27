import assert from "node:assert/strict";
import { test } from "node:test";
import { Texture, TextureLoader } from "three";
import { openRules } from "./rules.support.mjs";

test("spawned and wounded enemies keep valid surface textures through a failed load and retry", async t => {
  const rules = await openRules();
  try {
    const { Figure } = await rules.load("/src/figures.ts");
    const { Chimera } = await rules.load("/src/chimera.ts");
    const requests = [];
    t.mock.method(TextureLoader.prototype, "load", (url, ready, _progress, fail) => {
      const texture = new Texture();
      requests.push({ url, ready, fail, texture });
      return texture;
    });
    t.mock.timers.enable({ apis: ["setTimeout"] });
    // Only a page asks for the full pictures. The room server keeps the previews.
    globalThis.document = {};
    t.after(() => { delete globalThis.document; });
    new rules.Game().enter();
    rules.setInputs([rules.idle()]);
    rules.layRun({ seed: 1, players: 1, fixture: "chimera" });
    // The rules wound their own bare Chimera, and tell the drawn one of the cut.
    const boss = new Chimera(), bull = new Figure(true, 0), { Vector3 } = await import("three");
    const fought = rules.raiseChimera(new Vector3(), 0);
    rules.listen((name, args) => {
      if (name !== "chimeraWound") return;
      const [, { skin, cut, blow, damage }] = args;
      boss.slash(skin, cut, blow, damage);
    });
    try {
      const plate = boss.torso.material.uniforms.creaturePlate;
      const bullPlate = bull.head.node.children[0].material.uniforms.creaturePlate;
      const original = plate.value;
      for (const head of boss.heads) assert.equal(head.mesh.material.uniforms.creaturePlate, plate);
      for (const binding of [plate, bullPlate, boss.torso.material.uniforms.bossHide]) {
        const image = binding.value.image;
        assert.equal(image.data.length, 4 * image.width * image.height);
        assert.ok(image.data.some((v, i) => i % 4 === 0 && v > 60));
        assert.ok(binding.value.generateMipmaps);
      }
      const isPlate = request => request.url.includes("chimera-study");
      const first = requests.filter(isPlate);
      assert.equal(first.length, 1);
      first[0].fail();
      assert.equal(plate.value, original);

      // Wounding a mesh installs its cut shader before the replacement arrives.
      const { Triangle, Plane } = await import("three");
      const mesh = boss.heads[0].mesh, struck = fought.heads[0].mesh, point = struck.getWorldPosition(new Vector3());
      const face = new Triangle(point, point.clone().add(new Vector3(.12, 0, 0)), point.clone().add(new Vector3(0, .12, 0)));
      rules.woundChimera({ point, mesh: struck, head: 0 }, 1, {
        point, plane: new Plane(new Vector3(0, 1, 0), -point.y), travel: new Vector3(0, 0, 1), speed: 12,
      }, face, face, true, "sword", rules.fighterAt(0), rules.nextStrike());
      assert.ok(mesh.material.defines.ENEMY_WOUNDS);
      t.mock.timers.tick(750);
      const retry = requests.filter(isPlate)[1];
      assert.ok(retry && retry.url !== first[0].url);
      retry.ready(retry.texture);
      assert.equal(mesh.material.uniforms.creaturePlate.value, retry.texture);
      assert.equal(boss.heads[1].mesh.material.uniforms.creaturePlate.value, retry.texture);
      assert.equal(boss.torso.material.uniforms.creaturePlate.value, retry.texture);
      assert.ok(bullPlate.value.isDataTexture, "another species still owns its preview");
    } finally {
      rules.listen(undefined);
      boss.dispose();
      bull.dispose();
    }
  } finally { await rules.close(); }
});
