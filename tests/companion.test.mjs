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

test("the gale gloves are spun in a crowd, kept up, and let go when it has thinned out", () => {
  let spins = 0, seconds = 0, crowd = 0, crowds = 0;
  const bossOut = () => r.chimeraLives() || r.cyclopsLives() || r.grizzlyLives() || r.living.crawlers.count > 0;
  for (const seed of [1, 2, 3, 4]) {
    const { mate, play } = lay(seed, ["gale-gloves"]);
    let was = false;
    play(95, () => {
      const is = r.Whirling.has(mate);
      if (is && !was) {
        spins++;
        // A boss is worth a spin without anybody else.
        if (!bossOut()) crowds++, crowd += [...r.living.enemies].filter(e => r.Position.at(e).distanceTo(r.Position.at(mate)) < 4.5).length;
      }
      if (is) seconds += 1 / 60;
      was = is;
    });
  }
  assert.ok(spins >= 4, spins + " spins");
  assert.ok(crowds && crowd / crowds >= 2, "there are enemies around when it starts");
  assert.ok(seconds / spins > .9 && seconds / spins < 7, "about as long as it pays: " + seconds / spins);
});

test("cinder bombs are thrown at groups, out of a backward leap", () => {
  let throws = 0, near = 0;
  for (const seed of [1, 2, 3, 4]) {
    const { mate, play } = lay(seed, ["cinder-bombs"]);
    let before = 0;
    play(95, () => {
      if (count("bombsThrown", mate) === before) return;
      before++; throws++;
      assert.equal(r.Leaping.kind.of(mate), "back");
      near += [...r.living.enemies].filter(e => r.Position.at(e).distanceTo(r.Position.at(mate)) < 8).length >= 2;
    });
  }
  assert.ok(throws >= 5, throws + " throws");
  assert.ok(near / throws > .6, `mostly at more than one enemy: ${near} of ${throws}`);
});

test("the pistol is drawn with time to spare, held as steadily as a thumb can, and mostly hits", () => {
  let shots = 0, hits = 0;
  for (const seed of [1, 2, 3, 4]) {
    const { mate, play } = lay(seed, ["wheellock"]);
    let before = 0, last, from = 0, struck = true;
    play(95, () => {
      const drawing = r.Drawing.has(mate), yaw = r.Drawing.yaw[mate];
      if (drawing && !r.Drawing.released[mate]) {
        if (last !== undefined) assert.ok(Math.abs(Math.atan2(Math.sin(yaw - last), Math.cos(yaw - last))) <= Math.PI / 60, "no faster than a player may turn");
        else from = r.now;
        last = yaw;
      } else last = undefined;
      if (count("shot", mate) > before) {
        before++; shots++; struck = false;
        assert.ok(r.now - from >= 2, "two seconds, like anyone");
      }
      if (!struck) for (const e of r.flying.rounds) if (r.Round.struck.count[e]) { struck = true; hits++; }
    });
  }
  assert.ok(shots >= 8, shots + " shots");
  assert.ok(hits / shots > .55, `${hits} of ${shots} hit`);
});

test("the feather cloak carries it down on enemies and away from them", () => {
  let slams = 0, beats = 0, glide = 0;
  for (const seed of [1, 2, 3, 4]) {
    const { mate, play } = lay(seed, ["feather-cloak"]);
    play(95, () => { if (r.Leaping.has(mate) && r.Leaping.arc.glideSeconds[mate] > 0) glide++; });
    slams += count("slam", mate);
    beats += count("featherBeat", mate);
  }
  assert.ok(slams >= 4, slams + " slams");
  assert.ok(beats >= 3, beats + " leaps in the air");
  assert.ok(glide > 10, `it hangs on the wind: ${glide} ticks`);
});

test("the grafted point is swung from farther out", () => {
  // The share of cuts that begin beyond the reach of a plain blade.
  const far = gifts => {
    let beyond = 0, n = 0;
    for (const seed of [1, 2, 3, 4]) {
      const { mate, play } = lay(seed, gifts);
      let was = false;
      play(70, () => {
        const is = r.swingOf(mate) >= 0;
        if (is && !was && inFight()) { beyond += Math.min(...[...r.living.enemies].map(e => r.Position.at(e).distanceTo(r.Position.at(mate)))) > 3; n++; }
        was = is;
      });
    }
    return beyond / n;
  };
  const long = far(["grafted-point"]), plain = far([]);
  assert.ok(long > plain + .2, `${long.toFixed(2)}, against ${plain.toFixed(2)}`);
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
