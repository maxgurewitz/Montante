// Plays a shared run with the AI companion and reports what happened.
// node tools/qa/coop.mjs [folder for screenshots] [waves to finish]
import assert from "node:assert/strict";
import { Game, launch, serve } from "./game.mjs";

const folder = process.argv[2], last = Number(process.argv[3] ?? 2);
const server = await serve(), browser = await launch();
const began = Date.now(), seen = { hits: [0, 0], falls: [0, 0], revived: [0, 0], swings: 0, apart: 0 };
const shoot = async (game, name) => { if (folder) { await game.draw(true); await game.step(1); await game.shot(`${folder}/${name}.png`); await game.draw(false); } };
try {
  const game = await Game.open(browser, server.url, { width: 960, height: 540 });
  await game.scenario("Co-op");
  await game.step(30);
  await shoot(game, "room-empty");
  let s = await game.state();
  assert.ok(s.gathering && !s.partner);
  await game.page.click("#waiting-companion"); await game.draw(false);
  await game.step(20); await shoot(game, "room-arriving");
  await game.step(200); await shoot(game, "room-ready");
  s = await game.state();
  assert.ok(s.partner.visible);
  assert.ok(Math.hypot(s.partner.at[0] - s.at[0], s.partner.at[2] - s.at[2]) < 5, "the companion never came over");
  await game.page.click("#waiting-begin");
  let was = s, shots = 0, dead = false;
  while (Date.now() - began < 100000) {
    s = await game.state();
    [["health", 0, s, was], ["health", 1, s.partner, was.partner]].forEach(([k, i, a, b]) => {
      if (a[k] < b[k] - .5) seen.hits[i]++;
      if (a.downed && !b.downed) seen.falls[i]++;
      if (!a.downed && b.downed) seen.revived[i]++;
    });
    if (s.partner.swinging && !was.partner.swinging) seen.swings++;
    seen.apart = Math.max(seen.apart, Math.hypot(s.partner.at[0] - s.at[0], s.partner.at[2] - s.at[2]));
    if (s.reward === "offering" && was.reward !== "offering") await shoot(game, "gifts-" + s.wave);
    if (s.downed && !was.downed) await shoot(game, "down-" + ++shots);
    if (s.partner.downed && s.partner.revival > .4 && !(was.partner.revival > .4)) await shoot(game, "reviving-" + ++shots);
    if (s.foes.length && !was.foes.length) { await game.step(60); await shoot(game, "wave-" + s.wave); }
    was = s;
    if (s.mode !== "playing") { dead = true; break; }
    if (s.wave > last) break;
    await game.takeGift(s);
    const mate = s.partner;
    if (mate.downed && !s.downed) {
      const d = Math.hypot(mate.at[0] - s.at[0], mate.at[2] - s.at[2]);
      if (d > 1.2) await game.walk(mate.screen[0] - s.screen[0], mate.screen[1] - s.screen[1]); else await game.keys();
    } else await game.brawl(s);
    await game.step();
  }
  console.log(JSON.stringify({ wave: s.wave, mode: s.mode, dead, kills: s.kills, health: [s.health, s.partner.health], owned: [s.owned, s.partner.owned],
    ...seen, played: Math.round(game.time) + "s", took: Math.round((Date.now() - began) / 1000) + "s" }));
  assert.deepEqual(game.errors, []);
} finally { await browser.close(); await server.close(); }
