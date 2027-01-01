import assert from "node:assert/strict";
import { after, before, test } from "node:test";
import { createServer } from "vite";
import { Vector3, BoxGeometry } from "three";

let server, places, Animals, luck, Batch, PondLayout, heightOver, SoilField, soilSampler, LawnGrid, Gore, stoneSunk;
before(async () => {
  server = await createServer({ server: { middlewareMode: true, hmr: false, ws: false, watch: null }, appType: "custom" });
  places = await server.ssrLoadModule("/src/wild/places.ts");
  ({ Animals, luck } = await server.ssrLoadModule("/src/wild/animals.ts"));
  ({ Batch } = await server.ssrLoadModule("/src/wild/batch.ts"));
  ({ PondLayout } = await server.ssrLoadModule("/src/pondField.ts"));
  ({ SoilField, soilSampler } = await server.ssrLoadModule("/src/soil.ts"));
  ({ LawnGrid } = await server.ssrLoadModule("/src/lawn.ts"));
  ({ Gore } = await server.ssrLoadModule("/src/wild/gore.ts"));
  ({ stoneSunk } = await server.ssrLoadModule("/src/wild/room.ts"));
  ({ heightOver } = await server.ssrLoadModule("/src/wild/sweep.ts"));
});
after(async () => { await server?.close(); });

const oak = { x: 3, z: 3, turn: 1, scale: 1, model: 0 };
function land(seed) {
  const ponds = new PondLayout(seed), depth = (x, z) => ponds.depth(x, z);
  return { seed, depth, *oaks(x, z, span) { if (oak.x >= x && oak.x < x + span && oak.z >= z && oak.z < z + span) yield oak; } };
}
const cells = 6;
function everything(seed) {
  const all = Object.fromEntries(places.sorts.map(sort => [sort, []])), site = land(seed);
  for (let i = -cells; i < cells; i++) for (let j = -cells; j < cells; j++) {
    const found = places.placesIn(site, i, j);
    for (const sort of places.sorts) for (let k = 0; k < found[sort].length; k += places.width) all[sort].push(found[sort].slice(k, k + places.width));
  }
  return { all, site };
}

test("a seed always grows the same reeds, stones and ferns", () => {
  const site = land(41);
  assert.deepEqual(places.placesIn(site, 1, -2), places.placesIn(land(41), 1, -2));
  assert.deepEqual(places.placesIn(site, 0, 0), places.placesIn(site, 0, 0));
});

test("reeds and lilies keep to the ponds, and woodland plants to dry ground", () => {
  for (const seed of [7, 41, 902]) {
    const { all, site } = everything(seed), reeds = all.blades.filter(([,,,, kind]) => kind < places.tuft);
    assert.ok(reeds.length > 40, `reeds: ${reeds.length}`);
    for (const [x, z,,,, , wet] of reeds) {
      const d = site.depth(x, z);
      assert.ok(d > -.7 && d < 1.5);
      assert.equal(wet, Number(d > 0));
    }
    for (const [x, z] of all.pads) assert.ok(site.depth(x, z) >= .55);
    for (const sort of ["ferns", "caps", "acorns"]) for (const [x, z] of all[sort]) assert.ok(site.depth(x, z) < 0);
    assert.ok(all.ferns.length && all.caps.length && all.acorns.length && all.roots.length === 1);
  }
});

test("stones stay low enough to step over", () => {
  const { all } = everything(41);
  assert.ok(all.stones.length > 10);
  for (const [,, radius,, height] of all.stones) assert.ok(height > 0 && height < .4 && height < .8 * radius);
  const [x, z,,, height] = all.stones[0], flat = all.stones[0];
  assert.ok(places.stoneTop(flat, x, z) > .9 * height);
  assert.equal(places.stoneTop(flat, x + 3, z), 0);
});

test("no grass grows through a stone, and its own tufts stand close around it", () => {
  const { all } = everything(41), dry = all.stones.filter(stone => stone[7] > 0), stone = dry[0];
  assert.ok(places.inStone(stone, stone[0], stone[1]));
  assert.ok(!places.inStone(stone, stone[0] + stone[2] + .1, stone[1]));
  const [x, z, radius] = stone, close = all.blades.filter(blade => Math.hypot(blade[0] - x, blade[1] - z) < 1.3 * radius + .05);
  assert.ok(close.filter(blade => !places.inStone(stone, blade[0], blade[1], .04)).length > 5);
  const lawn = seed => {
    const cover = new SoilField(180), grid = new LawnGrid(180, { cover, samplePatches: soilSampler(cover).samplePatches });
    cover.stone = seed;
    grid.stream(10, 3);
    return [...grid.tiles.values()].flatMap(({ plant, count }) => Array.from({ length: count }, (_, k) => [plant.getX(k), plant.getY(k)]));
  };
  const near = ([px, pz]) => Math.hypot(px - 10, pz - 3) < 3, open = lawn(), left = lawn((px, pz) => near([px, pz]));
  assert.ok(open.some(near));
  assert.deepEqual(left, open.filter(place => !near(place)));
});

