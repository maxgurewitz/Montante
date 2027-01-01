import assert from "node:assert/strict";
import { after, before, mock, test } from "node:test";
import { Quaternion, Texture, TextureLoader, Vector3 } from "three";
import { brawler, openRules } from "./rules.support.mjs";

let r, listen, bodyOf, isPosed, wolfFolk, hyenaFolk, ramFolk, apeFolk, crocForm, howlSamples, howlTakes;
before(async () => {
  mock.method(TextureLoader.prototype, "load", () => new Texture());
  r = await openRules();
  ({ listen } = await r.load("/src/rules/effects.ts"));
  ({ bodyOf, isPosed } = await r.load("/src/rules/bodies.ts"));
  ({ wolfFolk, hyenaFolk, ramFolk, apeFolk } = await r.load("/src/bestiary.ts"));
  ({ crocForm } = await r.load("/src/bestiary.ts"));
  ({ howlSamples, howlTakes } = await r.load("/src/creatureCalls.ts"));
});
after(async () => { listen(undefined); mock.restoreAll(); await r?.close(); });

// A fight against a plain brawler who cannot die.
function fight({ seed = 1, seconds = 40, fixture = "answers", count = 4, foe }, each = () => {}) {
  const game = new r.Game().enter(), seen = [];
  r.setInputs([r.idle()]);
  r.layRun({ seed, players: 1, fixture, study: { foeCount: count, ...foe && { foe } } });
  listen((name, args) => { if (name === "enemyActs") seen.push(args[1]); });
  r.advance([{ ...r.idle(), acts: [{ k: "begin" }] }]);
  const bot = brawler(r, 0, { seed, dodge: .01 }), f = r.fighterAt(0);
  for (let i = 0; i < 60 * seconds; i++) { r.Health.left[f] = 100; r.advance([bot()]); each(i); }
  return { game, seen };
}

test("all six show what they are like", () => {
  const seen = new Set();
  for (const foe of ["bull", "crocodile", "goat", "wolf", "hyena", "monkey"]) for (const act of fight({ seed: 2, foe }).seen) seen.add(act);
  // A crocodile needs high grass nearby.
  for (const seed of [5, 6, 7]) for (const act of fight({ seed, foe: "crocodile", seconds: 60 }).seen) seen.add(act);
  // What they only do in each other's company.
  for (const seed of [1, 2, 3, 4]) for (const act of fight({ seed, count: 7 }).seen) seen.add(act);
  for (const act of ["howl", "glare", "feint", "cackle", "bolt", "shy", "taunt", "clap", "fake", "tantrum", "scamper", "paw", "charge", "skid", "bellow", "lurk"]) assert.ok(seen.has(act), `nobody did ${act}`);
});

test("they are the same in the normal game", () => {
  const seen = new Set();
  for (const seed of [1, 2, 3]) for (const act of fight({ seed, fixture: undefined, seconds: 60 }).seen) seen.add(act);
  assert.ok(seen.size > 3, `only ${[...seen]}`);
});

test("no more than two go for one fighter, and nobody attacks in the middle of an act", () => {
  let most = 0;
  fight({ count: 7, seconds: 60 }, () => {
    const attacks = r.living.enemies.list().filter(e => r.Attacking.has(e));
    most = Math.max(most, attacks.length);
    assert.ok(attacks.every(e => !r.Acting.has(e)));
  });
  assert.equal(most, 2);
});

test("the same fight goes the same way again, and from the middle", () => {
  const mark = game => { game.enter(); return r.living.enemies.list().map(e => [e, ...r.Position.at(e).toArray(), r.Temper.look[e], r.Enemy.timer[e]]); };
  const one = mark(fight({ seed: 9 }).game), other = mark(fight({ seed: 9 }).game);
  assert.deepEqual(one, other);
});

