import assert from "node:assert/strict";
import { after, before, test } from "node:test";
import { Vector3 } from "three";
import { brawler, openRules } from "./rules.support.mjs";

let r, heard = [];
before(async () => { r = await openRules(); ({ blastBlow: r.blastBlow } = await r.load("/src/cinderBombs.ts")); });
after(() => r?.close());

const cues = name => heard.filter(([n]) => n === name);
function lay(plan = {}) {
  const game = new r.Game().enter();
  heard = [];
  r.setInputs([r.idle()]);
  r.layRun({ players: 1, seed: 7, fixture: "cyclops", ...plan });
  r.listen((name, args) => { heard.push([name, ...args.map(a => a?.isVector3 ? a.clone() : a)]); });
  r.advance([{ ...r.idle(), acts: [{ k: "begin" }] }]);
  return game;
}
const state = () => r.Cyclops.state.of(r.cyclops), age = () => r.Cyclops.age[r.cyclops];
function play(seconds, hand, until) {
  for (let t = 0; t < Math.round(seconds * 60); t++) {
    if (until?.()) return true;
    r.advance([hand?.(t / 60) ?? r.idle()]);
  }
  return until ? until() : true;
}
// He stands in the open, with the fighter `distance` metres in front of him.
function face(distance, off = 0) {
  const f = r.fighterAt(0), at = r.Position.at(r.cyclops);
  r.Cyclops.state.set(r.cyclops, "roam");
  r.Cyclops.rest[r.cyclops] = 99;
  let best = -1, yaw = 0;
  // Somewhere without an oak in the way.
  for (let x = -9; x <= 9; x += 3) for (let z = -9; z <= 9; z += 3) for (let k = 0; k < 8; k++) {
    let clear = 0;
    const a = k * Math.PI / 4;
    while (clear < 14 && r.wood.open(x + Math.sin(a) * clear, z + Math.cos(a) * clear, 1.5)) clear += .5;
    if (clear > best) { best = clear; yaw = a; at.set(x, 0, z); }
  }
  assert.ok(best > 9);
  r.Facing.yaw[r.cyclops] = yaw;
  r.Position.at(f).set(at.x + Math.sin(yaw + off) * distance, 0, at.z + Math.cos(yaw + off) * distance);
  play(.6);
  heard = [];
  return f;
}
const attack = (move, f) => { r.beginMove(move, r.Position.at(f)); r.Cyclops.arm[r.cyclops] = 1; };
const total = move => { const { windup, strike, recover } = r.cyclopsTempo[move]; return windup + strike + recover; };
const lost = f => r.maxHealth - r.healthOf(f);

test("he sits in the clearing, gets up, and cries before he attacks", () => {
  lay();
  assert.equal(state(), "crouch");
  assert.equal(r.living.enemies.count, 0);
  assert.ok(play(5, undefined, () => state() === "roam"));
  assert.ok(cues("cyclopsVoice").some(([, cue]) => cue === "cry"));
  assert.ok(Math.abs(r.cyclopsHealth() - 44.8) < 1e-6);
});

test("in a run he is the third boss, and leaps in on the beat of the music", async () => {
  const { entranceSeconds } = await r.load("/src/fordTiming.ts");
  for (const seed of [5, 6, 7, 8]) {
    new r.Game().enter();
    heard = [];
    r.setInputs([r.idle()]);
    r.layRun({ players: 1, seed });
    r.listen((name, args) => { heard.push([name, ...args.map(a => a?.isVector3 ? a.clone() : a)]); });
    r.resume({ version: 1, seed, wave: 15, stage: "fight", health: 100, kills: 0, owned: [], defeated: ["chimera", "centipede"], lastBoss: "centipede" });
    assert.ok(r.cyclopsLives() && !r.chimeraLives() && !r.centipedeLives());
    const f = r.fighterAt(0), away = () => Math.hypot(r.Position.x[r.cyclops] - r.Position.x[f], r.Position.z[r.cyclops] - r.Position.z[f]);
    assert.ok(away() > 20, "out of sight");
    // He is heard before he is seen, and hurts nobody.
    play(4);
    assert.ok(cues("cyclopsStep").length >= 4);
    let landed = 0, t = 4;
    for (; r.cyclopsWaking() && t < 20; t += 1 / 60) {
      if (!landed && cues("cyclopsImpact").length) landed = t;
      r.advance([r.idle()]);
    }
    assert.equal(cues("cyclopsImpact")[0][1], "landing");
    assert.ok(away() > 6 && away() < 9.5, `seed ${seed}: ${away()} m away`);
    assert.ok(Math.abs(t - entranceSeconds) < .1, `${t} s`);
    assert.ok(cues("cyclopsVoice").some(([, cue]) => cue === "cry"));
    assert.equal(lost(f), 0);
    assert.equal(state(), "roam");
    // From then on his leaps are meant.
    attack("jump", f);
    play(total("jump") + .1);
    assert.ok(lost(f) > 0);
  }
});

