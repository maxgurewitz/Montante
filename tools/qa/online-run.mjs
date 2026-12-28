// Two scripted players fight side by side online, and the script checks that
// both browsers play the very same game, and that no enemy appears on screen.
// node tools/qa/online-run.mjs [first wave] [last wave] [one-way lag in ms] [lose one packet in so many] [folder for screenshots]
import assert from "node:assert/strict";
import { openPair } from "./online.mjs";

const [first = 1, last = 4, lag = 40, loss = 0] = process.argv.slice(2, 6).map(Number), folder = process.argv[6];
const limit = Number(process.env.LIMIT ?? 50) * 1000;
const o = await openPair({ lag, loss, draw: !!folder, save: { wave: first, defeated: first > 5 ? ["chimera"] : [], lastBoss: first > 5 ? "chimera" : undefined,
  owned: ["cinder-bombs", "sanguine-amethyst"], partner: { health: 100, owned: ["wheellock", "feather-cloak"] } } });
const seen = { hits: [0, 0], falls: [0, 0], revived: [0, 0] }, gaps = [], shots = new Set();
const shoot = async name => { if (folder && !shots.has(name)) { shots.add(name); await o.shoot(`${folder}/${name}`); } };
let began;
const both = f => Promise.all(o.pair.map(f));
try {
  await o.rejoin();
  began = Date.now();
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
    await both((g, i) => g.play(s[i]));
    await o.step(2);
  }
  for (const g of o.pair) { await g.keys(); await g.release(); }
  await o.step(12);
  const s = await both(g => g.state()), rooms = await both(g => o.room(g)), faults = await o.faults(), spawns = await o.spawns();
  gaps.sort((a, b) => a - b);
  console.log(JSON.stringify({ wave: s.map(x => x.wave), mode: s.map(x => x.mode), kills: s.map(x => x.kills), health: s.map(x => x.me.health), boss: s[0].boss && [s[0].boss.hp, s[0].boss.max], ...seen,
    gap: [.5, .95, 1].map(q => +(gaps[Math.min(gaps.length - 1, Math.floor(gaps.length * q))] ?? 0).toFixed(2)), late: o.late,
    faults, spawns: spawns.length, closest: Math.min(...spawns.map(s => s.outside)),
    rooms: rooms.map(({ ahead, starts, replays, played, longest, replayMs }) => ({ ahead, starts, replays, played, longest, replayMs })),
    played: Math.round(o.pair[0].time) + "s", took: Math.round((Date.now() - began) / 1000) + "s" }));
  assert.equal(faults, 0, "both browsers agree on every bit, and the room can read all they say");
  // There and back, and a few ticks for the bumps.
  if (!loss) for (const { ahead } of rooms) assert.ok(ahead <= 2 * lag * .06 + 8, `${ahead} ticks ahead is more than the line needs`);
  assert.deepEqual(spawns.filter(s => s.outside < 0), [], "nobody appears out of thin air");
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
