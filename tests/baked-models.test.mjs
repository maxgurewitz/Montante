import assert from "node:assert/strict";
import { test } from "node:test";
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
  const get = await load(t), { baked, closePacks, freeze, openPacks, recordModels } = await get("/src/baked.ts");
  const { sculptHound } = await get("/src/houndSculpt.ts"), { growTree } = await get("/src/trees.ts");
  const pack = await modelPacker(freeze);
  recordModels(pack.add);
  const hound = baked("hound", sculptHound), oak = growTree(305, [new Vector3(), new Vector3()]);
  recordModels(undefined);
  t.after(closePacks);
  await openPacks([...pack.finish().values()].map(bytes => new Uint8Array(bytes)));
  assert.deepEqual(bits(baked("hound", never)), bits(hound));
  const again = growTree(305, [new Vector3(), new Vector3()]);
  assert.deepEqual(bits(again.geometry), bits(oak.geometry));
  assert.deepEqual(bits(again.shadow), bits(oak.shadow));
  assert.deepEqual(again.rings, oak.rings);
});

test("the pack keeps what is shared, whole numbers and odd values, and refuses what it can't keep", async t => {
  const get = await load(t), { baked, closePacks, freeze, openPacks, recordModels } = await get("/src/baked.ts");
  const pack = await modelPacker(freeze);
  const shape = new BufferGeometry(), spots = new BufferAttribute(new Float32Array([0, -.7391, 4095, .1234567, 0, 12]), 3);
  shape.setAttribute("position", spots).setAttribute("center", spots).setIndex([0, 1, 1]);
  shape.userData = { shadow: shape.clone(), none: undefined, list: [1.23456789, "a", null] };
  recordModels(pack.add);
  const made = baked("sample", () => ({ shape, twice: shape, hinge: new Vector3(1, 2, .3) }));
  assert.throws(() => baked("group", () => ({ group: new Group() })), /can't hold/);
  recordModels(undefined);
  t.after(closePacks);
  await openPacks([...pack.finish().values()].map(bytes => new Uint8Array(bytes)));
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

test("turns lose nothing that shows, keep their sign, and are rounded only once", async t => {
  const get = await load(t), { baked, closePacks, freeze, openPacks, recordModels } = await get("/src/baked.ts");
  const pack = await modelPacker(freeze), shape = new BufferGeometry(), list = [1, 0, 0, 0, 0, 0, 0, -1, .5, .5, .5, .5, -.5, .5, -.5, .5, Math.SQRT1_2, 0, 0, -Math.SQRT1_2];
  let seed = 7;
  const random = () => (seed = seed * 16807 % 2147483647) / 2147483647 - .5;
  for (let i = 0; i < 5000; i++) { const q = [random(), random(), random(), random()], length = Math.hypot(...q); list.push(...q.map(x => x / length)); }
  shape.setAttribute("rotation", new BufferAttribute(new Float32Array(list), 4));
  recordModels(pack.add);
  const made = baked("turned", () => shape).getAttribute("rotation").array, once = made.slice();
  assert.ok(list.every((x, i) => Math.abs(x - made[i]) < .004));
  for (let i = 0; i < made.length; i += 4) assert.ok(Math.abs(Math.hypot(...made.subarray(i, i + 4)) - 1) < 1e-6);
  baked("again", () => shape);
  assert.deepEqual(made, once);
  recordModels(undefined);
  t.after(closePacks);
  await openPacks([...pack.finish().values()].map(bytes => new Uint8Array(bytes)));
  for (const name of ["turned", "again"]) assert.deepEqual(baked(name, never).getAttribute("rotation").array, once);
});

test("a change to one animal leaves the packs of all others as they were", async t => {
  const { freeze } = await (await load(t))("/src/baked.ts");
  const shape = x => new BufferGeometry().setAttribute("position", new BufferAttribute(new Float32Array([x, 1, 2]), 3));
  const packs = async bull => {
    const pack = await modelPacker(freeze);
    for (const [name, x] of [["part/enemy0/head/0/0", bull], ["part/enemy3/head/0/0", 1], ["cyclops/head", 2], ["outfit/spine", 3], ["hound", 4]]) pack.add(name, shape(x));
    return pack.finish();
  };
  const before = await packs(5), after = await packs(6);
  assert.deepEqual([...before.keys()], ["cyclops", "enemy0", "enemy3", "fighter", "world"]);
  for (const [group, bytes] of before) assert.equal(bytes.equals(after.get(group)), group !== "enemy0", group);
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

test("packs that come later join those that are open", async t => {
  const get = await load(t), { baked, closePacks, freeze, openPacks } = await get("/src/baked.ts"), pack = await modelPacker(freeze);
  pack.add("hound", { size: 1 });
  pack.add("grizzly", { size: 2 });
  const { world, grizzly } = Object.fromEntries([...pack.finish()].map(([name, bytes]) => [name, new Uint8Array(bytes)]));
  t.after(closePacks);
  await openPacks([world]);
  t.mock.method(console, "warn", () => {});
  assert.deepEqual(baked("grizzly", () => ({ size: 3 })), { size: 3 }, "one that is needed sooner is carved");
  await openPacks([grizzly]);
  assert.deepEqual(baked("grizzly", never), { size: 2 });
  assert.deepEqual(baked("hound", never), { size: 1 });
});
