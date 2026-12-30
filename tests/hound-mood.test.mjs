// What the dog does when nobody asks it to, and what it sounds like.
import assert from "node:assert/strict";
import { after, before, test } from "node:test";
import { createServer } from "vite";

let server, HoundMood, houndActs, houndNoise, houndNoises, houndHz;
before(async () => {
  server = await createServer({ appType: "custom", logLevel: "silent", server: { middlewareMode: true, hmr: false, ws: false } });
  ({ HoundMood, houndActs } = await server.ssrLoadModule("/src/view/houndMood.ts"));
  ({ houndNoise, houndNoises, houndHz } = await server.ssrLoadModule("/src/houndVoice.ts"));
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

test("it greets its fighter, keeps itself busy and then lies down with a sigh", () => {
  const it = dog();
  it.live(40, {});
  assert.equal(it.acts[0], "bow");
  assert.ok(new Set(it.acts).size >= 3, it.acts.join());
  assert.equal(it.said("sigh"), 1);
  assert.ok(it.mood.pose.lie > .9);
  assert.equal(it.said("growl"), 0);
});

test("it growls at whoever is close and fools about only when the field is won", () => {
  const it = dog();
  it.live(4, {});
  const done = it.acts.length;
  it.live(12, { danger: true, won: false });
  assert.ok(it.said("growl") >= 3);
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
  assert.ok(it.said("whine") >= 3 && it.mood.pose.sad > .9);
  it.live(3, { health: 0, over: true });
  assert.equal(it.said("howl"), 1);
});

test("it shakes itself dry once, pants after a run, and drops everything to follow", () => {
  const it = dog();
  it.live(3, {});
  it.live(5, { speed: 7, pace: 7, wet: true });
  it.live(3, {});
  assert.equal(it.acts.filter(a => a === "shake").length, 1);
  assert.ok(it.said("pant") >= 3);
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

test("every noise is short, clean and as loud as the others", () => {
  for (const noise of houndNoises) for (const variant of [0, 1]) {
    const data = houndNoise(noise, variant);
    let peak = 0, mean = 0;
    for (const x of data) { assert.ok(Number.isFinite(x)); peak = Math.max(peak, Math.abs(x)); mean += x / data.length; }
    assert.ok(peak > .5 && peak <= .801, `${noise} peaks at ${peak}`);
    assert.ok(Math.abs(mean) < .03, `${noise} leans ${mean}`);
    assert.ok(data.length / houndHz < 2.1);
    assert.ok(Math.abs(data[0]) < .01 && Math.abs(data.at(-1)) < .01);
  }
  assert.ok(Math.max(...Object.values(houndActs)) < 3);
});
