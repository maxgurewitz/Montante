import assert from "node:assert/strict";
import { after, before, mock, test } from "node:test";
import { Quaternion, Texture, TextureLoader, Vector3 } from "three";
import { openRules } from "./rules.support.mjs";

let r, Figure, crocForm, advanceMelee, timingOf, heavyAttacks;
before(async () => {
  mock.method(TextureLoader.prototype, "load", () => new Texture());
  r = await openRules();
  ({ Figure } = await r.load("/src/figures.ts"));
  ({ heavyAttacks } = await r.load("/src/heavyAttack.ts"));
  ({ crocForm, advanceMelee, timingOf } = await r.load("/src/bestiary.ts"));
});
after(async () => { mock.restoreAll(); await r?.close?.(); });

// Where each part of it points over the ground during its ordinary attack, bite and then slap.
function strike(side) {
  const figure = new Figure(true, crocForm), rig = figure.animal, seen = [], turn = new Quaternion(), step = 1 / 60;
  const facing = (joint, ahead) => { const d = ahead.clone().applyQuaternion(joint.getWorldQuaternion(turn)); return Math.atan2(-d.x, -d.z) * side; };
  let time = 0, cycle = 0;
  for (let i = 0; i < 60; i++) figure.animate(time += step, 0, -1, side, step);
  while (cycle < 1) {
    figure.animate(time += step, 0, cycle = Math.min(1, advanceMelee(crocForm, cycle, step, 0)), side, step);
    figure.root.updateMatrixWorld(true);
    const up = new Vector3(0, 1, 0), tail = rig.tail.map(link => { const d = link.tip.clone().normalize().applyQuaternion(link.getWorldQuaternion(turn)); return Math.atan2(d.x, d.z) * side; });
    seen.push({ cycle, hip: facing(rig.hip, up), chest: facing(rig.spine, up), head: facing(rig.head, new Vector3(0, 0, -1)), tail, feet: rig.feet.map(foot => foot.getWorldPosition(new Vector3())), chestAt: rig.spine.getWorldPosition(new Vector3()) });
  }
  return seen;
}
const range = list => Math.max(...list) - Math.min(...list);
// When a part is quickest on its way round.
const quickest = (seen, of) => { let best = 0, at = 0; for (let i = 1; i < seen.length; i++) { const v = of(seen[i - 1]) - of(seen[i]); if (v > best && v < 1) { best = v; at = seen[i].cycle; } } return at; };

