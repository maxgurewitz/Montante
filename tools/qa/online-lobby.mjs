// The waiting room online: codes, links, strangers, and starting over together.
// BUN=path/to/bun node tools/qa/online-lobby.mjs
import assert from "node:assert/strict";
import { openPair } from "./online.mjs";

const o = await openPair({ lag: 40 });
const [host, guest] = o.pair, back = r => r.up && r.entered;
const word = g => g.page.textContent("#waiting-word"), shown = (g, id) => g.page.isVisible(id);
const ready = async () => !await host.page.isDisabled("#waiting-begin") && !await guest.page.isDisabled("#waiting-begin");
try {
  // Strangers.
  for (const g of o.pair) { await g.page.click("#action"); await g.step(2); }
  await host.page.click("#waiting-find");
  await o.step(30);
  assert.equal(await host.page.isDisabled("#waiting-begin"), true);
  await o.step(640);
  assert.match(await host.page.textContent("#place-2 span"), /companion/i, "after twenty quiet seconds the companion is suggested");
  assert.equal(await shown(host, "#waiting-companion"), true);
  await guest.page.click("#waiting-find");
  await o.until("strangers to meet", ready);
  assert.equal((await host.state()).seed, (await guest.state()).seed, "both stand in one forest");
  console.log("strangers meet");

  // They can see each other walk about before setting out.
  const [x, , z] = (await guest.state()).at;
  await guest.keys("KeyD"); await o.step(30); await guest.keys(); await o.step(20);
  const walked = (await guest.state()).at, seen = (await host.state()).partner.at;
  assert.ok(Math.hypot(walked[0] - x, walked[2] - z) > 1, "the guest walked");
  assert.ok(Math.hypot(walked[0] - seen[0], walked[2] - seen[2]) < .1, "the host saw it");

  await guest.page.click("#waiting-leave");
  await o.step(10);
  assert.equal((await guest.state()).mode, "ready");
  assert.equal(await host.page.isDisabled("#waiting-begin"), true);
  await host.page.click("#waiting-leave");
  await o.step(4);
  assert.deepEqual(await o.rooms.health(), { rooms: 0, worlds: 0, players: 0 });
  console.log("leaving the waiting room empties it");

  // A friend with a bad code, then the right one.
  for (const g of o.pair) { await g.page.click("#action"); await g.step(2); }
  await guest.page.fill("#waiting-join input", "BBBBB");
  await guest.page.click("#waiting-join button");
  await o.until("the refusal", async () => /code/i.test(await word(guest)));
  await host.page.click("#waiting-invite");
  await o.until("a code", async () => (await o.room(host)).code && await shown(host, "#waiting-code"));
  const { code } = await o.room(host);
  // The link opens the game with one button to press.
  await guest.page.goto(o.at("&join=" + code)); await guest.ready();
  assert.equal(await guest.page.textContent("#action"), "Join the game");
  await guest.page.click("#action");
  await o.until("the friend to arrive", ready);
  console.log("a link brings a friend");

  // Someone who drops out of the waiting room keeps their place.
  await guest.reload();
  await o.until("the friend to return", async () => await ready() && (await o.room(guest)).up, 30);
  await o.begin();
  assert.deepEqual((await Promise.all(o.pair.map(g => o.room(g)))).map(r => r.seat), [0, 1]);
  console.log("they set out together");

  // Both fall, and either can start again.
  for (const g of o.pair) await g.page.evaluate(() => window.qaFall());
  await o.until("the end of the run", async () => (await Promise.all(o.pair.map(g => g.state()))).every(s => s.mode === "dead"), 40);
  assert.equal(await guest.page.textContent("#action"), "Play again?");
  const before = (await host.state()).seed;
  await guest.page.click("#action");
  await o.until("a new run", async () => {
    const s = await Promise.all(o.pair.map(g => g.state()));
    return s.every(x => x.mode === "playing" && x.health === 100 && x.partner.health === 100 && !x.partner.downed);
  }, 40);
  await o.step(20);
  const s = await Promise.all(o.pair.map(g => g.state()));
  assert.equal(s[0].seed, s[1].seed);
  assert.notEqual(s[0].seed, before, "a new forest");
  assert.ok(s.every(x => x.wave === 1 && x.reward));
  console.log("they start again together");
  for (const g of o.pair) assert.deepEqual(g.errors, []);
} catch (error) {
  for (const p of o.pair) console.log(p.name, JSON.stringify(await p.state()).slice(0, 500), JSON.stringify(await o.room(p)), await word(p), p.errors.slice(0, 3));
  throw error;
} finally { await o.close(); }
