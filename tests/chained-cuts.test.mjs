import assert from "node:assert/strict";
import test, { after } from "node:test";
import { Vector3 } from "three";
import { openRules } from "./rules.support.mjs";

const r = await openRules();
after(() => r.close());
const { palmAt } = await r.load("/src/swordsmanPose.ts"), { greatsword } = await r.load("/src/greatsword.ts");
const { Position, Wheeling, Swinging } = r;
const up = new Vector3(0, .08, 0);

// How near the steel comes to a stretch of the body.
function gap(a, b, c, d) {
  let least = Infinity;
  const p = new Vector3(), q = new Vector3();
  for (let i = 0; i <= 24; i++) {
    p.lerpVectors(a, b, i / 24);
    for (let j = 0; j <= 8; j++) least = Math.min(least, p.distanceTo(q.lerpVectors(c, d, j / 8)));
  }
  return least;
}
// Cut after cut, with presses at a phase of our choosing, watching every tick.
function play({ fixture = "chained-cuts", cuts = 7, at = () => .5, heading = () => 0, x = 0, z = 0, lead = 0 } = {}) {
  const game = new r.Game().enter();
  r.setInputs([r.idle()]);
  r.layRun({ seed: 7, players: 1, fixture, study: { alone: true, ...fixture === "chained-cuts" && { chain: "always" } } });
  const step = (acts = [], moving = false) => { game.enter(); r.advance([{ ...r.idle(), x: moving ? x : 0, z: moving ? z : 0, acts }]); game.enter(); };
  step([{ k: "begin" }]);
  const f = r.fighterAt(0), passes = [], ticks = [];
  for (let i = 0; i < 40; i++) step();
  r.setYaw(f, 0);
  for (let i = 0; i < 30; i++) step([], i > 10);
  // Cuts thrown first, to begin from the other guard.
  for (let k = 0; k < lead; k++) { step([{ k: "strike", heading: 0 }]); while (Swinging.has(f)) step(); }
  let pass = -1, resting = 0;
  step([{ k: "strike", heading: heading(0) }], true);
  for (let t = 0; t < 1500 && resting < 30; t++) {
    const swinging = Swinging.has(f);
    if (swinging && Wheeling.pass[f] !== pass) {
      pass = Wheeling.pass[f];
      passes.push({ attack: Wheeling.attack.of(f), link: Wheeling.link.of(f), hand: Wheeling.hand[f] });
    }
    if (!swinging) resting++;
    r.recallStance(f);
    const hero = r.rigOf(f), at0 = Position.at(f);
    hero.root.updateMatrixWorld(true);
    const point = (node, py = 0, pz = 0) => node.localToWorld(new Vector3(0, py, pz));
    const guard = point(hero.weapon, .265), tip = point(hero.bladeTip), pommel = point(hero.weapon, greatsword.pommel), neck = point(hero.arms[0]).lerp(point(hero.arms[1]), .5);
    const hips = point(hero.thighs[0]).lerp(point(hero.thighs[1]), .5), head = point(hero.head, .13);
    ticks.push({ pass, swinging, phase: r.swingOf(f), axis: tip.clone().sub(pommel).normalize(), tip: tip.clone().sub(at0),
      trunk: gap(guard, tip, hips, neck), head: gap(guard, tip, head, head.clone().add(up)),
      arms: [0, 1].map(i => gap(guard, tip, point(hero.arms[i]), point(hero.forearms[i]))),
      off: [0, 1].map(i => palmAt(hero, i, new Vector3()).sub(pommel).cross(tip.clone().sub(pommel).normalize()).length()),
      feet: hero.feet.map(foot => point(foot, -.045, -.06)) });
    const press = swinging && Swinging.phase[f] >= at(passes.length) && Wheeling.queued.of(f) === undefined && passes.length < cuts;
    step(press ? [{ k: "strike", heading: heading(passes.length) }] : [], true);
  }
  assert.ok(resting >= 30, "the chain comes to an end");
  return { passes, ticks };
}

test("chained cuts follow the composed rule: open, drop, return, then cross to the other side", () => {
  const { passes } = play({ cuts: 8 });
  assert.deepEqual(passes.map(p => p.link), ["opening", "dropping", "returning", "crossing", "dropping", "returning", "crossing", "dropping"]);
  assert.deepEqual(passes.map(p => p.hand), [1, 1, 1, -1, -1, -1, 1, 1]);
  assert.ok(passes.every(p => p.attack === "chained"));
});

const cases = { "pressed early": { at: () => .3 }, "pressed late": { at: () => .9 }, "pressed in no rhythm": { at: k => [.3, .88, .55, .72][k % 4] },
  "from the other guard": { lead: 1 }, walking: { z: -1 }, "walking sideways": { x: 1 }, turning: { heading: k => .5 * k } };
