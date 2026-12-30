import assert from "node:assert/strict";
import { after, before, test } from "node:test";
import { createServer } from "vite";
import { Color, Vector3 } from "three";

let server, groundY, B, LawnGrid, MeadowGrid, year, SeasonTurn, dayNight;
before(async () => {
  server = await createServer({ server: { middlewareMode: true, hmr: false, ws: false, watch: null }, appType: "custom" });
  ({ groundY } = await server.ssrLoadModule("/src/world.ts"));
  B = await server.ssrLoadModule("/src/blossoms.ts");
  ({ LawnGrid } = await server.ssrLoadModule("/src/lawn.ts"));
  ({ MeadowGrid } = await server.ssrLoadModule("/src/meadow.ts"));
  ({ year, SeasonTurn } = await server.ssrLoadModule("/src/season.ts"));
  ({ dayNight } = await server.ssrLoadModule("/src/dayNight.ts"));
});
after(async () => { await server?.close(); });

const lush = { cover: { sample: (_x, _z, out) => out.set(.72, 0, .5, .5) }, samplePatches: (_x, _z, _field, out) => out.set(.85, .3, 0) };
const tiles = grid => [...(grid.tiles.values?.() ?? grid.tiles)];
const flowers = grid => tiles(grid).flatMap(({ plant, bloom, geometry }) => Array.from({ length: geometry.instanceCount }, (_, i) => i)
  .filter(i => bloom.getW(i) > 0).map(i => ({ x: plant.getX(i), z: plant.getY(i), color: B.readFlower(bloom, i, new Color()) })));

test("flowers stand in drifts that leave much of the grass green, and none is red", () => {
  for (const seed of [1, 7189, -40]) {
    let bare = 0, full = 0, n = 0;
    for (let x = -150; x < 150; x += 3) for (let z = -150; z < 150; z += 3) {
      const thick = B.flowering(seed, x, z), { r, g, b } = B.flowerColor(seed, x, z, (n * .618) % 1, n % 2 === 0, new Color());
      n++; bare += thick < .1; full += thick > .7;
      assert.ok(!(r > .1 && b < .35 * r && g < .26 * r), `red at ${x}, ${z}`);
    }
    assert.ok(bare / n > .25 && full / n > .2, `${bare / n} bare, ${full / n} full`);
  }
});

test("any view of a field in flower shows many colors", () => {
  const hue = new Color(), hsl = {};
  for (const seed of [2, 7189, -40]) for (const tall of [false, true]) for (let k = 0; k < 40; k++) {
    const cx = 37 * k - 700, cz = 53 * k - 900, counts = new Map();
    let n = 0;
    for (let x = -6; x < 6; x += .4) for (let z = -5; z < 5; z += .4) {
      B.flowerColor(seed, cx + x, cz + z, (++n * .618) % 1, tall, hue).getHSL(hsl);
      const name = hsl.s < .35 ? "pale" : Math.round(hsl.h * 10) % 10;
      counts.set(name, (counts.get(name) ?? 0) + 1);
    }
    const seen = [...counts.values()].filter(c => c > .03 * n);
    assert.ok(seen.length >= 3, `${seen.length} colors at ${cx}, ${cz}`);
    assert.ok(Math.max(...seen) < .75 * n);
  }
});

test("the whole year is prepared with each tile, and the usual grass stands where it stood", () => {
  const poor = { ...lush, samplePatches: (_x, _z, _field, out) => out.set(.45, .3, 0) };
  const read = (grid, all) => tiles(grid).flatMap(({ plant, site, geometry: { instanceCount } }) => Array.from({ length: instanceCount }, (_, i) => i)
    .filter(i => all || !site || site.itemSize < 4 || site.getW(i) === 0).map(i => plant.array.slice(4 * i, 4 * i + 4).join())).sort();
  for (const grid of [new LawnGrid(7189, poor), new MeadowGrid(7189, lush)]) {
    grid.stream(6, 9);
    const before = read(grid);
    assert.equal(flowers(grid).length, 0);
    grid.wear(true); grid.stream(6, 9);
    assert.ok(flowers(grid).length > 100);
    assert.deepEqual(read(grid), before);
    if (grid instanceof LawnGrid) {
      assert.ok(read(grid, true).length > before.length, "summer has more");
      for (const { site, bloom, shelter, thicket, geometry } of tiles(grid)) for (let i = 0; i < geometry.instanceCount; i++) {
        assert.ok(site.getZ(i) >= 1 && !(site.getW(i) === 1 && bloom.getW(i)));
        assert.ok(thicket.getX(i) >= shelter.getX(i) - .01, "and deeper shade");
      }
    }
    grid.wear(false); grid.stream(6, 9);
    assert.equal(flowers(grid).length, 0);
    assert.deepEqual(read(grid), before);
  }
});

