// The dog that comes with the collar.
import assert from "node:assert/strict";
import { after, before, test } from "node:test";
import { openRules } from "./rules.support.mjs";

let r, houndStats, biteLanded, layGifts;
const heard = [];
before(async () => { r = await openRules(); ({ houndStats, biteLanded } = await r.load("/src/rules/hounds.ts")); ({ layGifts } = await r.load("/src/keeperVisit.ts")); });
after(() => r.close());
function lay(plan) {
  const game = new r.Game().enter();
  heard.length = 0;
  r.setInputs([r.idle()]);
  r.layRun({ players: 1, seed: 5, gifts: ["dog-collar"], ...plan });
  r.listen((name, args) => heard.push([name, r.now, ...args]));
  r.advance([{ ...r.idle(), acts: [{ k: "begin" }] }]);
  return game;
}
const tick = (seconds, each = () => {}) => { for (let i = 0; i < seconds * 60; i++) { r.advance([r.idle()]); each(); } };
const near = f => Math.hypot(r.Hound.at.x[f] - r.Position.x[f], r.Hound.at.z[f] - r.Position.z[f]);

test("the dog runs in, sits by its fighter and finds them again after they were carried off", () => {
  lay({ fixture: "answers", study: { alone: true } });
  const f = r.fighterAt(0);
  assert.ok(near(f) > 8);
  tick(4);
  assert.ok(near(f) < 2.6 && near(f) > .7);
  assert.ok(r.Hound.velocity.at(f).length() < .05);
  r.Position.x[f] += 60;
  tick(4);
  assert.ok(near(f) < 2.6);
});

test("each bite takes one hit from one enemy, and five seconds pass before the next", () => {
  for (const seed of [5, 6, 7]) {
    lay({ seed, fixture: "answers", study: { alone: true } });
    const f = r.fighterAt(0), { x, z } = r.Position.at(f);
    const e = r.addEnemy(0, x + 3, z - 2), other = r.addEnemy(0, x - 3, z - 2);
    for (const each of [e, other]) r.Health.left[each] = 50;
    let left = 100, landed = false, proud = 0;
    tick(24, () => {
      r.Health.left[f] = 100;
      // Its tail goes by this: once for each bite, and never for a miss.
      if (biteLanded(f) && !landed) proud++;
      landed = biteLanded(f);
      const now = r.Health.left[e] + r.Health.left[other];
      assert.ok(left - now === 0 || left - now === houndStats.damage);
      left = now;
    });
    const bites = heard.filter(([name]) => name === "houndBites").map(([, at]) => at);
    assert.equal(100 - left, bites.length);
    assert.equal(proud, bites.length);
    assert.ok(bites.length >= 3, `it only bit ${bites.length} times`);
    for (let i = 1; i < bites.length; i++) assert.ok(bites[i] - bites[i - 1] >= 5 - 1e-9);
  }
});

test("nobody stops for a bite, whatever they are doing", async () => {
  const { bestiary } = await r.load("/src/bestiary.ts");
  let during = 0;
  // The later ones are the same animals redrawn, and slow to pose. One of them will do.
  for (const form of [...bestiary.keys()].slice(0, 9)) {
    lay({ fixture: "answers", study: { alone: true } });
    const f = r.fighterAt(0), { x, z } = r.Position.at(f), e = r.addEnemy(form, x + 2.5, z - 2.5);
    let before, bites = 0;
    for (let i = 0; i < 12 * 60 && bites < 5; i++) tick(1 / 60, () => {
      r.Health.left[f] = 100; r.Health.left[e] = 50;
      // It bites far more often than it could.
      r.Hound.readyAt[f] = Math.min(r.Hound.readyAt[f], r.now + .3);
      if (heard.some(([name]) => name === "houndBites")) {
        bites++;
        assert.ok(!r.Reeling.has(e), `form ${form} reels`);
        // An attack that was not about to end anyway goes on.
        if (before?.cycle < .8) { during++; assert.ok(r.Attacking.has(e) && r.Attacking.cycle[e] >= before.cycle, `form ${form} drops its attack`); }
      }
      heard.length = 0;
      before = r.Attacking.has(e) ? { cycle: r.Attacking.cycle[e] } : undefined;
    });
    assert.ok(bites >= 3, `form ${form}: ${bites} bites`);
  }
  assert.ok(during >= 5, `${during} bites in the middle of an attack`);
});

