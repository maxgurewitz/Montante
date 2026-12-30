import assert from "node:assert/strict";
import { readFileSync, statSync } from "node:fs";
import test from "node:test";

const source = readFileSync("src/seasonMusic.ts", "utf8");
const seconds = file => (statSync(file).size * 8) / 160_000;

test("each new theme outlasts its period, so its last notes ring into the next round", () => {
  for (const name of ["thaw", "dumka", "ice"]) {
    const period = Number(source.match(new RegExp(`url: ${name}, period: ([\\d.]+)`))[1]);
    const rest = seconds(`src/ford/year/${name}.mp3`) - period;
    assert.ok(rest > 2 && rest < 4.5, `${name} rings for ${rest.toFixed(2)} s`);
  }
});
test("the score of the game does not reach for the themes on trial", () => {
  assert.match(readFileSync("src/ford.ts", "utf8"), /"\.\/ford\/\*\.mp3"/);
  assert.match(readFileSync("src/study.ts", "utf8"), /if \(!devFixtures \|\| this\.music\) return;\s+const \{ SeasonMusic/);
});
