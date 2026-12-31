import assert from "node:assert/strict";
import { after, before, test } from "node:test";
import { createServer } from "vite";

let server, CutHeads, fallsFor, ShaderMaterial, Color;
before(async () => {
  server = await createServer({ server: { middlewareMode: true, hmr: false }, appType: "custom" });
  ({ CutHeads, fallsFor } = await server.ssrLoadModule("/src/cutGrass.ts"));
  ({ ShaderMaterial, Color } = await server.ssrLoadModule("three"));
});
after(() => server.close());

const head = { x: 2, z: -3, size: 1.2, phase: 4, gold: .5, at: .4, bendX: .2, bendZ: 0, throwX: 2, throwZ: 1, blood: 0, bloodAt: 0, bloodSince: 0 };

test("a cut head comes down after a moment, later the higher it was", () => {
  const low = fallsFor(.5, 1), high = fallsFor(1.2, 1);
  assert.ok(low > .3 && low < high && high < 1.3, `${low}, ${high}`);
  assert.ok(fallsFor(.5, 2.5) > low);
});

test("a head keeps the stalk it came from, and all of them are gone in the end", () => {
  const heads = new CutHeads(new ShaderMaterial()), { born, plant, bloom } = heads.mesh.geometry.attributes;
  heads.update(0);
  assert.ok(!heads.mesh.visible);
  heads.add(head, 5);
  heads.add({ ...head, flower: new Color(.2, .3, .9) }, 5);
  assert.deepEqual([born.getX(0), born.getY(0), born.getW(0), plant.getY(0)], [2, -3, 5, 4]);
  heads.add({ ...head, bare: true }, 5);
  assert.deepEqual([bloom.getW(0), bloom.getW(1), bloom.getW(2)], [0, 1, -1]);
  heads.update(5.1);
  assert.ok(heads.mesh.visible);
  heads.update(16);
  assert.ok(!heads.mesh.visible);
});

test("many cuts never need more than the pool, and the oldest sink before their place is taken", () => {
  const heads = new CutHeads(new ShaderMaterial()), { geometry } = heads.mesh, { pressed } = geometry.attributes;
  let hasty = 0;
  for (let i = 0; i < 700; i++) {
    const now = i * .05, slot = i % 224;
    if (i >= 224 && pressed.getZ(slot) > now) hasty++;
    heads.add(head, now);
  }
  assert.equal(geometry.instanceCount, 224);
  assert.equal(hasty, 0);
});

test("a head that comes down on a pond floats", () => {
  const heads = new CutHeads(new ShaderMaterial()), { stain } = heads.mesh.geometry.attributes;
  heads.wet = x => x > 10;
  heads.add(head, 1);
  heads.add({ ...head, x: 20 }, 1);
  assert.equal(stain.getW(0), 0);
  assert.ok(stain.getW(1) > .1);
});
