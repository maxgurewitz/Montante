import assert from "node:assert/strict";
import { after, before, test } from "node:test";
import { createServer } from "vite";

let server, SnowMap, strips, sheet, mapSize, mapSpan, depthMap, depths, fixtures, fixtureOf;
before(async () => {
  server = await createServer({ server: { middlewareMode: true, hmr: false, ws: false, watch: null }, appType: "custom" });
  ({ SnowMap, strips, sheet, mapSize, mapSpan, depthMap, depths } = await server.ssrLoadModule("/src/snow.ts"));
  ({ fixtures, fixtureOf } = await server.ssrLoadModule("/src/rules/fixtures.ts"));
});
after(async () => { await server?.close(); });

// Stands in for the graphics card, and notes what is wiped and drawn.
function fakeRenderer() {
  const wiped = [];
  let target = null, drawn = 0;
  return { wiped, get drawn() { return drawn; }, autoClear: true, getRenderTarget: () => null, setRenderTarget(t) { target = t; },
    getClearAlpha: () => 1, getClearColor: c => c, setClearColor() {}, clear() { wiped.push(target.scissor.toArray()); }, render() { drawn++; } };
}
const texels = mapSize => new Set(Array.from({ length: mapSize }, (_, i) => i));

test("walking on wipes exactly the snow that comes into the map, across its seam too", () => {
  const texel = mapSpan / mapSize, half = mapSpan / 2, mod = a => (a % mapSize + mapSize) % mapSize;
  for (const [from, to] of [[0, 3], [5, 2], [14, 19], [-18, -13], [31, 33]]) {
    const expected = new Set(), start = to > from ? from + half : to - half;
    for (let i = 0; i < Math.abs(to - from) / texel; i++) expected.add(mod(Math.round(start / texel) + i));
    const found = strips(from, to).flatMap(([at, length]) => Array.from({ length }, (_, i) => at + i));
    assert.ok(found.every(i => i >= 0 && i < mapSize));
    assert.deepEqual(new Set(found), expected);
    assert.equal(found.length, expected.size);
  }
  assert.deepEqual(strips(4, 4), []);
  assert.deepEqual(new Set(strips(0, 500).flatMap(([at, length]) => Array.from({ length }, (_, i) => at + i))), texels(mapSize));
});

test("the map only works when something is new, and keeps old marks", () => {
  const map = new SnowMap(), renderer = fakeRenderer();
  map.update(renderer, 0, 0);
  assert.deepEqual(renderer.wiped.splice(0), [[0, 0, mapSize, mapSize]]);
  map.update(renderer, .3, -.2);
  assert.equal(renderer.wiped.length + renderer.drawn, 0);
  map.stamp("boot", 1, 1, 0, .09, .2, 1);
  map.update(renderer, .3, 0);
  assert.equal(renderer.wiped.length, 0);
  assert.equal(renderer.drawn, 1);
  assert.equal(map.pending, 0);
  map.update(renderer, 2, 0);
  assert.deepEqual(renderer.wiped, [[mapSize / 2, 0, 2 * mapSize / mapSpan, mapSize]]);
  map.dispose();
});

test("a mark on the seam is drawn on both sides, and one out of reach not at all", () => {
  const map = new SnowMap(), count = (x, z) => { const before = map.pending; map.stamp("round", x, z, 0, .5, .5, 1); return map.pending - before; };
  assert.equal(count(5, 5), 1);
  assert.equal(count(.1, 5), 2);
  assert.equal(count(-.1, .1), 4);
  assert.equal(count(40, 0), 0);
  // A crowd cannot overrun it.
  for (let i = 0; i < 500; i++) count(3, 3);
  assert.ok(map.pending <= 256);
  map.dispose();
});

test("the sheets close the ground from the player to the horizon", () => {
  const fine = sheet(0, 10, .1), ring = sheet(9, 32, 1);
  assert.equal(fine.index.count / 3, 2 * 200 * 200);
  assert.equal(ring.index.count / 3, 2 * (64 * 64 - 18 * 18));
});

