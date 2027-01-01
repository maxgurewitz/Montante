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
const alone = { near: { form: small, distance: () => 3.8 }, far: { form: tall, distance: () => 4.6 } };
test("someone alone straight ahead gets the overhead cut, and further off a stab", () => {
  for (const lead of [0, 1]) for (const form of [tall, 2, small]) {
    assert.deepEqual(names(play({ form, lead }).passes), Array(6).fill("overhead"));
    assert.deepEqual(names(play({ ...alone.near, form, lead }).passes), Array(6).fill("overhead"));
    assert.deepEqual(names(play({ ...alone.far, form, lead }).passes), Array(6).fill("stab"));
  }
  assert.deepEqual(names(play({ distance: k => [2.2, 3.8, 4.6][k % 3] }).passes), ["overhead", "overhead", "stab", "overhead", "overhead", "stab"]);
  assert.equal(play({ ...alone.near, walk: () => -1, strikes: 2 }).passes[1].attack, "highYield".replace("high", "low"), "whoever backs away is not carried forward");
});
test("a straight strike has the front, and the driving step both sides of whoever is a step away", () => {
  const at = (distance, degrees, more) => play({ heading: () => degrees * Math.PI / 180, distance: () => distance, strikes: 1, still: true, ...more });
  const straight = ["overhead", "stab"];
  for (const side of [-1, 1]) for (const [d, inside, outside] of [[1.6, 6.5, 8.5], [3.2, 6.5, 8.5], [3.5, 18.5, 21.5], [4, 18.5, 21.5], [4.45, 18.5, 21.5], [4.85, 18.5, 21.5], [5, 73, 77], [5.4, 73, 77]]) {
    assert.ok(straight.includes(at(d, side * inside).passes[0].attack), `${d} m, ${inside}°`);
    assert.ok(!straight.includes(at(d, side * outside).passes[0].attack), `${d} m, ${outside}°`);
  }
  for (const [form, i] of [[tall, 0], [small, 1]]) for (const degrees of [-120, -60, -25, 25, 60, 120]) for (const d of [3.3, 3.5, 4.2, 4.85])
    assert.equal(at(d, degrees, { form }).passes[0].attack === forms.far[i], d > 3.4, `${d} m, ${degrees}°`);
  // Wherever a wide strike is chosen up to there, it does get to its foe.
  for (const lead of [0, 1]) for (const form of [small, tall]) for (const degrees of [-70, -50, -30, 30, 50, 70]) for (const d of [2.4, 3.6, 4.2, 4.6, 4.88, 5.1, 5.25]) {
    const { passes, ticks } = at(d, degrees, { lead, form }), where = `${passes[0].attack} at ${d} m, ${degrees}°, guard ${lead}`;
    assert.ok(ticks.some(t => t.struck), `${where}: no hit`);
    if (!straight.includes(passes[0].attack)) continue;
    // He turns on the steps of the strike, and neither boot is dragged round.
    const own = ticks.filter(t => t.swinging);
    for (let k = 2; k < own.length - 1; k++) if (own[k].phase < .9) for (const i of [0, 1])
      if ([k - 2, k - 1, k, k + 1].every(n => own[n].balls[i].y < .002)) assert.ok(own[k].balls[i].distanceTo(own[k - 1].balls[i]) < .035, `${where}: boot ${i} slides at ${own[k].phase.toFixed(2)}`);
  }
});
test("whoever runs in takes the driving step as well, and it lands", () => {
  for (const form of [small, tall]) for (const lead of [0, 1]) for (const degrees of [-60, 25, 60]) for (const d of [3.6, 4.2, 4.8]) {
    const { passes, ticks } = play({ form, lead, strikes: 1, still: true, walk: () => 1, distance: () => d, heading: () => degrees * Math.PI / 180 });
    const where = `${d} m, ${degrees}°, guard ${lead}`;
    // Unless the run alone takes him to someone upright.
    assert.ok(forms.far.includes(passes[0].attack) || form === tall && d < 4.2, `${passes[0].attack} at ${where}`);
    assert.ok(ticks.some(t => t.struck), `${where}: no hit`);
  }
});
test("near by, the overhead cut comes with a step no longer than usual", () => {
  const gone = d => { const own = play({ distance: () => d, strikes: 1, still: true }).ticks.filter(t => t.swinging); return own[0].at.z - own.at(-1).at.z; };
  assert.ok(gone(2) > .3 && gone(2) < .55, `${gone(2)} m`);
  assert.ok(gone(3) > gone(2) && gone(3.8) > gone(3) && gone(4.4) > gone(3.8));
});
test("a wide cut answers when it could meet somebody else", () => {
  // Beside the target, and then beside the fighter himself.
  for (const { options, beside } of [{ options: alone.near, beside: [1.1, 0] }, { options: alone.near, beside: [2.2, 3.6] }, { options: alone.far, beside: [-2.2, 4.2] }])
    for (const a of names(play({ ...options, crowd: [beside], strikes: 3 }).passes)) assert.ok(!["stab", "overhead"].includes(a), a);
  // Whoever is behind him is out of any cut's way.
  assert.equal(play({ ...alone.near, crowd: [[0, 6.5]], strikes: 1 }).passes[0].attack, "overhead");
  assert.equal(play({ ...alone.near, heading: k => k ? .8 : 0, strikes: 2 }).passes[1].attack, "fallingDrive");
});
const straightRhythms = { "in rhythm": {}, "pressed early": { press: () => .3 }, "pressed late": { press: () => .9 }, "from the other guard": { lead: 1 },
  "from the far end": { nudge: .4 }, "standing still": { still: true, strikes: 1 },
  "after other strikes": { strikes: 7, heading: k => [0, 1.3, 1.3, 1.3, 0, 0, -1.3][k], distance: k => [2.2, 3.8, 4.7][k % 3] } };