test("the other fixtures keep their own boss", () => {
  for (const fixture of ["chimera", "centipede"]) {
    lay({ fixture });
    assert.ok(!r.cyclopsIn(), fixture);
  }
});

test("whoever stays in front of his hand is held to his eye and thrown", () => {
  lay();
  const f = face(3);
  attack("grab", f);
  assert.ok(play(2, undefined, () => r.Held.has(f)), "caught");
  const caughtAt = age();
  assert.ok(caughtAt < .2);
  play(.9);
  assert.ok(r.Position.y[f] > 2, `lifted ${r.Position.y[f]}`);
  assert.equal(lost(f), 0);
  assert.ok(play(2, undefined, () => cues("cyclopsThrew").length > 0));
  const from = r.Position.at(f).clone();
  play(1.6);
  assert.ok(!r.Held.has(f));
  assert.ok(Math.abs(lost(f) - 22) < 1, `lost ${lost(f)}`);
  assert.ok(Math.hypot(r.Position.x[f] - from.x, r.Position.z[f] - from.z) > 5, "thrown far");
  assert.ok(play(5, undefined, () => !r.Knocked.has(f)), "gets up");
  assert.ok(Math.abs(r.Position.y[f]) < .05);
});

test("three strokes open his fist", () => {
  lay();
  const f = face(3);
  attack("grab", f);
  play(2, undefined, () => r.Held.has(f));
  const out = play(1.6, t => ({ ...r.idle(), acts: t % .3 < .02 ? [{ k: "strike" }] : [] }), () => !r.Held.has(f));
  assert.ok(out, `strokes ${r.Held.strokes[f]}`);
  assert.equal(state(), "recoil");
  play(.1);
  assert.ok(Math.abs(lost(f) - 6) < 1, `lost ${lost(f)}`);
});

test("a step to the side is enough to leave his hand empty", () => {
  lay();
  const f = face(3.4);
  attack("grab", f);
  play(.5);
  const yaw = r.Facing.yaw[r.cyclops];
  play(total("grab") - .5, () => ({ ...r.idle(), x: Math.cos(yaw), z: -Math.sin(yaw) }));
  assert.equal(cues("cyclopsCaught").length, 0);
  assert.equal(lost(f), 0, JSON.stringify(cues("hurt")));
});

test("his fists crush whoever is under them, and the ring goes five metres further", () => {
  for (const [distance, damage] of [[2.8, 22], [7.4, 9], [11.5, 0]]) {
    lay();
    const f = face(distance);
    attack("fists", f);
    play(2.6);
    assert.ok(Math.abs(lost(f) - damage) < .5, `${distance} m: ${lost(f)}`);
  }
});

test("a leap clears the ring, the trunk and nothing else", () => {
  for (const [move, distance, ahead] of [["fists", 7.2, .1], ["sweep", 3, .1]]) {
    lay();
    const f = face(distance), { windup, strike } = r.cyclopsTempo[move], jump = windup + strike * (move === "sweep" ? .15 : 1) - ahead;
    attack(move, f);
    let leapt = false;
    play(2.4, t => t >= jump && !leapt ? (leapt = true, { ...r.idle(), acts: [{ k: "leap" }] }) : r.idle());
    assert.equal(lost(f), 0, move + JSON.stringify(cues("hurt")));
  }
});

