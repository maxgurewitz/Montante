import assert from "node:assert/strict";
import { after, before, test } from "node:test";
import { createServer } from "vite";
import { Vector3, Vector4 } from "three";

let server, LawnGrid, SoilField, soilSampler, meadowDensity, turfCover;
before(async () => {
  server = await createServer({ server: { middlewareMode: true, hmr: false, ws: false, watch: null }, appType: "custom" });
  ({ LawnGrid } = await server.ssrLoadModule("/src/lawn.ts"));
  ({ SoilField, soilSampler, meadowDensity, turfCover } = await server.ssrLoadModule("/src/soil.ts"));
});
after(async () => { await server?.close(); });

function land(seed) {
  const cover = new SoilField(seed);
  return { cover, samplePatches: soilSampler(cover).samplePatches };
}
function clumps(grid) {
  const found = [];
  for (const { plant, track, geometry } of grid.tiles.values()) for (let i = 0; i < geometry.instanceCount; i++)
    found.push({ x: plant.getX(i), z: plant.getY(i), height: plant.getZ(i), bend: [track.getX(i), track.getY(i)] });
  return found.sort((a, b) => a.x - b.x || a.z - b.z);
}

test("short grass grows only on turf, stays short and leaves room for the tall stands", () => {
  const seed = 180, stand = [10, 3], site = land(seed), grid = new LawnGrid(seed, site);
  grid.stream(...stand);
  const all = clumps(grid), field = new Vector4(), patch = new Vector3();
  assert.ok(all.length > 2000, `clumps: ${all.length}`);
  let shaded = 0;
  for (const { x, z, height } of all) {
    site.cover.sample(x, z, field);
    site.samplePatches(x, z, field, patch);
    assert.ok(turfCover(field, patch) > 0);
    assert.ok(height > .03 && height <= .5);
    if (meadowDensity(seed, field, patch, x, z) > .9) shaded++;
  }
  assert.ok(shaded < all.length * .1);
});

test("the same short grass grows back after its tiles were used elsewhere", () => {
  const grid = new LawnGrid(180, land(180));
  grid.stream(7, 3);
  const before = clumps(grid);
  grid.press(new Vector3(7, 0, 3), 0, -4, 1, 1, 1);
  grid.stream(180, -90);
  assert.notDeepEqual(clumps(grid), before);
  grid.stream(7, 3);
  assert.deepEqual(clumps(grid), before);
});

test("a boot folds the clumps under it away from its centre, across tile borders", () => {
  const lush = { cover: { sample: (_x, _z, out) => out.set(.72, 0, .5, .5) }, samplePatches: (_x, _z, _field, out) => out.set(.85, .3, 0) };
  const grid = new LawnGrid(180, lush);
  grid.stream(0, 0);
  // Any corner of four tiles that no tall stand has thinned out.
  const near = ([a, b]) => clumps(grid).filter(({ x, z }) => Math.hypot(x - a, z - b) < .3).length;
  const [cx, cz] = [-8, -4, 0, 4, 8].flatMap(x => [-8, -4, 0, 4, 8].map(z => [x, z])).sort((a, b) => near(b) - near(a))[0], at = new Vector3(cx, 0, cz);
  grid.press(at, 0, 0, .6, 1, 1);
  const quadrants = new Set();
  for (const { x: px, z: pz, bend: [u, v] } of clumps(grid)) {
    const x = px - cx, z = pz - cz, d = Math.hypot(x, z), bent = Math.hypot(u, v);
    if (d >= .6) assert.equal(bent, 0);
    else if (d < .3) {
      assert.ok(bent > .4 && u * x + v * z > 0);
      quadrants.add(`${x < 0},${z < 0}`);
    }
  }
  assert.equal(quadrants.size, 4);
  const folded = clumps(grid);
  grid.press(at, 0, 0, .6, .2, 1.1);
  assert.deepEqual(clumps(grid), folded, "a lighter touch leaves them down");
});

test("drops speckle only the blades they fall on, pools soak from below, and new tiles are clean", () => {
  const grid = new LawnGrid(180, land(180)), marked = () => [...grid.tiles.values()].flatMap(({ plant, blood, geometry }) =>
    Array.from({ length: geometry.instanceCount }, (_, i) => ({ x: plant.getX(i), z: plant.getY(i), speckled: blood.getX(i), soaked: blood.getY(i), at: blood.getZ(i), teal: blood.getW(i) })))
    .filter(c => c.speckled || c.soaked);
  grid.stream(7, 3);
  const [{ x, z }] = clumps(grid).filter(c => Math.hypot(c.x - 7, c.z - 3) < 3), p = new Vector3(x, 0, z);
  grid.bleed(p, .03, 0, 5);
  assert.ok(marked().length && marked().every(c => Math.hypot(c.x - x, c.z - z) < .25 && c.speckled > 0 && !c.soaked && c.at === 5 && !c.teal));
  const first = Math.max(...marked().map(c => c.speckled));
  for (let i = 0; i < 20; i++) grid.bleed(p, .03, .03, 6, "teal");
  assert.equal(Math.max(...marked().map(c => c.soaked)), 1);
  assert.equal(Math.max(...marked().map(c => c.speckled)), first);
  assert.ok(marked().some(c => c.teal));
  grid.stream(200, 200);
  grid.stream(7, 3);
  assert.equal(marked().length, 0);
});

test("the light bake gives tips more sun than crowns, and crowns more from a high sun", async () => {
  const { bakedBytes, canopySize: n } = await server.ssrLoadModule("/src/lightingBake.ts"), light = bakedBytes("lawn", 2 * n * n);
  const sun = (up, height) => light[2 * (height * n + up)];
  for (const up of [6, 16, 31]) assert.ok(sun(up, 20) > sun(up, 0) + 60);
  assert.ok(sun(31, 0) > sun(6, 0) + 60);
});

test("across many lands grass covers more ground than plain dirt, which never vanishes", () => {
  const field = new Vector4(), stand = new Vector3();
  let turf = 0, dirt = 0, lush = 0;
  for (let seed = 1; seed <= 20; seed++) {
    const { cover, samplePatches } = land(seed * 7919);
    for (let x = -30; x < 30; x += 3) for (let z = -30; z < 30; z += 3) {
      cover.sample(x, z, field);
      samplePatches(x, z, field, stand);
      const sod = turfCover(field, stand), gravel = Math.min(1, Math.max(0, (field.y - .49) / .19)) * stand.z;
      turf += sod / 8000; lush += sod * (stand.x > .45) / 8000; dirt += (1 - sod) * (1 - gravel) / 8000;
    }
  }
  assert.ok(turf > .5 && dirt > .2 && dirt < .4, `${turf} turf, ${dirt} dirt`);
  assert.ok(lush > .7 * turf);
});
