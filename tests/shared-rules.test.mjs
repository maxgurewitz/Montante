// The whole game as a state and a rule: the same state and the same inputs
// must always give the same next state, on any machine and in any company.
import assert from "node:assert/strict";
import { after, before, test } from "node:test";
import { brawler, fidget, openRules } from "./rules.support.mjs";

let r, vultureForm;
before(async () => {
  r = await openRules();
  ({ vultureForm } = await r.load("/src/bestiary.ts"));
});
after(() => r.close());

const everything = ["feathered-moccasins", "feather-cloak", "sanguine-amethyst", "gale-gloves", "wheellock", "cinder-bombs", "berserker-armbands", "grafted-point", "dog-collar"];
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
    { seed: 11, players: 2, companion: true, fixture: "cyclops", gifts: ["wheellock", "cinder-bombs", "gale-gloves"] },
    { seed: 12, fixture: "answers", gifts: ["gale-gloves", "grafted-point"] }, { seed: 13, fixture: "answers", study: { foe: "jackal", foeCount: 1 }, gifts: ["feather-cloak"] }, { seed: 14, fixture: "answers" }, { seed: 15, fixture: "answers", study: { alone: true }, gifts: ["cinder-bombs"], vulture: true },
  ];
  const runs = plans.map((plan, n) => {
    const game = lay(plan);
    if (plan.vulture) r.addEnemy(vultureForm, 7.5, -7);
    const start = game.save(), inputs = [], hashes = [];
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
  const plans = [{ seed: 7 }, { seed: 7, players: 2, companion: true, fixture: "chimera", gifts: everything }, { seed: 7, fixture: "answers", study: { alone: true } }];
  const fresh = plans.map(plan => lay(plan).save());
  for (const plan of plans) {
    const game = lay({ seed: 31, players: 2, fixture: "answers", study: { alone: true }, gifts: ["grafted-point", "gale-gloves"] });
    play(game, 3, [fidget(r, 0, 4), fidget(r, 1, 5)]);
    // Both are left in the grass, thrown there by a horn.
    for (const seat of [0, 1]) {
      const f = r.fighterAt(seat);
      r.Runner.invincibleUntil[f] = 0;
      r.Health.left[f] = 1;
      r.wound(f, 90, r.Position.at(f).clone().setX(r.Position.x[f] + 1));
    }
    play(game, 2);
    assert.ok(r.Downed.has(r.fighterAt(0)) || r.Fallen.has(r.fighterAt(0)), "the blow was meant to be lethal");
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
  const game = lay({ seed: 1234, players: 2 }), [a, b] = [r.fighterAt(0), r.fighterAt(1)];
  play(game, 1 / 60, [() => act({ k: "begin" })]);
  assert.ok(r.Lift.has(r.liftOf(a)) && r.Lift.has(r.liftOf(b)), "each fighter has a lift of their own");
  assert.ok(play(game, 20, [], () => r.offered(a) && r.offered(b)));
  const mine = r.offered(a), yours = r.offered(b, 1);
  play(game, 1 / 60, [() => act({ k: "take", gift: mine })]);
  play(game, 14);
  assert.deepEqual(r.ownedBy(a), [mine]);
  assert.equal(r.living.enemies.count, 0, "the partner is still choosing");
  play(game, 1 / 60, [undefined, () => act({ k: "take", gift: yours })]);
  assert.ok(play(game, 25, [], () => r.living.enemies.count > 0));
  assert.deepEqual(r.ownedBy(b), [yours]);
  assert.deepEqual(cues("checkpoint"), [["checkpoint", "fight"]]);
});

test("the keeper waits for as long as somebody needs to choose", () => {
  const game = lay({ seed: 1234, players: 2 }), [a, b] = [r.fighterAt(0), r.fighterAt(1)];
  play(game, 1 / 60, [() => act({ k: "begin" })]);
  play(game, 20, [], () => r.offered(a) && r.offered(b));
  play(game, 1 / 60, [() => act({ k: "take", gift: r.offered(a) })]);
  assert.ok(!play(game, 180, [], () => r.living.enemies.count > 0 || !r.offered(b)), "three minutes later the gifts still lie there");
  const late = r.offered(b);
  play(game, 1 / 60, [undefined, () => act({ k: "take", gift: late })]);
  assert.ok(play(game, 25, [], () => r.living.enemies.count > 0));
  assert.deepEqual(r.ownedBy(b), [late]);
});

// Two fighters in the middle of a run, saved between fights.
const save = change => ({ version: 1, seed: 99, wave: 3, stage: "fight", kills: 8, health: 100, owned: ["gale-gloves"], defeated: [], partner: { health: 70, owned: [] }, ...change });
function midway(change) {
  const game = lay({ seed: 99, players: 2 });
  r.resume(save(change));
  return game;
}

test("a cleared wave leads to the next, saved on the way", () => {
  const game = midway(), { Run, Wave, Health, arena } = r, [a, b] = [r.fighterAt(0), r.fighterAt(1)];
  assert.deepEqual([Wave.number[arena], Run.kills[arena], Health.left[b]], [3, 8, 70]);
  assert.deepEqual(r.ownedBy(a), ["gale-gloves"]);
  const strong = seat => { const hand = brawler(r, seat); return () => { Health.left[r.fighterAt(seat)] = 100; return hand(); }; };
  assert.ok(play(game, 90, [strong(0), strong(1)], () => {
    // No blow is aimed at the dead, and none waits for them.
    for (const e of r.living.enemies) assert.ok(Health.left[e] > 0);
    return Wave.number[arena] === 4;
  }), "the wave was cleared");
  assert.equal(Run.kills[arena], 8 + 7);
  assert.deepEqual(cues("checkpoint").at(-1), ["checkpoint", "fight"]);
  const kept = r.takeCheckpoint("fight");
  assert.deepEqual([kept.wave, kept.kills, kept.owned, kept.partner.owned], [4, 15, ["gale-gloves"], []]);
});

const alone = () => { for (const e of [...r.living.enemies]) r.destroy(e); r.Wave.queued[r.arena] = 0; r.Wave.intermission[r.arena] = 1e9; };
const drop = f => { r.Health.left[f] = 1; r.wound(f, 99, r.Position.at(f).clone()); };
// Two fighters in an empty clearing. Nobody can stop or hurt them.
function apart(change) {
  const game = midway(change), pair = [r.fighterAt(0), r.fighterAt(1)], at = f => r.Position.at(f).clone();
  const safe = () => { for (const f of pair) { r.Health.left[f] = 100; r.Runner.invincibleUntil[f] = 1e9; } };
  safe();
  const [a, b] = pair.map(at), gap = () => Math.hypot(...["x", "z"].map(k => r.Position[k][pair[0]] - r.Position[k][pair[1]]));
  // The first seat's way out. The other one's is the opposite.
  const out = Math.sign(a.x - b.x) || 1;
  return { game, pair, at, safe, gap, away: seat => ({ ...r.idle(), x: seat ? -out : out, z: 0 }) };
}

test("the fairy pushes back whoever walks off, and nobody else is moved", () => {
  for (const seat of [0, 1]) {
    const { game, pair, at, safe, gap, away } = apart(), { Shoved, Runner } = r;
    const walker = pair[seat], partner = pair[1 - seat], stood = at(partner), hands = [];
    let before = at(walker), widest = 0, back = 0, spot = 0;
    hands[seat] = () => { safe(); return away(seat); };
    play(game, 14, hands, () => {
      const now = at(walker), step = Math.hypot(now.x - before.x, now.z - before.z);
      widest = Math.max(widest, gap());
      if (r.isShoved(walker)) back++;
      spot = Math.max(spot, Runner.velocity.at(walker).length() * r.step - step);
      before = now;
      assert.ok(!Shoved.has(partner));
    });
    assert.deepEqual(at(partner), stood, "the one who stood still still stands there");
    assert.ok(widest > 27 && widest < 30, `they came ${widest} m apart`);
    assert.ok(back > 60, "she had to push for a while");
    assert.ok(spot < .01, "no legs run on the spot");
    assert.deepEqual([...new Set([...cues("shooed"), ...cues("shoved")].map(([, who]) => who))], [walker]);
    assert.ok(cues("shoved").length >= 2, "and she does it again if they won't listen");
  }
});

test("whoever turns round, stands still or fights is not pushed", () => {
  const { game, pair: [f], safe, gap, away } = apart(), leave = () => { safe(); return away(0); };
  assert.ok(play(game, 10, [leave], () => r.isShoved(f)));
  play(game, 1 / 60, [() => ({ ...leave(), acts: [{ k: "strike", heading: 0 }] })]);
  play(game, 2 / 60, [leave]);
  assert.ok(!r.Shoved.has(f), "a stroke shakes her off");
  assert.ok(play(game, 10, [leave], () => r.isShoved(f)));
  play(game, .25, [() => { safe(); return r.idle(); }]);
  assert.ok(!r.Shoved.has(f), "she lets go when they stop");
  assert.ok(r.Runner.velocity.at(f).length() < .3, "and leaves them standing");
  const far = gap();
  play(game, 2, [() => { safe(); return away(1); }], () => { assert.ok(!r.Shoved.has(f)); });
  assert.ok(gap() < far - 3, "the way back is free");
});

test("no leap leads out of the shared world, and nobody is dragged along", () => {
  const { game, pair: [f, partner], at, safe, gap, away } = apart({ owned: ["feather-cloak", "feathered-moccasins"] }), stood = at(partner);
  let t = 0, widest = 0;
  play(game, 14, [() => { safe(); return { ...away(0), acts: t++ % 40 ? [] : [{ k: "leap" }] }; }], () => { widest = Math.max(widest, gap()); });
  assert.ok(widest <= 30.0001, `they came ${widest} m apart`);
  assert.deepEqual(at(partner), stood);
  // Somebody who is far out already, after a dropped line perhaps, stays there.
  r.Position.x[f] += Math.sign(r.Position.x[f] - stood.x) * 15;
  const far = at(f);
  play(game, .5, [() => { safe(); return r.idle(); }], () => { assert.deepEqual(at(partner), stood); });
  assert.ok(at(f).distanceTo(far) < 1);
});

test("a downed fighter gets up when the partner stands close", () => {
  const game = midway(), [a, b] = [r.fighterAt(0), r.fighterAt(1)];
  alone();
  const at = f => r.Position.at(f);
  at(a).set(0, 0, 3); at(b).set(12, 0, 3);
  r.Runner.invincibleUntil[a] = 0;
  drop(a);
  play(game, 1);
  assert.ok(r.Downed.has(a) && !r.isStanding(a));
  assert.equal(r.Downed.revival[a], 0);
  assert.equal(r.Run.stage.of(r.arena), "playing");
  at(b).copy(at(a)).x += .8;
  play(game, 2);
  assert.ok(r.Downed.revival[a] > .3);
  play(game, 2.4);
  assert.ok(!r.Downed.has(a) && r.isStanding(a));
  assert.equal(r.healthOf(a), 67);
  assert.equal(cues("revived").length, 1);
  // Once both are down, nobody can help.
  r.Runner.invincibleUntil[a] = r.Runner.invincibleUntil[b] = 0;
  drop(b); drop(a);
  play(game, .5);
  assert.equal(r.Run.stage.of(r.arena), "falling");
  assert.equal(cues("lost").length, 1);
});

test("a dropped player is left alone and comes back where they stood", () => {
  const game = midway(), [a, b] = [r.fighterAt(0), r.fighterAt(1)];
  play(game, 3);
  r.Health.left[a] = 63;
  const at = r.Position.at(a).clone();
  play(game, 1 / 60, [() => act({ k: "away" })]);
  const guard = () => { r.Health.left[b] = 100; return r.idle(); };
  play(game, 8, [undefined, guard]);
  assert.ok(r.Away.has(a) && r.isHere(a) && !r.isStanding(a));
  assert.equal(r.healthOf(a), 63);
  assert.ok(r.living.enemies.list().every(e => r.Enemy.prey[e] === b), "the pack hunts the one who stayed");
  play(game, 1 / 60, [() => act({ k: "back" }), guard]);
  assert.ok(r.isStanding(a));
  assert.equal(r.healthOf(a), 63);
  assert.ok(r.Position.at(a).distanceTo(at) < .5);
  assert.deepEqual(r.ownedBy(a), ["gale-gloves"]);
});

test("the fight freezes while the only one standing is away", () => {
  const game = midway(), [a, b] = [r.fighterAt(0), r.fighterAt(1)];
  play(game, 2);
  r.Runner.invincibleUntil[b] = 0;
  drop(b);
  play(game, .5);
  play(game, 1 / 60, [() => act({ k: "away" })]);
  const places = () => r.living.enemies.list().map(e => r.Position.at(e).toArray()), before = places();
  play(game, 5);
  assert.ok(r.held());
  assert.deepEqual(places(), before);
  play(game, 1 / 60, [() => act({ k: "back" })]);
  play(game, .5);
  assert.ok(!r.held());
  assert.notDeepEqual(places(), before);
  // A minute later nobody is left to help the one on the ground.
  play(game, 1 / 60, [() => act({ k: "away" })]);
  play(game, 59);
  assert.ok(r.held());
  play(game, 1.1);
  assert.ok(a && r.Run.stage.of(r.arena) === "falling");
});

test("someone gone for good returns with the next wave", () => {
  const game = midway(), [a, b] = [r.fighterAt(0), r.fighterAt(1)];
  play(game, 1 / 60, [undefined, () => act({ k: "away" })]);
  const hand = brawler(r, 0), strong = () => { r.Health.left[a] = 100; return hand(); };
  play(game, 61, [() => { r.Health.left[a] = 100; return r.idle(); }]);
  assert.ok(!r.isHere(b) && r.Gone.has(b));
  play(game, 1 / 60, [undefined, () => act({ k: "back" })]);
  play(game, 2);
  assert.ok(!r.isHere(b), "still out until the wave ends");
  assert.ok(play(game, 120, [strong], () => r.Wave.number[r.arena] === 4));
  play(game, .1);
  assert.ok(r.isHere(b) && r.isStanding(b));
  assert.equal(r.healthOf(b), 70);
});

test("a boss is shared, and its death brings both fighters a gift", () => {
  const game = midway({ wave: 5, kills: 20 }), [a, b] = [r.fighterAt(0), r.fighterAt(1)];
  assert.ok(r.chimeraLives());
  assert.equal(r.living.enemies.count, 0);
  const strong = seat => { const hand = brawler(r, seat), f = r.fighterAt(seat); return () => { r.Health.left[f] = 100; return hand(); }; };
  play(game, 12, [strong(0), strong(1)]);
  assert.ok(r.chimeraHealth() < r.chimeraMaximum(), "both can wound it");
  assert.ok(play(game, 240, [strong(0), strong(1)], () => cues("bossFell").length > 0), "the Chimera fell");
  assert.deepEqual(cues("checkpoint").at(-1), ["checkpoint", "reward"]);
  assert.equal(r.takeCheckpoint("reward").lastBoss, "chimera");
  assert.ok(play(game, 30, [], () => r.offered(a) && r.offered(b)));
  assert.equal(r.Wave.number[r.arena], 5);
});

// A boss has just come apart, with one of them on the ground at some distance.
function halfVictory(plan, down, gap = 9) {
  const game = lay({ seed: 99, players: 2, ...plan });
  r.resume(save());
  alone();
  const fallen = r.fighterAt(down), other = r.fighterAt(1 - down), at = f => r.Position.at(f);
  at(fallen).set(0, 0, 3); at(other).set(gap, 0, 3);
  r.Runner.invincibleUntil[fallen] = 0;
  drop(fallen);
  play(game, 1.5);
  assert.ok(r.Downed.has(fallen));
  r.finishBossEncounter("chimera", at(other).clone().setZ(-6));
  return { game, fallen, other, at };
}

test("a fighter on the ground gets their gifts too, once the partner has woken them", () => {
  const { game, fallen, other, at } = halfVictory({}, 1), { Lift, Wave, arena } = r, lift = r.liftOf(fallen);
  assert.ok(Lift.has(lift) && Lift.has(r.liftOf(other)), "both lifts rise at once");
  assert.ok(play(game, 30, [], () => r.offered(fallen) && r.offered(other)));
  const theirs = r.offered(fallen), before = r.ownedBy(fallen).length;
  play(game, 1 / 60, [() => act({ k: "take", gift: r.offered(other) }), () => act({ k: "take", gift: theirs })]);
  assert.ok(r.GiftWalk.has(other) && !r.GiftWalk.has(fallen), "nobody picks from the ground");
  const quiet = why => assert.ok(!play(game, 60, [], () => Wave.number[arena] !== 3 || r.living.enemies.count || r.offered(fallen) !== theirs), why);
  quiet("nothing goes on while they lie there");
  assert.ok(!Lift.has(r.liftOf(other)) && r.Downed.has(fallen));
  at(other).copy(at(fallen)).x += .8;
  assert.ok(play(game, 5, [], () => r.isStanding(fallen)), "the partner wakes them");
  quiet("nor before they have chosen");
  play(game, 1 / 60, [undefined, () => act({ k: "take", gift: theirs })]);
  assert.ok(play(game, 40, [], () => Wave.number[arena] === 4), "the next wave comes");
  assert.equal(r.ownedBy(fallen).length, before + 1);
});

test("a companion wakes the player before it picks a gift, and the player still gets one", () => {
  const { game, fallen, other } = halfVictory({ companion: true }, 0, 22);
  // Slow to get there: the gifts lie ready first.
  const gifts = r.ownedBy(other).length;
  assert.ok(play(game, 30, [], () => {
    if (!r.offered(other)) r.Position.at(other).set(22, 0, 3);
    if (r.Downed.has(fallen)) assert.ok(!r.GiftWalk.has(other));
    return r.isStanding(fallen);
  }), "it comes and wakes them");
  assert.ok(play(game, 20, [], () => r.ownedBy(other).length > gifts), "then it picks");
  assert.ok(!play(game, 20, [], () => r.Wave.number[r.arena] !== 3 || !r.offered(fallen)), "and waits for the player");
  play(game, 1 / 60, [() => act({ k: "take", gift: r.offered(fallen) })]);
  assert.ok(play(game, 40, [], () => r.Wave.number[r.arena] === 4));
});

test("no lift comes up on somebody who lies there, or in the way of whoever wakes them", () => {
  for (let seed = 1; seed <= 24; seed++) for (const down of [0, 1]) {
    const { fallen, other, at } = halfVictory({ seed }, down, 2 + seed % 6), shaft = at(fallen).clone();
    for (const f of [fallen, other]) {
      const lift = r.liftOf(f), cloth = r.Lift.at.at(lift);
      r.liftOpening(r.Lift, lift, shaft);
      assert.ok(cloth.distanceTo(at(fallen)) > 3.1, `the cloth, with seed ${seed}`);
      assert.ok(Math.hypot(shaft.x - at(fallen).x, shaft.z - at(fallen).z) > 3.1, `the shaft, with seed ${seed}`);
    }
  }
});

// Both have fallen, and the run is lost.
function lost(plan) {
  const game = lay({ seed: 99, players: 2, ...plan });
  r.resume(save());
  alone();
  const pair = [r.fighterAt(0), r.fighterAt(1)];
  for (const f of pair) r.Runner.invincibleUntil[f] = 0;
  for (const f of pair) drop(f);
  play(game, .5);
  assert.equal(r.Run.stage.of(r.arena), "falling");
  return { game, pair, stage: () => r.Run.stage.of(r.arena) };
}

test("after both have fallen they stand in the clearing again, on new ground", () => {
  const { game, pair, stage } = lost();
  assert.ok(!play(game, 13, [], () => stage() !== "falling"), "there is time for the scene and the tally");
  assert.ok(play(game, 1, [], () => stage() === "waiting"));
  const seed = r.Run.seed[r.arena];
  assert.notEqual(seed, 99);
  assert.deepEqual([r.Run.kills[r.arena], r.Wave.number[r.arena], r.Run.players[r.arena]], [0, 1, 2]);
  play(game, 8);
  for (const f of pair) assert.ok(r.isStanding(f) && !r.Entering.has(f) && !r.Ready.has(f) && r.healthOf(f) === 100 && !r.ownedBy(f).length);
  // It takes both of them to set off, as before the first run.
  play(game, 1 / 60, [() => act({ k: "ready", on: true })]);
  assert.ok(!play(game, 60, [], () => stage() !== "waiting"));
  play(game, 1 / 60, [undefined, () => act({ k: "ready", on: true })]);
  assert.ok(play(game, 3, [], () => stage() === "playing"));
  assert.ok(pair.every(f => r.Lift.has(r.liftOf(f))));
  // Two browsers that saw the same fall stand on the same ground.
  const again = lost();
  play(again.game, 14, [], () => again.stage() === "waiting");
  assert.equal(r.Run.seed[r.arena], seed);
});

test("whoever is off the line when both have fallen has a place in the clearing all the same", () => {
  const { game, pair: [a, b], stage } = lost();
  play(game, 1 / 60, [undefined, () => act({ k: "away" })]);
  play(game, 14, [], () => stage() === "waiting");
  assert.ok(r.isHere(b) && r.Away.has(b) && !r.Away.has(a));
  play(game, 1 / 60, [() => act({ k: "ready", on: true })]);
  assert.ok(!play(game, 90, [], () => stage() !== "waiting"), "the run waits for them");
  play(game, 1 / 60, [undefined, () => act({ k: "back" })]);
  play(game, 1 / 60, [undefined, () => act({ k: "ready", on: true })]);
  assert.ok(play(game, 12, [], () => stage() === "playing"));

  // Someone who was out of the fight, and came back in time.
  const later = lost(), late = later.pair[1];
  play(later.game, 1 / 60, [undefined, () => act({ k: "away" })]);
  r.Away.since[late] = r.now - 60;
  play(later.game, .1);
  assert.ok(r.Gone.has(late));
  play(later.game, 1 / 60, [undefined, () => act({ k: "back" })]);
  play(later.game, 14, [], () => later.stage() === "waiting");
  assert.ok(r.isStanding(late) && !r.Gone.has(late));
});

test("a run alone, or with the companion, ends with the fall", () => {
  const { game, stage } = lost({ companion: true });
  assert.ok(!play(game, 30, [], () => stage() !== "falling"));
});

test("the moccasins quicken a fighter who is aiming the pistol by the same share as one who is running", () => {
  const pace = (gifts, aiming) => {
    const game = lay({ seed: 7, fixture: "encyclopedia", study: { alone: true }, gifts }), f = r.living.fighters.first;
    let t = 0;
    play(game, 5, [() => ({ ...r.idle(), x: 1, acts: !aiming ? [] : t++ ? [{ k: "hold", x: 0, y: -1, heading: 0 }] : [{ k: "press" }] })]);
    return r.Runner.velocity.at(f).length();
  };
  const run = pace(["wheellock"]), wingedRun = pace(["wheellock", "feathered-moccasins"]);
  const aim = pace(["wheellock"], true), wingedAim = pace(["wheellock", "feathered-moccasins"], true);
  assert.ok(aim < .3 * run && wingedAim < .3 * wingedRun, `${aim} of ${run}, ${wingedAim} of ${wingedRun}`);
  assert.ok(wingedAim > 1.5 * aim);
  assert.ok(Math.abs(wingedAim / aim - wingedRun / run) < .01);
});
