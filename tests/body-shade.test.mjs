import assert from "node:assert/strict";
import { after, before, test } from "node:test";
import { Vector3 } from "three";
import { createServer } from "vite";
import { bakeFigure } from "../tools/shade_bake.mjs";

let server, shade, bestiary, Figure;
before(async () => {
  server = await createServer({ server: { middlewareMode: true, hmr: false, ws: false, watch: null }, appType: "custom" });
  shade = await server.ssrLoadModule("/src/bodyShade.ts");
  ({ bestiary } = await server.ssrLoadModule("/src/bestiary.ts"));
  ({ Figure } = await server.ssrLoadModule("/src/figures.ts"));
});
after(() => server?.close());

test("a direction comes back from two small numbers as it was", () => {
  const out = new Vector3();
  for (const at of [[0, 0, 1], [0, 0, -1], [1, 0, 0], [0, -1, 0], [.3, -.5, .8], [-.7, .2, -.6], [-.4, -.4, -.9]]) {
    const n = new Vector3(...at).normalize();
    assert.ok(shade.readFacing(...shade.writeFacing(n), out).angleTo(n) < .02, at.join());
  }
});

test("every shaded part of a dressed fighter and of a beast has a name of its own", () => {
  const hero = new Figure(false, 0);
  for (const fig of [hero, ...bestiary.map((_, form) => new Figure(true, form))]) {
    const parts = [...shade.shadedParts(fig)], keys = parts.map(({ key }) => key);
    assert.ok(parts.length > 12);
    assert.equal(new Set(keys).size, keys.length);
    for (const name of ["head", "spine", "arm-left", "thigh-right"]) assert.ok(keys.some(key => key.includes(`/${name}/`)), name);
  }
});

test("his nose and brow shade his face, his own skin does not, and the file keeps all of it", async () => {
  const hero = new Figure(false, 0), inHead = { ...shade, shadedParts: fig => [...shade.shadedParts(fig)].filter(({ group }) => group === "head") };
  const bake = await bakeFigure(inHead, hero), head = [...inHead.shadedParts(hero)].find(({ key, near }) => near && key.includes("/head/"));
  const { center } = head.mesh.geometry.attributes, { facing, low, high } = bake[head.key];
  assert.equal(facing.length, 2 * center.count);
  const openAround = (x, y, z) => {
    let sum = 0, count = 0;
    for (let i = 0; i < center.count; i++) {
      if (Math.hypot(center.getX(i) - x, center.getY(i) - y, center.getZ(i) - z) > .016) continue;
      for (let k = 0; k < 4; k++) sum += (low[4 * i + k] / 255) ** 2 + (high[4 * i + k] / 255) ** 2;
      count++;
    }
    assert.ok(count > 20, `${count} at ${[x, y, z]}`);
    return 1 - sum / 8 / count;
  };
  const nose = openAround(0, .105, -.136), corner = openAround(.018, .137, -.11);
  assert.ok(nose > .9, `nose ${nose}`);
  assert.ok(corner < nose - .1, `corner of the eye ${corner}`);
  // His locks don't black out his forehead, or his mouth would look lit from below.
  const brow = openAround(0, .165, -.125), cheek = openAround(.035, .095, -.10);
  assert.ok(brow > .75 && brow > cheek - .15, `forehead ${brow}, cheek ${cheek}`);
  // It faces outwards there.
  const n = new Vector3();
  for (let i = 0; i < center.count; i++) if (center.getZ(i) < -.13) assert.ok(shade.readFacing(facing[2 * i], facing[2 * i + 1], n).z < .2);

  const again = shade.unpackShade(shade.packShade(bake));
  assert.deepEqual(Object.keys(again), Object.keys(bake));
  for (const [key, { facing, low, high }] of Object.entries(bake)) {
    assert.deepEqual(again[key].facing, facing); assert.deepEqual(again[key].low, low); assert.deepEqual(again[key].high, high);
  }
});

test("the numbers that the shader gets are those that were baked", () => {
  const fig = new Figure(true, 0), { key, mesh } = [...shade.shadedParts(fig)][0], { count } = mesh.geometry.attributes.center;
  const numbers = (size, from) => Uint8Array.from({ length: count * size }, (_, i) => (from + 37 * i) % 255 + 1);
  const baked = { facing: numbers(2, 3), low: numbers(4, 90), high: numbers(4, 211) };
  shade.wearShade(fig, { [key]: baked });
  const { shadeFacing, shadeAround } = mesh.geometry.attributes;
  assert.deepEqual(shadeFacing.array, baked.facing);
  for (let i = 0; i < count; i++) for (let side = 0; side < 8; side++) {
    const pair = shadeAround.array[4 * i + (side >> 1)], got = side & 1 ? pair >> 8 : pair & 255;
    assert.equal(got, side < 4 ? baked.low[4 * i + side] : baked.high[4 * i + side - 4]);
  }
});

test("bodies look for their shade where the shadows are drawn, and the sun goes from minute to minute without a jump", async () => {
  const { shadowProjection } = await server.ssrLoadModule("/src/cloudLight.ts"), { minuteAt, minuteStride } = await server.ssrLoadModule("/src/atmosphereCycle.ts");
  const before = shadowProjection.value;
  // The sky brings a slant of its own, after the bodies were told of the picture.
  shade.castOnBodies({ mask: null, origin: { x: 0, y: 0 }, span: 64, sun: new Vector3(0, 1, 0) });
  shadowProjection.value = { x: 3, y: 1 };
  try { assert.equal(shade.bodyShade.value.slope, shadowProjection.value); } finally { shadowProjection.value = before; }
  const rows = Float32Array.from({ length: 1440 * minuteStride }, (_, i) => Math.floor(i / minuteStride)), out = new Float32Array(minuteStride);
  assert.equal(minuteAt(rows, 18, out)[0], 1080);
  assert.ok(Math.abs(minuteAt(rows, 18 + .25 / 60, out)[11] - 1080.25) < .001);
  // From the last minute of the day to the first.
  assert.ok(Math.abs(minuteAt(rows, 24 - .5 / 60, out)[0] - 1439 / 2) < .1);
});
