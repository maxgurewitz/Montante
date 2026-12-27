// The whole game as a state and a rule: the same state and the same inputs
// must always give the same next state, on any machine and in any company.
import assert from "node:assert/strict";
import { after, before, test } from "node:test";
import { brawler, fidget, openRules } from "./rules.support.mjs";

let r;
before(async () => { r = await openRules(); });
after(() => r.close());

const everything = ["feathered-moccasins", "feather-cloak", "sanguine-amethyst", "gale-gloves", "wheellock", "cinder-bombs", "berserker-armbands", "grafted-point"];
const heard = [];
function lay(plan) {
  const game = new r.Game().enter();
  heard.length = 0;
  r.setInputs([r.idle()]);
  r.layRun({ players: 1, ...plan });
  r.listen((name, args) => { heard.push([name, ...args]); });
  return game;
}
const cues = name => heard.filter(([n]) => n === name);
const act = (...acts) => ({ ...r.idle(), acts });
// Each hand is called once a tick and says what that player does.
function play(game, seconds, hands = [], until) {
  for (let t = 0; t < Math.round(seconds * 60); t++) {
    game.enter();
    if (until?.()) return true;
    r.advance([hands[0]?.() ?? r.idle(), hands[1]?.() ?? r.idle()]);
  }
  game.enter();
  return !until;
}
let dice = 99;
const roll = () => (dice = Math.imul(dice ^ dice >>> 15, 0x2c1b3c6d) + 0x9e3779b9 | 0, (dice >>> 0) / 2 ** 32);

test("a game goes the same way alone, among other games, and after any number of wrong guesses", () => {
  const plans = [
    { seed: 7 }, { seed: 21, players: 2 }, { seed: 8, players: 2, companion: true },
    { seed: 9, players: 2, companion: true, fixture: "chimera", gifts: everything },
    { seed: 10, fixture: "centipede", gifts: ["wheellock", "berserker-armbands"] },
    { seed: 12, fixture: "grafted-whirlwind" }, { seed: 13, fixture: "jackal" }, { seed: 15, fixture: "turkey-vulture", gifts: ["cinder-bombs"] },
  ];
  const runs = plans.map((plan, n) => {
    const game = lay(plan), start = game.save(), inputs = [], hashes = [];
    const hands = [fidget(r, 0, 3 + n), fidget(r, 1, 50 + n)].slice(0, plan.players === 2 && !plan.companion ? 2 : 1);
    // The opening gift takes a while. The fights start at once.
    const ticks = plan.fixture ? 900 : 1700;
    for (let t = 0; t < ticks; t++) {
      const said = hands.map(hand => hand());
      if (!t) said[0] = act({ k: "begin" });
      inputs.push(said);
      r.advance(said);
      hashes.push(game.hash());
    }
    return { plan, start, inputs, hashes, game: new r.Game().load(start), guess: new r.Game() };
  });
  assert.equal(new Set(runs.map(run => run.hashes.at(-1))).size, runs.length, "each run is its own");
  for (let t = 0; t < 1700; t++) for (const { plan, inputs, hashes, game, guess } of runs) {
    if (t >= inputs.length) continue;
    game.enter();
    r.advance(inputs[t]);
    if (game.hash() !== hashes[t]) assert.fail(`${plan.fixture ?? "campaign"} ${plan.seed} went another way at tick ${t}`);
    if (roll() > .2) continue;
    // Play on with a guess, as a browser does ahead of the room.
    guess.copy(game).enter();
    const right = roll() < .5;
    for (let i = 1, n = 1 + Math.floor(9 * roll()); i <= n; i++)
      r.advance(right && inputs[t + i] || inputs[t].map(input => ({ ...input, x: 2 * roll() - 1, z: 2 * roll() - 1, acts: roll() < .3 ? [{ k: "strike", heading: 6 * roll() }] : [] })));
  }
});

test("a new game owes nothing to whoever stood, fought or fell in the last one", () => {
  const plans = [{ seed: 7 }, { seed: 7, players: 2, companion: true, fixture: "chimera", gifts: everything }, { seed: 7, fixture: "footwork" }];
  const fresh = plans.map(plan => lay(plan).save());
  for (const plan of plans) {
    const game = lay({ seed: 31, players: 2, fixture: "footwork", gifts: ["grafted-point", "gale-gloves"] });
    play(game, 3, [fidget(r, 0, 4), fidget(r, 1, 5)]);
    // Both are left in the grass, thrown there by a horn.
    for (const seat of [0, 1]) {
      const f = r.fighterIn(seat);
      f.run.invincibleUntil = 0;
      f.health = 1;
      r.hurtFighter(f, 90, f.at.clone().setX(f.at.x + 1), 0, { strength: 1 });
    }
    play(game, 2);
    assert.ok(r.fighterIn(0).downed || r.Fallen.has(r.fighterIn(0).id), "the blow was meant to be lethal");
    for (const [i, bytes] of fresh.entries()) assert.deepEqual(lay(plans[i]).save(), bytes);
  }
});

