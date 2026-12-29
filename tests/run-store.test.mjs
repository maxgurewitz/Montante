import assert from "node:assert/strict";
import { after, before, beforeEach, test } from "node:test";
import { openRules } from "./rules.support.mjs";

let rules, runStore, roomStore, shelf, usual;
before(async () => {
  usual = Object.getOwnPropertyDescriptor(globalThis, "localStorage");
  rules = await openRules();
  ({ runStore } = await rules.load("/src/runStore.ts"));
  ({ roomStore } = await rules.load("/src/roomStore.ts"));
});
beforeEach(() => {
  shelf = new Map();
  Object.defineProperty(globalThis, "localStorage", { configurable: true,
    value: { getItem: k => shelf.get(k) ?? null, setItem: (k, v) => { shelf.set(k, String(v)); }, removeItem: k => { shelf.delete(k); } } });
});
after(async () => {
  if (usual) Object.defineProperty(globalThis, "localStorage", usual); else delete globalThis.localStorage;
  await rules?.close();
});

const save = { version: 1, seed: -7, wave: 6, stage: "fight", health: 42.5, kills: 31, played: 9000, owned: ["gale-gloves"], defeated: ["chimera"], lastBoss: "chimera" };
const pair = { ...save, seed: 8, partner: { health: 40, owned: [] } };
// A game with something in every corner, as nothing may be lost on the way.
const game = (n = 1) => Uint8Array.from({ length: rules.slotBytes() }, (_, i) => i * 7 * n);
const kept = kind => "montante-" + (kind === "solo" ? "run" : "pair") + "-now";
const change = (key, what) => { shelf.set(key, JSON.stringify({ ...JSON.parse(shelf.get(key)), ...what })); };

test("a run goes on from the whole game, to the last byte", () => {
  assert.equal(runStore.best("solo"), undefined);
  runStore.save("solo", save);
  runStore.keep("solo", game(), { seed: -7, played: 9001 });
  const { seed, state, save: before } = runStore.best("solo");
  assert.deepEqual([seed, before], [-7, save]);
  assert.deepEqual(state, game());
  // Before the first wave there is no checkpoint yet.
  runStore.forget("solo");
  runStore.keep("solo", game(3), { seed: 5, played: 20 });
  assert.deepEqual(runStore.best("solo"), { seed: 5, state: game(3), save: undefined });
});
test("a copy that this page can't read gives way to the checkpoint", () => {
  runStore.save("solo", save);
  const { edition } = (runStore.keep("solo", game(), { seed: -7, played: 9500 }), JSON.parse(shelf.get(kept("solo"))));
  assert.ok(runStore.best("solo").state);
  const good = shelf.get(kept("solo"));
  for (const spoiled of [{ edition: edition + 1 }, { edition: undefined }, { state: "?" }, { state: "" }, { state: undefined }, { state: btoa("short") }]) {
    shelf.set(kept("solo"), good);
    change(kept("solo"), spoiled);
    assert.deepEqual(runStore.best("solo"), { seed: -7, save }, JSON.stringify(spoiled));
  }
  for (const text of ["", "{", "null", "7", "[]"]) {
    shelf.set(kept("solo"), text);
    assert.deepEqual(runStore.best("solo"), { seed: -7, save }, text);
  }
  shelf.set(kept("solo"), good);
  runStore.spoil("solo");
  assert.deepEqual(runStore.best("solo"), { seed: -7, save });
});
test("whichever got further is the run", () => {
  // The storage had room for the checkpoint, but not for the copy after it.
  runStore.keep("solo", game(), { seed: -7, played: 8999 });
  runStore.save("solo", save);
  assert.deepEqual(runStore.best("solo"), { seed: -7, save });
  runStore.keep("solo", game(), { seed: -7, played: 9000 });
  assert.ok(runStore.best("solo").state);
});
test("runs alone, with a companion and in a room are kept apart", () => {
  runStore.save("solo", save); runStore.keep("solo", game(1), { seed: -7, played: 9500 });
  runStore.save("pair", pair); runStore.keep("pair", game(2), { seed: 8, played: 9500 });
  roomStore.keep("BCDFG", { tick: 0, last: [], state: game(4) }, { seed: 3, progress: 700, begun: true });
  assert.deepEqual(runStore.best("solo").state, game(1));
  assert.deepEqual(runStore.best("pair").state, game(2));
  assert.deepEqual(roomStore.best("BCDFG"), { holds: { seed: 3, progress: 700, begun: true }, state: game(4) });
  assert.equal(roomStore.best("GFDCB"), undefined);
  runStore.forget("solo");
  assert.equal(runStore.best("solo"), undefined);
  assert.deepEqual(runStore.best("pair"), { seed: 8, state: game(2), save: pair });
  runStore.forget("pair");
  assert.ok(roomStore.best("BCDFG"));
  // A checkpoint for one is no use to two, and the other way round.
  runStore.save("solo", pair); runStore.save("pair", save);
  assert.equal(runStore.best("solo"), undefined);
  assert.equal(runStore.best("pair"), undefined);
});
test("a browser without storage plays on without it", () => {
  const no = () => { throw new Error("denied"); };
  Object.defineProperty(globalThis, "localStorage", { configurable: true, value: { getItem: no, setItem: no, removeItem: no } });
  runStore.save("solo", save); runStore.keep("solo", game(), { seed: 1, played: 1 }); runStore.forget("solo");
  assert.equal(runStore.best("solo"), undefined);
});
test("browsers with and without the newest way to write bytes agree", () => {
  runStore.keep("solo", game(), { seed: 1, played: 1 });
  const slow = JSON.parse(shelf.get(kept("solo"))).state, had = Object.getOwnPropertyDescriptor(Uint8Array.prototype, "toBase64");
  Object.defineProperty(Uint8Array.prototype, "toBase64", { configurable: true, value() { return Buffer.from(this).toString("base64"); } });
  try {
    runStore.keep("solo", game(), { seed: 1, played: 1 });
    assert.equal(JSON.parse(shelf.get(kept("solo"))).state, slow);
  } finally { if (had) Object.defineProperty(Uint8Array.prototype, "toBase64", had); else delete Uint8Array.prototype.toBase64; }
});
