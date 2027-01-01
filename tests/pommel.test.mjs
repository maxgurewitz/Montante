import assert from "node:assert/strict";
import test from "node:test";
import { answerPlayer } from "./answers.support.mjs";
import { openRules } from "./rules.support.mjs";

// The pommel, for whoever is right up against him, and its demonstration.
const r = await openRules();
test.after(() => r.close());
const play = await answerPlayer(r);
const { bestiary } = await r.load("/src/bestiary.ts");
const { upClose } = await r.load("/src/rules/situation.ts");
const formOf = species => bestiary.findIndex(entry => entry.species === species);

// Somebody stands this many degrees to the side, this far away, and is struck.
function strikeAt(degrees, far, { fixture = "pommel", species = "goat", health, side = 1, settle = 90, more = [], study = {} } = {}) {
  const game = new r.Game().enter(), heard = [];
  r.setInputs([r.idle()]);
  r.layRun({ seed: 3, players: 1, fixture, study: { alone: true, ...study } });
  const f = r.fighterAt(0);
  const tick = (acts = []) => {
    r.Wave.ranksHoldUntil[r.arena] = Infinity;
    for (const e of r.living.enemies) r.Velocity.at(e).set(0, 0, 0);
    r.listen((name, args) => heard.push([name, ...args]));
    r.advance([{ ...r.idle(), acts }]);
    r.listen(undefined);
    game.enter();
  };
  tick([{ k: "begin" }]);
  for (let i = 0; i < 20; i++) tick();
  r.Sword.side[f] = side;
  const put = ([degrees, far]) => {
    const way = r.Facing.yaw[f] + degrees * Math.PI / 180;
    const e = r.addEnemy(formOf(species), r.Position.x[f] - far * Math.sin(way), r.Position.z[f] - far * Math.cos(way), r.Position.at(f));
    if (health) r.Health.left[e] = health;
    return { e, way };
  };
  const { e, way } = put([degrees, far]), before = r.Health.left[e];
  more.forEach(put);
  for (let i = 0; i < 3; i++) tick();
  tick([{ k: "strike", heading: way }]);
  const move = r.Wheeling.has(f) ? r.Wheeling.attack.of(f) : undefined;
  for (let i = 0; i < settle; i++) tick();
  return { move, heard, e, lost: before - (r.Health.has(e) ? r.Health.left[e] : 0), names: heard.map(([name]) => name) };
}

test("only somebody right in front of him, and right up against him, gets the pommel", () => {
  for (const side of [1, -1]) {
    for (const [degrees, far] of [[0, 1], [0, 1.4], [30, 1.3], [-30, 1.3]])
      assert.equal(strikeAt(degrees, far, { side, settle: 0 }).move, "pommel", `${degrees}° at ${far} m`);
    for (const [degrees, far] of [[0, upClose + .1], [0, 2.2], [0, 3.8], [55, 1.3], [-55, 1.3], [90, 1.2], [180, 1.2]])
      assert.notEqual(strikeAt(degrees, far, { side, settle: 0 }).move, "pommel", `${degrees}° at ${far} m`);
  }
  // Who else is there makes no difference.
  assert.equal(strikeAt(0, 1.3, { settle: 0, more: [[80, 2], [-90, 2.4], [170, 3]] }).move, "pommel");
});

test("the rest of the game has no pommel yet", () => {
  for (const fixture of ["answers", null]) assert.notEqual(strikeAt(0, 1.2, { fixture, settle: 0 }).move, "pommel");
});

test("it does what a cut does, to one enemy, and doesn't cut", () => {
  const cut = strikeAt(0, 1.3, { fixture: "answers", species: "bull" });
  for (const side of [1, -1]) for (const species of ["bull", "goat", "wolf", "hyena", "monkey"]) {
    const blow = strikeAt(0, 1.3, { side, species, more: [[35, 1.5]] });
    assert.equal(blow.names.filter(name => name === "pommel").length, 1, species);
    assert.equal(blow.names.filter(name => name === "enemyHit" || name === "enemyKilled").length, 1, species);
    assert.ok(!blow.names.includes("cut"), species);
    if (species === "bull") assert.equal(blow.lost, cut.lost);
  }
  assert.ok(strikeAt(0, 1.3, { health: 1 }).names.includes("enemyKilled"));
});

test("his hands stay on the hilt, and the blade stays out of him", () => {
  for (const lead of [0, 1]) {
    const { passes, ticks } = play({ fixture: "pommel", form: formOf("goat"), lead, strikes: 1, still: true, distance: () => 1.25 });
    assert.deepEqual(passes.map(pass => pass.attack), ["pommel"]);
    for (const tick of ticks.filter(tick => tick.swinging)) {
      const at = `guard ${lead} at ${tick.phase.toFixed(2)}`;
      assert.ok(Math.max(...tick.off) < .02, `hand off the hilt, ${at}`);
      assert.ok(tick.trunk > .02 && tick.head > .02, `blade in the body, ${at}`);
      assert.ok(Math.min(...tick.arms) > .05, `blade in an arm, ${at}`);
    }
    // A short step, and no more.
    const gone = ticks.at(-1).at.distanceTo(ticks[0].at);
    assert.ok(gone > .1 && gone < .6, `${gone} m`);
  }
});

// Lets the demonstration run.
function demonstrate(seconds, { study = {}, click } = {}) {
  const game = new r.Game().enter(), strikes = [];
  r.setInputs([r.idle()]);
  r.layRun({ seed: 3, players: 1, fixture: "pommel", study: { alone: true, drill: true, ...study } });
  const f = r.fighterAt(0);
  let was = false, fell = 0;
  for (let t = 0; t < seconds * 60; t++) {
    const acts = t === 0 ? [{ k: "begin" }] : click && t % 120 === 0 ? [{ k: "strike", heading: click }] : [];
    r.listen(name => {
      if (name === "pommel") strikes.at(-1).landed++;
      if (name === "enemyKilled") fell++;
    });
    r.advance([{ ...r.idle(), acts }]);
    r.listen(undefined);
    game.enter();
    const on = r.Wheeling.has(f);
    if (on && !was) strikes.push({ move: r.Wheeling.attack.of(f), side: r.Drill.side[r.arena], landed: 0 });
    was = on;
  }
  return { strikes, fell };
}

test("the demonstration lands every time, from one guard and then the other", () => {
  for (const foe of [undefined, "bull", "wolf", "hyena", "monkey", "crocodile"]) {
    const { strikes, fell } = demonstrate(20, { study: { foe } });
    assert.ok(strikes.length >= 6, `${foe}: ${strikes.length}`);
    strikes.slice(0, -1).forEach((strike, i) => {
      assert.equal(strike.move, "pommel", foe);
      assert.equal(strike.landed, 1, `${foe}, strike ${i}`);
      if (i) assert.equal(strike.side, -strikes[i - 1].side);
    });
    assert.ok(fell, `${foe} never fell`);
  }
});

test("without playing by itself it waits for a click, wherever that points", () => {
  assert.equal(demonstrate(5, { study: { drillAuto: false } }).strikes.length, 0);
  const { strikes } = demonstrate(9, { study: { drillAuto: false }, click: 2.4 });
  assert.ok(strikes.length >= 3);
  for (const { move, landed } of strikes.slice(0, -1)) assert.deepEqual([move, landed], ["pommel", 1]);
});
