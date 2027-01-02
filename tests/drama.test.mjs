import assert from "node:assert/strict";
import { after, test } from "node:test";
import { openRules } from "./rules.support.mjs";

const r = await openRules();
const { acts, carriedAt, dramaAt, heights, onMeadow, paceOf, storyOf, thunderBetween, WaveStorm, wholeDrama } = await r.load("/src/vista/drama.ts");
const { clear } = await r.load("/src/weather/course.ts");
after(() => r.close());

test("the storm over the far land follows from the clock alone", () => {
  assert.deepEqual(dramaAt(1234.5), dramaAt(1234.5));
  const again = dramaAt(40 + 3 * wholeDrama), first = dramaAt(40);
  assert.equal(again.act, first.act);
  assert.ok(Math.abs(again.wind - first.wind) < 1e-6);
  assert.deepEqual(acts.map(({ from }) => dramaAt(from + 1).act), acts.map(({ name }) => name));
});

test("nothing jumps, and the clouds only go forward", () => {
  for (let at = 0, last = dramaAt(0), blown = carriedAt(0); at < wholeDrama * 1.2; at += .1) {
    const now = dramaAt(at), far = carriedAt(at);
    for (const name of ["wind", "cover", "rain", "swell", "strength", "beam", "bow", "steam"]) assert.ok(Math.abs(now[name] - last[name]) < .04, `${name} at ${at.toFixed(1)}`);
    // The storm and the shaft may only go elsewhere while they are not seen.
    if (Math.abs(now.front - last.front) > .05) assert.equal(now.strength, 0);
    if (Math.abs(now.beamAt - last.beamAt) > .05) assert.equal(now.beam, 0);
    assert.ok(at === 0 || far > blown);
    last = now; blown = far;
  }
});

test("each thunder is heard once, and never after a jump", () => {
  let heard = 0;
  for (let at = 0; at < wholeDrama; at += 1 / 60) heard += thunderBetween(at, at + 1 / 60).length;
  assert.equal(heard, 9);
  assert.deepEqual(thunderBetween(0, 200), []);
});

test("the meadow gets the storm in the words of the game's weather", () => {
  for (let at = 0; at < wholeDrama; at += .5) for (const [name, value] of Object.entries(onMeadow(dramaAt(at), clear()))) assert.ok(value <= 1 && value >= (name === "gale" ? -1 : 0), `${name} ${value} at ${at}`);
  assert.equal(onMeadow(dramaAt(20), clear()).rain, 0);
  assert.ok(onMeadow(dramaAt(140), clear()).rain > .6);
});

test("the air rests at night, and autumn is the wildest season", () => {
  const summer = [3, 7, 12, 15.5, 20.5].map(hour => paceOf(hour, 0, 0, 0));
  assert.equal(summer[2], 1);
  assert.ok(summer[0] < summer[1] && summer[1] < summer[2] && summer[3] > summer[2] && summer[4] < summer[2]);
  assert.ok(Math.abs(paceOf(0, 0, 0, 0) - paceOf(23.999, 0, 0, 0)) < 1e-3);
  const noon = [[0, 0, 0], [1, 0, 0], [0, 0, 1], [0, 1, 0]].map(season => paceOf(12, ...season));
  assert.deepEqual(noon, [...noon].sort((a, b) => a - b));
});

// A wave of so many seconds, the quiet after it, and some of the next one.
function wave(fight, quiet = 12, then = 9) {
  const storm = new WaveStorm(), dt = 1 / 60, all = [];
  let last;
  for (let i = 0; i < 60 * (fight + quiet + then); i++) {
    const at = i * dt, fighting = at < fight || at >= fight + quiet, now = storm.step(dt, { fighting, quiet });
    if (last) for (const name of ["wind", "cover", "rain", "swell", "strength", "beam", "bow", "wet"]) assert.ok(Math.abs(now[name] - last[name]) < .05, `${name} at ${at.toFixed(2)}`);
    if (last) assert.ok(now.carried > last.carried);
    all.push({ at, ...now, thunder: storm.thunder.length });
    last = now;
  }
  return (from, to) => all.filter(({ at }) => at >= from && at < to);
}

