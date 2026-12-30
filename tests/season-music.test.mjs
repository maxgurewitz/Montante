import assert from "node:assert/strict";
import { readFileSync, statSync } from "node:fs";
import test from "node:test";

const source = readFileSync("src/seasonMusic.ts", "utf8"), periods = JSON.parse(readFileSync("src/ford/year/periods.json", "utf8"));
const seconds = file => (statSync(file).size * 8) / 160_000;

const themes = ["thaw", "skocna", "wedding", "flood", "dumka", "chase", "furiant", "leaves", "ice", "sleigh", "mazurka", "blizzard"];

test("each recording outlasts its period, so its last notes ring into what follows", () => {
  assert.equal(Object.keys(periods).length, 21);
  for (const [name, period] of Object.entries(periods)) {
    const rest = seconds(`src/ford/year/${name}.mp3`) - period;
    assert.ok(rest > 2 && rest < 4.5, `${name} rings for ${rest.toFixed(2)} s`);
  }
});
test("the fixture has the four waves of every season", () => {
  const used = [...source.slice(0, source.indexOf("bossThemes")).matchAll(/theme\("[^"]+", "(\w+)"\)/g)].map(match => match[1]);
  assert.equal(used.length, 16);
  assert.equal(new Set(used).size, 16);
  assert.deepEqual(used.filter(name => name in periods).sort(), themes.toSorted());
});
test("every theme can be left within its bars, and every ending is in its recording", () => {
  const links = JSON.parse(readFileSync("src/ford/year/links.json", "utf8"));
  assert.deepEqual(Object.keys(links), themes);
  for (const name of themes) {
    const length = seconds(`src/ford/year/${name}-links.mp3`);
    let before = 0;
    for (const [cut, offset, duration] of links[name]) {
      assert.ok(cut > before && cut - before < 2.7 && cut < periods[name]);
      assert.ok(duration > .5 && duration < 1.2 && offset + duration < length);
      before = cut;
    }
  }
});
test("three bosses have dances of their own, which can be left at any time", () => {
  const read = file => JSON.parse(readFileSync(`src/ford/bosses/${file}.json`, "utf8")), dances = read("periods"), links = read("links");
  assert.deepEqual(Object.keys(dances), ["oberek", "polonaise", "goral"]);
  assert.deepEqual(Object.keys(links), Object.keys(dances));
  for (const [name, period] of Object.entries(dances)) {
    assert.ok(source.includes(`"${name}"`));
    const rest = seconds(`src/ford/bosses/${name}.mp3`) - period, length = seconds(`src/ford/bosses/${name}-links.mp3`);
    assert.ok(rest > 2 && rest < 4.5, `${name} rings for ${rest.toFixed(2)} s`);
    let before = 0;
    for (const [cut, offset, duration] of links[name]) {
      assert.ok(cut > before && cut - before < 2.7 && cut < period, `${name} at ${cut}`);
      assert.ok(duration > .5 && duration < 2.2 && offset + duration < length);
      before = cut;
    }
  }
});
