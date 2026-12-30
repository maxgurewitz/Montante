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

test("only spring puts flowers in the grass, and the grass itself stands where it stood", () => {
  for (const [grid, wear] of [[new LawnGrid(7189, lush), on => ({ flowers: on })], [new MeadowGrid(7189, lush), on => on]]) {
    const stream = () => grid.stream(6, 9), plants = () => tiles(grid).flatMap(({ plant, geometry: { instanceCount } }) => [...plant.array.slice(0, 4 * instanceCount)]).sort();
    stream();
    const before = plants();
    assert.equal(flowers(grid).length, 0);
    grid.wear(wear(true)); stream();
    assert.ok(flowers(grid).length > 100);
    assert.deepEqual(plants(), before);
    grid.wear(wear(false)); stream();
    assert.equal(flowers(grid).length, 0);
  }
});

test("a slam strips the flowers under it once, and their petals fly in their colors", () => {
  for (const [grid, wear] of [[new LawnGrid(7189, lush), { flowers: true }], [new MeadowGrid(7189, lush), true]]) {
    grid.wear(wear); grid.stream(6, 9);
    const { x, z } = flowers(grid).sort((a, b) => Math.hypot(a.x - 6, a.z - 9) - Math.hypot(b.x - 6, b.z - 9))[0], at = new Vector3(x, 0, z), first = [], second = [];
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
  }
});

test("one look passes into the next in its time, and what only summer has comes and goes with it", () => {
  const season = new SeasonTurn(), { value } = year.look;
  season.look("spring", 0);
  assert.ok(!season.blending && value.x === 1);
  season.look("summer", 4);
  let last = 0;
  for (let i = 0; i < 4 * 60 - 2; i++) {
    season.blend(1 / 60);
    assert.ok(season.blending && value.y >= last && Math.abs(value.x + value.y - 1) < 1e-6);
    last = value.y;
  }
  for (let i = 0; i < 4; i++) season.blend(1 / 60);
  assert.deepEqual(value.toArray(), [0, 1, 0, 0]);
  season.look(undefined, 0);
  const grid = new LawnGrid(7189, { ...lush, samplePatches: (_x, _z, _field, out) => out.set(.45, .3, 0) }), count = () => tiles(grid).reduce((n, { geometry }) => n + geometry.instanceCount, 0);
  grid.stream(6, 9);
  const usual = count();
  grid.wear({ lush: 1, flowers: true }); grid.stream(6, 9);
  let guests = 0;
  for (const { bloom, geometry } of tiles(grid)) for (let i = 0; i < geometry.instanceCount; i++) guests += Number(!bloom.getW(i) && bloom.getX(i) > 0);
  assert.ok(count() > usual && guests > 0 && guests <= count() - usual, `${usual}, ${count()}, ${guests}`);
});

test("the light of an ordinary run stays as it was, and comes back after a season's look", () => {
  const read = () => { dayNight.setHour(9); const { direct, ambient, horizon, zenith } = dayNight.uniform.value; return [direct, ambient, horizon, zenith].flatMap(c => c.toArray()).concat(dayNight.fog.density); };
  const usual = read(), season = new SeasonTurn();
  assert.deepEqual(year.look.value.toArray(), [0, 0, 0, 0]);
  const seen = new Set([usual.join()]);
  for (const name of ["spring", "summer", "autumn"]) { season.look(name, 0); seen.add(read().join()); }
  assert.equal(seen.size, 4);
  season.look(undefined);
  for (let i = 0; i < 600 && season.blend(1 / 60); i++);
  assert.deepEqual(read(), usual);
});
