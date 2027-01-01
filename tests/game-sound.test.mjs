import assert from "node:assert/strict";
import { test } from "node:test";
import { readFile } from "node:fs/promises";
import { createServer } from "vite";
import { Object3D } from "three";

test("the cloak catches air once per glide, follows speed and fades out on release or interruption",async t=>{
  const server=await createServer({server:{middlewareMode:true,hmr:false,ws:false,watch:null},appType:"custom"});
  t.after(()=>server.close());
  const {GameSound}=await server.ssrLoadModule("/src/gameSound.ts");
  const sound=new GameSound({x:0,z:0},()=>0,()=>{});
  const decoded=[], started=[], stopped=[];
  const control=()=>({setTargetAtTime(value){this.value=value;}});
  sound.scene="game";
  sound.bank=sound.creatureBank=sound.fairyBank=sound.fieldWind={};
  sound.decode=async url=>{decoded.push(url);return {duration:4.5};};
  sound.context={state:"running",currentTime:1,
    createBufferSource:()=>({playbackRate:control(),connect(node){return node;},
      start(){started.push(this);},stop(at){stopped.push(at);}}),
    createGain:()=>({gain:control(),connect(){}})};
  sound.mixer={input(group){assert.equal(group,"movement");return {};},stopAll(){}};
  sound.prepare();
  sound.glide(1,1);
  assert.equal(decoded.length,0);
  sound.setCloak(true);
  await sound.loadingGlide;
  assert.equal(decoded.length,1);
  assert.match(decoded[0],/feather-glide/);
  sound.glide(0,1);
  assert.equal(started.length,0);
  sound.glide(.5,.4);
  const {source,gain}=sound.glideLoop, quiet=gain.gain.value,slow=source.playbackRate.value;
  assert.equal(source.buffer,sound.glideBank);
  assert.equal(source.loop,true);
  assert.equal(source.loopStart,.5);
  assert.equal(source.loopEnd,4.5);
  sound.glide(1,1);
  assert.equal(started.length,1);
  assert.ok(gain.gain.value>quiet && source.playbackRate.value>slow);
  sound.glide(0,1);
  assert.equal(gain.gain.value,0);
  assert.ok(stopped[0]>1 && stopped[0]<1.3);
  sound.glide(1,1);
  sound.setScene("silent");
  assert.equal(started.length,2);
  assert.equal(stopped.length,2);
  assert.equal(sound.glideLoop,undefined);
});

test("Chimera roars follow the jaw and each paw plant has a weighted surface contact",async t=>{
  const server=await createServer({server:{middlewareMode:true,hmr:false,ws:false,watch:null},appType:"custom"});
  t.after(()=>server.close());
  const {GameSound}=await server.ssrLoadModule("/src/gameSound.ts");
  const cues=JSON.parse(await readFile(new URL("../src/combat-foley.json",import.meta.url)));
  const head=new Object3D(), at=head.position, heard=[];
  const sound=new GameSound(at,()=>0,(_x,_z,mix)=>Object.assign(mix,{dirt:0,rock:1,grass:0}));
  sound.scene="game";
  sound.context={state:"running"};
  sound.bank={};
  sound.mixer={play(group,buffer,offset,duration,where,volume,rate,pan,placement){
    const name=Object.keys(cues).find(key=>cues[key][0]===offset);
    heard.push({name,duration,rate,placement,volume});
  }};
  sound.chimeraRoar(at,head);
  assert.equal(heard[0].name,"lionEntrance");
  assert.equal(heard[0].placement.follow,head);
  assert.ok(heard[0].duration>=1.65);
  for(let i=0;i<3;i++){
    sound.boss("bite","windup",at,head);
    sound.boss("bite","release",at,head);
    const call=heard.at(-2);
    assert.match(call.name,/^lionPounce/);
    assert.ok(call.duration/call.rate>=1.64);
    assert.equal(call.placement.follow,head);
    assert.notEqual(call.name,heard.at(-4)?.name);
    assert.equal(heard.at(-1).name,"bite");
  }
  heard.length=0;
  sound.chimeraPaw(at,"step",1,false);
  sound.chimeraPaw(at,"push",6,false);
  sound.chimeraPaw(at,"land",6,true);
  assert.deepEqual(heard.map(s=>s.name.replace(/\d$/,"")),["lionPad","rockRun","lionPad","rockPush","lionPad"]);
  assert.notEqual(heard[0].name,heard[2].name);
  assert.ok(heard[4].volume>heard[0].volume);
});

