import assert from "node:assert/strict";
import { after, before, mock, test } from "node:test";
import { Plane, Scene, Texture, TextureLoader, Triangle, Vector3 } from "three";
import { openRules } from "./rules.support.mjs";

let r, isFolk, redrawn, Figure, DeathFX, CorpseStore, BeastHair, wearNewCoats, bestiary, furred, pickFight;
before(async () => {
  mock.method(TextureLoader.prototype, "load", () => new Texture());
  r = await openRules();
  ({ Figure, DeathFX } = await r.load("/src/figures.ts"));
  ({ CorpseStore } = await r.load("/src/corpseStore.ts"));
  ({ BeastHair, wearNewCoats } = await r.load("/src/beastHair.ts"));
  ({ bestiary, isFolk } = await r.load("/src/bestiary.ts"));
  ({ furred, redrawn } = await r.load("/src/rules/fixtures.ts"));
  ({ pickFight } = await r.load("/src/rules/waves.ts"));
});
after(async () => { mock.restoreAll(); await r?.close?.(); });
const formOf = species => bestiary.findIndex(kind => kind.species === species);
const hairOf = fig => fig.bones.flatMap(({ node }) => BeastHair.of(node.children[0]) ?? []);

test("those with a coat grow hair once it is asked for, and the others never do", () => {
  const wolf = new Figure(true, formOf("wolf"));
  assert.equal(hairOf(wolf).length, 0, "an ordinary run keeps the old coats");
  wearNewCoats(true);
  for (const [form, { species }] of bestiary.entries()) {
    const fig = new Figure(true, formOf(species)), hair = hairOf(fig);
    fig.animate(0, 0, -1, 1, 0);
    const grown = hairOf(fig), many = grown.reduce((sum, { geometry }) => sum + geometry.userData.hairs, 0);
    if (!furred.includes(species) && !isFolk(form)) { assert.equal(grown.length + hair.length, 0, species); continue; }
    // Only a few strands are left on the crocodile.
    assert.ok(species === "folk-crocodile" ? many > 40 && many < 200 : many > 5000 && many < 46000, `${species}: ${many} hairs`);
    for (const { geometry, parent } of grown) {
      const box = parent.geometry.boundingBox.clone().expandByScalar(.03), root = geometry.getAttribute("root"), at = new Vector3();
      for (const name of ["root", "lie", "outward", "tuft", "dye"]) assert.ok(geometry.getAttribute(name).array.every(Number.isFinite), `${species} ${parent.parent.name} ${name}`);
      for (let i = 0; i < root.count; i += 9) assert.ok(box.containsPoint(at.fromBufferAttribute(root, i)), `${species} ${parent.parent.name}: a hair grows in the air`);
    }
    fig.dispose();
  }
  // Another one of the kind has the same hair.
  wolf.animate(0, 0, -1, 1, 0);
  const other = new Figure(true, formOf("wolf"));
  other.animate(0, 0, -1, 1, 0);
  assert.deepEqual(hairOf(wolf).map(h => h.geometry.id), hairOf(other).map(h => h.geometry.id));
  wearNewCoats(false);
  other.animate(.1, 0, -1, 1, 0);
  assert.ok(hairOf(other).length && hairOf(other).every(h => !h.visible), "the old coat comes back");
});

test("a cut leaves hair on both halves, each on its own side, and takes it along at the end", () => {
  wearNewCoats(true);
  const scene = new Scene(), store = new CorpseStore(scene), fig = new Figure(true, formOf("wolf"));
  scene.add(fig.root);
  fig.animate(0, 0, -1, 1, 0);
  fig.root.updateMatrixWorld(true);
  const node = fig.bones.find(({ node }) => node.name === "spine").node, point = node.localToWorld(new Vector3(0, .5, 0));
  const plane = new Plane().setFromNormalAndCoplanarPoint(new Vector3(0, 1, 0), point), at = (x, z) => point.clone().add(new Vector3(x, 0, z));
  const a = new Triangle(at(-2, -2), at(2, -2), at(2, 2)), b = new Triangle(a.a, a.c, at(-2, 2));
  const body = new DeathFX(fig, scene, { point, plane, sweep: [a, b], travel: new Vector3(1, 0, 0), speed: 18, edgeFraction: .8, edgeSide: 1 }, new Vector3(), undefined, undefined, undefined, store);
  const hair = [];
  scene.traverse(object => { if (object instanceof BeastHair) hair.push(object); });
  const halves = hair.filter(({ parent }) => /cut$/.test(parent.parent.name) && /^spine/.test(parent.parent.name));
  assert.equal(halves.length, 2);
  const [one, two] = halves.map(({ material }) => material.uniforms.cutPlane.value);
  assert.ok(one.clone().add(two).length() < 1e-6 && one.length() > .5, "the halves face each other");
  let gone = 0;
  for (const { material } of hair) material.addEventListener("dispose", () => gone++);
  for (let i = 0; i < 60 * 5; i++) body.update(1 / 60);
  body.dispose();
  assert.equal(gone >= hair.length, true, "no hair outlives its animal");
  let left = 0;
  scene.traverse(object => { if (object instanceof BeastHair) left++; });
  assert.equal(left, 0);
  store.dispose();
  wearNewCoats(false);
});

