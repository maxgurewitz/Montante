import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { test } from "node:test";
import { createServer } from "vite";
import { renderLine, scoreLine } from "../tools/fairy_voice.mjs";

test("words keep their nonsense syllables across lines, while punctuation changes delivery", () => {
  const phonetics = notes => notes.map(({seed,vowel,glide,onset}) => [seed,vowel,glide,onset]);
  const word = scoreLine("Chimera.", "explain");
  const question = scoreLine("Chimera?", "explain");
  const warning = scoreLine("Look out! The Hollow Chimera!", "alert");
  assert.deepEqual(phonetics(word),phonetics(question));
  assert.deepEqual(phonetics(word),phonetics(warning.slice(-word.length)));
  assert.ok(question.at(-1).bend > 0 && word.at(-1).bend < 0);
  assert.ok(scoreLine("Go, go!", "invite")[1].at > scoreLine("Go go!", "invite")[1].at+.07);
  assert.deepEqual(renderLine("Chimera?", "explain"), renderLine("Chimera?", "explain"));
  assert.notDeepEqual(renderLine("Chimera?", "explain"), renderLine("Chimera.", "explain"));
});

test("the baked bank covers every authored caption and gives each a distinct, audible take", async t => {
  const server=await createServer({server:{middlewareMode:true,hmr:false,ws:false,watch:null},appType:"custom"});
  t.after(()=>server.close());
  const {fairyScript, prompts, rewardWords}=await server.ssrLoadModule("/src/fairyScript.ts");
  const {cues}=await server.ssrLoadModule("virtual:fairy-speech");
  assert.deepEqual(Object.keys(cues).sort(),[...fairyScript.keys()].sort());
  const takes=new Set();
  let end=0;
  for (const [text,[offset,duration]] of Object.entries(cues)) {
    const pcm=renderLine(text,fairyScript.get(text));
    assert.ok(offset >= end-1e-6 && duration > .2,text);
    end=offset+duration;
    assert.ok(Math.abs(duration-pcm.length/22050-.10)<.001);
    assert.ok(pcm.some(sample=>Math.abs(sample)>2000),text);
    const digest=createHash("sha256").update(Buffer.from(pcm.buffer)).digest("hex");
    assert.ok(!takes.has(digest),text);takes.add(digest);
  }
  for(const version of [prompts.touch,prompts.desktop])
    for(const text of Object.values(version)) assert.ok(cues[text]);
  for(const item of Object.values(rewardWords))
    for(const text of [item.description,item.touchDescription]) assert.ok(cues[text]);
});
