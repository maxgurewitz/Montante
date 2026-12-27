// Drops both fighters into a boss wave. node tools/qa/coop-boss.mjs <wave> [folder]
import assert from "node:assert/strict";
import { Game, launch, serve } from "./game.mjs";

const wave = Number(process.argv[2] ?? 6), folder = process.argv[3];
const server = await serve(`
window.qaWave=n=>{clearEnemies();if(n===10)lastBossDefeated="chimera";wave=n-1;nextWave(true);};
window.qaBoss=()=>{const a=encounterBoss();return a&&{prey:chimeraPrey,at:boss?[boss.root.position.x,boss.root.position.z]:elder.bodies.filter(b=>b.hp).map(b=>[b.front.pos.x,b.front.pos.z])[0]};};
window.qaHurtBoss=()=>{if(boss)boss.headHp.forEach((h,i)=>{boss.headHp[i]=Math.min(h,2.5);});if(elder)for(const b of elder.bodies)if(b.hp)b.hp=Math.min(b.hp,1.5);};`);
const browser = await launch(), began = Date.now();
const shoot = async (game, name) => { if (folder) { await game.draw(true); await game.step(1); await game.shot(`${folder}/boss${wave}-${name}.png`); await game.draw(false); } };
try {
  const game = await Game.open(browser, server.url + "?fixture=co-op", { width: 960, height: 540 });
  await game.page.click("#action"); await game.step(2);
  await game.page.click("#waiting-companion"); await game.draw(false);
  await game.step(120);
  await game.page.click("#waiting-begin");
  let s = await game.state();
  while (!s.foes.length) { await game.takeGift(s); await game.step(6); s = await game.state(); }
  await game.page.evaluate(n => window.qaWave(n), wave);
  const seen = { hits: [0, 0], falls: [0, 0], prey: [0, 0], swings: 0, damage: 0 };
  let was = await game.state(), frames = 0, felled = false;
  while (Date.now() - began < 62000) {
    s = await game.state();
    const b = await game.page.evaluate(() => window.qaBoss());
    if (s.health < was.health - .5) seen.hits[0]++; if (s.partner.health < was.partner.health - .5) seen.hits[1]++;
    if (s.downed && !was.downed) seen.falls[0]++; if (s.partner.downed && !was.partner.downed) seen.falls[1]++;
    if (s.partner.swinging && !was.partner.swinging) seen.swings++;
    if (b) seen.prey[b.prey]++;
    if (s.boss && was.boss) seen.damage += Math.max(0, was.boss.hp - s.boss.hp);
    if (++frames === 60 || frames === 200) await shoot(game, frames);
    if (Date.now() - began > 40000 && !felled) { felled = true; await game.page.evaluate(() => window.qaHurtBoss()); }
    was = s;
    if (s.mode !== "playing" || s.reward === "offering") break;
    const at = b?.at, mate = s.partner;
    if (mate.downed && !s.downed) { const d = Math.hypot(mate.at[0] - s.at[0], mate.at[2] - s.at[2]); if (d > 1.2) await game.walk(mate.screen[0] - s.screen[0], mate.screen[1] - s.screen[1]); else await game.keys(); }
    else if (at) await game.brawl({ ...s, foes: [{ at, screen: await game.page.evaluate(([x, z]) => { const v = window.qaAt(x, z); return v; }, at) }] });
    await game.step();
  }
  if (s.reward === "offering") await shoot(game, "gifts");
  console.log(JSON.stringify({ wave: s.wave, mode: s.mode, boss: s.boss, health: [s.health, s.partner.health], reward: [s.reward, s.partner.reward], ...seen, played: Math.round(game.time) + "s" }));
  assert.ok(seen.damage > 0); assert.deepEqual(game.errors, []);
} finally { await browser.close(); await server.close(); }
