import assert from "node:assert/strict";
import test from "node:test";
import { openRules } from "./rules.support.mjs";

// Kills that run on into the next cut, and deeper cuts into an attack. They
// belong to one fixture, which can also play each of them by itself.
const r = await openRules();
test.after(() => r.close());
const { drillMoves } = await r.load("/src/rules/fixtures.ts");
const { flows } = await r.load("/src/wheelingStroke.ts");
const { rigOf } = await r.load("/src/rules/fighter.ts");
const { bestiary } = await r.load("/src/bestiary.ts");
const rests = ["shoulder", "salute"], cuts = flows.filter(move => !rests.includes(move)), foes = ["wolf", "goat", "bull"];

function start({ fixture = "flow", study = {} } = {}) {
  const game = new r.Game().enter(), heard = [];
  r.setInputs([r.idle()]);
  r.layRun({ seed: 3, players: 1, ...fixture && { fixture }, study: { alone: true, ...study } });
  const f = r.fighterAt(0);
  const tick = (input = {}) => {
    game.enter();
    r.listen((name, args) => heard.push([name, ...args]));
    r.advance([{ ...r.idle(), acts: [], ...input }]);
    r.listen(undefined);
    game.enter();
  };
  tick({ acts: [{ k: "begin" }] });
  for (let i = 0; i < 20; i++) tick();
  const move = () => r.Wheeling.has(f) ? r.Wheeling.attack.of(f) : undefined;
  return { game, f, tick, heard, move, count: name => heard.filter(([cue]) => cue === name).length };
}
const shown = (move, study) => start({ study: { drill: move, ...study } });
// Everything he does until the scene has been laid out `times` times more.
function play(scene, times, each = () => {}) {
  const moves = [], sides = [];
  let last, stage = "set";
  for (let t = 0, most = 700 * times; t < most && times > 0; t++) {
    scene.tick();
    const now = scene.move(), at = r.Drill.stage.of(r.arena);
    if (now !== last && now) moves.push(now);
    last = now;
    if (at !== stage && at === "on") sides.push(r.Drill.side[r.arena]);
    if (at !== stage && at === "set") times--;
    stage = at;
    each(now);
  }
  assert.equal(times, 0, "the scene never came to its end");
  return { moves, sides };
}

for (const move of drillMoves) test(`"${move}" comes out from either guard`, () => {
  const scene = shown(move);
  const { moves, sides } = play(scene, 2);
  assert.deepEqual(sides, [1, -1]);
  assert.equal(scene.count("hurt"), 0);
  if (foes.includes(move)) { assert.equal(scene.count("cutInto"), 2); assert.equal(scene.count("enemyKilled") + scene.count("enemyHit"), 2); return; }
  assert.equal(scene.count("cutInto"), 0);
  if (move === "chain") { assert.equal(scene.count("enemyKilled"), 8); assert.deepEqual(moves.filter(name => flows.includes(name)), [..."12"].flatMap(() => ["carryOn", "rollOver", "turnOut"])); return; }
  assert.equal(moves.filter(name => name === move).length, 2, moves.join(" "));
  // One falls to the strike, and everybody else to what follows from it.
  assert.equal(scene.count("enemyKilled"), rests.includes(move) ? 2 : move === "windOut" ? 8 : 4);
});

test("one press kills once more at the most", () => {
  const scene = start(), { f } = scene, { x, z } = r.Position.at(f), cut = new Set();
  const put = (dx, dz) => { const e = r.addEnemy(bestiary.findIndex(({ species }) => species === "hyena"), x + dx, z + dz); r.Health.left[e] = 1; return e; };
  // All round him, so that there is always another one in reach.
  for (const [dx, dz] of [[0, -2.2], [-3.6, 0], [0, 3.6], [3.6, 0], [-3.4, 3.4]]) put(dx, dz);
  for (let t = 0; t < 200; t++) {
    for (const e of r.living.enemies) r.Enemy.timer[e] = 9;
    scene.tick({ acts: t ? [] : [{ k: "strike", heading: 0 }] });
    if (scene.move()) cut.add(r.Sword.strike[f]);
  }
  assert.ok(cut.size <= 2, `${cut.size} cuts`);
});

