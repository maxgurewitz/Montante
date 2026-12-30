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
test("three bosses have themes on trial, which the game itself does not reach for", () => {
  const bosses = JSON.parse(readFileSync("src/ford/bosses/periods.json", "utf8"));
  assert.deepEqual(Object.keys(bosses), ["oberek", "polonaise", "goral"]);
  for (const [name, period] of Object.entries(bosses)) {
    assert.ok(source.includes(`"${name}"`));
    const rest = seconds(`src/ford/bosses/${name}.mp3`) - period;
    assert.ok(rest > 2 && rest < 4.5, `${name} rings for ${rest.toFixed(2)} s`);
  }
  assert.doesNotMatch(readFileSync("src/ford.ts", "utf8"), /ford\/bosses/);
});
test("eight songs have a version with new instruments, bar for bar as long, and the game knows nothing of them", () => {
  const dressed = JSON.parse(readFileSync("src/ford/trial/periods.json", "utf8")), bosses = JSON.parse(readFileSync("src/ford/bosses/periods.json", "utf8"));
  assert.equal(Object.keys(dressed).length, 8);
  for (const [name, period] of Object.entries(dressed)) {
    assert.equal(period, periods[name] ?? bosses[name], name);
    const rest = seconds(`src/ford/trial/${name}.mp3`) - period;
    assert.ok(rest > 2 && rest < 4.5, `${name} rings for ${rest.toFixed(2)} s`);
  }
  assert.doesNotMatch(readFileSync("src/ford.ts", "utf8"), /ford\/trial/);
});
test("the choir sings with either set of instruments, and never in the game", () => {
  const sung = JSON.parse(readFileSync("src/ford/sung/periods.json", "utf8"));
  const bosses = JSON.parse(readFileSync("src/ford/bosses/periods.json", "utf8"));
  assert.deepEqual(Object.keys(sung).sort(), ["blizzard", "dumka", "flood", "goral", "mazurka", "oberek", "polonaise", "wedding"].flatMap(name => ["dumka", "flood"].includes(name) ? [name] : [name, `${name}-old`]));
  for (const [name, period] of Object.entries(sung)) {
    const song = name.replace("-old", "");
    assert.equal(period, periods[song] ?? bosses[song], name);
    const rest = seconds(`src/ford/sung/${name}.mp3`) - period;
    assert.ok(rest > 2 && rest < 4.5, `${name} rings for ${rest.toFixed(2)} s`);
  }
  assert.doesNotMatch(readFileSync("src/ford.ts", "utf8"), /ford\/sung/);
});