for(const species of ["turkey-vulture","bull","jackal"])
test(species+" mouths its own cries, interrupts them on hits and leaves its last call where it fell",async t=>{
  const server=await createServer({server:{middlewareMode:true,hmr:false,ws:false,watch:null},appType:"custom"});
  t.after(()=>server.close());
  const {GameSound}=await server.ssrLoadModule("/src/gameSound.ts");
  const {vultureSpit,bestiary,greatbow}=await server.ssrLoadModule("/src/bestiary.ts");
  const {heavyAttacks}=await server.ssrLoadModule("/src/heavyAttack.ts");
  const foley=JSON.parse(await readFile(new URL("../src/combat-foley.json",import.meta.url)));
  const recorded=JSON.parse(await readFile(new URL("../src/creature-voices.json",import.meta.url))), cues={...foley,...recorded};
  const bull=species==="bull", jackal=species==="jackal";
  const windup=(bull ? bestiary[0].releaseAt*bestiary[0].attackTime+heavyAttacks.horn.windupExtra :
    vultureSpit.release*vultureSpit.duration+heavyAttacks.acid.windupExtra)*2/3;
  for(let i=0;i<5;i++){
    if(bull)assert.ok(cues["bullWarning"+i][1]>=windup);
    else if(jackal)assert.ok(cues["jackalStrain"+i%3][1]/1.035>=(greatbow.release-.39)*greatbow.duration*2/3);
    else assert.ok(cues["turkey-vultureAttack"+i][1]/(1.07*1.035)>=windup);
  }
  const head=new Object3D(), at=new Object3D().position;
  const sound=new GameSound(at,()=>0,()=>{}), heard=[], stopped=[];
  sound.scene="game";
  sound.context={state:"running",createAnalyser:()=>({getFloatTimeDomainData:a=>a.fill(.2)})};
  sound.bank={};
  sound.creatureBank={};
  sound.mixer={
    play(group,buffer,offset,duration,where,volume,rate,pan,placement){
      const voice=Object.assign(new EventTarget(),{connect(){},cues:buffer===sound.creatureBank ? recorded : foley,offset,group,placement,rate});
      heard.push(voice);
      return voice;
    },
    stop(voice){stopped.push(voice);},
  };
  const say=call=>jackal ? sound.jackalCall(at,head,call) : bull ? sound.bullCall(at,head,call) : sound.vultureCall(at,head,call);
  const calls=jackal ? ["Stalk","Attack","Stomp","Hurt","Death"] : bull ? ["Stalk","Warning","Charge","Attack","Hurt","Death"] : ["Stalk","Attack","Hurt","Death"];
  for(const call of calls){
    say(call);
    const voice=heard.at(-1);
    const cue=Object.keys(voice.cues).find(key=>voice.cues[key][0]===voice.offset);
    assert.ok(cue.startsWith(species+(bull && {Stalk:"Snort",Attack:"Gore",Charge:"Rush"}[call] || call)));
    if(call==="Warning")assert.equal(voice.rate,1);
    assert.equal(voice.placement.follow,call==="Death" ? at : head);
    assert.ok(voice.placement.creature);
    assert.equal(voice.group,call==="Stalk" ? "ambient" : "threat");
    // An interrupted source can finish fading after the next has begun.
    heard.at(-2)?.dispatchEvent(new Event("ended"));
    assert.equal(sound.callGape(at)>.5,call!=="Death");
    assert.equal(sound.callGape(new Object3D().position),0);
    if(call==="Attack"){
      if(!bull && !jackal){
        sound.updateAcidSpray(at,head,0);
        assert.equal(stopped.at(-1),voice);
      }
      sound.endEnemyWindup(at);
    }
  }
  assert.deepEqual(stopped,heard.slice(0,-1));
  say("Stalk");
  heard.at(-1).dispatchEvent(new Event("ended"));
  assert.equal(sound.callGape(at),0);
  if(jackal){
    sound.updateBowDraw(at,head,.15);
    const creak=heard.at(-1);
    sound.updateBowDraw(at,head,.39);
    const strain=heard.at(-1);
    assert.notEqual(strain,creak);
    assert.equal(strain.placement.follow,head);
    assert.equal(strain.rate,1);
    assert.ok(sound.callGape(at)>.5);
    sound.updateBowDraw(at,head,.69);
    assert.equal(heard.at(-1),strain);
    sound.endEnemyWindup(at);
    say("Hurt");
    sound.updateBowDraw(at,head,-1);
    assert.deepEqual(stopped.slice(-2),[creak,strain]);
    assert.ok(sound.callGape(at)>.5,"the hit cry was silenced with the interrupted draw");
  }
});

