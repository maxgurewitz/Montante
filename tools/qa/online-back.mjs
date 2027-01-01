// One player has lost the run, and the other one is away. Whoever still has it
// brings it back, even if the first one stands in the clearing by then.
// node tools/qa/online-back.mjs [folder for screenshots]
import assert from "node:assert/strict";
import { openPair } from "./online.mjs";

const strong = ["sanguine-amethyst", "cinder-bombs", "gale-gloves"], folder = process.argv[2];
const o = await openPair({ lag: 40, draw: !!folder, save: { wave: 4, kills: 31, health: 80, owned: strong, partner: { health: 64, owned: ["feather-cloak"] } } });
const [host, guest] = o.pair, back = room => room.up && room.entered, both = f => Promise.all(o.pair.map(f));
const line = (player, on) => player.page.evaluate(on => window.qaLine(on), on);
// Whenever this page opens again, its browser has thrown away what it kept of
// the run. The storage that every page starts with here is set before that.
await guest.page.addInitScript(() => { for (const key of ["montante-room-copy", "montante-room-run"]) localStorage.removeItem(key); });
async function goesMissing() {
  await line(host, false);
  await o.step(30);
  await guest.reload();
  await o.until("the guest to stand in the clearing", async () => back(await o.room(guest)) && (await guest.state()).waiting, 40);
}
async function comesBack() {
  await line(host, true);
  await o.until("both to be back in the run", async () => (await both(p => o.room(p))).every(back) && (await both(p => p.state())).every(s => !s.waiting && s.me.here && s.partner.here), 40);
  await o.step(10);
  const [h, g] = await both(p => p.state());
  assert.deepEqual((await both(p => o.room(p))).map(room => room.seat), [0, 1]);
  assert.deepEqual([h.mode, g.mode, h.wave, g.wave], ["playing", "playing", 4, 4]);
  assert.ok(h.kills >= 31 && g.kills >= 31, "the kills from before");
  // Nobody has the other one's things.
  assert.deepEqual([new Set(h.me.owned), h.partner.owned, g.me.owned, new Set(g.partner.owned)], [new Set(strong), ["feather-cloak"], ["feather-cloak"], new Set(strong)]);
  // What was played is the same in both.
  assert.equal(await o.faults(), 0);
}
try {
  await o.rejoin();
  await o.step(10);
  await goesMissing();
  if (folder) await o.shoot(folder + "/missing");
  await comesBack();
  if (folder) await o.shoot(folder + "/back");
  console.log("the run comes back with whoever still has it");

  await goesMissing();
  await o.until("the host's place to be given up", async () => (await o.room(guest)).seat === 0, 75);
  assert.equal((await guest.state()).waiting, true);
  await comesBack();
  console.log("after a minute it still does, and everyone is who they were");
  for (const p of o.pair) assert.deepEqual(p.errors.filter(e => !/WebTransport|WebSocket|ERR_|QUIC/.test(e)), []);
  console.log(Math.round(host.time) + " s played");
} catch (error) {
  for (const p of o.pair) console.log(p.name, JSON.stringify(await p.state()).slice(0, 700), JSON.stringify(await o.room(p)), p.errors.slice(0, 3));
  throw error;
} finally { await o.close(); }
