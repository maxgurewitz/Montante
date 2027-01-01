// The AI companion plays with a player's controls. These watch what it does
// with each gift, and that a fallen partner comes before all of them.
import assert from "node:assert/strict";
import { after, before, test } from "node:test";
import { brawler, openRules } from "./rules.support.mjs";

let r;
before(async () => { r = await openRules(); });
after(() => r.close());

const everything = ["feathered-moccasins", "feather-cloak", "sanguine-amethyst", "gale-gloves", "wheellock", "cinder-bombs", "berserker-armbands", "grafted-point", "dog-collar"];
const heard = [];
const count = (name, who) => heard.filter(([n, first]) => n === name && first === who).length;
// A run from wave eight on, with a partner who fights too and doesn't tire.
function lay(seed, gifts, plan = {}) {
  new r.Game().enter();
  heard.length = 0;
  r.setInputs([r.idle()]);
  r.layRun({ seed, players: 2, companion: true, ...plan });
  r.listen((name, args) => { heard.push([name, ...args]); });
  const me = r.fighterAt(0), mate = r.fighterAt(1), hand = brawler(r, 0, { seed });
  for (const gift of gifts) r.grant(mate, gift);
  let t = 0;
  const tick = () => {
    const said = hand();
    if (!t++) said.acts.push({ k: "begin" });
    if (!plan.fixture) r.Wave.number[r.arena] = Math.max(7, r.Wave.number[r.arena]);
    r.advance([said]);
    for (const f of [me, mate]) if (r.isStanding(f) && r.healthOf(f) < 50) r.Health.left[f] = 100;
  };
  return { me, mate, tick, play(seconds, each) { for (let i = 0; i < seconds * 60; i++) { tick(); if (each?.()) return true; } return false; } };
}
const inFight = () => r.living.enemies.count > 1;

// ---- One decision at a time
// The companion in an open field, and foes who stay where they are put: to its
// right and ahead of it, in metres. Nobody else comes, nobody strikes at it, and
// its own sword stays down unless asked for. So nothing but the rule under test
// decides, however the fights themselves may change.
function pose(gifts, foes, { health = 100, sword = false, follow = true, form = 2, seed = 1 } = {}) {
  new r.Game().enter();
  heard.length = 0;
  r.setInputs([r.idle()]);
  r.layRun({ seed, players: 2, companion: true, fixture: "answers", study: { alone: true } });
  r.listen((name, args) => { heard.push([name, ...args]); });
  const me = r.fighterAt(0), mate = r.fighterAt(1), { Position, Runner, Health, Companion, Enemy } = r;
  for (const gift of gifts) r.grant(mate, gift);
  r.advance([{ ...r.idle(), acts: [{ k: "begin" }] }]);
  for (const e of r.living.enemies.list()) r.destroy(e);
  for (let i = 0; i < 60; i++) r.advance([r.idle()]);
  const from = Position.at(mate).clone(), crowd = foes.map(([x, ahead]) => ({ x, ahead, e: r.addEnemy(form, from.x + x, from.z - ahead) }));
  const stage = { me, mate, crowd, follow, ticks: 0,
    // Foes go along with the companion, or stand on their spot in the field.
    hold() {
      if (stage.follow) from.copy(Position.at(mate));
      for (const { x, ahead, e } of crowd) {
        Position.x[e] = from.x + x; Position.z[e] = from.z - ahead;
        Health.left[e] = 900; Enemy.prey[e] = me;
      }
      // The player stands by, out of the way.
      Position.x[me] = Position.x[mate] + 30; Position.z[me] = Position.z[mate];
      Health.left[me] = 100; Health.left[mate] = health;
      Runner.invincibleUntil[me] = Runner.invincibleUntil[mate] = r.now + 1;
      if (!sword) Companion.rest[mate] = 9;
    },
    tick() { stage.hold(); r.advance([r.idle()]); stage.ticks++; },
    // The seconds until it happens, or undefined.
    until(happens, seconds) {
      for (let i = 1; i <= seconds * 60; i++) { stage.tick(); if (happens()) return i / 60; }
    },
    leave(n) { for (const { e } of crowd.splice(n)) r.destroy(e); },
  };
  return stage;
}