test("the large crocodile roars as it winds up for a heavy attack and as it strikes, louder than for a bite",async t=>{
  const server=await createServer({server:{middlewareMode:true,hmr:false,ws:false,watch:null},appType:"custom"});
  t.after(()=>server.close());
  const {GameSound}=await server.ssrLoadModule("/src/gameSound.ts"), {crocForm}=await server.ssrLoadModule("/src/bestiary.ts");
  const at=new Object3D().position, head=new Object3D(), heard=[], stopped=[];
  const sound=new GameSound(at,()=>0,()=>{});
  sound.scene="game";
  sound.context={state:"running",createAnalyser:()=>({getFloatTimeDomainData:a=>a.fill(.2)})};
  sound.bank={};
  sound.creatureBank={};
  sound.mixer={play(group,buffer,offset,duration,where,volume,rate,pan,placement){const voice=Object.assign(new EventTarget(),{connect(){},group,volume,rate,duration,placement});heard.push(voice);return voice;},stop(voice){stopped.push(voice);}};
  sound.beast(crocForm,true,at,false);
  const bite=heard.pop();
  sound.crocRoar(at,head,"Warning");
  const warning=heard.at(-1);
  sound.crocRoar(at,head,"Attack");
  assert.equal(heard.length,3);
  assert.deepEqual(stopped,[warning],"the growl gives way to the roar");
  for(const voice of heard){
    assert.equal(voice.group,"threat");
    assert.equal(voice.placement.follow,head);
    assert.ok(voice.placement.deep);
  }
  for(const roar of heard.slice(0,2))assert.ok(roar.volume>1.3*bite.volume && roar.duration>1.5);
  // Whoever strikes it down in the middle silences it.
  sound.endEnemyWindup(at);
  assert.equal(stopped.length,2);
});

test("the Elder's spatial clacks vary, reuse their samples and respect the game mix",async t=>{
  const server=await createServer({server:{middlewareMode:true,hmr:false,ws:false,watch:null},appType:"custom"});
  t.after(()=>server.close());
  const {GameSound}=await server.ssrLoadModule("/src/gameSound.ts");
  const at={x:2,z:5},heard=[];
  const sound=new GameSound(at,()=>0,()=>{});
  sound.context={state:"running",createBuffer:(_,n,hz)=>{
    const data=new Float32Array(n);
    return {duration:n/hz,getChannelData:()=>data};
  }};
  sound.mixer={play:(group,buffer,start,duration,p,level,rate,pan,placement)=>{
    const jaw=heard.length>=20;
    assert.equal(group,jaw?"threat":"movement");
    assert.equal(p,at);
    assert.ok(start===0 && (jaw ? duration>.1 && placement.creature : duration<.1));
    const data=buffer.getChannelData(0);
    assert.ok(data.some(x=>x>.2) && data.every(x=>Math.abs(x)<=1));
    heard.push({buffer,level,rate});
  }};
  sound.scene="game";
  for(let i=0;i<20;i++)sound.centipedeStep(at,i?10:1,i?1.14:.65);
  assert.ok(heard[1].level>heard[0].level && heard[0].rate>heard[1].rate);
  assert.ok(new Set(heard.map(h=>h.buffer)).size<=7);
  for(let i=1;i<heard.length;i++)assert.notEqual(heard[i-1].buffer,heard[i].buffer);
  for(let i=0;i<3;i++)sound.centipede("clack",at);
  assert.ok(heard.slice(0,20).every(h=>h.buffer!==heard[20].buffer && h.level<heard[20].level));
  assert.ok(heard.slice(20).every(h=>h.buffer===heard[20].buffer));
  sound.scene="menu";
  sound.centipedeStep(at,5,1);
  sound.centipede("clack",at);
  sound.scene="game";sound.muted=true;
  sound.centipedeStep(at,5,1);
  sound.centipede("clack",at);
  assert.equal(heard.length,23);
});

