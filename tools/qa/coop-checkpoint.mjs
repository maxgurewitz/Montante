// A run with the AI companion continues from its last checkpoint.
// node tools/qa/coop-checkpoint.mjs [folder for screenshots]
import assert from "node:assert/strict";
import { Game, blind, launch, serve } from "./game.mjs";

const folder = process.argv[2], server = await serve(folder ? "" : blind), browser = await launch();
const save = { wave: 3, health: 71, kills: 8, owned: ["feather-cloak"], partner: { health: 55, owned: ["feather-cloak", "gale-gloves"] } };
const saved = game => game.page.evaluate(() => JSON.parse(localStorage.getItem("montante-pair")));
try {
  const game = await Game.open(browser, server.url + "?fixture=co-op");
  assert.equal(await game.page.isVisible("#rejoin"), false, "nothing to continue yet");
  await game.page.close();
  const run = await Game.resume(browser, server.url, save);
  await run.step(10);
  let s = await run.state();
  assert.deepEqual([s.wave, s.kills, s.me.health, s.me.owned, s.seed], [3, 8, 71, save.owned, 4242]);
  assert.deepEqual([s.partner.health, s.partner.owned], [55, save.partner.owned]);
  if (folder) { await run.step(150); await run.draw(true); await run.step(1); await run.shot(folder + "/continued.png"); await run.draw(false); }
  const before = Date.now();
  while ((s = await run.state()).wave === 3) {
    assert.equal(s.mode, "playing"); assert.ok(Date.now() - before < 60000, "wave four never came");
    await run.play(s); await run.step();
  }
  const next = await saved(run);
  assert.deepEqual([next.wave, next.stage, next.owned, next.partner.owned, next.kills], [4, "fight", save.owned, save.partner.owned, s.kills]);
  // Beginning afresh replaces the old run only once the new one is under way.
  await run.reload(); await run.draw(false);
  assert.equal(await run.page.textContent("#rejoin"), "Continue");
  await run.page.click("#action"); await run.step(2);
  assert.ok(await saved(run));
  await run.page.click("#waiting-companion"); await run.step(200);
  await run.page.click("#waiting-begin"); await run.step(2);
  assert.equal(await saved(run), null);
  assert.equal(await run.page.evaluate(() => localStorage.getItem("montante-run")), null, "the solo run is untouched");
  assert.deepEqual(run.errors, []);
  console.log("co-op checkpoint ok", Math.round(run.time) + " s played");
} finally { await browser.close(); await server.close(); }
