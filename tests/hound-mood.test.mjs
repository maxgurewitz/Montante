// What the dog does when nobody asks it to, and what it sounds like.
import assert from "node:assert/strict";
import { after, before, test } from "node:test";
import { createServer } from "vite";

let server, HoundMood, houndActs, dressHound;
before(async () => {
  server = await createServer({ appType: "custom", logLevel: "silent", server: { middlewareMode: true, hmr: false, ws: false } });
  ({ HoundMood, houndActs } = await server.ssrLoadModule("/src/view/houndMood.ts"));
  // Before any test asks the server for its own copy of three.
  ({ dressHound } = await server.ssrLoadModule("/src/livery.ts"));
});
after(() => server.close());

const peace = { state: "heel", speed: 0, apart: 1.5, pace: 0, health: 100, downed: false, over: false, danger: false, won: true, wet: false, gifts: false, collaring: false, petted: false, bitten: false };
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

test("it greets its fighter, keeps itself busy and then lies down with a grumble", () => {
  const it = dog();
  it.live(40, {});
  assert.equal(it.acts[0], "bow");
  assert.ok(new Set(it.acts).size >= 3, it.acts.join());
  assert.ok(it.heard.some(h => h.noise === "grumble" && h.time > 15 && h.time < 17));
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

test("it sits still and happy under a hand, and never lies down on them", () => {
  const it = dog();
  it.live(4, {});
  it.mood.play("yawn");
  const done = it.acts.length;
  it.live(20, { state: "pet", petted: true });
  assert.ok(it.acts.length <= done + 1 && it.mood.pose.act === undefined);
  assert.ok(it.mood.pose.joy > .9 && it.mood.pose.lie < .1);
});

test("nobody gets barked at for petting it", () => {
  for (const act of ["beg", "chase", "bow"]) {
    const it = dog();
    it.live(4, {});
    it.mood.play(act);
    it.live(.05, {});
    it.heard.length = 0;
    it.live(1, { state: "pet", speed: 2 });
    it.live(60, { state: "pet", petted: true });
    assert.deepEqual([...new Set(it.heard.map(h => h.noise))].sort(), ["grumble"], act);
    assert.ok(it.heard.length >= 10);
  }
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

test("it never says the same thing twice running, and only a dog brings its sounds along", async t => {
  // The same draws every time, so that every take has its turn in every run.
  let seed = 7, under = "rock";
  t.mock.method(Math, "random", () => (seed = seed * 16807 % 2147483647) / 2147483647);
  const { GameSound } = await server.ssrLoadModule("/src/gameSound.ts"), { default: clips } = await server.ssrLoadModule("/src/hound-voice.json");
  const at = { x: 0, z: 0 }, heard = [], loaded = [];
  const sound = new GameSound(at, () => 0, (_x, _z, mix) => Object.assign(mix, { dirt: 0, grass: 0, rock: 0, [under]: 1 }));
  Object.assign(sound, { scene: "game", muted: false, bank: {}, decode: async url => { loaded.push(url); return {}; }, context: { state: "running", currentTime: 1 } });
  sound.mixer = { play: (_group, bank, start, length) => { if (bank === sound.houndBank) heard.push([start, length]); return {}; }, stop() {} };
  sound.prepare();
  assert.ok(!loaded.some(url => /hound/.test(url)));
  sound.expectHound();
  sound.expectHound();
  await new Promise(done => setTimeout(done));
  assert.equal(loaded.filter(url => /hound/.test(url)).length, 2);
  let end = 0;
  for (const [noise, takes] of Object.entries(clips)) {
    assert.ok(takes.length >= 2, noise);
    for (const [start, length] of takes) assert.ok(start > 0 && length > .04 && length < 1.6);
    heard.length = 0;
    for (let i = 0; i < 60; i++) { sound.context.currentTime += 2; sound.hound(noise, at); }
    assert.equal(heard.length, 60);
    for (let i = 1; i < 60; i++) assert.notEqual(heard[i][0], heard[i - 1][0]);
    assert.equal(new Set(heard.map(([start]) => start)).size, takes.length);
  }
  for (const [start, length] of Object.values(clips).flat().sort((a, b) => a[0] - b[0])) { assert.ok(start >= end); end = start + length; }
  // Its feet sound like what they stand on.
  const { default: steps } = await server.ssrLoadModule("/src/hound-steps.json"), trod = [];
  sound.mixer.play = (_group, bank, start) => bank === sound.stepBank && trod.push(start);
  const treads = (ground, wet = false) => {
    trod.length = 0;
    for (let i = 0; i < 30; i++) sound.paw(at, true, 6, wet);
    assert.equal(trod.length, 30, ground);
    for (const [i, start] of trod.entries()) assert.ok(steps[ground].some(([from]) => from === start) && start !== trod[i - 1], ground);
  };
  for (const ground of ["dirt", "rock", "grass"]) { under = ground; treads(ground); }
  treads("water", true);
  sound.snowDepth = () => .005;
  treads("grass");
  sound.snowDepth = () => .12;
  treads("snow");
  // Snow is no more than a little louder, for it sounds brighter than the rest.
  const { snowSteps } = await server.ssrLoadModule("/src/gameSound.ts"), loud = [];
  sound.mixer.play = (_group, _bank, _start, _length, _at, volume) => loud.push(volume);
  const mean = depth => { sound.snowDepth = () => depth; loud.length = 0; for (let i = 0; i < 200; i++) sound.paw(at, true, 6); return loud.reduce((a, b) => a + b) / 200; };
  assert.ok(Math.abs(mean(.12) / mean(0) - snowSteps.paw) < .03);
  sound.mixer.play = (_group, bank, start) => bank === sound.stepBank && trod.push(start);
  sound.iceUnder = () => true;
  treads("ice");
});

test("each of its noises runs into the next, and it never talks over itself", async () => {
  const { GameSound } = await server.ssrLoadModule("/src/gameSound.ts");
  const at = { x: 0, z: 0 }, played = [], hushed = [];
  const sound = new GameSound(at, () => 0, (_x, _z, mix) => Object.assign(mix, { dirt: 1, grass: 0, rock: 0 })), context = { state: "running", currentTime: 1 };
  Object.assign(sound, { scene: "game", muted: false, bank: {}, houndBank: {}, stepBank: {}, hasHound: true, context });
  sound.mixer = { stop: (source, seconds) => hushed.push([source, seconds]), play(group, _bank, _start, duration, _at, volume, rate, _pan, ease) {
    const from = context.currentTime + (ease?.after ?? 0), source = { group, volume, from, until: from + duration / rate, ...ease };
    played.push(source);
    return source;
  } };
  const nose = { x: 3, z: 1 };
  sound.houndMouths.set(1, nose);
  const say = (noise, who = 1) => { const count = played.length; sound.hound(noise, at, 1, 1, who); return played[count]; };
  const grumble = say("grumble");
  assert.ok(grumble.swell > .02 && grumble.fade > .1 && !grumble.after);
  // It is heard across open ground, like the enemies, and from where its snout is.
  assert.ok(grumble.creature && grumble.follow === nose);
  // It waits for the end of that, and comes up while that dies away.
  context.currentTime = grumble.until - .5;
  const talk = say("talk");
  assert.ok(talk.from < grumble.until && talk.from > grumble.until - .2 && Math.abs(talk.swell - (grumble.until - talk.from)) < 1e-9);
  assert.equal(hushed.length, 0);
  // With so much to say already it lets it be.
  assert.equal(say("whine"), undefined);
  // A bark comes at once, and what it breaks off dies away under it.
  const bark = say("bark");
  assert.ok(!bark.after && bark.swell < .02);
  assert.equal(hushed[0][0], talk);
  assert.ok(hushed[0][1] > .1);
  // Another dog has a voice of its own.
  assert.ok(!say("grumble", 2).after);
  assert.equal(hushed.length, 1);
});

// It goes where `path` says, at 60 frames a second, and the skeleton with it.
async function walk(seconds, path, each) {
  const { HoundModel } = await server.ssrLoadModule("/src/houndModel.ts"), { HoundFeet, houndSize } = await server.ssrLoadModule("/src/houndFeet.ts");
  const { houndBones } = await server.ssrLoadModule("/src/houndSculpt.ts"), { Vector3 } = await server.ssrLoadModule("three");
  const model = new HoundModel(), feet = new HoundFeet(), soles = [["pawL", .012, -.222], ["pawR", .012, -.222], ["hockL", .020, .262], ["hockR", .020, .262]].map(([name, y, z]) => {
    const i = houndBones.findIndex(bone => bone.name === name), at = houndBones[i].at;
    return { bone: model.joints[i], sole: new Vector3(0, y - at[1], z - at[2]), height: y * houndSize };
  });
  for (let i = 0; i < seconds * 60; i++) {
    const [x, z, yaw] = path(i / 60);
    feet.update(1 / 60, x, z, yaw);
    model.root.position.set(x, 0, z);
    model.root.rotation.set(0, yaw, 0);
    model.pose({ gait: feet, leap: -1, sit: 0, crouch: 0, time: i / 60 });
    model.root.updateMatrixWorld(true);
    each(feet, soles.map(({ bone, sole, height }) => bone.localToWorld(sole.clone()).setY(bone.localToWorld(sole.clone()).y - height)), i / 60);
  }
  return feet;
}

test("it steps round to turn about, and no foot that is down slides or leaves the ground", async () => {
  const falls = [0, 0, 0, 0], last = [];
  let least = 4, slid = 0, off = 0, frames = 0;
  const feet = await walk(3, t => [0, 0, Math.min(Math.PI, 4.6 * Math.max(0, t - .2))], (feet, soles) => {
    for (const foot of feet.footfalls) falls[foot]++;
    least = Math.min(least, feet.feet.filter(({ down }) => down).length);
    feet.feet.forEach(({ down }, i) => {
      if (down && last[i]) { slid += Math.hypot(soles[i].x - last[i].x, soles[i].z - last[i].z); off = Math.max(off, frames > 60 ? Math.abs(soles[i].y) : 0); }
      last[i] = down ? soles[i] : undefined;
    });
    frames++;
  });
  for (const each of falls) assert.ok(each >= 2 && each <= 6, falls.join());
  assert.ok(least >= 1 && slid < .20 && off < .025, `${least} ${slid} ${off}`);
  // It ends up standing square.
  for (const foot of feet.feet) assert.ok(foot.down && Math.abs(foot.yaw) < .23);
});

test("its feet keep to the ground at a walk and a trot, and each is heard once in a stride", async () => {
  for (const [pace, most] of [[1, .06], [3, .25]]) {
    const last = [], falls = [0, 0, 0, 0];
    let slid = 0, seen = 0;
    const feet = await walk(4, t => [0, -pace * t, 0], (feet, soles, t) => {
      if (t < 1) return;
      for (const foot of feet.footfalls) falls[foot]++;
      feet.feet.forEach(({ down }, i) => {
        if (down && last[i]) { slid += Math.hypot(soles[i].x - last[i].x, soles[i].z - last[i].z) * 60; seen++; }
        last[i] = down ? soles[i] : undefined;
      });
    });
    assert.ok(slid / seen < most * pace, `${pace}: ${slid / seen}`);
    assert.ok(Math.max(...falls) - Math.min(...falls) <= 1 && falls[0] >= 6, falls.join());
    assert.ok(feet.speed > .9 * pace);
  }
});

test("it rears up to beg and comes down again without a jump", async () => {
  const { HoundModel } = await server.ssrLoadModule("/src/houndModel.ts"), { Vector3 } = await server.ssrLoadModule("three");
  const model = new HoundModel(), it = dog(), at = new Vector3(), heights = [];
  const show = seconds => { for (let i = 0; i < seconds * 60; i++) {
    it.live(1 / 60, {});
    model.pose({ leap: -1, sit: 1, crouch: 0, time: heights.length / 60, mood: it.mood.pose });
    model.root.updateMatrixWorld(true);
    heights.push(model.head.getWorldPosition(at).y);
  } };
  it.live(1.9, {});
  show(.5);
  it.mood.play("beg");
  show(houndActs.beg + .6);
  const low = heights[0], high = Math.max(...heights), rise = high - low;
  assert.ok(rise > .3, `${rise}`);
  let most = 0;
  for (let i = 1; i < heights.length; i++) most = Math.max(most, Math.abs(heights[i] - heights[i - 1]));
  // Half a second at least, from the ground to its hind legs.
  assert.ok(most < rise / 12, `${most} of ${rise}`);
  assert.ok(Math.abs(heights.at(-1) - low) < .12);
});

test("a hand has many ways to pet it, and moves from one to the next without a jump", async () => {
  const { Petting } = await server.ssrLoadModule("/src/petting.ts");
  const { Object3D } = await server.ssrLoadModule("three");
  const spot = (x, y, z) => { const o = new Object3D(); o.position.set(x, y, z); o.updateMatrixWorld(); return o; };
  let seed = 3;
  const petting = new Petting({ root: spot(0, 0, 1.2), bones: [{ node: new Object3D() }] },
    { head: spot(0, .75, .3), collar: spot(0, .6, .2) }, () => (seed = seed * 16807 % 2147483647) / 2147483647);
  const touches = [], sides = new Set();
  let last;
  for (let t = 0; t < 40; t += 1 / 60) {
    const { target } = petting.sample(t, 1);
    if (petting.touch !== touches.at(-1)) touches.push(petting.touch);
    if (petting.touch === "ear" || petting.touch === "neck") sides.add(petting.touch + petting.side);
    if (last) assert.ok(target.distanceTo(last) < .06, `${petting.touch}: ${target.distanceTo(last)}`);
    last = target.clone();
  }
  // Everything has had its turn before anything comes round again.
  assert.equal(touches[0], "stroke");
  assert.deepEqual(touches.slice(1, 7).sort(), ["chin", "crown", "ear", "neck", "pat", "stroke"]);
  assert.equal(sides.size, 4);
});

test("it begs from somebody on the move, not from one about to pet it", () => {
  const still = dog(), moving = dog();
  still.live(4, { gifts: true });
  assert.ok(!still.acts.includes("beg"));
  moving.live(4, { gifts: true, pace: 1 });
  assert.ok(moving.acts.includes("beg"));
});

test("each beat of its feet is heard once: four to a stride at a walk, two at a trot and a run", async () => {
  const { HoundFeet, Patter } = await server.ssrLoadModule("/src/houndFeet.ts");
  for (const [speed, beats] of [[.7, 4], [2.6, 2], [6.8, 2]]) {
    const feet = new HoundFeet(), patter = new Patter(), dt = 1 / 60, gaps = [];
    let z = 0, heard = 0, from = 0, last = 0;
    for (let i = 0; i < 600; i++) {
      feet.update(dt, 0, z -= speed * dt, 0);
      const beat = patter.beat(dt, feet.footfalls);
      if (beat !== undefined) assert.ok(feet.feet[beat].down && feet.footfalls.includes(beat));
      if (i === 120) from = feet.phase;
      if (i <= 120 || beat === undefined) continue;
      if (last) gaps.push(i - last);
      last = i; heard++;
    }
    const strides = (feet.phase - from) / (2 * Math.PI);
    assert.ok(Math.abs(heard / strides - beats) < .15, `${heard / strides} beats at ${speed} m/s`);
    assert.ok(Math.max(...gaps) - Math.min(...gaps) <= 3, `even: ${gaps}`);
  }
  assert.equal(new Patter().beat(1 / 60, []), undefined);
});

test("in a pond it stops to drink, and shakes itself only once it is out", () => {
  const it = dog();
  it.live(4, {});
  const before = it.acts.length;
  it.live(30, { wet: true });
  const there = it.acts.slice(before);
  assert.ok(there.length >= 2 && there.every(act => act === "drink"), `${there}`);
  assert.ok(it.mood.pose.lie < .01 && !it.mood.drips);
  it.live(3, {});
  assert.ok(it.acts.includes("shake"));
  const shakes = () => it.acts.filter(act => act === "shake").length;
  assert.equal(shakes(), 1);
  // Called away just as it starts, it is still wet.
  it.live(2, { wet: true });
  for (let i = 0; i < 300 && shakes() < 2; i++) it.live(1 / 60, {});
  it.live(1, { speed: 5, pace: 5 });
  assert.ok(!it.mood.drips);
  it.live(3, {});
  assert.equal(shakes(), 3);
});

test("the second fighter's dog is blond, with the same white and the same nose", async () => {
  const { HoundModel } = await server.ssrLoadModule("/src/houndModel.ts");
  const black = new HoundModel(), blond = new HoundModel();
  dressHound(black, "midnight");
  dressHound(blond, "bone");
  const [a, b] = [black, blond].map(({ mesh }) => mesh.geometry.getAttribute("pigment")), center = black.mesh.geometry.getAttribute("center");
  let coat = 0, kept = 0;
  for (let i = 0; i < a.count; i++) {
    const [x, y, z] = [center.getX(i), center.getY(i), center.getZ(i)];
    if (Math.abs(x) > .05 && y > .2 && y < .27 && Math.abs(z) < .1) { coat++; assert.ok(b.getX(i) > 4 * a.getX(i) && b.getX(i) > b.getZ(i)); }
    if (z < -.4905 && y > .4015 && black.mesh.geometry.getAttribute("finish").getY(i) < .2) { kept++; assert.equal(b.getX(i), a.getX(i)); }
  }
  assert.ok(coat > 500 && kept > 50);
});

test("it boofs, talks and grumbles more than it yaps and barks", () => {
  const it = dog();
  for (let i = 0; i < 60; i++) {
    it.live(3, { danger: true, won: false });
    it.live(1.2, { state: "hunt", speed: 7, danger: true, won: false });
    if (i % 6 === 5) { it.live(8, {}); it.live(5, { speed: 6, pace: 6 }); }
  }
  const low = it.said("boof") + it.said("grumble") + it.said("talk"), sharp = it.said("yap") + it.said("bark");
  assert.ok(sharp > 5 && low > 2 * sharp, `${low} low, ${sharp} sharp`);
  assert.ok(it.said("growl") > 5 && it.said("talk") > sharp);
});

test("its tail tells how it feels", () => {
  const it = dog(), wag = (seconds, scene) => { it.live(seconds, scene); return it.mood.pose.wag; };
  const watch = { danger: true, won: false };
  assert.ok(wag(3, watch) < .15, "stiff before a fight");
  // Proud of a bite for a moment, even with others about.
  assert.ok(wag(.5, { ...watch, bitten: true }) > .9);
  assert.ok(wag(6, { ...watch, bitten: true }) < .2);
  assert.ok(wag(1, { state: "pet", petted: true }) > .95);
  assert.ok(wag(2, { downed: true }) < .05);
  assert.ok(wag(1, watch) < .2 && wag(1, {}) > .85, "glad of a won field at once");
  // At peace it is mostly still, with a short wag now and then.
  const quiet = dog(), seen = [];
  quiet.live(12, {});
  for (let i = 0; i < 100; i++) { quiet.live(.1, {}); seen.push(quiet.mood.pose.wag); }
  assert.ok(seen.filter(w => w < .2).length > 25 && Math.max(...seen) > .3 && Math.max(...seen) < .9, seen.map(w => w.toFixed(1)).join(" "));
});
