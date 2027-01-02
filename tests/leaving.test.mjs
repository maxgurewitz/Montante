import assert from "node:assert/strict";
import test from "node:test";
import { Vector3 } from "three";
import { openRules } from "./rules.support.mjs";

// The strikes at somebody he moves away from, which only their fixture has.
const r = await openRules();
test.after(() => r.close());
const { palmAt } = await r.load("/src/swordsmanPose.ts"), { greatsword } = await r.load("/src/greatsword.ts");
const { humanFit } = await r.load("/src/humanFit.ts"), { groundY } = await r.load("/src/world.ts");
const { bestiary } = await r.load("/src/bestiary.ts");
const turn = a => Math.atan2(Math.sin(a), Math.cos(a)), degrees = a => turn(a) * 180 / Math.PI;
const formOf = species => bestiary.findIndex(entry => entry.species === species);

function gap(a, b, c, d) {
  let least = Infinity;
  const p = new Vector3(), q = new Vector3();
  for (let i = 0; i <= 24; i++) {
    p.lerpVectors(a, b, i / 24);
    for (let j = 0; j <= 8; j++) least = Math.min(least, p.distanceTo(q.lerpVectors(c, d, j / 8)));
  }
  return least;
}

// He looks along `faces` and goes along 0 for a while, and then strikes at somebody
// at `at` degrees to the left of that. They stand, or come after him.
function strikes({ fixture = "leaving", faces = 180, goes = 1, run = 12, at = 180, far = 2, comes = 0, side = 1, species = "wolf", more = [], count = 1, ticks = 100 } = {}) {
  const game = new r.Game().enter(), seen = [], moves = [], hits = [], rad = Math.PI / 180;
  r.setInputs([r.idle()]);
  r.layRun({ seed: 3, players: 1, fixture, study: { alone: true } });
  const f = r.fighterAt(0), foes = [];
  const tick = (acts = [], stick = 0) => {
    r.Wave.ranksHoldUntil[r.arena] = Infinity;
    for (const e of foes) if (r.Enemy.has(e)) {
      const dx = r.Position.x[f] - r.Position.x[e], dz = r.Position.z[f] - r.Position.z[e], long = Math.hypot(dx, dz);
      r.Velocity.at(e).set(dx / long * comes, 0, dz / long * comes);
      r.Health.left[e] = 900;
    }
    const heard = [];
    r.listen(name => heard.push(name));
    r.advance([{ ...r.idle(), x: 0, z: -stick, acts }]);
    r.listen(undefined);
    game.enter();
    return heard;
  };
  tick([{ k: "begin" }]);
  for (let i = 0; i < 20; i++) tick();
  r.Sword.side[f] = side;
  for (let i = 0; i < run; i++) {
    tick([], goes);
    if (i < run - 1 || faces !== 0) r.setYaw(f, faces * rad);
  }
  for (const [degrees, distance] of [[at, far], ...more]) {
    const way = degrees * rad;
    foes.push(r.addEnemy(formOf(species), r.Position.x[f] - distance * Math.sin(way), r.Position.z[f] - distance * Math.cos(way), r.Position.at(f)));
    if (comes) r.Velocity.at(foes.at(-1)).set(Math.sin(way) * comes, 0, Math.cos(way) * comes);
  }
  const press = () => [{ k: "strike", heading: r.Enemy.has(foes[0]) ? Math.atan2(r.Position.x[f] - r.Position.x[foes[0]], r.Position.z[f] - r.Position.z[foes[0]]) : at * rad }];
  let pass = -1, asked = 1, last, stood = [];
  for (let i = 0; i < ticks; i++) {
    const again = asked < count && r.Swinging.has(f) && r.Swinging.phase[f] > .6 && !r.Wheeling.queued.of(f);
    if (again) asked++;
    const heard = tick(i === 0 || again ? press() : [], goes), swinging = r.Swinging.has(f);
    if (swinging && r.Wheeling.pass[f] !== pass) { pass = r.Wheeling.pass[f]; moves.push(r.Wheeling.attack.of(f)); }
    if (heard.includes("cut")) hits.push(i / 60);
    r.recallStance(f);
    const hero = r.rigOf(f), point = (node, y = 0) => node.localToWorld(new Vector3(0, y, 0));
    hero.root.updateMatrixWorld(true);
    const guard = point(hero.weapon, .265), tip = point(hero.bladeTip), pommel = point(hero.weapon, greatsword.pommel), head = point(hero.head, .13), axis = tip.clone().sub(pommel).normalize();
    const neck = point(hero.arms[0]).lerp(point(hero.arms[1]), .5), hips = point(hero.thighs[0]).lerp(point(hero.thighs[1]), .5), across = point(hero.arms[1]).sub(point(hero.arms[0]));
    // How far the ball of a boot goes along the ground that it stands on.
    const balls = hero.feet.map(foot => foot.localToWorld(new Vector3(0, -humanFit.ankleY, -.13)));
    const slides = balls.map((ball, k) => stood[k] && Math.max(ball.y, stood[k].y) - groundY < .03 ? Math.hypot(ball.x - stood[k].x, ball.z - stood[k].z) : 0);
    stood = balls;
    seen.push({ slides, turns: r.Wheeling.has(f) ? r.Wheeling.facing[f] : 0, swinging, phase: r.Wheeling.has(f) ? r.Wheeling.phase[f] : -1, speed: r.Runner.velocity.at(f).length(), hips: degrees(r.Facing.yaw[f]), chest: degrees(Math.atan2(-across.z, across.x)), blade: degrees(Math.atan2(-axis.x, -axis.z)),
      spins: last ? last.angleTo(axis) * 60 : 0, trunk: gap(guard, tip, hips, neck), head: gap(guard, tip, head, head.clone().setY(head.y + .08)),
      arms: Math.min(...[0, 1].map(k => gap(guard, tip, point(hero.arms[k]), point(hero.forearms[k])))), off: Math.max(...[0, 1].map(k => palmAt(hero, k, new Vector3()).sub(pommel).cross(axis).length())) });
    last = axis;
  }
  return { moves, hits, seen: seen.filter(t => t.swinging), side: r.Sword.side[f] };
}
const backing = { faces: 180, run: 12 }, fleeing = { faces: 0, run: 60 };