test("centipede cuts vary and the louder final cry resumes in sync with the burst",async t=>{
  const server=await createServer({server:{middlewareMode:true,hmr:false,ws:false,watch:null},appType:"custom"});
  t.after(()=>server.close());
  const {GameSound}=await server.ssrLoadModule("/src/gameSound.ts");
  const clips=JSON.parse(await readFile(new URL("../src/combat-foley.json",import.meta.url)));
  const [start,length]=clips.centipedeDeath;
  const at={x:3,z:-2},heard=[],sound=new GameSound(at,()=>0,()=>{});
  sound.scene="game";
  sound.context={state:"running"};
  sound.bank={};
  sound.mixer={stopAll(){},play(group,buffer,offset,duration,point,volume,rate,pan,placement){
    assert.equal(point,at);
    const voice={group,offset,duration,volume,rate,placement};
    heard.push(voice);
    return voice;
  }};
  for(let i=0;i<10;i++)sound.centipede("squeal",at);
  const cuts=heard.slice();
  assert.equal(cuts.length,10);
  sound.updateCentipedeDeath(at,0);
  sound.updateCentipedeDeath(at,.02);
  assert.equal(heard.length,11);
  const final=heard.at(-1);
  assert.equal(final.offset,start);
  assert.equal(final.duration,length);
  assert.equal(final.rate,1);
  assert.equal(final.placement.follow,at);
  for(const [i,cut] of cuts.entries()){
    assert.ok(cut.placement.creature && cut.group==="threat");
    assert.notEqual(cut.offset,cuts[i-1]?.offset);
    assert.ok(cut.duration/cut.rate<final.duration/3 && cut.volume<final.volume);
  }
  sound.stopEffects();
  sound.muted=true;
  sound.updateCentipedeDeath(at,.4);
  assert.equal(heard.length,11);
  sound.muted=false;
  sound.updateCentipedeDeath(at,.76);
  assert.equal(heard.at(-1).offset,start+.76);
  assert.equal(heard.at(-1).duration,length-.76);
  sound.centipede("childDeath",at);
  assert.equal(heard.at(-1).offset,clips.centipedeChildDeath[0]);
  assert.equal(heard.at(-1).rate,1);
  assert.ok(heard.at(-1).duration<length);
  sound.centipede("childBurst",at);
  const small=heard.at(-1);
  sound.updateCentipedeDeath(at,.81);
  assert.equal(heard.at(-1),small);
  sound.centipede("burst",at);
  assert.equal(heard.at(-1).offset,clips.centipedeBurst[0]);
  assert.equal(heard.at(-1).group,"combat");
  assert.ok(small.volume<heard.at(-1).volume && small.rate>heard.at(-1).rate);
  assert.equal(small.offset,heard.at(-1).offset);
  sound.vocal=()=>{};
  for(let i=0;i<3;i++)sound.centipede("hiss",at);
  for(const warning of [clips.centipedeWarning0,clips.centipedeWarning1])
    assert.equal(heard.filter(c=>c.offset===warning[0] && c.placement.creature).length,1);
});

test("Minotaur hoof plants have varied split impacts and a separate ground layer",async t=>{
  const server=await createServer({server:{middlewareMode:true,hmr:false,ws:false,watch:null},appType:"custom"});
  t.after(()=>server.close());
  const {GameSound}=await server.ssrLoadModule("/src/gameSound.ts");
  const at={x:1,z:4}, heard=[];
  const sound=new GameSound(at,()=>0,(_x,_z,mix)=>Object.assign(mix,{dirt:0,rock:1,grass:0}));
  sound.scene="game";sound.bank={};
  t.mock.method(sound,"play",(group,clip,where,level)=>{
    assert.equal(group,"movement");assert.equal(where,at);
    heard.push({clip,level});
  });
  for(let i=0;i<5;i++)sound.bullHoof(at,i/4);
  assert.equal(heard.length,10);
  assert.equal(new Set(heard.filter(h=>h.clip.startsWith("bullHoof")).map(h=>h.clip)).size,5);
  assert.equal(heard.filter(h=>h.clip==="rockHit").length,5);
  assert.ok(heard[0].level<heard[8].level);
});

