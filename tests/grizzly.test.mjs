// The Hungry Bear, played through the shared rules.
import assert from "node:assert/strict";
import { after, before, test } from "node:test";
import { Plane, Triangle, Vector3 } from "three";
import { brawler, fidget, openRules } from "./rules.support.mjs";

let r, words;
before(async () => { r = await openRules(); words = await r.load("/src/grizzlyScript.ts"); });
after(() => r.close());

const heard = [];
function lay(plan = {}) {
  const game = new r.Game().enter();
  heard.length = 0;
  r.setInputs([r.idle()]);
  r.layRun({ players: 1, seed: 5, fixture: "grizzly", ...plan });
  r.listen((name, args) => { heard.push({ name, args, tick: r.Clock.tick[r.arena] }); });
  return game;
}
const cues = name => heard.filter(cue => cue.name === name);
function play(seconds, hands = [], until) {
  for (let t = 0; t < Math.round(seconds * 60); t++) {
    if (until?.()) return true;
    r.advance([hands[0]?.() ?? r.idle(), hands[1]?.() ?? r.idle()]);
  }
  return !until || until();
}
const state = () => r.GrizzlyMind.state.of(r.grizzly);
const mind = field => r.GrizzlyMind[field][r.grizzly];
const enter = () => assert.ok(play(20, [], () => r.grizzlyLives() && !r.GrizzlyEntrance.has(r.grizzly)), "it walks in and starts the fight");
// Put it in front of a fighter, about to do one thing.
function provoke(attack, distance, stage = 0) {
  const g = r.grizzly, at = r.Position.at(g), prey = r.Position.at(r.fighterAt(0));
  at.set(prey.x, 0, prey.z + distance);
  r.Facing.yaw[g] = 0;
  r.recallGrizzly();
  r.noticeGrizzly(r.fighterAt(0));
  r.GrizzlyMind.stage[g] = stage;
  for (const field of ["hit", "partnerHit", "again", "warned"]) r.GrizzlyMind[field][g] = 0;
  r.GrizzlyMind.attack.set(g, attack);
  r.GrizzlyMind.mark.at(g).copy(prey);
  r.GrizzlyMind.aim.at(g).copy(prey);
  r.GrizzlyMind.from.at(g).copy(at);
  r.GrizzlyMind.state.set(g, "wind");
  r.GrizzlyMind.timer[g] = 0;
}
const press = () => ({ ...r.idle(), acts: [{ k: "strike", heading: 0 }] });
const running = (x, z) => () => ({ ...r.idle(), x, z });

test("it speaks from the reeds, comes in, rears up and screams", () => {
  lay();
  enter();
  assert.equal(cues("grizzlyVoice")[0].args[0], "arrive");
  assert.equal(cues("grizzlyScream").length, 1);
  assert.ok(cues("grizzlyScream")[0].args[0].y > 6, "the scream comes from its full height");
});

test("in a run it is the fourth boss, and its scream ends on the beat of the music", async () => {
  const { entranceSeconds } = await r.load("/src/fordTiming.ts");
  for (const seed of [5, 6, 7, 8]) {
    lay({ fixture: undefined, seed });
    r.resume({ version: 1, seed, wave: 20, stage: "fight", health: 100, kills: 0, owned: [], defeated: ["chimera", "centipede", "cyclops"], lastBoss: "cyclops" });
    assert.ok(r.grizzlyLives() && !r.chimeraLives() && !r.centipedeLives() && !r.cyclopsLives());
    const f = r.fighterAt(0), away = () => r.Position.at(r.grizzly).distanceTo(r.Position.at(f)), from = away();
    let t = 0, stood;
    for (; r.GrizzlyEntrance.has(r.grizzly) && t < 20; t += 1 / 60) {
      r.advance([r.idle()]);
      if (stood === undefined && !r.grizzlyWalksIn()) stood = away();
    }
    assert.ok(stood < from - 5 && stood > 15 && stood < 19, `seed ${seed}: from ${from} to ${stood} m`);
    assert.ok(Math.abs(t - entranceSeconds) < .1, `${t} s`);
    assert.equal(cues("grizzlyVoice")[0].args[0], "arrive");
    assert.equal(cues("grizzlyScream").length, 1);
    assert.equal(r.Health.left[f], 100);
  }
});

