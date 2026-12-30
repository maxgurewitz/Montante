// What the dog does when nobody asks it to, and what it sounds like.
import assert from "node:assert/strict";
import { after, before, test } from "node:test";
import { createServer } from "vite";

let server, HoundMood, houndActs;
before(async () => {
  server = await createServer({ appType: "custom", logLevel: "silent", server: { middlewareMode: true, hmr: false, ws: false } });
  ({ HoundMood, houndActs } = await server.ssrLoadModule("/src/view/houndMood.ts"));
});
after(() => server.close());

const peace = { state: "heel", speed: 0, apart: 1.5, pace: 0, health: 100, downed: false, over: false, danger: false, won: true, wet: false, gifts: false, collaring: false };
function dog() {
  const heard = [], acts = [];
  let seed = 7, time = 0, before;
  const mood = new HoundMood((noise, level) => heard.push({ noise, level, time }), () => (seed = seed * 16807 % 2147483647) / 2147483647);
  const live = (seconds, scene) => {
    for (let i = 0; i < seconds * 60; i++) {
      time += 1 / 60;
      mood.update(1 / 60, { ...peace, ...scene });
      if (!mood.rest) mood.roused();
      const act = mood.pose.weight > .5 ? mood.pose.act : undefined;
      if (act && act !== before) acts.push(act);
      before = act;
      for (const value of Object.values(mood.pose)) if (typeof value === "number") assert.ok(Number.isFinite(value));
    }
  };
  return { mood, heard, acts, live, said: noise => heard.filter(h => h.noise === noise).length };
}

test("it greets its fighter, keeps itself busy and then lies down with a groan", () => {
  const it = dog();
  it.live(40, {});
  assert.equal(it.acts[0], "bow");
  assert.ok(new Set(it.acts).size >= 3, it.acts.join());
  assert.equal(it.said("groan"), 1);
  assert.ok(it.mood.pose.lie > .9);
  assert.equal(it.said("growl"), 0);
});

test("it growls at whoever is close and fools about only when the field is won", () => {
  const it = dog();
  it.live(4, {});
  const done = it.acts.length;
  it.live(12, { danger: true, won: false });
  assert.ok(it.said("growl") + it.said("boof") + it.said("grumble") >= 3 && it.said("growl") >= 1);
  assert.ok(it.mood.pose.alert > .9);
  assert.ok(it.acts.length <= done + 1);
  it.live(2.5, {});
  assert.ok(["chase", "bow"].includes(it.acts.at(-1)));
});

test("it frets over a fighter who is hurt or down, and howls for one who is lost", () => {
  const it = dog();
  it.live(3, {});
  it.live(.1, { health: 70 });
  assert.equal(it.said("whine"), 1);
  it.live(8, { health: 0, downed: true });
  assert.ok(it.said("whine") + it.said("talk") >= 3 && it.mood.pose.sad > .9);
  it.live(3, { health: 0, over: true });
  assert.ok(it.acts.includes("howl") && it.said("yawn") >= 1);
});

test("it shakes itself dry once after a swim, and drops everything to follow", () => {
  const it = dog();
  it.live(3, {});
  it.live(5, { speed: 7, pace: 7, wet: true });
  it.live(3, {});
  assert.equal(it.acts.filter(a => a === "shake").length, 1);
  it.mood.play("yawn");
  const heard = it.heard.length;
  it.live(1, { speed: 2 });
  assert.equal(it.mood.pose.act, undefined);
  assert.equal(it.heard.slice(heard).filter(h => h.noise === "yawn").length, 0);
});

test("it looks at its collar, holds still for it and only then jumps for joy", () => {
  const it = dog();
  it.live(4, { state: "come", collaring: true });
  assert.deepEqual(it.acts, ["tilt"]);
  it.live(1.3, { collaring: true });
  assert.deepEqual(it.acts, ["tilt"]);
  assert.ok(it.mood.pose.joy > .9);
  it.live(1, {});
  assert.equal(it.acts.at(-1), "bow");
});

test("it never says the same thing twice running, and only a dog brings its sounds along", async () => {
  const { GameSound } = await server.ssrLoadModule("/src/gameSound.ts"), { default: clips } = await server.ssrLoadModule("/src/hound-voice.json");
  const at = { x: 0, z: 0 }, heard = [], loaded = [];
  const sound = new GameSound(at, () => 0, (_x, _z, mix) => Object.assign(mix, { dirt: 0, grass: 0, rock: 1 }));
  Object.assign(sound, { scene: "game", muted: false, bank: {}, decode: async url => { loaded.push(url); return {}; }, context: { state: "running", currentTime: 1 } });
  sound.mixer = { play: (_group, bank, start, length) => bank === sound.houndBank && heard.push([start, length]) };
  sound.prepare();
  assert.ok(!loaded.some(url => /hound/.test(url)));
  sound.expectHound();
  sound.expectHound();
  await new Promise(done => setTimeout(done));
  assert.equal(loaded.filter(url => /hound/.test(url)).length, 1);
  let end = 0;
  for (const [noise, takes] of Object.entries(clips)) {
    assert.ok(takes.length >= 2, noise);
    for (const [start, length] of takes) assert.ok(start > 0 && length > .04 && length < 1.6);
    heard.length = 0;
    for (let i = 0; i < 60; i++) sound.hound(noise, at);
    assert.equal(heard.length, 60);
    for (let i = 1; i < 60; i++) assert.notEqual(heard[i][0], heard[i - 1][0]);
    assert.equal(new Set(heard.map(([start]) => start)).size, takes.length);
  }
  for (const [start, length] of Object.values(clips).flat().sort((a, b) => a[0] - b[0])) { assert.ok(start >= end); end = start + length; }
  heard.length = 0;
  sound.paw(at, true, 6);
  assert.ok(clips.claw.some(([start]) => start === heard[0][0]));
});

test("every foot is heard once in a stride, whether it trots or runs", async () => {
  const { HoundModel } = await server.ssrLoadModule("/src/houndModel.ts");
  const model = new HoundModel(), stride = { reach: .15, leap: -1, sit: 0, crouch: 0, time: 0 };
  for (const effort of [.3, 1]) {
    const falls = [];
    for (let i = 0; i <= 600; i++) {
      model.pose({ ...stride, phase: i / 60 * 2 * Math.PI, effort });
      if (i > 60) falls.push(...model.footfalls);
    }
    for (const foot of [0, 1, 2, 3]) assert.ok(Math.abs(falls.filter(f => f === foot).length - 9) <= 1);
  }
  model.pose({ ...stride, phase: 0, effort: 0 });
  model.pose({ ...stride, phase: 3, effort: 0 });
  assert.equal(model.footfalls.length, 0);
});