test("bodies move without a jolt from one act to the next", () => {
  const facing = new Quaternion(), ahead = new Vector3(), last = new Map();
  let worst = 0;
  fight({ seed: 4, seconds: 60 }, () => {
    for (const [e, was] of last) if (!r.Enemy.has(e) || r.serial(e) !== was.serial || !isPosed(e) || r.Attacking.has(e) || r.Reeling.has(e)) last.delete(e);
    for (const e of r.living.enemies) {
      if (!isPosed(e) || r.Attacking.has(e) || r.Reeling.has(e)) continue;
      const { head } = bodyOf(e), look = ahead.set(0, 0, -1).applyQuaternion(head.getWorldQuaternion(facing)).clone(), was = last.get(e);
      if (was) worst = Math.max(worst, look.angleTo(was.look) - Math.abs(r.Facing.yaw[e] - was.yaw));
      last.set(e, { look, yaw: r.Facing.yaw[e], serial: r.serial(e) });
    }
  });
  // On top of how fast the body turns, which is a lot when a macaque spins round.
  assert.ok(worst < .30, `a head turned ${worst} in one tick`);
});

test("a pack stays round a fighter who keeps falling back, and none vanish in plain sight", () => {
  let ticks = 0, covered = 0, vanished = 0, most = 0;
  const seen = new Map(), at = new Vector3();
  for (const seed of [1, 2]) {
    new r.Game().enter();
    r.setInputs([r.idle()]);
    r.layRun({ seed, players: 1, fixture: "answers", study: { foeCount: 5, foe: "hyena" } });
    r.advance([{ ...r.idle(), acts: [{ k: "begin" }] }]);
    const f = r.fighterAt(0), here = r.Position.at(f);
    seen.clear();
    for (let i = 0; i < 1800; i++) {
      r.Health.left[f] = 100;
      let x = 0, z = 0;
      for (const e of r.living.enemies) { x -= r.Position.x[e] - here.x; z -= r.Position.z[e] - here.z; }
      const length = Math.hypot(x, z) || 1, runs = i % 150 < 90;
      r.advance([{ ...r.idle(), x: runs ? x / length : 0, z: runs ? z / length : 0 }]);
      const pack = r.living.enemies.list(), left = new Set(pack.map(e => `${e}/${r.serial(e)}`));
      // Nobody dies here, so whoever is gone has slipped away.
      for (const [key, far] of seen) if (!left.has(key)) { seen.delete(key); if (far < 12) vanished++; }
      for (const e of pack) seen.set(`${e}/${r.serial(e)}`, at.copy(r.Position.at(e)).distanceTo(here));
      most = Math.max(most, pack.filter(e => r.Attacking.has(e)).length);
      if (i < 420 || pack.length < 4) continue;
      const bearings = pack.map(e => Math.atan2(r.Position.z[e] - here.z, r.Position.x[e] - here.x)).sort((a, b) => a - b);
      const gaps = bearings.map((b, k) => k ? b - bearings[k - 1] : b - bearings.at(-1) + 2 * Math.PI);
      ticks++; covered += 360 - Math.max(...gaps) * 180 / Math.PI;
    }
  }
  assert.ok(ticks > 600, `only ${ticks} ticks with a pack`);
  assert.ok(covered / ticks > 120, `they cover ${covered / ticks} degrees`);
  assert.equal(vanished, 0);
  assert.ok(most <= 2, `${most} attack at once`);
});

// An empty field, a fighter who stands still, and whoever is put there.
function stage(...cast) {
  new r.Game().enter();
  r.setInputs([r.idle()]);
  r.layRun({ seed: 3, players: 1, fixture: "answers", study: { foeCount: 1 } });
  r.advance([{ ...r.idle(), acts: [{ k: "begin" }] }]);
  r.Wave.queued[r.arena] = 0;
  for (const e of r.living.enemies.list()) r.destroy(e);
  const f = r.fighterAt(0), at = r.Position.at(f), list = cast.map(([form, x, z]) => r.addEnemy(form, at.x + x, at.z + z));
  for (const e of list) { r.Enemy.timer[e] = 9; for (const clock of ["actIn", "shyIn", "nerveIn", "howlIn", "wayIn"]) r.Temper[clock][e] = 99; }
  return { f, at, list };
}
const act = (e, kind, length = 2) => r.Acting.add(e, { act: kind, length, way: 1 });
const run = (seconds, each = () => {}) => { for (let i = 0; i < 60 * seconds; i++) { r.advance([r.idle()]); each(); } };
// Points a ram at a spot and lets it go. Unless it may steer, it holds its line.
function charge(e, x, z, steers = false) {
  const yaw = Math.atan2(-(x - r.Position.x[e]), -(z - r.Position.z[e]));
  r.Facing.yaw[e] = r.Temper.aim[e] = yaw;
  act(e, "charge", 2.6);
  r.Temper.grave.x[e] = x; r.Temper.grave.z[e] = z;
  r.Acting.walked[e] = steers ? 0 : 1;
}

