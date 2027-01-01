// The waiting room online: codes, links, strangers, and starting over together.
// node tools/qa/online-lobby.mjs
import assert from "node:assert/strict";
import jsqr from "jsqr";
import { openPair, transport } from "./online.mjs";

// A link leads to a server elsewhere, which WebSockets only reach with a real
// certificate. There is none here.
const linked = transport === "webtransport", o = await openPair({ lag: 40, linked });
const [host, guest] = o.pair;
const sheet = g => g.page.$eval("#waiting-sheet", node => node.dataset.sheet), shown = (g, id) => g.page.isVisible(id), heading = g => g.page.textContent("#waiting-title");
const at = (g, id) => o.until(`${g.name} to see "${id}"`, async () => await shown(g, "#waiting-room") && await sheet(g) === id);
// Whatever came by itself settles first, so that no press is meant for something else.
const press = async (g, id) => { await o.step(24); await g.page.click("#waiting-" + id); await o.step(4); };
// What a phone's camera makes of this screen.
const scanned = async g => {
  const { pixels, width, height } = await g.page.evaluate(async png => {
    const { width, height, data } = await fetch("data:image/png;base64," + png).then(r => r.blob()).then(createImageBitmap).then(image => {
      const canvas = new OffscreenCanvas(image.width, image.height).getContext("2d");
      canvas.drawImage(image, 0, 0);
      return canvas.getImageData(0, 0, image.width, image.height);
    });
    return { pixels: [...data], width, height };
  }, (await g.page.screenshot()).toString("base64"));
  return jsqr(Uint8ClampedArray.from(pixels), width, height)?.data;
};
const empty = async () => assert.deepEqual(await o.rooms.health().then(({ rooms, players }) => ({ rooms, players })), { rooms: 0, players: 0 });
try {
  // Strangers.
  for (const g of o.pair) await g.step(2);
  if (linked) assert.equal(await host.page.textContent("#waiting-server"), "Server: " + new URL(o.rooms.url).host, "the page says where the link leads");
  await press(host, "find");
  await at(host, "finding");
  assert.deepEqual([await shown(host, "#waiting-ready"), await shown(host, "#waiting-companion"), await shown(host, "#waiting-invite")], [false, true, true]);
  await press(guest, "find");
  await o.meet();
  assert.deepEqual(await Promise.all(o.pair.map(heading)), ["Your partner is here", "Your partner is here"]);
  assert.equal(await host.page.title(), "Your partner is here – Montante");
  assert.equal(await host.page.textContent("#waiting-heard"), "Your partner is here. The run begins when you're both ready.", "a screen reader says it too");
  assert.equal((await host.state()).seed, (await guest.state()).seed, "both stand in one forest");
  const there = ({ at: [x, , z] }) => Math.hypot(x - 2.5, z - 3) < .5;
  await o.until("the guest to walk to the ring without being steered", async () => there((await guest.state()).me) && there((await host.state()).partner), 9);
  console.log("strangers meet");

  // Each says that they are ready, and can take it back.
  await press(host, "ready");
  await at(host, "mine"); await at(guest, "theirs");
  assert.equal(await guest.page.textContent("#waiting-heard"), "Your partner is ready. Press Ready to close the ring and begin.");
  await press(host, "not-yet");
  await at(host, "here"); await at(guest, "here");
  await o.step(120);
  assert.equal((await host.state()).waiting, true);

  // Back and Escape are one step, and whoever stays keeps looking.
  await press(guest, "back");
  assert.equal(await sheet(guest), "choose");
  await at(host, "partner-left");
  assert.equal(await heading(host), "Your partner has left");
  await host.page.keyboard.press("Escape"); await o.step(4);
  assert.equal(await sheet(host), "choose");
  assert.equal(await shown(host, "#overlay"), false, "no second menu lies underneath");
  await empty();
  await host.page.keyboard.press("Escape"); await o.step(4);
  assert.equal((await host.state()).mode, "ready");
  await host.page.click("#together"); await host.step(2);
  console.log("back is one step, and leaving empties the clearing");

  // A friend with a bad code, then the right one.
  await press(guest, "code-in");
  await guest.page.fill("#waiting-join input", "bbbbb");
  await guest.page.click("#waiting-join button");
  await at(guest, "wrong-code");
  assert.match(await guest.page.textContent("#waiting-note"), /No game has that code/, "they can try another one");
  await press(host, "invite");
  await at(host, "inviting");
  const { code } = await o.room(host);
  assert.equal(await host.page.textContent("#waiting-code output"), code);
  assert.equal(await scanned(host), o.at("&join=" + code), "a friend beside them can scan it");
  assert.equal(new URL(host.page.url()).searchParams.get("join"), code, "the address is the invite as well");
  // The link leads straight to the clearing, with one button to press.
  await guest.page.goto(o.at("&join=" + code)); await guest.ready(); await o.step(2);
  assert.deepEqual([await sheet(guest), await heading(guest)], ["invited", "You're invited"]);
  await press(guest, "accept");
  await o.meet();
  assert.equal(await heading(host), "Your friend is here");
  console.log("a link brings a friend");

  // Someone who drops out of the clearing keeps their place.
  await guest.reload();
  await o.meet();
  await o.begin();
  assert.deepEqual((await Promise.all(o.pair.map(g => o.room(g)))).map(r => r.seat), [0, 1]);
  // The choices go once the room has confirmed it, a few ticks after the ring has closed on the screen.
  await o.until("the choices to go", async () => !(await Promise.all(o.pair.map(g => shown(g, "#waiting-room")))).some(Boolean), 1);
  console.log("they set out together");

  // Both take a gift, each from their own keeper, and the first wave comes.
  await o.until("the first wave", async () => {
    const s = await Promise.all(o.pair.map(g => g.state()));
    await Promise.all(o.pair.map((g, i) => g.takeGift(s[i])));
    return s.every(x => x.foes.length);
  }, 40);
  const [mine, theirs] = await Promise.all(o.pair.map(g => g.state()));
  assert.equal(mine.me.owned.length, 1); assert.equal(theirs.me.owned.length, 1);
  assert.deepEqual([mine.partner.owned, theirs.partner.owned], [theirs.me.owned, mine.me.owned]);
  console.log("each has a gift, and the first wave comes");

  // Whoever leaves the run finds the way back.
  await guest.page.keyboard.press("Escape"); await o.step(2);
  await guest.page.click("#main-menu"); await o.step(2);
  assert.deepEqual([await guest.page.textContent("h1"), await guest.page.textContent("#action")], ["Leave your friend?", "Stay"]);
  await guest.page.keyboard.press("Escape"); await o.step(2);
  assert.equal(await guest.page.textContent("h1"), "Menu", "one step back");
  await guest.page.click("#main-menu"); await o.step(2); await guest.page.click("#main-menu"); await o.step(4);
  assert.deepEqual([await sheet(guest), await shown(guest, "#waiting-return")], ["choose", true]);
  await press(guest, "return");
  await o.until("the guest to be back in the fight", async () => { const s = await guest.state(); return !s.waiting && s.me.owned.length === 1; }, 30);
  console.log("a place is kept in a run");
  // Playing with somebody else would cost them the run, so the page asks.
  await guest.page.keyboard.press("Escape"); await o.step(2);
  await guest.page.click("#main-menu"); await o.step(2); await guest.page.click("#main-menu"); await o.step(4);
  await press(guest, "find");
  assert.equal(await guest.page.textContent("#replace-title"), "Give up your run?");
  await guest.page.keyboard.press("Escape"); await o.step(2);
  assert.deepEqual([await sheet(guest), await shown(guest, "#waiting-return")], ["choose", true]);
  // The invite still leads to their own place, without another word.
  await guest.page.goto(o.at("&join=" + code)); await guest.ready();
  await o.until("the invite to lead back into the run", async () => { const s = await guest.state(); return !s.waiting && s.me.owned.length === 1; }, 30);
  console.log("the invite is a way back too");

  // For a third player the place is taken, and they have a way on.
  await guest.page.close(); await o.step(2);
  const third = await o.join(o.at("&join=" + code));
  await press(third, "accept");
  await at(third, "taken");
  assert.equal(await heading(third), "This place is taken");
  assert.deepEqual([await shown(third, "#waiting-invite"), await shown(third, "#waiting-choose")], [true, true]);
  await press(third, "choose");
  assert.equal(await sheet(third), "choose");
  // A link to a room that nobody remembers opens it again.
  await third.page.goto(o.at("&join=BBBBB")); await third.ready(); await o.step(2);
  await press(third, "accept");
  await at(third, "inviting");
  assert.equal(await third.page.textContent("#waiting-code output"), "BBBBB");
  assert.deepEqual(third.errors, []);
  console.log("every invite leads somewhere");
  assert.equal(await o.faults(), 0);
  for (const g of o.pair) assert.deepEqual(g.errors, []);
} catch (error) {
  for (const p of o.pair) if (!p.page.isClosed()) console.log(p.name, JSON.stringify(await p.state()).slice(0, 500), JSON.stringify(await o.room(p)), await heading(p), p.errors.slice(0, 3));
  throw error;
} finally { await o.close(); }
