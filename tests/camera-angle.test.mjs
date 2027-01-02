import assert from "node:assert/strict";
import { after, before, test } from "node:test";
import { PerspectiveCamera, Vector3 } from "three";
import { openRules } from "./rules.support.mjs";

let rules, view;
before(async () => {
  globalThis.matchMedia ??= () => ({ matches: false, addEventListener() {} });
  rules = await openRules();
  view = await rules.load("/src/view/cameraman.ts");
});
after(() => rules?.close());

test("the two ends are the usual view and the one over the land", () => {
  const { frameAt, gameplayFrame, pitches } = view, usual = frameAt(pitches.usual), level = frameAt(pitches.level);
  for (const name of ["height", "back", "aim", "lead"]) assert.ok(Math.abs(usual[name] - gameplayFrame[name]) < 1e-9, name);
  assert.equal(usual.level, 0);
  assert.equal(level.level, 1);
  assert.ok(level.height < 4.4);
});

test("the whole fighter stays in the picture at every angle", () => {
  const { frameAt, pitches } = view;
  for (const [aspect, zoomed, open] of [[1.8, 1.28, .88], [.46, .74, .74]]) for (let i = 0; i <= 50; i++) {
    const { height, back, aim, lead, level } = frameAt(pitches.usual + (pitches.level - pitches.usual) * i / 50);
    const camera = new PerspectiveCamera(46, aspect, .1, 400);
    camera.zoom = zoomed + (open - zoomed) * level;
    camera.position.set(0, height, back);
    camera.lookAt(0, aim, -lead);
    camera.updateProjectionMatrix();
    camera.updateMatrixWorld();
    for (const tall of [0, 2]) assert.ok(Math.abs(new Vector3(0, tall, 0).project(camera).y) < .92, `${tall} m at step ${i}, aspect ${aspect}`);
  }
});
