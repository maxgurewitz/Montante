import assert from "node:assert/strict";
import { test } from "node:test";
import { gunzipSync } from "node:zlib";
import { BufferAttribute, BufferGeometry, Group, Vector3 } from "three";
import { createServer } from "vite";
import { modelPacker } from "../tools/model_pack.mjs";

const load = async t => {
  const server = await createServer({ server: { middlewareMode: true, hmr: false, ws: false, watch: null }, appType: "custom" });
  t.after(() => server.close());
  await server.ssrLoadModule("/src/rules/stableMath.ts");
  return name => server.ssrLoadModule(name);
};
const never = () => assert.fail("it was built again");
// All the numbers of a shape, to the last bit.
const bits = ({ attributes, index, boundingBox, boundingSphere, instanceCount, userData }) => ({
  attributes: Object.fromEntries(Object.entries(attributes).map(([name, { array, itemSize, isInstancedBufferAttribute }]) => [name, { array, itemSize, isInstancedBufferAttribute }])),
  index: index?.array, box: boundingBox && [...boundingBox.min, ...boundingBox.max], ball: boundingSphere && [...boundingSphere.center, boundingSphere.radius], instanceCount, kept: Object.keys(userData),
});

test("a model from the pack is the one that the page would have built, to the last bit", async t => {
  const get = await load(t), { baked, closePack, freeze, openPack, recordModels } = await get("/src/baked.ts");
  const { sculptHound } = await get("/src/houndSculpt.ts"), { growTree } = await get("/src/trees.ts");
  const pack = await modelPacker(freeze);
  recordModels(pack.add);
  const hound = baked("hound", sculptHound), oak = growTree(305, new Vector3());
  recordModels(undefined);
  t.after(closePack);
  await openPack(new Uint8Array(gunzipSync(pack.finish())));
  assert.deepEqual(bits(baked("hound", never)), bits(hound));
  const again = growTree(305, new Vector3());
  assert.deepEqual(bits(again.geometry), bits(oak.geometry));
  assert.deepEqual(bits(again.shadow), bits(oak.shadow));
  assert.deepEqual(again.rings, oak.rings);
});

test("the pack keeps what is shared, whole numbers and odd values, and refuses what it can't keep", async t => {
  const get = await load(t), { baked, closePack, freeze, openPack, recordModels } = await get("/src/baked.ts");
  const pack = await modelPacker(freeze);
  const shape = new BufferGeometry(), spots = new BufferAttribute(new Float32Array([0, -.7391, 4095, .1234567, 0, 12]), 3);
  shape.setAttribute("position", spots).setAttribute("center", spots).setIndex([0, 1, 1]);
  shape.userData = { shadow: shape.clone(), none: undefined, list: [1.23456789, "a", null] };
  recordModels(pack.add);
  const made = baked("sample", () => ({ shape, twice: shape, hinge: new Vector3(1, 2, .3) }));
  assert.throws(() => baked("group", () => ({ group: new Group() })), /can't hold/);
  recordModels(undefined);
  t.after(closePack);
  await openPack(new Uint8Array(gunzipSync(pack.finish())));
  const back = baked("sample", never), other = baked("sample", never);
  assert.deepEqual(bits(back.shape), bits(made.shape));
  assert.equal(back.shape, back.twice);
  assert.equal(back.shape.attributes.position, back.shape.attributes.center);
  assert.equal(back.shape.attributes.position.getZ(0), 4095);
  assert.deepEqual(back.shape.userData.list, shape.userData.list);
  assert.deepEqual(back.hinge.toArray(), [1, 2, .3]);
  // Every caller gets a copy of its own, because some change theirs.
  assert.notEqual(back.shape, other.shape);
});

test("the page breathes between the parts of a long job, and draws them all in order", async t => {
  const { Pace } = await (await load(t))("/src/pace.ts");
  let looks = 0, turns = 0;
  const gl = { SYNC_GPU_COMMANDS_COMPLETE: 1, SYNC_STATUS: 2, UNSIGNALED: 3, fenceSync: () => ({}), flush() {}, deleteSync() {}, isContextLost: () => false,
    getSyncParameter: () => ++looks % 3 ? 3 : 4 };
  const timer = setInterval(() => turns++, 1), seen = [], done = [];
  t.after(() => clearInterval(timer));
  for await (const part of new Pace(gl).share(Array.from({ length: 50 }, (_, i) => i), at => done.push(at))) seen.push(...part);
  assert.deepEqual(seen, Array.from({ length: 50 }, (_, i) => i));
  assert.equal(done.at(-1), 1);
  assert.deepEqual(done, [...done].sort((a, b) => a - b));
  assert.ok(looks >= 3 * done.length && turns > 0);
});

test("a second pack adds its models to those of the first", async t => {
  const get = await load(t), { baked, closePack, freeze, openPack, recordModels } = await get("/src/baked.ts");
  t.after(closePack);
  const shapeOf = size => new BufferGeometry().setAttribute("position", new BufferAttribute(new Float32Array([0, size, .5]), 3));
  const files = [];
  for (const [name, size] of [["game", 1], ["looks", 2]]) {
    const pack = await modelPacker(freeze);
    recordModels(pack.add);
    baked("part/" + name, () => shapeOf(size));
    files.push(new Uint8Array(gunzipSync(pack.finish())));
  }
  recordModels(undefined);
  for (const file of files) await openPack(file);
  for (const [name, size] of [["game", 1], ["looks", 2]]) assert.equal(baked("part/" + name, never).attributes.position.getY(0), size);
});
