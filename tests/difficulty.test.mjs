// How a run gets harder: gently at first, then as far as it ever went.
import assert from "node:assert/strict";
import { after, before, test } from "node:test";
import { openRules } from "./rules.support.mjs";

let r, waves;
before(async () => { r = await openRules(); waves = await r.load("/src/waves.ts"); });
after(() => r.close());

const near = (a, b) => assert.ok(Math.abs(a - b) < 1e-9, `${a} is not ${b}`);
// Begin a run at the start of a wave.
function reach(wave, fixture) {
  new r.Game().enter();
  r.setInputs([r.idle()]);
  r.layRun({ players: 1, seed: 5, fixture });
  if (!fixture) r.resume({ version: 1, seed: 5, wave, stage: "fight", health: 100, kills: 0, owned: [],
    defeated: wave > 10 ? ["chimera", "centipede"] : wave > 5 ? ["chimera"] : [],
    lastBoss: wave > 5 ? Math.ceil(wave / 5) % 2 ? "centipede" : "chimera" : undefined });
}

test("packs grow as they always did, while crowds and blows start five waves behind", () => {
  assert.deepEqual([1, 2, 3, 4, 6, 11].map(waves.packSize), [3, 5, 7, 9, 13, 23]);
  assert.deepEqual([1, 3, 6, 9, 11, 40].map(wave => waves.aliveAtOnce(wave, true)), [2, 3, 6, 8, 9, 9]);
  assert.deepEqual([1, 6, 40].map(wave => waves.aliveAtOnce(wave, false)), [4, 9, 9]);
  for (const wave of [6, 11, 25, 45, 60]) {
    near(waves.enemyDamageScale(wave, true), waves.enemyDamageScale(wave - 5, false));
    near(waves.enemyPaceBonus(wave, true), waves.enemyPaceBonus(wave - 5, false));
  }
  near(waves.enemyDamageScale(1, true), .85);
  near(waves.enemyDamageScale(26, true), 1.6);
  near(waves.enemyDamageScale(90, true), 1.6);
});

test("a wave never has more enemies on their feet than its limit, and loses none of them", () => {
  for (const [wave, size, limit] of [[1, 3, 2], [3, 7, 3], [11, 23, 9]]) {
    reach(wave);
    const state = r.Wave.of(r.arena);
    assert.equal(state.number, wave);
    assert.equal(state.size, size);
    let most = 0;
    for (let t = 0; t < 900; t++) {
      r.fighterIn(0).health = 100;
      most = Math.max(most, r.living.enemies.count);
      assert.equal(state.queued + r.living.enemies.count, size);
      r.advance([r.idle()]);
    }
    assert.equal(most, limit, `wave ${wave}`);
  }
});

test("bosses gain strength until the fourth, and practice bosses always have all of it", () => {
  for (const [wave, strength, health] of [[5, .7, 31.36], [10, .8, 34], [15, .9, 40.32], [20, 1, 36], [25, 1, 44.8]]) {
    reach(wave);
    const boss = r.livingChimera() ?? r.livingCentipede();
    assert.equal(!!r.livingChimera(), wave % 10 === 5, `wave ${wave}`);
    assert.equal(boss.mind.strength, strength);
    near(boss.maximum, health);
    near(boss.hp, health);
  }
  for (const [fixture, health] of [["chimera", 44.8], ["centipede", 36]]) {
    reach(5, fixture);
    near((r.livingChimera() ?? r.livingCentipede()).hp, health);
  }
});

test("a weaker boss hits more softly and attacks less often", () => {
  // Somebody who stands there and takes it.
  const suffer = (raise, strength) => {
    new r.Game().enter();
    r.setInputs([r.idle()]);
    r.layRun({ players: 1, seed: 5, fixture: "footwork" });
    const at = r.fighterIn(0).at.clone(), home = at.clone(), blows = [];
    at.z -= 5;
    raise(at, strength);
    r.listen((name, args) => { if (name === "hurt") blows.push(args[1]); });
    for (let t = 0; t < 60 * 60; t++) {
      r.fighterIn(0).health = 100;
      r.fighterIn(0).at.copy(home);
      r.advance([r.idle()]);
    }
    return blows;
  };
  for (const [raise, blows] of [[(at, s) => r.raiseChimera(at, Math.PI, undefined, s), [21, 28, 25]],
    [(at, s) => r.raiseCentipede(at, 0, undefined, s), [31, 26, 19]]]) {
    const weak = suffer(raise, .7), full = suffer(raise, 1);
    assert.ok(weak.length && full.length);
    const known = (lost, strength) => blows.some(blow => Math.abs(lost - blow * strength * r.incomingDamageScale) < 1e-9);
    assert.ok(full.every(lost => known(lost, 1)), full.join(", "));
    assert.ok(weak.every(lost => known(lost, .7)), weak.join(", "));
    assert.ok(weak.length < full.length, `${weak.length} blows, against ${full.length}`);
  }
});