test("his shadow follows until it settles, and he lands where it lies", () => {
  lay();
  let f = face(8);
  attack("jump", f);
  play(3);
  assert.ok(Math.abs(lost(f) - 28) < .5, `stood still: ${lost(f)}`);
  lay();
  f = face(8);
  attack("jump", f);
  const { windup } = r.cyclopsTempo.jump;
  const yaw = r.Facing.yaw[r.cyclops], run = () => ({ ...r.idle(), x: Math.cos(yaw), z: -Math.sin(yaw) });
  play(windup - .3);
  play(.3, run);
  play(r.jumpLock + .03, run);
  const { at, locked } = r.cyclopsShadow(), settled = at.clone();
  assert.ok(locked);
  assert.ok(r.Position.y[r.cyclops] > 3);
  play(.42, run);
  assert.ok(play(.1, undefined, () => cues("cyclopsImpact").length > 0));
  assert.ok(Math.hypot(r.Position.x[r.cyclops] - settled.x, r.Position.z[r.cyclops] - settled.z) < .3);
  play(1);
  assert.ok(lost(f) < 10, `ran: ${lost(f)}`);
});

test("his trunk covers two hundred degrees at the height of a knee", () => {
  for (const [off, distance, hit] of [[0, 3, true], [1.5, 3, true], [0, 5.4, false]]) {
    lay();
    const f = face(distance);
    attack("sweep", f);
    const at = r.Position.at(r.cyclops), yaw = r.Facing.yaw[r.cyclops];
    play(r.cyclopsTempo.sweep.windup - .05);
    r.Position.at(f).set(at.x + Math.sin(r.Facing.yaw[r.cyclops] + off) * distance, 0, at.z + Math.cos(r.Facing.yaw[r.cyclops] + off) * distance);
    play(1.1);
    assert.equal(lost(f) > 0, hit, `${off} rad, ${distance} m, ${yaw}`);
    if (hit) assert.ok(Math.abs(lost(f) - 16) < .5);
  }
});

function hit(part, damage, source = "sword", from = 0) {
  const joint = [r.cyclopsRig.parts[part]].flat()[0], point = joint.getWorldPosition(new Vector3());
  r.clearHits();
  const blow = r.blastBlow(point.clone().add(new Vector3(Math.sin(from), 0, Math.cos(from))), point);
  r.strike(r.cyclops, r.fighterAt(0), damage, blow.blow, { source, strike: r.nextStrike(), joint: joint.index, patch: [blow.patch, blow.patch] });
  r.woundCyclops();
  r.clearHits();
}
test("his eye bleeds twice as much, and he is blind from half his blood on", async () => {
  ({ blastBlow: r.blastBlow } = await r.load("/src/cinderBombs.ts"));
  lay();
  const f = face(9), all = r.cyclopsHealth();
  hit("chest", 1);
  assert.ok(Math.abs(all - r.cyclopsHealth() - 1) < 1e-4);
  hit("eye", 1);
  assert.ok(Math.abs(all - r.cyclopsHealth() - 3) < 1e-4);
  hit("eye", 10);
  assert.equal(state(), "clutch");
  assert.equal(r.Cyclops.blind[r.cyclops], 1);
  play(3.2, undefined, () => state() === "roam");
  // Standing still, nobody is there. Running gives them away.
  r.Cyclops.heardAt[r.cyclops] = -Infinity;
  const before = r.Cyclops.heard.at(r.cyclops).clone();
  r.Position.at(f).set(before.x + 6, 0, before.z);
  play(.5);
  assert.equal(r.Cyclops.heardAt[r.cyclops], -Infinity);
  play(1.2, () => ({ ...r.idle(), x: 1, z: 0 }));
  assert.ok(r.Cyclops.heardAt[r.cyclops] > 0, "heard");
});

