import assert from "node:assert/strict";
import { after, before, test } from "node:test";
import { Vector2 } from "three";
import { createServer } from "vite";

let server, Pointer, CursorTurn, AttackCircle;
const game = Object.assign(new EventTarget(), { dataset: {} });
before(async () => {
  globalThis.window = new EventTarget();
  globalThis.document = { getElementById: () => game };
  globalThis.matchMedia = () => Object.assign(new EventTarget(), { matches: false });
  server = await createServer({ server: { middlewareMode: true, hmr: false, ws: false, watch: null }, appType: "custom" });
  ({ Pointer } = await server.ssrLoadModule("/src/pointer.ts"));
  ({ CursorTurn } = await server.ssrLoadModule("/src/cursorTurn.ts"));
  ({ AttackCircle } = await server.ssrLoadModule("/src/whirlwind.ts"));
});
after(async () => {
  await server?.close();
  for (const name of ["window", "document", "matchMedia"]) delete globalThis[name];
});

// A picture of 1000 by 500 pixels with the fighter in the middle, until he walks.
function setup() {
  const told = [], traced = [], place = { x: 0, y: 0 };
  const canvas = { setPointerCapture() {}, getBoundingClientRect: () => ({ left: 0, top: 0, width: 1000, height: 500 }) };
  const hands = {
    press: () => told.push("press"), lift: fired => told.push(fired ? "fire" : "drop"), strike() {}, refineAim() {}, startCircle() {},
    trace: (x, y, _time, aim) => traced.push({ x, y, aim: { x: aim.x, y: aim.y } }),
  };
  const cameraman = { yaw: 0, project: v => v.set(place.x / 500, -place.y / 250, 0) };
  new Pointer(canvas, { reset() {} }, hands, cameraman, { open: () => true, locked: () => false, at: () => ({ x: 0, y: 0, z: 0 }), resized() {} });
  const send = (type, button, buttons, x = 800, y = 250) =>
    canvas["on" + type]({ type, pointerId: 1, pointerType: "mouse", button, buttons, clientX: x, clientY: y, timeStamp: 0 });
  return { told, traced, place, cameraman, send };
}

test("the left button fires whatever the right one does, and the right one turns the view when the left one is up", () => {
  const { told, cameraman, send } = setup();
  send("pointerdown", 2, 2);
  send("pointermove", -1, 2, 700);
  send("pointerup", 2, 0);
  assert.deepEqual(told, []);
  assert.ok(Math.abs(cameraman.yaw - .8) < 1e-9);
  send("pointermove", -1, 0, 500);
  assert.ok(Math.abs(cameraman.yaw - .8) < 1e-9);
  cameraman.yaw = 0;
  // The browser reports a second button only as a move.
  send("pointerdown", 0, 1);
  send("pointermove", 2, 3);
  send("pointermove", -1, 3, 700);
  assert.deepEqual(told, ["press"]);
  assert.equal(cameraman.yaw, 0);
  send("pointermove", 0, 2, 700);
  assert.deepEqual(told, ["press", "fire"]);
  assert.equal(cameraman.yaw, 0);
  send("lostpointercapture", -1, 2, 700);
  // The right one is still down, and takes over from here without a jump.
  send("pointermove", -1, 2, 690);
  assert.ok(Math.abs(cameraman.yaw - .08) < 1e-9);
  send("pointermove", 0, 3);
  send("pointermove", 2, 1);
  assert.deepEqual(told, ["press", "fire", "press"]);
  send("pointerup", 0, 0);
  send("lostpointercapture", -1, 0);
  assert.deepEqual(told, ["press", "fire", "press", "fire"]);
});

test("his steps turn the aim but are no movement of the mouse", () => {
  const { traced, place, send } = setup();
  send("pointerdown", 0, 1);
  place.y = 300;
  send("pointermove", -1, 1);
  const { x, y, aim } = traced.at(-1);
  assert.ok(Math.abs(Math.atan2(y, x)) < 1e-9 && x > 0);
  assert.deepEqual(aim, { x: 300, y: -300 });
});

test("a circle of the mouse is the same circle while he walks, and walking round a resting mouse is none", () => {
  const spins = (hand, walk) => {
    const turn = new CursorTurn(), ring = new AttackCircle(), cursor = new Vector2(), fighter = new Vector2(), out = new Vector2();
    let count = 0, turned = 0, last = 0;
    for (let i = 0; i <= 40; i++) {
      const a = 2 * Math.PI * i / 40, b = walk * a;
      // He goes round the cursor, or the cursor goes round him.
      if (hand) { fighter.set(3 * i, 2 * i); cursor.set(200 * Math.cos(a), 200 * Math.sin(a)).add(fighter); }
      else { cursor.set(0, 0); fighter.set(-200 * Math.cos(b), -200 * Math.sin(b)); }
      if (!i) turn.begin(cursor, fighter);
      turn.move(cursor, fighter, out);
      const angle = Math.atan2(out.y, out.x);
      turned += Math.atan2(Math.sin(angle - last), Math.cos(angle - last));
      last = angle;
      if (ring.sample(out.x / 40, out.y / 40, i * 12)) count++;
    }
    return { count, turned };
  };
  assert.ok(spins(true, 0).count >= 1);
  assert.deepEqual(spins(false, 1), { count: 0, turned: 0 });
});
