import assert from "node:assert/strict";
import { after, test } from "node:test";
import { PerspectiveCamera } from "three";
import { createServer } from "vite";

const server = await createServer({ server: { middlewareMode: true }, appType: "custom", logLevel: "silent" });
const { edges, hiddenEdge, landEnds, setBrow, sightOf } = await server.ssrLoadModule("/src/brow.ts");
after(() => server.close());
const view = (pitch, zoom = 1.28, aspect = 1.78) => {
  const camera = new PerspectiveCamera(46, aspect, .1, 400);
  camera.position.set(0, 12.5, 8.4);
  camera.rotation.set(-pitch * Math.PI / 180, 0, 0, "YXZ");
  camera.zoom = zoom;
  camera.updateProjectionMatrix();
  camera.updateMatrixWorld();
  return camera;
};

test("the edge of the land stays out of the picture, whoever looks", () => {
  setBrow(0, 0, undefined, 0);
  let edge;
  for (let i = 0; i < 600; i++) edge = hiddenEdge(view(51), edge, 1 / 60);
  assert.equal(edge, edges.usual);
  // It goes out at once as the view opens, and comes back behind it.
  for (const pitch of [45, 38, 33, 30, 27, 30, 36, 44, 51]) for (let i = 0; i < 20; i++) {
    const camera = view(pitch);
    edge = hiddenEdge(camera, edge, 1 / 60);
    if (edge !== undefined) assert.ok(landEnds(camera, edge) > 1, `pitch ${pitch}`);
  }
  assert.equal(hiddenEdge(view(5), edge, 1 / 60), undefined, "a level view has flat land");
});

test("reeds are drawn from where the land still hides them", () => {
  setBrow(0, 0, edges.usual, 0);
  assert.ok(sightOf(1.7, 27) > edges.usual + 7);
  setBrow(0, 0, 150, 0);
  assert.ok(sightOf(1.7, 27) < 52, "a wide view asks for no more than there is");
});
