import assert from "node:assert/strict";
import { after, before, mock, test } from "node:test";
import { Texture, TextureLoader, Vector3 } from "three";
import { brawler, openRules } from "./rules.support.mjs";

let r, cameraOf;
before(async () => {
  mock.method(TextureLoader.prototype, "load", () => new Texture());
  r = await openRules();
  ({ cameraOf } = await r.load("/src/rules/input.ts"));
});
after(async () => { mock.restoreAll(); await r?.close(); });

// A phone that is held upright shows less than three metres on each side.
const view = { eye: [0, 12.5, 8.4], look: [0, .5, -1.1], fov: 46, aspect: .46, yaw: 0 }, at = new Vector3();
const shows = e => { at.copy(r.Position.at(e)).setY(.9).project(cameraOf(0)); return Math.abs(at.x) < 1 && Math.abs(at.y) < 1; };
const charges = e => r.Attacking.has(e) || (r.Acting.has(e) && ["paw", "feint"].includes(r.Acting.act.of(e)));
function fight(foe, count, seconds, each, play) {
  new r.Game().enter();
  r.setInputs([r.idle()]);
  r.layRun({ seed: 3, players: 1, fixture: "answers", study: { foeCount: count, foe } });
  r.advance([{ ...r.idle(), view, acts: [{ k: "begin" }] }]);
  const f = r.fighterAt(0), bot = play ?? brawler(r, 0, { seed: 3, dodge: .01 });
  for (let i = 0; i < 60 * seconds; i++) { r.Health.left[f] = 100; r.advance([{ ...bot(), view }]); each(i); }
}

for (const foe of ["crocodile", "bull", "goat", "wolf", "hyena"]) test(`no ${foe} winds up outside the picture, and it still attacks`, () => {
  const busy = new Set();
  let begun = 0;
  fight(foe, 4, 40, () => {
    for (const e of r.living.enemies) {
      if (!charges(e)) { busy.delete(e); continue; }
      if (busy.has(e)) continue;
      busy.add(e);
      begun++;
      assert.ok(shows(e), `it began ${at.x.toFixed(2)}, ${at.y.toFixed(2)} from the middle`);
    }
  });
  assert.ok(begun > 5, `only ${begun} attacks`);
});

for (const hides of [false, true]) test(`a crocodile ${hides ? "that hides" : "that stands"} beside the picture comes in and attacks`, () => {
  let first, sprang = false;
  fight("crocodile", 1, 12, i => {
    const e = r.living.enemies.first, f = r.fighterAt(0), { grave } = r.Temper;
    if (i === 60) {
      r.Position.at(e).copy(r.Position.at(f)).x += 4.3;
      r.Enemy.timer[e] = 0;
      r.Acting.remove(e);
      r.Temper.wayIn[e] = 60;
      if (hides) { r.Acting.add(e, { act: "lurk", length: 9, way: 1 }); grave.x[e] = r.Position.x[e]; grave.z[e] = r.Position.z[e]; }
      assert.ok(!shows(e));
    }
    if (i <= 60 || first) return;
    sprang ||= r.Temper.springs[e] === 1;
    if (r.Attacking.has(e)) { first = (i - 60) / 60; assert.ok(shows(e)); }
  }, () => r.idle());
  assert.ok(first > .1 && first < (hides ? 5 : 3), `it attacked after ${first} s`);
  assert.ok(!sprang);
});
