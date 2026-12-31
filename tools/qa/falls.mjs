// Weakened fighters fall, are revived, and return at dawn when both are lost.
// node tools/qa/falls.mjs <you|partner|both|alone> [folder for screenshots]
import assert from "node:assert/strict";
import { blind, Game, launch, serve } from "./game.mjs";

const [what = "both", folder] = process.argv.slice(2);
// Only pictures need the forest drawn, which takes minutes to load without a graphics card.
const server = await serve(folder ? "" : blind), browser = await launch(), patience = folder ? 300000 : undefined;
const shoot = async (game, name) => { if (folder) { await game.draw(true); await game.step(1); await game.shot(`${folder}/${what}-${name}.png`); await game.draw(false); } };
// Whatever a player has to know, the fairy says.
const spoken = new Set();
const until = async (game, why, seconds, test, each) => {
  for (let t = 0; t < seconds * 15; t++) { const s = await game.state(); if (s.speech) spoken.add(s.speech); if (test(s)) return s; await each?.(s); await game.step(4); }
  assert.fail("still waiting for " + why + "\n" + JSON.stringify(await game.state()));
};
const weak = { you: { health: 1 }, partner: { partner: { health: 1, owned: [] } }, both: { health: 1, partner: { health: 1, owned: [] } } };
const play = game => s => game.play(s);
try {
  let game, s;
  if (what === "alone") {
    game = await Game.open(browser, server.url, { width: 960, height: 540, patience, storage: { "montante-run": JSON.stringify({ version: 1, seed: 4242, wave: 2, stage: "fight", health: 1, kills: 3, owned: ["feather-cloak"], defeated: [] }) } });
    await game.page.click("#action"); await game.draw(false);
  } else game = await Game.resume(browser, server.url, { wave: what === "partner" ? 1 : 2, ...weak[what] }, { width: 960, height: 540, patience });

  if (what === "you") {
    s = await until(game, "you to fall", 40, s => s.me.downed);
    assert.equal(s.mode, "playing"); assert.equal(s.me.health, 0);
    await game.step(50); await shoot(game, "down");
    await until(game, "the companion to come", 40, s => s.me.revival > .5);
    await shoot(game, "reviving");
    s = await until(game, "the companion to help", 8, s => !s.me.downed);
    console.log("the companion revived you", s.me.health, [...spoken]); assert.ok([...spoken].some(text => /^Hold on! If they reach you/.test(text))); assert.ok(s.me.health <= 67 && s.me.health > 0);
    await game.step(30); await shoot(game, "up");
    await until(game, "the wave to end", 60, s => s.wave > 2 || s.mode !== "playing", play(game));
  } else if (what === "partner") {
    await until(game, "the partner to fall", 40, s => s.partner.downed);
    await game.step(60); await shoot(game, "down");
    s = await until(game, "the partner to get up", 40, s => !s.partner.downed || s.mode !== "playing", play(game));
    console.log("you revived the companion", s.partner.health, [...spoken]); assert.ok([...spoken].some(text => /Stand beside them/.test(text))); assert.ok(s.partner.health <= 67 && s.partner.health > 0);
    await shoot(game, "up");
  } else {
    // Nobody lifts a finger. The last picture before the menu is the pack leaving.
    await until(game, "the last one to fall", 60, s => s.mode === "dying");
    await game.step(90); await shoot(game, "lost");
    await game.step(120); await shoot(game, "taken");
    s = await until(game, "the pack to leave", 20, s => s.mode === "dead");
    assert.match(await game.page.textContent("#action"), /again/i);
    await game.step(20); await shoot(game, "menu");
    const { seed } = s;
    await game.page.click("#action");
    await game.step(150); await shoot(game, "night");
    await game.step(250); await shoot(game, "walk");
    s = await until(game, "the first gift", 40, s => s.mode === "playing" && s.me.lift === "offering");
    await shoot(game, "dawn");
    console.log("returned", JSON.stringify({ wave: s.wave, health: s.me.health, partner: s.partner?.health, seed: s.seed }));
    assert.notEqual(s.seed, seed); assert.equal(s.me.health, 100); assert.ok(!s.me.downed);
    if (what === "both") { assert.equal(s.partner.health, 100); assert.ok(s.partnerVisible && !s.partner.downed); }
    s = await until(game, "the first wave", 40, s => s.foes.length, play(game));
    assert.deepEqual([s.wave, s.kills, s.me.owned.length, s.partner?.owned.length], [1, 0, 1, what === "both" ? 1 : undefined]);
    await until(game, "the second wave", 60, s => s.wave > 1 || s.mode !== "playing", play(game));
  }
  assert.deepEqual(game.errors, []);
  console.log("falls ok:", what, Math.round(game.time) + " s played");
} finally { await browser.close(); await server.close(); }
