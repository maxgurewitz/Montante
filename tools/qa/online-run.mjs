// Two scripted players fight side by side online, and the script checks that
// both browsers and the room play the very same game.
// BUN=path/to/bun node tools/qa/online-run.mjs [first wave] [last wave] [one-way lag in ms] [folder for screenshots]
import assert from "node:assert/strict";
import { openPair } from "./online.mjs";

const [first = 1, last = 4, lag = 40] = process.argv.slice(2, 5).map(Number), folder = process.argv[5];
const began = Date.now(), limit = Number(process.env.LIMIT ?? 50) * 1000;
const o = await openPair({ lag, draw: !!folder, save: { wave: first, defeated: first > 5 ? ["chimera"] : [], lastBoss: first > 5 ? "chimera" : undefined,
  owned: ["cinder-bombs", "sanguine-amethyst"], partner: { health: 100, owned: ["wheellock", "feather-cloak"] } } });
const seen = { hits: [0, 0], falls: [0, 0], revived: [0, 0] }, gaps = [], shots = new Set();
const shoot = async name => { if (folder && !shots.has(name)) { shots.add(name); await o.shoot(`${folder}/${name}`); } };
const both = f => Promise.all(o.pair.map(f)), flat = p => [p[0], p[2]];
try {
  await o.rejoin();
  let was = await both(g => g.state());
  while (Date.now() - began < limit) {
    const s = await both(g => g.state());
    // How far each sees the other from where they are on their own screen.
    for (const [i, j] of [[0, 1], [1, 0]]) gaps.push(Math.hypot(s[i].partner.at[0] - s[j].me.at[0], s[i].partner.at[2] - s[j].me.at[2]));
    for (const i of [0, 1]) {
      const now = s[i].me, then = was[i].me;
      if (now.health < then.health - .5) seen.hits[i]++;
      if (now.downed && !then.downed) { seen.falls[i]++; await shoot("down"); }
      if (!now.downed && then.downed && now.health > 0) seen.revived[i]++;
    }
    if (s[0].foes.length > 1) await shoot("fight-" + s[0].wave);
    if (s[0].boss && s[0].boss.hp < s[0].boss.max) await shoot("boss-" + s[0].wave);
    was = s;
    if (s[0].wave > last || s.some(x => x.mode !== "playing")) break;
    await both(async (g, i) => {
      const { me, partner: mate } = s[i];
      if (await g.takeGift(s[i])) return;
      if (me.downed) return g.keys();
      if (mate.downed) {
        const d = Math.hypot(...flat(mate.at).map((n, k) => n - flat(me.at)[k]));
        return d > 1.2 ? g.walk(mate.screen[0] - me.screen[0], mate.screen[1] - me.screen[1]) : g.keys();
      }
      return g.brawl(s[i]);
    });
    await o.step(2);
  }
  for (const g of o.pair) { await g.keys(); await g.release(); }
  await o.step(12);
  const s = await both(g => g.state()), rooms = await both(g => o.room(g));
  gaps.sort((a, b) => a - b);
  console.log(JSON.stringify({ wave: s.map(x => x.wave), mode: s.map(x => x.mode), kills: s.map(x => x.kills), health: s.map(x => x.me.health), boss: s[0].boss && [s[0].boss.hp, s[0].boss.max], ...seen,
    gap: [.5, .95, 1].map(q => +(gaps[Math.min(gaps.length - 1, Math.floor(gaps.length * q))] ?? 0).toFixed(2)), late: o.late,
    rooms: rooms.map(({ ahead, strays, replays, played, longest }) => ({ ahead, strays, replays, played, longest })),
    played: Math.round(o.pair[0].time) + "s", took: Math.round((Date.now() - began) / 1000) + "s" }));
  assert.deepEqual(rooms.map(r => r.strays), [0, 0], "browsers and room agree on every bit");
  assert.equal(s[0].wave, s[1].wave);
  assert.equal(s[0].kills, s[1].kills);
  for (const [i, j] of [[0, 1], [1, 0]]) {
    assert.deepEqual(s[i].me.owned, s[j].partner.owned);
    if (s[i].mode === "playing") assert.ok(Math.abs(s[i].me.health - s[j].partner.health) < 1, "each sees the other's health");
  }
  for (const g of o.pair) assert.deepEqual(g.errors, []);
  assert.ok(s[0].kills > 0 || s[0].mode !== "playing" || s[0].boss, "nothing happened");
} catch (error) {
  for (const p of o.pair) console.log(p.name, JSON.stringify(await p.state()).slice(0, 900), JSON.stringify(await o.room(p)), p.errors.slice(0, 3));
  console.log(JSON.stringify(await o.rooms.stats()).slice(0, 900));
  throw error;
} finally { await o.close(); }
