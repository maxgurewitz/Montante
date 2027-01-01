import assert from "node:assert/strict";
import test from "node:test";
import { Vector3 } from "three";
import { answerPlayer } from "./answers.support.mjs";
import { openRules } from "./rules.support.mjs";

// The pommel, for whoever is right up against him, and its demonstration.
const r = await openRules();
test.after(() => r.close());
const play = await answerPlayer(r);
const { bestiary } = await r.load("/src/bestiary.ts");
const { upClose } = await r.load("/src/rules/situation.ts");
const { skullOf } = await r.load("/src/rules/bodies.ts");
const { greatsword } = await r.load("/src/greatsword.ts");
const { rigOf } = await r.load("/src/rules/fighter.ts");
const formOf = species => bestiary.findIndex(entry => entry.species === species);

// Somebody's head is this many degrees to the side, this far away, and is struck at.
function strikeAt(degrees, far, { fixture = "pommel", species = "hyena", health, side = 1, settle = 90, more = [], study = {} } = {}) {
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
    // It looks at him, and its head is in front of the rest of it.
    for (let i = 0; i < 12; i++) {
      tick();
      const skull = skullOf(e), at = r.Position.at(e), f0 = r.Position.at(f);
      at.x += f0.x - far * Math.sin(way) - skull.x;
      at.z += f0.z - far * Math.cos(way) - skull.z;
    }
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
    for (const [degrees, far] of [[0, .6], [0, 1.1], [30, .9], [-30, .9]])
      assert.equal(strikeAt(degrees, far, { side, settle: 0 }).move, "pommel", `${degrees}° at ${far} m`);
    for (const [degrees, far] of [[0, upClose + .15], [0, 2.2], [0, 3.8], [55, .9], [-55, .9], [90, .9], [180, .9]])
      assert.notEqual(strikeAt(degrees, far, { side, settle: 0 }).move, "pommel", `${degrees}° at ${far} m`);
  }
  // Who else is there makes no difference.
  assert.equal(strikeAt(0, .9, { settle: 0, more: [[80, 2], [-90, 2.4], [170, 3]] }).move, "pommel");
});

test("a head that is too high for it gets the usual cuts", () => {
  for (const species of ["bull", "goat", "jackal", "wolf", "crocodile"]) assert.notEqual(strikeAt(0, .9, { species, settle: 0 }).move, "pommel", species);
  for (const species of ["hyena", "monkey"]) assert.equal(strikeAt(0, .9, { species, settle: 0 }).move, "pommel", species);
});

test("the rest of the game has no pommel yet", () => {
  for (const fixture of ["answers", null]) assert.notEqual(strikeAt(0, .9, { fixture, settle: 0 }).move, "pommel");
});

test("it does what a cut does, to one enemy, and doesn't cut", () => {
  const cut = strikeAt(0, .9, { fixture: "answers", species: "hyena", health: 9 });
  for (const side of [1, -1]) for (const species of ["hyena", "monkey"]) {
    const blow = strikeAt(0, .9, { side, species, health: 9, more: [[35, 1.3]] });
    assert.equal(blow.names.filter(name => name === "pommel").length, 1, species);
    assert.equal(blow.names.filter(name => name === "enemyHit" || name === "enemyKilled").length, 1, species);
    assert.ok(!blow.names.includes("cut"), species);
    if (species === "hyena") assert.equal(blow.lost, cut.lost);
  }
  assert.ok(strikeAt(0, .9, { health: 1 }).names.includes("enemyKilled"));
});

test("his hands stay on the hilt, and the blade stays out of him", () => {
  for (const lead of [0, 1]) {
    const { passes, ticks } = play({ fixture: "pommel", form: formOf("hyena"), lead, strikes: 1, still: true, distance: () => 1.45 });
    assert.deepEqual(passes.map(pass => pass.attack), ["pommel"]);
    for (const tick of ticks.filter(tick => tick.swinging)) {
      const at = `guard ${lead} at ${tick.phase.toFixed(2)}`;
      assert.ok(Math.max(...tick.off) < .02, `hand off the hilt, ${at}`);
      assert.ok(tick.trunk > .02 && tick.head > .02, `blade in the body, ${at}`);
      assert.ok(Math.min(...tick.arms) > .05, `blade in an arm, ${at}`);
    }
    // A short step, and no more.
    const gone = ticks.at(-1).at.distanceTo(ticks[0].at);
    assert.ok(gone > .02 && gone < .6, `${gone} m`);
  }
});

