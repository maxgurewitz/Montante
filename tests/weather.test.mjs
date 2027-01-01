import assert from "node:assert/strict";
import { after, before, test } from "node:test";
import { createServer } from "vite";

let server, course, dayNight, galeAt;
before(async () => {
  server = await createServer({ server: { middlewareMode: true, hmr: false, ws: false, watch: null }, appType: "custom" });
  course = await server.ssrLoadModule("/src/weather/course.ts");
  ({ dayNight } = await server.ssrLoadModule("/src/dayNight.ts"));
  ({ galeAt } = await server.ssrLoadModule("/src/gale.ts"));
});
after(async () => { await server?.close(); });

test("every season has weather of its own, which begins and ends with a clear sky", () => {
  const { kinds, kindNames, skyAt, channels } = course;
  assert.deepEqual(new Set(kindNames.map(name => kinds[name].season)), new Set(["spring", "summer", "autumn", "winter"]));
  for (const name of kindNames) {
    const { seconds } = kinds[name], first = skyAt(name, 0), last = skyAt(name, seconds);
    for (const channel of channels) {
      assert.ok(Math.abs(first[channel]) < 1e-9, `${name} starts with ${channel}`);
      // The land stays wet for a while. All else is over.
      if (channel !== "wet") assert.ok(Math.abs(last[channel]) < 1e-9, `${name} ends with ${channel}`);
      let before = first[channel];
      for (let t = 0; t <= seconds; t += 1 / 30) {
        const now = skyAt(name, t)[channel];
        assert.ok(now >= (channel === "gale" ? -1 : 0) && now <= 1, `${name} ${channel} ${now}`);
        assert.ok(Math.abs(now - before) < .06, `${name} ${channel} jumps at ${t}`);
        before = now;
      }
    }
  }
});

test("the air stands still before the storm, and the land dries after the rain", () => {
  const { skyAt } = course;
  assert.ok(skyAt("storm", 9.5).gale < -.9 && skyAt("storm", 9.5).rain === 0);
  assert.ok(skyAt("storm", 13).gale > .9);
  assert.ok(skyAt("storm", 70).rain === 0 && skyAt("storm", 70).wet > .7 && skyAt("storm", 66).steam > .9);
});

test("the wind raises dust from dry soil only, until the rain lays it", async () => {
  const { skyAt, kinds } = course, { Dust } = await server.ssrLoadModule("/src/weather/dust.ts"), { Texture } = await server.ssrLoadModule("three");
  assert.ok(skyAt("storm", 12).dust > .9 && skyAt("storm", 20).dust === 0);
  assert.ok(Object.keys(kinds).every(name => name === "wind" || name === "storm" || skyAt(name, 15).dust === 0));
  // Bare soil only on the right, and a pond at the end of it.
  const dust = new Dust({ receiverUniforms: {} }, new Texture(), { bare: x => x > 2 ? 1 : 0, wet: x => x > 9 }), at = { x: 0, z: 0 }, ahead = { x: 0, z: -1 };
  const blow = (sky, seconds) => { for (let t = 0; t < seconds; t += 1 / 30) dust.update(1 / 30, { dust: 1, whirl: 0, gale: .8, wet: 0, ...sky }, at, ahead, 600); };
  const [wisps, grains, whirl] = dust.root.children;
  blow({}, .1);
  assert.ok(wisps.visible && grains.visible && !whirl.visible);
  blow({ wet: .8 }, .1);
  assert.ok(!wisps.visible && !grains.visible);
  blow({ whirl: 1 }, 1);
  const { x, z } = dust.whirl.value;
  assert.ok(whirl.visible && x > 2 && Math.hypot(x, dust.whirl.value.y) < 10 && z > .5);
  // It drifts with the wind and dies over the water.
  for (let i = 0; i < 40 && dust.whirl.value.x < 9.1; i++) blow({ whirl: 1 }, .25);
  const strong = dust.whirl.value.z;
  blow({ whirl: 1 }, 1);
  assert.ok(dust.whirl.value.x > 9 && strong > .5 && dust.whirl.value.z < .3 * strong);
  // With nothing but grass around there is none.
  const meadow = new Dust({ receiverUniforms: {} }, new Texture(), { bare: () => 0, wet: () => false });
  for (let i = 0; i < 30; i++) meadow.update(1 / 30, { dust: 1, whirl: 1, gale: 1, wet: 0 }, at, ahead, 600);
  assert.equal(meadow.whirl.value.z, 0);
});

test("lightning is seen before it is heard, and never flickers fast", () => {
  const { flashAt, thunderOf, kinds } = course, { strikes, seconds } = kinds.storm;
  thunderOf("storm").forEach(({ at, far }, i) => assert.ok(at > strikes[i][0] + .4 && far === strikes[i][1]));
  // No more than three flashes in any second.
  const rises = [];
  for (let t = 0, was = 0, up = false; t < seconds; t += .004) {
    const now = flashAt("storm", t);
    if (now > was + 1e-4 && !up) { rises.push(t); up = true; } else if (now < was) up = false;
    was = now;
    assert.ok(now <= 1);
    assert.ok(flashAt("storm", t, true) < .2);
  }
  assert.ok(rises.length >= strikes.length);
  rises.forEach((t, i) => assert.ok(rises.filter(other => other >= t && other < t + 1).length <= 3));
  assert.equal(flashAt("fog", 20), 0);
});

