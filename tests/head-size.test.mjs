import assert from "node:assert/strict";
import { after, before, mock, test } from "node:test";
import { Plane, Scene, Texture, TextureLoader, Triangle, Vector3 } from "three";
import { openRules } from "./rules.support.mjs";

let r, cast, bestiary, headSizeOf, bodyOf, poseEnemy, momentOf, Figure, DeathFX, CorpseStore;
before(async () => {
  mock.method(TextureLoader.prototype, "load", () => new Texture());
  r = await openRules();
  ({ cast, bestiary, headSizeOf } = await r.load("/src/bestiary.ts"));
  ({ bodyOf, poseEnemy, momentOf } = await r.load("/src/rules/bodies.ts"));
  ({ Figure, DeathFX } = await r.load("/src/figures.ts"));
  ({ CorpseStore } = await r.load("/src/corpseStore.ts"));
});
after(async () => { mock.restoreAll(); await r?.close?.(); });
const smallHeaded = ["folk-goat", "folk-wolf", "folk-monkey", "folk-hyena"];
const lay = (fixture, study = {}) => {
  const game = new r.Game().enter();
  r.setInputs([r.idle()]);
  r.layRun({ seed: 5, players: 1, fixture, study: { alone: true, ...study } });
  return game;
};
const headOf = (form, heads) => {
  if (heads !== undefined) r.Study.heads[r.arena] = heads;
  for (const e of r.living.enemies.list()) r.destroy(e);
  const e = r.addEnemy(form, 6, -6);
  poseEnemy(e);
  return { e, head: bodyOf(e).head };
};

test("heads are as they were made in the game, and larger where that is tried", () => {
  lay("answers");
  for (const form of cast) assert.equal(headOf(form).head.scale.x, 1, bestiary[form].species);
  lay("heads", { heads: 0 });
  for (const form of cast) {
    const { species } = bestiary[form];
    assert.equal(headSizeOf(form, 1), 1);
    const own = headOf(form, 0).head.scale.x, twice = headOf(form, 2).head.scale.x;
    assert.ok(!smallHeaded.includes(species) ? own === 1 && twice === 1 : own > 1 && own < 2 && twice === 2, `${species}: ${own}, ${twice}`);
  }
});

test("they hold still until they are let loose", () => {
  const game = lay("heads", { still: true });
  r.advance([{ ...r.idle(), acts: [{ k: "begin" }] }]);
  const e = r.addEnemy(cast.at(-1), 4, -4), from = r.Position.at(e).toArray(), step = n => { for (let i = 0; i < n; i++) { game.enter(); r.advance([r.idle()]); } };
  step(120);
  assert.deepEqual(r.Position.at(e).toArray(), from);
  r.Study.still[r.arena] = 0;
  step(60);
  assert.notDeepEqual(r.Position.at(e).toArray(), from);
});

test("a large head stays large on the dead", () => {
  lay("heads", { heads: 1.5 });
  for (const form of cast) {
    if (!smallHeaded.includes(bestiary[form].species)) continue;
    const { e } = headOf(form), scene = new Scene(), store = new CorpseStore(scene), fig = new Figure(true, form), up = new Vector3(0, 1, 0);
    scene.add(fig.root);
    fig.animate(0, 0, -1, 1, 0, momentOf(e));
    fig.root.updateMatrixWorld(true);
    const find = name => fig.bones.find(({ node }) => node.name === name).node, large = () => find("head").getWorldScale(new Vector3()).x;
    find("head").scale.setScalar(1.5);
    fig.root.updateMatrixWorld(true);
    const size = large(), point = find("hip").localToWorld(new Vector3(0, .05, 0)), at = (x, z) => point.clone().add(new Vector3(x, 0, z));
    const a = new Triangle(at(-2, -2), at(2, -2), at(2, 2)), b = new Triangle(a.a, a.c, at(-2, 2));
    const body = new DeathFX(fig, scene, { point, plane: new Plane().setFromNormalAndCoplanarPoint(up, point), sweep: [a, b], travel: new Vector3(1, 0, 0), speed: 18, edgeFraction: .8, edgeSide: 1 }, new Vector3(), undefined, undefined, undefined, store);
    for (let i = 0; i < 40; i++) body.update(1 / 60);
    scene.updateMatrixWorld(true);
    assert.ok(Math.abs(large() / size - 1) < .02, `${bestiary[form].species}: ${size} became ${large()}`);
    body.dispose();
    store.dispose();
  }
});
