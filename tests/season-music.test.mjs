import assert from "node:assert/strict";
import { readFileSync, readdirSync, statSync } from "node:fs";
import test from "node:test";

const source = readFileSync("src/seasonMusic.ts", "utf8"), periods = JSON.parse(readFileSync("src/ford/year/periods.json", "utf8"));
const seconds = file => (statSync(file).size * 8) / 160_000;

test("each new theme outlasts its period, so its last notes ring into the next round", () => {
  assert.equal(Object.keys(periods).length, 12);
  for (const [name, period] of Object.entries(periods)) {
    const rest = seconds(`src/ford/year/${name}.mp3`) - period;
    assert.ok(rest > 2 && rest < 4.5, `${name} rings for ${rest.toFixed(2)} s`);
  }
});
test("every recording belongs to one wave of one season", () => {
  const used = [...source.matchAll(/theme\("[^"]+", "(\w+)"\)/g)].map(match => match[1]);
  assert.equal(used.length, 16);
  assert.equal(new Set(used).size, 16);
  const recorded = readdirSync("src/ford/year").filter(file => file.endsWith(".mp3")).map(file => file.slice(0, -4));
  assert.deepEqual(used.filter(name => name in periods).sort(), recorded.sort());
});
test("the score of the game does not reach for the themes on trial", () => {
  assert.match(readFileSync("src/ford.ts", "utf8"), /"\.\/ford\/\*\.mp3"/);
  assert.match(readFileSync("src/study.ts", "utf8"), /if \(!devFixtures \|\| this\.music\) return;\s+const \{ SeasonMusic/);
});
