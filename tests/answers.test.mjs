import assert from "node:assert/strict";
import test, { after } from "node:test";
import { answerPlayer } from "./answers.support.mjs";
import { openRules } from "./rules.support.mjs";

const r = await openRules();
after(() => r.close());
const play = await answerPlayer(r);
const names = passes => passes.map(p => p.attack);
const aside = k => [0, 1.3, 1.3, 0][k % 4];
const answers = {
  across: { heading: aside },
  far: { distance: () => 3.9 },
  yielding: { heading: () => 0, walk: k => k ? -1 : 0 },
};
const forms = { across: ["highCross", "lowCross"], far: ["risingDrive", "fallingDrive"], yielding: ["highYield", "lowYield"] };

test("a strike answers the moment, and the usual cuts follow when nothing asks for more", () => {
  assert.deepEqual(names(play().passes), Array(6).fill("falling"), "someone in reach in front");
  assert.deepEqual(names(play({ distance: () => 0 }).passes), Array(6).fill("falling"), "nobody there");
  assert.deepEqual(names(play(answers.across).passes), ["falling", "highCross", "falling", "lowCross", "falling", "highCross"]);
  assert.deepEqual(names(play({ distance: k => k === 2 ? 3.9 : 2.2 }).passes), ["falling", "falling", "risingDrive", "falling", "falling", "falling"]);
  assert.equal(play({ heading: k => k === 1 ? Math.PI : 0, distance: () => 3.9, strikes: 2 }).passes[1].attack, "spinning", "someone behind");
});

for (const [name, options] of Object.entries(answers)) test(`${name}: the two forms take turns`, () => {
  const own = names(play({ ...options, strikes: 9 }).passes).filter(a => forms[name].includes(a));
  assert.ok(own.length >= 4);
  own.forEach((a, i) => assert.equal(a, forms[name][i % 2]));
});

test("other scenes keep their own cuts", () => {
  for (const fixture of ["monkey", "normal"]) for (const options of Object.values(answers))
    for (const a of names(play({ ...options, fixture, strikes: 4 }).passes)) assert.ok(["falling", "rising", "spinning"].includes(a), a);
});

const rhythms = { "in rhythm": {}, "pressed early": { press: () => .3 }, "pressed late": { press: () => .9 }, "from the other guard": { lead: 1 },
  "one after another": { strikes: 7, heading: k => [0, 1.3, 1.3, 1.3, 0, 0, -1.3][k], distance: k => k === 2 || k === 5 ? 3.9 : 2.2, walk: k => k === 3 ? -1 : 0 } };
for (const [name, options] of Object.entries(answers)) for (const [rhythm, timing] of Object.entries(rhythms))
  test(`${name}, ${rhythm}: the blade moves smoothly and clears the body`, () => {
    const { passes, ticks } = play({ ...options, ...timing });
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
  for (const [name, options] of Object.entries(answers)) {
    const own = play(options), usual = play({ ...options, answers: false });
    own.passes.forEach((_, k) => {
      const a = measure(own, k), b = measure(usual, k);
      if (!forms[name].includes(a.attack)) return;
      assert.ok(a.speed > .97 * b.speed, `${a.attack} comes at ${a.speed.toFixed(0)} m/s, ${b.attack} at ${b.speed.toFixed(0)}`);
      assert.ok(a.reach > b.reach - .1, `${a.attack} reaches ${a.reach.toFixed(2)} m, ${b.attack} ${b.reach.toFixed(2)}`);
      assert.ok(Math.abs(a.ticks - b.ticks) <= 2, `${a.attack} takes ${a.ticks} ticks, ${b.attack} ${b.ticks}`);
    });
  }
});

test("a driving step reaches a foe that the usual cut misses, on planted boots", () => {
  const options = { strikes: 1, distance: () => 4.2, hold: false };
  const own = play(options), usual = play({ ...options, answers: false });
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
