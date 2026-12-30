import assert from "node:assert/strict";
import { after, before, test } from "node:test";
import * as T from "three";
import { createServer } from "vite";

let server, body, solid, EnemyWounds;
before(async () => {
  server = await createServer({ server: { middlewareMode: true, hmr: false, ws: false, watch: null }, appType: "custom", logLevel: "error" });
  body = await server.ssrLoadModule("/src/cyclopsBody.ts");
  solid = await server.ssrLoadModule("/src/solidSkin.ts");
  ({ EnemyWounds } = await server.ssrLoadModule("/src/enemyWounds.ts"));
});
after(() => server?.close());

test("a wound changes only the part that it is on", () => {
  const skin = () => {
    const geometry = new T.BufferGeometry(), at = new T.Float32BufferAttribute([0, 0, 0, .1, 0, 0, 0, .1, 0], 3);
    geometry.setAttribute("position", at);
    geometry.setAttribute("center", at);
    geometry.setAttribute("rotation", new T.Float32BufferAttribute([0, 0, 0, 1, 0, 0, 0, 1, 0, 0, 0, 1], 4));
    geometry.setAttribute("finish", new T.Float32BufferAttribute([0, 1, 0, 1, 0, 1], 2));
    geometry.computeBoundingBox();
    return geometry;
  };
  const material = () => new T.ShaderMaterial({ vertexShader: "", fragmentShader: "" });
  const trunk = new T.Mesh(skin(), material()), before = trunk.material, arm = new T.Mesh(skin(), material()), hair = new T.Mesh(skin(), material());
  const distant = new T.Mesh(skin(), before), other = [arm.material, hair.material];
  trunk.add(arm, distant);
  arm.add(hair);
  trunk.updateMatrixWorld(true);
  const v = (x, y, z) => new T.Vector3(x, y, z), point = v(0, 0, 0);
  const patch = new T.Triangle(v(-1, 0, 0), v(1, 0, 0), v(0, 0, 1)), wounds = new EnemyWounds(false, "red");
  wounds.slash(trunk, { point, travel: v(1, 0, 0), plane: new T.Plane(v(0, 1, 0), 0), speed: 20, edgeFraction: .5, edgeSide: 1, sweep: [] }, patch, patch, 1);
  assert.notEqual(trunk.material, before, "the trunk shows its wound");
  assert.equal(distant.material, trunk.material, "from far away as well");
  assert.deepEqual([arm.material, hair.material], other);
  wounds.dispose();
});

test("the hide of the Cyclops is closed except at his lips and where one patch laps over the next", () => {
  for (const { samples, corners } of body.cyclopsPatches()) {
    const edges = new Map(), n = new T.Vector3(), u = new T.Vector3(), w = new T.Vector3(), at = i => u.clone().fromArray(samples[i].at);
    let out = 0;
    for (let i = 0; i < corners.length; i += 3) {
      const [p, q, r] = corners.slice(i, i + 3), from = at(p);
      n.crossVectors(at(q).sub(from), at(r).sub(from));
      w.copy(samples[p].n).applyQuaternion(body.bindOf(samples[p].part).turn);
      if (n.dot(w) > 0) out++;
      for (const [a, b] of [[p, q], [q, r], [r, p]]) { const key = Math.min(a, b) * 1e6 + Math.max(a, b); edges.set(key, (edges.get(key) ?? 0) + 1); }
    }
    assert.ok(out / (corners.length / 3) > .995, `${out} of ${corners.length / 3} face outwards`);
    // An edge without a pair is a rim. There is none far from another patch.
    const elsewhere = body.cyclopsPatches().filter(patch => patch.samples !== samples).flatMap(patch => [...new Set(patch.corners)].map(i => patch.samples[i]));
    let loose = 0, where = [];
    for (const [key, count] of edges) {
      if (count % 2 === 0) continue;
      const [x, y, z] = samples[Math.floor(key / 1e6)].at;
      if (Math.abs(x) < .05) continue; // where his halves meet
      if (Math.abs(x) < .4 && z > .25 && Math.abs(y - body.cyclopsHeights.head - .02) < .16) continue; // his lips
      if (!elsewhere.some(({ at: [a, b, c] }) => Math.hypot(a - x, b - y, c - z) < .06)) { loose++; where.push([x, y, z].map(n => n.toFixed(2)).join()); }
    }
    assert.equal(loose, 0, `${loose} loose edges, ${where.slice(0, 5)}`);
  }
});

