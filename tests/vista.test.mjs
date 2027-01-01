import assert from "node:assert/strict";
import { after, test } from "node:test";
import { brawler, openRules } from "./rules.support.mjs";

const r = await openRules();
const { packSize } = await r.load("/src/waves.ts");
after(() => r.close());

// Every wave, with how long it was quiet before it and how many came.
function play({ quiet = 9, seconds = 240, ...study } = {}) {
  new r.Game().enter();
  r.setInputs([r.idle()]);
  r.layRun({ seed: 3, players: 1, fixture: "vista", study: { quiet, ...study } });
  r.advance([{ ...r.idle(), acts: [{ k: "begin" }] }]);
  const bot = brawler(r, 0, { seed: 3, dodge: .01 }), { Wave, arena, living } = r, waves = [];
  let calm = 0, there = false;
  for (let i = 0; i < 60 * seconds; i++) {
    for (const e of living.enemies.list()) r.Health.left[e] = Math.min(1, r.Health.left[e]);
    r.Health.left[r.fighterAt(0)] = 100;
    r.advance([bot()]);
    if (living.enemies.count) {
      if (!there && Wave.number[arena] !== waves.at(-1)?.number) waves.push({ number: Wave.number[arena], size: Wave.size[arena], calm });
      there = true;
      calm = 0;
    } else { there = false; calm += 1 / 60; }
    assert.ok(!r.chimeraLives?.() && !living.crawlers.count, "no boss comes");
  }
  return waves;
}

test("the far land opens with a quiet moment, and no boss ever comes", () => {
  const waves = play();
  assert.ok(waves.length >= 5, `${waves.length} waves`);
  assert.deepEqual(waves.map(({ number }) => number).slice(0, 5), [1, 2, 3, 4, 6]);
  for (const { number, size, calm } of waves) {
    assert.equal(size, packSize(number));
    // Nobody is there before the view has come down again.
    assert.ok(calm > 8.9, `wave ${number} came after ${calm.toFixed(1)} s`);
  }
});

test("for just the view, nobody comes", () => { assert.deepEqual(play({ alone: true, seconds: 40 }), []); });
