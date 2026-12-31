import assert from "node:assert/strict";
import { after, before, mock, test } from "node:test";
import { Quaternion, Texture, TextureLoader, Vector3 } from "three";
import { openRules } from "./rules.support.mjs";

let r, bestiary, redrawn, pickFight, bodyOf, isPosed;
before(async () => {
  mock.method(TextureLoader.prototype, "load", () => new Texture());
  r = await openRules();
  ({ bestiary } = await r.load("/src/bestiary.ts"));
  ({ redrawn } = await r.load("/src/rules/fixtures.ts"));
  ({ pickFight } = await r.load("/src/rules/waves.ts"));
  ({ bodyOf, isPosed } = await r.load("/src/rules/bodies.ts"));
});
after(async () => { mock.restoreAll(); await r?.close?.(); });

// What each does over half a minute of a fight with someone who keeps moving.
function watch(species, seconds = 24) {
  const game = new r.Game().enter(), hz = 60, still = { ...r.idle(), acts: [] };
  r.setInputs([r.idle()]);
  r.layRun({ seed: 5, players: 1, fixture: "hair", study: { still: true, folk: true } });
  r.advance([{ ...r.idle(), acts: [{ k: "begin" }] }]);
  pickFight(species, 3);
  r.Study.still[r.arena] = 0;
  const f = r.fighterAt(0), last = new Map(), jolts = [], slides = [], seen = { ticks: 0, aloft: 0, attacks: 0, blows: new Set() };
  for (let k = 0; k < seconds * hz; k++) {
    game.enter();
    r.Health.left[f] = 100;
    const turn = k / hz * .9, going = Math.floor(k / hz / 4) % 3;
    r.advance([{ ...still, ...(going ? { x: Math.cos(turn) * (going - 1 || .4), z: Math.sin(turn) } : {}) }]);
    for (const e of r.living.enemies.list()) {
      if (!isPosed(e) || r.Reeling.has(e)) { last.delete(e); continue; }
      const rig = bodyOf(e), was = last.get(e), now = { turn: [], spin: [], balls: [] }, { size } = bestiary[r.Enemy.form[e]];
      rig.root.updateMatrixWorld(true);
      for (const joint of [rig.hip, rig.spine, rig.head, ...rig.arms, ...rig.forearms, ...rig.thighs, ...rig.shins]) now.turn.push(joint.getWorldQuaternion(new Quaternion()));
      for (const foot of rig.feet) now.balls.push(foot.localToWorld(new Vector3(0, -.2, species === "goat" ? -.05 : -.14)));
      last.set(e, now);
      if (!was) continue;
      now.spin = now.turn.map((q, i) => q.angleTo(was.turn[i]) * hz);
      // An overarm throw is as quick as it looks.
      if (was.spin.length && !r.Throw.has(e)) jolts.push(Math.max(...now.spin.map((w, i) => Math.abs(w - was.spin[i]) * hz)));
      if (r.Attacking.has(e)) { seen.attacks++; if (r.Melee.has(e)) seen.blows.add(r.Melee.heavy.of(e) ?? "ordinary"); continue; }
      seen.ticks++;
      // One foot or the other holds still on the ground.
      const steady = Math.min(...now.balls.map((p, i) => p.distanceTo(was.balls[i]) * hz)), low = Math.min(...now.balls.map(p => p.y));
      slides.push(steady);
      if (low > -.035 + .06 * size) seen.aloft++;
    }
  }
  const at = (list, share) => list.sort((a, b) => a - b)[Math.floor(list.length * share)] ?? 0;
  return { ...seen, jolt: at(jolts, .98), worst: at(jolts, .999), slide: at(slides, .9) };
}

for (const species of ["crocodile", "goat", "wolf", "hyena", "monkey"]) test(`the ${species} with a person's body walks on feet that stay where they stand`, () => {
  assert.ok(redrawn.includes(species));
  const seen = watch(species);
  if (process.env.GAIT) console.log(species, JSON.stringify(seen));
  assert.ok(seen.ticks > 300 && seen.attacks > 60, `${species} hardly moved: ${JSON.stringify(seen)}`);
  if (species === "crocodile") {
    assert.deepEqual([...seen.blows].sort(), ["coil", "ordinary", "slam"], "it has a large animal's attacks");
    const { size, sizeClass, damage } = bestiary.find(kind => kind.species === "folk-crocodile"), bull = bestiary[0];
    assert.ok(size >= bull.size && sizeClass === "large" && damage >= bull.damage);
  }
  assert.ok(seen.aloft < .04 * seen.ticks, `${species} floats: ${JSON.stringify(seen)}`);
  assert.ok(seen.slide < .3, `${species} slides: ${JSON.stringify(seen)}`);
  assert.ok(seen.jolt < 1500, `${species} jerks: ${JSON.stringify(seen)}`);
});