test("no boss staggers, flinches or breaks off for a bite", () => {
  const stopped = {
    chimera: () => r.Mind.stagger[r.chimera] > 0 || r.Mind.landingStagger[r.chimera] > 0,
    centipede: () => r.living.crawlers.list().some(e => r.Crawler.flinch[e] > .2),
    grizzly: () => r.GrizzlyMind.state.of(r.grizzly) === "reel",
  };
  for (const [fixture, halted] of Object.entries(stopped)) {
    lay({ fixture });
    const f = r.fighterAt(0);
    let bites = 0, bodies = 0;
    for (let i = 0; i < 40 * 60 && bites < 5; i++) tick(1 / 60, () => {
      if (r.Health.has(f)) r.Health.left[f] = 100;
      r.Hound.readyAt[f] = Math.min(r.Hound.readyAt[f], r.now + 1.5);
      // A centipede that is cut in two does draw back for a moment.
      const whole = r.living.crawlers.count === bodies;
      bodies = r.living.crawlers.count;
      if (heard.some(([name]) => name === "houndBites")) { bites++; assert.ok(!whole || !halted(), fixture); }
      heard.length = 0;
    });
    assert.ok(bites >= 2, `${fixture}: ${bites} bites`);
  }
});

test("a bite can kill, and the kill is its fighter's", () => {
  lay({ fixture: "answers", study: { alone: true } });
  const f = r.fighterAt(0), { x, z } = r.Position.at(f);
  r.addEnemy(4, x + 3, z - 2);
  tick(8, () => { r.Health.left[f] = 100; });
  assert.equal(r.living.enemies.count, 0);
  assert.equal(r.Run.kills[r.arena], 1);
  assert.equal(heard.find(([name]) => name === "enemyKilled")[4], f);
  // It is told as a bite, which the flash of the sword leaves alone.
  assert.equal(heard.find(([name]) => name === "enemyKilled")[6].source, "bite");
});

test("it goes for vultures first, then jackals, then monkeys, and only then for whoever is closest", async () => {
  const { vultureForm, jackalForm, apeFolk } = await r.load("/src/bestiary.ts"), order = [vultureForm, jackalForm, apeFolk, 0];
  // The more pressing they are, the farther off they stand, and the later they come.
  for (let from = 0; from < order.length; from++) {
    lay({ fixture: "answers", study: { alone: true } });
    const f = r.fighterAt(0);
    tick(3);
    const { x, z } = r.Position.at(f), pack = order.slice(from).map((form, i, { length }) => ({ form, z: z - 2.5 - 2.4 * (length - 1 - i) })).reverse();
    for (const each of pack) each.e = r.addEnemy(each.form, x + 1, each.z);
    tick(.1);
    assert.equal(r.Hound.state.of(f), "hunt");
    assert.equal(r.Enemy.form[r.Hound.prey[f]], order[from]);
    const goal = pack.at(-1).e;
    for (const { e } of pack) r.Health.left[e] = 100;
    tick(6, () => { r.Health.left[f] = 100; });
    assert.ok(r.Health.left[goal] < 100, `form ${order[from]} was never bitten`);
    for (const { e } of pack) if (e !== goal) assert.equal(r.Health.left[e], 100);
  }
});

test("with nobody left who strikes from afar, it goes for whoever is hurt before whoever is closer", async () => {
  const { apeFolk } = await r.load("/src/bestiary.ts");
  for (const archer of [false, true]) {
    lay({ fixture: "answers", study: { alone: true } });
    const f = r.fighterAt(0);
    tick(3);
    const { x, z } = r.Position.at(f), near = r.addEnemy(0, x + 1, z - 2.5), hurt = r.addEnemy(0, x + 1, z - 6);
    const far = archer && r.addEnemy(apeFolk, x + 1, z - 8);
    tick(.05);
    assert.equal(r.Hound.prey[f], archer ? far : near);
    r.Health.left[hurt] = r.Health.most[hurt] - 1;
    tick(.05);
    assert.equal(r.Hound.prey[f], archer ? far : hurt);
  }
});

