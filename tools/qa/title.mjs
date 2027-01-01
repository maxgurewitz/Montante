// The title: a run alone and one with the AI companion wait side by side, and
// each goes on from where it was left.
// node tools/qa/title.mjs
import assert from "node:assert/strict";
import { Game, blind, fight, launch, serve } from "./game.mjs";
const server = await serve(blind), browser = await launch();
const text = (g, id) => g.page.evaluate(id => document.querySelector(id)?.checkVisibility() ? document.querySelector(id).textContent : null, id);
const address = g => g.page.evaluate(() => location.search);
try {
  const g = await Game.open(browser, server.url); await g.draw(false);
  assert.deepEqual([await text(g, "#action"), await text(g, "#new-run"), await text(g, "#together")], ["New game", null, "Co-op"]);
  await g.page.click("#together"); await g.step(2);
  assert.equal(await text(g, "#waiting-title"), "Who fights beside you?"); 
  await g.page.click("#waiting-back"); await g.step(4);
  assert.deepEqual([(await g.state()).mode, await text(g, "#action"), await address(g)], ["ready", "New game", ""]);
  // A solo run, left in the middle
  await g.scenario("Normal game"); await g.step(20);
  await g.step(200);
  await g.page.keyboard.press("Escape"); await g.step(2); const before = await g.state();
  await g.page.click("#main-menu"); await g.step(2);
  assert.deepEqual([(await g.state()).mode, await text(g, "#action"), await text(g, "#new-run"), await text(g, "#together")], ["menu", "Continue", "New game", "Co-op"]);
  await g.page.click("#together"); await g.step(4);
  assert.equal(await g.page.evaluate(() => document.getElementById("replace-run").open), false, "nothing is lost, so nothing is asked");
  const c = await g.state(); assert.ok(c.waiting); assert.notEqual(c.seed, before.seed);
  await g.page.click("#waiting-companion"); await g.step(600);
  const pair = await g.state(); assert.ok(pair.partner && !pair.waiting);
  await g.page.keyboard.press("Escape"); await g.step(2); assert.equal(await text(g, "#main-menu"), "Leave the run");
  await g.page.click("#main-menu"); await g.step(4);
  await g.page.keyboard.press("Escape"); await g.step(4);
  const back = await g.state();
  assert.equal(back.mode, "menu"); assert.deepEqual(fight(back), fight(before), "the solo run stands where it was left");
  await g.page.click("#action"); await g.step(30); assert.deepEqual([(await g.state()).mode, (await g.state()).partner], ["playing", undefined]);
  await g.page.keyboard.press("Escape"); await g.step(2); await g.page.click("#main-menu"); await g.step(2);
  await g.page.click("#together"); await g.step(4); assert.match(await text(g, "#waiting-resume"), /Go on with the AI/);
  await g.page.click("#waiting-resume"); await g.step(4); const again = await g.state();
  assert.deepEqual(fight(again), fight(pair), "and so does the run for two");
  await g.reload(); await g.draw(false); assert.deepEqual([(await g.state()).mode, fight(await g.state())], ["paused", fight(pair)], "a reload opens it where it was");
  assert.deepEqual(g.errors, []); await g.page.close();
  // Only a checkpoint: the title shows its land again.
  const k = await Game.open(browser, server.url, { name: "checkpoint", storage: { "montante-run": JSON.stringify({ version: 1, seed: 4242, wave: 6, stage: "fight", health: 42.5, kills: 31, played: 9000, owned: ["gale-gloves"], defeated: ["chimera"], lastBoss: "chimera" }) } }); await k.draw(false);
  assert.equal((await k.state()).seed, 4242); await k.page.click("#together"); await k.step(4); assert.notEqual((await k.state()).seed, 4242);
  await k.page.keyboard.press("Escape"); await k.step(4);
  assert.deepEqual([(await k.state()).mode, (await k.state()).seed, await text(k, "#action"), await text(k, "#subtitle")], ["ready", 4242, "Continue", "Wave VI · 31 slain"]);
  await k.page.click("#action"); await k.step(10); assert.deepEqual([(await k.state()).wave, (await k.state()).mode], [6, "playing"]);
  assert.deepEqual(k.errors, []); console.log("title ok");
} finally { await browser.close(); await server.close(); }
