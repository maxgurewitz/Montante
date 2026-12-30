import assert from "node:assert/strict";
import test, { after } from "node:test";
import { answerPlayer } from "./answers.support.mjs";
import { openRules } from "./rules.support.mjs";

const r = await openRules();
after(() => r.close());
const play = await answerPlayer(r), wide = options => play({ straight: false, ...options });
// Most of these leave out the two straight strikes, which have checks of their
// own below.
const names = passes => passes.map(p => p.attack);
const aside = k => [0, 1.3, 1.3, 0][k % 4];
const answers = {
  across: { heading: aside },
  far: { distance: () => 3.9 },
  yielding: { heading: () => 0, walk: k => k ? -1 : 0 },
};
// Who is tall and who is small.
const tall = 0, small = 4;
const forms = { across: ["highCross", "lowCross"], far: ["risingDrive", "fallingDrive"], yielding: ["highYield", "lowYield"] };

test("a strike answers the moment, and the usual cuts follow when nothing asks for more", () => {
  assert.deepEqual(names(wide().passes), Array(6).fill("falling"), "someone in reach in front");
  assert.deepEqual(names(wide({ distance: () => 0 }).passes), Array(6).fill("falling"), "nobody there");
  assert.deepEqual(names(wide(answers.across).passes), ["falling", "highCross", "falling", "highCross", "falling", "highCross"]);
  assert.deepEqual(names(wide({ distance: k => k === 2 ? 3.9 : 2.2 }).passes), ["falling", "falling", "risingDrive", "falling", "falling", "falling"]);
  assert.equal(wide({ heading: k => k === 1 ? Math.PI : 0, distance: () => 3.9, strikes: 2 }).passes[1].attack, "spinning", "someone behind");
});

for (const [name, options] of Object.entries(answers)) test(`${name}: the height of the target decides between the two strikes, every time`, () => {
  for (const [form, i] of [[tall, 0], [small, 1]]) for (const lead of [0, 1]) {
    const own = names(wide({ ...options, form, lead, strikes: 9 }).passes).filter(a => ![ "falling", "rising", "spinning" ].includes(a));
    assert.ok(own.length >= 4);
    assert.deepEqual([...new Set(own)], [forms[name][i]]);
  }
});

test("other scenes keep their own cuts", () => {
  for (const fixture of ["monkey", "normal"]) for (const options of Object.values(answers))
    for (const a of names(wide({ ...options, fixture, strikes: 4 }).passes)) assert.ok(["falling", "rising", "spinning"].includes(a), a);
});

const rhythms = { "in rhythm": {}, "pressed early": { press: () => .3 }, "pressed late": { press: () => .9 }, "from the other guard": { lead: 1 },
  "one after another": { strikes: 7, heading: k => [0, 1.3, 1.3, 1.3, 0, 0, -1.3][k], distance: k => k === 2 || k === 5 ? 3.9 : 2.2, walk: k => k === 3 ? -1 : 0 } };
for (const [name, options] of Object.entries(answers)) for (const [rhythm, timing] of Object.entries(rhythms)) for (const form of [tall, small])
  test(`${name}, ${rhythm}, ${form === tall ? "tall" : "small"}: the blade moves smoothly and clears the body`, () => {
    const { passes, ticks } = wide({ ...options, ...timing, form });
    let last;
    for (const t of ticks) {
      const where = `${passes[t.pass]?.attack} at ${t.phase.toFixed(2)}`;
      if (t.swinging) {
        assert.ok(t.trunk > .22 && t.head > .15, `${where}: body ${t.trunk.toFixed(2)} head ${t.head.toFixed(2)}`);
        assert.ok(Math.min(...t.arms) > .08, `${where}: arms ${t.arms.map(v => v.toFixed(2))}`);
        assert.ok(Math.max(...t.off) < .02, `${where}: a hand leaves the grip`);
      }
      if (last) assert.ok(last.axis.angleTo(t.axis) * 60 < 27, `${where}: the blade jumps at ${(last.axis.angleTo(t.axis) * 60).toFixed(1)} rad/s`);
      last = t;
    }
  });