test("it runs out to an archer, but leaves others who are that far away alone", async () => {
  const { jackalForm } = await r.load("/src/bestiary.ts");
  for (const [form, goes] of [[jackalForm, true], [0, false]]) {
    lay({ fixture: "answers", study: { alone: true } });
    const f = r.fighterAt(0);
    tick(3);
    r.addEnemy(form, r.Position.x[f] + 1, r.Position.z[f] - 12);
    tick(.1);
    assert.equal(r.Hound.state.of(f) === "hunt", goes);
  }
});

// The run opens with the collar alone on the keeper's cloth.
function layCollar(plan) {
  lay(plan);
  layGifts(r.Lift, r.liftOf(r.fighterAt(0)), ["dog-collar"]);
}
test("it is petted in front of the keeper too, and leaves the waiting pack alone", () => {
  layCollar({});
  const f = r.fighterAt(0), lift = r.liftOf(f);
  for (let i = 0; i < 1200 && !(r.Lift.has(lift) && r.Lift.age[lift] >= 6.9 && r.Hound.has(f)); i++) r.advance([r.idle()]);
  const pack = [...r.living.enemies], whole = pack.map(e => r.Health.left[e]);
  let petted = 0;
  r.Hound.idle[f] = 0;
  tick(2.5, () => { petted += r.Hound.state.of(f) === "pet" && r.Hound.waited[f] > 0 ? 1 / 60 : 0; assert.notEqual(r.Hound.state.of(f), "hunt"); });
  assert.ok(petted > 1.5, `${petted}`);
  assert.equal(r.Hound.state.of(f), "pet");
  assert.deepEqual(pack.map(e => r.Health.left[e]), whole);
});

test("before a cloth full of gifts the petting waits a second", () => {
  lay({});
  const f = r.fighterAt(0), lift = r.liftOf(f);
  tick(9.5);
  assert.equal(r.Lift.offers.count[lift], 3);
  r.Hound.idle[f] = 0;
  tick(.95, () => assert.equal(r.Hound.state.of(f), "heel"));
  tick(.1);
  assert.equal(r.Hound.state.of(f), "pet");
});

test("it bites every boss once they have made their entrance", () => {
  for (const fixture of ["chimera", "centipede", "cyclops"]) {
    lay({ fixture });
    const f = r.fighterAt(0), health = () => ({ chimera: r.chimeraHealth, centipede: r.centipedeHealth, cyclops: r.cyclopsHealth })[fixture](), whole = health();
    tick(40, () => {
      if (r.Health.has(f)) r.Health.left[f] = 100;
      if (heard.some(([name]) => name === "houndBites")) return;
      assert.equal(health(), whole);
    });
    const bites = heard.filter(([name]) => name === "houndBites").length;
    assert.ok(bites >= 2 && bites <= 8, `${fixture}: ${bites} bites`);
    assert.ok(health() < whole);
  }
});

const take = { k: "take", gift: "dog-collar" };
const act = (...acts) => r.advance([{ ...r.idle(), acts }]);
function reachForCollar() {
  layCollar({ gifts: undefined });
  const f = r.fighterAt(0), lift = r.liftOf(f);
  assert.ok(r.Lift.has(lift) && !r.Hound.has(f));
  assert.deepEqual([r.Lift.offers.count[lift], r.Lift.offers.gift.of(lift * r.Lift.offers.room)], [1, "dog-collar"]);
  for (let i = 0; i < 30 * 60 && !r.GiftWalk.has(f); i++) act(take);
  for (let i = 0; i < 10 * 60 && !r.Hound.has(f); i++) act();
  assert.equal(r.Hound.state.of(f), "come");
  assert.ok(near(f) > 8 && !r.owns(f, "dog-collar"));
  return { f, lift };
}