test("acid follows each beak as one jet, fades on interruption and resumes at the current drop", async t=>{
  const server=await createServer({server:{middlewareMode:true,hmr:false,ws:false,watch:null},appType:"custom"});
  t.after(()=>server.close());
  const {GameSound}=await server.ssrLoadModule("/src/gameSound.ts");
  const {vultureSpit:{interval,count}}=await server.ssrLoadModule("/src/bestiary.ts");
  const cues=JSON.parse(await readFile(new URL("../src/combat-foley.json",import.meta.url)));
  const sound=new GameSound({x:0,z:0},()=>0,()=>{}), heard=[], stopped=[];
  const birds=[new Object3D(),new Object3D()];
  const beaks=birds.map((bird,i)=>{
    const mouth=new Object3D();
    bird.position.set(i*3,0,5);
    mouth.position.set(.2,1.6,-.8);
    bird.add(mouth);
    bird.updateMatrixWorld();
    return mouth;
  });
  sound.scene="game";
  sound.context={state:"running"};
  sound.bank={};
  sound.mixer={
    play(group,buffer,offset,duration,at,volume,rate,pan,placement){
      const voice={group,offset,duration,at,volume,rate,placement};
      heard.push(voice);
      return voice;
    },
    stop(voice){stopped.push(voice);},
    stopAll(){},
  };
  for(let i=0;i<count;i++)for(const j of [0,1])
    sound.updateAcidSpray(birds[j].position,beaks[j],i*interval);
  assert.equal(heard.length,2);
  for(const [i,voice] of heard.entries()){
    assert.equal(voice.group,"threat");
    assert.equal(voice.placement.follow,beaks[i]);
    assert.deepEqual(voice.at,{x:i*3+.2,z:4.2});
    assert.equal(voice.offset,cues["acidJet"+i][0]);
    assert.ok(voice.duration/voice.rate>interval*(count-1));
  }
  sound.endEnemyWindup(birds[0].position);
  assert.deepEqual(stopped,[heard[0]]);
  sound.stopEffects();
  sound.updateAcidSpray(birds[1].position,beaks[1],.38);
  assert.equal(heard[2].offset,cues.acidJet0[0]+.38*heard[2].rate);
  sound.acidSplash(birds[0].position,true);
  sound.acidSplash(birds[0].position,false);
  assert.equal(heard[3].group,"combat");
  assert.notEqual(heard[3].offset,heard[4].offset);
  assert.ok(heard[3].volume>heard[4].volume);
});

test("each fitting plays its material sounds exactly once per contact on the animation clock",async t=>{
  const server=await createServer({server:{middlewareMode:true,hmr:false,ws:false,watch:null},appType:"custom"});
  t.after(()=>server.close());
  const {GameSound}=await server.ssrLoadModule("/src/gameSound.ts");
  const cues=JSON.parse(await readFile(new URL("../src/combat-foley.json",import.meta.url)));
  const at={x:3,z:-4}, sound=new GameSound(at,()=>0,mix=>mix), heard=[];
  t.mock.method(sound,"play",(group,clip,where)=>{
    assert.equal(group,"movement");assert.equal(where,at);assert.ok(cues[clip][1]>.08);
    heard.push(clip);
  });
  const expected={
    "feathered-moccasins":["fitMoccasin","fitMoccasin"],"gale-gloves":["fitGlove","fitGlove"],
    "berserker-armbands":["fitCuff","fitCuff"],"feather-cloak":["fitFeathers","fitClasp"],
    "cinder-bombs":["fitPots","fitCord"],"sanguine-amethyst":["fitGem"],"grafted-point":["fitSteelSlide","fitSteelSeat"],"dog-collar":["fitClasp"],
  };
  for(const [id,clips] of Object.entries(expected))for(const step of [1/120,.2]){
    heard.length=0;
    sound.fitItem(id,-1,0,at);
    assert.deepEqual(heard,[]);
    for(let now=0;now<6;now+=step){
      sound.fitItem(id,now,now+step,at);
      sound.fitItem(id,now+step,now+step,at); // A paused pose cannot replay a contact.
    }
    assert.deepEqual(heard,clips,id);
  }
});

