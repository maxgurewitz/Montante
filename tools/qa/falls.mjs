// Fells each fighter in turn, then both, and checks revival and the restart.
import assert from "node:assert/strict";
import { Game, launch, serve } from "./game.mjs";

const folder = process.argv[2];
const server = await serve(`
window.qaFell=who=>{if(!bench)return;asFighter(who,()=>{invincibleUntil=0;if(knockdown?.rolling)knockdown=undefined;hurtHero(500,hero.root,{strength:1,direction:new T.Vector2(1,.3).normalize()});});};
window.qaClear=()=>{clearEnemies();intermission=-1e9;};`);
const browser = await launch();
const shoot = async (game, name) => { if (folder) { await game.draw(true); await game.step(1); await game.shot(`${folder}/${name}.png`); await game.draw(false); } };
const until = async (game, seconds, test, each) => {
  for (let t = 0; t < seconds * 15; t++) { const s = await game.state(); if (test(s)) return s; await each?.(s); await game.step(4); }
  assert.fail("waited " + seconds + " s: " + test + "\n" + JSON.stringify(await game.state()));
};
try {
  const game = await Game.open(browser, server.url + "?fixture=co-op", { width: 960, height: 540 });
  await game.page.click("#action"); await game.step(2);
  await game.page.click("#waiting-companion"); await game.draw(false);
  await game.step(150);
  await game.page.click("#waiting-begin");
  await until(game, 40, s => s.foes.length, s => game.takeGift(s));
  await game.page.evaluate(() => { window.qaClear(); window.qaFell(0); });
  await game.step(50); await shoot(game, "you-down");
  let s = await until(game, 12, s => s.revival > .5);
  await shoot(game, "you-reviving");
  assert.equal(s.mode, "playing"); assert.equal(s.health, 0);
  s = await until(game, 8, s => !s.downed);
  console.log("companion revived you", s.health, s.notice); assert.equal(s.health, 40);
  await game.step(110); await shoot(game, "you-up");
  await game.page.evaluate(() => window.qaFell(1));
  s = await until(game, 3, s => s.partner.downed);
  await game.step(60); await shoot(game, "partner-down");
  s = await until(game, 20, s => !s.partner.downed, async s => {
    const p = s.partner; if (Math.hypot(p.at[0] - s.at[0], p.at[2] - s.at[2]) > 1.3) await game.walk(p.screen[0] - s.screen[0], p.screen[1] - s.screen[1]); else await game.keys();
  });
  console.log("you revived the companion", s.partner.health); assert.equal(s.partner.health, 40);
  await game.keys();
  await game.step(260);
  await game.page.evaluate(() => { window.qaFell(1); window.qaFell(0); });
  s = await until(game, 2, s => s.mode === "dying");
  await game.step(180); await shoot(game, "both-down");
  await game.draw(true); await until(game, 5, s => s.mode === "dead"); await game.draw(false);
  await game.page.click("#action");
  s = await until(game, 40, s => s.mode === "playing" && s.reward === "offering");
  await shoot(game, "dawn");
  console.log("returned", JSON.stringify({ wave: s.wave, health: s.health, partner: s.partner }));
  assert.equal(s.partner.health, 100); assert.ok(s.partner.visible && !s.partner.downed && !s.downed);
  s = await until(game, 40, s => s.foes.length, s => game.takeGift(s));
  assert.equal(s.wave, 1); assert.deepEqual([s.owned.length, s.partner.owned.length], [1, 1]);
  assert.deepEqual(game.errors, []);
  console.log("falls ok", Math.round(game.time) + " s played");
} finally { await browser.close(); await server.close(); }
