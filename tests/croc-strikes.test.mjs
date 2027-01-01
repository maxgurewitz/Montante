import assert from "node:assert/strict";
import { after, before, mock, test } from "node:test";
import { Quaternion, Texture, TextureLoader, Vector3 } from "three";
import { openRules } from "./rules.support.mjs";

let r, Figure, bestiary, crocForm, advanceMelee, meleeTiming, heavyAttacks;
before(async () => {
  mock.method(TextureLoader.prototype, "load", () => new Texture());
  r = await openRules();
  ({ Figure } = await r.load("/src/figures.ts"));
  ({ heavyAttacks } = await r.load("/src/heavyAttack.ts"));
  ({ bestiary, crocForm, advanceMelee, meleeTiming } = await r.load("/src/bestiary.ts"));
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
  // Its head was flung to one side by the bite, and is back before the tail comes round.
  assert.ok(range(slap.filter(({ cycle }) => cycle > .64).map(at => at.head)) < .5 * range(slap.map(at => at.hip)), "it keeps its eyes on its prey");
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
  while (cycle < meleeTiming[crocForm].push) {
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
for (const side of [-1, 1]) test(`the crocodile whips its head and its tail round to the same side, from side ${side}`, () => {
  const seen = strike(side), held = seen.filter(({ cycle }) => cycle > .2 && cycle < .33), closed = seen.reduce((a, b) => Math.abs(b.cycle - .49) < Math.abs(a.cycle - .49) ? b : a);
  // Seen along the body, the tail points back, so the two of them curl towards each other.
  assert.ok(closed.head < -.8 && closed.tail[7] > 1, `it closes into a C: ${closed.head}, ${closed.tail[7]}`);
  assert.ok(Math.min(...held.map(({ head }) => head)) > -.1, "and does not give that away before");
  // Until it is most of the way round. After that it shakes what it caught.
  const from = held.at(-1).head, starts = seen.findIndex(({ cycle, head }) => cycle > .34 && head < from - .15), whip = (seen.findIndex(({ cycle, head }) => cycle > .34 && head < -.8) - starts) / 60;
  assert.ok(whip > .05 && whip < .27, `in one quick movement: ${whip}`);
  for (const foot of [0, 1]) assert.ok(closed.feet[foot].distanceTo(held[0].feet[foot]) < .06, "over feet that stay where they are");
});
test("the crocodile turns head first, and its tail comes round last, link by link", () => {
  const step = 1 / 60, turn = new Quaternion(), rate = 1.8, several = 8;
  const way = (joint, ahead) => { const d = ahead.clone().applyQuaternion(joint.getWorldQuaternion(turn)); return Math.atan2(-d.x, -d.z); };
  // Each has a rhythm of its own, in which its tail also swings as it stands.
  // That hides the order of two neighbouring links, until several are put together.
  const halfway = [0, 0, 0, 0, 0];
  for (let k = 0; k < several; k++) {
    const figure = new Figure(true, crocForm + k * bestiary.length), rig = figure.animal, seen = [];
    let time = 0, yaw = 0;
    for (let i = 0; i < 60; i++) figure.animate(time += step, 0, -1, 1, step);
    for (let i = 0; i < 210; i++) {
      if (i < 90) figure.root.rotation.y = yaw += rate * step;
      figure.root.updateMatrixWorld();
      figure.advanceFeet(0, step);
      figure.animate(time += step, 0, -1, 1, step);
      figure.root.updateMatrixWorld(true);
      seen.push([way(rig.head, new Vector3(0, 0, -1)), way(rig.hip, new Vector3(0, 1, 0)), ...[1, 4, 7].map(i => way(rig.tail[i], rig.tail[i].tip.clone().negate()))]);
    }
    // When each part has come halfway.
    for (const part of halfway.keys()) halfway[part] += seen.findIndex(at => Math.atan2(Math.sin(at[part]), Math.cos(at[part])) > .5 * yaw) * step / several;
    for (const at of seen.at(-1).slice(0, 2)) assert.ok(Math.abs(at - yaw) < .35, `and all of it arrives: ${seen.at(-1)}`);
  }
  for (let i = 1; i < 5; i++) assert.ok(halfway[i] > halfway[i - 1] + .04, `each part follows the one before it: ${halfway.map(at => at.toFixed(2))}`);
  assert.ok(halfway[4] - halfway[0] > .7, `it is a long way from the snout to the tip of the tail: ${halfway}`);
});
for (const kind of ["slam", "coil"]) test(`the crocodile roars before its ${kind}, and the air shakes at its mouth`, async () => {
  const { heavyHeat } = await r.load("/src/heavyAttack.ts");
  const figure = new Figure(true, crocForm), { releaseAt, contactAt } = bestiary[crocForm], step = 1 / 60, snout = new Vector3(), mouth = new Vector3();
  Object.assign(figure.act, { heavy: true, coils: kind === "coil" });
  let time = 0, cycle = 0, strongest = 0;
  while (cycle < contactAt) {
    figure.animate(time += step, 0, cycle = advanceMelee(crocForm, cycle, step, heavyAttacks[kind].windupExtra), 1, step);
    figure.root.updateMatrixWorld(true);
    strongest = Math.max(strongest, heavyHeat(cycle / releaseAt, (cycle - releaseAt) / (contactAt - releaseAt)));
    figure.animal.head.localToWorld(snout.set(0, .1, -.7));
    assert.ok(figure.roarMouth.worldCenter(mouth).distanceTo(snout) < .6, "it comes out of its jaws");
  }
  assert.ok(strongest > .5);
});
test("what the crocodile does near its prey can hit it", async () => {
  const { pickFight } = await r.load("/src/rules/waves.ts");
  const game = new r.Game().enter(), count = { bites: 0, hits: 0 }, before = new Map();
  r.setInputs([r.idle()]);
  r.layRun({ seed: 5, players: 1, fixture: "answers" });
  r.advance([{ ...r.idle(), acts: [{ k: "begin" }] }]);
  pickFight("crocodile", 1);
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
  r.layRun({ seed: 5, players: 1, fixture: "answers" });
  r.advance([{ ...r.idle(), acts: [{ k: "begin" }] }]);
  pickFight(undefined, 9);
  let most = 0, came = 0, there = new Set();
  for (let k = 0; k < 90 * 60; k++) {
    game.enter();
    r.Health.left[r.fighterAt(0)] = 100;
    r.advance([{ ...r.idle(), acts: [] }]);
    const crocs = r.living.enemies.list().filter(e => r.Enemy.form[e] === crocForm);
    most = Math.max(most, crocs.length);
    came += crocs.filter(e => !there.has(e)).length;
    there = new Set(crocs);
    // Clear the field now and then, so that others follow.
    if (k % 600 === 599) for (const e of r.living.enemies.list()) r.destroy(e);
  }
  assert.equal(most, 1);
  assert.ok(came > 1, "another one follows");
  // Nor does a wave send a second one while the first is there.
  assert.equal(waveSpawnSlot([crocForm, 0], new Set(["chimera"]), [crocForm], () => 0), 1);
});
