import assert from "node:assert/strict";
import {readFile} from "node:fs/promises";
import {test} from "node:test";
import {createServer} from "vite";

const periods=JSON.parse(await readFile(new URL("../src/ford/periods.json",import.meta.url)));
const server=await createServer({server:{middlewareMode:true,hmr:false,ws:false,watch:null},appType:"custom"});
const {FordScore}=await server.ssrLoadModule("/src/ford.ts").finally(()=>server.close());
const flush=()=>new Promise(resolve=>setImmediate(resolve));

function rig(load=async cue=>({cue})) {
  const score=new FordScore(load);
  const sounds=[];
  const context={
    currentTime:0,
    createGain:()=>({gain:{value:1,setValueAtTime(){},linearRampToValueAtTime(){},cancelScheduledValues(){}},
      connect(){},disconnect(){}}),
    createBufferSource:()=>({
      context,connect:node=>node,disconnect(){},
      start(when,offset){sounds.push({cue:this.buffer.cue,when,offset,source:this});},
      stop(when){this.end=when;},
    }),
  };
  function tick(t) {
    context.currentTime=t;
    score.update({context});
  }
  return {score,sounds,tick};
}

test("long fights continue on the music clock with the last bow release still sounding",async()=>{
  const {score,sounds,tick}=rig();
  score.follow("wave");
  await flush();
  tick(2);
  const next=2+periods.wave;
  tick(next-1.1);
  assert.equal(sounds.length,1);
  tick(next-.7);
  score.follow("wave");
  tick(next-.2);
  assert.deepEqual(sounds.map(s=>[s.cue,s.when]),[["wave",2],["hunt",next]]);
  assert.equal(sounds[0].source.end,undefined);
  tick(next+periods.hunt-.5);
  assert.equal(sounds[2].cue,"wave");
  assert.equal(sounds[2].when,next+periods.hunt);
});

test("the fatal blow cancels even an already queued phrase and the cello leads back to the title",async()=>{
  const {score,sounds,tick}=rig();
  score.follow("battle");
  await flush();
  tick(0);
  const hit=periods.battle-.4;
  tick(hit);
  score.follow("fall");
  tick(hit);
  for(const s of sounds.slice(0,2)) assert.ok(s.source.end<periods.battle);
  assert.equal(sounds.at(-1).cue,"fall");
  const cello=hit+periods.fall;
  tick(cello-.2);
  await flush();
  tick(cello+.1);
  score.follow("drag");
  tick(cello+.2);
  tick(cello+periods.drag-.2);
  await flush();
  tick(cello+periods.drag+periods.return-.2);
  assert.deepEqual(sounds.slice(2).map(s=>s.cue),["fall","drag","return","title"]);
});

test("pausing just before a change preserves the audible phrase and its offset",async()=>{
  const {score,sounds,tick}=rig();
  score.follow("victory");
  await flush();
  tick(0);
  tick(periods.victory-.5);
  assert.equal(sounds.at(-1).cue,"merchant");
  score.pause();
  tick(80);
  assert.equal(sounds.at(-1).cue,"victory");
  assert.equal(sounds.at(-1).offset,periods.victory-.5);
  tick(80.1);
  assert.equal(sounds.at(-1).when,80.5);
});

test("a slow load from a previous scene cannot start a stale cue",async()=>{
  const pending=new Map();
  const {score,sounds,tick}=rig(cue=>new Promise(resolve=>pending.set(cue,()=>resolve({cue}))));
  score.follow("approach");
  score.follow("battle");
  pending.get("battle")();
  await flush();
  tick(0);
  pending.get("approach")();
  await flush();
  tick(1);
  assert.deepEqual(sounds.map(s=>s.cue),["battle"]);
});