// How fast the edge comes through the front, how far it reaches there, how
// long the strike takes.
function measure({ passes, ticks }, k) {
  const own = ticks.filter(t => t.swinging && t.pass === k), speed = [];
  for (let i = 1; i < own.length; i++) if (own[i].phase > .45 && own[i].phase < .62) speed.push(own[i].tip.distanceTo(own[i - 1].tip) * 60);
  const reach = Math.max(...own.filter(t => t.phase > .42 && t.phase < .78).map(t => Math.hypot(t.tip.x, t.tip.z)));
  return { attack: passes[k].attack, ticks: own.length, reach, speed: speed.reduce((a, b) => a + b, 0) / speed.length };
}
test("an answer is as fast, as long and as quick as the cut it stands in for", () => {
  for (const form of [tall, small]) for (const [name, options] of Object.entries(answers)) {
    const own = wide({ ...options, form }), usual = wide({ ...options, form, answers: false });
    own.passes.forEach((_, k) => {
      const a = measure(own, k), b = measure(usual, k);
      if (!forms[name].includes(a.attack)) return;
      assert.ok(a.speed > .93 * b.speed, `${a.attack} comes at ${a.speed.toFixed(0)} m/s, ${b.attack} at ${b.speed.toFixed(0)}`);
      assert.ok(a.reach > b.reach - .1, `${a.attack} reaches ${a.reach.toFixed(2)} m, ${b.attack} ${b.reach.toFixed(2)}`);
      assert.ok(Math.abs(a.ticks - b.ticks) <= 2, `${a.attack} takes ${a.ticks} ticks, ${b.attack} ${b.ticks}`);
    });
  }
});

test("a driving step reaches a foe that the usual cut misses, on planted boots", () => {
  const options = { strikes: 1, distance: () => 4.2, hold: false };
  const own = wide(options), usual = wide({ ...options, answers: false });
  assert.ok(own.ticks.some(t => t.struck), "the step brings the edge to him");
  assert.ok(!usual.ticks.some(t => t.struck), "he is out of reach otherwise");
  const gone = own.ticks.at(-1).at.distanceTo(own.ticks[0].at);
  assert.ok(gone > 1 && gone < 1.7, `the step goes ${gone.toFixed(2)} m`);
  let last;
  for (const t of own.ticks) {
    // Every cut lets the boots settle once it is over.
    if (last && t.phase < .9 && t.swinging) for (const i of [0, 1]) if (t.feet[i].y < .034 && last.feet[i].y < .034)
      assert.ok(Math.hypot(t.feet[i].x - last.feet[i].x, t.feet[i].z - last.feet[i].z) < .02, `boot ${i} slides at ${t.phase.toFixed(2)}`);
    last = t;
  }
});

