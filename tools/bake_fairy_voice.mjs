import { createHash } from "node:crypto";
import { existsSync, mkdirSync, readFileSync, renameSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { Mp3Encoder } from "@breezystack/lamejs";
import { renderLine, sampleRate, voiceSourceDigest } from "./fairy_voice.mjs";

// How far a mouth opens, from 0 to 9, fifteen times a second.
export const mouthRate = 15;
function mouthOf(pcm) {
  const step = sampleRate/mouthRate, loud = [];
  for (let at=0; at<pcm.length; at+=step) {
    let sum=0, n=0;
    for (let i=Math.floor(at); i<Math.min(pcm.length,at+step); i++) { sum += pcm[i]*pcm[i]; n++; }
    loud.push(Math.sqrt(sum/n));
  }
  const most = Math.max(...loud);
  return loud.map(v => Math.round(9*v/most)).join("");
}

export function bakeVoice(root, script, name = "fairy") {
  const lines = [...script].sort(([a],[b]) => a < b ? -1 : a > b ? 1 : 0);
  const key = createHash("sha256").update(JSON.stringify(lines))
    .update(voiceSourceDigest)
    .update(readFileSync(join(root,"src/babble.mjs")))
    .update(readFileSync(join(root,"tools/fairy_voice.mjs")))
    .update(readFileSync(join(root,"tools/bake_fairy_voice.mjs")))
    .update(readFileSync(join(root,"node_modules/@breezystack/lamejs/package.json"))).digest("hex").slice(0,16);
  const cache = join(root, "node_modules/.cache/montante");
  const path = join(cache, name+"-speech-"+key+".mp3"), manifest = path+".json";
  if (existsSync(manifest) && existsSync(path)) return { path, cues: JSON.parse(readFileSync(manifest,"utf8")) };

  mkdirSync(cache,{recursive:true});
  const cues = {}, chunks = [], encoder = new Mp3Encoder(1,sampleRate,48);
  // LAME's raw stream has no gapless header. Keep the decoder lead-in and
  // trailing silence inside each seek window on both WebKit and Chromium.
  const gap = new Int16Array(Math.ceil(sampleRate*.10));
  let cursor = 0;
  function encode(pcm) {
    for (let i=0;i<pcm.length;i+=1152) chunks.push(Buffer.from(encoder.encodeBuffer(pcm.subarray(i,i+1152))));
    cursor += pcm.length;
  }
  for (const [text,delivery] of lines) {
    const pcm = renderLine(text,delivery);
    cues[text] = [cursor/sampleRate,(pcm.length+gap.length)/sampleRate, mouthOf(pcm)];
    encode(pcm);
    encode(gap);
  }
  chunks.push(Buffer.from(encoder.flush()));
  // Several Vite workers can build the same bank on a clean checkout.
  writeFileSync(path+"."+process.pid, Buffer.concat(chunks));
  renameSync(path+"."+process.pid,path);
  writeFileSync(manifest+"."+process.pid,JSON.stringify(cues));
  renameSync(manifest+"."+process.pid,manifest);
  return { path, cues };
}
