import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { after, before, test } from "node:test";
import { createServer } from "vite";

let server, readFace, dressFace, heroMesh;
before(async () => {
  server = await createServer({ server: { middlewareMode: true, hmr: false, ws: false, watch: null }, appType: "custom" });
  ({ readFace } = await server.ssrLoadModule("/src/heroFace.ts"));
  ({ dressFace } = await server.ssrLoadModule("/src/livery.ts"));
  const file = readFileSync(new URL("../src/heroFace.bin", import.meta.url));
  heroMesh = () => readFace(new DataView(file.buffer, file.byteOffset, file.byteLength));
});
after(() => server?.close());

test("the new face has two open eyes, level with each other, and fits the old head", () => {
  const { attributes: { center, finish } } = heroMesh().geometry, eyes = [[], []];
  let wide = 0, front = 0, low = 1;
  for (let i = 0; i < center.count; i++) {
    const x = center.getX(i), y = center.getY(i);
    wide = Math.max(wide, Math.abs(x)); front = Math.min(front, center.getZ(i)); low = Math.min(low, y);
    if (finish.getY(i) < .5) eyes[x < 0 ? 0 : 1].push(y);
  }
  const [left, right] = eyes.map(ys => ys.reduce((a, b) => a + b, 0) / ys.length);
  assert.ok(eyes.every(ys => ys.length > 800));
  assert.ok(Math.abs(left - right) < .002, `${left} and ${right}`);
  assert.ok(wide < .105 && front > -.16 && low > -.05, `${wide} ${front} ${low}`);
});

test("the second fighter keeps the eyes, and gets fair skin and brown hair", () => {
  const mesh = heroMesh(), before = mesh.geometry.attributes;
  dressFace(mesh, "bone");
  const { pigment, finish } = mesh.geometry.attributes;
  let brighter = 0, skin = 0;
  for (let i = 0; i < finish.count; i++) {
    const rough = finish.getY(i), was = before.pigment.getX(i), is = pigment.getX(i);
    if (rough < .5) assert.equal(is, was);
    else if (rough < .9) { skin++; if (is > was) brighter++; }
  }
  assert.ok(brighter > .95 * skin);
});