test("a slam strips the flowers under it once, and their petals fly in their colors", () => {
  for (const [grid, wear] of [[new LawnGrid(7189, lush), true], [new MeadowGrid(7189, lush), true]]) {
    const season = new SeasonTurn();
    season.look("spring");
    grid.wear(wear); grid.stream(6, 9);
    const { x, z } = flowers(grid).sort((a, b) => Math.hypot(a.x - 6, a.z - 9) - Math.hypot(b.x - 6, b.z - 9))[0], at = new Vector3(x, 0, z), first = [], second = [];
    season.look("summer");
    grid.strip(at, 2, first);
    assert.equal(first.length, 0, "no flowers in summer");
    season.look("spring");
    grid.strip(at, 2, first);
    assert.ok(first.length > 5);
    assert.ok(first.every(flower => Math.hypot(flower.x - x, flower.z - z) <= 2));
    grid.strip(at, 2, second);
    assert.ok(second.length < .3 * first.length, `${second.length} of ${first.length}`);
    const petals = new B.Petals();
    assert.equal(petals.burst(at, [], 1, 3), 0);
    const light = petals.burst(at, first, .5, 3), heavy = petals.burst(at, first, 1.4, 3);
    assert.ok(light > 0 && heavy >= light);
    const { from, push, tint } = petals.mesh.geometry.attributes, colors = new Set(first.map(({ color }) => Math.fround(color.r)));
    for (let i = 0; i < light + heavy; i++) {
      assert.ok(colors.has(tint.getX(i)));
      assert.ok(from.getY(i) > groundY && push.getW(i) > .1 && push.getW(i) < 3.5, `${from.getY(i)}, ${push.getW(i)}`);
    }
    petals.update(3.1);
    assert.ok(petals.mesh.visible);
    petals.update(20);
    assert.ok(!petals.mesh.visible);
    season.look(undefined);
  }
});

test("each season spreads from a spot in the same time, and as much of the view turns in each part of it", async () => {
  const { springAt, turnArrival, turnSeconds, winter } = await server.ssrLoadModule("/src/season.ts");
  const season = new SeasonTurn(), { value } = year.look, at = { x: 4, z: -7 };
  season.look("spring");
  season.look("summer", at);
  assert.ok(season.running && value.x === 1);
  // What the camera sees, half a metre at a time.
  const view = [];
  for (let x = -9; x <= 9; x += .5) for (let z = -7; z <= 4; z += .5) view.push([at.x + x, at.z + z]);
  const share = () => view.reduce((sum, [x, z]) => sum + 1 - springAt(x, z), 0) / view.length, thirds = [];
  for (let i = 1; i <= 3; i++) {
    for (let k = 0; k < turnSeconds * 60 / 3 - Number(i === 3); k++) season.update(1 / 60);
    thirds.push(share());
  }
  const parts = [thirds[0], thirds[1] - thirds[0], thirds[2] - thirds[1]];
  assert.ok(Math.min(...parts) > .15 && Math.max(...parts) < .56, parts.map(p => p.toFixed(2)).join());
  assert.ok(springAt(at.x + 400, at.z) < .05, "the horizon is done as well");
  season.update(1 / 20);
  assert.ok(!season.running);
  assert.deepEqual(value.toArray(), [0, 1, 0, 0]);
  // The camera of a boss sees twice as far, and the change keeps pace with that.
  season.look("spring");
  season.look("summer", at, 22);
  for (let k = 0; k < turnSeconds * 30; k++) season.update(1 / 60);
  const wide = [];
  for (let x = -18; x <= 18; x++) for (let z = -14; z <= 8; z++) wide.push(1 - springAt(at.x + x, at.z + z));
  const half = wide.reduce((a, b) => a + b) / wide.length;
  assert.ok(half > .3 && half < .8, `half way: ${half}`);
  // Any moment of it can be called back.
  season.hold(6);
  assert.ok(season.held && Math.abs(season.seconds - 6) < 1e-6 && springAt(at.x, at.z) < .5 && springAt(at.x + 60, at.z) === 1);
  // Winter comes over autumn, which stays until it is covered.
  season.reset(false);
  season.look("autumn");
  season.begin(at.x, at.z);
  season.look(undefined, at);
  assert.equal(Math.floor(year.turn.value.w), 2);
  for (let k = 0; k < 60; k++) season.update(1 / 60);
  assert.ok(Math.abs(winter.turn.value.z - year.turn.value.z) < 1e-9);
  assert.ok(turnArrival(at.x, at.z) < turnArrival(at.x + 9, at.z));
  season.reset(false);
  season.look(undefined);
});

test("the light of an ordinary run stays as it was, and comes back after a season's look", () => {
  const read = () => { dayNight.setHour(9); const { direct, ambient, horizon, zenith } = dayNight.uniform.value; return [direct, ambient, horizon, zenith].flatMap(c => c.toArray()).concat(dayNight.fog.density); };
  const usual = read(), season = new SeasonTurn();
  assert.deepEqual(year.look.value.toArray(), [0, 0, 0, 0]);
  const seen = new Set([usual.join()]);
  for (const name of ["spring", "summer", "autumn"]) { season.look(name); seen.add(read().join()); }
  assert.equal(seen.size, 4);
  season.look(undefined, { x: 0, z: 0 });
  for (let i = 0; i < 1300; i++) season.update(1 / 60);
  assert.deepEqual(read(), usual);
});
