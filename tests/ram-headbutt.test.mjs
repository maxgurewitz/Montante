import assert from "node:assert/strict";
import { after, before, test } from "node:test";
import { Vector3 } from "three";
import { openRules } from "./rules.support.mjs";

let r, ram, meleePoints;
before(async () => {
  r = await openRules();
  ({ meleePoints } = await r.load("/src/beastPose.ts"));
  ram = (await r.load("/src/bestiary.ts")).ramForm;
});
after(() => r?.close());

// One attack from start to finish. With `dodge` the fighter steps aside once
// the ram has committed to its line.
function attack(distance, { dodge = false, ...run } = {}) {
  new r.Game().enter();
  r.setInputs([r.idle()]);
  r.layRun({ seed: 1, players: 1, fixture: "monkey", study: { alone: true }, ...run });
  const f = r.fighterAt(0), home = r.Position.at(f).clone(), dt = 1 / 60;
  const e = r.addEnemy(ram, home.x, home.z + distance), frames = [];
  r.Enemy.prey[e] = f;
  r.Facing.yaw[e] = 0;
  r.beginAttack(e, "melee", distance, f);
  let hitAt;
  for (let tick = 0; r.Attacking.has(e) && tick < 240; tick++) {
    if (dodge && r.Attacking.cycle[e] > .36) r.Position.x[f] = r.Runner.before.x[f] = home.x + 3;
    r.advanceAttacks(dt);
    r.Position.at(e).addScaledVector(r.Velocity.at(e), dt);
    r.poseEnemy(e);
    const rig = r.bodyOf(e), at = joint => joint.getWorldPosition(new Vector3()), points = Array.from({ length: 8 }, () => new Vector3());
    meleePoints(rig, points, 1, false);
    frames.push({ cycle: r.Attacking.cycle[e], z: r.Position.z[e] - home.z, feet: rig.feet.map(at), head: at(rig.head), horn: points[0],
      hands: rig.forearms.map(fore => fore.localToWorld(fore.tip.clone())) });
    r.releaseAttacks(dt);
    if (!hitAt && r.Attacking.has(e) && r.Attacking.hit[e]) hitAt = r.Attacking.cycle[e];
  }
  return { frames, hitAt };
}

test("the headbutt connects as the neck whips through, from any distance it is thrown at", () => {
  for (const distance of [1, 1.6, 2.4, 3.2, 4.2]) {
    const { frames, hitAt } = attack(distance);
    assert.ok(hitAt >= .60 && hitAt < .66, `${distance} m: hit at ${hitAt}`);
    const low = frames.reduce((a, b) => b.horn.y < a.horn.y ? b : a);
    assert.ok(Math.abs(low.cycle - .63) < .05, `the horns are lowest at ${low.cycle}`);
  }
});

test("one hoof always carries the body, and a planted hoof does not slide", () => {
  for (const distance of [1.6, 2.4, 3.2, 4.2]) for (const dodge of [false, true]) {
    const { frames } = attack(distance, { dodge });
    for (const [i, { cycle, feet }] of frames.entries()) {
      if (cycle < .22 || cycle > .86) continue;
      const down = feet.map(foot => foot.y < .24);
      assert.ok(down[0] || down[1], `${distance} m: airborne at ${cycle}`);
      for (const k of [0, 1]) {
        const last = frames[i - 1].feet[k];
        if (feet[k].y < .19 && last.y < .19) assert.ok(feet[k].distanceTo(last) < .03, `${distance} m: hoof ${k} slides at ${cycle}`);
      }
    }
  }
});

test("the hands stay below the horns", () => {
  for (const { cycle, hands, head } of attack(3.2).frames) for (const hand of hands) assert.ok(hand.y < head.y, `a hand is raised at ${cycle}`);
});

test("a sidestep makes the ram miss and stumble past", () => {
  const hit = attack(3.2), miss = attack(3.2, { dodge: true });
  assert.equal(miss.hitAt, undefined);
  assert.ok(hit.frames.at(-1).z - miss.frames.at(-1).z > .4);
});

test("walking aside as the run begins is soon enough", () => {
  const view = { eye: [0, 12.5, 8.4], look: [0, .5, -1.1], fov: 46, aspect: 1.6, yaw: 0 };
  for (const distance of [2.4, 3.2, 4]) for (const [from, safe] of [[.37, true], [.46, false]]) {
    new r.Game().enter();
    r.setInputs([r.idle()]);
    r.layRun({ seed: 1, players: 1, fixture: "monkey", study: { alone: true } });
    const f = r.fighterAt(0), home = r.Position.at(f).clone(), e = r.addEnemy(ram, home.x, home.z - distance);
    r.Enemy.prey[e] = f;
    r.beginAttack(e, "melee", distance, f);
    let hit = false;
    for (let tick = 0; r.Attacking.has(e) && tick < 240; tick++) {
      r.advance([r.settle({ ...r.idle(), view, x: r.Attacking.cycle[e] > from ? 1 : 0, z: 0, acts: [] })]);
      hit ||= r.Attacking.has(e) && r.Attacking.hit[e] === 1;
    }
    assert.equal(hit, !safe, `${distance} m, walking from ${from}`);
  }
});

test("rams lower their horns in an ordinary run too", () => {
  const { frames, hitAt } = attack(3.2, { fixture: undefined });
  assert.ok(hitAt >= .60 && hitAt < .66);
  assert.ok(frames.every(({ feet }) => feet[0].y < .24 || feet[1].y < .24));
});
