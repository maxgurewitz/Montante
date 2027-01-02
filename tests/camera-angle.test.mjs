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

test("the other views keep their own look, and the fighter in the picture when they turn", () => {
  const { turnedTo, pitches } = view;
  for (const own of [{ height: 5.2, back: 7, pitch: 13.5 }, { height: 4.4, back: 8.6, pitch: 7 }, { height: 4.3, back: 9.6, pitch: 1.4 }]) {
    const same = turnedTo(own, own.pitch);
    for (const name of ["height", "back", "pitch"]) assert.ok(Math.abs(same[name] - own[name]) < 1e-9, name);
    for (let pitch = 0; pitch <= 52; pitch++) {
      const { height, back } = turnedTo(own, pitch), camera = new PerspectiveCamera(46, 1.8, .1, 400);
      camera.zoom = .92;
      camera.position.set(0, height, back);
      camera.rotation.x = -pitch * Math.PI / 180;
      camera.updateProjectionMatrix();
      camera.updateMatrixWorld();
      assert.ok(height > 2.5, `above the grass at ${pitch}°`);
      for (const tall of [0, 2]) assert.ok(Math.abs(new Vector3(0, tall, 0).project(camera).y) < 1, `${tall} m at ${pitch}°`);
    }
  }
});

test("a boss can be seen from any angle, with both in the picture", async () => {
  const { BossCamera, bossZoom } = await rules.load("/src/bossCamera.ts");
  for (const steady of [5, 20, 35, 52]) for (const away of [5, 12, 18]) for (const aspect of [.5, 1.8]) {
    const rig = new BossCamera(), camera = new PerspectiveCamera(46, aspect, .1, 400), target = new Vector3(0, 1, 0), player = new Vector3(), boss = new Vector3(0, 1.5, -away);
    rig.outward = true;
    rig.steady = steady;
    camera.zoom = bossZoom(aspect > 1 ? 1.28 : .74);
    camera.position.set(0, 12, 9);
    camera.updateProjectionMatrix();
    for (let i = 0; i < 400; i++) rig.follow(camera, target, player, { size: 1, cameraLandmarks(center, points) { center.copy(boss); for (const point of points) point.copy(boss); } }, 0, 0, 0, 1 / 60);
    camera.updateMatrixWorld();
    const down = -Math.asin(camera.getWorldDirection(new Vector3()).y) * 180 / Math.PI;
    assert.ok(Math.abs(down - steady) < 1.5, `${down} for ${steady}`);
    for (const at of [player, boss]) { const { x, y } = at.clone().project(camera); assert.ok(Math.abs(x) < 1 && Math.abs(y) < 1, `${steady}° at ${away} m`); }
  }
});

test("the fastest run only tilts the usual view: the fighter stays in his place, and as large", () => {
  const { turnRound, gameplayFrame: { height, back, aim, lead } } = view, at = new Vector3(4, 0, -7);
  for (const yaw of [0, 2.2]) {
    const camera = new PerspectiveCamera(46, 1.8, .1, 400), waist = () => { camera.updateMatrixWorld(); return at.clone().setY(1).project(camera); }, far = () => camera.position.distanceTo(at.clone().setY(1));
    camera.position.set(4 + back * Math.sin(yaw), height, -7 + back * Math.cos(yaw));
    camera.lookAt(4 - lead * Math.sin(yaw), aim, -7 - lead * Math.cos(yaw));
    const before = waist(), range = far();
    turnRound(camera, at, 30);
    assert.ok(waist().distanceTo(before) < 1e-6);
    assert.ok(Math.abs(far() - range) < 1e-6);
    assert.ok(Math.abs(Math.asin(-camera.getWorldDirection(new Vector3()).y) * 180 / Math.PI - 30) < 1e-6);
  }
});
