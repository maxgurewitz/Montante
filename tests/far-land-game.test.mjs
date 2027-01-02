import assert from "node:assert/strict";
import { after, before, test } from "node:test";
import { openRules } from "./rules.support.mjs";

let rules, ux;
before(async () => {
  rules = await openRules();
  ux = await rules.load("/src/ux/machine.ts");
});
after(() => rules?.close());

test("it is the whole campaign, with more quiet between the waves", () => {
  const quiet = fixture => {
    new rules.Game().enter();
    rules.setInputs([rules.idle()]);
    rules.layRun({ seed: 1, players: 1, fixture });
    return rules.Study.quiet[rules.arena];
  };
  assert.equal(quiet("far-land-game"), 10);
  assert.ok(quiet(undefined) < 3);
});

test("it never touches the run that is kept, and goes on after a night", () => {
  const can = { pick: true, begins: undefined, pinned: false, online: { is: "no", why: "serverless" }, device: { is: "computer" } };
  const solo = { wave: 7, kills: 40, whole: true }, kept = { solo };
  let now = { ux: ux.open(can, { scene: undefined, invite: undefined, entry: undefined }), kept };
  const then = happening => { now = ux.step(now.ux, happening, now.kept); };
  then({ k: "loaded" });
  then({ k: "shown" });
  then({ k: "new" });
  then({ k: "pick", scene: ux.trial, named: undefined });
  if (now.ux.dialog?.is === "replace") then({ k: "replace" });
  assert.equal(now.ux.scene, ux.trial);
  assert.equal(now.ux.place.at, "fight");
  assert.equal(now.kept.solo, solo);
  then({ k: "fell", seen: true });
  then({ k: "settled" });
  assert.equal(now.kept.solo, solo);
  then({ k: "go" });
  assert.deepEqual(now.does.map(({ k }) => k), ["night"]);
  assert.equal(now.kept.solo, solo);
});

test("the long quiet is only for packs, and a boss comes as soon as ever", async () => {
  const waves = await rules.load("/src/rules/waves.ts"), { Study, Wave } = rules;
  const quiet = (fixture, wave) => {
    new rules.Game().enter();
    rules.setInputs([rules.idle()]);
    rules.layRun({ seed: 1, players: 1, fixture });
    Wave.number[rules.arena] = wave;
    return [waves.quietFor(), Study.quiet[rules.arena]];
  };
  for (const wave of [1, 2, 3, 5, 6]) assert.equal(quiet("far-land-game", wave)[0], 10);
  for (const wave of [4, 9, 14]) assert.equal(quiet("far-land-game", wave)[0], quiet(undefined, wave)[0]);
  const [now, always] = quiet(undefined, 4);
  assert.equal(now, always);
});

test("no weather breaks over a boss, and what is left of it clears at once", async () => {
  const waves = await rules.load("/src/rules/waves.ts"), { Run, Wave, arena } = rules;
  new rules.Game().enter();
  rules.setInputs([rules.idle()]);
  rules.layRun({ seed: 1, players: 1, fixture: "far-land-game" });
  for (const lift of rules.openLifts.list()) rules.destroy(lift);
  Run.stage.set(arena, "playing");
  Wave.intermission[arena] = 0;
  for (const [wave, fighting] of [[2, true], [4, true], [5, false], [6, true], [10, false]]) {
    Wave.number[arena] = wave;
    assert.equal(waves.weatherOfFight().fighting, fighting, `wave ${wave}`);
  }
  Wave.number[arena] = 5;
  assert.equal(waves.weatherOfFight().quiet, 0);
});
