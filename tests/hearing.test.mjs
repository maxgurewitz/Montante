import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { createServer } from "vite";
import { renderLine, scoreLine, sampleRate } from "../tools/fairy_voice.mjs";
import { hearingFiles, isHearing } from "../tools/hearing.mjs";

// How far apart the pulses of a voice are, as the pitch that makes.
function pitch(pcm, from) {
  let best = 0, period = 0;
  for (let lag = Math.ceil(sampleRate/400); lag <= sampleRate/70; lag++) {
    let cross = 0, left = 0, right = 0;
    for (let i = from; i < from+500; i++) { const a = pcm[i], b = pcm[i+lag]; cross += a*b; left += a*a; right += b*b; }
    const similarity = cross/Math.sqrt(left*right);
    if (similarity > best+.02) { best = similarity; period = lag; }
  }
  return sampleRate/period;
}
const middle = ([note]) => Math.floor(sampleRate*(note.at+.6*note.seconds));

test("a fighter babbles the fairy's words in a man's voice, each in his own", () => {
  const say = who => pitch(renderLine("Oh.", who), middle(scoreLine("Oh.", who)));
  assert.ok(say("explain") > 200);
  assert.ok(say("swordsman") > 95 && say("swordsman") < 145);
  assert.ok(say("partner") > say("swordsman")*1.1 && say("partner") < 180);
  const syllables = who => scoreLine("Behind you, by the big oak!", who).map(({ seed }) => seed);
  assert.deepEqual(syllables("partner"), syllables("explain"));
});

test("whatever a player says can be babbled, and soon enough", () => {
  const said = "Wait, there's 3 of them: the archer, the boar and … José's goat?! I'll go left and you take the one by the oak.";
  const began = performance.now(), line = renderLine(said, "partner"), took = performance.now()-began;
  assert.ok(line.length/sampleRate > 2 && line.length/sampleRate < 12);
  assert.ok(line.every(Number.isFinite));
  assert.ok(took < line.length/sampleRate*1000, `it took ${took} ms`);
  assert.throws(() => renderLine("…!", "partner"));
});

test("only the very files that were tried are taken for hearing", () => {
  assert.equal(Object.keys(hearingFiles).length, 7);
  assert.ok(!isHearing("tokenizer.bin", Buffer.from("something else")));
});

// The microphone's part that runs on the browser's thread for sound.
async function tapped(from, frames) {
  const vite = await createServer({ server: { middlewareMode: true }, appType: "custom", logLevel: "silent" });
  try {
    const source = readFileSync(new URL("../src/hearing/microphone.ts", import.meta.url), "utf8"), { rate } = await vite.ssrLoadModule("/src/hearing/words.ts");
    const code = source.slice(source.indexOf("`registerProcessor")+1, source.indexOf("});`;")+3).replaceAll("${rate / 10}", rate/10).replaceAll("${rate}", rate);
    let Tap;
    const out = [], base = class { port = { postMessage: samples => out.push(samples.slice()) }; };
    new Function("registerProcessor", "AudioWorkletProcessor", "sampleRate", code)((_, it) => { Tap = it; }, base, from);
    const node = new Tap();
    for (let at = 0; at < frames.length; at += 128) node.process([[frames.subarray(at, at+128), frames.subarray(at, at+128)]]);
    return { rate, heard: Float32Array.from(out.flatMap(part => [...part])) };
  } finally { await vite.close(); }
}
test("the microphone comes out at the right speed, whatever rate it has", async () => {
  for (const from of [48000, 44100, 16000]) {
    const { rate, heard } = await tapped(from, Float32Array.from({ length: from }, (_, i) => Math.sin(2*Math.PI*200*i/from)));
    assert.ok(Math.abs(heard.length-rate) <= rate/10, `${from}: ${heard.length}`);
    let crossings = 0;
    for (let i = 1; i < heard.length; i++) if (heard[i-1] < 0 && heard[i] >= 0) crossings++;
    assert.ok(Math.abs(crossings/(heard.length/rate)-200) < 3, `${from}: ${crossings}`);
    assert.ok(Math.max(...heard) > .9 && Math.max(...heard) <= 1.0001);
  }
});
