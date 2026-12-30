// The waiting room online: codes, links, strangers, and starting over together.
// node tools/qa/online-lobby.mjs
import assert from "node:assert/strict";
import { openPair, transport } from "./online.mjs";

// A link leads to a server elsewhere, which WebSockets only reach with a real
// certificate. There is none here.
const linked = transport === "webtransport", o = await openPair({ lag: 40, linked });
const [host, guest] = o.pair, back = r => r.up && r.entered;
const word = g => g.page.textContent("#waiting-word"), shown = (g, id) => g.page.isVisible(id);
const ready = async () => !await host.page.isDisabled("#waiting-begin") && !await guest.page.isDisabled("#waiting-begin");
try {
  // Strangers.
  for (const g of o.pair) { await g.page.click("#action"); await g.step(2); }
  await host.page.click("#waiting-find");
  await o.step(30);
  assert.equal(await host.page.isDisabled("#waiting-begin"), true);
  await o.step(620);
  if (linked) assert.equal(await host.page.textContent("#waiting-server"), "Server: " + new URL(o.rooms.url).host, "the panel says where the link leads");
  assert.match(await host.page.textContent("#place-2 span"), /companion/i, "after twenty quiet seconds the companion is suggested");
  assert.equal(await shown(host, "#waiting-companion"), true);
  await guest.page.click("#waiting-find");
  await o.until("strangers to meet", ready);
  assert.equal((await host.state()).seed, (await guest.state()).seed, "both stand in one forest");
  console.log("strangers meet");

  // They can see each other walk about before setting out.
  const { me: { at: [x, , z] }, partner: { at: [px, , pz] } } = await guest.state();
  // Towards the host, as there may be a tree on any other side.
  await guest.keys(Math.abs(px - x) > Math.abs(pz - z) ? px > x ? "KeyD" : "KeyA" : pz > z ? "KeyS" : "KeyW"); await o.step(30); await guest.keys(); await o.step(20);
  const walked = (await guest.state()).me.at, seen = (await host.state()).partner.at;
  assert.ok(Math.hypot(walked[0] - x, walked[2] - z) > 1, "the guest walked");
  assert.ok(Math.hypot(walked[0] - seen[0], walked[2] - seen[2]) < .1, "the host saw it");

  await guest.page.click("#waiting-leave");
  await o.step(10);
  assert.equal((await guest.state()).mode, "ready");
  assert.equal(await host.page.isDisabled("#waiting-begin"), true);
  await host.page.click("#waiting-leave");
  await o.step(4);
  await o.step(4);
  assert.deepEqual(await o.rooms.health().then(({ rooms, players }) => ({ rooms, players })), { rooms: 0, players: 0 });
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

  // Both take a gift, each from their own keeper, and the first wave comes.
  await o.until("the first wave", async () => {
    const s = await Promise.all(o.pair.map(g => g.state()));
    await Promise.all(o.pair.map((g, i) => g.takeGift(s[i])));
    return s.every(x => x.foes.length);
  }, 40);
  const [h, g] = await Promise.all(o.pair.map(g => g.state()));
  assert.equal(h.me.owned.length, 1); assert.equal(g.me.owned.length, 1);
  assert.deepEqual([h.partner.owned, g.partner.owned], [g.me.owned, h.me.owned]);
  assert.equal(await o.faults(), 0);
  console.log("each has a gift, and the first wave comes");
  for (const g of o.pair) assert.deepEqual(g.errors, []);
} catch (error) {
  for (const p of o.pair) console.log(p.name, JSON.stringify(await p.state()).slice(0, 500), JSON.stringify(await o.room(p)), await word(p), p.errors.slice(0, 3));
  throw error;
} finally { await o.close(); }