test("a game that was sent as bytes goes on like the original", () => {
  const game = lay({ seed: 31, players: 2, companion: true, fixture: "chimera" }), hand = brawler(r, 0);
  play(game, 8, [() => act({ k: "begin" })]);
  const copy = new r.Game().load(new Uint8Array(game.save()));
  assert.equal(copy.hash(), game.hash());
  assert.throws(() => copy.load(new Uint8Array(8)), /another version/);
  for (let t = 0; t < 300; t++) {
    const input = (game.enter(), hand());
    game.enter(); r.advance([input]);
    copy.enter(); r.advance([input]);
  }
  assert.equal(copy.hash(), game.hash());
});

test("the first pack waits until both gifts are chosen", () => {
  const game = lay({ seed: 1234, players: 2 }), [a, b] = [r.fighterIn(0), r.fighterIn(1)];
  play(game, 1 / 60, [() => act({ k: "begin" })]);
  assert.ok(a.lift && b.lift, "each fighter has a lift of their own");
  assert.ok(play(game, 20, [], () => a.lift.selectable && b.lift.selectable));
  const mine = a.lift.offers.at(0).gift, yours = b.lift.offers.at(1).gift;
  play(game, 1 / 60, [() => act({ k: "take", gift: mine })]);
  play(game, 14);
  assert.deepEqual([...a.belongings.gifts], [mine]);
  assert.equal(r.living.enemies.count, 0, "the partner is still choosing");
  play(game, 1 / 60, [undefined, () => act({ k: "take", gift: yours })]);
  assert.ok(play(game, 25, [], () => r.living.enemies.count > 0));
  assert.deepEqual([...b.belongings.gifts], [yours]);
  assert.deepEqual(cues("checkpoint"), [["checkpoint", "fight"]]);
});

test("nobody waits forever for a gift", () => {
  const game = lay({ seed: 1234, players: 2 }), [a, b] = [r.fighterIn(0), r.fighterIn(1)];
  play(game, 1 / 60, [() => act({ k: "begin" })]);
  play(game, 20, [], () => a.lift.selectable && b.lift.selectable);
  play(game, 1 / 60, [() => act({ k: "take", gift: a.lift.offers.at(0).gift })]);
  assert.ok(!play(game, 25, [], () => r.living.enemies.count > 0));
  assert.ok(play(game, 40, [], () => r.living.enemies.count > 0));
  assert.equal(b.belongings.gifts.size, 0);
});

// Two fighters in the middle of a run, saved between fights.
const save = change => ({ version: 1, seed: 99, wave: 3, stage: "fight", kills: 8, health: 100, owned: ["gale-gloves"], defeated: [], partner: { health: 70, owned: [] }, ...change });
function midway(change) {
  const game = lay({ seed: 99, players: 2 });
  r.resume(save(change));
  return game;
}

test("a cleared wave leads to the next, saved on the way", () => {
  const game = midway(), run = r.Run.of(r.arena), wave = r.Wave.of(r.arena);
  assert.deepEqual([wave.number, run.kills, r.fighterIn(1).health], [3, 8, 70]);
  assert.deepEqual([...r.fighterIn(0).belongings.gifts], ["gale-gloves"]);
  const strong = seat => { const hand = brawler(r, seat); return () => { r.fighterIn(seat).health = 100; return hand(); }; };
  assert.ok(play(game, 90, [strong(0), strong(1)], () => {
    // No blow is aimed at the dead, and none waits for them.
    for (const e of r.living.enemies) assert.ok(r.Health.of(e).left > 0);
    return wave.number === 4;
  }), "the wave was cleared");
  assert.equal(run.kills, 8 + 7);
  assert.deepEqual(cues("checkpoint").at(-1), ["checkpoint", "fight"]);
  const kept = r.takeCheckpoint("fight");
  assert.deepEqual([kept.wave, kept.kills, kept.owned, kept.partner.owned], [4, 15, ["gale-gloves"], []]);
});

