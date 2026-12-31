// Two weakened players fall together. It takes both of them to start a new run.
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
  await o.until("both to be asked", async () => (await states()).every(s => s.mode === "dead"), 20);
  const [host, guest] = o.pair, before = (await host.state()).seed;
  assert.match(await guest.page.textContent("#action"), /again/i);
  const told = () => both(g => g.page.textContent("#subtitle")), pressable = () => both(g => g.page.isEnabled("#action"));
  await guest.page.click("#action");
  await o.until("the host to hear of it", async () => /wants to play again/.test((await told())[0]), 5);
  assert.match((await told())[1], /Waiting for your friend/);
  assert.deepEqual(await pressable(), [true, false]);
  await shoot("asked");
  await o.step(300);
  assert.deepEqual((await states()).map(s => [s.mode, s.seed]), [["dead", before], ["dead", before]], "one of them can't start it alone");
  await host.page.click("#action");
  await o.until("a new run", async () => (await states()).every(s => s.mode === "playing" && s.me.health === 100 && s.partner.health === 100), 40);
  await o.step(20);
  const s = await states();
  assert.equal(s[0].seed, s[1].seed);
  assert.notEqual(s[0].seed, before, "a new forest");
  assert.deepEqual(s.map(x => [x.wave, x.kills, x.me.owned.length, !!x.me.downed]), [[1, 0, 0, false], [1, 0, 0, false]]);
  await o.until("the first wave", async () => {
    const s = await states();
    await both((g, i) => g.takeGift(s[i]));
    return s.every(x => x.foes.length);
  }, 40);
  await shoot("again");
  assert.equal(await o.faults(), 0);
  for (const g of o.pair) assert.deepEqual(g.errors, []);
  assert.equal(await guest.page.textContent("#main-menu"), "Choose someone else");
  console.log("they fall, and start again together", Math.round(host.time) + " s played");
} catch (error) {
  for (const p of o.pair) console.log(p.name, JSON.stringify(await p.state()).slice(0, 700), JSON.stringify(await o.room(p)), p.errors.slice(0, 3));
  throw error;
} finally { await o.close(); }
