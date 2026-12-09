import assert from "node:assert/strict";
import { test } from "node:test";
import { createServer } from "vite";

test("starting or resuming play selects media audio, and muting or pausing releases it", async t => {
  const server = await createServer({server:{middlewareMode:true,hmr:false,ws:false,watch:null},appType:"custom"});
  t.after(() => server.close());
  const {GameSound} = await server.ssrLoadModule("/src/gameSound.ts");
  const session = {type:"auto"};
  t.mock.getter(globalThis,"navigator",()=>({audioSession:session}));
  let windAvailable=false;
  t.mock.method(globalThis,"fetch",async url=>({ok:windAvailable && String(url).includes("field-wind"),
    arrayBuffer:async()=>new ArrayBuffer(1)}));
  const starts = [], offsets=[], stops=[];
  const node = () => ({connect:target=>target, disconnect(){}});
  const param = () => ({value:0, setTargetAtTime(){}});
  let resumes = 0, context;
  class AudioContextStub {
    state = "suspended";
    currentTime = 1;
    sampleRate = 48000;
    destination = node();
    constructor() { context = this; }
    createAnalyser() { return {...node(),getFloatTimeDomainData(data){data.fill(0);}}; }
    createGain() { return {...node(),gain:param()}; }
    createDynamicsCompressor() { return {...node(),threshold:param(),knee:param(),ratio:param(),attack:param(),release:param()}; }
    createBufferSource() { return {...node(),start(_,offset){starts.push(session.type);if(this.loop)offsets.push(offset);},
      stop(at){stops.push(at);}}; }
    createBuffer() { return {}; }
    async decodeAudioData() { return {duration:20}; }
    async resume() { resumes++; this.state="running"; }
  }
  const original = Object.getOwnPropertyDescriptor(globalThis,"AudioContext");
  Object.defineProperty(globalThis,"AudioContext",{configurable:true,value:AudioContextStub});
  t.after(()=>{if(original) Object.defineProperty(globalThis,"AudioContext",original); else delete globalThis.AudioContext;});

  const sound = new GameSound({x:0,z:0},()=>0,()=>({dirt:1,rock:0,grass:0}));
  sound.unlock();
  assert.equal(context,undefined);
  sound.setActive(true);
  assert.deepEqual(starts,["playback"]);
  sound.unlock();
  assert.equal(resumes,1);
  context.state="interrupted";
  sound.unlock();
  assert.equal(resumes,2);
  sound.setActive(false);
  assert.equal(session.type,"auto");
  sound.setActive(true);
  assert.equal(session.type,"playback");
  sound.toggle();
  sound.unlock();
  assert.equal(session.type,"auto");
  sound.toggle();
  assert.equal(session.type,"playback");
  assert.equal(starts.length,1);

  await new Promise(setImmediate);
  windAvailable=true;
  sound.unlock();
  sound.setActive(false);
  await new Promise(setImmediate);
  sound.updateMix();
  assert.deepEqual(offsets,[],"finishing a download in the menu starts no wind");
  sound.setActive(true);
  sound.updateMix();sound.unlock();sound.updateMix();
  assert.deepEqual(offsets,[0],"repeated gestures and frames share one wind loop");
  context.currentTime=26;
  sound.toggle();sound.updateMix();
  assert.equal(stops.length,1);
  assert.ok(stops[0]>26 && stops[0]<26.5,"mute fades and then stops the loop");
  sound.toggle();sound.updateMix();
  assert.deepEqual(offsets,[0,5],"play continues at the same point in the gust");
});
