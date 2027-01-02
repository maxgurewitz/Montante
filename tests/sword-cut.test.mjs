import assert from "node:assert/strict";
import { after, before, test } from "node:test";
import { openRules } from "./rules.support.mjs";

let r;
before(async () => { r = await openRules(); });
after(() => r?.close());

const contactLasts = .085;
// One standing stroke at an animal right in front of the fighter, and nothing
// after it. Says when the blade opened it, and what became of it.
function strokeAt(form) {
  new r.Game().enter();
  r.setInputs([r.idle()]);
  r.layRun({ seed: 5, players: 1, fixture: "answers", study: { alone: true } });
  r.advance([{ ...r.idle(), acts: [{ k: "begin" }] }]);
  const f = r.fighterAt(0), at = r.Position.at(f), e = r.addEnemy(form, at.x + .64, at.z + .64);
  const whole = r.Health.left[e];
  let opened, told;
  for (let t = 0; t < 60 && told === undefined; t++) {
    const said = r.idle();
    if (t === 3) said.acts.push({ k: "strike", heading: 0 });
    r.advance([said]);
    if (r.Wounded.has(e)) opened ??= t;
    if (!r.Enemy.has(e) || r.Health.left[e] < whole) told = t;
  }
  return { e, f, whole, opened, told, lives: r.Enemy.has(e), swinging: r.Swinging.has(f), kills: r.Run.kills[r.arena] };
}

test("a deadly cut kills in the stroke that made it", () => {
  const { opened, told, lives, swinging, kills } = strokeAt(3);
  assert.ok(opened !== undefined, "the blade never reached it");
  assert.ok(told !== undefined && !lives, "it lived on with the wound that should have killed it");
  assert.ok(swinging, "it only fell once the stroke was over");
  assert.ok(told - opened <= Math.ceil(contactLasts * 60), `it took ${told - opened} ticks to fall`);
  assert.equal(kills, 1);
});

test("a cut that it survives tells at once, and only once a stroke", () => {
  const { opened, told, lives, whole, e, f } = strokeAt(0);
  assert.equal(opened, undefined);
  assert.ok(told !== undefined && lives);
  while (r.Swinging.has(f)) r.advance([r.idle()]);
  assert.equal(r.Health.left[e], whole - 1);
});
