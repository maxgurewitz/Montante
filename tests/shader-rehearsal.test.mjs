import assert from "node:assert/strict";
import { test } from "node:test";
import { BufferGeometry, DirectionalLight, Fog, Group, InstancedBufferGeometry, InstancedMesh, Mesh, Scene, SpotLight } from "three";
import { createServer } from "vite";

test("a rehearsal shows what is hidden or empty, under the lights of the scene, and leaves no trace", async t => {
  const server = await createServer({ server: { middlewareMode: true, hmr: false, ws: false, watch: null }, appType: "custom" });
  t.after(() => server.close());
  const { reveal, understudy } = await server.ssrLoadModule("/src/rehearsal.ts");

  const empty = new InstancedBufferGeometry(), undrawn = new BufferGeometry();
  empty.instanceCount = 0;
  undrawn.setDrawRange(0, 0);
  const hidden = new Group(), idle = new InstancedMesh(new BufferGeometry(), undefined, 4), shown = new Mesh(empty);
  hidden.visible = false;
  idle.count = 0;
  shown.frustumCulled = false;
  // Two meshes share a geometry, as the rigs do.
  hidden.add(idle, shown, new Mesh(undrawn), new Mesh(undrawn));
  const look = () => [hidden.visible, idle.count, idle.frustumCulled, shown.frustumCulled, empty.instanceCount, undrawn.drawRange.count];
  const before = look(), hide = reveal(hidden);
  assert.deepEqual(look(), [true, 1, false, false, 1, Infinity]);
  hide();
  assert.deepEqual(look(), before);

  // Three builds another program for another number of lights.
  const scene = new Scene(), shaft = new Group(), lamp = new SpotLight();
  scene.fog = new Fog(0);
  shaft.visible = false;
  shaft.add(lamp);
  scene.add(new DirectionalLight(), shaft);
  const lights = () => understudy(scene).children.map(({ type }) => type);
  assert.deepEqual(lights(), ["DirectionalLight"]);
  assert.equal(understudy(scene).fog, scene.fog);
  shaft.visible = true;
  assert.deepEqual(lights(), ["DirectionalLight", "SpotLight"]);
  assert.equal(lamp.parent, shaft);
});