test("a tap during loading unlocks the context the menu will use, respecting saved mute", async t => {
  const server = await createServer({server:{middlewareMode:true,hmr:false,ws:false,watch:null},appType:"custom"});
  t.after(() => server.close());
  const {listenDuringLoad,takePlaybackContext,finishLoadingAudio} = await server.ssrLoadModule("/src/audioStart.ts");
  const view = new EventTarget();
  let muted = true, primed = 0, closed = 0;
  const contexts = [];
  class Context {
    constructor() { contexts.push(this); }
    state = "suspended";
    createBufferSource() { return {connect(){},start(){primed++;}}; }
    createBuffer() { return {}; }
    async resume() { this.state = "running"; }
    async close() { closed++; }
  }
  const storage = {getItem:key=>key==="montante-muted" && muted ? "1" : null};
  for (const [name,value] of Object.entries({window:view,document:{hidden:false},localStorage:storage,AudioContext:Context})) {
    const previous = Object.getOwnPropertyDescriptor(globalThis,name);
    Object.defineProperty(globalThis,name,{configurable:true,value});
    t.after(()=>{if(previous) Object.defineProperty(globalThis,name,previous); else delete globalThis[name];});
  }
  listenDuringLoad();
  view.dispatchEvent(new Event("touchend"));
  assert.equal(contexts.length,0);
  muted = false;
  view.dispatchEvent(new Event("touchend"));
  view.dispatchEvent(new Event("click"));
  assert.equal(primed,1);
  assert.equal(contexts[0].state,"running");
  assert.equal(takePlaybackContext(),contexts[0]);
  finishLoadingAudio();
  view.dispatchEvent(new Event("pointerdown"));
  assert.equal(contexts.length,1);
  assert.equal(closed,0,"the menu owns the unlocked context");
  listenDuringLoad();
  view.dispatchEvent(new Event("keydown"));
  finishLoadingAudio();
  assert.equal(closed,1,"a failed load releases an unused context");
});

