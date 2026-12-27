// A run with the AI companion continues from its last checkpoint.
// node tools/qa/coop-checkpoint.mjs [folder for screenshots]
import assert from "node:assert/strict";
import { Game, blind, launch, serve, smite } from "./game.mjs";

const folder = process.argv[2], server = await serve(smite + (folder ? "" : blind)), browser = await launch();
const save = { version: 1, seed: 4242, wave: 3, stage: "fight", health: 71, kills: 8, owned: ["feather-cloak"], defeated: [], partner: { health: 55, owned: ["feather-cloak", "gale-gloves"] } };
const saved = game => game.page.evaluate(() => JSON.parse(localStorage.getItem("montante-pair")));
try {
  const game = await Game.open(browser, server.url + "?fixture=co-op", { width: 640, height: 360 });
  await game.draw(false);
  assert.equal(await game.page.isVisible("#rejoin"), false, "nothing to continue yet");
  await game.page.evaluate(s => localStorage.setItem("montante-pair", s), JSON.stringify(save));
  await game.reload(); await game.draw(false);
  assert.equal(await game.page.textContent("#rejoin"), "Continue");
  await game.page.click("#rejoin"); await game.step(30);
  let s = await game.state();
  assert.deepEqual([s.wave, s.kills, s.health, s.owned, s.seed], [3, 8, 71, save.owned, 4242]);
  assert.deepEqual([s.partner.health, s.partner.owned], [55, save.partner.owned]);
  if (folder) { await game.step(150); await game.draw(true); await game.step(1); await game.shot(folder + "/continued.png"); await game.draw(false); }
  for (let i = 0; i < 60 && (s = await game.state()).wave === 3; i++) { await game.page.evaluate(() => window.qaSmite(9)); await game.step(40); }
  assert.equal(s.wave, 4);
  const next = await saved(game);
  assert.deepEqual([next.wave, next.stage, next.owned, next.partner.owned, next.kills], [4, "fight", save.owned, save.partner.owned, s.kills]);
  // Beginning afresh replaces the old run only once the new one is under way.
  await game.reload(); await game.draw(false);
  await game.page.click("#action"); await game.step(2);
  assert.ok(await saved(game));
  await game.page.click("#waiting-companion"); await game.step(200);
  await game.page.click("#waiting-begin"); await game.step(2);
  assert.equal(await saved(game), null);
  assert.equal(await game.page.evaluate(() => localStorage.getItem("montante-run")), null, "the solo run is untouched");
  assert.deepEqual(game.errors, []);
  console.log("co-op checkpoint ok");
} finally { await browser.close(); await server.close(); }
