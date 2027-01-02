import assert from "node:assert/strict";
import { existsSync, readFileSync, statSync } from "node:fs";
import { after, before, test } from "node:test";
import { openRules } from "./rules.support.mjs";

let rules, opening, seasonOf, seasonNames;
before(async () => {
  rules = await openRules();
  ({ opening } = await rules.load("/src/opening.ts"));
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
  assert.deepEqual(opening("", shelf({ "montante-run": { seed: -7, wave: 9 }, "montante-run-now": { seed: 3 } })), { season: seasonOf(3, 1) }, "the run as it was left is the later one");
  const { getItem } = { getItem: () => "{broken" };
  assert.ok(opening("", { getItem }).season);
  assert.equal(opening("?play=co-op", shelf({ "montante-run": { seed: -7, wave: 9 } })).seed === undefined, false, "a run for two begins on land of its own");
});

test("nobody guesses the season of a friend's land", () => {
  for (const search of ["?join=ABCD", "?fixture=answers", "?boss=chimera"]) assert.deepEqual(opening(search, shelf({})), {});
});

test("every season has its picture, small enough to come with the page", () => {
  const css = source("src/style.css");
  for (const season of seasonNames) {
    assert.match(css, new RegExp(`\\[data-season="${season}"\\] #game:is\\(\\[data-boot="loading"\\], \\[data-mode="ready"\\]\\) \\{[^}]*loading-${season}\\.webp`));
    const file = new URL(`../src/loading-${season}.webp`, import.meta.url);
    assert.ok(existsSync(file) && statSync(file).size < 4096, "Vite writes it into the stylesheet");
  }
  assert.match(source("src/main.ts"), /nextWorldSeed\(document\.documentElement\.dataset\.seed/, "the game takes the seed that the page has drawn");
});

test("on a low screen the title is as large and as high while loading as it is after", () => {
  assert.match(source("src/book/book.css"), /max-height:520px\) \{\s*(\/\*[^]*?\*\/\s*)?&:is\(:not\(\[data-mode\]\),\[data-mode="ready"\]/);
  assert.doesNotMatch(source("index.html"), /id="game"[^>]*data-mode/);
});