test("blood is drawn only when it lands, stays while you are near and is forgotten far away", () => {
  const drawn = [], renderer = { autoClear: true, getRenderTarget: () => null, setRenderTarget() {}, getClearColor: color => color, getClearAlpha: () => 1, setClearColor() {},
    clear: () => drawn.push("clear"), render: scene => drawn.push(scene.children[0].geometry.instanceCount) };
  const gore = new Gore(), next = (x, z) => { drawn.length = 0; gore.update(renderer, x, z); return [...drawn]; };
  next(0, 0);
  assert.deepEqual(next(0, 0), []);
  gore.add(5, 5, .1, 1);
  assert.deepEqual(next(0, 0), [1]);
  assert.deepEqual(next(3, 0), []);
  // Across the edge of the map it is drawn on both sides.
  gore.add(36, 5, .1, 1);
  assert.deepEqual(next(30, 0).filter(what => what !== "clear"), [2]);
  assert.ok(next(80, 0).every(what => what === "clear"));
  gore.fade(1);
  assert.equal(gore.uniforms.bloodShow.value, 0);
  assert.equal(next(80, 0)[0], "clear");
  gore.dispose();
});

test("a batch draws what it is given and grows when it has to", () => {
  const batch = new Batch(new BoxGeometry(), ["spot", "kind"], 2), one = Float32Array.from({ length: 8 }, (_, i) => i);
  batch.fill([one, one, one]);
  assert.equal(batch.geometry.instanceCount, 3);
  assert.equal(batch.geometry.getAttribute("kind").getX(2), 4);
  batch.fill([]);
  assert.equal(batch.geometry.instanceCount, 0);
});

test("a sword passes over a plant at the height of its sweep", () => {
  const at = (x, y, z) => new Vector3(x, y, z);
  assert.ok(Math.abs(heightOver(at(0, .2, 0), at(0, .6, 2), at(2, .2, 0), at(2, .6, 2), 1, 1) - .4) < 1e-6);
  assert.equal(heightOver(at(0, .2, 0), at(0, .6, 2), at(2, .2, 0), at(2, .6, 2), 3, 1), undefined);
});

// ---- The animals, on a land whose water lies beyond x = 4
const heard = [];
const same = seed => { let n = seed; luck.draw = () => { n = Math.imul(n ^ n >>> 15, 1 | n) + 0x6d2b79f5 | 0; const t = Math.imul(n ^ n >>> 14, 61 | n); return ((t ^ t >>> 12) >>> 0) / 2 ** 32; }; };
const everySeed = [1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12];
const habitat = {
  depth: x => x - 4, iced: () => true, ground: () => 0,
  flower: (x, z) => ({ x: x + 1, y: .3, z }), thicket: () => ({ x: -7, y: 0, z: 0 }),
  splash: (x, z) => heard.push(["splash", x, z]), wings: (x, z, many) => heard.push(["wings", x, z, many]),
};
const summer = { spring: 0, autumn: 0, winter: false, hour: 11 }, winter = { ...summer, winter: true };
const run = (animals, seconds, me, season, fight = false) => { for (let t = 0; t < seconds; t += 1 / 30) animals.update(1 / 30, me, [me], season, fight); };
const me = (x = 0, z = 0, speed = 0) => ({ x, z, speed });

test("birds sit still in the tall grass until somebody comes close", () => {
  heard.length = 0;
  const animals = new Animals(habitat);
  run(animals, 4, me(), summer);
  const covey = animals.birds.filter(({ state }) => state === "hidden");
  assert.equal(covey.length, 6);
  run(animals, .5, me(-5, 0, 5), summer);
  assert.ok(covey.every(({ state }) => state === "flies"));
  assert.ok(heard.some(([what, x]) => what === "wings" && x === -7));
  run(animals, 1.4, me(-5, 0, 5), summer);
  assert.ok(covey.every(({ x, y }) => x < -7 && y > 1));
});

test("a frog on the bank dives when you walk up to it", () => {
  heard.length = 0;
  const animals = new Animals(habitat);
  run(animals, 25, me(), summer);
  const frog = animals.frogs.find(({ state }) => state === "sits");
  assert.ok(frog && habitat.depth(frog.x) < 0);
  run(animals, 1, me(frog.x - 1, frog.z, 2), summer);
  assert.ok(heard.some(([what]) => what === "splash"));
  assert.equal(frog.state, "gone");
});

