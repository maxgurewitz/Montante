import assert from "node:assert/strict";
import { after, before, test } from "node:test";
import { createServer } from "vite";

let server, snowfalls, SnowMap, strips, sheet, mapSize, mapSpan, snowRegions, fixtures, fixtureOf;
before(async () => {
  server = await createServer({ server: { middlewareMode: true, hmr: false, ws: false, watch: null }, appType: "custom" });
  ({ snowfalls, SnowMap, strips, sheet, mapSize, mapSpan, snowRegions } = await server.ssrLoadModule("/src/snow.ts"));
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

test("the keeper's cloth presses the snow flat and bares no soil", async () => {
  const { Snow } = await server.ssrLoadModule("/src/snow.ts");
  const stamped = [], snow = Object.assign(Object.create(Snow.prototype), { map: { stamp: (...mark) => stamped.push(mark) } });
  snow.pressFlat(1, 2, .5, 2, 1);
  const [[kind, , , , width, length, load]] = stamped;
  assert.deepEqual([kind, width, length], ["cloth", 1, .5]);
  // From .97 on a mark goes down to the soil. Boots press harder than cloth, and so still show in it.
  assert.ok(load > .4 && load < .72);
});

test("a dog leaves the print of each foot where it came down, but none where no snow lies", async () => {
  const { Stage } = await server.ssrLoadModule("/src/view/stage.ts"), { winter } = await server.ssrLoadModule("/src/season.ts"), { Snow } = await server.ssrLoadModule("/src/snow.ts");
  const stamped = [], snow = Object.assign(Object.create(Snow.prototype), { map: { stamp: (...mark) => stamped.push(mark) } });
  const paw = (...at) => Stage.prototype.paw.call({ snow }, ...at), before = winter.cover.value, { value: turn } = winter.turn, { w } = turn;
  turn.w = 0;
  winter.cover.value = 0;
  paw(1, 2, .5, 1);
  assert.equal(stamped.length, 0);
  winter.cover.value = 1;
  paw(1, 2, .5, 1);
  winter.cover.value = before;
  turn.w = w;
  const [[kind, x, z, yaw, width, length]] = stamped;
  assert.deepEqual([kind, x, z, yaw], ["paw", 1, 2, .5]);
  // Smaller than a boot.
  assert.ok(width < .092 && length < .1);
});

test("the sheets close the ground from the player to the horizon", () => {
  const fine = sheet(0, 10, .1), ring = sheet(9, 32, 1);
  assert.equal(fine.index.count / 3, 2 * 200 * 200);
  assert.equal(ring.index.count / 3, 2 * (64 * 64 - 18 * 18));
});

test("every land has broad regions of light, steady and heavy snow, laid out by its seed", () => {
  const levels = snowfalls.map(({ depth }) => Math.round(255 * depth / 2)), part = (map, k) => map.filter((_, i) => i % 2 === k);
  assert.equal(snowfalls.length, 3);
  for (const seed of [1, 180, 848, -42]) {
    const map = snowRegions(seed), depth = part(map, 0), fall = part(map, 1);
    const falls = levels.map(level => {
      const there = fall.filter((_, i) => depth[i] === level);
      assert.ok(Math.abs(there.length / depth.length - 1 / 3) < .02);
      return there.reduce((sum, b) => sum + b, 0) / there.length / 255;
    });
    // More falls where more lies.
    assert.ok(falls[0] < .12 && falls[1] > .15 && falls[1] < .45 && falls[2] > .75, `${falls}`);
    assert.ok(depth.every(b => levels.includes(b)));
    assert.deepEqual(snowRegions(seed), map);
    // Regions are broad, and light snow never borders on heavy.
    const beside = [...depth].map((b, i) => [levels.indexOf(b), levels.indexOf(depth[i % 128 ? i - 1 : i])]);
    assert.ok(beside.filter(([a, b]) => a !== b).length / depth.length < .08);
    assert.ok(beside.every(([a, b]) => Math.abs(a - b) < 2));
  }
  assert.notDeepEqual(snowRegions(1), snowRegions(2));
  // One kind can be laid over everything.
  assert.ok(part(snowRegions(1, 2), 0).every(b => b === levels[2]));
});

test("an oak's shadow tells its leaves from its wood, and a blow in winter brings down snow", async () => {
  const { growTree } = await server.ssrLoadModule("/src/trees.ts"), { CanopyMotion, FallingLeaves } = await server.ssrLoadModule("/src/treeCanopy.ts");
  const { winter } = await server.ssrLoadModule("/src/season.ts"), { Matrix4, Vector3 } = await server.ssrLoadModule("three");
  const { foliage, shadow: { attributes: { finish, radii } }, material } = growTree(305, [new Vector3(), new Vector3()]);
  const leafy = Array.from({ length: finish.count }, (_, i) => i).filter(i => finish.getY(i) < .8);
  assert.ok(leafy.length > 500 && leafy.length < finish.count);
  assert.ok(leafy.every(i => radii.getX(i) > .055));
  assert.equal(material.uniforms.snowCover, winter.cover);
  // Each fall is told whether snow lies on the tree it comes from.
  const falling = new FallingLeaves(0), { source } = foliage, motion = new CanopyMotion();
  assert.equal(falling.powder.material.uniforms.snowCover.value, 0);
  for (const snowy of [false, true]) {
    winter.cover.value = Number(snowy); winter.turn.value.w = 0;
    try { falling.detach(source, 0, new Matrix4(), motion); } finally { winter.cover.value = 0; }
    falling.update(.1);
    assert.deepEqual([falling.mesh.visible, falling.powder.visible], [!snowy, snowy]);
    falling.reset();
    assert.ok(!falling.mesh.visible && !falling.powder.visible);
  }
});

test("a quarter of all runs begin in each season, the year goes round in its order, and only a boss ends a season", async () => {
  const { seasonNames, seasonOf } = await server.ssrLoadModule("/src/season.ts"), waves = Array.from({ length: 20 }, (_, i) => i + 1);
  assert.deepEqual(seasonNames, ["spring", "summer", "autumn", "winter"]);
  for (const seedOf of [i => i, i => i * 7919 | 0, () => Math.random() * 2 ** 32 | 0]) {
    const began = Array.from({ length: 8000 }, (_, i) => seasonOf(seedOf(i), 1));
    for (const name of seasonNames) {
      const share = began.filter(own => own === name).length / 8000;
      assert.ok(Math.abs(share - .25) < .025, `${name} ${share}`);
    }
  }
  for (let seed = 0; seed < 40; seed++) for (const wave of waves) {
    const now = seasonOf(seed, wave), next = seasonNames[(seasonNames.indexOf(now) + 1) % 4];
    assert.equal(seasonOf(seed, wave + 1), wave % 5 ? now : next);
    if (wave % 5 === 0) assert.equal(seasonOf(seed, wave, true), next);
  }
  // The fixtures have open ground without a year, but for the study of the seasons.
  assert.deepEqual(fixtures.filter(f => f.seasons).map(f => f.id), ["seasons", "weather", "season-music", "boss-music"]);
  assert.ok(!fixtureOf(undefined).seasons);
});

test("a change of season can be fitted into the seconds of a scene", async () => {
  const { SeasonTurn, turnSeconds } = await server.ssrLoadModule("/src/season.ts"), season = new SeasonTurn();
  season.begin("winter", 0, 0, 10);
  season.update(5);
  assert.ok(season.running && Math.abs(season.seconds - turnSeconds / 2) < .01);
  season.update(5.1);
  assert.ok(!season.running);
  season.reset();
});

test("a change of season runs outwards, and a place takes marks in its snow only once snow lies there", async () => {
  const { SeasonTurn, snowLies, turnArrival, turnSeconds, winter } = await server.ssrLoadModule("/src/season.ts"), season = new SeasonTurn();
  assert.ok(!snowLies(0, 0));
  season.begin("winter", 3, -2);
  assert.ok(season.wintry && season.running && winter.cover.value === 1);
  assert.ok(turnArrival(3, -2) < 1.6 && turnArrival(8, -2) > 4 && turnArrival(400, 0) < 17);
  season.update(6);
  assert.ok(snowLies(3, -2) && !snowLies(30, -2));
  season.hold(1);
  season.update(5);
  assert.equal(season.seconds, 1);
  season.held = false;
  season.update(turnSeconds);
  assert.ok(!season.running && snowLies(30, -2));
  season.begin("spring", 0, 0);
  season.update(4);
  assert.ok(!snowLies(0, 0) && snowLies(30, 0));
  season.update(turnSeconds);
  assert.ok(!season.wintry && winter.cover.value === 0 && !snowLies(0, 0));
  season.reset();
});

test("nobody comes while the fighter wants to be alone", async () => {
  const { layRun } = await server.ssrLoadModule("/src/rules/run.ts"), { arena, living, Study, Wave } = await server.ssrLoadModule("/src/rules/schema.ts");
  const { nextWave } = await server.ssrLoadModule("/src/rules/waves.ts");
  layRun({ seed: 4, players: 1, fixture: "seasons", study: { alone: true } });
  nextWave();
  assert.equal(living.enemies.count + Wave.queued[arena], 0);
  Study.alone[arena] = 0;
  nextWave();
  assert.ok(living.enemies.count + Wave.queued[arena] > 0);
});

test("the depth of the snow is known underfoot, and a low blade carves deep snow but not thin snow or bare soil", async () => {
  const { Snow } = await server.ssrLoadModule("/src/snow.ts"), { winter } = await server.ssrLoadModule("/src/season.ts"), { Vector3 } = await server.ssrLoadModule("three");
  let shale = 0;
  const snow = Object.create(Snow.prototype), stamped = [];
  const cover = { sample: (x, z, out) => out.set(0, shale, 0, 0) };
  const { groundY } = await server.ssrLoadModule("/src/world.ts");
  const drifts = new Uint8Array(2 * 1024 ** 2).fill(128);
  Object.assign(snow, { ground: { cover }, soil: new (await server.ssrLoadModule("three")).Vector4(), driftData: drifts, levelBytes: new Uint8Array(2 * 128 ** 2).fill(230),
    start: new Vector3(), end: new Vector3(), thrownFor: 0, map: { stamp: (...mark) => stamped.push(mark) } });
  assert.equal(snow.depthAt(3, 4), 0);
  winter.cover.value = 1;
  const deep = snow.depthAt(3, 4);
  assert.ok(deep > .13 && deep < .2, `${deep}`);
  let sheets = 0;
  const swing = height => { stamped.length = sheets = 0; snow.sweep(new Vector3(0, groundY + height, 0), new Vector3(1.6, groundY + height, 0), () => sheets++); return stamped.length; };
  assert.ok(swing(.2) > 5 && sheets > 2);
  // Its line is thinner than half a sole.
  assert.ok(stamped.every(([kind, , , , width]) => kind === "slit" && width < .046));
  assert.equal(swing(1.6), 0);
  shale = 1;
  assert.equal(snow.depthAt(3, 4), 0);
  assert.equal(swing(.2), 0);
  winter.cover.value = 0;
});

test("a boot that swings through deep snow stays low, and one on the ground does not move", async () => {
  const { HeroRig, standingGuard } = await server.ssrLoadModule("/src/swordsmanPose.ts"), { poseSwordsman } = await server.ssrLoadModule("/src/swordsmanPose.ts");
  const { dragBoots } = await server.ssrLoadModule("/src/snowWade.ts"), { humanFit } = await server.ssrLoadModule("/src/humanFit.ts"), { Vector3 } = await server.ssrLoadModule("three");
  const rig = new HeroRig();
  standingGuard(rig, 0, 1);
  const ankle = i => rig.root.worldToLocal(rig.feet[i].localToWorld(new Vector3()));
  let swung = 0, most = 0, highest = 0;
  for (let k = 0; k < 24; k++) {
    poseSwordsman(rig, k / 30, 1, -1, 1, 0, { phase: k / 24 * 2 * Math.PI, e: 0 });
    const before = [ankle(0), ankle(1)], sword = rig.weapon.getWorldPosition(new Vector3());
    dragBoots(rig, 1);
    for (const i of [0, 1]) {
      const now = ankle(i), lift = before[i].y - humanFit.ankleY;
      if (lift < .012) assert.ok(now.distanceTo(before[i]) < 1e-6);
      else {
        assert.ok(now.y < before[i].y + 1e-6);
        highest = Math.max(highest, now.y - humanFit.ankleY);
        most = Math.max(most, Math.hypot(now.x - before[i].x, now.z - before[i].z));
        if (lift > .2) swung++;
      }
    }
    assert.ok(rig.weapon.getWorldPosition(new Vector3()).distanceTo(sword) < 1e-9);
  }
  assert.ok(swung > 4);
  assert.ok(most < .01 && highest < .26, `${most} ${highest}`);
});

test("deeper snow swallows the ground, creaks less and is dragged through", async () => {
  const { GameSound, snowVoices } = await server.ssrLoadModule("/src/gameSound.ts"), at = { x: 1, z: 2 }, heard = [];
  const loudest = depth => { const { ground, ...snow } = snowVoices(depth); return Object.entries(snow).sort((a, b) => b[1] - a[1])[0][0]; };
  assert.deepEqual([.04, .09, .16].map(loudest), ["thin", "packed", "deep"]);
  assert.deepEqual(snowVoices(0), { thin: 0, packed: 0, deep: 0, ground: 1 });
  assert.ok(snowVoices(.03).ground > snowVoices(.06).ground && snowVoices(.16).ground < .1);
  const { default: clips } = await server.ssrLoadModule("/src/snow-foley.json"), sound = new GameSound(at, () => 0, (_x, _z, mix) => Object.assign(mix, { dirt: 1, grass: 0, rock: 0 }));
  Object.assign(sound, { scene: "game", bank: {}, snowBank: {}, context: { state: "running", currentTime: 1 } });
  sound.mixer = { play: (_group, bank, start) => heard.push(bank === sound.snowBank ? Object.keys(clips).find(kind => clips[kind].some(([s]) => s === start)) : "ground") };
  const step = depth => { heard.length = 0; sound.snowDepth = depth === undefined ? undefined : () => depth; sound.step(.9, 0, at); return heard.slice(); };
  assert.deepEqual(step(undefined), ["ground"]);
  assert.deepEqual(step(0), ["ground"]);
  assert.deepEqual(step(.04), ["ground", "thin"]);
  assert.deepEqual(step(.17), ["deep", "drag"]);
});

test("the winter land has ponds under ice, which carries whoever walks there and rings under them", async () => {
  const { SeasonTurn, winter } = await server.ssrLoadModule("/src/season.ts"), { Ponds } = await server.ssrLoadModule("/src/ponds.ts"), { Vector3 } = await server.ssrLoadModule("three");
  assert.ok(fixtureOf("seasons").ponds);
  const ponds = new Ponds(31, { receiverUniforms: {} }), { x, z } = ponds.layout.site(0, 0), at = new Vector3(x, 0, z), season = new SeasonTurn();
  assert.ok(ponds.wet(x, z) && !ponds.frozen(x, z) && !ponds.nearIce(x, z, new Vector3()));
  season.reset("winter");
  assert.ok(!ponds.wet(x, z) && ponds.frozen(x, z) && ponds.nearIce(x, z, new Vector3()));
  assert.ok(!ponds.impact(at, 1, .5) && !ponds.bleed(at, .03, .1) && ponds.field.lifetime === 0);
  assert.ok(ponds.heightOf(x, z) < .01 + (await server.ssrLoadModule("/src/world.ts")).groundY);
  // The change is heard once for each pond.
  const told = [];
  ponds.turned = (_at, freezes) => told.push(freezes);
  season.begin("spring", x, z);
  for (let i = 0; i < 40; i++) { season.update(.1); ponds.listen(ponds.layout.site(0, 0)); }
  assert.deepEqual(told, [false]);
  season.reset();
  assert.ok(ponds.wet(x, z) && winter.cover.value === 0);

  const { GameSound } = await server.ssrLoadModule("/src/gameSound.ts"), { default: clips } = await server.ssrLoadModule("/src/snow-foley.json"), heard = [];
  const sound = new GameSound({ x: 0, z: 0 }, () => 0, (_x, _z, mix) => Object.assign(mix, { dirt: 1, grass: 0, rock: 0 }));
  Object.assign(sound, { scene: "game", bank: {}, snowBank: {}, context: { state: "running", currentTime: 1 }, snowDepth: () => 0, onIce: () => true });
  sound.mixer = { play: (_group, bank, start) => heard.push(bank === sound.snowBank ? Object.keys(clips).find(kind => clips[kind].some(([s]) => s === start)) : "ground") };
  sound.step(.9, 0, at);
  sound.landed(at, 1);
  // The last is the weight of the body.
  assert.deepEqual(heard.splice(0), ["iceStep", "iceHit", "ground"]);
  sound.hearIce(undefined, 0);
  sound.hearIce(at, 1);
  assert.deepEqual(heard, []);
  sound.hearIce(at, 4);
  sound.hearIce(at, 5);
  assert.deepEqual(heard, ["iceGroan"]);
});

test("what slides gathers snow in front of it, the more the longer and the wider it slides", async () => {
  const { Snow } = await server.ssrLoadModule("/src/snow.ts"), { Vector3 } = await server.ssrLoadModule("three");
  const snow = Object.create(Snow.prototype), stamped = [];
  Object.assign(snow, { map: { stamp: (...mark) => stamped.push(mark) } });
  const heap = (width, run) => {
    stamped.length = 0;
    snow.push(new Vector3(), new Vector3(0, 0, .1), width, 1, run);
    const [kind, , z, , across, length, load] = stamped.find(([kind]) => kind === "pile");
    assert.ok(kind && z > .1);
    return across * length * load;
  };
  assert.ok(heap(.12, .2) < .5 * heap(.12, 1.2));
  assert.ok(heap(.08, .8) < .7 * heap(.16, .8));
});

test("only the grass that shows above the snow is drawn in winter, and all of it is there when the snow goes", async () => {
  const { LawnGrid } = await server.ssrLoadModule("/src/lawn.ts"), { winter } = await server.ssrLoadModule("/src/season.ts"), { Group, Frustum, Vector3 } = await server.ssrLoadModule("three");
  const cover = { sample: (x, z, out) => out.set(1, 0, 0, 0) }, land = { cover, samplePatches: (x, z, field, out) => out.set(1, .4, 0) };
  const view = Object.assign(new Frustum(), { intersectsBox: () => true });
  const drawn = depth => {
    const grid = new LawnGrid(5, land, false), root = new Group();
    if (depth !== undefined) grid.bury(() => depth);
    grid.stream(0, 0);
    // It is sorted tile by tile.
    for (let i = 0; i < 90; i++) grid.draw(root, undefined, 0, 0, view);
    const tiles = [...grid.tiles.values()];
    // Every clump is still found where it grows.
    for (const { roots, plant, x, z } of tiles) roots.forEach((k, i) => k < 0 || assert.ok(Math.floor((plant.getX(k) - 4 * x) * 5.5) === i % 22 && Math.floor((plant.getY(k) - 4 * z) * 5.5) === Math.floor(i / 22)));
    grid.press(new Vector3(1, 0, 1), 1, 0, .4, 1, 0);
    return tiles.reduce((sum, { geometry, mesh }) => sum + (mesh?.visible ? geometry.instanceCount : 0), 0);
  };
  const all = drawn();
  assert.ok(all > 1000);
  assert.equal(drawn(.16), all);
  winter.cover.value = 1;
  const bare = drawn(0), deep = drawn(.25), buried = drawn(.6);
  assert.ok(bare > .3 * all && bare < .5 * all && deep < bare && buried === 0, `${all} ${bare} ${deep}`);
  winter.turn.value.w = -1;
  assert.equal(drawn(.6), all);
  winter.turn.value.w = winter.cover.value = 0;
});

test("boots throw up soil from a bare patch and powder only from snow", async () => {
  const { winter } = await server.ssrLoadModule("/src/season.ts"), { GroundDirt } = await server.ssrLoadModule("/src/groundDirt.ts"), { Group } = await server.ssrLoadModule("three");
  const { laid, iced } = winter, dirt = new GroundDirt(new Group()), from = dirt.mesh.geometry.getAttribute("v0");
  // Snow lies to the east only, and ice far in the west.
  winter.laid = x => x > 0 ? .1 : 0;
  winter.iced = x => x < -9;
  try {
    dirt.powder(-3, 0, 1, 0, .5, 6);
    dirt.powder(3, 0, 1, 0, .5, 6);
    dirt.powder(-12, 0, 1, 0, .5, 6);
    assert.deepEqual(Array.from({ length: 18 }, (_, i) => from.getW(i)), [...Array(6).fill(0), ...Array(12).fill(1)]);
  } finally { Object.assign(winter, { laid, iced }); }
});
