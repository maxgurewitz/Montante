import assert from "node:assert/strict";
import test, { after } from "node:test";
import { openRules } from "./rules.support.mjs";

const r = await openRules(), { Position, Swinging, Wheeling } = r;
after(() => r.close());
const { targetAlong } = await r.load("/src/rules/situation.ts");
const degrees = Math.PI / 180, turn = a => Math.atan2(Math.sin(a), Math.cos(a));

// One strike, `off` degrees from an enemy at some distance that moves sideways.
function strike({ off = 0, d = 4.2, behind = false, speed = () => 0, others = [], drag } = {}) {
  const game = new r.Game().enter(), still = r.idle();
  r.setInputs([still]);
  r.layRun({ seed: 7, players: 1, fixture: "answers", study: { alone: true } });
  const f = r.fighterAt(0), way = behind ? -1 : 1;
  r.advance([{ ...r.idle(), acts: [{ k: "begin" }] }]);
  for (let i = 0; i < 40; i++) r.advance([r.idle()]);
  r.setYaw(f, 0);
  for (const e of r.living.enemies.list()) r.destroy(e);
  for (let i = 0; i < 10; i++) r.advance([r.idle()]);
  const x = Position.x[f], z = Position.z[f], foe = r.addEnemy(0, x, z - way * d), more = others.map(([dx, dz]) => r.addEnemy(0, x + dx, z - dz));
  const heading = (behind ? Math.PI : 0) + off * degrees;
  let along = 0, attack, hit = false, most = 0, fastest = 0, last = 0, yaw;
  for (let t = 0; t < 110; t++) {
    along += speed(t) / 60;
    Position.x[foe] = x + along; Position.z[foe] = z - way * d;
    more.forEach((e, i) => { Position.x[e] = x + others[i][0]; Position.z[e] = z - others[i][1]; r.Health.left[e] = 900; });
    r.Health.left[foe] = 900;
    // It faces him, so that only its place counts.
    r.setYaw(foe, behind ? 0 : Math.PI); r.Acting.remove(foe);
    r.advance([{ ...r.idle(), acts: t ? drag?.(t, heading) ?? [] : [{ k: "strike", heading }] }]);
    if (!Swinging.has(f)) continue;
    attack ??= Wheeling.attack.of(f);
    const pull = Wheeling.pull[f];
    most = Math.max(most, Math.abs(pull)); fastest = Math.max(fastest, Math.abs(pull - last) * 60); last = pull;
    if (Swinging.phase[f] > .55) yaw ??= turn(r.Facing.yaw[f] - heading) / degrees;
    hit ||= r.Sword.struck.has(f, foe);
  }
  game.enter();
  return { attack, hit, most: most / degrees, fastest, yaw };
}
const crossing = v => () => v;

for (const [attack, d] of [["overhead", 2.4], ["overhead", 3.6], ["overhead", 4.2], ["stab", 4.8], ["stab", 5.4]]) test(`${attack} at ${d} m: a true aim meets someone who crosses, from either side`, () => {
  for (const v of [-3, -2, -1, 0, 1, 2, 3]) {
    const own = strike({ d, speed: crossing(v) });
    assert.equal(own.attack, attack);
    assert.ok(own.hit, `${v} m/s`);
  }
});
test("a poor aim behind someone who crosses still misses", () => {
  // Heading grows to the left, and these go right.
  for (const d of [4.2, 4.8, 5.4]) assert.ok(!strike({ d, off: 18, speed: crossing(3) }).hit, `${d} m`);
});
test("whoever turns aside once the strike is settled is missed", () => {
  for (const d of [3.6, 4.2]) for (const side of [-1, 1]) {
    // Standing until then, or going one way and then back.
    assert.ok(!strike({ d, speed: t => t < 27 ? 0 : 6 * side }).hit, `${d} m, a late start`);
    assert.ok(!strike({ d, speed: t => t < 27 ? 3 * side : -9 * side }).hit, `${d} m, a turn back`);
  }
});
test("the lean is partial, limited and gradual, and none is left for an aim that is far off", () => {
  const near = strike({ off: 8 });
  assert.ok(near.yaw < -3 && near.yaw > -6.5, `corrects ${near.yaw} of 8 degrees`);
  for (const off of [-24, -12, 0, 12, 24]) for (const v of [-6, 0, 6]) {
    const { most, fastest } = strike({ off, speed: crossing(v) });
    assert.ok(most < 24.1 && fastest < 1.61, `${most} degrees, ${fastest} rad/s`);
  }
  assert.equal(strike({ off: 27 }).most, 0);
});
test("the turn about leans too", () => {
  const own = strike({ behind: true, d: 2.6, off: 10 });
  assert.equal(own.attack, "about");
  assert.ok(own.most > 3 && own.hit);
  assert.ok(strike({ behind: true, d: 2.6, speed: crossing(2) }).hit);
});
test("wide cuts go exactly where they are aimed", () => {
  for (const options of [{ d: 2.2, off: 15 }, { d: 2.2, off: 60 }, { d: 3, off: 15, speed: crossing(3) }, { d: 2.6, behind: true, off: 10, others: [[1.5, -2]] }]) {
    const { attack, most } = strike(options);
    assert.ok(!["stab", "overhead", "about"].includes(attack));
    assert.equal(most, 0, attack);
  }
});
test("the one nearest to the aim is meant, not the nearest one", () => {
  const game = new r.Game().enter();
  r.setInputs([r.idle()]);
  r.layRun({ seed: 7, players: 1, fixture: "answers", study: { alone: true } });
  const f = r.fighterAt(0), at = Position.at(f);
  for (const e of r.living.enemies.list()) r.destroy(e);
  assert.equal(targetAlong(f, 0, 25 * degrees), undefined);
  const near = r.addEnemy(0, at.x - 2 * Math.sin(20 * degrees), at.z - 2 * Math.cos(20 * degrees));
  assert.equal(targetAlong(f, 0, 25 * degrees).x, Position.x[near]);
  const far = r.addEnemy(0, at.x + 5 * Math.sin(5 * degrees), at.z - 5 * Math.cos(5 * degrees));
  assert.equal(targetAlong(f, 0, 25 * degrees).x, Position.x[far]);
  game.enter();
});
test("another part of a boss that takes over is not a movement", () => {
  const strides = new Set();
  for (const hop of [0, .6]) {
    const own = strike({ d: 4.2, speed: t => t % 8 === 4 ? 60 * hop : t % 8 === 0 && t ? -60 * hop : 0 });
    strides.add(own.attack);
    assert.ok(own.most < 7, `${own.most} degrees`);
  }
  assert.deepEqual([...strides], ["overhead"]);
});
test("a drag still steers, and the lean is added to it", () => {
  const drag = (t, heading) => t > 2 && t < 12 ? [{ k: "aim", heading: heading - 8 * degrees }] : [];
  assert.ok(Math.abs(strike({ off: 8, drag }).yaw + 8) < 2);
});
