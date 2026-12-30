// The voice, the tongue and the spit of the grizzly, without a screen.
import assert from "node:assert/strict";
import { after, before, test } from "node:test";
import { Group, Vector3 } from "three";
import { createServer } from "vite";

let server;
const load = path => server.ssrLoadModule(path);
before(async () => { server = await createServer({ server: { middlewareMode: true, hmr: false, ws: false, watch: null }, appType: "custom" }); });
after(() => server?.close());

const parameter = () => ({ value: 1, setTargetAtTime() {} });
function audio() {
  const node = kind => ({ kind, connect: to => to, disconnect() {}, gain: parameter(), pan: parameter(), frequency: parameter(), Q: parameter(), delayTime: parameter(), playbackRate: parameter(),
    threshold: parameter(), getFloatTimeDomainData(out) { out.fill(0); }, start() {}, stop() { this.stopped = true; } });
  return new Proxy({ currentTime: 0, sampleRate: 48000 }, { get: (own, key) => key in own ? own[key] : String(key).startsWith("create") ? (...args) => node(String(key), ...args) : undefined });
}
test("nothing cuts off words that have a caption, and they are heard from far away", async () => {
  const { SpatialMixer } = await load("/src/spatialMixer.ts"), here = { x: 0, z: 0 };
  const mixer = new SpatialMixer(audio(), {}, here, () => 0);
  // The field is full of roars.
  for (let i = 0; i < 30; i++) mixer.play("threat", {}, 0, 5, here, 2, 1);
  const far = { x: 0, z: 40 };
  assert.equal(mixer.play("threat", {}, 0, 5, far, 1.25, 1), undefined);
  const words = mixer.play("threat", {}, 0, 5, far, 1.25, 1, 0, { speech: true });
  assert.ok(words);
  for (let i = 0; i < 60; i++) mixer.play(["threat", "combat", "movement"][i % 3], {}, 0, 5, here, 3 + i, 1);
  assert.ok(!words.stopped);
});

test("words that have to wait for the recording are still spoken, with their caption", async () => {
  const { GrizzlyDialogue } = await load("/src/grizzlyDialogue.ts"), bubble = { hidden: true, style: { setProperty() {} }, classList: { toggle() {} } };
  let begin;
  const dialogue = new GrizzlyDialogue(bubble, { grizzlyLine: (_text, _from, _mouth, late) => { begin = late; return 2; }, stopGrizzlyVoice() {} });
  const { PerspectiveCamera } = await import("three"), wait = seconds => { for (let t = 0; t < seconds; t += .1) dialogue.update(.1, new PerspectiveCamera(), 800, 500); };
  dialogue.say("Excuse me?", new Vector3());
  wait(3);
  assert.ok(bubble.hidden);
  begin(2);
  assert.ok(!bubble.hidden);
  wait(1.5);
  assert.ok(!bubble.hidden);
  wait(1.5);
  assert.ok(bubble.hidden);
});

test("its tongue rolls from side to side and comes out for its lips, but not through closed teeth", async () => {
  const { GrizzlyTongue } = await load("/src/grizzlyTongue.ts"), jaw = new Group(), tongue = new GrizzlyTongue(jaw);
  const watch = () => {
    const seen = { left: 0, right: 0, out: 0, roll: 0 };
    for (let i = 0; i < 1200; i++) {
      tongue.update(1 / 60);
      const { x, z, w } = tongue.reach;
      seen.left = Math.min(seen.left, x); seen.right = Math.max(seen.right, x);
      seen.out = Math.max(seen.out, z); seen.roll = Math.max(seen.roll, Math.abs(w));
    }
    return seen;
  };
  jaw.rotation.x = -.6;
  const open = watch();
  assert.ok(open.left < -.07 && open.right > .07 && open.out > .12 && open.roll > .8, JSON.stringify(open));
  jaw.rotation.x = 0;
  watch();
  const shut = watch();
  assert.ok(shut.out < .04 && shut.right < .03, JSON.stringify(shut));
});

test("its spit hangs from its lips, swings, and falls in drops", async () => {
  const { GrizzlyDrool } = await load("/src/grizzlyDrool.ts"), head = new Group(), skull = new Group(), jaw = new Group();
  head.add(skull, jaw);
  head.scale.setScalar(2.4);
  head.position.y = 3;
  jaw.rotation.x = -.3;
  const drool = new GrizzlyDrool(skull, jaw);
  let fallen = 0, swung = 0, longest = 0;
  for (let i = 0; i < 1500; i++) {
    // It looks about, and then throws its head from side to side.
    head.rotation.y = i < 900 ? .3 * Math.sin(i / 60) : .8 * Math.sin(i / 4);
    head.updateMatrixWorld(true);
    drool.update(1 / 60);
    fallen = Math.max(fallen, drool.drops.length);
    for (const { points } of drool.threads) {
      const tip = points.at(-1), root = points[0];
      longest = Math.max(longest, tip.distanceTo(root));
      if (i > 900) swung = Math.max(swung, Math.hypot(tip.x - root.x, tip.z - root.z));
      assert.ok(points.every(p => Number.isFinite(p.x + p.y + p.z)) && tip.distanceTo(root) < 3);
    }
  }
  assert.ok(fallen > 1 && swung > .1 && longest > .5, `${fallen} ${swung} ${longest}`);
  assert.ok(drool.drops.every(({ at }) => at.y > 0));
  assert.ok(drool.mesh.geometry.getAttribute("position").data.array.every(Number.isFinite));
});
