// Lost connections, reloads, a restarted server and a player who leaves.
// BUN=path/to/bun node tools/qa/online-drops.mjs
import assert from "node:assert/strict";
import { openPair } from "./online.mjs";

const o = await openPair({ lag: 40, env: { GRACE_MS: "6000" }, save: { wave: 3, kills: 8, health: [80, 64], owned: [["gale-gloves"], ["sanguine-amethyst"]] } });
const [host, guest] = o.pair, note = g => g.page.textContent("#coop-notice");
const back = room => room.up && room.entered;
const near = (a, b, d, what) => assert.ok(Math.abs(a - b) <= d, `${what}: ${a} against ${b}`);
// Time passes while the host shrugs off every blow.
const hold = async steps => { for (let i = 0; i < steps; i += 10) { await host.page.evaluate(() => window.qaHeal()); await o.step(10); } };
const say = text => console.log(text);
try {
  await o.rejoin();
  let [h, g] = await Promise.all([host.state(), guest.state()]);
  assert.deepEqual([h.wave, h.kills, h.health, g.health], [3, 8, 80, 64]);
  assert.deepEqual([h.owned, h.partner.owned], [["gale-gloves"], ["sanguine-amethyst"]]);
  assert.deepEqual([g.owned, g.partner.owned], [["sanguine-amethyst"], ["gale-gloves"]]);
  say("both come back to a saved room");

  await o.step(6);
  g = await guest.state();
  await guest.page.evaluate(() => window.qaLine(false));
  await o.step(24);
  h = await host.state();
  assert.match(await note(host), /lost connection/);
  assert.match(await note(guest), /Reconnecting/);
  assert.equal(h.mode, "playing");
  const before = h.clock;
  await o.step(2);
  assert.ok((await host.state()).clock > before, "the host plays on");
  await guest.page.evaluate(() => window.qaLine(true));
  await o.until("the guest to return", async () => back(await o.room(guest)));
  await o.step(1);
  const now = await guest.state();
  near(now.health, g.health, 0, "health after a dropped line");
  near(now.at[0], g.at[0], .01, "place after a dropped line");
  assert.deepEqual(now.owned, g.owned);
  assert.doesNotMatch(await note(host), /connection/);
  say("a dropped line resumes in place");

  await guest.reload();
  await o.until("the reloaded page to return", async () => back(await o.room(guest)), 40);
  await o.step(10);
  g = await guest.state();
  assert.deepEqual([g.owned, g.partner.owned, g.wave], [["sanguine-amethyst"], ["gale-gloves"], 3]);
  const foes = await Promise.all(o.pair.map(p => p.page.evaluate(() => window.qaFoes().map(f => f.id).sort((a, b) => a - b))));
  assert.deepEqual(foes[0], foes[1]);
  say("a reloaded page goes straight back in");

  await guest.page.evaluate(() => window.qaLine(false));
  await hold(230);
  assert.equal((await host.state()).partner.visible, false, "a fighter gone too long fades out");
  await guest.page.evaluate(() => window.qaLine(true));
  await o.step(20);
  assert.equal((await o.room(guest)).entered, false);
  assert.match(await note(guest), /next wave/);
  await o.until("the wave to end", async () => { await host.page.evaluate(() => { window.qaHeal(); window.qaSmite(9); }); return (await host.state()).wave === 4; }, 60);
  await o.until("the guest to join the next wave", async () => back(await o.room(guest)));
  await o.step(4);
  assert.equal((await host.state()).partner.visible, true);
  say("someone gone too long joins the next wave");

  await o.rooms.restart();
  await o.until("both to find the new server", async () => (await Promise.all(o.pair.map(p => o.room(p)))).every(back), 60);
  await o.step(6);
  [h, g] = await Promise.all([host.state(), guest.state()]);
  assert.deepEqual([h.wave, g.wave, h.owned, g.owned], [4, 4, ["gale-gloves"], ["sanguine-amethyst"]]);
  say("a restarted server resumes from the checkpoint");

  await guest.page.keyboard.press("Escape");
  await guest.step(1);
  const clock = (await guest.state()).clock;
  await o.step(6);
  assert.ok((await guest.state()).clock > clock, "the menu does not stop the fight");
  await guest.page.click("#main-menu");
  await o.step(10);
  assert.equal((await guest.state()).mode, "ready");
  assert.equal(await guest.page.isVisible("#rejoin"), false);
  assert.match(await note(host), /has left/);
  say("leaving is final, and the partner plays on");
  for (const p of o.pair) assert.deepEqual(p.errors.filter(e => !/WebSocket/.test(e)), []);
} catch (error) {
  for (const p of o.pair) console.log(p.name, JSON.stringify(await p.state()).slice(0, 700), JSON.stringify(await o.room(p)), await note(p), p.errors.slice(0, 3));
  throw error;
} finally { await o.close(); }
