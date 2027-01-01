import assert from "node:assert/strict";
import { after, before, test } from "node:test";
import { createServer } from "vite";
import { forwardPage } from "../tools/build_forward.mjs";

let server, forwardTo, moveIn, newHome, oldHome;
before(async () => {
  server = await createServer({ server: { middlewareMode: true, hmr: false, ws: false, watch: null }, appType: "custom" });
  ({ forwardTo, moveIn, newHome, oldHome } = await server.ssrLoadModule("/src/moving.ts"));
});
after(() => server?.close());

const shelf = (things = {}) => {
  const kept = new Map(Object.entries(things));
  return { getItem: k => kept.get(k) ?? null, setItem: (k, v) => { kept.set(k, String(v)); }, key: i => [...kept.keys()][i] ?? null, get length() { return kept.size; }, all: () => Object.fromEntries(kept) };
};
const old = (path, things) => forwardTo(new URL(oldHome + path), things && shelf(things));
// Sends somebody on, and returns what the new address keeps afterwards.
const move = (things, here = {}, from = oldHome + "/") => { const there = shelf(here); assert.ok(moveIn(new URL(old("/Montante/", things)).hash, from, there)); return there.all(); };
const run = JSON.stringify({ version: 1, seed: -7, wave: 6, note: "100% “quoted” & #hashed" });

test("the old address leads to the same page at the new one", () => {
  assert.equal(old("/Montante/"), newHome + "/");
  assert.equal(old("/Montante"), newHome + "/");
  assert.equal(old("/Montante/qa/?fixture=co-op&room=HORSE", {}), newHome + "/qa/?fixture=co-op&room=HORSE");
  assert.equal(old("/Montante/music/the-ford/#theme", { "montante-run": run }), newHome + "/music/the-ford/#theme");
  // However odd the link is, it goes nowhere else.
  for (const path of ["/Montante//elsewhere.example/", "/Montante/https://elsewhere.example", "/Montante/\\\\elsewhere.example", "//elsewhere.example//x"])
    assert.equal(new URL(forwardTo(new URL(oldHome + path), undefined)).origin, newHome, path);
});

test("runs and settings come along, but no copies of whole games", () => {
  const things = { "montante-run": run, "montante-pair": "{}", "montante-room": "{1}", "montante-room-run": "{2}", "montante-browser": "{3}", "montante-volume-music": "40", "ashen-vigil-muted": "1" };
  assert.deepEqual(move({ ...things, "montante-run-now": "long", "montante-room-copy": "long", "montante-pending-recording": "x", "another-game": "x" }), { ...things, "montante-moved": "1" });
});

test("what is here already stays, and so does everything that belongs to it", () => {
  const here = { "montante-run-now": "a newer run", "montante-browser": "{}", "montante-muted": "0" };
  assert.deepEqual(move({ "montante-run": run, "montante-pair": "{}", "montante-room": "{}", "montante-room-run": "{}", "montante-muted": "1" }, here),
    { ...here, "montante-pair": "{}", "montante-moved": "1" });
});

test("a run that has ended here doesn't come back with the next visit", () => {
  const there = move({ "montante-run": run });
  delete there["montante-run"];
  assert.deepEqual(move({ "montante-run": run }, there), { "montante-moved": "1" });
});

test("only the old page can hand something over", () => {
  for (const from of ["", "https://elsewhere.example/", newHome + "/", oldHome + ".elsewhere.example/"]) assert.deepEqual(move({ "montante-run": run }, {}, from), {});
  const there = shelf();
  for (const hash of ["", "#theme"]) assert.equal(moveIn(hash, oldHome, there), false);
  for (const hash of ["#moving=", "#moving=%", "#moving=null", "#moving=3"]) assert.equal(moveIn(hash, oldHome, there), true);
  assert.deepEqual(there.all(), {});
  assert.ok(moveIn("#moving=" + encodeURIComponent(JSON.stringify({ "montante-run": { a: 1 }, other: "x" })), oldHome, there));
  assert.deepEqual(there.all(), { "montante-moved": "1" });
});

test("the page for the old address carries its script", async () => {
  const page = await forwardPage();
  assert.ok(page.includes(newHome) && page.includes("#moving=") && !page.includes("/* page.ts */"));
  assert.ok(page.length < 5000);
});