test("the gale gloves are for two at arm's length, or three around it, or two when it is hurt", () => {
  // Distances count from the skin, which is up to half a metre nearer.
  const two = d => [[d, 0], [-d, 0]], three = d => [...two(d), [0, d]];
  const whirls = (foes, how) => { const s = pose(["gale-gloves"], foes, how); return s.until(() => r.Whirling.has(s.mate), 3); };
  for (const [name, foes, how] of [["two close", two(2)], ["three around", three(3.6)], ["two around, and hurt", two(3.6), { health: 40 }]]) {
    const after = whirls(foes, how);
    assert.ok(after >= .3 && after < .5, `${name}: ${after} s`);
  }
  for (const [name, foes, how] of [["nobody", []], ["one close", [[2, 0]]], ["two around", two(3.6)], ["three far off", three(5.5)], ["one close, and hurt", [[2, 0]], { health: 40 }]])
    assert.equal(whirls(foes, how), undefined, name);
});
test("the gale gloves are kept up in a crowd, and let go when it has thinned out", () => {
  for (const left of [0, 1]) {
    const s = pose(["gale-gloves"], [[2, 0], [-2, 0], [0, 2]]), spinning = () => r.Whirling.has(s.mate) && !r.Whirling.released[s.mate];
    assert.ok(s.until(spinning, 1));
    assert.equal(s.until(() => !spinning(), 2.2), undefined, "it pays for as long as they are there");
    s.leave(left);
    assert.ok(s.until(() => !spinning(), .5), `let go with ${left} left`);
    assert.ok(s.until(() => !r.Whirling.has(s.mate), 6), "and it comes to rest");
  }
});

test("cinder bombs are thrown at a group, out of a backward leap", () => {
  for (const side of [1, -1]) {
    const s = pose(["cinder-bombs"], [[4 * side, 1], [4.4 * side, 0], [4 * side, -1]], { follow: false });
    let back = false;
    assert.ok(s.until(() => { back ||= r.Leaping.has(s.mate) && r.Leaping.kind.of(s.mate) === "back"; return count("bombsThrown", s.mate); }, 5), "thrown");
    assert.ok(back, "out of the leap");
    assert.ok((r.Position.x[s.mate] - r.Position.x[s.crowd[1].e]) * side < -4, "away from them");
  }
});
test("cinder bombs are kept from one alone, and with somebody behind", () => {
  for (const [name, foes] of [["one", [[4, 0]]], ["far off", [[8, 0], [8, 1], [8, -1]]], ["one behind", [[4, 1], [4, -1], [-3.2, 0]]]]) {
    const s = pose(["cinder-bombs"], foes);
    assert.equal(s.until(() => count("bombsThrown", s.mate) || r.Leaping.has(s.mate), 4), undefined, name);
  }
});

test("the pistol takes two steady seconds, turns no faster than a player may, and hits", () => {
  for (const [x, ahead] of [[6, 0], [-6, 0], [0, 7], [4, -5]]) {
    const s = pose(["wheellock"], [[x, ahead]], { follow: false }), { mate } = s;
    let last, from, hit = false;
    const fired = s.until(() => {
      const yaw = r.Drawing.yaw[mate];
      if (r.Drawing.has(mate) && !r.Drawing.released[mate]) {
        if (last === undefined) from = r.now;
        else assert.ok(Math.abs(Math.atan2(Math.sin(yaw - last), Math.cos(yaw - last))) <= Math.PI / 60, "no faster than a player may turn");
        last = yaw;
      }
      return count("shot", mate);
    }, 12);
    assert.ok(fired, `a shot at ${x}, ${ahead}`);
    assert.ok(r.now - from >= 2, "two seconds, like anyone");
    s.until(() => { for (const e of r.flying.rounds) hit ||= r.Round.struck.count[e] > 0; return hit; }, 1);
    assert.ok(hit, `it hits at ${x}, ${ahead}`);
  }
});
test("the pistol stays in its belt with somebody near, and goes back when they arrive", () => {
  const near = pose(["wheellock"], [[2.5, 0]]);
  assert.equal(near.until(() => r.Drawing.has(near.mate), 4), undefined);
  const s = pose(["wheellock"], [[8, 0]]);
  assert.ok(s.until(() => r.Drawing.has(s.mate), 6));
  s.crowd[0].x = 1.4;
  assert.ok(s.until(() => !r.Drawing.has(s.mate), 1), "put away");
  assert.equal(count("shot", s.mate), 0);
});

