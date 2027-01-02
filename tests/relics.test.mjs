import assert from "node:assert/strict";
import test from "node:test";
import { Vector3 } from "three";
import { openRules } from "./rules.support.mjs";

// What three of the keeper's gifts bring along, and the demonstration of each.
const r = await openRules();
test.after(() => r.close());
const { bestiary } = await r.load("/src/bestiary.ts");
const { palmAt } = await r.load("/src/swordsmanPose.ts");
const { greatsword } = await r.load("/src/greatsword.ts");
const { rigOf } = await r.load("/src/rules/fighter.ts");
const { comingAt } = await r.load("/src/rules/relics.ts");
const { bossesSeen } = await r.load("/src/rules/companionSenses.ts");
const formOf = species => bestiary.findIndex(entry => entry.species === species);
const all = ["sanguine-amethyst", "grafted-point", "feathered-moccasins"];

// `foes` are [species, metres ahead, metres to the right]. `speed` is how fast he
// runs at them and `charge` how fast they run at him, until `halts` ticks have passed.
// `next` presses again at that moment of the strike.
function play(foes, { gifts = all, fixture = "relics", side = 1, health, speed = 0, ticks = 110, next, charge = 0, halts = Infinity, study = {}, life = 9 } = {}) {
  const game = new r.Game().enter(), heard = [], seen = [], moves = [];
  r.setInputs([r.idle()]);
  r.layRun({ seed: 3, players: 1, fixture, gifts, study: { alone: true, ...study } });
  const f = r.fighterAt(0);
  const tick = (acts = [], run = 0) => {
    r.Wave.ranksHoldUntil[r.arena] = Infinity;
    for (const e of r.living.enemies) {
      const at = r.Position.at(e), him = r.Position.at(r.fighterAt(0)), gap = Math.hypot(at.x - him.x, at.z - him.z), runs = gap > .5 && seen.length < halts ? charge / gap : 0;
      r.Velocity.at(e).set((him.x - at.x) * runs, 0, (him.z - at.z) * runs);
    }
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
  let pass = -1, pressed = false;
  for (let i = 0; i < ticks; i++) {
    if (r.Wheeling.has(f) && (r.Wheeling.pass[f] !== pass || !moves.length)) { pass = r.Wheeling.pass[f]; moves.push(r.Wheeling.attack.of(f)); }
    if (next && !pressed && r.swingOf(f) > next.at) { pressed = true; tick([{ k: "strike", heading: next.heading }], 0); }
    else tick([], speed && r.Sliding.has(f) ? speed : 0);
    r.recallStance(f);
    const { weapon, bladeTip, root, thighs } = rigOf(f);
    root.updateMatrixWorld(true);
    const end = weapon.localToWorld(new Vector3(0, greatsword.pommel, 0)), tip = bladeTip.getWorldPosition(new Vector3()), axis = tip.clone().sub(end).normalize();
    seen.push({ tip, end, low: Math.min(tip.y, end.y), hips: thighs[0].getWorldPosition(new Vector3()).y, at: at.clone(), yaw: r.Facing.yaw[f], phase: r.swingOf(f),
      off: [0, 1].map(i => palmAt(rigOf(f), i, new Vector3()).sub(end).cross(axis).length()), kneels: r.Bracing.has(f) && thighs[0].getWorldPosition(new Vector3()).y < .55,
      foes: standing.map(e => r.Enemy.has(e) ? r.Position.at(e).clone() : undefined) });
  }
  const names = heard.map(([name]) => name);
  return { move: moves[0], moves, heard, names, seen, standing, lost: standing.map(e => life - (r.Health.has(e) ? r.Health.left[e] : 0)), start, count: what => names.filter(name => name === what).length, f };
}
const turned = (a, b) => Math.atan2(Math.sin(a - b), Math.cos(a - b));
const comes = { charge: 8 };

test("each needs its own gift and its own moment, and nobody has them outside their fixture", () => {
  const ram = [["goat", 6]], run = [["bull", 4.6]];
  for (const side of [1, -1]) {
    assert.equal(play(ram, { ...comes, side, ticks: 1 }).move, "brace");
    assert.notEqual(play(ram, { ...comes, side, gifts: [all[0], all[2]], ticks: 1 }).move, "brace");
    assert.equal(play(run, { side, speed: 9, ticks: 1 }).move, "slide");
    assert.notEqual(play(run, { side, speed: 9, gifts: all.slice(0, 2), ticks: 1 }).move, "slide");
  }
  for (const fixture of ["answers", "pommel", "gale-gloves", null]) {
    assert.notEqual(play(ram, { ...comes, fixture, ticks: 1 }).move, "brace");
    assert.notEqual(play(run, { fixture, speed: 9, ticks: 1 }).move, "slide");
  }
});

test("he kneels for whoever runs straight at him, and for nobody who walks, stands or runs past", () => {
  const first = (foes, how = {}) => play(foes, { ...comes, ticks: 1, ...how }).move;
  for (const species of ["goat", "bull", "wolf", "hyena", "jackal", "crocodile", "monkey"]) {
    assert.equal(first([[species, 6]]), "brace", species);
    assert.notEqual(first([[species, 6]], { charge: 4.2 }), "brace", `${species} walks`);
    assert.notEqual(first([[species, 6]], { charge: 0 }), "brace", `${species} stands`);
  }
  // Too late to get down, and too early to wait for.
  assert.notEqual(first([["goat", 3]]), "brace");
  assert.notEqual(first([["goat", 9]]), "brace");
  // Somebody else is closer.
  assert.equal(first([["goat", 6], ["hyena", 7.5]]), "brace");
  assert.equal(first([["hyena", 1.45], ["goat", 6]]), "pommel");
});

test("they run onto the point, and it costs them what any strike does", () => {
  const usual = play([["goat", 3.5]], { gifts: [] }).lost[0];
  for (const side of [1, -1]) for (const species of ["goat", "bull", "wolf", "hyena", "crocodile"]) for (const [charge, ahead] of [[6, 5.2], [8, 5], [8, 6.2], [12, 6.6]]) {
    const what = `${species} at ${charge} from ${ahead}`, { move, lost, count, names, seen, standing } = play([[species, ahead]], { side, charge });
    assert.equal(move, "brace", what);
    assert.equal(count("enemyHit"), 1, what);
    assert.equal(lost[0], usual, what);
    assert.ok(seen.some(({ kneels }) => kneels), what);
    // At once, without a stop on the blade: it goes on past him and comes down behind.
    const over = seen.findIndex(({ foes, at }) => foes[0].z > at.z + .5);
    assert.ok(seen.slice(1, over).every(({ foes }, i) => foes[0].z > seen[i].foes[0].z + .03), `${what}: it stops on the way`);
    assert.ok(seen[60].foes[0].z > seen[60].at.z, `${what}: it is in front of him still`);
    assert.ok(names.includes("heaved") && standing.length);
  }
});

test("whoever dies of it is thrown as well", () => {
  const { count } = play([["goat", 6]], { ...comes, life: .5 });
  assert.deepEqual([count("heaved"), count("enemyKilled")], [1, 1]);
});

test("he never stays on his knee", () => {
  for (const side of [1, -1]) for (const halts of [1, 2, 8, 16, Infinity]) {
    const { seen, move } = play([["goat", 6.4]], { ...comes, side, halts });
    assert.equal(move, "brace");
    const up = seen.findIndex(({ phase }) => phase > .6);
    assert.ok(up > 0 && up < 46, `halts after ${halts}: he rises at ${up}`);
    assert.ok(Math.max(...seen.map(({ tip }) => tip.y)) > 4, "the blade goes over");
  }
});

test("at a sprint the slide comes first", () => {
  for (const side of [1, -1]) {
    assert.equal(play([["goat", 5]], { ...comes, side, speed: 9, ticks: 1 }).move, "slide");
    assert.equal(play([["goat", 5]], { ...comes, side, speed: 9, gifts: all.slice(0, 2), ticks: 1 }).move, "brace");
  }
});

test("a boss that runs him down meets the point too, and isn't thrown", () => {
  for (const [foe, struck] of [["cyclops", "cyclopsStruck"], ["grizzly", "cut"], ["chimera", "cut"]]) {
    const game = new r.Game().enter(), moves = [], met = [];
    r.setInputs([r.idle()]);
    r.layRun({ seed: 5, players: 1, fixture: "relics", gifts: ["grafted-point"], study: { foe, foeCount: 1, immortal: true } });
    const f = r.fighterAt(0), at = r.Position.at(f);
    let was = false;
    for (let t = 0; t < 60 * 60 && met.length < 2; t++) {
      r.Health.left[f] = r.Health.most[f];
      const [boss] = bossesSeen(at), heading = boss && Math.atan2(at.x - boss.x, at.z - boss.z), ready = boss && !r.Wheeling.has(f);
      if (ready) r.setYaw(f, heading);
      r.listen(name => { if (name === struck && r.Bracing.has(f)) met.push(name); assert.notEqual(name, "heaved"); });
      r.advance([{ ...r.idle(), acts: !t ? [{ k: "begin" }] : ready && comingAt(f, heading) ? [{ k: "strike", heading }] : [] }]);
      r.listen(undefined);
      game.enter();
      if (r.Wheeling.has(f) && !was) moves.push(r.Wheeling.attack.of(f));
      was = r.Wheeling.has(f);
    }
    assert.ok(moves.includes("brace") && met.length >= 2, `${foe}: ${moves} ${met.length}`);
  }
});

test("the pommel strike is the same with the stone", () => {
  for (const side of [1, -1]) {
    const [plain, stone] = [[], all].map(gifts => play([["hyena", 1.45]], { gifts: gifts.filter(id => id !== "grafted-point"), side, health: 60 }));
    assert.deepEqual([stone.move, stone.count("pommel"), stone.lost[0]], ["pommel", 1, plain.lost[0]]);
    stone.seen.forEach(({ end, phase }, i) => assert.ok(end.distanceTo(plain.seen[i].end) < 1e-6, `${phase}`));
    assert.equal(r.Health.left[stone.f], 60);
  }
  const { f, count } = play([["hyena", 1.45]], { health: 60, life: .5, ticks: 200 });
  assert.equal(count("enemyKilled"), 1);
  assert.ok(r.Health.left[f] > 60);
});

test("he slides past anybody taller than he is, if he is fast enough and has the room", () => {
  for (const species of ["bull", "goat", "jackal", "wolf", "crocodile"]) assert.equal(play([[species, 4.6]], { speed: 9, ticks: 1 }).move, "slide", species);
  for (const species of ["hyena", "monkey", "turkey-vulture"]) assert.notEqual(play([[species, 4.6]], { speed: 9, ticks: 1 }).move, "slide", species);
  assert.notEqual(play([["bull", 4.6]], { speed: 4, ticks: 1 }).move, "slide");
  assert.notEqual(play([["bull", 1.6]], { speed: 9, ticks: 1 }).move, "slide");
  assert.notEqual(play([["bull", 8]], { speed: 9, ticks: 1 }).move, "slide");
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
  for (const side of [1, -1]) for (const [foes, how] of [[[["goat", 6]], comes], [[["bull", 4.6]], { speed: 9 }]]) {
    const { seen, move } = play(foes, { ...how, side });
    for (const { off, low, phase } of seen.filter(({ phase }) => phase >= 0)) {
      assert.ok(Math.max(...off) < .03, `${move}: a hand is off at ${phase}`);
      assert.ok(low > .05, `${move}: ${low} at ${phase}`);
    }
  }
});

test("the next strike goes on from each of them", () => {
  for (const [foes, how, name] of [[[["goat", 6]], comes, "brace"], [[["bull", 4.6]], { speed: 9 }, "slide"]]) {
    const { moves } = play(foes, { ...how, ticks: 160, next: { at: .7, heading: name === "slide" ? Math.PI : 0 } });
    assert.equal(moves[0], name);
    assert.ok(moves.length > 1, name);
  }
});

test("each demonstration lands every time, from one guard and then the other", () => {
  for (const [shown, foe] of [["drink", undefined], ["drink", "monkey"], ["brace", undefined], ["brace", "bull"], ["brace", "wolf"], ["brace", "hyena"], ["brace", "crocodile"], ["slide", undefined], ["slide", "goat"]]) {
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
      assert.deepEqual([strike.move, strike.hits], [shown === "drink" ? "pommel" : shown, 1], `${shown} on ${foe}, ${i}`);
      if (i) assert.equal(strike.side, -strikes[i - 1].side);
    });
  }
});