test("the sword never jumps from one kill into the next", () => {
  // Its turning from tick to tick, in radians per second. No more than in the
  // cut from overhead, which the whole game has.
  const jolts = move => {
    const scene = shown(move);
    let before, turning, worst = 0;
    play(scene, 1, () => {
      const { bladeTip, bladeHeel, root } = rigOf(scene.f);
      root.updateMatrixWorld(true);
      const steel = bladeTip.getWorldPosition(bladeTip.position.clone()).sub(bladeHeel.getWorldPosition(bladeTip.position.clone())).normalize();
      const turn = before?.clone().cross(steel).multiplyScalar(60), stage = r.Drill.stage.of(r.arena);
      if (turning && stage !== "set") worst = Math.max(worst, turn.distanceTo(turning));
      before = steel; turning = stage === "set" ? undefined : turn;
    });
    return worst;
  };
  for (const move of [...cuts, "chain"]) { const worst = jolts(move); assert.ok(worst < 15, `${move}: ${worst.toFixed(1)}`); }
});

const acts = { strike: { k: "strike", heading: 2 }, leap: { k: "leap", heading: 2 }, press: { k: "press" } };
for (const [name, act] of Object.entries(acts)) test(`the player's ${name} comes at once`, () => {
  const scene = shown("shoulder");
  while (scene.move() !== "shoulder") scene.tick();
  for (let i = 0; i < 30; i++) scene.tick();
  // Free play from here on.
  r.Study.drill.set(r.arena, undefined);
  scene.tick({ acts: [act] });
  assert.notEqual(scene.move(), "shoulder");
  if (name === "strike") assert.ok(r.Swinging.has(scene.f) && r.Swinging.phase[scene.f] < .1);
  if (name === "leap") assert.ok(r.Leaping.has(scene.f));
});
test("walking off ends a move that is for standing still", () => {
  const scene = shown("salute");
  while (scene.move() !== "salute") scene.tick();
  r.Study.drill.set(r.arena, undefined);
  for (let i = 0; i < 3; i++) scene.tick({ x: 1, z: 0 });
  assert.equal(scene.move(), undefined);
});

test("a cut into an attack is no later, hurts as much and risks as much as any other", () => {
  // `held` seconds to go until the blow lands. He strikes either way.
  const strikes = (into, held, foe = "goat") => {
    const scene = shown(foe, { drillAuto: false }), { f } = scene;
    for (let i = 0; i < 400 && r.Drill.stage.of(r.arena) !== "ready"; i++) scene.tick();
    const [e] = r.living.enemies.list(), health = r.Health.left[e], at = r.Position.at(f), to = r.Position.at(e);
    r.Study.drill.set(r.arena, undefined);
    r.Study.into[r.arena] = into;
    for (let i = 0; i < held; i++) scene.tick();
    scene.tick({ acts: [{ k: "strike", heading: Math.atan2(at.x - to.x, at.z - to.z) }] });
    let landed = 0, deep = 0;
    for (let t = 1; t < 70; t++) {
      scene.tick();
      if (!landed && scene.count("enemyHit") + scene.count("enemyKilled")) { landed = t; }
      deep = Math.max(deep, r.Flow.has(f) ? r.Flow.deep[f] : 0);
    }
    return { landed, lost: health - r.Health.left[e], hurt: scene.count("hurt"), told: scene.count("cutInto"), deep: deep > .5 };
  };
  const plain = strikes(0, 0), deep = strikes(1, 0);
  // The lean moves the edge by a hair, so it is the same to a thirtieth of a second.
  assert.ok(Math.abs(deep.landed - plain.landed) <= 2);
  assert.equal(deep.lost, plain.lost);
  assert.equal(deep.hurt, plain.hurt);
  assert.ok(deep.landed && deep.told === 1 && deep.deep && !deep.hurt);
  assert.ok(!plain.told && !plain.deep);
  // Too late. Nothing turns the blow aside.
  const late = strikes(1, 40), lateAnyway = strikes(0, 40);
  assert.ok(late.hurt > 0);
  assert.equal(late.hurt, lateAnyway.hurt);
});
test("whoever isn't attacking gets an ordinary cut", () => {
  const scene = shown("carryOn");
  let deep = 0;
  play(scene, 1, () => { deep = Math.max(deep, r.Flow.deep[scene.f]); });
  assert.equal(deep, 0);
});

test("the rest of the game has none of this", () => {
  const plain = start({ fixture: null });
  assert.equal(r.Study.flow[r.arena] + r.Study.into[r.arena], 0);
  assert.ok(!r.Flow.has(plain.f));
  for (const fixture of ["gale-gloves", "chimera", "answers", "wheellock"]) {
    start({ fixture });
    assert.equal(r.Study.flow[r.arena] + r.Study.into[r.arena], 0, fixture);
  }
});
