import assert from "node:assert/strict";
import test from "node:test";
import { openRules } from "./rules.support.mjs";

// Kills that run on into the next cut, and deeper cuts into an attack.
const r = await openRules();
test.after(() => r.close());
const { flows } = await r.load("/src/wheelingStroke.ts");
const { rigOf } = await r.load("/src/rules/fighter.ts");
const { bestiary } = await r.load("/src/bestiary.ts");
const { beginAttack } = await r.load("/src/rules/attacks.ts");
const cuts = flows.filter(move => move !== "shoulder");

// Nobody comes by themselves. Whoever is put down stands there until the test
// lets go of them, and falls to one cut.
function start({ fixture = "answers", side = 1, study = {}, gifts } = {}) {
  const game = new r.Game().enter(), heard = [];
  let held = true;
  r.setInputs([r.idle()]);
  r.layRun({ seed: 3, players: 1, fixture, gifts, study: { alone: true, ...study } });
  const f = r.fighterAt(0);
  const tick = (input = {}) => {
    game.enter();
    r.Wave.ranksHoldUntil[r.arena] = held ? Infinity : 0;
    if (held) for (const e of r.living.enemies) r.Velocity.at(e).set(0, 0, 0);
    r.listen((name, args) => heard.push([name, ...args]));
    r.advance([{ ...r.idle(), acts: [], ...input }]);
    r.listen(undefined);
    game.enter();
  };
  tick({ acts: [{ k: "begin" }] });
  for (let i = 0; i < 20; i++) tick();
  r.Sword.side[f] = side;
  const yaw = r.Facing.yaw[f], home = { x: r.Position.x[f], z: r.Position.z[f] };
  const heading = degrees => yaw + degrees * Math.PI / 180;
  // Degrees to the right as he stands, mirrored with the guard, and metres away.
  const put = ([degrees, far], { species = "hyena", health = 1 } = {}) => {
    const way = heading(side * degrees), at = { x: home.x - far * Math.sin(way), z: home.z - far * Math.cos(way) };
    const e = r.addEnemy(bestiary.findIndex(entry => entry.species === species), at.x, at.z, r.Position.at(f));
    if (health) r.Health.left[e] = health;
    return e;
  };
  const strike = e => ({ acts: [{ k: "strike", heading: Math.atan2(r.Position.x[f] - r.Position.x[e], r.Position.z[f] - r.Position.z[e]) }] });
  const move = () => r.Wheeling.has(f) ? r.Wheeling.attack.of(f) : undefined;
  return { game, f, tick, heard, move, put, strike, letGo: () => { held = false; }, count: name => heard.filter(([cue]) => cue === name).length };
}

// Who falls to the strikes, and who else is there.
const scenes = {
  carryOn: { falls: [[20, 2.2]], others: [[78, 4.1]] },
  rollOver: { falls: [[20, 2.2]], others: [[-80, 4]] },
  rebound: { falls: [[0, 3.9]], others: [[10, 5.5]] },
  walkThrough: { falls: [[0, 5.2]], others: [[5, 7.6]] },
  turnOut: { falls: [[20, 2.2]], others: [[172, 3.4]] },
  stride: { falls: [[20, 2.2]], others: [[50, 4.9]] },
  windOut: { falls: [[180, 2.2]], others: [[150, 4.5], [178, 4.4], [206, 4.5]] },
  shoulder: { falls: [[20, 2.2]], others: [[50, 12]] },
  // Struck again as soon as each of them has fallen.
  chain: { falls: [[20, 2.2], [85, 4], [-2, 3.9], [180, 2.2]] },
};
function play(name, side, each = () => {}) {
  const scene = start({ side }), { falls, others = [] } = scenes[name], { f } = scene, moves = [];
  const marks = falls.map(at => scene.put(at)), rest = others.map(at => scene.put(at));
  for (let i = 0; i < 3; i++) scene.tick();
  let last, next = 0, kills = -1;
  for (let t = 0; t < 420 && (t < 30 || next < marks.length || scene.move()); t++) {
    const fell = scene.count("enemyKilled");
    const ready = next < marks.length && (next === 0 || fell > kills && r.Wheeling.phase[f] > .66);
    if (ready) { kills = fell; scene.tick(scene.strike(marks[next++])); } else scene.tick();
    const now = scene.move();
    if (now !== last && now) moves.push(now);
    last = now;
    each(scene);
  }
  return { scene, moves, flowed: moves.filter(move => flows.includes(move)), all: marks.length + rest.length };
}

for (const name of Object.keys(scenes)) test(`"${name}" follows a kill from either guard`, () => {
  for (const side of [1, -1]) {
    const { scene, flowed, moves, all } = play(name, side);
    assert.deepEqual(flowed, name === "chain" ? ["carryOn", "rollOver", "turnOut"] : [name], moves.join(" "));
    // One falls to the strike, and everybody else in reach to what follows from it.
    assert.equal(scene.count("enemyKilled"), name === "shoulder" ? 1 : all);
    assert.equal(scene.count("cutInto"), 0);
    assert.equal(r.Flow.deep[scene.f], 0);
  }
});