// ---- The two that go in a straight line
const alone = { far: { form: tall, distance: () => 3.9 }, low: { form: small, distance: () => 2.2 } };
test("someone alone just out of reach gets a stab, someone no taller in reach a cut from overhead", () => {
  for (const lead of [0, 1]) {
    assert.deepEqual(names(play({ ...alone.far, lead }).passes), Array(6).fill("stab"));
    assert.deepEqual(names(play({ ...alone.far, form: small, lead }).passes), Array(6).fill("stab"));
    for (const form of [2, small]) assert.deepEqual(names(play({ ...alone.low, form, lead }).passes), Array(6).fill("overhead"));
    assert.deepEqual(names(play({ lead }).passes), Array(6).fill("falling"));
  }
  assert.deepEqual(names(play({ form: small, strikes: 6, distance: k => k % 2 ? 3.9 : 2.2 }).passes), ["overhead", "stab", "overhead", "stab", "overhead", "stab"]);
});
test("with others beside the target, or off to one side, a wide cut answers", () => {
  const crowd = [[1.4, 0]];
  assert.deepEqual(names(play({ ...alone.far, crowd, strikes: 3 }).passes), Array(3).fill("risingDrive"));
  assert.deepEqual(names(play({ ...alone.low, crowd, strikes: 3 }).passes), Array(3).fill("falling"));
  assert.equal(play({ ...alone.low, heading: k => k ? .8 : 0, strikes: 2 }).passes[1].attack, "rising");
});
const straightRhythms = { "in rhythm": {}, "pressed early": { press: () => .3 }, "pressed late": { press: () => .9 }, "from the other guard": { lead: 1 },
  "from far off": { distance: () => 4.7 }, "after other strikes": { strikes: 7, heading: k => [0, 1.3, 1.3, 1.3, 0, 0, -1.3][k], distance: k => k % 3 === 1 ? 3.9 : 2.2 } };
for (const [name, options] of Object.entries(alone)) for (const [rhythm, timing] of Object.entries(straightRhythms))
  test(`${name}, alone, ${rhythm}: the blade moves smoothly, clears the body, and the boots hold their ground`, () => {
    const { passes, ticks } = play({ ...options, ...timing });
    let last;
    for (const t of ticks) {
      const where = `${passes[t.pass]?.attack} at ${t.phase.toFixed(2)}`;
      if (t.swinging) {
        assert.ok(t.trunk > .22 && t.head > .15, `${where}: body ${t.trunk.toFixed(2)} head ${t.head.toFixed(2)}`);
        assert.ok(Math.min(...t.arms) > .08, `${where}: arms ${t.arms.map(v => v.toFixed(2))}`);
        assert.ok(Math.max(...t.off) < .02, `${where}: a hand leaves the grip`);
        if (last && ["stab", "overhead"].includes(passes[t.pass].attack) && t.pass === last.pass && t.phase < .9) for (const i of [0, 1])
          if (t.feet[i].y < .034 && last.feet[i].y < .034)
            assert.ok(Math.hypot(t.feet[i].x - last.feet[i].x, t.feet[i].z - last.feet[i].z) < .02, `${where}: boot ${i} slides`);
      }
      if (last) assert.ok(last.axis.angleTo(t.axis) * 60 < 27, `${where}: the blade jumps at ${(last.axis.angleTo(t.axis) * 60).toFixed(1)} rad/s`);
      last = t;
    }
  });
test("a lunge brings the point to a foe that the usual cut misses, and keeps the rear boot down until then", () => {
  // The usual cut finds a big foe up to 4.6 m off, and a small one not at all.
  for (const form of [0, 4]) for (const d of [3.6, 4.2, 4.6, 4.8]) {
    const own = play({ form, strikes: 1, distance: () => d, still: true }), usual = play({ form, strikes: 1, distance: () => d, still: true, answers: false });
    const hit = own.ticks.find(t => t.struck);
    assert.ok(hit && hit.phase >= .39 && hit.phase < .72, `${d} m: ${hit?.phase}`);
    if (form === 4 || d > 4.6) assert.ok(!usual.ticks.some(t => t.struck), `${d} m is out of reach otherwise`);
    // The front boot is ahead, the rear one behind, and both are down.
    const full = own.ticks.find(t => t.phase > .57), [rear, front] = full.feet.map(p => p.z - full.at.z);
    assert.ok(rear - front > .65, `a stance ${(rear - front).toFixed(2)} m long`);
    // Its boot peels up at the heel, no higher.
    assert.ok(full.feet[1].y < .04 && full.feet[0].y < .12, full.feet.map(p => p.y.toFixed(2)).join());
  }
});
test("the overhead cut comes straight down in front of him", () => {
  const { ticks } = play({ ...alone.low, strikes: 1 }), down = ticks.filter(t => t.swinging && t.phase > .42 && t.phase < .64);
  for (const t of down) assert.ok(Math.abs(t.tip.x) < .4, `${t.tip.x.toFixed(2)} m aside at ${t.phase.toFixed(2)}`);
  assert.ok(down[0].tip.y > 3.5 && down.at(-1).tip.y < .7, `${down[0].tip.y} to ${down.at(-1).tip.y}`);
});