for (const [name, options] of Object.entries(alone)) for (const [rhythm, timing] of Object.entries(straightRhythms))
  test(`${name}, alone, ${rhythm}: the blade moves smoothly, clears the body, and the boots hold their ground`, () => {
    const { passes, ticks } = play({ ...options, ...timing, ...timing.nudge && { distance: () => options.distance() + timing.nudge } });
    // A boot stands from the tick after it lands to the one before it leaves.
    const stands = (k, i) => [k - 2, k - 1, k, k + 1].every(n => ticks[n]?.balls[i].y < .002);
    let last;
    for (const [k, t] of ticks.entries()) {
      const where = `${passes[t.pass]?.attack} at ${t.phase.toFixed(2)}`;
      if (t.swinging) {
        assert.ok(t.trunk > .22 && t.head > .15, `${where}: body ${t.trunk.toFixed(2)} head ${t.head.toFixed(2)}`);
        assert.ok(Math.min(...t.arms) > .08, `${where}: arms ${t.arms.map(v => v.toFixed(2))}`);
        assert.ok(Math.max(...t.off) < .02, `${where}: a hand leaves the grip`);
        if (last && ["stab", "overhead"].includes(passes[t.pass].attack) && t.pass === last.pass && t.phase < .9) for (const i of [0, 1])
          if (stands(k, i))
            assert.ok(Math.hypot(t.balls[i].x - last.balls[i].x, t.balls[i].z - last.balls[i].z) < .02, `${where}: boot ${i} slides`);
      }
      if (last) assert.ok(last.axis.angleTo(t.axis) * 60 < 27, `${where}: the blade jumps at ${(last.axis.angleTo(t.axis) * 60).toFixed(1)} rad/s`);
      last = t;
    }
  });
