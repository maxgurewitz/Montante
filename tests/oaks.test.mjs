import assert from "node:assert/strict";
import { after, before, test } from "node:test";
import { Scene, Triangle, Vector3 } from "three";
import { openRules } from "./rules.support.mjs";

let r, scene, trees, readRow, dayNight, winter, bladeBlow, season;
before(async () => {
  r = await openRules();
  const { TreeField } = await r.load("/src/trees.ts");
  ({ readRow } = await r.load("/src/rules/columns.ts"));
  ({ dayNight } = await r.load("/src/dayNight.ts"));
  ({ winter } = season = await r.load("/src/season.ts"));
  ({ bladeBlow } = await r.load("/src/sever.ts"));
  trees = new TreeField(scene = new Scene(), 0);
  trees.update(new Vector3());
});
after(async () => { await r?.close(); });
const eye = new Vector3(0, 12.5, 8.4);

test("a new crown grows on the very same trunk", () => {
  const old = trees.slots.map(({ model }) => model.rings.map(({ center, radius }) => [...center.toArray(), radius]));
  const places = trees.slots.map(({ mesh }) => mesh.matrix.toArray());
  trees.renew(true);
  assert.deepEqual(trees.slots.map(({ model }) => model.rings.map(({ center, radius }) => [...center.toArray(), radius])), old);
  assert.deepEqual(trees.slots.map(({ mesh }) => mesh.matrix.toArray()), places);
  for (const { leaves, mesh, litter } of trees.slots) {
    assert.equal(leaves.mesh.parent, mesh);
    assert.equal(litter.mesh.parent, scene);
    assert.ok(!leaves.mesh.material.transparent && !/discard|gl_FragDepth/.test(leaves.mesh.material.fragmentShader));
  }
});

test("a crown is full, and no leaf hangs low enough to hide a fight", () => {
  for (const { model: { foliage: { sprigs } } } of trees.slots) {
    assert.ok(sprigs.length > 2500 && sprigs.length < 6000, String(sprigs.length));
    assert.ok(Math.min(...sprigs.map(s => s.at.y)) > 1.9);
    for (const { at, turn, normal } of sprigs) assert.ok([...at.toArray(), ...turn.toArray(), ...normal.toArray()].every(Number.isFinite));
  }
});

test("the sun lights the side it stands on, and the light follows it", () => {
  const { leaves, model: { foliage: { sprigs } }, mesh } = trees.slots[0], seen = () => leaves.mesh.geometry.getAttribute("sunlight");
  const sides = () => {
    leaves.light(true);
    const key = dayNight.uniform.value.direction, sum = [0, 0], n = [0, 0], p = new Vector3(), middle = new Vector3(.2, 4.3, 0).applyMatrix4(mesh.matrixWorld);
    sprigs.forEach(({ at }, i) => {
      const side = p.copy(at).applyMatrix4(mesh.matrixWorld).sub(middle).dot(key) > 0 ? 0 : 1;
      sum[side] += seen().getX(i); n[side]++;
    });
    return sum[0] / n[0] / (sum[1] / n[1]);
  };
  for (const hour of [8, 12, 16]) { dayNight.setHour(hour); assert.ok(sides() > 1.8, `${hour}: ${sides()}`); }
  assert.equal(leaves.light(), false);
  dayNight.setHour(9);
  assert.equal(leaves.light(), true);
});

test("the wind leans on the oaks, and a farther crown is drawn with fewer leaves", () => {
  trees.breathe(3, eye);
  const [near] = trees.slots, lean = near.canopy.flex.value.clone();
  assert.ok(lean.length() > .01 && lean.length() < .3);
  trees.breathe(4.2, eye);
  assert.ok(lean.sub(near.canopy.flex.value).length() > .002);
  const { geometry } = near.leaves.mesh, much = () => geometry.instanceCount * geometry.drawRange.count;
  near.leaves.thin(6); const close = much();
  near.leaves.thin(16); const usual = much();
  near.leaves.thin(60);
  assert.ok(close > 1.5 * usual && usual > 1.5 * much());
});

test("a bare oak shows all of its twigs, and a full one leaves most of them out", () => {
  const { model } = trees.slots[0];
  trees.breathe(5, eye);
  const full = model.geometry.instanceCount;
  winter.cover.value = 1;
  try { trees.breathe(5, eye); } finally { winter.cover.value = 0; }
  assert.equal(model.geometry.instanceCount, model.leafStart);
  assert.ok(full < model.leafStart, `${full} of ${model.leafStart}, ${model.twigs} twigs`);
});

test("an oak is bare before the change of season is over, however far off it stands", () => {
  const turn = new season.SeasonTurn();
  turn.settle("autumn");
  try {
    turn.begin("winter", 0, 0);
    for (const reach of [0, 5, 9, 14, 40, 70]) {
      turn.hold(0);
      assert.ok(season.leafFallAge(reach, 0) <= 0, "none has fallen when it begins");
      turn.hold(season.turnSeconds);
      assert.ok(season.leafFallAge(reach, 0) > 12.4, String(season.leafFallAge(reach, 0)));
    }
    // Every gust is felt, and the air is still again at the end.
    for (const at of season.fallGusts) assert.ok(season.fallGust(at + .55) > .55);
    assert.ok(season.fallGust(12) < .001);
  } finally { turn.reset(); }
  assert.ok(season.fallGust(season.leafFallAge(0, 0)) < .001);
});

test("the crown comes down with the tree, and the old oaks come back unharmed", () => {
  new r.Game().enter();
  r.setInputs([r.idle()]);
  r.layRun({ seed: 7189, players: 1, fixture: "monkey", study: { alone: true } });
  trees.reset(r.Run.seed[r.arena], false);
  r.listen((name, args) => { if (name === "bark") trees.bite(...args); });
  trees.update(new Vector3());
  const slot = trees.slots.find(s => s.key === "0,0"), { x, z } = slot.mesh.position, f = r.fighterAt(0), struck = r.Sword.trees;
  const a = new Triangle(new Vector3(x - .7, 1, z - .8), new Vector3(x + .65, 1, z - .8), new Vector3(x + .65, 1, z + .8)), b = new Triangle(a.a.clone(), a.c.clone(), new Vector3(x - .7, 1, z + .8));
  let last;
  for (let i = 0; i < 3; i++) { struck.clear(f); last = r.wood.strike(a, b, 1, point => bladeBlow(a, b, point, 1 / 60), () => true, struck, f); trees.show(r.scarred.list().map(e => readRow(r.Scarred, e))); }
  assert.equal(last, "felled");
  assert.equal(slot.leaves.mesh.parent, slot.top.mesh);
  assert.ok(slot.leaves.mesh.material.uniforms.cutPlane.value.y > .5);
  assert.equal(slot.litter.mesh.material.uniforms.standing.value, 0);
  trees.tick(.6, .6);
  const fresh = scene.getObjectByName("Falling new leaves"), old = scene.getObjectByName("Falling leaves");
  assert.ok(fresh.visible && !old.visible && fresh.geometry.instanceCount > 10);

  trees.renew(false);
  assert.equal(slot.leaves, undefined);
  assert.ok(!scene.getObjectByName("Oak leaves") && !scene.getObjectByName("Fallen leaves") && !fresh.visible);
  trees.show(r.scarred.list().map(e => readRow(r.Scarred, e)));
  assert.ok(slot.top, "it is still felled");
  assert.equal(trees.slots.find(s => s !== slot).canopy.flex.value.length(), 0);
});