test("it has many ways to beg, and does not repeat itself before it has used them all", () => {
  for (const moment of words.moments) assert.ok(words.grizzlyWords[moment].length >= 2, moment);
  assert.ok(words.grizzlyScript.size >= 45);
  lay();
  enter();
  // Walk round and round it.
  let t = 0;
  play(70, [() => { r.Health.left[r.fighterAt(0)] = 100; t++; return { ...r.idle(), x: .5 * Math.cos(t / 90), z: .5 * Math.sin(t / 90) }; }]);
  const spoken = new Map();
  for (const { args: [moment, pick] } of cues("grizzlyVoice")) {
    const said = spoken.get(moment) ?? spoken.set(moment, []).get(moment);
    assert.ok(words.grizzlyWords[moment][pick], `${moment} ${pick}`);
    assert.ok(!said.slice(-(words.grizzlyWords[moment].length - 1)).includes(pick), `${moment} ${pick} came again too soon`);
    said.push(pick);
  }
  assert.ok(cues("grizzlyVoice").length > 6);
});

test("it sees somebody who stands still, and comes for them", () => {
  lay();
  enter();
  const g = r.grizzly, at = r.Position.at(g), prey = r.Position.at(r.fighterAt(0));
  at.set(prey.x + 11, 0, prey.z + 11);
  r.GrizzlyMind.state.set(g, "stalk");
  heard.length = 0;
  play(.5);
  assert.ok(r.GrizzlyMind.mark.at(g).distanceTo(prey.clone().setY(0)) < .1, "it knows where they are");
  assert.ok(play(6, [], () => cues("grizzlyAttack").length), "and attacks");
});

for (const [attack, distance, stage] of [["rake", 6, 0], ["charge", 16, 0], ["slam", 6, 0], ["voice", 12, 0], ["keen", 9, 0]])
  test(`the ${attack} warns, and then hurts whoever stays`, () => {
    lay();
    enter();
    const before = r.healthOf(r.fighterAt(0));
    heard.length = 0;
    provoke(attack, distance, stage);
    play(5, [], () => state() === "rest" && mind("timer") > .7);
    const [wind, release] = cues("grizzlyAttack");
    assert.deepEqual([wind.args[0], wind.args[1], release.args[1]], [attack, "windup", "release"]);
    assert.ok(release.tick - wind.tick >= 40, "there is time to react");
    assert.ok(r.healthOf(r.fighterAt(0)) < before, "it lands");
    if (attack === "slam") assert.equal(cues("grizzlyQuake").length, 1);
  });

test("the slam takes long enough that somebody beside it can run clear of the shock", () => {
  const { grizzlyProfiles: { slam }, quakeRadius } = r;
  // Half a second to see it, and then a sprint from its feet.
  assert.ok((slam.wind - .5) * 7.5 > quakeRadius * 1.8);
  assert.ok(Object.entries(r.grizzlyProfiles).every(([attack, { wind }]) => attack === "slam" || wind < slam.wind));
});

