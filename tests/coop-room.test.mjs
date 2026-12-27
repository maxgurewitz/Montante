// The room server's world, driven by two pretend browsers. Nothing is drawn.
import assert from "node:assert/strict";
import { after, before, test } from "node:test";
import { fileURLToPath } from "node:url";
import { createServer } from "vite";

let vite, room, wire;
const inbox = [[], []];
let kept, admitted = [];
before(async () => {
  vite = await createServer({ root: fileURLToPath(new URL("..", import.meta.url)), mode: "qa", logLevel: "error", appType: "custom",
    server: { middlewareMode: true, hmr: false, watch: null, ws: false } });
  const realFetch = globalThis.fetch;
  await vite.ssrLoadModule("/server/stage.ts");
  const game = await vite.ssrLoadModule("/src/main.ts");
  await game.combatReady;
  globalThis.fetch = realFetch;
  room = game.room;
  wire = await vite.ssrLoadModule("/src/wire.ts");
  room.listen({ post: (to, m) => inbox[to].push(JSON.parse(JSON.stringify(m))), keep: save => { kept = save && structuredClone(save); }, admitted: place => admitted.push(place) });
});
after(async () => { await vite.close(); setTimeout(() => process.exit(process.exitCode ?? 0), 50).unref(); });

const { round } = Math;
class Fighter {
  constructor(place) { Object.assign(this, { place, x: place * 1.9, z: 3, health: 100, lives: 0, flags: 0, t: 0 }); }
  report(ms = 33) {
    this.t += ms;
    const head = [this.t, -1000, this.lives, this.flags, ...[this.health, this.x, 0, this.z, 0, 0, 0, 0, 0,
      this.x, 12.5, this.z + 8.4, this.x, .5, this.z - 1.1, 1.2, 1.6, 0].map(n => round(n * 1000))];
    room.motion(this.place, [...head, ...Array(3 * 2 + 3).fill(0), ...Array(14).fill([0, 0, 0, 2048]).flat()]);
  }
  take(kind) { const all = inbox[this.place], found = all.filter(m => m.k === kind); inbox[this.place] = all.filter(m => m.k !== kind); return found; }
  enter() { const [m] = this.take("enter"); assert.ok(m, "the room let the player in"); this.lives = m.fighters[this.place].lives; this.health = m.fighters[this.place].health; this.flags = 0; room.ready(this.place); return m; }
  kill(id) {
    const blow = { at: [0, 0, 0], normal: [1, 0, 0], travel: [0, 0, -1], speed: 12, edge: [.5, 1], sweep: [] };
    room.deed(this.place, { k: "hit", id, away: [0, -1, 1], damage: 8, cut: 1, carry: 1, skin: 0, blow, strike: 1 });
  }
}
function run(seconds, fighters, each) {
  for (let i = 0; i < seconds * 60; i++) {
    if (i % 2 === 0) for (const f of fighters) f.report();
    each?.(i);
    room.step(1 / 60);
    if (i % 3 === 0) room.snapshot();
  }
}
function begin(save) {
  room.start(1234, save);
  inbox[0].length = inbox[1].length = 0;
  const pair = [new Fighter(0), new Fighter(1)];
  for (const f of pair) { room.join(f.place); }
  const entries = pair.map(f => f.enter());
  return { pair, entries };
}
const lift = (f, x) => room.deed(f.place, { k: "lift", at: [x, 0, 0], yaw: 0, offers: ["cinder-bombs", "gale-gloves"], hold: false });

test("the first pack waits until both gifts are chosen", () => {
  const { pair, entries } = begin();
  assert.equal(entries[0].opening, true);
  assert.equal(entries[0].seed, 1234);
  assert.ok(entries[1].fighters[1].owed, "each fighter is owed a gift");
  run(3, pair);
  assert.equal(room.state.foes.length, 0);
  lift(pair[0], -3); lift(pair[1], 3);
  assert.deepEqual(pair[1].take("deed").map(m => [m.by, m.d.k]), [[0, "lift"]]);
  // A quick hand picks before the room's copy of the lift has settled.
  room.deed(0, { k: "pick", item: "cinder-bombs" });
  run(17, pair);
  assert.equal(room.state.foes.length, 0, "the partner is still choosing");
  room.deed(1, { k: "pick", item: "gale-gloves" });
  for (let i = 0; i < 20 && !room.state.foes.length; i++) run(1, pair);
  assert.deepEqual(room.state.fighters.map(f => f.owned), [["cinder-bombs"], ["gale-gloves"]]);
  assert.equal(pair[0].take("fight").length, 1);
  assert.ok(room.state.foes.length > 0);
  assert.equal(kept.stage, "fight");
  // Each side hears how many of its deeds the room has seen.
  assert.deepEqual(pair[0].take("world").at(-1).heard, [2, 2]);
});

test("a cleared wave leads to the next, saved on the way", () => {
  const pair = [new Fighter(0), new Fighter(1)];
  for (const f of pair) f.t = 1e6;
  for (let i = 0; i < 40 && room.state.wave === 1; i++) {
    for (const [n, foe] of room.state.foes.entries()) pair[n % 2].kill(foe.id);
    run(1, pair);
  }
  assert.equal(room.state.wave, 2);
  assert.equal(room.state.kills, 3);
  assert.equal(kept.wave, 2);
  assert.deepEqual(kept.owned, [["cinder-bombs"], ["gale-gloves"]]);
  assert.equal(pair[0].take("rest").length, 1);
  assert.equal(pair[1].take("wave").at(-1).wave, 2);
});