for (const [name, options] of Object.entries(cases)) test("the chained blade moves smoothly and clears the body: " + name, () => {
  const { passes, ticks } = play(options);
  assert.equal(passes.length, 7);
  let last;
  for (const t of ticks) {
    const where = `${name}, cut ${t.pass + 1} at ${t.phase.toFixed(2)}`;
    if (t.swinging) {
      assert.ok(t.trunk > .22 && t.head > .15, `${where}: body ${t.trunk.toFixed(2)} head ${t.head.toFixed(2)}`);
      assert.ok(Math.min(...t.arms) > .08, `${where}: arms ${t.arms.map(v => v.toFixed(2))}`);
      assert.ok(Math.max(...t.off) < .02, `${where}: a hand leaves the grip`);
    }
    if (last) assert.ok(last.axis.angleTo(t.axis) * 60 < 26, `${where}: the blade jumps at ${(last.axis.angleTo(t.axis) * 60).toFixed(1)} rad/s`);
    last = t;
  }
});

test("standing chained cuts walk forward on planted boots", () => {
  const { ticks } = play({ cuts: 6 });
  let last, ahead = 0, crossings = 0;
  for (const t of ticks) {
    const lead = Math.sign(Math.round((t.feet[0].z - t.feet[1].z) * 10));
    if (t.swinging && lead && lead !== ahead) { ahead = lead; crossings++; }
    if (last) for (const i of [0, 1]) if (t.feet[i].y < .034 && last.feet[i].y < .034)
      assert.ok(Math.hypot(t.feet[i].x - last.feet[i].x, t.feet[i].z - last.feet[i].z) < .02, `boot ${i} slides in cut ${t.pass + 1} at ${t.phase.toFixed(2)}`);
    last = t;
  }
  assert.ok(crossings >= 6, "one step for each cut");
});

test("the edge is fastest at the front, and sweeps right across it", () => {
  const { ticks } = play({ cuts: 7 });
  for (let pass = 0; pass < 7; pass++) {
    const own = ticks.filter(t => t.pass === pass && t.swinging), speed = [];
    for (let i = 1; i < own.length; i++) speed.push([own[i].phase, own[i].tip.distanceTo(own[i - 1].tip) * 60]);
    const mean = (from, to) => { const v = speed.filter(([p]) => p >= from && p < to).map(([, v]) => v); return v.reduce((a, b) => a + b, 0) / v.length; };
    assert.ok(mean(.45, .62) > 32, `cut ${pass + 1} hits at ${mean(.45, .62).toFixed(0)} m/s`);
    assert.ok(mean(.45, .62) > 1.4 * mean(.1, .35), `cut ${pass + 1} builds speed`);
    const bearings = own.filter(t => t.phase > .4 && t.phase < .8).map(t => Math.atan2(t.tip.x, -t.tip.z));
    assert.ok(Math.max(...bearings) > .8 && Math.min(...bearings) < -.8, `cut ${pass + 1} crosses the front`);
  }
});

// The fixture as it is played, against foes who are held where we put them.
function duel(foesAt, { cuts = 6, sprint = false } = {}) {
  const game = new r.Game().enter();
  r.setInputs([r.idle()]);
  r.layRun({ seed: 7, players: 1, fixture: "chained-cuts", study: { alone: true } });
  const f = r.fighterAt(0), attacks = [];
  let foes = [], pass = -1;
  const step = (acts = []) => {
    foes.forEach((e, i) => { const [x, z] = foesAt(attacks.length)[i]; Position.x[e] = Position.x[f] + x; Position.z[e] = Position.z[f] + z; r.Health.left[e] = 900; });
    game.enter(); r.advance([{ ...r.idle(), z: sprint ? -1 : 0, acts }]); game.enter();
  };
  step([{ k: "begin" }]);
  for (let i = 0; i < 40; i++) step();
  r.setYaw(f, 0);
  for (const e of r.living.enemies.list()) r.destroy(e);
  foes = foesAt(0).map(([x, z]) => r.addEnemy(0, Position.x[f] + x, Position.z[f] + z));
  step([{ k: "strike", heading: 0 }]);
  for (let t = 0; t < 700 && Swinging.has(f); t++) {
    if (Wheeling.pass[f] !== pass) { pass = Wheeling.pass[f]; attacks.push(Wheeling.attack.of(f)); }
    const press = Swinging.phase[f] > .4 && Wheeling.queued.of(f) === undefined && attacks.length < cuts;
    step(press ? [{ k: "strike", heading: 0 }] : []);
  }
  return attacks.map(a => a === "chained");
}
const far = [9, 0];
test("in play the rule waits for the third cut in a row at a lone enemy in front", () => {
  assert.deepEqual(duel(() => [[0, -2.4]]), [false, false, true, true, true, true]);
  assert.ok(!duel(() => [[0, -2.4], [2.4, 0]]).some(Boolean), "not with another at his side");
  assert.ok(!duel(() => [[0, 2.4]]).some(Boolean), "not with the only one behind him");
  assert.ok(!duel(() => [far]).some(Boolean), "not at thin air");
  assert.deepEqual(duel(n => [[0, -2.4], n >= 4 ? [2.4, 0] : far]), [false, false, true, true, false, false], "wide cuts again when another closes in");
});

test("a strike behind leaves the chain, and other scenes keep their own cuts", () => {
  const { passes } = play({ cuts: 4, heading: k => k >= 2 ? Math.PI : 0 });
  assert.equal(passes[1].attack, "chained");
  assert.notEqual(passes[2].attack, "chained");
  for (const fixture of ["monkey", "normal"]) assert.ok(play({ fixture, cuts: 4 }).passes.every(p => p.attack !== "chained"));
});