// It draws breath from here, and the hands do nothing until it has stopped turning for `after` seconds.
function keen(distance, after, hand) {
  lay();
  enter();
  const f = r.fighterAt(0), before = r.healthOf(f);
  provoke("keen", distance);
  let struck;
  play(5, [() => (r.grizzlyBreath()?.settled ?? -1) >= after ? hand() : r.idle()], () => {
    if (state() === "strike" && struck === undefined && r.healthOf(f) < before) struck = mind("timer");
    return state() === "rest";
  });
  return struck;
}
test("somebody who sees the scream coming can step out of its way, and nobody can stand in it", () => {
  const still = [3, 6, 9, 12].map(distance => keen(distance, 0, r.idle));
  assert.ok(still.every((t, i) => t > 0 && (!i || t > still[i - 1])), `it rolls out from its mouth: ${still}`);
  for (const distance of [3, 5, 7, 9]) for (const x of [-1, 1]) assert.equal(keen(distance, .4, () => ({ ...r.idle(), x })), undefined, `${distance} m, ${x}`);
  // Whoever takes off just as it arrives is untouched, as with any blow. In the air it finds them.
  const leap = () => { let leapt = false; return () => { const acts = leapt ? [] : [{ k: "leap" }]; leapt = true; return { ...r.idle(), acts }; }; };
  assert.ok(keen(6, .8, leap()), "it isn't a shock along the ground");
  assert.equal(keen(6, 1.4, leap()), undefined);
});
test("it doesn't turn once its breath is caught", () => {
  lay();
  enter();
  provoke("keen", 8);
  const side = () => ({ ...r.idle(), x: .4 });
  assert.ok(play(3, [side], () => r.grizzlyBreath().settled > 0));
  const { yaw } = r.grizzlyBreath();
  assert.notEqual(yaw, 0, "it followed them until then");
  assert.ok(play(3, [side], () => { assert.ok(state() === "rest" || r.grizzlyBreath().yaw === yaw); return state() === "rest"; }));
});
test("a trunk keeps the scream off whoever stands behind it, and not off whoever stands before it", () => {
  for (const [behind, safe] of [[1.3, true], [-1.3, false]]) {
    lay();
    enter();
    const f = r.fighterAt(0), prey = r.Position.at(f), before = r.healthOf(f), oak = [...r.wood.standing(prey)].sort((a, b) => a.position.distanceTo(prey) - b.position.distanceTo(prey))[0].position;
    // The bear stands to the south of the oak.
    prey.set(oak.x, 0, oak.z - behind);
    provoke("keen", 7);
    play(5, [], () => state() === "rest");
    assert.equal(r.healthOf(f) === before, safe, `${behind} m behind it`);
  }
});

test("the ground gives where the slam will fall, long before it does, and the shock ends at its rim", () => {
  for (const [away, sideways] of [[3, 0], [6, 0], [9, 0]]) for (const inside of [true, false]) {
    lay();
    enter();
    const f = r.fighterAt(0), before = r.healthOf(f);
    heard.length = 0;
    provoke("slam", away);
    assert.equal(r.grizzlySlamGround(), undefined);
    assert.ok(play(3, [], () => r.grizzlySlamGround()));
    const { at, radius } = r.grizzlySlamGround(), spot = at.clone(), shown = r.Clock.tick[r.arena];
    let share = 0;
    play(3, [], () => {
      const ground = r.grizzlySlamGround();
      // Nothing that they do moves it now.
      r.Position.at(f).set(spot.x + radius + (inside ? -.4 : .4), 0, spot.z + sideways);
      if (ground) { assert.ok(ground.at.distanceTo(spot) < 1e-9 && ground.share >= share); share = ground.share; }
      return cues("grizzlyQuake").length;
    });
    assert.ok(share > .95);
    const [quake] = cues("grizzlyQuake");
    assert.ok(quake.args[0].distanceTo(spot) < 1e-9 && quake.args[1] === radius);
    // From its middle to the rim, at a sprint.
    assert.ok((quake.tick - shown) / 60 * 7.5 > radius);
    const hands = r.grizzlyRig().parts.legs.slice(0, 2).map(({ paw }) => paw.getWorldPosition(new Vector3()));
    assert.ok(hands[0].add(hands[1]).multiplyScalar(.5).setY(0).distanceTo(spot) < .4, "that is where its hands are");
    play(.7, [], () => { r.Position.at(f).set(spot.x + radius + (inside ? -.4 : .4), 0, spot.z); return r.healthOf(f) < before; });
    assert.equal(r.healthOf(f) < before, inside, `${inside ? "inside" : "outside"}, from ${away} m`);
  }
});

