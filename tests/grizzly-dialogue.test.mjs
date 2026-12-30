// The captions of the grizzly, without a screen.
import assert from "node:assert/strict";
import { after, before, test } from "node:test";
import { Object3D, PerspectiveCamera, Vector3 } from "three";
import { createServer } from "vite";

let server, GrizzlyDialogue;
before(async () => {
  server = await createServer({ server: { middlewareMode: true, hmr: false, ws: false, watch: null }, appType: "custom" });
  ({ GrizzlyDialogue } = await server.ssrLoadModule("/src/grizzlyDialogue.ts"));
});
after(() => server?.close());

for (const thrown of [false, true])
  test(`the caption stays over the bear as it walks${thrown ? ", even when its voice comes from elsewhere" : ""}`, () => {
    const bubble = { style: { setProperty() {} }, classList: { toggle() {} }, offsetWidth: 100, offsetHeight: 30 }, heard = [];
    const dialogue = new GrizzlyDialogue(bubble, { grizzlyLine: (...args) => (heard.push(args), 4), stopGrizzlyVoice() {} });
    const camera = new PerspectiveCamera(50, 2, .1, 200);
    camera.position.set(0, 12, 30);
    camera.lookAt(0, 0, 0);
    const middle = () => { dialogue.update(1 / 60, camera, 1000, 500); return parseFloat(bubble.style.left) + 50; };
    // It speaks before it can be seen.
    let head;
    dialogue.say("Excuse me?", new Vector3(-8, 0, 0), () => head, thrown);
    const start = middle();
    head = new Object3D();
    head.position.set(0, 0, 0);
    assert.ok(Math.abs(middle() - 500) < 1);
    head.position.set(6, 0, 0);
    assert.ok(middle() > 600 && start < 400);
    if (thrown) assert.equal(heard[0][2], undefined);
    // Once it is gone, the words stay where it was.
    const last = middle();
    head = undefined;
    assert.equal(middle(), last);
  });
