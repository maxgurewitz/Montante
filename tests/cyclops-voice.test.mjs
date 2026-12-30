import * as T from "three";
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

test("his tail flicks to one side and then the other, and the tip comes last", async () => {
  const { HeavyTrunk } = await server.ssrLoadModule("/src/heavyTrunk.ts"), { Flick } = await server.ssrLoadModule("/src/cyclops.ts");
  const root = new T.Group(), links = Array.from({ length: 4 }, (_, i) => { const link = new T.Group(); if (i) link.position.y = -.48; return link; });
  root.add(links[0]);
  for (let i = 1; i < 4; i++) links[i - 1].add(links[i]);
  const tail = new HeavyTrunk(links, .48, [], { root: 2.1, tip: 1.05, fold: .85 }), flick = new Flick(), tip = new T.Vector3();
  const film = [];
  let flicks = 0, was = Infinity;
  for (let i = 0; i < 60 * 40; i++) {
    flick.update(1 / 60, true);
    if (flick.age < was) flicks++;
    was = flick.age;
    [1.3 + flick.lift, -.3, -.4, -.4].forEach((x, k) => links[k].rotation.set(x, 0, k ? 0 : flick.side));
    root.updateMatrixWorld(true);
    tail.update(1 / 60, flick.strain);
    film.push({ base: links[1].getWorldPosition(new T.Vector3()).x, tip: links[3].localToWorld(tip.set(0, -.48, 0)).x });
  }
  assert.ok(flicks > 7 && flicks < 24, `${flicks}`);
  const widest = name => Math.max(...film.map(at => Math.abs(at[name])));
  assert.ok(widest("base") > .2 && widest("base") < .48, `${widest("base")}`);
  assert.ok(widest("tip") > .7 && widest("tip") < 1.85, `${widest("tip")}`);
  assert.ok(film.some(at => at.tip > .5) && film.some(at => at.tip < -.5));
  const top = name => film.reduce((best, at, i) => Math.abs(at[name]) > Math.abs(film[best][name]) && i < 150 ? i : best, 0);
  assert.ok(top("tip") > top("base"), `${top("tip")} ${top("base")}`);
  for (let i = 1; i < film.length; i++) assert.ok(Math.abs(film[i].tip - film[i - 1].tip) < .3);
  for (let i = 0; i < 300; i++) flick.update(1 / 60, false);
  assert.equal(Math.abs(flick.side), 0, "and it is still when he is dead");
});
