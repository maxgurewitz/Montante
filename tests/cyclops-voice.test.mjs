import assert from "node:assert/strict";
import { after, before, test } from "node:test";
import { Group } from "three";
import { createServer } from "vite";
import { renderLine, scoreLine } from "../tools/fairy_voice.mjs";

let server;
before(async () => { server = await createServer({ server: { middlewareMode: true, hmr: false, ws: false, watch: null }, appType: "custom" }); });
after(() => server?.close());

test("the giant says the fairy's words, two octaves down and far slower", () => {
  const line = "I will crush you flat!", words = notes => notes.map(({ vowel, onset }) => [vowel, onset]);
  const fairy = scoreLine(line, "alert"), giant = scoreLine(line, "snarl");
  assert.deepEqual(words(giant), words(fairy));
  assert.ok(giant.every((note, i) => note.hz < fairy[i].hz / 2.5));
  assert.ok(renderLine(line, "snarl").length > 1.6 * renderLine(line, "alert").length);
});

test("every line of his is baked, with a mouth that opens for it and shuts after it", async () => {
  const { cyclopsScript, giantWords } = await server.ssrLoadModule("/src/cyclopsScript.ts");
  const { cues } = await server.ssrLoadModule("virtual:cyclops-speech");
  assert.deepEqual(Object.keys(cues).sort(), [...cyclopsScript.keys()].sort());
  assert.deepEqual(Object.values(giantWords).flat().sort(), Object.keys(cues).sort());
  for (const [text, [, duration, mouth]] of Object.entries(cues)) {
    assert.ok(duration < 5, text);
    assert.match(mouth, /^\d*9\d*$/, text);
    assert.ok(Number(mouth.at(-1)) <= 2, text);
    assert.ok(Math.abs(mouth.length / 15 - duration + .1) < .1, text);
  }
});

test("his trunk trails a turn of his head, keeps its length, and comes to rest", async () => {
  const { HeavyTrunk } = await server.ssrLoadModule("/src/heavyTrunk.ts");
  const swings = [60, 30].map(rate => {
    const head = new Group(), links = [];
    for (let i = 0; i < 8; i++) { const link = new Group(); link.position.set(0, i ? -.235 : 0, i ? 0 : .5); (links[i - 1] ?? head).add(link); links.push(link); }
    const trunk = new HeavyTrunk(links, .235, []);
    let widest = 0;
    for (let i = 0; i < 6 * rate; i++) {
      head.rotation.y = 1.2 * Math.min(1, i / rate / .3);
      for (const link of links) link.quaternion.identity();
      links[0].rotation.x = -.42;
      trunk.update(1 / rate, 0);
      widest = Math.max(widest, trunk.slack);
    }
    assert.ok(trunk.slack < .03, `still ${trunk.slack} m from rest`);
    return widest;
  });
  assert.ok(swings[0] > .3 && swings[0] < 1, `${swings[0]} m`);
  assert.ok(Math.abs(swings[0] - swings[1]) < .05, "at any frame rate");
});