test("a storm stays until the wave is won, however long that takes", () => {
  for (const fight of [40, 90, 300]) {
    const between = wave(fight);
    assert.ok(between(0, 10).every(({ rain, cover }) => rain < .01 && cover < .2), "the wave begins under a clear sky");
    assert.ok(between(30, fight).every(({ rain }) => rain > .6), "and it rains until the end");
    if (fight > 100) assert.ok(between(30, fight).reduce((n, { thunder }) => n + thunder, 0) > fight / 20, "with thunder all along");
  }
});

test("it clears while it is quiet, with a bow over the bay, and the next wave begins clear", () => {
  for (const quiet of [8, 12, 20]) {
    const between = wave(60, quiet, 9);
    assert.ok(between(60, 63).every(({ rain }) => rain > .2), "it still rains when the camera is up");
    assert.ok(between(60 + quiet - 2, 69 + quiet).every(({ rain }) => rain < .05));
    assert.ok(Math.max(...between(63, 60 + quiet - 3).map(({ bow }) => bow)) > .6, `a bow in ${quiet} s`);
    assert.ok(between(60 + quiet + 8, 69 + quiet).every(({ cover }) => cover < .35));
  }
});

test("a wave that is won at once has no storm, and one that had just begun only goes back", () => {
  const soon = wave(8);
  assert.ok(soon(0, 29).every(({ rain, bow }) => rain < .01 && bow < .01));
  const early = wave(15);
  assert.ok(early(0, 36).every(({ rain }) => rain < .2));
});

const stories = Object.keys(heights);
const told = (at, story) => dramaAt(at, false, at, story);

test("every season has the weather of the game, and autumn fog comes in the morning", () => {
  assert.deepEqual(["spring", "summer", "autumn", "winter"].map(season => storyOf(season, 15)), ["shower", "storm", "wind", "squall"]);
  assert.equal(storyOf("autumn", 7), "fog");
});

test("nothing jumps in any of the stories, and only the storm has thunder", () => {
  for (const story of stories) {
    for (let at = 0, last = told(0, story); at < wholeDrama * 1.2; at += .1) {
      const now = told(at, story);
      for (const name of ["wind", "cover", "rain", "swell", "strength", "beam", "bow", "steam", "sea", "leaves", "glitter", "wet"]) assert.ok(Math.abs(now[name] - last[name]) < .05, `${story}: ${name} at ${at.toFixed(1)}`);
      assert.ok(at === 0 || carriedAt(at, story) > carriedAt(at - .1, story));
      if (story !== "storm") assert.equal(now.flash, 0);
      last = now;
      for (const seen of [0, 1]) for (const [name, value] of Object.entries(onMeadow(now, clear(), seen))) assert.ok(value <= 1 && value >= (name === "gale" ? -1 : 0), `${story}: ${name} ${value}`);
    }
  }
});

test("only snow falls in winter, and fog is thin while one looks out", () => {
  const snow = onMeadow(told(140, "squall"), clear(), 0), fog = seen => onMeadow(told(140, "fog"), clear(), seen).mist;
  assert.ok(snow.rain === 0 && snow.wet === 0 && snow.snow > .8);
  assert.ok(fog(0) > .8 && fog(1) < .2);
});

test("with enemies every weather lasts as long as the wave, and then clears", () => {
  for (const [story, channel] of [["shower", "rain"], ["fog", "sea"], ["wind", "wind"], ["squall", "rain"]]) {
    const storm = new WaveStorm(), dt = 1 / 30, at = [];
    for (let i = 0; i < 30 * 82; i++) at.push(storm.step(dt, { fighting: i < 30 * 60, quiet: 20 }, false, story)[channel]);
    const calm = told(1, story)[channel];
    assert.ok(Math.min(...at.slice(30 * 35, 30 * 60)) > calm + .3, `${story} stays`);
    assert.ok(at.at(-1) < calm + .25, `${story} clears: ${at.at(-1)}`);
  }
});
