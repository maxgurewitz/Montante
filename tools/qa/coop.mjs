// Plays a shared run with the AI companion and reports what happened.
// node tools/qa/coop.mjs [folder for screenshots] [waves to finish] [first wave, from a save]
import assert from "node:assert/strict";
import { blind, Game, launch, serve } from "./game.mjs";

const folder = process.argv[2], last = Number(process.argv[3] ?? 2), first = Number(process.argv[4] ?? 0);
const server = await serve(folder ? "" : blind), browser = await launch();
const seen = { hits: [0, 0], falls: [0, 0], revived: [0, 0], swings: 0, apart: 0 }, limit = Number(process.env.LIMIT ?? 60) * 1000;
const shoot = async (game, name) => { if (folder) { await game.draw(true); await game.step(1); await game.shot(`${folder}/${name}.png`); await game.draw(false); } };
try {
  let game, s;
  if (first) {
    game = await Game.resume(browser, server.url, { wave: first, defeated: first > 5 ? ["chimera"] : [], lastBoss: first > 5 ? "chimera" : undefined,
      owned: ["cinder-bombs", "sanguine-amethyst"], partner: { health: 100, owned: ["wheellock", "feather-cloak"] } }, { width: 960, height: 540 });
    s = await game.state();
  } else {
    game = await Game.open(browser, server.url, { width: 960, height: 540 });
    await game.page.click("#together");
    await game.step(30);
    await shoot(game, "room-empty");
    s = await game.state();
    assert.ok(s.waiting && !s.partner);
    await game.page.click("#waiting-companion"); await game.draw(false);
    await game.step(60); await shoot(game, "room-arriving");
    // It walks in, the ring closes, and the run begins without another press.
    for (let i = 0; (s = await game.state()).waiting; i++) { assert.ok(i < 60, "the companion never came over"); await game.step(10); }
    assert.ok(s.partnerVisible);
    assert.ok(Math.hypot(s.partner.at[0] - s.me.at[0], s.partner.at[2] - s.me.at[2]) < 4, "it stands beside the player");
    assert.equal(await game.page.isVisible("#waiting-room"), false, "the choices make room for the gifts");
  }
  const began = Date.now();
  let was = s, shots = 0, boss = 0;
  while (Date.now() - began < limit) {
    s = await game.state();
    for (const [i, a, b] of [[0, s.me, was.me], [1, s.partner, was.partner]]) {
      if (a.health < b.health - .5) seen.hits[i]++;
      if (a.downed && !b.downed) seen.falls[i]++;
      if (!a.downed && b.downed && a.health > 0) seen.revived[i]++;
    }
    if (s.partner.swinging && !was.partner.swinging) seen.swings++;
    seen.apart = Math.max(seen.apart, Math.hypot(s.partner.at[0] - s.me.at[0], s.partner.at[2] - s.me.at[2]));
    if (s.boss && was.boss) boss += Math.max(0, was.boss.hp - s.boss.hp);
    if (s.me.lift === "offering" && was.me.lift !== "offering") await shoot(game, "gifts-" + s.wave);
    if (s.me.downed && !was.me.downed) await shoot(game, "down-" + ++shots);
    if (s.partner.downed && s.partner.revival > .4 && !(was.partner.revival > .4)) await shoot(game, "reviving-" + ++shots);
    if ((s.foes.length || s.boss) && !was.foes.length && !was.boss) { await game.step(60); await shoot(game, "wave-" + s.wave); }
    was = s;
    if (s.mode !== "playing" || s.wave > last) break;
    await game.play(s);
    await game.step();
  }
  console.log(JSON.stringify({ wave: s.wave, mode: s.mode, kills: s.kills, health: [s.me.health, s.partner.health], owned: [s.me.owned, s.partner.owned],
    boss: Math.round(boss), ...seen, played: Math.round(game.time) + "s", took: Math.round((Date.now() - began) / 1000) + "s" }));
  assert.deepEqual(game.errors, []);
  assert.ok(seen.swings > 0, "the companion never fought");
} finally { await browser.close(); await server.close(); }