const alone = () => { for (const e of [...r.living.enemies]) r.destroy(e); r.Wave.of(r.arena).queued = 0; r.Wave.of(r.arena).intermission = 1e9; };
const drop = f => { f.health = 1; r.hurtFighter(f, 99, f.at.clone(), 0, { strength: 1 }); };
test("a downed fighter gets up when the partner stands close", () => {
  const game = midway(), [a, b] = [r.fighterIn(0), r.fighterIn(1)];
  alone();
  a.at.set(0, 0, 3); b.at.set(12, 0, 3);
  a.run.invincibleUntil = 0;
  drop(a);
  play(game, 1);
  assert.ok(a.downed && !a.standing);
  assert.equal(a.downed.revival, 0);
  assert.equal(r.Run.of(r.arena).stage, "playing");
  b.at.copy(a.at).x += .8;
  play(game, 2);
  assert.ok(a.downed.revival > .3);
  play(game, 2.4);
  assert.ok(!a.downed && a.standing);
  assert.equal(a.health, 40);
  assert.equal(cues("revived").length, 1);
  // Once both are down, nobody can help.
  a.run.invincibleUntil = b.run.invincibleUntil = 0;
  drop(b); drop(a);
  play(game, .5);
  assert.equal(r.Run.of(r.arena).stage, "falling");
  assert.equal(cues("lost").length, 1);
});

test("a dropped player is left alone and comes back where they stood", () => {
  const game = midway(), [a, b] = [r.fighterIn(0), r.fighterIn(1)];
  play(game, 3);
  a.health = 63;
  const at = a.at.clone();
  play(game, 1 / 60, [() => act({ k: "away" })]);
  const guard = () => { b.health = 100; return r.idle(); };
  play(game, 8, [undefined, guard]);
  assert.ok(a.away && a.here && !a.standing);
  assert.equal(a.health, 63);
  assert.ok(r.living.enemies.list().every(e => r.Enemy.of(e).prey === b.id), "the pack hunts the one who stayed");
  play(game, 1 / 60, [() => act({ k: "back" }), guard]);
  assert.ok(a.standing);
  assert.equal(a.health, 63);
  assert.ok(a.at.distanceTo(at) < .5);
  assert.deepEqual([...a.belongings.gifts], ["gale-gloves"]);
});

test("the fight freezes while the only one standing is away", () => {
  const game = midway(), [a, b] = [r.fighterIn(0), r.fighterIn(1)];
  play(game, 2);
  b.run.invincibleUntil = 0;
  drop(b);
  play(game, .5);
  play(game, 1 / 60, [() => act({ k: "away" })]);
  const places = () => r.living.enemies.list().map(e => r.place(e).toArray()), before = places();
  play(game, 5);
  assert.ok(r.held());
  assert.deepEqual(places(), before);
  play(game, 1 / 60, [() => act({ k: "back" })]);
  play(game, .5);
  assert.ok(!r.held());
  assert.notDeepEqual(places(), before);
  // Gone for good, and nobody is left to help the one on the ground.
  play(game, 1 / 60, [() => act({ k: "away", leaving: true })]);
  play(game, .1);
  assert.ok(a && r.Run.of(r.arena).stage === "falling");
});

test("someone gone for good returns with the next wave", () => {
  const game = midway(), [a, b] = [r.fighterIn(0), r.fighterIn(1)];
  play(game, 1 / 60, [undefined, () => act({ k: "away" })]);
  const hand = brawler(r, 0), strong = () => { a.health = 100; return hand(); };
  play(game, 61, [() => { a.health = 100; return r.idle(); }]);
  assert.ok(!b.here && r.Gone.has(b.id));
  play(game, 1 / 60, [undefined, () => act({ k: "back" })]);
  play(game, 2);
  assert.ok(!b.here, "still out until the wave ends");
  assert.ok(play(game, 120, [strong], () => r.Wave.of(r.arena).number === 4));
  play(game, .1);
  assert.ok(b.here && b.standing);
  assert.equal(b.health, 70);
});

test("a boss is shared, and its death owes both fighters a gift", () => {
  const game = midway({ wave: 5, kills: 20 }), [a, b] = [r.fighterIn(0), r.fighterIn(1)], wave = r.Wave.of(r.arena);
  assert.ok(r.livingChimera());
  assert.equal(r.living.enemies.count, 0);
  const strong = seat => { const hand = brawler(r, seat), f = r.fighterIn(seat); return () => { f.health = 100; return hand(); }; };
  play(game, 12, [strong(0), strong(1)]);
  assert.ok(r.livingChimera().hp < r.livingChimera().maximum, "both can wound it");
  assert.ok(play(game, 240, [strong(0), strong(1)], () => cues("bossFell").length > 0), "the Chimera fell");
  assert.deepEqual(cues("checkpoint").at(-1), ["checkpoint", "reward"]);
  assert.equal(r.takeCheckpoint("reward").lastBoss, "chimera");
  assert.ok(play(game, 30, [], () => a.lift?.selectable && b.lift?.selectable));
  assert.equal(wave.number, 5);
});
