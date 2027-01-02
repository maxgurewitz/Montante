import assert from "node:assert/strict";
import { after, before, test } from "node:test";
import { openRules } from "./rules.support.mjs";

let rules, look;
const game = new EventTarget();
before(async () => {
  rules = await openRules();
  look = await rules.load("/src/titleLook.ts");
});
after(() => rules?.close());

function setup() {
  globalThis.window = new EventTarget();
  globalThis.Element = class {};
  const glance = new look.Glance(), now = { open: true }, title = new look.TitleLook(glance, game, () => now.open, () => .001);
  const send = (to, type, more) => to.dispatchEvent(Object.assign(new Event(type, { cancelable: true }), { pointerId: 1, button: 0, buttons: 1, ...more }));
  return { glance, now, send, run: (seconds, dt = 1 / 60) => { for (let t = 0; t < seconds; t += dt) title.update(dt); } };
}

test("the keys look to their own side, and stop when they are let go", () => {
  for (const [code, axis, sign] of [["KeyA", "yaw", 1], ["KeyD", "yaw", -1], ["KeyW", "pitch", 1], ["KeyS", "pitch", -1]]) {
    const { glance, send, run } = setup();
    send(window, "keydown", { code });
    run(.5);
    assert.ok(glance[axis] * sign > .1, code);
    send(window, "keyup", { code });
    run(2);
    const rest = glance[axis];
    run(1);
    assert.ok(Math.abs(glance[axis] - rest) < 1e-3, code);
  }
});

test("a drag pulls the land along, and a tap does nothing", () => {
  const { glance, send, run } = setup();
  send(game, "pointerdown", { clientX: 100, clientY: 100 });
  send(window, "pointermove", { clientX: 102, clientY: 100 });
  run(.1);
  assert.equal(glance.yaw, 0);
  send(window, "pointermove", { clientX: 200, clientY: 150 });
  run(.02);
  assert.ok(glance.yaw > .15 && glance.pitch > .05);
  send(window, "pointerup", {});
  const before = glance.yaw;
  send(window, "pointermove", { clientX: 900, clientY: 150 });
  run(3);
  assert.ok(glance.yaw - before < .6);
});

test("one gets all the way round, but not over one's head", () => {
  const { glance, send, run } = setup();
  send(window, "keydown", { code: "KeyA" });
  send(window, "keydown", { code: "KeyW" });
  run(12);
  assert.ok(Math.abs(glance.yaw) <= Math.PI + 1e-9);
  assert.equal(glance.pitch, look.reach.up);
  for (let i = 0; i < 300; i++) glance.settle(1 / 60);
  assert.ok(Math.abs(glance.yaw) < .001 && Math.abs(glance.pitch) < .001);
});

test("nothing of it counts in the game", () => {
  const { glance, now, send, run } = setup();
  send(window, "keydown", { code: "KeyA" });
  now.open = false;
  send(window, "keydown", { code: "KeyD" });
  send(game, "pointerdown", { clientX: 100, clientY: 100 });
  send(window, "pointermove", { clientX: 300, clientY: 100 });
  run(1);
  now.open = true;
  run(1);
  assert.deepEqual([glance.yaw, glance.pitch], [0, 0]);
});