test("a sword moves his whole body and stops nothing, and a leaping slam breaks off his attack", async () => {
  ({ blastBlow: r.blastBlow } = await r.load("/src/cinderBombs.ts"));
  const { parts } = r.cyclopsRig, watched = { head: parts.head, chest: parts.chest, foot: parts.feet[0], other: parts.feet[1] };
  const film = (part, source) => {
    lay({ study: { immortal: true } });
    attack("fists", face(3));
    play(.4);
    if (part) hit(part, 1, source);
    const frames = [];
    for (let i = 0; i < 60; i++) { play(1 / 60); frames.push(Object.fromEntries(Object.entries(watched).map(([name, joint]) => [name, joint.getWorldPosition(new Vector3())]))); }
    return { frames, state: state(), age: age() };
  };
  const still = film(), apart = (a, name) => Math.max(...a.frames.map((frame, i) => frame[name].distanceTo(still.frames[i][name])));
  for (const part of ["shins", "spine", "upperArms", "head"]) {
    const struck = film(part, "sword");
    assert.equal(struck.state, "attack", part);
    assert.ok(Math.abs(struck.age - still.age) < 1e-9, "his attack keeps its time");
    assert.ok(apart(struck, "head") > .18 && apart(struck, "head") < 1.2, `${part} ${apart(struck, "head")}`);
    assert.ok(apart(struck, "chest") > .07, `${part} ${apart(struck, "chest")}`);
    assert.ok(apart(struck, "other") < .02, "the other foot stays planted");
    assert.ok(struck.frames[59].head.distanceTo(still.frames[59].head) < .06, "and he is back where he was");
    const off = i => struck.frames[i].head.clone().sub(still.frames[i].head);
    // It never jumps from one place to another.
    for (let i = 1; i < 60; i++) assert.ok(off(i).distanceTo(off(i - 1)) < .20, `${part} ${i} ${off(i).distanceTo(off(i - 1))}`);
  }
  assert.ok(apart(film("shins", "sword"), "foot") > .1);
  assert.equal(film("shins", "slam").state, "reel");
  const f = r.fighterAt(0);
  r.Health.left[f] = r.maxHealth;
  play(1, undefined, () => state() === "roam");
  assert.equal(state(), "roam");
  assert.equal(lost(f), 0, "his fists never came down");
});

test("no blow folds an arm behind his back, whatever he is doing", async () => {
  ({ blastBlow: r.blastBlow } = await r.load("/src/cinderBombs.ts"));
  const { parts } = r.cyclopsRig, inChest = joint => parts.chest.worldToLocal(joint.getWorldPosition(new Vector3()));
  const poses = () => [0, 1].map(i => ({ elbow: inChest(parts.forearms[i]), wrist: inChest(parts.hands[i]) }));
  const film = (move, at, blow) => {
    lay({ study: { immortal: true } });
    const f = face(3);
    if (move) attack(move, f);
    play(at);
    blow?.();
    return Array.from({ length: 36 }, () => { play(1 / 60); return poses(); });
  };
  for (const [move, at] of [[undefined, .1], ["grab", .8], ["grab", 1.5], ["fists", .9], ["sweep", .7], ["sweep", 1.1], ["jump", 1.2], ["rush", .7], ["rush", 1.2]]) {
    const still = film(move, at);
    for (const part of ["shins", "upperArms", "forearms", "hands", "spine"]) for (const from of [0, 2.1, 4.2]) {
      const struck = film(move, at, () => { for (let n = 0; n < 2; n++) hit(part, 1, "sword", from + n); });
      for (const [k, arms] of struck.entries()) for (const i of [0, 1]) for (const joint of ["elbow", "wrist"]) {
        const now = arms[i][joint], then = still[k][i][joint], where = `${move} ${part} ${from} ${joint} ${i}: ${now.toArray().map(n => n.toFixed(2))} from ${then.toArray().map(n => n.toFixed(2))}`;
        assert.ok(now.z > Math.min(then.z, 0) - .42 && now.distanceTo(then) < 1.25, where);
      }
    }
  }
  // Nor does he throw one there as he reels.
  for (const from of [0, 1.6, 3.1, 4.7]) for (const arms of film("grab", .8, () => hit("shins", 3, "slam", from)).slice(12)) for (const { wrist } of arms) assert.ok(wrist.z > -.25, `reel ${from} ${wrist.toArray()}`);
});

test("a slam that meets him in the air spoils his landing, and one from a partner opens his fist", async () => {
  ({ blastBlow: r.blastBlow } = await r.load("/src/cinderBombs.ts"));
  lay();
  let f = face(6);
  attack("jump", f);
  play(r.cyclopsTempo.jump.windup + .7);
  assert.ok(r.Position.y[r.cyclops] > 1);
  hit("shins", 1, "slam");
  assert.equal(state(), "attack");
  play(.5);
  assert.equal(state(), "reel");
  assert.equal(lost(f), 0);
  assert.ok(!r.Tremor.has(r.cyclops));
  lay();
  f = face(3);
  r.Cyclops.arm[r.cyclops] = 1;
  r.seize(f);
  hit("shins", 1);
  assert.equal(state(), "hold");
  hit("shins", 1, "slam");
  assert.equal(state(), "reel");
  assert.ok(!r.Held.has(f));
});

