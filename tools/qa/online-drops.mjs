// Lost connections, reloads, a restarted server and a player who leaves.
// node tools/qa/online-drops.mjs
import assert from "node:assert/strict";
import { openPair } from "./online.mjs";

const strong = ["sanguine-amethyst", "cinder-bombs", "gale-gloves"];
const o = await openPair({ lag: 40, save: { wave: 1, kills: 8, health: 80, owned: strong, partner: { health: 64, owned: ["feather-cloak"] } } });
const [host, guest] = o.pair, note = g => g.page.$eval("#fairy-speech", node => node.hidden ? "" : node.textContent);
const back = room => room.up && room.entered, both = f => Promise.all(o.pair.map(f));
// The host fights on, alone or not.
const fight = async (why, seconds, test) => {
  for (let t = 0; t < seconds; t += 4 / 30) {
    const s = await host.state();
    if (await test?.(s)) return s;
    assert.equal(s.mode, "playing", "the host fell while waiting for " + why);
    await host.play(s); await o.step(4);
  }
  assert.ok(!test, "still waiting for " + why);
};
const say = text => console.log(text);
try {
  await o.rejoin();
  let [h, g] = await both(p => p.state());
  assert.deepEqual([h.wave, h.kills, h.me.health, g.me.health], [1, 8, 80, 64]);
  assert.deepEqual([new Set(h.me.owned), h.partner.owned], [new Set(strong), ["feather-cloak"]]);
  assert.deepEqual([g.me.owned, new Set(g.partner.owned)], [["feather-cloak"], new Set(strong)]);
  say("both come back to a room that only their browsers remember");

  await o.step(6);
  await guest.page.evaluate(() => window.qaLine(false));
  const words = new Set();
  await o.until("both fairies to say what happened", async () => {
    for (const p of o.pair) words.add(p.name + ": " + await note(p));
    const said = [...words].join("\n");
    return /They’ve gone quiet/.test(said) && /We’ve lost the connection/.test(said);
  }, 15);
  h = await host.state();
  assert.equal(h.mode, "playing");
  const { tick, partner: absent } = h;
  await o.step(2);
  assert.ok((await host.state()).tick > tick, "the host plays on");
  await guest.page.evaluate(() => window.qaLine(true));
  await o.until("the guest to return", async () => back(await o.room(guest)));
  await o.step(1);
  g = await guest.state();
  assert.equal(g.me.health, absent.health, "health after a dropped line");
  assert.ok(Math.hypot(g.me.at[0] - absent.at[0], g.me.at[2] - absent.at[2]) < .05, "place after a dropped line");
  assert.deepEqual(g.me.owned, absent.owned);
  // The host hears of it one trip later, and the fairy lets the matter drop.
  await o.until("the host to hear of it", async () => !/gone quiet/.test(await note(host)), 1);
  say("a dropped line resumes in place");

  await guest.reload();
  await o.until("the reloaded page to return", async () => back(await o.room(guest)), 40);
  await o.step(10);
  [h, g] = await both(p => p.state());
  assert.deepEqual([g.me.owned, new Set(g.partner.owned), g.wave], [["feather-cloak"], new Set(strong), 1]);
  // The two are a few ticks apart, and one more enemy may walk in meanwhile.
  const known = new Set(h.foes.map(f => f.id));
  assert.ok(g.foes.length && g.foes.every(f => known.has(f.id)) && known.size - g.foes.length < 2);
  say("a reloaded page goes straight back in");

  // A minute without a word, and the place is given up until the next wave.
  await guest.page.evaluate(() => window.qaLine(false));
  await fight("the guest to be gone", 70, s => !s.partner.here);
  await fight("them to fade out", 5, s => !s.partnerVisible);
  const { wave } = await fight("a fight to be under way", 30, s => s.foes.length > 1 || s.boss);
  await guest.page.evaluate(() => window.qaLine(true));
  await o.until("the guest to be let in", async () => back(await o.room(guest)));
  await o.step(4);
  g = await guest.state();
  if (g.wave === wave && !g.me.here) await o.until("the fairy to say when", async () => /next wave/.test(await note(guest)) || (await guest.state()).me.here, 10);
  await fight("the guest to join the next wave", 60, s => s.partner.here && s.wave > wave);
  await fight("them to be seen again", 5, s => s.partnerVisible);
  assert.equal((await guest.state()).me.here, true);
  say("someone gone too long joins the next wave");

  // Browsers play a little ahead. Let the room itself get to this wave and save it.
  await o.step(20);
  const saved = (await host.state()).wave;
  await o.rooms.restart();
  // A server that is gone says no goodbye. Both have to notice the silence first.
  const starts = (await both(p => o.room(p))).map(r => r.starts);
  await o.until("both to find the new server", async () => (await both(p => o.room(p))).every((r, i) => back(r) && r.starts > starts[i]), 60);
  await o.step(6);
  [h, g] = await both(p => p.state());
  assert.deepEqual([h.wave, g.wave, g.me.owned.includes("feather-cloak"), h.me.owned.length >= 3], [saved, saved, true, true]);
  say("a restarted server resumes from the checkpoint");
  assert.equal(await o.faults(), 0);

  await guest.page.keyboard.press("Escape");
  await guest.step(1);
  const before = (await guest.state()).tick;
  await o.step(6);
  assert.ok((await guest.state()).tick > before, "the menu does not stop the fight");
  await guest.page.click("#main-menu"); await guest.step(1); await guest.page.click("#main-menu");
  await o.step(4);
  assert.equal((await guest.state()).waiting, true);
  await o.until("the fairy to say that they are gone", async () => /gone quiet/.test(await note(host)), 12);
  assert.equal(await guest.page.isVisible("#waiting-return"), true);
  await o.step(24);
  await guest.page.click("#waiting-return");
  await o.until("the guest to be back once more", async () => !(await guest.state()).waiting && back(await o.room(guest)), 40);
  say("whoever leaves a run can come back");
  for (const p of o.pair) assert.deepEqual(p.errors.filter(e => !/WebTransport|WebSocket|ERR_|QUIC/.test(e)), []);
  say(Math.round(host.time) + " s played");
} catch (error) {
  for (const p of o.pair) console.log(p.name, JSON.stringify(await p.state()).slice(0, 700), JSON.stringify(await o.room(p)), await note(p), p.errors.slice(0, 3));
  throw error;
} finally { await o.close(); }
