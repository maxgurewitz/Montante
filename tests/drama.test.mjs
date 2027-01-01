import assert from "node:assert/strict";
import { after, test } from "node:test";
import { openRules } from "./rules.support.mjs";

const r = await openRules();
const { acts, carriedAt, dramaAt, onMeadow, paceOf, thunderBetween, wholeDrama } = await r.load("/src/vista/drama.ts");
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