test("a lunge brings the point to a foe that the usual cut misses, and keeps the rear boot down until then", () => {
  // The usual cut finds a big foe up to 4.6 m off, and a small one not at all.
  for (const form of [0, 4]) for (const d of [4.55, 4.65, 4.8, 5.1]) {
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
test("behind the overhead cut he dives past the front boot, and the rear one lands in front of it", () => {
  for (const lead of [0, 1]) for (const d of [3.5, 3.8, 4.15, 4.45]) {
    const { ticks, passes } = play({ form: small, lead, strikes: 1, distance: () => d, still: true }), own = ticks.filter(t => t.swinging);
    const at = phase => own.find(t => t.phase > phase), front = Number(passes[0].side > 0), rear = 1 - front;
    const down = own.filter(t => t.phase > .42 && t.phase < .64);
    for (const t of down) assert.ok(Math.abs(t.tip.x) < .4, `${t.tip.x.toFixed(2)} m aside at ${t.phase.toFixed(2)}`);
    assert.ok(down[0].tip.y > 3.5 && down.at(-1).tip.y < .7, `${down[0].tip.y} to ${down.at(-1).tip.y}`);
    // His way goes towards smaller z. The body is past the boot that holds.
    const cut = at(.56), caught = at(.75);
    assert.ok(cut.balls[front].z - cut.at.z > .2 && cut.balls[front].y < .005, "the front boot holds the ground behind him");
    assert.ok(cut.balls[rear].y > .1, "the rear boot is off the ground");
    assert.ok(caught.balls[front].z - caught.balls[rear].z > .5 && caught.balls[rear].y < .01, "it lands in front");
    const gone = own[0].at.z - own.at(-1).at.z;
    assert.ok(gone > .85 && gone < 2, `${gone.toFixed(2)} m`);
    assert.ok(ticks.some(t => t.struck), `no hit from ${d} m`);
  }
});
test("a stab lands sooner than a cut, and takes as long to come back from", () => {
  for (const lead of [0, 1]) {
    const [stab, cut] = [play({ ...alone.far, lead, strikes: 1 }), play({ lead, strikes: 1 })].map(({ ticks }) => ticks.filter(t => t.swinging));
    const out = own => own.findIndex(t => t.phase > .5), back = own => own.length - own.findIndex(t => t.phase > .7);
    assert.ok(out(stab) <= out(cut) - 5, `${out(stab)} ticks against ${out(cut)}`);
    assert.ok(Math.abs(back(stab) - back(cut)) <= 5, `${back(stab)} ticks against ${back(cut)}`);
  }
});

// ---- Someone behind
const behind = { heading: k => (k + 1) * Math.PI, strikes: 3 };
test("the spin is for two or more nearby, and only at someone behind", () => {
  const beside = [1.5, -1.5], near = [4.8, -2.2], away = [5.2, -2.2], first = options => play({ ...behind, strikes: 1, ...options }).passes[0].attack;
  assert.deepEqual(names(play(behind).passes), Array(3).fill("about"), "one alone");
  assert.equal(first({ crowd: [away] }), "about", "the other one is far off");
  assert.equal(first({ crowd: [near] }), "spinning", "not in reach yet, but close");
  assert.equal(first({ crowd: [beside] }), "spinning");
  assert.equal(first({ distance: () => 0 }), "about", "nobody at all");
  // The same crowd in front, or to the side, asks for no spin.
  for (const aim of [0, 1.5, 2.1]) assert.notEqual(first({ heading: () => aim, crowd: [beside] }), "spinning");
});
test("the sword goes round him for a crowd, and never for one alone", () => {
  const turn = a => Math.atan2(Math.sin(a), Math.cos(a));
  // How far the blade travels around him, on top of the turn he has to make.
  const round = options => {
    const { ticks, passes } = play({ strikes: 1, still: true, ...options }), own = ticks.filter(t => t.swinging);
    let sword = 0, body = 0;
    for (let i = 1; i < own.length; i++) {
      const [a, b] = [own[i - 1].axis, own[i].axis];
      body += turn(own[i].yaw - own[i - 1].yaw);
      if (Math.min(Math.hypot(a.x, a.z), Math.hypot(b.x, b.z)) > .35) sword += Math.abs(turn(Math.atan2(b.x, b.z) - Math.atan2(a.x, a.z)));
    }
    return { degrees: (sword - Math.abs(body)) * 180 / Math.PI, attack: passes[0].attack };
  };
  for (const lead of [0, 1]) for (const d of [2.2, 3.8, 5]) for (const aim of [0, .3, .7, 1.2, 1.6, 2.1, 2.4, 2.8, Math.PI, -2.4, -1.6, -.7]) {
    const { degrees, attack } = round({ lead, heading: () => aim, distance: () => d });
    assert.ok(degrees < 340 && !["spinning", "highCross", "lowCross"].includes(attack), `${attack} at ${d} m, ${aim.toFixed(1)}: ${degrees.toFixed(0)}°`);
    if (attack === "about") assert.ok(degrees < 215, `${degrees.toFixed(0)}° while he turns about`);
  }
  assert.match(round({ heading: () => 1.6, crowd: [[1.5, 0]] }).attack, /Cross$/);
});
test("someone between the two ranges leaves both open, and the aim decides", () => {
  for (const side of [-1, 1]) for (const d of [2.7, 3.4, 4.6]) {
    // Beside him, whichever way he strikes.
    const at = (options, z) => play({ ...options, crowd: [[side * d, z]], strikes: 1 }).passes[0].attack;
    assert.equal(at(alone.near, 3.8), "overhead", `${d} m`);
    assert.equal(at(alone.far, 4.6), "stab", `${d} m`);
    assert.equal(at({ ...alone.near, heading: () => Math.PI }, -3.8), "spinning", `${d} m`);
  }
  assert.ok(!["overhead", "spinning"].includes(play({ ...alone.near, crowd: [[2.2, 3.8]], strikes: 1 }).passes[0].attack), "too near for a narrow strike");
});
for (const lead of [0, 1]) for (const angle of [2.25, 2.8, Math.PI, -2.6]) for (const gifts of [undefined, ["grafted-point"]])
  test(`about, ${angle.toFixed(1)} from ${lead ? "left" : "right"}${gifts ? " with the grafted point" : ""}: he faces them when the edge arrives, on planted boots`, () => {
    const { passes, ticks } = play({ lead, gifts, strikes: 3, press: () => .8, heading: k => (k + 1) * angle });
    const stands = (k, i) => [k - 2, k - 1, k, k + 1].every(n => ticks[n]?.balls[i].y < .002);
    assert.deepEqual(names(passes), Array(3).fill("about"));
    let last;
    for (const [k, t] of ticks.entries()) {
      if (t.swinging) assert.ok(t.trunk > .22 && t.head > .15 && Math.min(...t.arms) > .08 && Math.max(...t.off) < .02 && t.low > 0);
      if (last) assert.ok(last.axis.angleTo(t.axis) * 60 < 27);
      if (last && t.swinging && t.pass === last.pass && t.phase < .9) for (const i of [0, 1]) if (stands(k, i))
        assert.ok(t.balls[i].distanceTo(last.balls[i]) < .03, `boot ${i} slides ${t.balls[i].distanceTo(last.balls[i]).toFixed(3)} at ${t.phase.toFixed(2)}`);
      last = t;
    }
    passes.forEach((_, k) => {
      const own = ticks.filter(t => t.pass === k && t.swinging), edge = own.find(t => t.phase >= .55), off = edge.yaw - (k + 1) * angle;
      assert.ok(Math.abs(Math.atan2(Math.sin(off), Math.cos(off))) < .1);
      assert.ok(own.some(t => t.struck), `strike ${k}`);
    });
  });

// ---- The grafted point
test("with the grafted point every strike is for someone further off, and each still lands", () => {
  const gifts = ["grafted-point"], extra = .85;
  for (const form of [0, 2, 4]) for (const [d, attack] of [[2.4, "overhead"], [3.45, "overhead"], [4.45, "overhead"], [4.55, "stab"], [5.45, "stab"]])
    for (const more of [0, extra]) {
      const { passes, ticks } = play({ form, strikes: 1, still: true, distance: () => d + more, ...more && { gifts } }), where = `${(d + more).toFixed(2)} m, ${form}`;
      assert.equal(passes[0].attack, attack, where);
      assert.ok(ticks.some(t => t.struck), `${attack} at ${where}`);
      for (const t of ticks) if (t.swinging) assert.ok(t.trunk > .22 && t.head > .15 && Math.min(...t.arms) > .08 && t.low > 0, where);
    }
  // Its reach decides who is near enough for a wide cut or a spin.
  assert.equal(play({ ...behind, crowd: [[5.4, -2.2]], strikes: 1 }).passes[0].attack, "about");
  assert.equal(play({ ...behind, crowd: [[5.4, -2.2]], strikes: 1, gifts }).passes[0].attack, "spinning");
});
const { wear } = await r.load("/src/rules/gifts.ts");
test("the grafted point goes on and off in the middle of a fight", () => {
  const { step } = fight("wolf", 2), f = r.fighterAt(0), length = () => r.rigOf(f).bladeTip.position.y;
  step(60);
  const plain = length();
  for (const on of [true, true, false, false, true]) {
    wear(f, "grafted-point", on);
    step(5);
    assert.equal(r.owns(f, "grafted-point"), on);
    assert.ok(on ? length() > plain + 1 : Math.abs(length() - plain) < 1e-9);
  }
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
test("a run and every other scene have the same strikes", () => {
  const all = { ...answers, near: alone.near, far: alone.far, behind };
  for (const fixture of ["normal", "monkey", "chimera"]) for (const options of Object.values(all))
    assert.deepEqual(names(play({ ...options, fixture, strikes: 3 }).passes), names(play({ ...options, strikes: 3 }).passes), fixture);
});

test("a stab keeps its point on the line, and lands from either guard on foes of every size but the smallest", () => {
  // The macaque is so small that the point can pass it by from the second guard.
  for (const lead of [0, 1]) for (const form of [0, 1, 2, 3, 4, 6, 7]) for (const d of [4.55, 4.7, 5.1, 5.45]) {
    const { ticks, passes } = play({ lead, form, strikes: 1, distance: () => d, still: true });
    assert.equal(passes[0].attack, "stab");
    assert(ticks.some(t => t.struck), `guard ${lead}, form ${form}, ${d} m: no hit`);
    for (const t of ticks) if (t.swinging && t.phase > .39 && t.phase < .72) assert(Math.abs(t.tip.x) < .25, `guard ${lead} at ${t.phase.toFixed(2)}: ${t.tip.x.toFixed(2)} m off the line`);
  }
});

// ---- Picking the fight
const { pickFight } = await r.load("/src/rules/waves.ts"), { foes, formOf, isBoss } = await r.load("/src/rules/fixtures.ts"), { bestiary } = await r.load("/src/bestiary.ts");
function fight(foe, foeCount = 3) {
  const game = new r.Game().enter();
  r.setInputs([r.idle()]);
  r.layRun({ seed: 5, players: 1, fixture: "answers", study: { foe, foeCount } });
  const step = (n, act) => { for (let i = 0; i < n; i++) { game.enter(); r.Health.left[r.fighterAt(0)] = r.Health.most[r.fighterAt(0)]; act?.(); r.advance([{ ...r.idle(), acts: [] }]); } };
  r.advance([{ ...r.idle(), acts: [{ k: "begin" }] }]);
  return { step };
}
const out = () => ({ chimera: r.chimeraLives(), centipede: r.living.crawlers.count > 0, cyclops: r.cyclopsLives(), grizzly: r.grizzlyLives() });
const packed = () => r.living.enemies.list().map(e => bestiary[r.Enemy.form[e]].species);
test("the fight that is picked is the one that comes, and comes again", () => {
  for (const foe of foes) {
    const { step } = fight(foe, 2);
    step(200);
    if (isBoss(foe)) {
      assert.deepEqual(Object.entries(out()).filter(([, there]) => there).map(([kind]) => kind), [foe]);
      assert.equal(r.living.enemies.count, 0);
      continue;
    }
    const pair = Array(2).fill(bestiary[formOf(foe)].species);
    assert.deepEqual(packed(), pair);
    for (const e of r.living.enemies.list()) r.destroy(e);
    step(600);
    assert.deepEqual(packed(), pair, "the next ones are the same");
  }
  const { step } = fight(undefined, 9);
  step(900);
  assert.ok(packed().length === 9 && new Set(packed()).size > 2, packed().join());
});
test("another fight can be picked at any time, and starts at once", () => {
  const { step } = fight("wolf", 4), pick = (foe, foeCount) => pickFight(foe, foeCount);
  step(300);
  for (const foe of ["chimera", "grizzly", "cyclops", "centipede", "chimera"]) {
    pick(foe, 4);
    step(200);
    assert.ok(out()[foe] && r.living.enemies.count === 0, foe);
    assert.equal(Object.values(out()).filter(Boolean).length, 1);
  }
  pick("goat", 1);
  step(200);
  assert.deepEqual(packed(), ["goat"]);
  assert.ok(!Object.values(out()).some(Boolean));
  for (const before of ["goat", "chimera"]) {
    pick(before, 1);
    step(100);
    pick(undefined, 9);
    step(900);
    assert.ok(!Object.values(out()).some(Boolean));
    assert.ok(packed().length === 9 && new Set(packed()).size > 2, `a mix after ${before}: ${packed()}`);
  }
});

test("the driving cut comes down to the smallest of them, with or without a grafted point", () => {
  const monkey = 5;
  for (const [gifts, distances] of [[undefined, [3.7, 4.1, 4.5]], [["grafted-point"], [4.7, 5.1, 5.5]]])
    for (const distance of distances) for (const lead of [0, 1]) for (const form of [monkey, small, tall]) {
      // Somebody beside them, so that it is no case for a straight strike.
      const { passes, ticks } = play({ gifts, form, lead, crowd: [[.9, .3]], strikes: 1, still: true, distance: () => distance });
      assert.ok(["risingDrive", "fallingDrive"].includes(passes[0].attack), `${passes[0].attack} at ${distance} m`);
      assert.ok(ticks.some(t => t.struck), `form ${form} at ${distance} m`);
    }
});

// ---- What makes a strike look strong is that the blade nearly stops first
test("the blade gathers before each of these strikes, and then comes all at once", () => {
  const crossing = { straight: false, heading: k => [0, 1.3][k], strikes: 2, at: 1 };
  for (const [name, { at = 0, ...options }] of Object.entries({ highCross: crossing, lowCross: { ...crossing, form: small }, overhead: {}, about: { heading: () => Math.PI } })) {
    const { passes, ticks } = play({ strikes: 1, ...options }), own = ticks.filter(t => t.swinging && t.pass === at);
    assert.equal(passes[at].attack, name);
    const speed = own.slice(1).map((t, i) => t.tip.distanceTo(own[i].tip) * 60), peak = Math.max(...speed), when = speed.indexOf(peak);
    assert.ok(peak > 45, `${name} comes at ${peak.toFixed(0)} m/s`);
    // Within a quarter of a second.
    const still = Math.min(...speed.slice(when - 15, when));
    assert.ok(still < .2 * peak, `${name} still moves at ${still.toFixed(0)} m/s before ${peak.toFixed(0)}`);
    // From half of that speed and back to it.
    let from = when, to = when;
    while (speed[from - 1] > peak / 2) from--;
    while (speed[to + 1] > peak / 2) to++;
    assert.ok(to - from < 13, `${name} is fast for ${to - from + 1} ticks`);
  }
});
