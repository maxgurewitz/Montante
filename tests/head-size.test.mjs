import assert from "node:assert/strict";
import { after, before, mock, test } from "node:test";
import { Plane, Quaternion, Scene, Texture, TextureLoader, Triangle, Vector3 } from "three";
import { openRules } from "./rules.support.mjs";

let r, cast, bestiary, headSizeOf, gazeOf, poseBeast, bodyOf, poseEnemy, momentOf, Figure, DeathFX, CorpseStore;
before(async () => {
  mock.method(TextureLoader.prototype, "load", () => new Texture());
  r = await openRules();
  ({ cast, bestiary, headSizeOf, gazeOf } = await r.load("/src/bestiary.ts"));
  ({ bodyOf, poseEnemy, momentOf } = await r.load("/src/rules/bodies.ts"));
  ({ poseBeast } = await r.load("/src/beastPose.ts"));
  ({ Figure, DeathFX } = await r.load("/src/figures.ts"));
  ({ CorpseStore } = await r.load("/src/corpseStore.ts"));
});
after(async () => { mock.restoreAll(); await r?.close?.(); });
const smallHeaded = ["folk-goat", "folk-wolf", "folk-monkey", "folk-hyena"];
const lay = () => {
  new r.Game().enter();
  r.setInputs([r.idle()]);
  r.layRun({ seed: 5, players: 1, study: { alone: true } });
};
const headOf = form => {
  for (const e of r.living.enemies.list()) r.destroy(e);
  const e = r.addEnemy(form, 6, -6);
  poseEnemy(e);
  return { e, head: bodyOf(e).head };
};

test("those with small faces have a larger head than they were made with", () => {
  lay();
  for (const form of cast) {
    const { species } = bestiary[form], size = headOf(form).head.scale.x;
    assert.equal(size, headSizeOf(form));
    assert.ok(smallHeaded.includes(species) ? size > 1 && size < 1.7 : size === 1, `${species}: ${size}`);
  }
});

test("they look up, but a strike keeps its own way with the head", () => {
  const pitch = ({ head }) => Math.asin(new Vector3(0, 0, -1).applyQuaternion(head.getWorldQuaternion(new Quaternion())).y);
  lay();
  for (const form of cast) {
    const { species } = bestiary[form], own = headOf(form), up = pitch(own);
    if (["jackal", "folk-crocodile"].includes(species)) { assert.equal(gazeOf(form), 0); continue; }
    assert.ok(up > .15 && up < .6, `${species}: ${up}`);
    // The vulture spits. The hyena is between two of its swipes then.
    if (["turkey-vulture", "folk-hyena"].includes(species)) continue;
    r.Attacking.add(own.e, { cycle: .5, before: .5 });
    r.Melee.add(own.e, {});
    const strike = gaze => { const rig = bodyOf(own.e); rig.bones.rest(); poseBeast(rig, { ...momentOf(own.e), gaze }); return pitch(rig); };
    assert.ok(Math.abs(strike(gazeOf(form)) - strike(0)) < 1e-6, `${species} strikes elsewhere`);
  }
});

test("a large head stays large on the dead", () => {
  lay();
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