test("the blow that blinds him heals whoever wears the amethyst, once", () => {
  for (const worn of [true, false]) {
    lay({ gifts: worn ? ["sanguine-amethyst"] : [] });
    const f = face(9);
    r.Health.left[f] = 30;
    hit("eye", 1);
    play(2);
    assert.equal(r.healthOf(f), 30, "a scratch gives nothing");
    face(9);
    hit("eye", 11);
    assert.equal(state(), "clutch");
    play(2.8);
    const healed = r.healthOf(f) - 30;
    assert.ok(worn ? healed > 1 : healed === 0, `worn ${worn}: ${healed}`);
    // He is only blinded once.
    face(9);
    r.Health.left[f] = 30;
    hit("eye", 1);
    play(2);
    assert.equal(r.healthOf(f), 30);
  }
});

test("blind, he runs at a noise, and an oak stops him", () => {
  lay();
  const f = face(9);
  r.Cyclops.blind[r.cyclops] = 1;
  r.Cyclops.heard.at(r.cyclops).copy(r.Position.at(f));
  attack("stampede", f);
  play(2.4);
  assert.ok(Math.abs(lost(f) - 22) < 1, `lost ${lost(f)}`);
  // Now a trunk is in the way.
  lay();
  face(9);
  const at = r.Position.at(r.cyclops);
  let oak;
  for (let i = 0; i < 64 && !oak; i++) {
    const a = i * Math.PI / 32, found = r.wood.firstImpact(at, Math.sin(a) * 10, Math.cos(a) * 10, 1.12);
    if (found && found.fraction > .2) oak = a;
  }
  assert.ok(oak !== undefined);
  r.Facing.yaw[r.cyclops] = oak;
  const mark = new Vector3(at.x + Math.sin(oak) * 10, 0, at.z + Math.cos(oak) * 10);
  r.Cyclops.blind[r.cyclops] = 1;
  r.Cyclops.heard.at(r.cyclops).copy(mark);
  r.beginMove("stampede", mark);
  assert.ok(play(3, undefined, () => state() === "stunned"));
  assert.ok(play(3.2, undefined, () => state() === "roam"));
});

test("he never does the same thing three times running", () => {
  assert.ok(!r.suitableMoves(3, 0, false, "grab", 2).includes("grab"));
  assert.ok(r.suitableMoves(3, 0, false, "grab", 1).includes("grab"));
  assert.ok(!r.suitableMoves(8, 0, false).includes("stampede"));
  assert.deepEqual(r.suitableMoves(8, 0, true).sort(), ["jump", "stampede"]);
});

test("when he falls only his skull stays, and then the keeper comes", () => {
  lay();
  face(9);
  hit("chest", 100);
  assert.equal(r.cyclopsHealth(), 0);
  assert.equal(r.Run.kills[r.arena], 1);
  assert.ok(r.bossFalling());
  play(r.cyclopsBareSeconds - .2);
  assert.equal(cues("bossFell").length, 0);
  assert.equal(r.cyclopsWithered(), 1);
  play(1);
  assert.equal(cues("bossFell")[0][1], "cyclops");
  assert.ok(r.cyclopsIn(), "the skull is still there");
  assert.ok(play(12, undefined, () => r.Lift.has(r.liftOf(r.fighterAt(0)))));
});

test("he can be fought with a sword from the start to the end", () => {
  lay({ study: { immortal: true } });
  const f = r.fighterAt(0), hand = brawler(r, 0, { dodge: .01 }), moves = new Set();
  let highest = 0;
  const done = play(240, () => {
    r.Health.left[f] = 100;
    if (state() === "attack") moves.add(r.Cyclops.move.of(r.cyclops));
    for (const x of [r.Position.x[r.cyclops], r.Position.z[r.cyclops], r.Position.x[f], r.Position.z[f]]) assert.ok(Number.isFinite(x));
    highest = Math.max(highest, r.Position.y[f]);
    return hand();
  }, () => r.cyclopsFallen());
  assert.ok(done, `left ${r.cyclopsHealth()}`);
  assert.ok(moves.size >= 3, [...moves].join());
  assert.ok(highest < 7);
});

