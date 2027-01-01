import assert from "node:assert/strict";
import { after, test } from "node:test";
import { Texture, TextureLoader, Vector3, Vector4 } from "three";
import { createServer } from "vite";

const server = await createServer({ server: { middlewareMode: true, hmr: false, ws: false, watch: null }, appType: "custom" });
after(() => server.close());
const load = path => server.ssrLoadModule(path);
const { greatbow, jackalForm } = await load("/src/bestiary.ts");
const { hornBow } = await load("/src/greatbow.ts");

test("the bow is two horns that clear from root to tip, and their tips hold the string while it is drawn", async t => {
  t.mock.method(TextureLoader.prototype, "load", () => new Texture());
  const { Figure } = await load("/src/figures.ts");
  hornBow.value = true;
  const f = new Figure(true, jackalForm);
  t.after(() => { f.dispose(); hornBow.value = false; });
  const all = name => f.nodes.filter(node => node.name === name), grain = new Vector4(), at = new Vector3();
  const horn = mesh => {
    const { center, hornGrain } = mesh.geometry.attributes, rows = [];
    for (let i = 0; i < center.count; i++) if (grain.fromBufferAttribute(hornGrain, i).w > 1.5) rows.push({ y: center.getY(i), at: new Vector3().fromBufferAttribute(center, i), tip: grain.w - 2 });
    return rows.sort((a, b) => a.y - b.y);
  };
  for (const [i, limb] of all("bow-limb").entries()) {
    const near = horn(limb), far = horn(all("bow-tip")[i]), mean = rows => rows.reduce((sum, { tip }) => sum + tip, 0) / rows.length;
    assert.ok(near.length > 500 && far.length > 400);
    assert.ok(mean(near.slice(0, 60)) < .02, "the root is clear");
    assert.ok(mean(far.slice(-20)) > .95, "the tip is dull");
    assert.ok(Math.abs(mean(near.slice(-60)) - mean(far.slice(0, 60))) < .06, "the horn changes at the joint");
  }
  f.act.aim = new Vector3(1, 1, -9); f.act.move = "bow";
  const ends = new Vector3();
  for (let i = 0; i <= 50; i++) {
    const phase = i / 50;
    f.animate(phase * greatbow.duration, 0, phase, 1, 0);
    f.root.updateMatrixWorld(true);
    const strings = all("bow-string");
    for (const tip of all("bow-tip")) {
      // The ring is around the end of the horn, and so is the string.
      const ring = tip.localToWorld(new Vector3(0, .65, .07));
      const nearest = Math.min(...strings.flatMap(string => [-.5, .5].map(y => string.localToWorld(ends.set(0, y, 0)).distanceTo(ring))));
      assert.ok(nearest < .03, `the string left its horn by ${nearest} at ${phase}`);
      const model = horn(tip).slice(-200), gap = Math.min(...model.map(row => tip.localToWorld(at.copy(row.at)).distanceTo(ring)));
      assert.ok(gap < .045, `the horn ends ${gap} from its ring`);
    }
  }
});

test("only a drawn bow glows, only in the dark, and each by itself", async () => {
  const { BowLook } = await load("/src/greatbow.ts");
  const one = new BowLook(), other = new BowLook(), heat = look => look.materials[0].uniforms.hornHeat.value;
  for (const look of [one, other]) for (const joint of ["bow", "bow-limb", "bow-tip"]) look.make(joint);
  other.update(0, .2);
  one.update(1, 0); assert.equal(heat(one), 0, "it glows by day");
  one.update(.5, .2); const half = heat(one);
  one.update(1, .2); assert.ok(heat(one) > half && half > 0);
  assert.equal(heat(other), 0, "the other one's bow glows along");
  one.update(-.1, .2); assert.equal(heat(one), 0, "it glows once the arrow is gone");
});