test("when the collar is taken the dog comes, sits and has it put on", () => {
  const { f, lift } = reachForCollar();
  let seated = 0, claimed = 0;
  for (let i = 0; i < 12 * 60 && r.GiftWalk.has(f); i++) {
    act();
    if (r.Hound.waited[f] > .4) seated ||= r.now;
    if (r.owns(f, "dog-collar")) claimed ||= r.now;
  }
  // Nobody fastens a collar on a dog that isn't there yet.
  assert.ok(seated && claimed > seated + 1);
  assert.ok(near(f) > .8 && near(f) < 1.4);
  assert.ok(Math.abs(Math.atan2(r.Hound.at.x[f] - r.Position.x[f], r.Hound.at.z[f] - r.Position.z[f]) - Math.atan2(-Math.sin(r.Facing.yaw[f]), -Math.cos(r.Facing.yaw[f]))) < .25);
  assert.equal(r.Hound.state.of(f), "heel");
  tick(12);
  assert.ok(!r.Lift.has(lift));
  assert.equal(r.Wave.number[r.arena], 1);
  assert.ok(r.living.enemies.count > 0);
});

test("the dog runs off again if its fighter turns away with the collar, and comes back for it", () => {
  const { f } = reachForCollar();
  tick(1.5);
  r.cancelPickup(f);
  tick(.1);
  assert.equal(r.Hound.state.of(f), "leave");
  tick(6);
  assert.ok(!r.Hound.has(f) && !r.owns(f, "dog-collar"));
  act(take);
  tick(14);
  assert.ok(r.owns(f, "dog-collar") && r.Hound.has(f));
});

test("it turns no faster than its feet can carry it round, and only runs where its nose points", () => {
  lay({ fixture: "answers", study: { alone: true } });
  const f = r.fighterAt(0), turnTo = (a, b) => Math.atan2(Math.sin(b - a), Math.cos(b - a));
  tick(4);
  // Its fighter goes round behind it.
  const yaw = r.Hound.yaw[f];
  r.Position.x[f] = r.Hound.at.x[f] + 6 * Math.sin(yaw);
  r.Position.z[f] = r.Hound.at.z[f] + 6 * Math.cos(yaw);
  let before = yaw, turned = 0;
  tick(3, () => {
    const now = r.Hound.yaw[f], step = turnTo(before, now), { x, y } = r.Hound.velocity.at(f), speed = Math.hypot(x, y);
    assert.ok(Math.abs(step) * 60 <= 8.01);
    turned += Math.abs(step);
    if (speed > 1) assert.ok(Math.cos(turnTo(now, Math.atan2(-x, -y))) > .7);
    before = now;
  });
  assert.ok(turned > 2.4 && near(f) < 2.6);
});

test("a fighter who stands about between waves pets the dog, and leaves off as soon as they want to", () => {
  lay({ fixture: "answers", study: { alone: true } });
  const f = r.fighterAt(0), state = () => r.Hound.state.of(f), turnTo = (a, b) => Math.atan2(Math.sin(b - a), Math.cos(b - a));
  tick(4);
  assert.equal(state(), "pet");
  assert.ok(r.Hound.waited[f] > 1 && near(f) > 1.1 && near(f) < 1.6);
  // They look at each other.
  const toDog = Math.atan2(-(r.Hound.at.x[f] - r.Position.x[f]), -(r.Hound.at.z[f] - r.Position.z[f]));
  assert.ok(Math.abs(turnTo(r.Facing.yaw[f], toDog)) < .25 && Math.abs(turnTo(r.Hound.yaw[f], toDog + Math.PI)) < .25);

  // Nothing holds them there. They set off as fast as anybody without a dog.
  const off = () => {
    const from = r.Position.at(f).clone();
    for (let i = 0; i < 20; i++) { r.advance([{ ...r.idle(), x: 1 }]); if (r.Hound.has(f)) assert.notEqual(state(), "pet"); }
    return r.Position.at(f).distanceTo(from);
  };
  const gone = off();
  tick(4);
  assert.equal(state(), "pet");
  lay({ fixture: "answers", study: { alone: true }, gifts: [] });
  tick(4);
  const free = off();
  assert.ok(gone > .9 * free, `${gone} ${free}`);
  lay({ fixture: "answers", study: { alone: true } });
  tick(4);
  assert.equal(state(), "pet");

  // Somebody comes into the picture, and there is no more of it while they live.
  const at = r.Position.at(f), e = r.addEnemy(0, at.x + 2, at.z - 2);
  r.Health.left[e] = 1e6;
  tick(1.5, () => { r.Health.left[f] = 100; assert.notEqual(state(), "pet"); });
});
