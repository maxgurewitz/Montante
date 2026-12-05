import assert from "node:assert/strict";
import { test } from "node:test";
import { Texture, TextureLoader } from "three";
import { createServer } from "vite";

test("spawned and wounded enemies keep valid surface textures through a failed load and retry", async t => {
  const server = await createServer({ server: { middlewareMode: true, hmr: false, ws: false, watch: null }, appType: "custom" });
  try {
    const { Figure } = await server.ssrLoadModule("/src/figures.ts");
    const { Chimera } = await server.ssrLoadModule("/src/chimera.ts");
    const requests = [];
    t.mock.method(TextureLoader.prototype, "load", (url, ready, _progress, fail) => {
      const texture = new Texture();
      requests.push({ url, ready, fail, texture });
      return texture;
    });
    t.mock.timers.enable({ apis: ["setTimeout"] });
    const boss = new Chimera(), bull = new Figure(true, 0);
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
      const { Triangle, Plane, Vector3 } = await import("three");
      const mesh = boss.heads[0].mesh, point = mesh.getWorldPosition(new Vector3());
      const face = new Triangle(point, point.clone().add(new Vector3(.12, 0, 0)), point.clone().add(new Vector3(0, .12, 0)));
      boss.wound({ point, mesh, head: 0 }, 1, {
        point, plane: new Plane(new Vector3(0, 1, 0), -point.y), travel: new Vector3(0, 0, 1), speed: 12,
      }, face, face, true);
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
      boss.dispose();
      bull.dispose();
    }
  } finally { await server.close(); }
});
