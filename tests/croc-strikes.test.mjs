import assert from "node:assert/strict";
import { after, before, mock, test } from "node:test";
import { Quaternion, Texture, TextureLoader, Vector3 } from "three";
import { openRules } from "./rules.support.mjs";

let r, Figure, crocForm, advanceMelee;
before(async () => {
  mock.method(TextureLoader.prototype, "load", () => new Texture());
  r = await openRules();
  ({ Figure } = await r.load("/src/figures.ts"));
  ({ crocForm, advanceMelee } = await r.load("/src/bestiary.ts"));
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
test("what the crocodile does near its prey can hit it", async () => {
  const { pickFight } = await r.load("/src/rules/waves.ts");
  const game = new r.Game().enter(), count = { bites: 0, hits: 0 }, before = new Map();
  r.setInputs([r.idle()]);
  r.layRun({ seed: 5, players: 1, fixture: "hair", study: { still: true, folk: true } });
  r.advance([{ ...r.idle(), acts: [{ k: "begin" }] }]);
  pickFight("crocodile", 1);
  r.Study.still[r.arena] = 0;
  for (let k = 0; k < 40 * 60; k++) {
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