test("the feather cloak carries it down on somebody it runs at", () => {
  // It takes only some of its chances, so it gets a few. A macaque stays where it is.
  let slams = 0;
  for (const seed of [1, 2, 3, 4, 5, 6]) {
    const s = pose(["feather-cloak"], [[14, 0]], { follow: false, seed, form: 5 });
    slams += Boolean(s.until(() => count("slam", s.mate), 6));
  }
  assert.ok(slams >= 1, `${slams} of 6`);
  const plain = pose([], [[14, 0]], { follow: false });
  assert.equal(plain.until(() => count("slam", plain.mate), 6), undefined, "not without the cloak");
});

test("the grafted point is swung from farther out", () => {
  const swings = (gifts, d) => { const s = pose(gifts, [[d, 0]], { sword: true }); return Boolean(s.until(() => r.swingOf(s.mate) >= 0, 3)); };
  assert.deepEqual([2, 3.3, 5].map(d => swings([], d)), [true, false, false]);
  assert.deepEqual([2, 3.3, 5].map(d => swings(["grafted-point"], d)), [true, true, false]);
});

// Whether it finds a use for each of them in a run at all. How often and how
// well depends on how the fights go, so that is not judged here.
for (const [gift, used] of [["gale-gloves", mate => r.Whirling.has(mate)], ["cinder-bombs", mate => count("bombsThrown", mate)], ["wheellock", mate => count("shot", mate)],
  ["feather-cloak", mate => count("featherBeat", mate) && count("slam", mate)]])
  test(`it uses the ${gift} in a run`, () => {
    assert.ok([1, 2, 3].some(seed => { const { mate, play } = lay(seed, [gift]); return play(95, () => used(mate)); }));
  });

test("without gifts it never reaches for one", () => {
  const { mate, play } = lay(5, []);
  play(95, () => { assert.ok(!r.Whirling.has(mate) && !r.Drawing.has(mate) && !r.BombCast.has(mate)); });
  assert.equal(count("featherBeat", mate), 0);
});

for (const [fixture, wave] of [[undefined, "a pack"], ["chimera", "the Chimera"], ["centipede", "the Centipede"]])
  test(`it gets a fallen partner up in the middle of a fight with ${wave}, whatever it owns`, () => {
    let downs = 0, seconds = 0;
    for (const gifts of [[], everything]) for (const seed of [11, 12, 13]) {
      const { me, mate, tick, play } = lay(seed, gifts, { fixture });
      const fighting = () => (r.living.enemies.count > 1 || r.chimeraLives() || r.living.crawlers.count) && r.isStanding(me) && r.isStanding(mate);
      assert.ok(play(60, fighting) && (play(4), play(30, fighting)), "a fight is under way");
      r.Runner.invincibleUntil[me] = 0;
      r.wound(me, 999, r.Position.at(mate));
      assert.ok(r.Downed.has(me));
      const at = r.now;
      let arrived = false;
      while (r.Downed.has(me) && r.now - at < 45) {
        arrived ||= r.Position.at(mate).distanceTo(r.Position.at(me)) < r.reviveReach;
        const drew = r.Drawing.has(mate);
        tick();
        if (!arrived && !drew) assert.ok(!r.Drawing.has(mate), "no pistol on the way there");
      }
      assert.ok(!r.Downed.has(me) && r.healthOf(me) > 0, `up again (${fixture ?? "pack"}, seed ${seed}, ${gifts.length} gifts)`);
      downs++; seconds += r.now - at;
    }
    assert.ok(seconds / downs < 20, `${(seconds / downs).toFixed(1)} s on average`);
  });
