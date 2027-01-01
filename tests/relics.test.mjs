import assert from "node:assert/strict";
import test from "node:test";
import { Vector3 } from "three";
import { openRules } from "./rules.support.mjs";

// The strikes that three of the keeper's gifts bring along, and their demonstration.
const r = await openRules();
test.after(() => r.close());
const { bestiary } = await r.load("/src/bestiary.ts");
const { palmAt } = await r.load("/src/swordsmanPose.ts");
const { greatsword } = await r.load("/src/greatsword.ts");
const { rigOf } = await r.load("/src/rules/fighter.ts");
const formOf = species => bestiary.findIndex(entry => entry.species === species);
const all = ["sanguine-amethyst", "grafted-point", "feathered-moccasins"];

// `foes` are [species, metres ahead, metres to the right]. `speed` is how fast he
// runs at them, and `next` presses again at that moment of the strike.
function play(foes, { gifts = all, fixture = "relics", side = 1, health, speed = 0, ticks = 110, next, study = {}, life = 9 } = {}) {
  const game = new r.Game().enter(), heard = [], seen = [], moves = [];
  r.setInputs([r.idle()]);
  r.layRun({ seed: 3, players: 1, fixture, gifts, study: { alone: true, ...study } });
  const f = r.fighterAt(0);
  const tick = (acts = [], run = 0) => {
    r.Wave.ranksHoldUntil[r.arena] = Infinity;
    for (const e of r.living.enemies) r.Velocity.at(e).set(0, 0, 0);
    r.listen((name, args) => heard.push([name, ...args]));
    r.advance([{ ...r.idle(), z: run ? -1 : 0, acts }]);
    r.listen(undefined);
    game.enter();
  };
  tick([{ k: "begin" }]);
  for (let i = 0; i < 40; i++) tick();
  r.Sword.side[f] = side;
  r.setYaw(f, 0);
  const at = r.Position.at(f), start = at.clone();
  const standing = foes.map(([species, ahead, right = 0]) => {
    const e = r.addEnemy(formOf(species), at.x + right, at.z - ahead, at);
    r.Position.at(e).set(at.x + right, 0, at.z - ahead);
    r.Facing.yaw[e] = Math.PI;
    r.Health.left[e] = life;
    return e;
  });
  if (health) r.Health.left[f] = health;
  if (speed) r.Runner.velocity.at(f).set(0, -speed);
  tick([{ k: "strike", heading: 0 }], speed);
  let pass = -1, pressed = false, most = 0;
  for (let i = 0; i < ticks; i++) {
    if (r.Wheeling.has(f) && (r.Wheeling.pass[f] !== pass || !moves.length)) { pass = r.Wheeling.pass[f]; moves.push(r.Wheeling.attack.of(f)); }
    if (next && !pressed && r.swingOf(f) > next.at) { pressed = true; tick([{ k: "strike", heading: next.heading }], 0); }
    else tick([], speed && r.Sliding.has(f) ? speed : 0);
    r.recallStance(f);
    const { weapon, bladeTip, root, thighs } = rigOf(f);
    root.updateMatrixWorld(true);
    const end = weapon.localToWorld(new Vector3(0, greatsword.pommel, 0)), tip = bladeTip.getWorldPosition(new Vector3()), axis = tip.clone().sub(end).normalize();
    seen.push({ tip, end, low: Math.min(tip.y, end.y), hips: thighs[0].getWorldPosition(new Vector3()).y, at: at.clone(), yaw: r.Facing.yaw[f], phase: r.swingOf(f),
      off: [0, 1].map(i => palmAt(rigOf(f), i, new Vector3()).sub(end).cross(axis).length()), pinned: standing.map(e => r.Enemy.has(e) && r.Pinned.has(e)) });
    most = Math.max(most, seen.at(-1).pinned.filter(Boolean).length);
  }
  const names = heard.map(([name]) => name);
  return { move: moves[0], moves, heard, names, seen, most, standing, lost: standing.map(e => life - (r.Health.has(e) ? r.Health.left[e] : 0)), start, count: what => names.filter(name => name === what).length, f };
}
const turned = (a, b) => Math.atan2(Math.sin(a - b), Math.cos(a - b));
const hurt = { health: 60 };

test("each needs its own gift and its own moment, and nobody has them outside their fixture", () => {
  const drink = [["hyena", 1.45]], line = [["goat", 3.5], ["goat", 5.1]], run = [["bull", 4.6]];
  for (const side of [1, -1]) {
    assert.equal(play(drink, { ...hurt, side, ticks: 1 }).move, "drink");
    assert.equal(play(drink, { side, ticks: 1 }).move, "pommel", "he isn't hurt");
    assert.equal(play(drink, { ...hurt, side, gifts: all.slice(1), ticks: 1 }).move, "pommel");
    assert.equal(play(line, { side, ticks: 1 }).move, "skewer");
    assert.notEqual(play(line, { side, gifts: [all[0], all[2]], ticks: 1 }).move, "skewer");
    assert.equal(play(run, { side, speed: 9, ticks: 1 }).move, "slide");
    assert.notEqual(play(run, { side, speed: 9, gifts: all.slice(0, 2), ticks: 1 }).move, "slide");
  }
  for (const fixture of ["answers", "pommel", "gale-gloves", null]) {
    assert.equal(play(drink, { ...hurt, fixture, ticks: 1 }).move, "pommel");
    assert.notEqual(play(line, { fixture, ticks: 1 }).move, "skewer");
    assert.notEqual(play(run, { fixture, speed: 9, ticks: 1 }).move, "slide");
  }
});

