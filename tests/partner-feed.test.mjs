// What one player's machine tells the other's.
import assert from "node:assert/strict";
import { after, before, test } from "node:test";
import { fileURLToPath } from "node:url";
import { createServer } from "vite";

let vite, wire, PartnerFeed, T;
before(async () => {
  vite = await createServer({ root: fileURLToPath(new URL("..", import.meta.url)), logLevel: "error", appType: "custom",
    server: { middlewareMode: true, hmr: false, watch: null, ws: false } });
  wire = await vite.ssrLoadModule("/src/wire.ts");
  ({ PartnerFeed } = await vite.ssrLoadModule("/src/partnerFeed.ts"));
  T = await import("three");
});
after(() => vite.close());

test("the partner moves smoothly however unevenly the reports arrive", () => {
  const feed = new PartnerFeed(), arrivals = [];
  // A steady walk, reported every 33 ms and delayed by up to 60 ms.
  let previous = 0;
  for (let t = 0; t < 5000; t += 33) { previous = Math.max(previous, t + 40 + 60 * Math.abs(Math.sin(t * 1.7))); arrivals.push([previous, [t, t * 5]]); }
  let place, slowest = Infinity, fastest = 0, late = 0;
  for (let now = 0; now < 5000; now += 1000 / 60) {
    while (arrivals[0]?.[0] <= now) feed.push(arrivals.shift()[1]);
    const view = feed.play(1 / 60);
    if (!view) continue;
    const at = view.from[1] + (view.to[1] - view.from[1]) * view.t;
    if (now > 1000) {
      const pace = (at - place) / (1000 / 60) / 5;
      slowest = Math.min(slowest, pace); fastest = Math.max(fastest, pace); late = Math.max(late, now - at / 5);
    }
    place = at;
  }
  assert.ok(slowest > .7 && fastest < 1.4, `pace ran from ${slowest} to ${fastest}`);
  assert.ok(late < 260, `${late} ms late`);
});

test("a partner who reloads the page is picked up at once", () => {
  const feed = new PartnerFeed();
  for (let t = 90000; t < 91000; t += 33) { feed.push([t, 1]); feed.play(.033); }
  for (let t = 100; t < 400; t += 33) { feed.push([t, 2]); feed.play(.033); }
  const { from, to } = feed.play(.033);
  assert.deepEqual([from[1], to[1]], [2, 2]);
});

test("a pose survives the trip", () => {
  const points = [new T.Vector3(.1234, 1, -2)], turns = [new T.Quaternion().setFromEuler(new T.Euler(.4, 1, -2)), new T.Quaternion()], dials = [.5, -.25];
  const packed = wire.packPose(points, turns, dials, []);
  assert.equal(packed.length, wire.poseLength(1, 2, 2));
  assert.ok(packed.every(Number.isInteger));
  const p = [new T.Vector3()], q = [new T.Quaternion(), new T.Quaternion()], d = [0, 0];
  wire.mixPose(packed, packed, 0, .5, p, q, d);
  assert.ok(p[0].distanceTo(points[0]) < .001);
  assert.ok(q[0].angleTo(turns[0]) < .002);
  assert.deepEqual(d, dials);
});

test("damaged deeds are turned away", () => {
  const blow = { at: [0, 0, 0], normal: [1, 0, 0], travel: [0, 0, 1], speed: 10, edge: [.5, 1], sweep: [] };
  const hit = { k: "hit", id: 1, away: [0, 1, 1], damage: 1, cut: 1, carry: 1, skin: 0, blow, strike: 1 };
  assert.equal(wire.soundDeed(hit), true);
  for (const bad of [{ ...hit, damage: 1e9 }, { ...hit, damage: "1" }, { ...hit, away: [0, NaN, 1] }, { ...hit, blow: undefined }, { k: "win" }, undefined, { ...hit, blow: { ...blow, sweep: Array(5000).fill(0) } }])
    assert.equal(wire.soundDeed(bad), false, JSON.stringify(bad)?.slice(0, 80));
});