test("one press kills once more at the most", () => {
  const scene = start(), { f } = scene, strokes = new Set();
  // All round him, so that there is always another one in reach.
  const [first] = [[0, 2.2], [-90, 3.6], [180, 3.6], [90, 3.6], [-135, 4.8]].map(at => scene.put(at));
  for (let t = 0; t < 200; t++) {
    scene.tick(t ? {} : scene.strike(first));
    if (scene.move()) strokes.add(r.Sword.strike[f]);
  }
  assert.ok(strokes.size <= 2, `${strokes.size} cuts`);
});

test("the sword never jumps from one kill into the next", () => {
  // Its turning from tick to tick, in radians per second. No more than in the
  // cut from overhead.
  for (const name of [...cuts, "chain"]) {
    let before, turning, worst = 0;
    play(name, 1, ({ f }) => {
      const { bladeTip, bladeHeel, root } = rigOf(f);
      root.updateMatrixWorld(true);
      const steel = bladeTip.getWorldPosition(bladeTip.position.clone()).sub(bladeHeel.getWorldPosition(bladeTip.position.clone())).normalize();
      const turn = before?.clone().cross(steel).multiplyScalar(60);
      if (turning) worst = Math.max(worst, turn.distanceTo(turning));
      before = steel; turning = turn;
    });
    assert.ok(worst > 1 && worst < 15, `${name}: ${worst.toFixed(1)}`);
  }
});

// Until he does this by himself.
function until(name) {
  const scene = start(), { falls, others = [] } = scenes[name], mark = scene.put(falls[0]);
  others.forEach(at => scene.put(at));
  scene.tick(scene.strike(mark));
  for (let i = 0; i < 200 && scene.move() !== name; i++) scene.tick();
  assert.equal(scene.move(), name);
  return scene;
}
const acts = { strike: { k: "strike", heading: 2 }, leap: { k: "leap", heading: 2 }, press: { k: "press" } };
for (const [name, act] of Object.entries(acts)) test(`the player's ${name} comes at once`, () => {
  const scene = until("shoulder");
  for (let i = 0; i < 30; i++) scene.tick();
  scene.tick({ acts: [act] });
  assert.notEqual(scene.move(), "shoulder");
  if (name === "strike") assert.ok(r.Swinging.has(scene.f) && r.Swinging.phase[scene.f] < .1);
  if (name === "leap") assert.ok(r.Leaping.has(scene.f));
});
test("walking off ends a move that is for standing still", () => {
  const scene = until("shoulder");
  for (let i = 0; i < 3; i++) scene.tick({ x: 1, z: 0 });
  assert.equal(scene.move(), undefined);
});

test("nothing follows when the last of them falls", () => {
  for (const side of [1, -1]) {
    const scene = start({ side }), mark = scene.put([20, 2.2]), moves = new Set();
    scene.tick(scene.strike(mark));
    for (let t = 0; t < 200; t++) { scene.tick(); if (scene.move()) moves.add(scene.move()); }
    assert.equal(scene.count("enemyKilled"), 1);
    assert.ok(!flows.some(move => moves.has(move)), [...moves].join(" "));
    assert.equal(scene.count("flourish"), 0);
  }
});

// Somebody attacks, or only stands there, and he strikes `after` so many ticks.
function meet(species, far, after, attacks = true) {
  const scene = start(), { f } = scene, e = scene.put([20, far], { species, health: 0 }), health = r.Health.left[e];
  for (let i = 0; i < 3; i++) scene.tick();
  if (attacks) {
    scene.letGo();
    // The plain one, without a roar.
    r.Enemy.ordinaryBeforeHeavy[e] = 9;
    r.Enemy.prey[e] = f;
    beginAttack(e, "melee", far, f);
  }
  let landed = 0, deep = 0, lost = 0;
  for (let t = 0; t < after + 75; t++) {
    scene.tick(t === after ? scene.strike(e) : {});
    if (!landed && scene.count("enemyHit") + scene.count("enemyKilled")) { landed = t - after; lost = health - (r.Health.has(e) ? r.Health.left[e] : 0); }
    deep = Math.max(deep, r.Flow.deep[f]);
  }
  return { landed, lost, deep, told: scene.count("cutInto"), hurt: scene.count("hurt") };
}
for (const [species, far] of [["goat", 3.2], ["bull", 3.4]]) test(`a cut into the attack of a ${species} is a deep one, and no safer`, () => {
  const tries = Array.from({ length: 14 }, (_, i) => meet(species, far, 6 * i)), into = tries.filter(({ told }) => told);
  assert.ok(into.length > 1, JSON.stringify(tries));
  const plain = meet(species, far, 0, false);
  assert.ok(plain.landed && !plain.told && !plain.deep);
  for (const { lost, deep, told } of into) { assert.equal(told, 1); assert.ok(deep > .5); assert.equal(lost, plain.lost); }
  // Too late. Nothing turns the blow aside.
  assert.ok(tries.some(({ hurt }) => hurt), "every blow was turned aside");
});

test("the Gale gloves go on as they always have", () => {
  const scene = start({ gifts: ["gale-gloves"] }), { f } = scene;
  scene.put([20, 2.2]);
  for (let i = 0; i < 3; i++) scene.tick();
  scene.tick({ acts: [{ k: "whirl" }] });
  const moves = new Set();
  for (let t = 0; t < 200; t++) { scene.tick(); if (scene.move()) moves.add(scene.move()); }
  assert.ok(scene.count("enemyKilled"), "nobody fell");
  assert.ok(!flows.some(move => moves.has(move)), [...moves].join(" "));
});
