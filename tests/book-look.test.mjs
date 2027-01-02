import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import { test } from "node:test";

const folder = new URL("../src/book/", import.meta.url), css = readFileSync(new URL("book.css", folder), "utf8").replace(/\/\*[^]*?\*\//g, "");

// The selectors that stand outside every other rule.
function outermost(text) {
  const found = [];
  let depth = 0, start = 0;
  for (let i = 0; i < text.length; i++) {
    if (text[i] === "{" && depth++ === 0) found.push(text.slice(start, i).trim());
    if (text[i] === "}" && --depth === 0) start = i + 1;
  }
  assert.equal(depth, 0, "every brace is closed");
  return found;
}

test("the book is on the page from its first picture, over the plain styles", () => {
  const page = readFileSync(new URL("../index.html", import.meta.url), "utf8");
  assert.match(page, /<main id="game" data-book/);
  assert.ok(page.indexOf("/src/style.css") < page.indexOf("/src/book/book.css"));
  for (const rule of outermost(css)) if (!rule.startsWith("@font-face")) assert.match(rule, /^#game\[data-book\]/, rule);
});

test("everything the book is drawn with is there", () => {
  const files = [...css.matchAll(/url\("(\.\/[^"]+)"\)/g)].map(([, file]) => file);
  assert.ok(files.length > 10);
  for (const file of files) assert.ok(existsSync(new URL(file, folder)), file);
});

test("the words under the printed ones are invisible, but still there for the keys and for screen readers", () => {
  const rule = css.match(/\[data-press\]:is\(\[data-page\],#encyclopedia\) \{[^]*?\n  \}/)[0];
  assert.match(rule, /color:#0000 !important/);
  assert.doesNotMatch(rule, /visibility:hidden|display:none|outline:none/);
  const folio = readFileSync(new URL("folio.ts", folder), "utf8");
  assert.match(folio, /setAttribute\("aria-hidden", "true"\)/, "nobody is read the picture as well");
  assert.match(folio, /webglcontextlost/, "the flat pages come back when the picture is lost");
});

test("every page that turns has a sweep and then a slap to be heard", () => {
  const cues = JSON.parse(readFileSync(new URL("pages.json", folder), "utf8"));
  assert.deepEqual(Object.keys(cues), ["turn", "open", "shut"]);
  assert.ok(cues.turn.length > 5, "the same one never comes twice in a row");
  let after = 0;
  for (const [start, long, lands] of Object.values(cues).flat()) {
    assert.ok(start >= after && lands > 0 && lands < long);
    after = start + long;
  }
  for (const [, , lands] of cues.turn) assert.ok(lands < .6, "it can still be heard as the leaf comes down");
});

test("the list under the picture doesn't move with the length of the text beside it", () => {
  const rule = css.match(/#encyclopedia \{\n[^]*?\n  \}/)[0];
  for (const part of [".screen", "nav"]) assert.match(rule, new RegExp(`\\${part[0] === "." ? part : "b" + part} \\{ grid-area:1 / 1 / -1 / auto; align-self:start;`), part);
});

test("a slider keeps its looks while a page is printed again, or the browser would let go of it", () => {
  const rule = css.match(/\[data-press\]:is\(\[data-page\],#encyclopedia\) \{[^]*?\n  \}/)[0];
  for (const [selector] of rule.matchAll(/:not\([^{]*\{/g)) for (const part of selector.split(/,(?![^(]*\))/)) assert.match(part, /\[type="range"\]/, part);
  assert.match(css, /\[data-folio\] \[type="range"\] \{/);
});

test("the menus and the encyclopedia are pages of one book, as large as each other", () => {
  const folio = readFileSync(new URL("folio.ts", folder), "utf8"), page = readFileSync(new URL("../index.html", import.meta.url), "utf8");
  for (const id of JSON.parse(folio.match(/const order = (\[.*?\])/)[1]).filter(Boolean)) assert.ok(page.includes(`id="${id}"`), id);
  const wide = rule => rule.match(/width:(min\(1080px,96vw\))/)?.[1];
  assert.ok(wide(css.match(/dialog\[open\]\[data-page\], \.menu\[data-page\] \{[^]*?\n  \}/)[0]));
  assert.ok(wide(css.match(/#encyclopedia \{\n[^]*?\n  \}/)[0]));
});

test("the old types are only in the book, and what stands over the game is plain", () => {
  const outer = css.match(/#game\[data-book\] \{\n[^]*?;\n\n/)[0];
  assert.match(outer, /--type:"Over the game"/);
  const old = css.match(/^ *(.*) \{ --type:"Fell"/m)[1];
  for (const page of ["[data-page]", "#encyclopedia"]) assert.ok(old.split(", ").includes(page), page);
  const over = css.slice(css.indexOf("#waiting-sheet, &[data-company] .menu {"));
  assert.doesNotMatch(over, /italic|"Fell"/, "slanted letters are harder to read over a fight");
});

test("what is said over the fight is white on black, without any paper", () => {
  const said = css.match(/\.speech, #giant-speech, #grizzly-speech \{[^}]*\}/)[0];
  assert.match(said, /background:#000; color:#fff;/);
  for (const [rule] of css.matchAll(/(?:\.speech|#\w+-speech)[^{}]*\{[^}]*\}/g)) assert.doesNotMatch(rule, /--paper|url\(/, rule);
});

test("while the game loads there is only the clearing with the title over it, which then comes into focus", () => {
  assert.doesNotMatch(css, /data-boot="loading"/, "the look of loading is the game's own");
});

test("the sticks and the health are gone while the pause lies open, as a phone has no room beside the page", () => {
  assert.match(css, /&:has\(\.menu\[data-page\]\) :is\(header,#pads,#combat-footer\), &\[data-mode="paused"\] #pads \{ visibility:hidden; \}/);
});

test("every kind of page has a whole family of ornaments", () => {
  const families = [...css.matchAll(/--set:(\w+);([^}\n]*)/g)];
  assert.deepEqual(families.map(([, name]) => name).sort(), ["centipede", "chimera", "cyclops", "gem", "grizzly", "knot", "oak", "sun", "sword", "thorn", "vine"]);
  for (const [, name, rest] of families) for (const part of ["band", "tail"]) assert.match(rest, new RegExp(`--${part}:url\\("\\./ornaments/${name}-${part}\\.webp"\\)`));
  for (const season of ["spring", "summer", "autumn", "winter"]) assert.match(css, new RegExp(`\\[data-season="${season}"\\] & \\.rule \\{ --piece:url\\("\\./ornaments/over-${season}\\.webp"\\)`));
});

test("each boss has ornaments of its own, at the ends of its bar and on its page", () => {
  const source = path => readFileSync(new URL("../" + path, import.meta.url), "utf8");
  const order = JSON.parse(source("src/bestiary.ts").match(/bossOrder: readonly BossKind\[\] = (\[.*?\])/)[1]), hud = source("src/view/hud.ts"), entries = source("src/encyclopedia/entries.ts");
  assert.equal(order.length, 4);
  for (const boss of order) {
    assert.ok(hud.includes(`kind: "${boss}"`) && entries.includes(`id: "${boss}"`), boss);
    assert.ok(css.includes(`#boss-hud[data-boss="${boss}"] .bar { --piece:url("./ornaments/over-${boss}.webp"); }`), boss);
    assert.ok(css.includes(`#encyclopedia[data-entry="${boss}"] { --set:${boss};`), boss);
  }
});
