// Two scripted players fight side by side online, and the script checks that
// both browsers and the room tell the same story.
// BUN=path/to/bun node tools/qa/online-run.mjs [first wave] [last wave] [one-way lag in ms] [folder for screenshots]
import assert from "node:assert/strict";
import { openPair } from "./online.mjs";

const [first = 1, last = 4, lag = 40] = process.argv.slice(2, 5).map(Number), folder = process.argv[5];
const began = Date.now(), limit = 95000, bossWave = n => n % 5 === 0;
const o = await openPair({ lag, draw: !!folder, save: { wave: first, defeated: first > 5 ? ["chimera"] : [], last: first > 5 ? "chimera" : undefined, kills: 0 } });
const seen = { hits: [0, 0], falls: [0, 0], revived: [0, 0] }, gaps = [], shots = new Set();
const shoot = async name => { if (folder && !shots.has(name)) { shots.add(name); await o.shoot(`${folder}/${name}`); } };
const both = f => Promise.all(o.pair.map(f)), peek = name => both(g => g.page.evaluate(n => window[n](), name));
try {
  await o.rejoin();
  let was = await both(g => g.state()), strokes = 0, turn = 0;
  while (Date.now() - began < limit) {
    const s = await both(g => g.state()), [room] = await o.rooms.stats(), foes = await peek("qaFoes");
    for (const list of foes) for (const f of list) {
      const real = room.state.foes.find(r => r.id === f.id);
      if (real) gaps.push(Math.hypot(real.x - f.at[0], real.z - f.at[1]));
    }
    for (const i of [0, 1]) {
      if (s[i].health < was[i].health - .5) seen.hits[i]++;
      if (s[i].downed && !was[i].downed) { seen.falls[i]++; await shoot("down"); }
      if (!s[i].downed && was[i].downed && s[i].health > 0) seen.revived[i]++;
    }
    if (s[0].foes.length > 1 && s[0].foes.some(f => f.cycle >= 0)) await shoot("fight-" + s[0].wave);
    if (s[0].boss && s[0].boss.hp < s[0].boss.max * .7) await shoot("boss-" + s[0].wave);
    was = s;
    if (s[0].wave > last || s.some(x => x.mode !== "playing")) break;
    await both(async (g, i) => {
      const me = s[i], mate = me.partner;
      if (me.reward === "offering" && await g.takeGift(me)) return;
      if (me.downed) return g.keys();
      if (mate.downed) {
        const d = Math.hypot(mate.at[0] - me.at[0], mate.at[2] - me.at[2]);
        return d > 1.2 ? g.walk(mate.screen[0] - me.screen[0], mate.screen[1] - me.screen[1]) : g.keys();
      }
      return g.brawl(me);
    });
    // The plain brawler can't fight a boss. Land one clean cut every second in turn.
    if (s[0].boss && !s[0].boss.dead && ++strokes % 15 === 0) {
      await both(g => g.page.evaluate(() => window.qaHeal()));
      await o.pair[turn ^= 1].page.evaluate(() => window.qaSmite(4));
      await o.step(12);
      const [a, b] = await peek("qaBoss"), [again] = await o.rooms.stats();
      if (a && b && again.state.boss !== undefined) {
        assert.deepEqual([a.hp, a.heads, a.bodies], [b.hp, b.heads, b.bodies], "both browsers see the same wounds");
        assert.equal(a.hp, again.state.boss, "the room agrees about the boss");
        const far = a.rings ? Math.max(...a.rings.map((r, i) => Math.hypot(r[0] - b.rings[i][0], r[1] - b.rings[i][1]))) : Math.hypot(a.at[0] - b.at[0], a.at[1] - b.at[1]);
        (seen.bossApart ??= []).push(+far.toFixed(2));
      }
    }
    await o.step(2);
  }
  await o.step(12);
  const s = await both(g => g.state()), [{ state, load, worst, rss }] = await o.rooms.stats();
  gaps.sort((a, b) => a - b);
  console.log(JSON.stringify({ wave: s.map(x => x.wave), mode: s.map(x => x.mode), kills: s.map(x => x.kills), health: s.map(x => x.health), owned: s.map(x => x.owned), ...seen,
    gap: [.5, .95, 1].map(q => +(gaps[Math.min(gaps.length - 1, Math.floor(gaps.length * q))] ?? 0).toFixed(2)), late: o.late,
    room: { load: +load.toFixed(3), worst: Math.round(worst), rss: Math.round(rss) }, played: Math.round(o.pair[0].time) + "s", took: Math.round((Date.now() - began) / 1000) + "s" }));
  assert.equal(s[0].wave, s[1].wave);
  assert.equal(s[0].kills, s[1].kills);
  assert.equal(s[0].kills, state.kills);
  for (const [i, j] of [[0, 1], [1, 0]]) {
    assert.deepEqual(s[i].owned, s[j].partner.owned);
    if (s[i].mode === "playing") assert.ok(Math.abs(s[i].health - s[j].partner.health) < 1, "each sees the other's health");
  }
  for (const g of o.pair) assert.deepEqual(g.errors, []);
  assert.ok(s[0].wave > first || s[0].mode !== "playing", "nothing happened");
} catch (error) {
  for (const p of o.pair) console.log(p.name, JSON.stringify(await p.state()).slice(0, 900), JSON.stringify(await o.room(p)), p.errors.slice(0, 3));
  console.log(JSON.stringify(await peek("qaBoss")).slice(0, 1200), JSON.stringify(await o.rooms.stats()).slice(0, 900));
  throw error;
} finally { await o.close(); }
