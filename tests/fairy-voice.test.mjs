import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { test } from "node:test";
import { createServer } from "vite";
import { renderLine, scoreLine, sampleRate } from "../tools/fairy_voice.mjs";

test("words keep their nonsense syllables across lines, while punctuation changes delivery", () => {
  const phonetics = notes => notes.map(({seed,vowel,onset}) => [seed,vowel,onset]);
  const word = scoreLine("Chimera.", "explain");
  const question = scoreLine("Chimera?", "explain");
  const warning = scoreLine("Look out! The Motley Chimera!", "alert");
  assert.deepEqual(phonetics(word),phonetics(question));
  assert.deepEqual(phonetics(word),phonetics(warning.slice(-word.length)));
  assert.ok(question.at(-1).bend > 0 && word.at(-1).bend < 0);
  assert.ok(scoreLine("Go, go!", "invite")[1].at > scoreLine("Go go!", "invite")[1].at+.07);
  assert.deepEqual(renderLine("Chimera?", "explain"), renderLine("Chimera?", "explain"));
  assert.notDeepEqual(renderLine("Chimera?", "explain"), renderLine("Chimera.", "explain"));
});

function vowelPitch(pcm,note,fraction) {
  const start=Math.floor(sampleRate*(note.at+fraction*note.seconds));
  let best=0, period=0;
  for(let lag=Math.ceil(sampleRate/450);lag<=sampleRate/150;lag++){
    let cross=0, left=0, right=0;
    for(let i=start;i<start+400;i++){
      const a=pcm[i], b=pcm[i+lag];
      cross+=a*b;left+=a*a;right+=b*b;
    }
    const similarity=cross/Math.sqrt(left*right);
    if(similarity>best){best=similarity;period=lag;}
  }
  assert.ok(best>.90,"the voiced vowel has a clear fundamental");
  return sampleRate/period;
}

test("the rendered voice can lift a question and settle a statement using the same vowel", () => {
  const pitchNearEnd=text=>vowelPitch(renderLine(text,"explain"),scoreLine(text,"explain")[0],.75);
  const statement=pitchNearEnd("Oh."), question=pitchNearEnd("Oh?");
  assert.ok(statement>170 && statement<260);
  assert.ok(question>statement*1.12 && question<350);
});

test("an invitation skips into a rising last accent while a warning lands firmly", () => {
  const text="Go on, choose a gift!";
  for (const delivery of ["invite","alert"]) {
    const notes=scoreLine(text,delivery), last=notes.at(-1), pcm=renderLine(text,delivery);
    assert.ok(notes.at(-2).seconds < .6*last.seconds);
    const middle=vowelPitch(pcm,last,.60), end=vowelPitch(pcm,last,.84);
    assert.ok(delivery==="invite" ? end>middle*1.07 : end<middle*.95);
  }
});

test("the Elder's introduction uses a quieter, slower take with a pause after the hush",()=>{
  const line="Hush… I know those hands.";
  const soft=scoreLine(line,"hushed"), warning=scoreLine(line,"alert");
  assert.ok(soft[1].at-soft[0].at-soft[0].seconds>.34);
  assert.ok(soft.at(-1).at>warning.at(-1).at);
  assert.ok(soft.at(-1).hz<warning.at(-1).hz);
  const peak=delivery=>renderLine(line,delivery).reduce((m,v)=>Math.max(m,Math.abs(v)),0);
  assert.ok(peak("hushed")<peak("alert"));
});

test("the baked bank covers every authored caption and gives each a distinct, audible take", async t => {
  const server=await createServer({server:{middlewareMode:true,hmr:false,ws:false,watch:null},appType:"custom"});
  t.after(()=>server.close());
  const {armbandWords, fairyScript, prompts, rewardWords}=await server.ssrLoadModule("/src/fairyScript.ts");
  // Only the source has these, and its recording with them.
  const armbands=armbandWords();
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
  for(const item of [...Object.values(rewardWords),armbands])
    for(const text of [item.description,item.touchDescription]) assert.ok(cues[text]);
});
