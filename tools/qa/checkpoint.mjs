// Plays into wave two, reloads the page and checks that the run continues.
import assert from "node:assert/strict";
import { Game, launch, serve } from "./game.mjs";

const server = await serve(), browser = await launch();
try {
  const game = await Game.open(browser, server.url);
  await game.scenario("Normal game");
  await game.draw(false);
  let s, before = Date.now();
  while ((s = await game.state()).wave < 2 || !s.foes.length) {
    assert.equal(s.mode, "playing"); assert.ok(Date.now() - before < 60000, "wave two never came");
    await game.takeGift(s); await game.brawl(s); await game.step();
  }
  const save = await game.page.evaluate(() => JSON.parse(localStorage.getItem("montante-run")));
  console.log("saved", JSON.stringify(save));
  assert.equal(save.wave, 2); assert.equal(save.owned.length, 1);
  await game.reload();
  assert.equal(await game.page.textContent("#action"), "Continue");
  assert.match(await game.page.textContent("#subtitle"), /Wave II · 3 slain/);
  if (process.argv[2]) { await game.step(2); await game.shot(process.argv[2]); }
  await game.page.click("#action"); await game.draw(false);
  await game.step(4); s = await game.state();
  console.log("resumed", JSON.stringify({ wave: s.wave, health: s.health, kills: s.kills, owned: s.owned, foes: s.foes.length, seed: s.seed }));
  assert.deepEqual([s.wave, s.kills, s.owned, s.seed], [2, 3, save.owned, save.seed]);
  assert.ok(Math.abs(s.health - save.health) < 1e-9); assert.ok(s.foes.length > 0);
  await game.reload();
  await game.page.click("#new-run"); await game.step(1);
  await game.page.locator("#scenario-options button").filter({ hasText: "Normal game" }).click(); await game.step(2);
  s = await game.state();
  assert.deepEqual([s.wave, s.kills, s.owned.length], [1, 0, 0]);
  assert.equal(await game.page.evaluate(() => localStorage.getItem("montante-run")), null);
  assert.deepEqual(game.errors, []);
  console.log("checkpoint ok");
} finally { await browser.close(); await server.close(); }