test("what he does on the way away from them goes by where his hips face and by what they do", () => {
  for (const side of [1, -1]) {
    assert.deepEqual(strikes({ ...backing, side, ticks: 1 }).moves, ["longCut"], "they stand");
    assert.deepEqual(strikes({ ...backing, side, ticks: 1, comes: 3, far: 2.8 }).moves, ["fend"], "they come after him");
    assert.deepEqual(strikes({ ...backing, side, ticks: 1, comes: 3, far: 5.4 }).moves, ["longCut"], "they are too far behind to get to him");
    for (const at of [140, 180, -140]) assert.deepEqual(strikes({ ...fleeing, side, ticks: 1, at }).moves, ["parting"], `he runs, and they are at ${at}°`);
    for (const at of [0, 60, -60]) assert.notEqual(strikes({ ...fleeing, side, ticks: 1, at }).moves[0], "parting", `he runs, and they are at ${at}°`);
    // Any number of them behind him, and whatever they do.
    assert.deepEqual(strikes({ ...fleeing, side, ticks: 1, comes: 3, more: [[170, 2.4], [-165, 2.6]] }).moves, ["parting"]);
  }
  assert.ok(!["longCut", "fend", "parting"].includes(strikes({ faces: 180, goes: 0, ticks: 1 }).moves[0]), "he stands");
  assert.ok(!["longCut", "fend", "parting"].includes(strikes({ faces: 180, goes: -1, ticks: 1, far: 3 }).moves[0]), "he goes to them");
});

test("the whole game has none of them yet", () => {
  for (const options of [backing, fleeing, { ...backing, comes: 3, far: 2.8 }])
    assert.ok(!["longCut", "fend", "parting"].includes(strikes({ ...options, fixture: "answers", ticks: 1 }).moves[0]));
});

