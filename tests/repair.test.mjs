import assert from "node:assert/strict";
import { after, before, test } from "node:test";
import { openRules } from "./rules.support.mjs";

let rules, mayReload, repair;
before(async () => { rules = await openRules(); ({ mayReload, repair } = await rules.load("/src/repair.ts")); });
after(() => rules?.close());

// A browser that has kept what it was told, and a host that has the files by now.
const browser = (kept, host) => async (file, { cache }) => {
  if (cache === "reload") kept[file] = host(file);
  return { ok: kept[file] };
};
const atOnce = async () => {};

test("a file that wasn't there yet is asked for again, past the cache", async () => {
  const kept = { "a.js": true, "b.js": false };
  assert.equal(await repair(["a.js", "b.js"], browser(kept, () => true), atOnce), true);
  assert.deepEqual(kept, { "a.js": true, "b.js": true });
});

test("it waits for the host while the upload is still going on", async () => {
  let asked = 0;
  const kept = { "a.js": false };
  assert.equal(await repair(["a.js"], browser(kept, () => ++asked === 3), atOnce), true);
  assert.equal(kept["a.js"], true);
});

test("if every file is there, something else is wrong, and loading again wouldn't help", async () => {
  assert.equal(await repair(["a.js"], browser({ "a.js": true }, () => true), atOnce), false);
});

test("the page loads itself again three times at most, and later once more", () => {
  const kept = new Map(), store = { getItem: key => kept.get(key) ?? null, setItem: (key, value) => kept.set(key, value) };
  assert.deepEqual([0, 1, 2, 3].map(now => mayReload(now, store)), [true, true, true, false]);
  assert.equal(mayReload(200_000, store), true);
});
