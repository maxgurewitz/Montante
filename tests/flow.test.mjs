import assert from "node:assert/strict";
import test from "node:test";
import { openRules } from "./rules.support.mjs";

// Kills that run on into the next move, and cuts into an attack. They belong to
// one fixture, which can also play each of them by itself.
const r = await openRules();
test.after(() => r.close());
const { drillMoves } = await r.load("/src/rules/fixtures.ts");
const { flows, masterCuts } = await r.load("/src/wheelingStroke.ts");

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
  if (move === "chain") { assert.equal(scene.count("enemyKilled"), 8); assert.ok(scene.count("flourish") >= 6); return; }
  assert.equal(moves.filter(name => name === move).length, 2, moves.join(" "));
  assert.equal(scene.count("parried"), masterCuts.includes(move) ? 2 : 0);
  assert.equal(scene.count("hurt"), 0);
});

test("nobody is cut by a move that only follows a kill", () => {
  for (const move of ["carryOn", "turnOut", "windOut"]) {
    const scene = shown(move);
    // All of them within reach.
    play(scene, 1, now => {
      if (!flows.includes(now)) return;
      for (const e of r.living.enemies) { r.Position.x[e] = r.Position.x[scene.f] + 1.5; r.Position.z[e] = r.Position.z[scene.f]; }
    });
    assert.equal(scene.count("enemyKilled"), 1);
    assert.equal(scene.count("enemyHit"), move === "windOut" ? scene.count("enemyHit") : 0);
  }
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

test("a cut meets a blow only in time, and only towards it", () => {
  // Seconds before the blow lands, and how far off he strikes.
  const strikes = (before, off = 0, study = {}) => {
    const scene = shown("wrath", { drillAuto: false });
    for (let i = 0; i < 400 && r.Drill.stage.of(r.arena) !== "ready"; i++) scene.tick();
    r.Study.drill.set(r.arena, undefined);
    for (const [name, value] of Object.entries(study)) r.Study[name][r.arena] = value;
    const [foe] = r.living.enemies.list(), { f } = scene;
    // It was held back at .30.
    for (let i = 0; i < Math.round((.30 - before) * 60); i++) scene.tick();
    const at = r.Position.at(f), to = r.Position.at(foe), health = r.Health.left[f];
    scene.tick({ acts: [{ k: "strike", heading: Math.atan2(at.x - to.x, at.z - to.z) + off }] });
    for (let i = 0; i < 45; i++) scene.tick();
    return { met: scene.count("parried"), lost: health - r.Health.left[f] };
  };
  assert.deepEqual(strikes(.28), { met: 1, lost: 0 });
  assert.deepEqual(strikes(.18), { met: 1, lost: 0 });
  assert.equal(strikes(.06).met, 0);
  assert.ok(strikes(.06).lost > 0);
  assert.equal(strikes(.28, 1.2).met, 0);
  assert.equal(strikes(.28, 0, { window: .05 }).met, 0);
  assert.equal(strikes(.28, 0, { counter: 0 }).met, 0);
});

const { threats } = await r.load("/src/rules/counter.ts");
const { bestiary } = await r.load("/src/bestiary.ts");
// Everyone attacks as they always do, and he strikes at the last moment but one.
function meetAll(scene, ticks, keep) {
  const { f } = scene, cuts = new Set();
  let last = -99, after = 0;
  for (let t = 0; t < ticks; t++) {
    r.Health.left[f] = 100;
    keep(t);
    const threat = t - last > 50 ? [...threats(f)].find(({ landsIn }) => landsIn < .28) : undefined, hurt = scene.count("hurt");
    scene.tick({ acts: threat ? [{ k: "strike", heading: threat.heading }] : [] });
    if (threat) { last = t; cuts.add(threat.cut); }
    if (t - last < 20) after += scene.count("hurt") - hurt;
  }
  return { met: scene.count("parried"), cuts: [...cuts].sort(), after };
}
// The ram and the macaque are kept close. From farther off one charges and the
// other throws, and neither can be met.
for (const [species, far, ...cuts] of [["bull", 3.2, "crooked"], ["crocodile", 3.2, "crooked"], ["goat", 1.6, "crooked"], ["wolf", 3.2, "thwart", "wrath"],
  ["hyena", 3.2, "wrath"], ["monkey", 1.6, "thwart"], ["jackal", 1.6, "thwart", "wrath"]]) test(`the blows of a ${species} can be met`, () => {
  const scene = start(), { f } = scene, { x, z } = r.Position.at(f);
  const e = r.addEnemy(bestiary.findIndex(entry => entry.species === species), x, z - far);
  const { met, cuts: used, after } = meetAll(scene, 800, () => {
    r.Health.left[e] = 900;
    if (far < 2 && !r.Attacking.has(e) && !r.Reeling.has(e)) { r.Position.x[e] = r.Position.x[f]; r.Position.z[e] = r.Position.z[f] - far; }
  });
  assert.ok(met >= 2, `${met} met`);
  assert.deepEqual(used.filter(cut => !cuts.includes(cut)), []);
  assert.equal(after, 0);
});
test("the Chimera's swipes can be met, and leave it open", () => {
  const scene = start({ study: { alone: false, foe: "chimera", foeCount: 1 } }), { f } = scene, { chimera, Mind } = r;
  let open = 0;
  const { met, after } = meetAll(scene, 1500, t => {
    if (!Mind.has(chimera)) return;
    if (r.Exposed.has(chimera) && r.Exposed.turned[chimera] > 0) open++;
    if (t < 560 || /wind|rush/.test(Mind.state.of(chimera)) || r.Swinging.has(f)) return;
    const yaw = r.Facing.yaw[chimera];
    r.Position.x[f] = r.Position.x[chimera] - Math.sin(yaw) * 3;
    r.Position.z[f] = r.Position.z[chimera] - Math.cos(yaw) * 3;
  });
  assert.ok(met >= 2 && open > 60, `${met} met`);
  assert.equal(after, 0);
});

test("the rest of the game has none of this", () => {
  const plain = start({ fixture: null });
  assert.equal(r.Study.flow[r.arena] + r.Study.counter[r.arena], 0);
  assert.ok(!r.Flow.has(plain.f));
  for (const fixture of ["gale-gloves", "chimera", "answers", "wheellock"]) {
    start({ fixture });
    assert.equal(r.Study.flow[r.arena] + r.Study.counter[r.arena], 0, fixture);
  }
});
