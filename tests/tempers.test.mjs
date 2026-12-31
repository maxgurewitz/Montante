import assert from "node:assert/strict";
import { after, before, mock, test } from "node:test";
import { Quaternion, Texture, TextureLoader, Vector3 } from "three";
import { brawler, openRules } from "./rules.support.mjs";

let r, listen, bodyOf, isPosed, wolfFolk, hyenaFolk, howlSamples, howlTakes;
before(async () => {
  mock.method(TextureLoader.prototype, "load", () => new Texture());
  r = await openRules();
  ({ listen } = await r.load("/src/rules/effects.ts"));
  ({ bodyOf, isPosed } = await r.load("/src/rules/bodies.ts"));
  ({ wolfFolk, hyenaFolk } = await r.load("/src/beastfolk.ts"));
  ({ howlSamples, howlTakes } = await r.load("/src/creatureCalls.ts"));
});
after(async () => { listen(undefined); mock.restoreAll(); await r?.close(); });

// A fight against a plain brawler who cannot die.
function fight({ seed = 1, seconds = 40, wits, fixture = "tempers", count = 4 }, each = () => {}) {
  const game = new r.Game().enter(), seen = [];
  r.setInputs([r.idle()]);
  r.layRun({ seed, players: 1, fixture, study: { foeCount: count, ...wits !== undefined && { wits } } });
  listen((name, args) => { if (name === "enemyActs") seen.push(args[1]); });
  r.advance([{ ...r.idle(), acts: [{ k: "begin" }] }]);
  const bot = brawler(r, 0, { seed, dodge: .01 }), f = r.fighterAt(0);
  for (let i = 0; i < 60 * seconds; i++) { r.Health.left[f] = 100; r.advance([bot()]); each(i); }
  return { game, seen };
}

test("wolves and hyenas come, and show what they are like", () => {
  const seen = new Set(), forms = new Set();
  for (const seed of [1, 2, 3]) for (const act of fight({ seed }, () => { for (const e of r.living.enemies) forms.add(r.Enemy.form[e]); }).seen) seen.add(act);
  assert.deepEqual([...forms].sort(), [wolfFolk, hyenaFolk].sort());
  for (const act of ["howl", "glare", "feint", "cackle", "bolt", "shy", "cringe"]) assert.ok(seen.has(act), `nobody did ${act}`);
});

test("without the switch nobody has a temper", () => {
  assert.equal(fight({ wits: false }).seen.length, 0);
  assert.equal(fight({ fixture: "answers" }).seen.length, 0);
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
      if (was) worst = Math.max(worst, look.angleTo(was.look));
      last.set(e, { look, serial: r.serial(e) });
    }
  });
  // A hyena that spins round to run is quick, but the Minotaur is quicker.
  assert.ok(worst < .38, `a head turned ${worst} in one tick`);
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