const cases = { longCut: { ...backing, far: 1.6 }, fend: { ...backing, comes: 4, far: 3 }, parting: { ...fleeing, far: 1.6, comes: 3 } };
for (const [name, options] of Object.entries(cases)) for (const side of [1, -1])
  test(`${name}, sword on the ${side > 0 ? "right" : "left"}: it lands in time, once, smoothly and clear of his body, and he keeps going`, () => {
    for (const species of ["wolf", "monkey", "bull"]) {
      const { moves, hits, seen, side: after } = strikes({ ...options, side, species });
      assert.deepEqual(moves, [name]);
      assert.equal(hits.length, 1, `${species}: ${hits.length} hits`);
      assert.ok(hits[0] < (name === "fend" ? .65 : .45), `${species}: hit after ${hits[0].toFixed(2)} s`);
      assert.equal(after, -side, "the next one comes from the other side");
      for (const [i, t] of seen.entries()) {
        const where = `${species} at ${t.phase.toFixed(2)}`;
        assert.ok(t.trunk > .22 && t.head > .15 && t.arms > .08, `${where}: body ${t.trunk.toFixed(2)} head ${t.head.toFixed(2)} arms ${t.arms.toFixed(2)}`);
        assert.ok(t.off < .02, `${where}: a hand leaves the grip`);
        // On the run his body turns with it.
        if (i) assert.ok(t.spins < (name === "parting" ? 30 : 27), `${where}: the blade jumps at ${t.spins.toFixed(1)} rad/s`);
        if (i) assert.ok(t.speed > seen[i - 1].speed - .02, `${where}: he slows down`);
      }
      // It is never held still on the way to them.
      const still = seen.filter(t => t.phase > .05 && t.phase < .5 && t.spins < 1).length;
      assert.ok(still <= 2, `${species}: the sword stands still for ${still} ticks`);
    }
  });

test("on the run he turns round to them with his whole body, and on into the run again", () => {
  // At any moment of his stride.
  for (const run of [60, 63, 66, 69]) for (const side of [1, -1]) for (const at of [140, 180, -140]) {
    const where = `${run}, ${side}, ${at}`, { seen, hits } = strikes({ ...fleeing, run, side, at, far: 1.6, comes: 3 });
    assert.equal(hits.length, 1, where);
    const turned = seen.map(t => side * (t.turns - seen[0].turns)), cut = seen.find(t => t.phase > .56);
    assert.ok(Math.abs(degrees((cut.hips - at) * Math.PI / 180)) < 25, `${where}: his hips face them as it lands`);
    for (const [i, t] of seen.entries()) {
      assert.ok(Math.abs(degrees((t.chest - t.hips) * Math.PI / 180)) < 75, `${where}: his waist turns too far`);
      if (i) assert.ok(turned[i] > turned[i - 1] - .06, `${where}: he turns back`);
      if (i) assert.ok(t.speed > seen[i - 1].speed - 1e-6, `${where}: he slows down`);
    }
    assert.ok(Math.abs(turned.at(-1) - 2 * Math.PI) < .1, `${where}: all the way round`);
    for (const k of [0, 1]) {
      const slid = seen.slice(1).filter(t => t.slides[k] > .03);
      assert.ok(slid.length <= 2 && slid.every(t => t.slides[k] < .2), `${where}: a boot slides`);
    }
  }
});

test("if he strikes again he stays turned to them and backs off, and keeps his speed", () => {
  for (const [side, comes, next] of [[1, 3, "longCut"], [-1, 3, "longCut"], [1, 9, "fend"], [-1, 9, "fend"]]) {
    const { moves, seen } = strikes({ ...fleeing, side, comes, count: 2, ticks: 170, far: 1.6 });
    assert.deepEqual(moves, ["parting", next], `${side}, ${comes}`);
    for (const [i, t] of seen.entries()) if (i) assert.ok(t.spins < 30 && t.speed > seen[i - 1].speed - 1e-6);
  }
});

test("the demonstrations show what they say, and it lands each time", () => {
  for (const shown of ["longCut", "fend", "parting"]) for (const foe of [undefined, "monkey", "crocodile"]) {
    const game = new r.Game().enter(), moves = [];
    r.setInputs([r.idle()]);
    r.layRun({ seed: 3, players: 1, fixture: "leaving", study: { alone: true, drill: true, shown, ...foe && { foe } } });
    const f = r.fighterAt(0);
    let hits = 0, was = false;
    for (let i = 0; i < 520; i++) {
      r.listen(name => { if (name === "cut") hits++; });
      r.advance([{ ...r.idle(), acts: i ? [] : [{ k: "begin" }] }]);
      r.listen(undefined);
      game.enter();
      const swings = r.Swinging.has(f);
      if (swings && !was) moves.push(r.Wheeling.attack.of(f));
      was = swings;
    }
    assert.ok(moves.length >= 2 && moves.every(move => move === shown), `${shown}, ${foe}: ${moves}`);
    assert.ok(hits >= moves.length - 1, `${shown}, ${foe}: ${hits} hits of ${moves.length}`);
  }
});