// A cut across its chest, as the sword leaves it.
function cut(source, damage = 2) {
  const { chest } = r.grizzlyRig().parts, point = chest.getWorldPosition(new Vector3());
  const patch = new Triangle(point, point.clone().add(new Vector3(.12, 0, 0)), point.clone().add(new Vector3(0, .12, .03)));
  r.clearHits();
  r.strike(r.grizzly, r.fighterAt(0), damage, { point, plane: new Plane(new Vector3(0, 1, 0), -point.y), travel: new Vector3(0, 0, 1), speed: 14, edgeFraction: .5, edgeSide: 1, sweep: [] },
    { source, strike: 1, joint: chest.index, patch: [patch, patch] });
  r.woundGrizzly();
  r.clearHits();
}
test("a jumping slam breaks off whatever it is doing, and a cut from the ground does not", () => {
  for (const [attack, distance] of [["rake", 6], ["bite", 9], ["charge", 16], ["slam", 6], ["voice", 12], ["keen", 9]]) for (const phase of ["wind", "strike"]) {
    lay();
    enter();
    const f = r.fighterAt(0);
    provoke(attack, distance);
    assert.ok(play(5, [], () => state() === phase && mind("timer") > .1), attack);
    cut("sword");
    assert.equal(state(), phase, `${attack} goes on after a cut`);
    const leaping = r.Position.y[r.grizzly] > .02, before = r.healthOf(f);
    cut("slam");
    if (leaping) assert.ok(play(1, [], () => state() !== "strike"), "it comes down first");
    assert.equal(state(), "reel", `${attack}, ${phase}`);
    assert.equal(r.grizzlySlamGround(), undefined);
    assert.ok(r.Position.y[r.grizzly] < .02);
    heard.length = 0;
    assert.ok(play(2, [], () => state() !== "reel"), "it gathers itself");
    assert.equal(cues("grizzlyQuake").length, 0);
    assert.equal(r.healthOf(f), before, `${attack} hurt nobody`);
  }
});
test("somebody who leaps at it and strikes on the way down staggers it", () => {
  lay();
  enter();
  provoke("slam", 6.5);
  let t = 0;
  const hand = () => ({ ...r.idle(), z: 1, acts: ++t === 2 ? [{ k: "leap" }] : t === 14 ? [{ k: "strike", heading: Math.PI }] : [] });
  assert.ok(play(2.5, [hand], () => state() === "reel"), "it reels");
  assert.ok(mind("left") < r.grizzlyMaximum());
});

test("unhurt, it uses all six of its attacks, and does two others before it repeats one", () => {
  for (const seed of [5, 6, 7]) {
    lay({ seed });
    enter();
    let t = 0;
    play(120, [() => { r.Health.left[r.fighterAt(0)] = 100; t++; return { ...r.idle(), x: .5 * Math.cos(t / 90), z: .5 * Math.sin(t / 90) }; }]);
    // The second swipe of a pair has a warning of its own.
    const used = cues("grizzlyAttack").filter(cue => cue.args[1] === "windup").map(cue => cue.args[0]).filter((attack, i, all) => attack !== "rake" || all[i - 1] !== "rake");
    assert.equal(r.grizzlyHealth(), r.grizzlyMaximum());
    assert.deepEqual([...new Set(used)].sort(), ["bite", "charge", "keen", "rake", "slam", "voice"], used.join());
    used.forEach((attack, i) => assert.ok(!used.slice(Math.max(0, i - 2), i).includes(attack), used.join()));
  }
});

test("in a swipe the claws lead and the elbow trails", () => {
  for (const lead of [-1, 1]) {
    lay();
    enter();
    provoke("rake", 9);
    r.GrizzlyMind.lead[r.grizzly] = lead;
    assert.ok(play(3, [], () => state() === "strike"));
    const { root, legs } = r.grizzlyRig().parts, { upper, lower, paw } = legs[lead < 0 ? 0 : 1];
    const at = joint => root.worldToLocal(joint.getWorldPosition(root.position.clone()));
    let widest = 0, last;
    while (state() === "strike") {
      play(1 / 60);
      const hand = at(paw), elbow = at(lower);
      widest = Math.max(widest, lead * hand.x);
      // How far each is still out to the side, seen from the shoulder.
      const from = at(upper), out = p => Math.atan2(lead * (p.x - from.x), from.z - p.z);
      assert.ok(out(hand) < out(elbow), `hand ${out(hand)}, elbow ${out(elbow)}`);
      last = hand;
    }
    assert.ok(widest > .9, `it reaches out ${widest}`);
    assert.ok(lead * last.x < 0, `and crosses to ${last.x}`);
  }
});