test("title and gameplay share the wind and independent score mix through unlock, pause and mute", async t => {
  const server = await createServer({server:{middlewareMode:true,hmr:false,ws:false,watch:null},appType:"custom"});
  t.after(() => server.close());
  const {GameSound} = await server.ssrLoadModule("/src/gameSound.ts");
  const session = {type:"auto"};
  t.mock.getter(globalThis,"navigator",()=>({audioSession:session}));
  let finishWind;
  t.mock.method(globalThis,"fetch",async url=>({ok:String(url).includes("field-wind"),
    arrayBuffer:()=>new Promise(resolve=>{finishWind=()=>resolve(new ArrayBuffer(1));})}));
  const starts = [], offsets=[], stops=[], gainEvents=[];
  const node = () => ({connect:target=>target, disconnect(){}});
  const param = () => ({value:0, setTargetAtTime(value){this.value=value;},
    cancelScheduledValues(time){gainEvents.push(["cancel",time]);},
    setValueAtTime(level,time){gainEvents.push(["set",level,time]);},
    linearRampToValueAtTime(level,time){gainEvents.push(["ramp",level,time]);}});
  let resumes = 0, context, allowed = false;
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
    async resume() {
      resumes++;
      if (!allowed) return new Promise(()=>{});
      this.state="running";
      this.onstatechange();
    }
  }
  const original = Object.getOwnPropertyDescriptor(globalThis,"AudioContext");
  Object.defineProperty(globalThis,"AudioContext",{configurable:true,value:AudioContextStub});
  t.after(()=>{if(original) Object.defineProperty(globalThis,"AudioContext",original); else delete globalThis.AudioContext;});

  const sound = new GameSound({x:0,z:0},()=>0,()=>({dirt:1,rock:0,grass:0}));
  let music;
  sound.score={update(bus){music=bus;},pause(){music=undefined;}};
  sound.unlock();
  assert.equal(context,undefined);
  const pending = [];
  sound.onPlaybackChange = () => pending.push(sound.awaitingPlayback);
  sound.setScene("menu");
  assert.deepEqual(starts,["playback"]);
  assert.deepEqual(pending,[true]);
  assert.equal(music,undefined,"a blocked title stays at the opening");
  allowed = true;
  sound.unlock();
  assert.deepEqual(pending,[true,false]);
  assert.equal(resumes,2);
  assert.equal(music.gain.value,.6);
  const titleBus=music;
  sound.setVolume("music",33);
  assert.equal(music.gain.value,.33);
  assert.equal(sound.effects.gain.value,1);
  sound.setVolume("effects",70);
  assert.equal(music.gain.value,.33);
  context.state="interrupted";
  sound.unlock();
  assert.equal(resumes,3);
  sound.setScene("silent");
  assert.equal(session.type,"auto");
  sound.setScene("menu");
  assert.equal(session.type,"playback");
  sound.toggle();
  sound.unlock();
  assert.equal(session.type,"auto");
  sound.toggle();
  assert.equal(session.type,"playback");
  assert.equal(starts.length,2,"only the blocked attempt and the unlocking gesture prime output");

  await new Promise(setImmediate);
  sound.setScene("silent");
  finishWind();
  await new Promise(setImmediate);
  sound.updateMix();
  assert.deepEqual(offsets,[],"finishing a download in a hidden tab starts no wind");
  sound.setScene("menu");
  assert.deepEqual(offsets,[0],"the title plays wind even without a gameplay frame");
  assert.deepEqual(gainEvents[0],["set",0,1]);
  const envelope=gainEvents.filter(([kind])=>kind==="ramp");
  assert.deepEqual(envelope.at(-1),["ramp",.24,4]);
  assert.ok(envelope.every(([,level,time],i)=>i===0 || level>envelope[i-1][1] && time>envelope[i-1][2]));
  assert.ok(envelope[0][1]<.01 && envelope.some(([,level,time])=>time===2.5 && level===.12));
  const scheduled=gainEvents.length;
  context.currentTime=1.7;
  sound.setScene("game");
  sound.updateMix();sound.unlock();sound.updateMix();
  assert.equal(music,titleBus);
  assert.deepEqual(offsets,[0],"starting a run carries the same source through");
  assert.equal(gainEvents.length,scheduled,"the menu fade keeps running across New Game");
  assert.equal(stops.length,0);
  context.currentTime=26;
  sound.toggle();sound.updateMix();
  assert.equal(music,undefined);
  assert.equal(stops.length,1);
  assert.ok(stops[0]>26 && stops[0]<26.5,"mute fades and then stops the loop");
  sound.toggle();sound.updateMix();
  assert.equal(music,titleBus);
  assert.deepEqual(offsets,[0,5],"play continues at the same point in the gust");
  context.currentTime=26.3;
  sound.setScene("silent");
  assert.deepEqual(gainEvents.at(-2),["cancel",26.3],"hiding during a fade cancels the remaining rise");
  assert.equal(stops.length,2);
  assert.equal(session.type,"auto");
});