test("a downed fighter gets up when the partner stands close", () => {
  const pair = [new Fighter(0), new Fighter(1)];
  for (const f of pair) f.t = 2e6;
  run(.5, pair);
  Object.assign(pair[0], { health: 0, flags: wire.Pose.down });
  pair[1].x = 12;
  run(1, pair);
  assert.equal(room.state.fighters[0].downed, true);
  assert.equal(room.state.fighters[0].revival, 0);
  pair[1].x = .8;
  run(2, pair);
  assert.ok(room.state.fighters[0].revival > .3);
  run(2.4, pair);
  assert.deepEqual(pair[0].take("revived"), [{ k: "revived", seat: 0 }]);
  // The report still in flight says "down". It is older than the revival.
  assert.equal(room.state.fighters[0].downed, false);
  assert.equal(room.state.fighters[0].health, 40);
  Object.assign(pair[0], { health: 40, flags: 0, lives: 1 });
  run(.2, pair);
  assert.equal(room.state.fighters[0].health, 40);
});

test("a dropped player is left alone and comes back where they stood", () => {
  const pair = [new Fighter(0), new Fighter(1)];
  Object.assign(pair[0], { t: 3e6, lives: 1, health: 63, x: 1.5 }); pair[1].t = 3e6;
  run(.5, pair);
  room.drop(0);
  run(3, [pair[1]]);
  assert.equal(room.state.fighters[0].away, true);
  const world = pair[1].take("world").at(-1);
  assert.ok(world.foes.length > 0 && world.foes.every(foe => foe[13] === 1), "the pack hunts the one who stayed");
  room.join(0);
  const back = pair[0].enter();
  assert.equal(back.fighters[0].health, 63);
  assert.deepEqual(back.fighters[0].owned, ["cinder-bombs"]);
  assert.equal(back.fighters[0].at[0], 1.5);
  assert.equal(back.wave, 2);
});

test("the fight freezes while the only one standing is away", () => {
  const pair = [new Fighter(0), new Fighter(1)];
  Object.assign(pair[0], { t: 4e6, lives: 1 }); pair[1].t = 4e6;
  run(.3, pair);
  Object.assign(pair[1], { health: 0, flags: wire.Pose.down });
  run(.3, pair);
  room.drop(0);
  const before = room.state.foes.map(f => f.x);
  run(2, [pair[1]]);
  assert.deepEqual(pair[1].take("frozen"), [{ k: "frozen", on: true }]);
  assert.equal(room.state.over, false);
  assert.deepEqual(room.state.foes.map(f => f.x), before);
  room.join(0);
  pair[0].enter();
  run(.2, pair);
  assert.deepEqual(pair[1].take("frozen"), [{ k: "frozen", on: false }]);
  room.drop(0);
  room.forget(0);
  run(.2, [pair[1]]);
  assert.equal(pair[1].take("fallen").length, 1);
  assert.equal(room.state.over, true);
  assert.equal(kept, undefined, "a lost run is not kept");
});

test("someone gone for good returns with the next wave", () => {
  const save = { version: 1, seed: 99, wave: 3, stage: "fight", kills: 8, health: [100, 70], owned: [["gale-gloves"], []], defeated: [] };
  const { pair, entries } = begin(save);
  assert.equal(entries[1].wave, 3);
  assert.equal(entries[1].fighters[1].health, 70);
  room.drop(1); room.forget(1);
  run(1, [pair[0]]);
  admitted = [];
  room.join(1);
  assert.equal(pair[1].take("enter-later").length, 1);
  assert.deepEqual(admitted, []);
  for (let i = 0; i < 60 && room.state.wave === 3; i++) {
    for (const foe of room.state.foes) pair[0].kill(foe.id);
    run(1, [pair[0]]);
  }
  assert.equal(room.state.wave, 4);
  assert.deepEqual(admitted, [1]);
  assert.equal(pair[1].enter().wave, 4);
});

test("a boss is shared, and its death owes both fighters a gift", () => {
  const { pair, entries } = begin({ version: 1, seed: 7, wave: 5, stage: "fight", kills: 20, health: [100, 100], owned: [[], []], defeated: [] });
  assert.equal(entries[0].boss.kind, "chimera");
  const blow = { at: [0, 0, 0], normal: [1, 0, 0], travel: [0, 0, -1], speed: 12, edge: [.5, 1], sweep: [] }, edge = Array(18).fill(0).map((_, i) => i % 5 * .1);
  const claw = (place, head) => room.deed(place, { k: "claw", skin: 0, head, blow, edge, damage: 8, first: true, strike: 3, source: "sword" });
  const full = room.state.boss;
  claw(0);
  assert.equal(room.state.boss, full - 8);
  assert.equal(pair[0].take("deed").length, 1, "the striker hears it back in order");
  assert.equal(pair[1].take("deed").length, 1);
  room.drop(1); room.join(1);
  const back = pair[1].enter();
  assert.equal(back.wounds.length, 1);
  assert.equal(back.world.boss[0][6], full - 8);
  for (let i = 0; i < 12; i++) claw(i % 2, i % 3);
  run(1, pair);
  assert.equal(room.state.boss, undefined);
  assert.deepEqual(room.state.fighters.map(f => f.owed), [true, true]);
  assert.deepEqual([kept.stage, kept.wave, kept.last], ["gifts", 5, "chimera"]);
});