test("he stays out of an ordinary run", () => {
  for (const fixture of ["", "co-op", "chimera", "centipede"]) {
    lay({ fixture });
    let bosses = 0;
    for (let wave = 5; wave <= 30; wave += 5) {
      r.Wave.number[r.arena] = wave - 1;
      r.nextWave();
      assert.equal(r.Wave.number[r.arena], wave);
      bosses += r.chimeraLives() || r.centipedeLives() ? 1 : 0;
      assert.ok(!r.cyclopsLives(), `${fixture}, wave ${wave}`);
    }
    assert.ok(bosses >= 3, `${fixture}: ${bosses} boss waves`);
  }
});

test("whoever he holds falls to the ground when something else cuts him down, blinds him or makes him reel", () => {
  for (const [name, state, at] of [["killed", "hold", .6], ["killed", "hold", 1.2], ["killed", "throw", .1], ["blinded", "hold", .6], ["reel", "hold", .6]]) {
    lay();
    const f = face(1.6), what = `${name} in ${state} at ${at}`;
    r.Cyclops.arm[r.cyclops] = 1;
    r.seize(f);
    if (state === "throw") play(r.holdSeconds + .1, undefined, () => r.Cyclops.state.of(r.cyclops) === "throw");
    play(at);
    const c = r.cyclops;
    assert.ok(r.Held.has(f), what);
    assert.ok(r.Position.y[f] > .8, `${what}: only ${r.Position.y[f]}`);
    r.Cyclops.left[c] = name === "killed" ? .5 : name === "blinded" ? r.cyclopsMaximum() / 2 + .1 : r.Cyclops.left[c];
    // A hound bites after the hits on the fighters have been dealt with.
    hit("shins", 1, name === "reel" ? "shot" : "bite");
    assert.ok(!r.Held.has(f), what);
    let highest = 0;
    play(3, undefined, () => { highest = Math.max(highest, r.Position.y[f]); return false; });
    assert.ok(r.Position.y[f] < .02, `${what}: ${r.Position.y[f]} m up`);
    assert.ok(highest < 5, what);
    // They can walk again, and right through what is left of him.
    if (name !== "killed") continue;
    play(3);
    const at0 = r.Position.at(f), bones = r.Position.at(c);
    at0.set(bones.x - 3, 0, bones.z);
    play(3, () => ({ ...r.idle(), x: 1 }));
    assert.ok(Math.abs(at0.y) < .02, what);
  }
});

test("nobody is left standing on air, however they got there", () => {
  lay();
  const f = face(9);
  r.Position.y[f] = 3;
  play(.5);
  assert.equal(r.Position.y[f], 0);
  // Even if he is gone from one moment to the next.
  lay();
  face(1.6);
  r.Cyclops.arm[r.cyclops] = 1;
  r.seize(f);
  play(.8);
  assert.ok(r.Position.y[f] > .8);
  r.dismissCyclops();
  play(1);
  assert.equal(r.Position.y[f], 0);
});