// ---- Bosses. None of them has rules of its own.
const { fixtureOf, fixtures } = await r.load("/src/rules/fixtures.ts");
const { readMoment, bossAimPoint } = await r.load("/src/rules/situation.ts");
const bossesOut = () => r.chimeraLives() || r.cyclopsLives() || r.grizzlyLives() || r.living.crawlers.count > 0;
function meet(fixture, watch, seconds = 40) {
  const game = new r.Game().enter();
  r.setInputs([r.idle()]);
  r.layRun({ seed: 3, players: 1, fixture });
  r.advance([{ ...r.idle(), acts: [{ k: "begin" }] }]);
  const f = r.fighterAt(0);
  for (let t = 0; t < seconds * 60; t++) {
    game.enter();
    r.Health.left[f] = r.Health.most[f];
    const at = r.Position.at(f), p = bossesOut() ? bossAimPoint(at, 60, () => true) : undefined, input = r.idle();
    if (p) {
      const x = p.x - at.x, z = p.z - at.z, l = Math.hypot(x, z) || 1, aim = Math.atan2(-x, -z);
      // Close in, then walk round it.
      const s = l > 2.2 ? 1 : 0, c = l < 4 ? .6 : 0;
      input.x = (s * x - c * z) / l * .8; input.z = (s * z + c * x) / l * .8;
      watch(f, aim, l);
      if (l < 4.6 && t % 20 === 0) input.acts = [{ k: "strike", heading: aim }];
    }
    r.advance([input]);
  }
}
for (const fixture of ["chimera", "centipede", "cyclops", "grizzly"]) test(`${fixture}: its openings and its sides call for strikes of their own`, () => {
  const seen = new Set(), struck = new Set();
  let last;
  meet(fixture, (f, aim) => {
    const facing = r.Facing.yaw[f];
    seen.add(readMoment(f, facing, aim).situation);
    assert.deepEqual(readMoment(f, facing, aim), readMoment(f, facing, aim), "the same moment reads the same");
    const attack = r.Wheeling.has(f) ? r.Wheeling.pass[f] + r.Wheeling.attack.of(f) : undefined;
    if (attack && attack !== last) struck.add(r.Wheeling.attack.of(f));
    last = attack;
  });
  assert.ok(seen.has("open") && seen.has("beside") && seen.size >= 5, [...seen].join());
  assert.ok(struck.size >= 3, [...struck].join());
});
test("the run itself keeps the old cuts, bosses included", () => {
  assert.ok(!fixtureOf(undefined).answers && !fixtureOf("co-op").answers);
});
test("only their own fixture has the straight strikes", () => {
  assert.deepEqual(fixtures.filter(f => f.straight).map(f => f.id), ["answers"]);
});

test("a stab keeps its point on the line, and lands from either guard on foes of every size", () => {
  for (const lead of [0, 1]) for (const form of [0, 1, 2, 3, 4, 5]) for (const d of [3.6, 4.2, 4.8]) {
    const { ticks, passes } = play({ lead, form, strikes: 1, distance: () => d, still: true });
    assert.equal(passes[0].attack, "stab");
    assert(ticks.some(t => t.struck), `guard ${lead}, form ${form}, ${d} m: no hit`);
    for (const t of ticks) if (t.swinging && t.phase > .39 && t.phase < .72) assert(Math.abs(t.tip.x) < .25, `guard ${lead} at ${t.phase.toFixed(2)}: ${t.tip.x.toFixed(2)} m off the line`);
  }
});