test("tall grass has contact-only brushes, shears and a continuous skid layer over the ground",async t=>{
  const server=await createServer({server:{middlewareMode:true,hmr:false,ws:false,watch:null},appType:"custom"});
  t.after(()=>server.close());
  const {GameSound}=await server.ssrLoadModule("/src/gameSound.ts");
  const clips=JSON.parse(await readFile(new URL("../src/meadow-foley.json",import.meta.url)));
  const at={x:1,z:2},heard=[],decoded=[];
  const sound=new GameSound(at,()=>0,(_x,_z,mix)=>Object.assign(mix,{dirt:0,grass:1,rock:0}));
  sound.scene="game";
  sound.bank=sound.creatureBank=sound.fairyBank=sound.fieldWind={};
  sound.decode=async url=>{decoded.push(url);return {};};
  sound.prepare();
  assert.equal(decoded.length,0);
  sound.setMeadow(true);
  await sound.loadingMeadow;
  assert.equal(decoded.length,1);
  assert.match(decoded[0],/meadow-foley/);
  const control=()=>({cancelScheduledValues(){},setTargetAtTime(value){this.value=value;}});
  sound.context={state:"running",currentTime:1,
    createBufferSource:()=>({playbackRate:control(),start(){},stop(){this.stopped=true;},connect(node){return node;}}),
    createGain:()=>({gain:control(),connect(){}})};
  sound.mixer={input:()=>({}),play(group,bank,start,duration,where,volume){
    assert.equal(bank,sound.meadowBank);
    assert.equal(where,at);
    const cue=Object.keys(clips).find(id=>clips[id][0]===start && clips[id][1]===duration);
    heard.push({group,cue,volume});
  }};
  sound.brushGrass(at,0,1);sound.cutGrass(at,0);
  assert.equal(heard.length,0);
  sound.brushGrass(at,.2,.32);sound.brushGrass(at,1,1);sound.brushGrass(at,1,1,true);
  sound.cutGrass(at,1);sound.cutGrass(at,12);
  assert.match(heard[0].cue,/^brush/);
  assert.notEqual(heard[0].cue,heard[1].cue);
  assert.ok(heard[0].volume<heard[1].volume && heard[2].volume<heard[1].volume);
  assert.equal(heard[2].group,"ambient");
  assert.match(heard[3].cue,/^shear/);
  assert.notEqual(heard[3].cue,heard[4].cue);
  sound.skid(1,1,at,0);
  assert.equal(sound.slide.length,3);
  sound.skid(1,1,at,.9);
  const layer=sound.slide.at(-1);
  assert.equal(layer.source.loopStart,clips.slide[0]);
  assert.ok(layer.gain.gain.value>0);
  sound.skid(1,1,at,0);
  assert.equal(layer.gain.gain.value,0);
  assert.ok(sound.slide.find(s=>s.surface==="grass").gain.gain.value>0);
  sound.skid(1,1,at,.75);
  assert.equal(sound.slide.length,4);
  assert.equal(sound.slide.at(-1),layer);
  sound.muted=true;
  sound.skid(1,1,at,.9);sound.brushGrass(at,1,1);sound.cutGrass(at,7);
  assert.ok(layer.source.stopped);
  assert.equal(heard.length,5);
});

test("the macaque screams and the wolf howls from recordings, one cry at a time, and a blow cuts them off",async t=>{
  const server=await createServer({server:{middlewareMode:true,hmr:false,ws:false,watch:null},appType:"custom"});
  t.after(()=>server.close());
  const {GameSound}=await server.ssrLoadModule("/src/gameSound.ts");
  const {apeFolk,wolfFolk}=await server.ssrLoadModule("/src/bestiary.ts");
  const cues=JSON.parse(await readFile(new URL("../src/creature-voices.json",import.meta.url)));
  const head=new Object3D(), at=new Object3D().position, heard=[], stopped=[];
  const sound=new GameSound(at,()=>0,()=>{});
  sound.scene="game";
  sound.context={state:"running",createAnalyser:()=>({})};
  sound.bank={};
  sound.mixer={
    play(group,buffer,offset,duration,where,volume,rate,pan,placement){
      const name=buffer===sound.creatureBank ? Object.keys(cues).find(key=>cues[key][0]===offset) : undefined;
      const voice=Object.assign(new EventTarget(),{connect(){},name,group,placement,duration});
      heard.push(voice);
      return voice;
    },
    stop(voice){stopped.push(voice);},
  };
  // Nothing breaks while the recordings are still on their way.
  sound.beast(apeFolk,true,at);
  sound.temper(at,head,"howl");
  assert.equal(heard.length,0);
  sound.creatureBank={};
  for(let i=0;i<6;i++)sound.beast(apeFolk,true,at);
  assert.ok(heard.every((voice,i)=>/^monkeyAttack\d$/.test(voice.name) && voice.group==="threat" && voice.name!==heard[i-1]?.name));
  assert.deepEqual(stopped,heard.slice(0,5));
  sound.endEnemyWindup(at);
  assert.equal(stopped.at(-1),heard.at(-1));
  heard.length=stopped.length=0;
  for(let i=0;i<6;i++)sound.temper(at,head,"howl");
  assert.ok(heard.every((voice,i)=>/^wolfHowl\d$/.test(voice.name) && voice.placement.follow===head && voice.duration>2.5 && voice.name!==heard[i-1]?.name));
  sound.beast(wolfFolk,true,at);
  assert.equal(stopped.at(-1),heard.at(-2));
});