test("the bite lifts them in its teeth, shakes them and slams them down", () => {
  lay();
  enter();
  const f = r.fighterAt(0), start = r.healthOf(f);
  provoke("bite", 6.8);
  assert.ok(play(3, [], () => r.Mauling.has(r.grizzly)), "it has them");
  let highest = 0, left = Infinity, right = -Infinity, jumps = 0;
  const last = r.Position.at(f).clone();
  play(5, [() => {
    const at = r.Position.at(f);
    highest = Math.max(highest, at.y); left = Math.min(left, at.x); right = Math.max(right, at.x);
    jumps = Math.max(jumps, at.distanceTo(last)); last.copy(at);
    return r.idle();
  }], () => cues("grizzlyMaul").some(cue => cue.args[1] === "slam"));
  assert.deepEqual([...new Set(cues("grizzlyMaul").map(cue => cue.args[1]))], ["caught", "whip", "slam"]);
  assert.ok(highest > 4, `carried ${highest} high`);
  assert.ok(right - left > 2.4, `whipped across ${right - left}`);
  assert.ok(jumps < 1, `moved ${jumps} in one tick`);
  assert.ok(r.healthOf(f) < start && r.healthOf(f) > 0);
  assert.ok(play(6, [], () => !r.Knocked.has(f)), "and they get up again");
  assert.ok(r.Position.y[f] < .1);
});

test("three presses, or a partner's heavy blow, open its jaws", () => {
  lay();
  enter();
  const f = r.fighterAt(0);
  provoke("bite", 6.8);
  assert.ok(play(3, [], () => r.Mauling.has(r.grizzly)));
  play(.3);
  let ticks = 0;
  assert.ok(play(1.5, [() => ticks++ % 6 ? r.idle() : press()], () => !r.Mauling.has(r.grizzly)), "they fight free");
  assert.ok(cues("grizzlyMaul").some(cue => cue.args[1] === "escaped"));
  assert.ok(!cues("grizzlyMaul").some(cue => cue.args[1] === "slam"));
  assert.equal(state(), "reel");
  assert.ok(play(6, [], () => !r.Knocked.has(f)), "and land on the ground");
});

test("an oak stops the charge", () => {
  lay();
  enter();
  const g = r.grizzly, at = r.Position.at(r.fighterAt(0)), oak = [...r.wood.standing(at)].sort((a, b) => a.position.distanceTo(at) - b.position.distanceTo(at))[0].position;
  const away = at.clone().sub(oak).setY(0).normalize();
  // The fighter stands behind it.
  at.copy(oak).addScaledVector(away, -3).y = 0;
  provoke("charge", 16);
  r.Position.at(g).copy(oak).addScaledVector(away, 11).y = 0;
  r.Facing.yaw[g] = Math.atan2(away.x, away.z);
  r.recallGrizzly();
  const start = r.healthOf(r.fighterAt(0));
  assert.ok(play(4, [], () => cues("grizzlyOak").length), "it hits the trunk");
  assert.equal(state(), "reel");
  assert.equal(r.healthOf(r.fighterAt(0)), start);
});

test("a brawler can kill it, and it dies full of thanks", () => {
  lay();
  const hand = brawler(r, 0);
  assert.ok(play(240, [() => { r.Health.left[r.fighterAt(0)] = 100; return hand(); }], () => cues("grizzlyFell").length));
  assert.equal(cues("grizzlyVoice").at(-1).args[0], "death");
  assert.ok(cues("grizzlyWound").at(-1).args[1].dead);
  assert.ok(!r.grizzlyLives());
  play(8);
  assert.equal(cues("bossFell").length, 1);
});

test("two players fight the very same bear on every machine", () => {
  const game = lay({ players: 2, seed: 9 }), start = game.save(), inputs = [], hashes = [];
  const hands = [fidget(r, 0, 3), fidget(r, 1, 50)];
  for (let t = 0; t < 2400; t++) {
    const said = hands.map(hand => hand());
    inputs.push(said);
    r.advance(said);
    hashes.push(game.hash());
  }
  assert.ok(cues("grizzlyAttack").length > 6);
  const again = new r.Game().load(start), guess = new r.Game();
  inputs.forEach((said, t) => {
    again.enter();
    r.advance(said);
    assert.equal(again.hash(), hashes[t], `another way at tick ${t}`);
    if (t % 7) return;
    guess.copy(again).enter();
    for (let i = 0; i < 6; i++) r.advance([press(), r.idle()]);
  });
});

