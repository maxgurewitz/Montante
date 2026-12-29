// Plays into wave two, reloads the page in the middle of the fight and checks
// that the run goes on from there. Then again without the copy of the fight,
// after a failure in the middle of it, and after a death.
// node tools/qa/checkpoint.mjs [picture of the title]
import assert from "node:assert/strict";
import { Game, blind, fight, launch, serve, stored } from "./game.mjs";

const accidents = `
window.qaFail=()=>{session.frame=()=>{throw Error("qa");};};
window.qaWeaken=()=>{session.game.enter();rules.Health.left[show.me]=1;};
`;
const server = await serve((process.argv[2] ? "" : blind) + accidents), browser = await launch();
const text = (game, id) => game.page.textContent(id);
try {
  const game = await Game.open(browser, server.url);
  await game.scenario("Normal game");
  await game.draw(false);
  let s, before = Date.now();
  const fightOn = async until => {
    while (!until(s = await game.state())) {
      assert.equal(s.mode, "playing"); assert.ok(Date.now() - before < 80000, "it never came");
      await game.play(s); await game.step();
    }
  };
  // A blow has landed, and another is on its way.
  await fightOn(s => s.wave === 2 && s.kills > 3 && s.foes.length && s.me.swinging);
  const save = await stored(game, "montante-run"), left = fight(s);
  assert.deepEqual([save.wave, save.kills, save.owned.length], [2, 3, 1]);
  await game.reload();
  s = await game.state();
  assert.equal(s.mode, "menu");
  assert.deepEqual(fight(s), left, "everything is where it was");
  assert.deepEqual([await text(game, "#action"), await text(game, "#subtitle")], ["Continue", "Wave II · " + left.kills + " slain"]);
  if (process.argv[2]) { await game.draw(true); await game.page.setViewportSize({ width: 960, height: 540 }); await game.step(1); await game.shot(process.argv[2]); }
  await game.draw(false);
  await game.step(30);
  assert.deepEqual(fight(await game.state()), left, "nobody moves before the player does");
  // A second look changes nothing either.
  await game.reload();
  assert.deepEqual(fight(await game.state()), left);
  await game.page.click("#action"); await game.draw(false); await game.step(20);
  s = await game.state();
  assert.deepEqual([s.mode, s.wave, s.seed], ["playing", 2, left.seed]);
  assert.ok(s.tick > left.tick, "one press and the fight goes on");
  console.log("a reload in mid-fight changes nothing", JSON.stringify({ wave: s.wave, health: s.me.health, kills: s.kills, foes: s.foes.length }));

  // The page can also vanish without a word. A few seconds are lost at most.
  await game.step(320);
  const copy = await stored(game, "montante-run-now");
  s = await game.state();
  assert.ok(s.tick - left.tick > 300 && copy.played > save.played, "it is kept while the fight goes on");

  // The menu stops a run that nobody else is in.
  await game.page.keyboard.press("Escape"); await game.step(2);
  const { tick, mode } = await game.state();
  await game.step(20);
  assert.deepEqual([mode, (await game.state()).tick], ["paused", tick]);
  await game.page.click("#action"); await game.step(20);
  assert.ok((await game.state()).tick > tick, "the run goes on");

  // Another edition of the game can't read the copy, nor can anyone read a
  // broken one. Both go on from the start of the wave.
  for (const change of [c => ({ ...c, edition: c.edition + 1 }), c => ({ ...c, state: btoa(String.fromCharCode(...new Uint8Array(3e4).fill(255)).repeat(4)).slice(0, c.state.length) })]) {
    await game.page.keyboard.press("Escape"); await game.step(1);
    const now = await stored(game, "montante-run-now");
    await game.page.evaluate(copy => localStorage.setItem("montante-run-now", copy), JSON.stringify(change(now)));
    await game.reload();
    const errors = game.errors.splice(0);
    assert.deepEqual([(await game.state()).mode, await text(game, "#action"), await text(game, "#subtitle")], ["ready", "Continue", "Wave II · 3 slain"]);
    await game.page.click("#action"); await game.draw(false); await game.step(4);
    s = await game.state();
    assert.deepEqual([s.wave, s.kills, s.me.owned, s.seed], [2, 3, save.owned, save.seed]);
    assert.ok(Math.abs(s.me.health - save.health) < 1e-9); assert.ok(s.foes.length > 0);
    console.log("back to the start of the wave", errors.length ? "after " + errors[0].split("\n")[0] : "");
  }

  // If the game itself fails, its last moments must not come back.
  await game.step(60);
  await assert.rejects(game.page.evaluate(() => { window.qaFail(); window.qaStep(20); }), /qa/);
  await game.reload();
  assert.deepEqual([(await game.state()).mode, await text(game, "#subtitle")], ["ready", "Wave II · 3 slain"]);
  await game.page.click("#action"); await game.draw(false); await game.step(4);
  console.log("back to the start of the wave after a failure");

  // A new run takes the place of the old one, once the player has said so twice.
  await game.reload();
  await game.page.click("#new-run"); await game.step(1);
  await game.page.locator("#scenario-options button").filter({ hasText: "Normal game" }).click(); await game.step(1);
  assert.match(await text(game, "#replace-message"), /overwrite your current run on wave II\./);
  await game.replace(); await game.step(2);
  s = await game.state();
  assert.deepEqual([s.mode, s.wave, s.kills, s.me.owned.length], ["playing", 1, 0, 0]);
  assert.equal(await stored(game, "montante-run"), null);
  assert.equal(await stored(game, "montante-run-now"), null);
  // It is there again even before its first wave.
  const fresh = fight(s);
  await game.reload();
  assert.deepEqual(fight(await game.state()), fresh);
  // Death is for good.
  await game.page.click("#action"); await game.draw(false);
  before = Date.now();
  await fightOn(s => s.foes.length);
  await game.release(); await game.keys();
  await game.page.evaluate(() => window.qaWeaken());
  for (let i = 0; i < 200 && (await game.state()).mode === "playing"; i++) await game.step(10);
  assert.equal((await game.state()).mode, "dying");
  assert.deepEqual([await stored(game, "montante-run"), await stored(game, "montante-run-now")], [null, null]);
  await game.reload();
  assert.deepEqual([(await game.state()).mode, await text(game, "#action"), await text(game, "#subtitle")], ["ready", "New game", ""]);
  assert.deepEqual(game.errors, []);
  console.log("checkpoint ok");
} finally { await browser.close(); await server.close(); }
