import assert from "node:assert/strict";
import test from "node:test";
import { openRules } from "./rules.support.mjs";

// Which strike he picks has to do with where he faces, and not with the map.
const r = await openRules();
test.after(() => r.close());
const { setYaw } = await r.load("/src/rules/fighter.ts");

function pick(facing, aside, far, others = []) {
  const game = new r.Game().enter();
  r.setInputs([r.idle()]);
  r.layRun({ seed: 3, players: 1, fixture: "answers", study: { alone: true } });
  const f = r.fighterAt(0);
  const tick = (acts = []) => { r.Wave.ranksHoldUntil[r.arena] = Infinity; r.advance([{ ...r.idle(), acts }]); game.enter(); };
  tick([{ k: "begin" }]);
  for (let i = 0; i < 20; i++) tick();
  setYaw(f, facing);
  for (const [degrees, metres] of [[aside, far], ...others]) {
    const way = facing + degrees * Math.PI / 180;
    r.addEnemy(2, r.Position.x[f] - metres * Math.sin(way), r.Position.z[f] - metres * Math.cos(way), r.Position.at(f));
  }
  tick([{ k: "strike", heading: facing + aside * Math.PI / 180 }]);
  return r.Wheeling.attack.of(f);
}

test("the same moment gets the same strike whichever way he faces", () => {
  for (const [aside, far, others] of [[0, 2.6], [0, 4.2], [0, 5.3], [15, 4.2], [80, 2.4, [[-90, 3]]], [0, 2.6, [[20, 2.6]]]]) {
    const expected = pick(0, aside, far, others);
    for (const facing of [-2.5, -1, 1, 2.5]) assert.equal(pick(facing, aside, far, others), expected, `${aside}° at ${far} m, facing ${facing}`);
  }
  assert.deepEqual([pick(1, 0, 2.6), pick(1, 0, 4.2), pick(1, 0, 5.3)], ["overhead", "overhead", "stab"]);
});