test("a ram's charge hurts whoever stays in its way, and no one else", () => {
  let { f, at, list: [ram] } = stage([ramFolk, 6, 0]);
  const most = r.Health.left[f];
  charge(ram, at.x, at.z); run(1.5);
  assert.ok(r.Health.left[f] < most);
  ({ f, at, list: [ram] } = stage([ramFolk, 6, 0]));
  charge(ram, at.x, at.z + 1.6); run(2.4);
  assert.equal(r.Health.left[f], most);
  assert.ok(r.Temper.grudge[ram] > 0, "a miss makes it angry");
});

test("a ram bends its run towards you, until it is close", () => {
  // It sets off for a spot beside you, and comes round.
  let { f, at, list: [ram] } = stage([ramFolk, 9, 0]);
  const most = r.Health.left[f];
  charge(ram, at.x, at.z + 1.6, true); run(2);
  assert.ok(r.Health.left[f] < most, "from far off it still finds you");
  // From as near as this it can't any more.
  ({ f, at, list: [ram] } = stage([ramFolk, 3.4, 0]));
  charge(ram, at.x, at.z + 1.6, true);
  const aim = r.Temper.aim[ram];
  run(1, () => { if (r.Acting.has(ram) && r.Acting.act.of(ram) === "charge") assert.equal(r.Temper.aim[ram], aim); });
  assert.equal(r.Health.left[f], most);
});

test("a ram that misses stops next to you, and stumbles for long enough to be cut", async () => {
  const { openness } = await r.load("/src/rules/ways.ts");
  for (const grudge of [0, 3]) {
    const { at, list: [ram] } = stage([ramFolk, 7, 0]);
    r.Temper.grudge[ram] = grudge;
    charge(ram, at.x, at.z + 1.6);
    let open = 0;
    run(4, () => {
      if (!r.Acting.has(ram) || r.Acting.act.of(ram) !== "stumble") return;
      if (openness(ram) === 2) open++;
      const past = at.x - r.Position.x[ram];
      assert.ok(past > .2 && past < 1.8, `${past.toFixed(2)} m past`);
      assert.ok(r.Position.at(ram).distanceTo(at) < 2.5);
    });
    assert.ok(open > 66 && open < 80, `${open} ticks, however angry it is`);
  }
});

test("a ram makes up its mind before it goes, and the spot where it stops stays there", () => {
  const { f, at, list: [ram] } = stage([ramFolk, 8, 0]), { grave, aim } = r.Temper;
  r.Facing.yaw[ram] = Math.PI / 2;
  act(ram, "paw", 1.25);
  let held;
  run(1.9, () => {
    if (!r.Acting.has(ram) || r.Acting.act.of(ram) === "stumble") return;
    const charging = r.Acting.act.of(ram) === "charge";
    if (!charging && 1.25 - r.Acting.age[ram] > .30) return;
    const now = [grave.x[ram], grave.z[ram], charging ? undefined : aim[ram]];
    held ??= now;
    assert.deepEqual(now.slice(0, 2), held.slice(0, 2));
    if (!charging) { assert.equal(now[2], held[2]); }
    // He walks off to the side meanwhile.
    at.z += .05;
  });
  assert.ok(held, "it made up its mind");
  assert.ok(Math.abs(held[0] - at.x) < 1.5);
  assert.ok(r.Health.left[f] > 0);
});

test("a ram that misses runs into its own kind, but never kills for you", () => {
  const { at, list: [ram, small, large] } = stage([ramFolk, 7, 3], [hyenaFolk, 5.4, 3], [0, 2, 3]);
  r.Health.left[large] = 1;
  charge(ram, at.x, at.z + 3);
  let thrown = false, stopped = false;
  run(1.5, () => { thrown ||= r.Reeling.has(small); stopped ||= r.Acting.has(ram) && r.Acting.act.of(ram) === "daze"; });
  assert.ok(thrown, "the small one is bowled over");
  assert.ok(stopped, "the large one stops it");
  assert.ok(r.Enemy.has(small) && r.Enemy.has(large) && r.Health.left[large] >= 1);
});

