import assert from "node:assert/strict";
import { after, test } from "node:test";
import { openRules } from "./rules.support.mjs";

const r = await openRules();
const { afterwards, channels, kindNames, kinds, skyAt, stays, whileFought } = await r.load("/src/weather/course.ts");
const { WaveStorm, dramaAt, wholeDrama } = await r.load("/src/vista/drama.ts");
after(() => r.close());

test("weather stays for as long as a wave lasts, without a jump", () => {
  for (const name of kindNames) {
    const sign = { shower: "rain", storm: "rain", fog: "mist", wind: "gale", squall: "snow" }[name];
    let last = skyAt(name, 0);
    for (let age = 0; age < 600; age += 1 / 30) {
      const { at, bolts } = whileFought(name, age), now = skyAt(name, at);
      assert.ok(at <= stays[name][1] && bolts <= stays[name][1]);
      for (const channel of channels) assert.ok(Math.abs(now[channel] - last[channel]) < .06, `${name} ${channel} at ${age}`);
      if (age > stays[name][0]) assert.ok(now[sign] > .25, `${name} at ${age}`);
      last = now;
    }
  }
});

test("once the wave is won it passes, and what had hardly begun only goes back", () => {
  for (const name of kindNames) {
    assert.ok(Math.abs(afterwards(name, 100, 0, 10) - stays[name][1]) < 1e-9);
    assert.ok(afterwards(name, 100, 9.99, 10) > kinds[name].seconds - 1);
    assert.equal(afterwards(name, 100, 10, 10), undefined);
    assert.equal(afterwards(name, 2, 0, 10), undefined);
  }
});

test("the far land has the weather of the wave, and a story of its own at other times", () => {
  const storm = new WaveStorm(), dt = 1 / 30, run = (seconds, fight, story) => { let now; for (let t = 0; t < seconds; t += dt) now = storm.step(dt, { quiet: 10, after: 0, alone: true, ...fight }, false, story); return now; };
  // By itself it comes as far as the clock says, whatever anybody does.
  assert.ok(Math.abs(run(40, { fighting: false }, "shower").seconds - 40) < .2);
  assert.ok(run(100, { fighting: false }, "shower").rain > .4);
  const fought = run(200, { fighting: true }, "squall");
  assert.equal(fought.story, "squall");
  assert.ok(fought.rain > .6);
  assert.ok(run(10, { fighting: false }, "squall").rain < .1);
  const own = run(20, { fighting: false }, "shower");
  assert.ok(own.rain < .05);
  assert.ok(run(wholeDrama, { fighting: false }, "shower").wind >= 0 && dramaAt(0).rain === 0);
});
