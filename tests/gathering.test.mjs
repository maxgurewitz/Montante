// Before a run for two: the partner walks in, both say that they are ready, and
// the run begins by itself.
import assert from "node:assert/strict";
import { after, before, test } from "node:test";
import { openRules } from "./rules.support.mjs";

let r;
before(async () => { r = await openRules(); });
after(() => r.close());

const act = (...acts) => ({ ...r.idle(), acts }), stage = () => r.Run.stage.of(r.arena);
// The first of these ticks has the acts. After that each player pushes a stick
// as far as it goes, if they are told to.
function play(seconds, said = [], stick = [], until) {
  for (let t = 0; t < Math.round(seconds * 60); t++) {
    if (until?.()) return t / 60;
    r.advance([0, 1].map(seat => ({ ...r.idle(), ...stick[seat], acts: !t && said[seat] || [] })));
  }
  return until?.() ? seconds : undefined;
}
function clearing(seed = 7) {
  const game = new r.Game().enter();
  r.setInputs([r.idle()]);
  r.layRun({ seed, players: 1 });
  return game;
}
const ready = on => [{ k: "ready", on }], join = [undefined, [{ k: "join" }]];
const ringAway = f => Math.hypot(r.Position.x[f] - r.partnersPlace.x, r.Position.z[f] - r.partnersPlace.z);

test("a partner walks to their place, whatever they press and whatever is in the way", () => {
  const walks = [];
  for (let seed = 1; seed <= 60; seed++) {
    clearing(seed * 7919);
    play(1 / 60, join);
    const f = r.fighterAt(1);
    assert.ok(r.Entering.has(f) && ringAway(f) > 6, "they come from outside");
    walks.push(play(9, [], [undefined, { x: 1, z: -1 }], () => !r.Entering.has(f)));
    assert.ok(ringAway(f) < .35, `land ${seed}: ${ringAway(f)} away`);
  }
  assert.ok(Math.max(...walks) < 7, `the longest walk took ${Math.max(...walks)} seconds`);
  // Once there, they can stroll about.
  play(1, [], [undefined, { x: 1, z: 0 }]);
  assert.ok(ringAway(r.fighterAt(1)) > 1);
});

test("the run begins once both are ready and in their places, and not a moment before", () => {
  clearing();
  play(1 / 60, join);
  const [host, guest] = [0, 1].map(r.fighterAt);
  assert.equal(r.ringClosed(), 0);
  // A keen guest says so on the way in.
  play(.5, [undefined, ready(true)]);
  assert.ok(r.Ready.has(guest) && !r.Ready.has(host));
  assert.equal(r.ringClosed(), .5, "half the ring");
  play(.5, [ready(true)]);
  assert.ok(r.Entering.has(guest) && stage() === "waiting", "the guest is still on their way");
  assert.ok(play(8, [], [], () => !r.Entering.has(guest)) !== undefined);
  play(.5);
  assert.ok(r.ringClosed() > .6 && r.ringClosed() < 1 && stage() === "waiting");
  // It is not too late to think again.
  play(3, [ready(false)]);
  assert.deepEqual([stage(), r.ringClosed()], ["waiting", .5]);
  play(r.closingSeconds + .1, [ready(true)]);
  assert.equal(stage(), "playing");
  for (const f of [host, guest]) assert.ok(r.Lift.has(r.liftOf(f)) && !r.Ready.has(f), "each has a lift of their own");
});

test("nobody can be ready for somebody else, or alone, or later on", () => {
  clearing();
  play(3, [ready(true)]);
  assert.equal(stage(), "waiting", "there is nobody to begin with");
  play(9, join);
  assert.equal(stage(), "waiting", "the partner hasn't said a word");
  play(2, [undefined, ready(true)]);
  assert.equal(stage(), "playing");
  play(1 / 60, [ready(true)]);
  assert.equal(r.Ready.has(r.fighterAt(0)), false);
});

test("the companion comes over and the run begins without another press", () => {
  for (const seed of [7, 77, 4242]) {
    clearing(seed);
    r.enlist(true);
    const took = play(9, [], [], () => stage() === "playing");
    assert.ok(took > 1 && took < 6, `it took ${took} seconds`);
    assert.ok(ringAway(r.fighterAt(1)) < 1.5, "it waits at its place");
  }
});

test("a place in the clearing outlasts a dropped line, but the run waits for whoever is away", () => {
  clearing();
  play(9, join);
  const guest = r.fighterAt(1);
  play(1 / 60, [ready(true), ready(true)]);
  play(180, [undefined, [{ k: "away" }]]);
  assert.ok(r.isHere(guest) && !r.isAttending(guest) && stage() === "waiting", "three minutes later the place is still theirs");
  play(2, [undefined, [{ k: "back" }]]);
  assert.equal(stage(), "playing");
  // Someone who really leaves is gone at once.
  clearing();
  play(9, join);
  play(.1, [undefined, [{ k: "away", leaving: true }]]);
  assert.ok(!r.isHere(r.fighterAt(1)));
});

test("the room takes a word about being ready for a gift, which is never too late", async () => {
  const { writeUp, readUp } = await r.load("/src/wire.ts");
  const up = acts => writeUp({ epoch: 1, confirmed: 4, heard: 5, inputs: [{ tick: 9, input: act(...acts) }] }).bytes;
  const plain = up([{ k: "take", gift: "gale-gloves" }]);
  for (const on of [true, false]) {
    const bytes = up(ready(on)), other = [...bytes].map((byte, i) => byte === plain[i] ? -1 : i).filter(i => i >= 0);
    assert.equal(bytes.length, plain.length);
    // It differs from a gift in nothing but which one.
    assert.deepEqual(other, [bytes.length - 1]);
    assert.ok(bytes.at(-1) >= 254, "no gift has this number");
    assert.deepEqual(readUp(bytes).inputs[0].input.acts, ready(on));
  }
});