test("the point takes two in a line, and nobody who stands beside it", () => {
  for (const foes of [[["hyena", 2.2], ["hyena", 3.4]], [["bull", 3], ["hyena", 5, .2]], [["goat", 4], ["goat", 5.6, -.3]]]) assert.equal(play(foes, { ticks: 1 }).move, "skewer");
  for (const foes of [[["goat", 3.5]], [["goat", 3.5], ["goat", 5, 1.4]], [["goat", 3.5], ["goat", 3.5, 1]], [["goat", 3.5], ["goat", 9]]]) assert.notEqual(play(foes, { ticks: 1 }).move, "skewer");
});

test("he slides past anybody taller than he is, if he is fast enough and has the room", () => {
  for (const species of ["bull", "goat", "jackal", "wolf", "crocodile"]) assert.equal(play([[species, 4.6]], { speed: 9, ticks: 1 }).move, "slide", species);
  for (const species of ["hyena", "monkey", "turkey-vulture"]) assert.notEqual(play([[species, 4.6]], { speed: 9, ticks: 1 }).move, "slide", species);
  assert.notEqual(play([["bull", 4.6]], { speed: 4, ticks: 1 }).move, "slide");
  assert.notEqual(play([["bull", 1.6]], { speed: 9, ticks: 1 }).move, "slide");
  assert.notEqual(play([["bull", 8]], { speed: 9, ticks: 1 }).move, "slide");
});

test("whoever is closest decides between them", () => {
  const line = [["goat", 3.5], ["goat", 5.1]];
  assert.equal(play([["hyena", 1.45], ...line], { ...hurt, ticks: 1 }).move, "drink");
  assert.equal(play(line, { ...hurt, ticks: 1 }).move, "skewer");
});

test("the stone stays in the skull for a moment, and the blow counts once", () => {
  const usual = play([["hyena", 1.45]], { gifts: [] }).lost[0];
  for (const side of [1, -1]) for (const species of ["hyena", "monkey"]) {
    const { lost, count, seen, heard, f } = play([[species, species === "hyena" ? 1.45 : 1.05]], { ...hurt, side });
    assert.deepEqual([count("pommel"), count("enemyHit")], [1, 1], species);
    if (species === "hyena") assert.equal(lost[0], usual);
    const held = seen.filter(({ pinned }) => pinned[0]);
    assert.ok(held.length > 8 && held.length < 20, `${species}: ${held.length} ticks`);
    // It hardly moves while it is in there, and nobody has been healed.
    const still = held.slice(4, -2);
    assert.ok(Math.max(...still.map(({ end }) => end.distanceTo(still[0].end))) < .12, species);
    assert.equal(r.Health.left[f], 60);
    assert.ok(heard.length);
  }
});

test("he only drinks when somebody dies of it", () => {
  const { f, count } = play([["hyena", 1.45]], { ...hurt, life: 1, ticks: 200 });
  assert.equal(count("enemyKilled"), 1);
  assert.ok(r.Health.left[f] > 60);
});

test("the blade goes through both of them, and out at the side of the next strike", () => {
  const usual = play([["goat", 3.5]], { gifts: [] }).lost[0];
  for (const side of [1, -1]) for (const foes of [[["goat", 3.5], ["goat", 5.1]], [["hyena", 2.2], ["hyena", 3.6]], [["bull", 3], ["wolf", 5]], [["goat", 4], ["goat", 5.8, .25]]]) {
    const { most, count, lost, seen } = play(foes, { side });
    assert.equal(most, 2, foes.join());
    assert.equal(count("enemyHit"), 2, foes.join());
    for (const each of lost) assert.equal(each, usual);
    const last = seen.findLastIndex(({ pinned }) => pinned[0]), out = seen[last + 2].tip.x - seen[last].tip.x;
    assert.ok(out * -side > .8, `${foes.join()}: ${out} m`);
  }
});