test("every land has patches of all three depths and no other, laid out by its seed", () => {
  const levels = depths.map(d => Math.round(255 * d / 2));
  for (const seed of [1, 180, 848, -42]) {
    const map = depthMap(seed);
    for (const level of levels) {
      const share = map.filter(b => b === level).length / map.length;
      assert.ok(share > .12 && share < .65, `${share} of ${level} in ${seed}`);
    }
    assert.ok(map.every(b => levels.includes(b)));
    assert.deepEqual(depthMap(seed), map);
    // Patches are broad: few neighbours differ.
    assert.ok(map.filter((b, i) => i % 128 && b !== map[i - 1]).length / map.length < .25);
  }
  assert.notDeepEqual(depthMap(1), depthMap(2));
});

test("an oak's shadow tells its leaves from its wood, and a blow in winter brings down snow", async () => {
  const { growTree } = await server.ssrLoadModule("/src/trees.ts"), { FallingLeaves } = await server.ssrLoadModule("/src/treeCanopy.ts");
  const { winter } = await server.ssrLoadModule("/src/season.ts"), { Vector3 } = await server.ssrLoadModule("three");
  const { shadowSamples, material } = growTree(305, new Vector3());
  const leafy = shadowSamples.filter(s => s.rough < .8);
  assert.ok(leafy.length > 500 && leafy.length < shadowSamples.length);
  assert.ok(leafy.every(s => s.s[2] === .06));
  const falling = new FallingLeaves(0).mesh.material.uniforms;
  assert.equal(material.uniforms.snowCover, winter.cover);
  assert.equal(material.uniforms.snowPowder.value, 0);
  // Each fall of leaves is told whether snow lies on the tree it leaves.
  assert.equal(falling.snowPowder.value, 0);
  assert.equal(falling.snowCover.value, 0);
});

test("it only snows in the review fixture", () => {
  assert.deepEqual(fixtures.filter(f => f.winter).map(f => f.id), ["winter"]);
  assert.ok(!fixtureOf(undefined).winter);
});

test("a change of season runs outwards, and a place takes marks in its snow only once snow lies there", async () => {
  const { SeasonTurn, snowLies, turnArrival, turnSeconds, winter } = await server.ssrLoadModule("/src/season.ts"), season = new SeasonTurn();
  assert.ok(!snowLies(0, 0));
  season.begin(3, -2);
  assert.ok(season.wintry && season.running && winter.cover.value === 1);
  assert.ok(turnArrival(3, -2) < .6 && turnArrival(20, -2) > 2 && turnArrival(400, 0) < 12);
  season.update(3);
  assert.ok(snowLies(3, -2) && !snowLies(30, -2));
  season.hold(1);
  season.update(5);
  assert.equal(season.seconds, 1);
  season.held = false;
  season.update(turnSeconds);
  assert.ok(!season.running && snowLies(30, -2));
  season.begin(0, 0);
  season.update(2);
  assert.ok(!snowLies(0, 0) && snowLies(30, 0));
  season.update(turnSeconds);
  assert.ok(!season.wintry && winter.cover.value === 0 && !snowLies(0, 0));
});

test("nobody comes while the fighter wants to be alone", async () => {
  const { layRun } = await server.ssrLoadModule("/src/rules/run.ts"), { arena, living, Study, Wave } = await server.ssrLoadModule("/src/rules/schema.ts");
  const { nextWave } = await server.ssrLoadModule("/src/rules/waves.ts");
  assert.ok(!fixtureOf("winter").quiet);
  layRun({ seed: 4, players: 1, fixture: "winter", study: { alone: true } });
  nextWave();
  assert.equal(living.enemies.count + Wave.queued[arena], 0);
  Study.alone[arena] = 0;
  nextWave();
  assert.ok(living.enemies.count + Wave.queued[arena] > 0);
});