test("it speaks with the fairy's syllable bank, in a voice far below theirs", async () => {
  const { renderLine, scoreLine, sampleRate } = await import("../tools/fairy_voice.mjs");
  const { cues: bear } = await r.load("virtual:grizzly-speech"), { cues: fairy } = await r.load("virtual:fairy-speech");
  assert.deepEqual(Object.keys(bear).sort(), [...words.grizzlyScript.keys()].sort());
  for (const text of Object.keys(bear)) assert.ok(!(text in fairy), `the fairy says "${text}" too`);
  const line = "Please let me eat you.", pitch = delivery => scoreLine(line, delivery).reduce((sum, { hz }) => sum + hz, 0);
  assert.ok(pitch("starved") < .45 * pitch("explain"));
  assert.ok(renderLine(line, "starved").length > 1.3 * renderLine(line, "explain").length, "and it drags");
  for (const [text, delivery] of words.grizzlyScript) {
    const pcm = renderLine(text, delivery);
    assert.ok(pcm.length / sampleRate < 5.5 && pcm.some(sample => Math.abs(sample) > 2000), text);
  }
});

test("it walks and gallops on planted paws, while its back bends between hips and shoulders", () => {
  lay();
  enter();
  const g = r.grizzly, f = r.fighterAt(0), { legs, pelvis, chest, neck } = r.grizzlyRig().parts;
  const height = pair => (legs[pair].upper.getWorldPosition(r.Position.at(f).clone()).y + legs[pair + 1].upper.getWorldPosition(r.Position.at(f).clone()).y) / 2;
  const knee = ({ upper, lower, paw }) => {
    const [a, b, c] = [upper, lower, paw].map(joint => joint.getWorldPosition(r.Position.at(f).clone()));
    return a.sub(b).angleTo(c.sub(b));
  };
  const watch = tick => {
    const seen = [];
    let slip = 0, last = [];
    play(2.5, [() => {
      tick();
      const paws = legs.map(({ paw }) => paw.getWorldPosition(r.Position.at(f).clone()));
      paws.forEach((at, i) => {
        const k = g * 4 + i, down = !r.GrizzlyLegs.raised[k] && r.GrizzlyLegs.tip[k] < .02;
        if (down && last[i]?.down && seen.length > 60) slip = Math.max(slip, Math.hypot(at.x - last[i].at.x, at.z - last[i].at.z));
        last[i] = { at, down };
      });
      seen.push([height(2) - height(0), chest.rotation.x, pelvis.rotation.x, neck.rotation.x, knee(legs[0]), knee(legs[2]), chest.rotation.y]);
      return r.idle();
    }]);
    const ranges = seen[0].map((_, i) => Math.max(...seen.slice(60).map(s => s[i])) - Math.min(...seen.slice(60).map(s => s[i])));
    return { slip, ranges };
  };
  const ahead = distance => { const at = r.Position.at(g), yaw = r.Facing.yaw[g]; r.Position.at(f).set(at.x - Math.sin(yaw) * distance, 0, at.z - Math.cos(yaw) * distance); };
  const walk = watch(() => { ahead(8); r.Health.left[f] = 100; r.GrizzlyMind.timer[g] = 0; });
  assert.ok(walk.slip < .02, `a paw slips ${walk.slip}`);
  const [rise, chestBend, , nod, elbow, hind, twist] = walk.ranges;
  assert.ok(rise > .25, `hips and shoulders part by ${rise}`);
  assert.ok(chestBend > .02 && twist > .08 && nod > .08, `back ${chestBend}, twist ${twist}, neck ${nod}`);
  assert.ok(elbow > .6 && hind > .5, `elbow ${elbow}, knee ${hind}`);
});

test("nobody is safe at its flank: it gives ground, whips round and strikes", () => {
  lay();
  enter();
  const g = r.grizzly, f = r.fighterAt(0), used = new Set();
  play(30, [() => {
    const at = r.Position.at(f), x = r.Position.x[g] - at.x, z = r.Position.z[g] - at.z, l = Math.hypot(x, z) || 1, closer = l > 2.2 ? 1 : 0;
    r.Health.left[f] = 100;
    if (state() === "strike") used.add(r.GrizzlyMind.attack.of(g));
    return { ...r.idle(), x: (closer * x - .6 * z) / l * .8, z: (closer * z + .6 * x) / l * .8 };
  }]);
  assert.ok(used.size >= 3, `it strikes with ${[...used].join()}`);
});