test("he goes by on his hip, cuts once, and comes up facing them from behind", () => {
  for (const side of [1, -1]) for (const species of ["bull", "goat", "jackal", "crocodile"]) for (const speed of [7, 9.5, 13]) {
    const what = `${species} at ${speed}`, { seen, count, standing, start, lost } = play([[species, .42 * speed + .6]], { side, speed });
    assert.equal(count("enemyHit"), 1, what);
    assert.ok(lost[0] > 0 && lost[0] <= 1.2, `${what}: ${lost[0]}`);
    assert.ok(Math.min(...seen.map(({ hips }) => hips)) < .45, what);
    const end = seen.at(-1), foe = r.Position.at(standing[0]);
    assert.ok(start.z - end.at.z > .42 * speed + .6 + .6, `${what}: he ends ${start.z - end.at.z} m on`);
    assert.ok(Math.abs(turned(end.yaw, Math.atan2(end.at.x - foe.x, end.at.z - foe.z))) < .5, what);
  }
});

test("the slide is the same with the long blade of the grafted point", () => {
  const moccasins = "feathered-moccasins";
  for (const side of [1, -1]) for (const [foes, speed] of [[[["bull", 4.6]], 9], [[["wolf", 4.6]], 9], [[["bull", 6]], 13], [[["goat", 4.6], ["goat", 6.2]], 9]]) {
    const [plain, long] = [[moccasins], [moccasins, "grafted-point"]].map(gifts => play(foes, { gifts, side, speed })), what = `${foes.join(" ")} from ${side}`;
    for (const { move, count, seen } of [plain, long]) {
      assert.equal(move, "slide", what);
      assert.equal(count("enemyHit"), foes.length, what);
      assert.ok(Math.min(...seen.map(({ low }) => low)) > .15, what);
      assert.ok(Math.max(...seen.flatMap(({ off }) => off)) < .03, what);
    }
    const reach = ({ seen }) => seen[0].tip.distanceTo(seen[0].end), end = ({ seen }) => seen.at(-1);
    assert.ok(reach(long) > reach(plain) + .9, what);
    assert.ok(end(long).at.distanceTo(end(plain).at) < .3 && Math.abs(turned(end(long).yaw, end(plain).yaw)) < .15, what);
  }
});

test("his hands stay on the hilt and the blade out of the ground", () => {
  for (const side of [1, -1]) for (const [foes, how] of [[[["hyena", 1.45]], hurt], [[["goat", 3.5], ["goat", 5.1]], {}], [[["bull", 4.6]], { speed: 9 }]]) {
    const { seen, move } = play(foes, { ...how, side });
    for (const { off, low, phase } of seen.filter(({ phase }) => phase >= 0)) {
      assert.ok(Math.max(...off) < .03, `${move}: a hand is off at ${phase}`);
      assert.ok(low > .05, `${move}: ${low} at ${phase}`);
    }
  }
});

test("the next strike goes on from each of them", () => {
  for (const [foes, how, name] of [[[["hyena", 1.45]], hurt, "drink"], [[["goat", 3.5], ["goat", 5.1]], {}, "skewer"], [[["bull", 4.6]], { speed: 9 }, "slide"]]) {
    const { moves } = play(foes, { ...how, ticks: 160, next: { at: .7, heading: name === "slide" ? Math.PI : 0 } });
    assert.equal(moves[0], name);
    assert.ok(moves.length > 1, name);
  }
});

test("nobody stays on the sword if the strike is broken off", () => {
  for (const [foes, how] of [[[["hyena", 1.45]], hurt], [[["goat", 3.5], ["goat", 5.1]], {}]]) {
    const { standing, f } = play(foes, { ...how, ticks: 22 });
    assert.ok(standing.some(e => r.Pinned.has(e)));
    r.setSwing(f, -1);
    r.advance([r.idle()]);
    assert.ok(standing.every(e => !r.Pinned.has(e)));
    assert.ok(standing.every(e => r.Health.left[e] < 9));
  }
});

test("each demonstration lands every time, from one guard and then the other", () => {
  for (const [shown, foe, hits] of [["drink", undefined, 1], ["drink", "monkey", 1], ["skewer", undefined, 2], ["skewer", "bull", 2], ["skewer", "hyena", 2], ["slide", undefined, 1], ["slide", "goat", 1]]) {
    const game = new r.Game().enter(), strikes = [];
    r.setInputs([r.idle()]);
    r.layRun({ seed: 3, players: 1, fixture: "relics", study: { alone: true, drill: true, shown, foe } });
    const f = r.fighterAt(0);
    let was = false;
    for (let t = 0; t < 20 * 60; t++) {
      r.listen(name => { if (name === "enemyHit" || name === "enemyKilled") strikes.at(-1).hits++; });
      r.advance([{ ...r.idle(), acts: t ? [] : [{ k: "begin" }] }]);
      r.listen(undefined);
      game.enter();
      const on = r.Wheeling.has(f);
      if (on && !was) strikes.push({ move: r.Wheeling.attack.of(f), side: r.Drill.side[r.arena], hits: 0 });
      was = on;
    }
    assert.ok(strikes.length >= 4, `${shown}: ${strikes.length}`);
    strikes.slice(0, -1).forEach((strike, i) => {
      assert.deepEqual([strike.move, strike.hits], [shown, hits], `${shown} on ${foe}, ${i}`);
      if (i) assert.equal(strike.side, -strikes[i - 1].side);
    });
  }
});