test("every point of his hide has one place, whichever joint draws it", () => {
  const places = new Map();
  for (const geometry of solid.skinSurfaces(() => ({ r: 0, g: 0, b: 0 })).values()) {
    const { hideAt, pulled } = geometry.attributes;
    for (let i = 0; i < hideAt.count; i++) {
      const key = [hideAt.getX(i), hideAt.getY(i), hideAt.getZ(i)].join(), pull = [pulled.getX(i), pulled.getY(i), pulled.getZ(i), pulled.getW(i)].join();
      if (places.has(key)) assert.equal(places.get(key), pull); else places.set(key, pull);
    }
  }
  assert.ok(places.size > 40000);
});

test("his skull falls to the ground once nothing holds it up, and stays there", async () => {
  const { FallingSkull } = await server.ssrLoadModule("/src/cyclopsSkull.ts"), { groundY } = await server.ssrLoadModule("/src/world.ts");
  const geometry = new T.BoxGeometry(1, 1.4, 1.2);
  geometry.setAttribute("center", geometry.getAttribute("position"));
  const head = new T.Group(), bone = new T.Mesh(geometry), skull = new FallingSkull(head, [bone]);
  head.add(bone);
  head.position.set(3, 2.6, -1);
  head.rotation.set(1.2, .7, 0);
  const lowest = () => {
    head.updateMatrixWorld(true);
    return new T.Box3().setFromObject(bone, true).min.y;
  };
  head.updateMatrixWorld(true);
  assert.equal(skull.update(1 / 60, false), 0);
  const thuds = [];
  for (let t = 0; t < 180; t++) {
    const thud = skull.update(1 / 60, true);
    if (thud) thuds.push(t);
    assert.ok(lowest() > groundY - .1, `under the ground after ${t} ticks`);
  }
  assert.equal(thuds.length, 1);
  assert.ok(thuds[0] > 15 && thuds[0] < 60);
  assert.ok(Math.abs(lowest() - groundY) < .08);
  const at = skull.at.clone();
  skull.update(1 / 60, true);
  assert.ok(at.distanceTo(skull.at) < .002, "at rest");
  // The next one still has his flesh.
  skull.update(1 / 60, false);
  assert.deepEqual(bone.position.toArray(), [0, 0, 0]);
});

test("he leaves a whole skeleton, which lies there for a while and blows away with his skull", async () => {
  const { GiantBones, boneAge } = await server.ssrLoadModule("/src/cyclopsBones.ts"), { Skeleton } = await server.ssrLoadModule("/src/corpseDecay.ts"), { groundY } = await server.ssrLoadModule("/src/world.ts");
  const scene = new T.Scene(), head = new T.Group(), neck = new T.Group(), skeletons = pool(Skeleton), bones = new GiantBones(skeletons), skull = new T.Vector3(4, .2, 3);
  head.position.set(4, 2, 2.6);
  neck.position.set(4, 2, 2.3);
  scene.add(head, neck);
  scene.updateMatrixWorld(true);
  const at = dead => bones.update(dead, dead > 1.8, head, neck, dead > 3 ? skull : undefined, scene), shown = () => scene.children.filter(({ name, visible }) => name === "Settled bones" && visible).length;
  assert.equal(at(1), 0);
  assert.equal(scene.children.length, 2);
  for (let t = 1.9; t < 10; t += .1) assert.equal(at(t), 0, `the skull is whole after ${t} s`);
  assert.equal(shown(), 1);
  const rest = scene.children.find(({ name }) => name === "Settled bones").geometry.getAttribute("rest"), box = new T.Box3().setFromBufferAttribute(rest), size = box.getSize(new T.Vector3());
  assert.ok(box.min.y > groundY - .01 && box.min.y < .12, `${box.min.y}`);
  assert.ok(size.y > 1 && size.y < 1.7 && size.z > 5 && size.x > 3, size.toArray().join());
  assert.ok(![...rest.array].some(Number.isNaN));
  let before = 0;
  for (let t = 10; t < 13; t += .1) { const worn = at(t); assert.ok(worn >= before); before = worn; }
  assert.equal(before, 1, "then the wind takes it");
  assert.equal(shown(), 0);
  assert.equal(at(18), 1);
  assert.equal(scene.children.length, 2, "nothing is left");
  assert.ok(boneAge(8) === boneAge(6), "nothing moves while they lie there");
  // The next one is alive.
  assert.equal(at(0), 0);
  assert.equal(at(2.5), 0);
  assert.ok(scene.children.length > 2);
  bones.dispose();
  assert.equal(scene.children.length, 2);
  assert.equal(skeletons.made, 1, "and it uses the same bones again");
  // One that was drawn while the game loaded, and never has to grow.
  assert.equal(rest.count, 1024);
  assert.equal(rest, skeletons.waiting[0].bones.geometry.getAttribute("rest"));
  assert.equal(skeletons.waiting.length, 1);
});

