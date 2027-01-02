import assert from "node:assert/strict";
import { existsSync, readFileSync, statSync } from "node:fs";
import { after, before, test } from "node:test";
import { openRules } from "./rules.support.mjs";

let rules, opening, seasonOf, seasonNames, edition;
before(async () => {
  rules = await openRules();
  ({ opening } = await rules.load("/src/opening.ts"));
  ({ edition } = await rules.load("/src/edition.ts"));
  ({ seasonOf, seasonNames } = await rules.load("/src/season.ts"));
});
after(() => rules?.close());
const shelf = things => ({ getItem: key => key in things ? JSON.stringify(things[key]) : null });
const source = path => readFileSync(new URL("../" + path, import.meta.url), "utf8");

test("a new run gets its seed and the season of it before the first picture", () => {
  const met = new Set();
  for (let i = 0; i < 200; i++) {
    const { seed, season } = opening("", shelf({}));
    assert.equal(season, seasonOf(seed, 1));
    met.add(season);
  }
  assert.equal(met.size, 4);
  assert.deepEqual(opening("?seed=77", shelf({ "montante-run": { seed: 5, wave: 9 } })), { seed: 77, season: seasonOf(77, 1) });
  assert.equal(opening("", undefined).season?.length > 0, true, "a browser that keeps nothing can play, too");
});

test("a run that waits is met in the season it has come to, and no other seed is drawn", () => {
  for (const wave of [1, 5, 6, 12, 20]) assert.deepEqual(opening("", shelf({ "montante-run": { seed: -7, wave, stage: "fight" } })), { season: seasonOf(-7, wave) });
  assert.deepEqual(opening("", shelf({ "montante-run": { seed: -7, wave: 5, stage: "reward" } })), { season: seasonOf(-7, 5, true) });
  assert.deepEqual(opening("", shelf({ "montante-run": { seed: -7, wave: 9 }, "montante-run-now": { seed: 3, edition } })), { season: seasonOf(3, 1) }, "the run as it was left is the later one");
  const { getItem } = { getItem: () => "{broken" };
  assert.ok(opening("", { getItem }).season);
  assert.equal(opening("?play=co-op", shelf({ "montante-run": { seed: -7, wave: 9 } })).seed === undefined, false, "a run for two begins on land of its own");
});

test("the page means the same run as the game does", () => {
  const save = { seed: -7, wave: 9, stage: "fight", played: 900 }, met = things => opening("", shelf(things));
  const other = seasonNames.find(name => name !== seasonOf(-7, 9)), copy = { seed: -7, played: 950, edition, season: other };
  assert.deepEqual(met({ "montante-run": save, "montante-run-now": copy }), { season: other }, "as it was left, maybe after the boss fell");
  assert.deepEqual(met({ "montante-run": save, "montante-run-now": { ...copy, played: 800 } }), { season: seasonOf(-7, 9) }, "the checkpoint is later");
  // A new version of the game can't read the copy, and goes on from the checkpoint.
  const old = { ...copy, seed: 3, edition: edition + 1 };
  assert.deepEqual(met({ "montante-run": save, "montante-run-now": old }), { season: seasonOf(-7, 9) });
  const { seed, season } = met({ "montante-run-now": old });
  assert.equal(season, seasonOf(seed, 1), "without one it is a new run");
});

test("the game lays the land of a waiting run in the season of the picture, never first in another", () => {
  const main = source("src/main.ts");
  assert.match(main, /campaign \? !laidOut && pictured \|\| seasonOf/);
  assert.match(main, /runStore\.keep\([^;]*season: seasonNow\(\)/);
  assert.match(source("vite.config.ts"), /build\(\{ configFile: false[^]*?define: rulesOf/, "the page knows the edition, too");
});

test("nobody guesses the season of a friend's land", () => {
  for (const search of ["?join=ABCD", "?fixture=horns", "?boss=chimera"]) assert.deepEqual(opening(search, shelf({})), {});
});

test("every season has its picture, small enough to come with the page", () => {
  const css = source("src/style.css");
  for (const season of seasonNames) {
    assert.match(css, new RegExp(`\\[data-season="${season}"\\] #game:is\\(\\[data-boot="loading"\\], \\[data-mode="ready"\\], \\[data-arrives\\]\\) \\{[^}]*loading-${season}\\.webp`));
    const file = new URL(`../src/loading-${season}.webp`, import.meta.url);
    assert.ok(existsSync(file) && statSync(file).size < 4096, "Vite writes it into the stylesheet");
  }
  assert.match(source("src/main.ts"), /nextWorldSeed\(document\.documentElement\.dataset\.seed/, "the game takes the seed that the page has drawn");
});

test("on a low screen the title is as large and as high while loading as it is after", () => {
  assert.match(source("src/book/book.css"), /max-height:520px\) \{\s*(\/\*[^]*?\*\/\s*)?&:is\(:not\(\[data-mode\]\),\[data-mode="ready"\]/);
  assert.doesNotMatch(source("index.html"), /id="game"[^>]*data-mode/);
});
