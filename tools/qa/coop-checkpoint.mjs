// A run with the AI companion continues from its last checkpoint, and after a
// reload in the middle of a fight from that very moment.
// node tools/qa/coop-checkpoint.mjs [folder for screenshots]
import assert from "node:assert/strict";
import { Game, blind, fight, launch, serve, stored } from "./game.mjs";

const folder = process.argv[2], server = await serve(folder ? "" : blind), browser = await launch();
const save = { wave: 3, health: 71, kills: 8, owned: ["feather-cloak"], partner: { health: 55, owned: ["feather-cloak", "gale-gloves"] } };
const saved = game => stored(game, "montante-pair");
try {
  const game = await Game.open(browser, server.url + "?fixture=co-op");
  await game.draw(false); await game.page.click("#action"); await game.step(2);
  assert.deepEqual([await game.page.isVisible("#waiting-companion"), await game.page.isVisible("#waiting-resume")], [true, false], "nothing to go on with yet");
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
  // Both of them are in the thick of it.
  while ((s = await run.state()).foes.length < 2 || !s.me.swinging) {
    assert.equal(s.mode, "playing"); assert.ok(Date.now() - before < 90000, "the fight never came");
    await run.play(s); await run.step();
  }
  await run.reload(); await run.draw(false);
  const again = await run.state();
  assert.equal(again.mode, "menu");
  assert.deepEqual(fight(again), fight(s), "everything is where it was");
  assert.equal(await run.page.textContent("#action"), "Continue");
  await run.page.click("#action"); await run.step(60);
  const on = await run.state();
  assert.deepEqual([on.mode, on.wave, on.seed], ["playing", 4, 4242]);
  assert.ok(on.tick > s.tick && on.partner.at.some((x, i) => x !== s.partner.at[i]), "the companion fights on");

  // An address that asks for its own land has the title first. Beginning afresh
  // replaces the old run only once the new one is under way.
  await run.page.goto(server.url + "?fixture=co-op&seed=5"); await run.ready(); await run.draw(false);
  await run.page.click("#action"); await run.step(2);
  assert.match(await run.page.textContent("#waiting-resume"), /Go on with the AI Wave IV, \d+ slain/);
  await run.page.click("#waiting-resume"); await run.step(4);
  assert.deepEqual([(await run.state()).mode, (await run.state()).seed], ["paused", 4242]);
  await run.page.goto(server.url + "?fixture=co-op&seed=5"); await run.ready(); await run.draw(false);
  await run.page.click("#action"); await run.step(2);
  assert.ok(await saved(run) && await stored(run, "montante-pair-now"));
  await run.page.click("#waiting-companion"); await run.step(2);
  assert.match(await run.page.textContent("#replace-message"), /with the AI on wave IV/);
  assert.ok(await saved(run), "nothing is lost before they say so");
  await run.page.click("#confirm-new");
  await run.page.waitForFunction(() => !document.getElementById("replace-run").open);
  await run.step(2); await run.step(400);
  assert.equal((await run.state()).waiting, false);
  assert.equal(await saved(run), null);
  assert.equal((await stored(run, "montante-pair-now"))?.seed ?? 5, 5, "the copy is of the new run");
  assert.equal(await run.page.evaluate(() => localStorage.getItem("montante-run")), null, "the solo run is untouched");

  // Leaving the companion leads back to the clearing, where the run waits.
  await run.page.keyboard.press("Escape"); await run.step(2);
  assert.deepEqual(await Promise.all(["h1", "#action", "#main-menu"].map(id => run.page.textContent(id))), ["Paused", "Resume", "Leave the run"]);
  assert.equal(await run.page.isVisible("#new-run"), false);
  await run.page.click("#main-menu"); await run.step(4);
  assert.equal((await run.state()).waiting, true);
  await run.page.click("#waiting-resume"); await run.step(2);
  assert.deepEqual([(await run.state()).mode, (await run.state()).seed], ["paused", 5]);
  assert.deepEqual(run.errors, []);
  console.log("co-op checkpoint ok", Math.round(run.time) + " s played");
} finally { await browser.close(); await server.close(); }
