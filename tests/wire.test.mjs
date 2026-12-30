// What travels between a browser and its room. The Rust half, in the server's
// own repository, is checked against the same examples.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { after, before, test } from "node:test";
import { openRules } from "./rules.support.mjs";

let r, wire;
before(async () => { r = await openRules(); wire = await r.load("/src/wire.ts"); });
after(() => r.close());

const examples = JSON.parse(readFileSync(new URL("wire-examples.json", import.meta.url), "utf8"));
const hex = bytes => Buffer.from(bytes).toString("hex"), bytesOf = text => new Uint8Array(Buffer.from(text, "hex"));
// As JSON tells it: bytes as a list, and nothing where there is nothing.
const plain = value => JSON.parse(JSON.stringify(value, (_, v) => v instanceof Uint8Array ? [...v] : v));
const real = m => m.bytes ? { ...m, bytes: new Uint8Array(m.bytes) } : m;

test("packets are written and read as both sides agreed", () => {
  for (const { says, bytes } of examples.up) {
    const { bytes: written, count } = wire.writeUp(says);
    assert.equal(hex(written), bytes);
    assert.equal(count, says.inputs.length);
    assert.deepEqual(plain(wire.readUp(bytesOf(bytes))), says);
  }
  for (const { says, bytes } of examples.down) {
    assert.equal(hex(wire.writeDown(says)), bytes);
    assert.deepEqual(plain(wire.readDown(bytesOf(bytes))), says);
    assert.throws(() => wire.readDown(bytesOf(bytes.slice(0, -2))), RangeError);
  }
});

test("messages are written and read as both sides agreed, however they are cut", () => {
  for (const [list, write, messages] of [[examples.toRoom, wire.writeToRoom, wire.messagesToRoom], [examples.fromRoom, wire.writeFromRoom, wire.messagesFromRoom]]) {
    for (const { says, bytes } of list) assert.equal(hex(write(real(says))), bytes);
    const all = bytesOf(list.map(e => e.bytes).join(""));
    for (const size of [1, 3, 7, 64, all.length]) {
      const reader = messages(), heard = [];
      for (let at = 0; at < all.length; at += size) heard.push(...reader.take(all.slice(at, at + size)));
      assert.deepEqual(plain(heard), list.map(e => e.says), `in pieces of ${size}`);
    }
  }
});

test("a packet stays small enough for any network, and says how much went in", () => {
  const view = { eye: [0, 12.5, 8.4], look: [0, .5, -1.1], fov: 46, aspect: 1.6, yaw: 0 };
  const input = r.settle({ ...r.idle(), sight: 1, view, acts: Array.from({ length: 12 }, () => ({ k: "hold", x: 1, y: 1, heading: 1 })) });
  const inputs = Array.from({ length: 12 }, (_, i) => ({ tick: 500 - i, input }));
  const { bytes, count } = wire.writeUp({ epoch: 1, confirmed: 480, heard: 490, inputs });
  assert.ok(bytes.length <= wire.packetBytes && count > 3 && count < 12);
  assert.deepEqual(wire.readUp(bytes).inputs, inputs.slice(0, count));
});

test("both machines count with the same numbers", () => {
  assert.ok(Object.is(r.settle({ ...r.idle(), x: -0 }).x, 0));
  assert.equal(r.settle({ ...r.idle(), x: .1 }).x, Math.fround(.1));
});

test("a copy of the game survives the trip", async () => {
  const state = crypto.getRandomValues(new Uint8Array(5000)), last = [{ ...r.idle(), x: .5, jump: true }, r.idle()];
  const copy = await wire.unpackCopy(await wire.packCopy({ tick: 90000, last, state }));
  assert.deepEqual(copy, { tick: 90000, last, state });
});
