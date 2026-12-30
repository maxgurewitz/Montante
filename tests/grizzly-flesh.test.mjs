// The fat and the hair of the grizzly, without a screen.
import assert from "node:assert/strict";
import { after, before, test } from "node:test";
import { BoxGeometry, BufferGeometry, Float32BufferAttribute, Mesh, Object3D, Plane, Quaternion, Sphere, Vector3 } from "three";
import { createServer } from "vite";

let server, GrizzlyFlesh, grizzlySkeleton, grizzlySize;
before(async () => {
  server = await createServer({ server: { middlewareMode: true, hmr: false, ws: false, watch: null }, appType: "custom" });
  ({ GrizzlyFlesh } = await server.ssrLoadModule("/src/grizzlyFlesh.ts"));
  ({ grizzlySkeleton, grizzlySize } = await server.ssrLoadModule("/src/grizzlyRig.ts"));
});
after(() => server?.close());

function bear() {
  const nodes = [], rest = new Map();
  for (const { at, parent, size } of grizzlySkeleton.shapes) {
    const node = new Object3D().add(new Mesh(new BoxGeometry()));
    node.position.copy(at);
    if (size) node.scale.copy(size);
    nodes[parent]?.add(node);
    nodes.push(node);
    rest.set(node, parent < 0 ? at.clone() : rest.get(nodes[parent]).clone().add(at));
  }
  const [root, pelvis] = nodes, flesh = new GrizzlyFlesh(nodes, rest), skin = flesh.bind(pelvis, new Sphere(new Vector3(0, -.1, 0), .6));
  // The belly is the first pad.
  const sag = skin.fatSag.value[0], tick = () => { root.updateMatrixWorld(true); flesh.update(1 / 60); return sag; };
  for (let i = 0; i < 60; i++) tick();
  return { root, pelvis, flesh, skin, sag, tick };
}

test("the fat rides along at an even pace, runs on when the bear stops, and settles", () => {
  const { root, sag, tick } = bear();
  assert.ok(sag.length() < 1e-4, "it hangs where it was carved");
  for (let i = 0; i < 240; i++) { root.position.z -= 6 / 60; tick(); }
  assert.ok(sag.length() < .004, `${sag.length()} behind at an even pace`);
  let ahead = 0, back = 0;
  for (let i = 0; i < 40; i++) { tick(); ahead = Math.min(ahead, sag.z); back = Math.max(back, sag.z); }
  assert.ok(ahead < -.03, `runs on by ${ahead}`);
  assert.ok(back > .015, `and swings back by ${back}`);
  assert.ok(ahead * grizzlySize > -.4, "but never off the bone");
  for (let i = 0; i < 300; i++) tick();
  assert.ok(sag.length() < .002, "until it hangs still");
});

test("the belly sinks towards the ground when the bear stands up", () => {
  const { pelvis, sag, tick } = bear();
  for (let i = 1; i <= 360; i++) { pelvis.rotation.x = 1.24 * Math.min(1, i / 60); tick(); }
  const world = sag.clone().applyQuaternion(pelvis.getWorldQuaternion(new Quaternion()));
  assert.ok(world.y < -.01, `${world.y}`);
});

test("a blow throws the fat around it, and the hair is limp and stiff by turns", () => {
  const { root, flesh, skin, tick } = bear();
  flesh.push(root.localToWorld(new Vector3(0, .7, .1)), new Vector3(3, 0, 0), 2.8);
  let most = 0;
  for (let i = 0; i < 20; i++) most = Math.max(most, tick().x);
  assert.ok(most > .02, `${most}`);
  for (let i = 0; i < 12; i++) { root.position.z -= .05; tick(); }
  assert.ok(skin.furLoose.value.z > .05, "it trails behind");
});

test("a jump to another place does not fling anything", () => {
  const { root, sag, tick } = bear();
  root.position.set(40, 0, 12);
  assert.ok(tick().length() < 1e-6 && sag.length() < 1e-6);
});

test("a cut through the trunk opens it, though it has no plate", async () => {
  const { openedOrgan } = await server.ssrLoadModule("/src/organSpill.ts");
  const mesh = new Mesh(new BoxGeometry(1, 1, 1), { uniforms: {} });
  mesh.geometry.computeBoundingBox();
  const cap = new BufferGeometry().setAttribute("position", new Float32BufferAttribute([-.4, -.4, 0, .4, -.4, 0, 0, .5, 0], 3));
  assert.equal(openedOrgan("spine", mesh, cap, new Plane(new Vector3(0, 0, 1), 0), 0).type, "gut");
});
