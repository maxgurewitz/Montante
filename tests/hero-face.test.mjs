import assert from "node:assert/strict";
import { after, before, test } from "node:test";
import { createServer } from "vite";

let server, Figure, dress;
before(async () => {
  server = await createServer({ server: { middlewareMode: true, hmr: false, ws: false, watch: null }, appType: "custom" });
  ({ Figure } = await server.ssrLoadModule("/src/figures.ts"));
  ({ dress } = await server.ssrLoadModule("/src/livery.ts"));
});
after(() => server?.close());
const faceOf = fighter => fighter.root.getObjectByName("head").children[0];

test("the fighter's face has two open eyes, level with each other, and fits under his hair", () => {
  const { attributes: { center, finish } } = faceOf(new Figure(false, 0)).geometry, eyes = [[], []];
  let wide = 0, front = 0, low = 1;
  for (let i = 0; i < center.count; i++) {
    const x = center.getX(i), y = center.getY(i);
    wide = Math.max(wide, Math.abs(x)); front = Math.min(front, center.getZ(i)); low = Math.min(low, y);
    if (finish.getY(i) < .5) eyes[x < 0 ? 0 : 1].push(y);
  }
  const [left, right] = eyes.map(ys => ys.reduce((a, b) => a + b, 0) / ys.length);
  assert.ok(eyes.every(ys => ys.length > 800));
  assert.ok(Math.abs(left - right) < .002, `${left} and ${right}`);
  assert.ok(wide < .105 && front > -.16 && low > -.05, `${wide} ${front} ${low}`);
});

test("the second fighter keeps the eyes, and gets fair skin and brown hair", () => {
  const fighter = new Figure(false, 0), mesh = faceOf(fighter), before = mesh.geometry.attributes;
  dress(fighter, "bone");
  const { pigment, finish } = mesh.geometry.attributes;
  let brighter = 0, skin = 0;
  for (let i = 0; i < finish.count; i++) {
    const rough = finish.getY(i), was = before.pigment.getX(i), is = pigment.getX(i);
    if (rough < .5) assert.equal(is, was);
    else if (rough < .9) { skin++; if (is > was) brighter++; }
  }
  assert.ok(brighter > .95 * skin);
});