test("a clear day has the light it always had, and a storm takes the sun and gives it back", () => {
  const { mood, uniform: { value: light } } = dayNight;
  dayNight.setHour(15);
  const read = () => [light.direct, light.ambient, light.horizon, light.zenith].flatMap(color => color.toArray()).concat(light.diffusion, light.shadowStrength, dayNight.fog.density);
  const clear = read();
  Object.assign(mood, { gloom: 1, green: 1, haze: .5 });
  dayNight.setHour(15);
  const dark = read();
  assert.ok(dark[0] < .35 * clear[0] && dark[4] < clear[4]);
  assert.ok(dayNight.left.direct.r < .35 && light.shadowStrength < clear[13] && dayNight.fog.density > clear[14]);
  mood.flash = 1;
  dayNight.setHour(15);
  assert.ok(light.ambient.b > dark[5] + .5);
  Object.assign(mood, { gloom: 0, green: 0, haze: 0, flash: 0 });
  dayNight.setHour(15);
  assert.deepEqual(read(), clear);
  assert.deepEqual(dayNight.left.direct.toArray(), [1, 1, 1]);
});

test("cloth feels nothing on a clear day and the gale in a storm", () => {
  const { value } = dayNight.uniform;
  value.seconds = 12;
  for (const gale of [0, -1]) { value.gale = gale; assert.equal(galeAt(3, 4), 0); }
  value.gale = 1;
  const felt = Array.from({ length: 200 }, (_, i) => { value.seconds = i * .1; return galeAt(3, 4); });
  assert.ok(Math.min(...felt) >= .35 && Math.max(...felt) <= 1.3 + 1e-9 && Math.max(...felt) - Math.min(...felt) > .8);
  value.gale = 0;
});

test("weather comes about once a season, as often as it should, and never to a boss", async () => {
  const { forecast, climate, weatherNames } = await server.ssrLoadModule("/src/forecast.ts"), { seasonOf } = await server.ssrLoadModule("/src/season.ts"), { waveHour } = await server.ssrLoadModule("/src/waves.ts");
  const seen = Object.fromEntries(weatherNames.map(name => [name, 0])), seasons = { spring: 0, summer: 0, autumn: 0, winter: 0 };
  for (let seed = 1; seed <= 2500; seed++) {
    assert.equal(forecast(seed, 1), undefined, "a run opens on a clear land");
    for (let wave = 1; wave <= 40; wave++) {
      const season = seasonOf(seed, wave), sky = forecast(seed, wave);
      if (wave % 5 === 1) seasons[season]++;
      if (!sky) continue;
      assert.ok(wave % 5, "a boss has the sky to itself");
      assert.equal(climate[sky.kind].season, season);
      assert.deepEqual(forecast(seed, wave), sky, "the seed always says the same");
      assert.equal(forecast(seed, wave + 1), undefined, "a clear wave follows");
      assert.ok(sky.after >= 10 && sky.after <= 20);
      if (sky.kind === "fog") assert.ok(waveHour(wave) % 24 > 5 && waveHour(wave) % 24 < 11, "fog belongs to the morning");
      if (sky.kind === "shower") assert.ok(waveHour(wave) % 24 > 5 && waveHour(wave) % 24 < 16, "a sun shower needs the sun");
      seen[sky.kind]++;
    }
  }
  const wanted = { shower: .7, storm: .5, fog: .4, wind: .6, squall: .4 };
  for (const [kind, share] of Object.entries(wanted)) assert.ok(Math.abs(seen[kind] / seasons[climate[kind].season] - share) < .025, `${kind} ${seen[kind] / seasons[climate[kind].season]}`);
});

test("the rain and the thunder fall silent as soon as the game is stopped", async () => {
  const { WeatherSound } = await server.ssrLoadModule("/src/weather/sound.ts"), sources = [];
  const param = () => ({ value: 0, setTargetAtTime() {}, cancelScheduledValues() {} });
  const context = { currentTime: 5, createGain: () => ({ context, gain: param(), connect: to => to, disconnect() {} }),
    createBufferSource: () => { const source = { playbackRate: param(), connect: to => to, start() {}, stop(at) { this.ended = at ?? 0; } }; sources.push(source); return source; } };
  const sound = { ambience: { context, out: {} }, decode: async () => ({ duration: 20 }) }, weather = new WeatherSound(sound);
  assert.equal(sound.sky, weather, "the game can reach it");
  weather.load();
  await new Promise(done => setTimeout(done));
  weather.update({ rain: 1, gale: .5, snow: .5 });
  weather.thunder(0);
  assert.equal(sources.length, 5);
  for (const loop of sources.slice(0, 4)) assert.ok(loop.loopEnd <= 23 && loop.loopEnd > loop.loopStart);
  sound.sky.hush();
  assert.ok(sources.every(({ ended }) => ended !== undefined && ended < 5.5));
  // Back in the game, the rain goes on.
  weather.update({ rain: 1, gale: .5, snow: .5 });
  assert.equal(sources.length, 9);
});