test("the study brings everyone with a coat, holds them still and lets them loose", () => {
  const game = new r.Game().enter();
  r.setInputs([r.idle()]);
  r.layRun({ seed: 5, players: 1, fixture: "hair", study: { still: true, folk: false } });
  const step = n => { for (let i = 0; i < n; i++) { game.enter(); r.Health.left[r.fighterAt(0)] = 100; r.advance([{ ...r.idle(), acts: [] }]); } };
  r.advance([{ ...r.idle(), acts: [{ k: "begin" }] }]);
  const packed = () => r.living.enemies.list().map(e => bestiary[r.Enemy.form[e]].species), places = () => r.living.enemies.list().map(e => r.Position.at(e).toArray());
  assert.deepEqual(packed(), [...furred]);
  const before = places();
  step(240);
  assert.deepEqual(places(), before);
  pickFight("goat", 3);
  assert.deepEqual(packed(), ["goat", "goat", "goat"]);
  const stood = places();
  r.Study.still[r.arena] = 0;
  step(120);
  assert.notDeepEqual(places(), stood);
  for (const e of r.living.enemies.list()) r.destroy(e);
  step(900);
  assert.deepEqual(packed(), ["goat", "goat", "goat"], "they come back");
  // The same animals as they were drawn anew.
  r.Study.folk[r.arena] = 1;
  pickFight(undefined, 3);
  assert.deepEqual(packed(), redrawn.map(name => "folk-" + name));
  pickFight("crocodile", 3);
  assert.deepEqual(packed(), ["folk-crocodile"], "a large one comes alone");
  pickFight("wolf", 3);
  assert.deepEqual(packed(), Array(3).fill("folk-wolf"));
});

test("a head that is cut in two keeps an eye on either side, and the skin closes over every part", () => {
  for (const form of bestiary.keys()) {
    if (!isFolk(form)) continue;
    const scene = new Scene(), store = new CorpseStore(scene), fig = new Figure(true, form), { species } = bestiary[form];
    for (const { node } of fig.bones) {
      const { geometry } = node.children[0], index = geometry.getIndex();
      assert.ok(index?.count > 60, `${species} ${node.name}`);
      assert.ok(geometry.getAttribute("position").array.every(Number.isFinite), `${species} ${node.name}`);
    }
    scene.add(fig.root);
    fig.root.updateMatrixWorld(true);
    const { node } = fig.bones.find(({ node }) => node.name === "head"), point = node.localToWorld(new Vector3(0, .22, -.05));
    const plane = new Plane().setFromNormalAndCoplanarPoint(new Vector3(1, 0, 0), point), at = (y, z) => point.clone().add(new Vector3(0, y, z));
    const a = new Triangle(at(-2, -2), at(2, -2), at(2, 2)), b = new Triangle(a.a, a.c, at(-2, 2));
    const body = new DeathFX(fig, scene, { point, plane, sweep: [a, b], travel: new Vector3(0, 0, 1), speed: 18, edgeFraction: .8, edgeSide: 1 }, new Vector3(), undefined, undefined, undefined, store);
    const halves = [];
    scene.traverse(o => { if (/^head-.*cut$/.test(o.name)) halves.push(o); });
    assert.equal(halves.length, 2, species);
    for (const half of halves) assert.ok(half.children[0].children.some(({ name }) => name === "loose"), species);
    for (let i = 0; i < 60 * 14; i++) body.update(1 / 60);
    body.dispose();
    store.dispose();
  }
});
