import assert from "node:assert/strict";
import { after, before, mock, test } from "node:test";
import { Color, PerspectiveCamera, Texture, TextureLoader, Vector3 } from "three";
import { openRules } from "./rules.support.mjs";

let r, glow, bestiary, Figure, eyed, dayNight, cyclopsLives, act;
before(async () => {
  mock.method(TextureLoader.prototype, "load", () => new Texture());
  r = await openRules();
  glow = await r.load("/src/eyeGlow.ts");
  ({ bestiary } = await r.load("/src/bestiary.ts"));
  ({ Figure } = await r.load("/src/figures.ts"));
  ({ eyed } = await r.load("/src/rules/fixtures.ts"));
  ({ dayNight } = await r.load("/src/dayNight.ts"));
  ({ cyclopsLives } = await r.load("/src/rules/cyclops.ts"));
  ({ act } = await r.load("/src/rules/temper.ts"));
});
after(async () => { mock.restoreAll(); await r?.close?.(); });

const formOf = species => bestiary.findIndex(kind => kind.species === species);
const lay = study => {
  const game = new r.Game().enter();
  r.setInputs([r.idle()]);
  r.layRun({ seed: 5, players: 1, fixture: "eyes", study });
  r.advance([{ ...r.idle(), acts: [{ k: "begin" }] }]);
  return n => { for (let i = 0; i < n; i++) { game.enter(); r.Health.left[r.fighterAt(0)] = 100; r.advance([{ ...r.idle(), acts: [] }]); } };
};

test("nobody's eyes glow until they are switched on", () => {
  assert.equal(glow.eyeShine.value, 0);
  assert.equal(new glow.EyeFire().update(1, 10), 0);
});

test("everyone with golden eyes stands in the study, and the Cyclops behind them", () => {
  const step = lay({ still: true });
  assert.deepEqual(r.living.enemies.list().map(e => bestiary[r.Enemy.form[e]].species), [...eyed]);
  assert.ok(cyclopsLives());
  for (const species of eyed) assert.ok(glow.emberOf(formOf(species)));
  for (const species of ["hyena", "monkey", "crocodile", "turkey-vulture"]) assert.equal(glow.emberOf(formOf(species)), undefined);
  step(400);
  assert.equal(r.Cyclops.state.of(r.cyclops), "roam");
  assert.ok(r.living.enemies.count === 4 && cyclopsLives());
});

test("eyes flare as a blow is prepared, and nearly go out in a stumble", () => {
  lay({ still: true });
  const ram = r.living.enemies.list()[0], heat = () => glow.beastHeat(ram), calm = heat();
  act(ram, "paw");
  const begun = heat();
  r.Acting.age[ram] = .95 * r.Acting.length[ram];
  assert.ok(begun < calm + .1 && heat() > 2.5 * calm);
  act(ram, "charge");
  const flare = heat();
  act(ram, "stumble");
  assert.ok(heat() < calm / 2 && flare > 3 * calm);
  r.Acting.remove(ram);
  r.Temper.grudge[ram] = 1;
  assert.ok(heat() > calm);
  const c = r.cyclops, usual = glow.giantHeat();
  r.Cyclops.state.set(c, "attack"); r.Cyclops.move.set(c, "grab"); r.Cyclops.age[c] = .9;
  assert.ok(glow.giantHeat() > 2 * usual);
  r.Cyclops.blind[c] = 1;
  assert.equal(glow.giantHeat(), 0);
});

test("nothing of it shows before the sun has set", () => {
  const at = hour => { dayNight.setHour(hour); return glow.darkness(); };
  assert.ok(at(7) === 0 && at(13) === 0 && at(17) === 0 && at(22) > .18 && at(22) < .25);
});

test("a halo hangs at each eye, seen from the front only, and death puts both out", () => {
  const fig = new Figure(true, formOf("wolf")), halos = new glow.EyeHalos(), tint = new Color(1, .5, 0), eye = new PerspectiveCamera().position;
  fig.root.updateMatrixWorld(true);
  const count = () => { halos.begin(); fig.gaze.each((at, way, radius) => halos.add(at, way, radius, tint, 1, eye)); halos.end(); return halos.mesh.geometry.instanceCount; };
  const middle = new Vector3(), ahead = new Vector3();
  fig.gaze.each((at, way) => { middle.addScaledVector(at, .5); ahead.add(way); });
  eye.copy(middle).addScaledVector(ahead.normalize(), 3);
  assert.equal(count(), 2);
  eye.copy(middle).addScaledVector(ahead, -3);
  assert.equal(count(), 0);
  fig.gaze.glow.value.copy(tint); fig.gaze.hornHeat.value = 1;
  fig.gaze.stop();
  assert.ok(fig.gaze.glow.value.r === 0 && fig.gaze.hornHeat.value === 0);
});