// He rushes at somebody `distance` away, who does as `plan` says. Its arguments
// are the time, how far off he is, and a way to run: 0 is straight away from him,
// and 1 is to the side of his open hand.
function rushed(distance, arm, plan) {
  lay();
  const f = face(distance), c = r.cyclops, at = r.Position.at(f), him = r.Position.at(c);
  r.beginMove("rush", at);
  r.Cyclops.arm[c] = arm;
  let way;
  play(6, t => {
    const dx = at.x - him.x, dz = at.z - him.z, yaw = Math.atan2(dx, dz);
    const run = side => {
      way ??= yaw + side * (arm ? -1 : 1) * Math.PI / 2;
      const a = side ? way : yaw;
      return { ...r.idle(), x: Math.sin(a), z: Math.cos(a) };
    };
    return plan(t, Math.hypot(dx, dz), run) ?? r.idle();
  }, () => r.Held.has(f) || state() !== "attack");
  return r.Held.has(f);
}
test("he runs down whoever stands, flees or cuts into his hand, and leaves behind whoever goes the other way, early or late", () => {
  for (const arm of [0, 1]) for (const distance of [5, 7, 10]) {
    const what = `${distance} m, hand ${arm}`;
    assert.ok(rushed(distance, arm, () => undefined), what + ": stands");
    if (distance < 10) assert.ok(rushed(distance, arm, (t, _, run) => t > .4 ? run(0) : undefined), what + ": flees");
    assert.ok(!rushed(distance, arm, (t, _, run) => t > .4 ? run(-1) : undefined), what + ": sets off away from his hand as he calls");
    if (distance === 5) continue;
    let cut = false;
    assert.ok(rushed(distance, arm, (_, near, run) => (cut ||= near < 5.5) ? run(1) : undefined), what + ": into his hand");
    for (const from of [6, 5, 4.3]) {
      cut = false;
      assert.ok(!rushed(distance, arm, (_, near, run) => (cut ||= near < from) ? run(-1) : undefined), `${what}: cuts away at ${from}`);
    }
    // He is slow to turn on them after that.
    assert.equal(state(), "roam");
    assert.ok(age() < .1);
  }
});
test("his quick grab gets whoever stands or runs on, and not who turns back or backs off in time", () => {
  for (const distance of [2.4, 3.2, 4]) for (const side of [-1, 1]) for (const [what, before, after, at, caught] of
    [["stands", 0, 0, 0, true], ["runs on", 1, 1, 0, true], ["turns back", 1, -1, .7, false], ["backs off", 0, 2, .3, false]]) {
    lay();
    const f = face(distance), c = r.cyclops, to = r.Position.at(f), him = r.Position.at(c), away = () => Math.atan2(to.x - him.x, to.z - him.z);
    const go = way => { const a = away() + (way === 2 ? 0 : side * way * Math.PI / 2); return way ? { ...r.idle(), x: Math.sin(a), z: Math.cos(a) } : r.idle(); };
    if (before) {
      // Already on the run as he begins.
      play(.5, () => go(before));
      const yaw = r.Facing.yaw[c] = away();
      to.set(him.x + distance * Math.sin(yaw), 0, him.z + distance * Math.cos(yaw));
    }
    r.beginMove("grab", to, f);
    play(1.5, t => go(t >= at ? after : before), () => r.Held.has(f));
    assert.equal(r.Held.has(f), caught, `${distance} m, side ${side}: ${what}`);
  }
});
test("he skids on after a miss, stands stunned at an oak, and a slam breaks his rush off", () => {
  lay();
  const f = face(8), c = r.cyclops, at = r.Position.at(f), him = r.Position.at(c), from = him.clone();
  attack("rush", f);
  play(3, undefined, () => him.distanceTo(from) > 1);
  // Gone, all of a sudden.
  at.set(from.x - 14 * Math.sin(r.Facing.yaw[c] + 1.4), 0, from.z - 14 * Math.cos(r.Facing.yaw[c] + 1.4));
  hit("shins", 1);
  assert.equal(state(), "attack", "a sword doesn't");
  hit("shins", 1, "slam");
  assert.equal(state(), "reel");
  lay();
  face(3);
  attack("rush", f);
  assert.ok(play(2, undefined, () => r.Cyclops.lungeAt[c] > 0));
  at.set(him.x - 9, 0, him.z);
  const lunged = him.clone();
  play(.8);
  assert.equal(state(), "attack");
  assert.ok(him.distanceTo(lunged) > 2, `${him.distanceTo(lunged)}`);
  assert.ok(cues("cyclopsImpact").some(([, kind]) => kind === "skid"));
  hit("shins", 1, "slam");
  assert.equal(state(), "attack", "he pays for the miss already");
  play(1.1);
  assert.equal(state(), "roam");
  // An oak right behind them.
  lay();
  face(3);
  let tree;
  for (let x = -30; x <= 30 && !tree; x += .5) for (let z = -30; z <= 30 && !tree; z += .5) {
    const way = r.wood.firstImpact(new Vector3(x, 0, z), 0, 7, 1.12);
    if (way && way.fraction > .5 && r.wood.open(x, z, 1.6)) tree = { x, z };
  }
  him.set(tree.x, 0, tree.z);
  r.Facing.yaw[c] = 0;
  at.set(tree.x, 0, tree.z + 11);
  attack("rush", f);
  assert.ok(play(3, undefined, () => state() === "stunned"), state());
});
test("he rushes from further off, and only while he can see", () => {
  assert.ok(r.suitableMoves(9, 0, false).includes("rush"));
  assert.ok(!r.suitableMoves(9, 0, true).includes("rush"));
  assert.ok(!r.suitableMoves(2.5, 0, false).includes("rush"));
});