for (const side of [-1, 1]) test(`the slap of the crocodile's tail runs through its whole body, from side ${side}`, () => {
  const slap = strike(side).filter(({ cycle }) => cycle > .55);
  const twist = slap.map(({ hip, chest }) => hip - chest);
  assert.ok(range(twist) > .7, `its torso twists: ${range(twist)}`);
  assert.ok(range(slap.map(at => at.head)) < .5 * range(slap.map(at => at.hip)), "it keeps its eyes on its prey");
  const [root, tip] = [quickest(slap, at => at.tail[0]), quickest(slap, at => at.tail[6])];
  assert.ok(tip > root + .03, `the tail follows link by link: ${root}, ${tip}`);
  const curl = slap.map(({ tail }) => tail[5] - tail[0]);
  assert.ok(range(curl) > 1.2, `and curls one way and then the other: ${range(curl)}`);
  // One foot stands while the other goes round.
  for (let i = 1; i < slap.length; i++) assert.ok(Math.min(...slap[i].feet.map((foot, k) => foot.distanceTo(slap[i - 1].feet[k]))) < .035, `it does not spin on both feet at ${slap[i].cycle}`);
});
test("the crocodile bites with its back and its shoulders", () => {
  const bite = strike(1).filter(({ cycle }) => cycle < .55);
  assert.ok(range(bite.map(at => at.chest)) > .6 && range(bite.map(({ hip, chest }) => hip - chest)) > .8, "the shoulders come across against the hips");
  assert.ok(range(bite.map(at => at.chestAt.y)) > .25, "and down");
});
for (const kind of ["bite", "slam", "coil"]) test(`the crocodile never holds still while it winds up for its ${kind}`, () => {
  const figure = new Figure(true, crocForm), rig = figure.animal, step = 1 / 60, turn = new Quaternion(), parts = [rig.hip, ...rig.back, rig.spine, ...rig.throat, ...rig.tail], last = parts.map(() => new Quaternion()), speeds = [], swings = [];
  Object.assign(figure.act, { heavy: kind !== "bite", coils: kind === "coil" });
  let time = 0, cycle = 0;
  for (let i = 0; i < 60; i++) figure.animate(time += step, 0, -1, 1, step);
  while (cycle < timingOf(crocForm).push) {
    figure.animate(time += step, 0, cycle = advanceMelee(crocForm, cycle, step, heavyAttacks[kind]?.windupExtra ?? 0), 1, step);
    figure.root.updateMatrixWorld(true);
    speeds.push(parts.reduce((sum, part, i) => { part.getWorldQuaternion(turn); const angle = turn.angleTo(last[i]); last[i].copy(turn); return sum + angle / step; }, 0) / parts.length);
    const link = rig.tail[4], d = link.tip.clone().normalize().applyQuaternion(link.getWorldQuaternion(turn)); swings.push(Math.atan2(d.x, d.z));
  }
  for (let i = 10; i + 9 <= speeds.length; i += 3) assert.ok(speeds.slice(i, i + 9).reduce((a, b) => a + b) / 9 > .8, `it is all but still ${((i * step)).toFixed(2)}s in: ${speeds.slice(i, i + 9).map(v => v.toFixed(1))}`);
  let turns = 0, way = 0, from = swings[0];
  for (const at of swings) if (Math.abs(at - from) > .08) { const now = Math.sign(at - from); if (way && now !== way) turns++; way = now; from = at; } else if (way && Math.sign(at - from) === way) from = at;
  assert.ok(turns >= 2, `its tail goes from side to side: ${turns}`);
});
test("what the crocodile does near its prey can hit it", async () => {
  const { pickFight } = await r.load("/src/rules/waves.ts");
  const game = new r.Game().enter(), count = { bites: 0, hits: 0 }, before = new Map();
  r.setInputs([r.idle()]);
  r.layRun({ seed: 5, players: 1, fixture: "hair", study: { still: true, folk: true } });
  r.advance([{ ...r.idle(), acts: [{ k: "begin" }] }]);
  pickFight("crocodile", 1);
  r.Study.still[r.arena] = 0;
  for (let k = 0; k < 80 * 60; k++) {
    game.enter();
    r.Health.left[r.fighterAt(0)] = 100;
    r.advance([{ ...r.idle(), acts: [] }]);
    for (const e of r.living.enemies.list()) {
      const cycle = r.Melee.has(e) && r.Attacking.has(e) && !r.Melee.heavy.of(e) ? r.Attacking.cycle[e] : -1, was = before.get(e) ?? -1;
      if (was < .62 && cycle >= .62) { count.bites++; count.hits += Number(r.Attacking.hit[e] > 0); }
      before.set(e, cycle);
    }
  }
  assert.ok(count.bites > 8 && count.hits > .4 * count.bites, `it bites past someone who stands still: ${JSON.stringify(count)}`);
});

test("large crocodiles come one at a time", async () => {
  const { pickFight } = await r.load("/src/rules/waves.ts"), { waveSpawnSlot } = await r.load("/src/bestiary.ts");
  const game = new r.Game().enter();
  r.setInputs([r.idle()]);
  r.layRun({ seed: 5, players: 1, fixture: "hair", study: { still: true, folk: true } });
  r.advance([{ ...r.idle(), acts: [{ k: "begin" }] }]);
  const crocs = () => { game.enter(); return r.living.enemies.list().filter(e => r.Enemy.form[e] === crocForm).length; };
  for (const [foe, all] of [["crocodile", 1], [undefined, 5], ["wolf", 3]]) {
    pickFight(foe, 3);
    assert.equal(r.living.enemies.count, all);
    assert.equal(crocs(), foe === "wolf" ? 0 : 1);
  }
  // Nor does a wave send a second one while the first is there.
  assert.equal(waveSpawnSlot([crocForm, 0], new Set(["chimera"]), [crocForm], () => 0), 1);
});
