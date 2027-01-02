import assert from "node:assert/strict";
import { after, before, test } from "node:test";
import { PerspectiveCamera, Vector3 } from "three";
import { openRules } from "./rules.support.mjs";

let rules, brow, BossCamera, bossZoom;
before(async () => {
  rules = await openRules();
  brow = await rules.load("/src/brow.ts");
  ({ BossCamera, bossZoom } = await rules.load("/src/bossCamera.ts"));
});
after(() => rules?.close());

test("the far land is painted from where the near land ends", () => {
  for (const edge of [20, 33, 42]) for (const aspect of [.5, 1.8]) for (const [height, back, pitch, yaw] of [[4.3, 9.6, 1.4, 0], [4.6, 7.5, 10, 2], [6.5, 26, 13, -1], [4.4, 8.6, 20, .5]]) {
    brow.setBrow(3, -5, edge, 1);
    const camera = new PerspectiveCamera(46, aspect, .1, 400), at = new Vector3();
    camera.position.set(3 + back * Math.sin(yaw), height, -5 + back * Math.cos(yaw));
    camera.rotation.set(-pitch * Math.PI / 180, yaw, 0, "YXZ");
    camera.zoom = .9;
    camera.updateProjectionMatrix();
    camera.updateMatrixWorld();
    // Where the highest ground stands in each column of the picture.
    const columns = new Array(40).fill(-Infinity);
    for (let way = 0; way < 2 * Math.PI; way += .004) for (let far = 1; far < 90; far += .5) {
      const x = camera.position.x + far * Math.sin(way), z = camera.position.z + far * Math.cos(way);
      at.set(x, -brow.fallAway(x, z), z).applyMatrix4(camera.matrixWorldInverse);
      if (at.z > -.5) continue;
      at.applyMatrix4(camera.projectionMatrix);
      if (Math.abs(at.x) < 1) columns[Math.floor((at.x + 1) * 20)] = Math.max(columns[Math.floor((at.x + 1) * 20)], at.y);
    }
    const lowest = Math.min(...columns), told = brow.landEnds(camera);
    assert.ok(told <= lowest + .02 && told > lowest - .12, `${told} for ${lowest}, edge ${edge}, aspect ${aspect}, pitch ${pitch}`);
  }
});

test("from the usual height nothing of it is seen, nor without a far land", () => {
  const camera = new PerspectiveCamera(46, 1.8, .1, 400);
  camera.position.set(0, 12.5, 8.4);
  camera.lookAt(0, .5, -1.1);
  camera.updateMatrixWorld();
  brow.setBrow(0, 0, 33, 0);
  assert.ok(brow.landEnds(camera) > 1.2);
  brow.setBrow(0, 0, undefined, 0);
  assert.equal(brow.landEnds(camera), Infinity);
});

test("a boss some way off stands before the far land, and one nearby on the ground", () => {
  const shown = (outward, away, aspect) => {
    const rig = new BossCamera(), camera = new PerspectiveCamera(46, aspect, .1, 400), target = new Vector3(0, 1, 0), player = new Vector3(), boss = new Vector3(0, 1.5, -away);
    rig.outward = outward;
    camera.zoom = bossZoom(aspect > 1 ? 1.28 : .74);
    camera.position.set(0, 12, 9);
    camera.updateProjectionMatrix();
    brow.setBrow(0, 0, 33, 0);
    for (let i = 0; i < 300; i++) rig.follow(camera, target, player, { size: 1, cameraLandmarks(center, points) { center.copy(boss); for (const point of points) point.copy(boss); } }, 0, 0, 0, 1 / 60);
    camera.updateMatrixWorld();
    for (const at of [boss, player]) {
      const seen = at.clone().project(camera);
      assert.ok(Math.abs(seen.x) < 1 && Math.abs(seen.y) < 1, "both stay in the picture");
    }
    return brow.landEnds(camera) < 1;
  };
  for (const aspect of [.5, 1.8]) {
    assert.equal(shown(true, 20, aspect), true);
  }
  // A tall screen sees over the edge even from above.
  assert.equal(shown(true, 6, 1.8), false);
  assert.equal(shown(false, 8, 1.8), false);
});

test("whoever is called comes at once, and takes the place of the others", () => {
  new rules.Game().enter();
  rules.setInputs([rules.idle()]);
  rules.layRun({ seed: 1, players: 1, fixture: "vista", study: { alone: true } });
  rules.call("chimera");
  assert.ok(rules.chimeraLives());
  rules.call(undefined);
  assert.ok(!rules.chimeraLives());
  assert.ok(rules.Lift.has(rules.liftOf(rules.fighterAt(0))));
  rules.call("grizzly");
  assert.ok(rules.grizzlyLives());
  assert.ok(!rules.Lift.has(rules.liftOf(rules.fighterAt(0))));
});

test("the keeper can be sent away again, and called once more", () => {
  new rules.Game().enter();
  rules.setInputs([rules.idle()]);
  rules.layRun({ seed: 1, players: 1, fixture: "vista", study: { alone: true } });
  const visit = rules.liftOf(rules.fighterAt(0));
  for (let i = 0; i < 2; i++) {
    rules.call(undefined);
    assert.ok(rules.Lift.has(visit));
    rules.dismissKeeper();
    assert.ok(!rules.Lift.has(visit));
  }
});