test("it goes into the middle of a combination, and a cut follows from it", () => {
  for (const lead of [0, 1]) for (const turn of [0, 1.1]) {
    const { passes, ticks } = play({ fixture: "pommel", form: formOf("hyena"), lead, strikes: 3, press: () => .6, distance: n => {
      // It looks at him.
      for (const e of r.living.enemies) r.setYaw(e, (n ? turn : 0) + Math.PI);
      return n === 1 ? 1.45 : 2.6;
    }, heading: n => n ? turn : 0 });
    const moves = passes.map(({ attack }) => attack);
    assert.ok(moves[0] !== "pommel" && moves[1] === "pommel" && moves[2] !== "pommel", moves.join());
    assert.ok(ticks.some(tick => tick.pass === 1 && tick.struck), `it misses at ${turn}`);
    // He goes straight on.
    for (const tick of ticks.filter(tick => tick.swinging)) assert.ok(Math.max(...tick.off) < .03 && tick.trunk > .1, `${tick.pass}: ${tick.phase}`);
  }
});

test("after a kill the pommel goes before the cuts that follow from one", () => {
  const game = new r.Game().enter();
  r.setInputs([r.idle()]);
  r.layRun({ seed: 7, players: 1, fixture: "pommel", study: { alone: true } });
  const f = r.fighterAt(0), step = (acts = []) => r.advance([{ ...r.idle(), acts }]);
  step([{ k: "begin" }]);
  for (let i = 0; i < 40; i++) step();
  for (const e of r.living.enemies.list()) r.destroy(e);
  r.setYaw(f, 0);
  const at = r.Position.at(f), first = r.addEnemy(formOf("hyena"), at.x, at.z - 2.5);
  r.Health.left[first] = .1;
  step([{ k: "strike", heading: 0 }]);
  let next, moves = [], pass = -1;
  for (let i = 0; i < 160; i++) {
    if (![...r.living.enemies].includes(first) && next === undefined) {
      next = r.addEnemy(formOf("hyena"), at.x, at.z - 1.45);
      step([{ k: "strike", heading: 0 }]);
    }
    if (next !== undefined && [...r.living.enemies].includes(next)) { r.Health.left[next] = 900; r.Position.x[next] = at.x; r.Position.z[next] = at.z - 1.45; r.setYaw(next, Math.PI); }
    step();
    if (r.Wheeling.has(f) && r.Wheeling.pass[f] !== pass) { pass = r.Wheeling.pass[f]; moves.push(r.Wheeling.attack.of(f)); }
  }
  assert.notEqual(moves[0], "pommel");
  assert.equal(moves[1], "pommel", moves.join());
});

test("it comes down on the head from above, with the blade standing up behind it", () => {
  for (const foe of ["hyena", "monkey"]) {
    const ticks = demonstrate(5, { study: { foe } }).strikes[0].ticks, hit = ticks.findIndex(tick => tick.skull);
    const top = Math.max(...ticks.slice(0, hit).map(tick => tick.end.y)), { skull, at, axis } = ticks[hit];
    assert.ok(top > 1.95, `${foe}: only ${top} m up`);
    assert.ok(top > ticks[hit].end.y + .1, `${foe}: not from above`);
    // On the skull itself, from the front or from above.
    assert.ok(at.distanceTo(skull) < .35, `${foe}: ${at.distanceTo(skull)} m from the skull`);
    // The butt goes first, along the line of the sword.
    const way = ticks[hit].end.clone().sub(ticks[hit - 1].end).normalize();
    assert.ok(way.dot(axis) < -.8, `${foe}: ${way.dot(axis)}`);
    assert.ok(axis.y > .45, `${foe}: the blade is ${axis.y} up`);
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
    const foe = [...r.living.enemies][0], skull = foe && skullOf(foe).clone();
    let at;
    r.listen((name, args) => {
      if (name === "pommel") { strikes.at(-1).landed++; at = args[2].clone(); }
      if (name === "enemyKilled") fell++;
    });
    r.advance([{ ...r.idle(), acts }]);
    r.listen(undefined);
    game.enter();
    const on = r.Wheeling.has(f);
    if (on && !was) strikes.push({ move: r.Wheeling.attack.of(f), side: r.Drill.side[r.arena], landed: 0, ticks: [] });
    if (on) {
      r.recallStance(f);
      const { weapon, bladeTip, root } = rigOf(f);
      root.updateMatrixWorld(true);
      const end = weapon.localToWorld(new Vector3(0, greatsword.pommel, 0));
      strikes.at(-1).ticks.push({ end, axis: bladeTip.getWorldPosition(new Vector3()).sub(end).normalize(), ...at && { at, skull } });
    }
    was = on;
  }
  return { strikes, fell };
}

test("the demonstration lands every time, from one guard and then the other", () => {
  for (const foe of [undefined, "hyena", "monkey"]) {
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
