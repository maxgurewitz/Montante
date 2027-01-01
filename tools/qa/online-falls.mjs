// Two weakened players fall together. They come to in the clearing, and it takes
// both of them to start a new run.
// node tools/qa/online-falls.mjs [folder for screenshots]
import assert from "node:assert/strict";
import { openPair } from "./online.mjs";

const folder = process.argv[2];
const o = await openPair({ lag: 40, draw: !!folder, save: { wave: 2, health: 1, partner: { health: 1, owned: ["gale-gloves"] } } });
const both = f => Promise.all(o.pair.map(f)), states = () => both(g => g.state());
const shoot = async name => { if (folder) await o.shoot(`${folder}/online-${name}`); };
try {
  await o.rejoin();
  // The guest fights and falls first, or the host does. One is down before the run is over.
  await o.until("someone to fall", async () => (await states()).some(s => s.me.downed), 40);
  await shoot("down");
  await o.until("the end of the run", async () => (await states()).every(s => s.mode === "dying"), 40);
  await o.step(60);
  await shoot("taken");
  await o.until("the tally", async () => (await states()).every(s => s.mode === "dead"), 20);
  const [host, guest] = o.pair, before = (await host.state()).seed, words = (await both(g => g.page.textContent("h1")))[1];
  assert.equal(words, "You have both fallen");
  // There is nothing to press but the way out.
  assert.deepEqual(await both(async g => [await g.page.isVisible("#action"), await g.page.textContent("#main-menu")]), [[false, "Choose someone else"], [false, "Choose someone else"]]);
  await shoot("tally");
  const from = host.time;
  await o.until("both to stand in the clearing", async () => (await states()).every(s => s.waiting && s.mode === "playing"), 20);
  console.log("the tally stood for", (host.time - from).toFixed(1), "s");
  let s = await states();
  assert.equal(s[0].seed, s[1].seed);
  assert.notEqual(s[0].seed, before, "a new forest");
  assert.equal((await both(g => g.page.evaluate(() => localStorage.getItem("montante-room-copy")))).some(Boolean), false, "nothing is left of the old run");
  await o.meet();
  await shoot("gathered");
  // One of them can't start it alone.
  await guest.page.click("#waiting-ready");
  await o.step(300);
  assert.equal((await states()).every(s => s.waiting), true);
  await host.page.click("#waiting-ready");
  await o.until("a new run", async () => (await states()).every(s => !s.waiting && s.me.health === 100 && s.partner.health === 100), 40);
  await o.step(20);
  s = await states();
  assert.deepEqual(s.map(x => [x.wave, x.kills, x.me.owned.length, !!x.me.downed]), [[1, 0, 0, false], [1, 0, 0, false]]);
  await o.until("the first wave", async () => {
    const s = await states();
    await both((g, i) => g.takeGift(s[i]));
    return s.every(x => x.foes.length);
  }, 40);
  await shoot("again");
  assert.equal(await o.faults(), 0);
  for (const g of o.pair) assert.deepEqual(g.errors, []);
  console.log("they fall, and start again together", Math.round(host.time) + " s played");
} catch (error) {
  for (const p of o.pair) console.log(p.name, JSON.stringify(await p.state()).slice(0, 700), JSON.stringify(await o.room(p)), p.errors.slice(0, 3));
  throw error;
} finally { await o.close(); }