test("fish live only below the ice, flee from steps and settle by someone who stands still", () => { for (const seed of everySeed) {
  same(seed);
  const animals = new Animals(habitat);
  run(animals, 5, me(8), summer);
  assert.ok(animals.fish.every(({ here }) => !here));
  run(animals, 20, me(8), winter);
  const near = animals.fish.filter(({ here }) => here);
  assert.ok(near.length);
  const target = near[0], walker = me(target.x + .4, target.z, 3);
  const before = near.filter(({ x, z }) => Math.hypot(x - walker.x, z - walker.z) < 1.4);
  run(animals, .5, walker, winter);
  for (const { x, z } of before) assert.ok(Math.hypot(x - walker.x, z - walker.z) > 1);
  run(animals, 30, walker, winter);
  for (const { x } of near) assert.ok(habitat.depth(x) > 0);
  // Someone who does not move is soon forgotten.
  run(animals, 4, { ...walker, speed: 0 }, winter);
  assert.ok(near.filter(({ fright }) => fright).length < 3);
} });

test("a fight clears the air, and peace brings them back", () => {
  const spring = { ...summer, spring: 1 }, animals = new Animals(habitat);
  run(animals, 8, me(), spring);
  assert.ok(animals.insects.some(({ here }) => here));
  run(animals, 4, me(), spring, true);
  assert.ok(animals.insects.every(({ here }) => !here));
  assert.ok(animals.birds.every(({ state }) => state === "gone" || state === "flies"));
  assert.ok(animals.frogs.every(({ state }) => state === "gone"));
  run(animals, 14, me(), spring);
  assert.ok(animals.insects.some(({ here }) => here));
});

test("stones sink where the keeper comes up or rolls out the cloth, and are back afterwards", () => {
  const none = { hatch: { x: 0, y: 0, z: 0, w: 0 }, canvasClearing: { x: 0, y: 0, z: 0 }, partnerCanvas: { x: 0, y: 0, z: 0, w: 0 } };
  assert.equal(stoneSunk(none, 0, 0, .5), 0);
  // The lift behind, and the cloth in front of it.
  const visit = { ...none, hatch: { x: 4, y: 4, z: 1.2, w: 2 }, canvasClearing: { x: 4, y: 6.5, z: 1 } };
  for (const [x, z] of [[4, 4], [5.5, 4], [4, 6.5], [5.2, 6.2], [2.4, 6.5]]) assert.ok(stoneSunk(visit, x, z, .6) > .9, `${x}, ${z}`);
  assert.equal(stoneSunk(visit, 8.5, 6.5, .6), 0);
  assert.equal(stoneSunk(visit, 4, 9.5, .6), 0);
  // The other half is still rolled up.
  const half = { ...visit, canvasClearing: { x: 4, y: 6.5, z: .4 } }, sides = [3, 5].map(x => stoneSunk(half, x, 6.5, .1));
  assert.ok(Math.max(...sides) === 1 && Math.min(...sides) < .5, String(sides));
  // A partner's cloth lies at any angle and has no lift that can be seen.
  assert.equal(stoneSunk({ ...none, partnerCanvas: { x: -3, y: 1, z: 1, w: 1.1 } }, -3, 1, .4), 1);
  const stone = [4, 6.5, .6, 0, .3, .5, .8, 0], sunk = (x, z, radius) => stoneSunk(visit, x, z, radius);
  assert.ok(places.stoneTop(stone, 4, 6.5) > .29);
  assert.equal(places.stoneTop(stone, 4, 6.5, sunk), 0);
});

test("the steps on stones are the latest ones, and are forgotten in another land", async () => {
  const { Treads } = await server.ssrLoadModule("/src/wild/treads.ts");
  const treads = new Treads({ target: { texture: {} }, center: {} }), { treadAt, treadHow, treadUntil } = treads.uniforms, many = treadAt.value.length;
  for (let k = 0; k < many + 3; k++) treads.add(k, -k, 0, k % 2 ? 1 : -1, { wet: .5, soil: .2 }, 1, 10 + k);
  assert.equal(Math.max(...treadAt.value.map(at => at.x)), many + 2);
  assert.equal(Math.min(...treadAt.value.map(at => at.x)), 3, "the oldest make room");
  assert.ok(treadHow.value.every(how => how.x === .5 && Math.abs(how.w) === 1));
  assert.ok(treadUntil.value > 10 + many);
  treads.clear();
  assert.ok(treadUntil.value < 0 && treadAt.value.every(at => at.w < 0));
});