test("a tree stuns a ram, and then a cut goes twice as deep", async () => {
  const { openness } = await r.load("/src/rules/ways.ts"), { at, list: [ram] } = stage([ramFolk, 6, 0]);
  const [tree] = [...r.wood.standing()].map(oak => oak.position ?? oak).sort((a, b) => a.distanceTo(at) - b.distanceTo(at));
  r.Position.at(ram).set(tree.x + 4, 0, tree.z);
  r.Position.at(r.fighterAt(0)).set(tree.x - 6, 0, tree.z);
  charge(ram, tree.x, tree.z);
  let stunned = false;
  run(1.2, () => { if (r.Acting.has(ram) && r.Acting.act.of(ram) === "daze") stunned = openness(ram) === 2; });
  assert.ok(stunned);
});

test("one of two rams that butt heads is left reeling, and the other is not", () => {
  const { list: [a, b] } = stage([ramFolk, 7, -1], [ramFolk, 7, 2]), dazed = new Set();
  r.Temper.rival[a] = b; r.Temper.rival[b] = a;
  act(a, "duel", 1.9); act(b, "duel", 1.9);
  run(3, () => { for (const e of [a, b]) if (r.Acting.has(e) && r.Acting.act.of(e) === "daze") dazed.add(e); });
  assert.equal(dazed.size, 1);
});

test("a macaque hides behind the Minotaur, and raves once it is gone", async () => {
  const { witness } = await r.load("/src/rules/temper.ts");
  const { at, list: [bull, ape] } = stage([0, 5, 0], [apeFolk, 0, 7]);
  run(4, () => { r.Enemy.timer[bull] = r.Enemy.timer[ape] = 9; r.Health.left[r.fighterAt(0)] = 100; });
  const angle = e => Math.atan2(r.Position.z[e] - at.z, r.Position.x[e] - at.x), far = e => r.Position.at(e).distanceTo(at);
  assert.ok(Math.abs(angle(ape) - angle(bull)) < .5 && far(ape) > far(bull), "it is not behind it");
  const seen = new Set();
  witness(r.Position.x[bull], r.Position.z[bull], bull);
  r.destroy(bull);
  run(1, () => { if (r.Acting.has(ape)) seen.add(r.Acting.act.of(ape)); });
  assert.ok(seen.has("tantrum"));
});

test("a pretended throw lets nothing go", () => {
  const { list: [ape] } = stage([apeFolk, 6, 0]);
  let held = 0, stones = 0;
  act(ape, "fake", 1.1);
  run(1, () => { if (!isPosed(ape)) return; held += bodyOf(ape).handStone.visible; stones += r.flying.shots.count; });
  assert.ok(held > 10, "nobody saw a stone");
  assert.equal(stones, 0);
});

test("the Minotaur grows worse with every wound", () => {
  const { list: [bull] } = stage([0, 6, 0]);
  run(.5);
  assert.equal(r.Temper.rage[bull], 0);
  r.Health.left[bull] -= 1;
  run(.2);
  assert.equal(r.Temper.rage[bull], 1);
  assert.equal(r.Acting.act.of(bull), "bellow");
});

test("a crocodile lies still until someone comes near, and then bursts out", () => {
  const { at, list: [croc] } = stage([crocForm, 10, 0]);
  r.Temper.grave.x[croc] = r.Position.x[croc]; r.Temper.grave.z[croc] = r.Position.z[croc];
  act(croc, "lurk", 9);
  const from = r.Position.at(croc).clone();
  run(2);
  assert.ok(r.Position.at(croc).distanceTo(from) < .2);
  assert.ok(r.Acting.has(croc) && r.Temper.stalk[croc] > .9);
  at.x += 5;
  let sprang = false;
  run(1.2, () => { sprang ||= r.Attacking.has(croc) && r.Melee.heavy.of(croc) === "coil"; });
  assert.ok(sprang);
});

test("every howl is loud, clean and different", () => {
  const takes = Array.from({ length: howlTakes }, (_, i) => howlSamples(i));
  for (const samples of takes) {
    assert.ok(samples.every(Number.isFinite));
    assert.ok(samples.reduce((peak, x) => Math.max(peak, Math.abs(x)), 0) <= .801);
    assert.ok(Math.abs(samples.at(-1)) < .01);
  }
  assert.notDeepEqual(takes[0], takes[1]);
});