test("his lashes line both lids, longest above and towards the corners, and are all drawn from afar", async () => {
  const { CyclopsHair } = await server.ssrLoadModule("/src/cyclopsHair.ts"), { cyclopsLimbs } = await server.ssrLoadModule("/src/cyclopsBody.ts");
  const joints = { jointTurns: { value: [] }, jointPivots: { value: [] } }, camera = new T.PerspectiveCamera();
  camera.position.set(0, 0, 30);
  camera.updateMatrixWorld();
  const [upper, lower] = ["upperLid", "lowerLid"].map(part => {
    const { mesh } = new CyclopsHair(part, joints, { value: 0 }), root = mesh.geometry.getAttribute("root"), all = mesh.geometry.userData.hairs;
    mesh.onBeforeRender({ getCurrentViewport: v => v.set(0, 0, 640, 480) }, null, camera);
    assert.equal(mesh.geometry.instanceCount, all);
    const lashes = Array.from({ length: all }, (_, i) => ({ x: root.getX(i), z: root.getZ(i), long: root.getW(i) }));
    for (const { x, z } of lashes) assert.ok(Math.hypot(x, z) > cyclopsLimbs.eye, "none grows out of his eye");
    assert.ok(Math.min(...lashes.map(({ x }) => x)) < -.25 && Math.max(...lashes.map(({ x }) => x)) > .25);
    return lashes;
  });
  const mean = of => of.reduce((sum, { long }) => sum + long, 0) / of.length;
  assert.ok(upper.length > 200 && mean(upper) > 2 * mean(lower) * .9);
  assert.ok(mean(upper.filter(({ x }) => Math.abs(x) > .2)) > mean(upper.filter(({ x }) => Math.abs(x) < .1)));
});

// As the store of the dead does it, with room for as many spans.
function pool(Skeleton) {
  const waiting = [];
  return { made: 0, waiting, take() { return waiting.pop() ?? (this.made++, new Skeleton(1024)); }, give(it) { it.detach(); waiting.push(it); } };
}
test("from his death until he is dust, whoever casts his shadow finds every part of him", async () => {
  const { Cyclops } = await server.ssrLoadModule("/src/cyclops.ts"), { Skeleton } = await server.ssrLoadModule("/src/corpseDecay.ts"), skeletons = pool(Skeleton);
  const rig = new Cyclops(skeletons), scene = new T.Scene().add(rig.root), { bones } = rig, all = [...bones], casting = () => bones.filter(({ node }) => node.visible && !node.userData.castsNoShadow).length;
  rig.root.position.y = 1;
  const still = casting();
  let fewest = still, before = scene.children.length;
  for (let t = 0; t < 16; t += 1 / 30) {
    rig.dress(1 / 30, { alive: false, withered: T.MathUtils.smoothstep(t, 1.8, 3.8), dead: t });
    assert.equal(rig.bones, bones);
    assert.deepEqual(rig.bones.map(({ node }) => node), all.map(({ node }) => node));
    fewest = Math.min(fewest, casting());
    if (t > 5 && t < 8) assert.ok(casting() > 0 && casting() < 4, "only his skull still has one");
  }
  assert.equal(fewest, 0);
  assert.equal(scene.children.length, before);
  assert.equal(skeletons.made, 1);
  rig.dress(1 / 30, {});
  assert.equal(casting() >= still - 2, true, "the next one has all of his");
  rig.dispose();
});
