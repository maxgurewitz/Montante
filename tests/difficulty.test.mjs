// How a run gets harder: gently at first, then as far as it ever went.
import assert from "node:assert/strict";
import { after, before, test } from "node:test";
import { openRules } from "./rules.support.mjs";

let r, waves;
before(async () => { r = await openRules(); waves = await r.load("/src/waves.ts"); });
after(() => r.close());

const near = (a, b) => assert.ok(Math.abs(a - b) < 1e-9, `${a} is not ${b}`);
const theBoss = () => r.grizzlyLives() ? { strength: r.GrizzlyMind.strength[r.grizzly], maximum: r.grizzlyMaximum(), health: r.grizzlyHealth() }
  : r.cyclopsLives() ? { strength: r.Cyclops.strength[r.cyclops], maximum: r.cyclopsMaximum(), health: r.cyclopsHealth() }
  : r.chimeraLives() ? { strength: r.Mind.strength[r.chimera], maximum: r.chimeraMaximum(), health: r.chimeraHealth() }
  : { strength: r.Pack.strength[r.centipede], maximum: r.centipedeMaximum(), health: r.centipedeHealth() };
const order = ["chimera", "centipede", "cyclops", "grizzly"], bossOf = wave => order[(wave / 5 - 1) % 4];
const present = () => order.filter(kind => ({ chimera: r.chimeraLives, centipede: r.centipedeLives, cyclops: r.cyclopsLives, grizzly: r.grizzlyLives })[kind]());
// Begin a run at the start of a wave.
function reach(wave, fixture) {
  new r.Game().enter();
  r.setInputs([r.idle()]);
  r.layRun({ players: 1, seed: 5, fixture });
  if (!fixture) r.resume({ version: 1, seed: 5, wave, stage: "fight", health: 100, kills: 0, owned: [],
    defeated: order.slice(0, Math.ceil(wave / 5) - 1), lastBoss: wave > 5 ? bossOf(5 * (Math.ceil(wave / 5) - 1)) : undefined });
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
    const { number, size: total, queued } = r.Wave, { arena } = r;
    assert.equal(number[arena], wave);
    assert.equal(total[arena], size);
    let most = 0;
    for (let t = 0; t < 900; t++) {
      r.Health.left[r.fighterAt(0)] = 100;
      most = Math.max(most, r.living.enemies.count);
      assert.equal(queued[arena] + r.living.enemies.count, size);
      r.advance([r.idle()]);
    }
    assert.equal(most, limit, `wave ${wave}`);
  }
});

test("bosses gain strength until the fourth, and practice bosses always have all of it", () => {
  for (const [wave, strength, health] of [[5, .7, 31.36], [10, .8, 34], [15, .9, 40.32], [20, 1, 48], [25, 1, 44.8], [30, 1, 36], [35, 1, 44.8], [40, 1, 48]]) {
    reach(wave);
    const boss = theBoss();
    assert.deepEqual(present(), [bossOf(wave)], `wave ${wave}`);
    assert.equal(boss.strength, strength);
    near(boss.maximum, health);
    near(boss.health, health);
  }
  for (const [fixture, health] of [["chimera", 44.8], ["centipede", 36]]) {
    reach(5, fixture);
    near(theBoss().health, health);
  }
});

test("a weaker boss hits more softly and attacks less often", () => {
  // Somebody who takes it, and is put back on the spot from time to time.
  const suffer = (raise, strength) => {
    new r.Game().enter();
    r.setInputs([r.idle()]);
    r.layRun({ players: 1, seed: 5, fixture: "monkey", study: { alone: true } });
    const f = r.fighterAt(0), at = r.Position.at(f).clone(), home = at.clone(), blows = [];
    at.z -= 5;
    raise(at, strength);
    r.listen((name, args) => { if (name === "hurt") blows.push(args[1]); });
    for (let t = 0; t < 60 * 60; t++) {
      r.Health.left[f] = 100;
      if (t % 90 === 0) r.Position.at(f).copy(home);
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

test("a run carries its weather along, and a boss clears the sky", async () => {
  const { forecast } = await r.load("/src/forecast.ts"), { Wave, Run, arena } = r;
  let seed = 1;
  while (!forecast(seed, 4)) seed++;
  const due = forecast(seed, 4), resume = wave => {
    new r.Game().enter();
    r.setInputs([r.idle()]);
    r.layRun({ players: 1, seed });
    r.resume({ version: 1, seed, wave, stage: "fight", health: 100, kills: 0, played: 5000, owned: [], defeated: [] });
  };
  resume(4);
  assert.equal(Wave.weather.of(arena), due.kind);
  assert.equal(Wave.weatherFrom[arena], Run.played[arena] + Math.round(due.after * 60));
  r.nextWave();
  assert.equal(Wave.number[arena], 5);
  assert.equal(Wave.weather.of(arena), undefined);
  // It lasts until its wave is won, and the next one begins clear.
  seed = 1;
  while (!forecast(seed, 2)) seed++;
  resume(2);
  const { kind } = forecast(seed, 2), { waveSky } = await r.load("/src/rules/waves.ts");
  Run.played[arena] = Wave.weatherFrom[arena] + 60 * 300;
  assert.deepEqual(waveSky(), { kind, age: 300, won: undefined });
  Wave.intermission[arena] = 1;
  assert.equal(waveSky().won.since, 1);
  r.nextWave();
  assert.equal(Wave.weather.of(arena), undefined);
  resume(2);
  r.layRun({ players: 1, seed });
  assert.equal(Wave.weather.of(arena), undefined, "a new run has a clear sky");
});
