import assert from "node:assert/strict";
import {readFile} from "node:fs/promises";
import {after,test} from "node:test";
import {Texture,TextureLoader,Vector3} from "three";
import {openRules} from "./rules.support.mjs";

const periods=JSON.parse(await readFile(new URL("../src/ford/periods.json",import.meta.url)));
const links=JSON.parse(await readFile(new URL("../src/ford/links.json",import.meta.url)));
const rules=await openRules();
after(()=>rules.close());
const {FordScore,bossMusic,fieldMusic}=await rules.load("/src/ford.ts");
const {entranceSeconds}=await rules.load("/src/fordTiming.ts");
const sameSample=(a,b)=>assert.ok(Math.abs(a-b)<1/32000, a+" vs "+b);
const flush=()=>new Promise(resolve=>setImmediate(resolve));

function rig(load=async cue=>({cue})) {
  const score=new FordScore(load);
  const sounds=[];
  const context={
    currentTime:0, state:"running",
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

const overture=["title","cello","strings","horns","oboe"];

test("the full rubato overture loops on the audio clock with only one phrase loaded ahead",async()=>{
  const loaded=[];
  const {score,sounds,tick}=rig(async cue=>{loaded.push(cue);return {cue};});
  score.follow("title");
  await flush();
  tick(0);
  let time=0;
  for(const [index,cue] of overture.entries()) {
    assert.equal(sounds[index].cue,cue);
    sameSample(sounds[index].when,time);
    assert.ok(loaded.includes(cue+"-links"));
    assert.ok(loaded.includes("merchant"));
    if(index+2<overture.length)assert.ok(!loaded.includes(overture[index+2]));
    time+=periods[cue];
    tick(time-.5);
    await flush();
    tick(time+.01);
  }
  sameSample(time,89.86);
  assert.equal(sounds.at(-1).cue,"title");
  sameSample(sounds.at(-1).when,time);
  for(const sound of sounds)assert.equal(sound.source.end,undefined);
});

test("New Game can leave every movement at a matching cadence or its last bar",async()=>{
  for(const [index,cue] of overture.entries()){
    for(const atEnd of [false,true]){
      const {score,sounds,tick}=rig();
      score.follow("title");
      await flush();
      tick(0);
      let time=0;
      for(const prior of overture.slice(0,index)){
        time+=periods[prior];
        tick(time-.5);
        await flush();
        tick(time+.01);
      }
      const [cut,offset,duration]=links[cue].at(-1);
      const now=time+(atEnd ? periods[cue]-.3 : cut-.2);
      tick(now);
      const queued=atEnd ? sounds.at(-1) : undefined;
      score.follow("merchant");
      await flush();
      tick(now);
      const entry=sounds.at(-1);
      assert.equal(entry.cue,"merchant");
      if(atEnd){
        sameSample(queued.source.end,now);
        sameSample(entry.when,time+periods[cue]);
      }else{
        const bridge=sounds.at(-2);
        assert.equal(bridge.cue,cue+"-links");
        sameSample(bridge.when,time+cut);
        sameSample(bridge.offset,offset);
        sameSample(entry.when,time+cut+duration);
      }
    }
  }
});

test("long fights continue on the music clock with the last bow release still sounding",async()=>{
  const {score,sounds,tick}=rig();
  score.follow("dawn");
  await flush();
  tick(2);
  const next=2+periods.dawn;
  tick(next-1.1);
  assert.equal(sounds.length,1);
  tick(next-.7);
  score.follow("dawn");
  tick(next-.2);
  assert.deepEqual(sounds.map(s=>[s.cue,s.when]),[["dawn",2],["dawn",next]]);
  assert.equal(sounds[0].source.end,undefined);
  tick(next+periods.dawn-.5);
  assert.equal(sounds[2].cue,"dawn");
  sameSample(sounds[2].when,next+periods.dawn);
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
  // Both the current voice and its queued successor resume together.
  const [restored,next]=sounds.slice(2);
  assert.equal(restored.cue,"victory");
  sameSample(restored.offset,periods.victory-.5);
  assert.equal(next.cue,"merchant");
  sameSample(next.when,80.5);
  tick(80.1);
  assert.equal(sounds.length,4);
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

test("changes wait for a bar line, splice the matching tail and land on the new pickup",async()=>{
  for(const [from,to] of [["title","merchant"],["merchant","dawn"],["dawn","rill"],
    ["pursuit","hush"],["waltz","omen"],["storm","approach"],["battle","victory"],["victory","dawn"]]){
    const {score,sounds,tick}=rig();
    score.follow(from);
    await flush();
    tick(1);
    const [cut,offset,duration]=links[from][1];
    const request=1+cut-.37;
    tick(request);
    score.follow(to);
    await flush();
    tick(request);
    const [music,bridge,entry]=sounds;
    assert.equal(bridge.cue,from+"-links");
    sameSample(bridge.when,1+cut);
    assert.equal(bridge.offset,offset);
    assert.ok(music.source.end>bridge.when && music.source.end<bridge.when+.1);
    assert.ok(bridge.source.end>entry.when);
    assert.equal(entry.cue,to);
    sameSample(entry.when,bridge.when+duration);
  }
});

test("both the keeper and victory preload First Light for the upcoming cycle",async()=>{
  for(const cue of ["merchant","victory"]){
    const loaded=[];
    const {score,sounds,tick}=rig(async key=>{loaded.push(key);return {cue:key};});
    score.follow(cue); await flush(); tick(0);
    assert.ok(loaded.includes("dawn"));
    assert.ok(!loaded.some(key=>["wave","hunt","reprise","healing"].includes(key)));
    score.follow(fieldMusic(cue==="merchant" ? 1 : 6,0));
    tick(.5);
    assert.equal(sounds.at(-1).cue,"dawn");
  }
});

test("an early request for The Pursuit preserves the scheduled interlude",async()=>{
  const {score,sounds,tick}=rig();
  score.follow("dawn"); await flush(); tick(0);
  score.follow("rill"); tick(.9);
  const healing=sounds[2];
  assert.equal(healing.cue,"rill");
  sameSample(healing.when,links.dawn[0][0]+links.dawn[0][2]);
  score.follow("pursuit"); await flush(); tick(healing.when-.1);
  assert.equal(sounds.length,3);
  tick(healing.when+.04);
  assert.equal(sounds[3].cue,"pursuit");
  sameSample(sounds[3].when,healing.when+periods.rill);
});

test("ordinary waves approach during the pickup and start fighting after six to nine seconds",async()=>{
  for(const wave of [1,2,3,6,7,8]) {
    const {score,tick,sounds}=rig();
    score.follow(fieldMusic(wave,0)); await flush(); tick(0);
    const cleared=5;
    let start;
    for(let i=1;i<=9*60;i++){
      const elapsed=i/60;
      score.follow(fieldMusic(wave,elapsed)); await flush(); tick(cleared+elapsed);
      if(elapsed<2.8)continue;
      const lead=score.waveLead(wave,elapsed);
      if(lead===undefined)continue;
      assert.ok(lead>1.35 && lead<=1.4);
      start=elapsed+lead;
      break;
    }
    assert.ok(start>=6 && start<=9);
    assert.equal(sounds.at(-1).cue,fieldMusic(wave+1,0));
    sameSample(cleared+start,sounds.at(-1).when+.18);
    assert.equal(score.waveLead(wave,9),0);
  }
});

test("every boss follows combat directly, with a bar of the low strings before the walk-in",async()=>{
  for(const wave of [4,9,14]){
    const {score,sounds,tick}=rig();
    score.follow(fieldMusic(wave,0)); await flush(); tick(0);
    for(let i=1;i<=6*60;i++) {
      const elapsed=i/60;
      score.follow(fieldMusic(wave,elapsed)); await flush(); tick(8+elapsed);
      if(elapsed<2.8 || score.waveLead(wave,elapsed)===undefined)continue;
      assert.deepEqual(sounds.map(s=>s.cue),["storm","storm-links","approach"]);
      score.follow("battle"); await flush(); tick(8+elapsed+5.9);
      assert.equal(sounds.at(-1).cue,"battle");
      assert.ok(Math.abs(sounds.at(-1).when-(8+elapsed+entranceSeconds))<.02);
      break;
    }
    assert.equal(sounds.at(-1).cue,"battle");
  }
});

test("pausing inside a cadence preserves the new phrase's exact remaining delay",async()=>{
  const {score,sounds,tick}=rig();
  score.follow("approach"); await flush(); tick(0);
  score.follow("battle"); tick(5.1);
  const [,bridge,battle]=sounds;
  sameSample(battle.when,entranceSeconds);
  tick(7);
  score.pause();
  tick(34);
  const [resume,next]=sounds.slice(-2);
  assert.equal(resume.cue,"approach-links");
  assert.ok(Math.abs(resume.offset-(bridge.offset+7-bridge.when))<.0001);
  sameSample(next.when,34+entranceSeconds-7);
  assert.equal(next.cue,"battle");
});

test("a late transition download keeps the outgoing music and reselects a future bar",async()=>{
  let finish;
  const {score,sounds,tick}=rig(cue=>cue==="dawn-links" ? new Promise(resolve=>{finish=()=>resolve({cue});}) : Promise.resolve({cue}));
  score.follow("dawn");await flush();tick(0);
  score.follow("rill");tick(.6);
  assert.equal(sounds[0].source.end,undefined);
  finish();await flush();tick(2);
  assert.equal(sounds[1].when,links.dawn[1][0]);
});

test("the lift waits for the audible victory pickup, including across a pause",async()=>{
  const {score,sounds,tick}=rig();
  score.follow("battle");await flush();tick(0);
  assert.equal(score.waitingForVictory,false);
  score.follow("victory");tick(.2);
  assert.ok(score.waitingForVictory);
  assert.equal(sounds.at(-1).cue,"victory");
  tick(1.9);
  score.pause();
  tick(15);
  const pickup=sounds.at(-1).when;
  tick(pickup-.01);
  assert.ok(score.waitingForVictory);
  tick(pickup+.01);
  assert.equal(score.waitingForVictory,false);
});

test("a missing cadence falls back to a bar line without holding the next scene",async()=>{
  const {score,sounds,tick}=rig(cue=>cue==="battle-links" ? new Promise(()=>{}) : Promise.resolve({cue}));
  score.follow("battle"); await flush(); tick(0);
  score.follow("victory"); tick(.2);
  assert.equal(sounds.length,1);
  tick(1);
  assert.equal(sounds[1].cue,"victory");
  sameSample(sounds[1].when,links.battle[0][0]);
  assert.ok(sounds[0].source.end<sounds[1].when+.15);
});

test("both uninterrupted walk-ins put the battle downbeat at the end of the entrance",async t=>{
  t.mock.method(TextureLoader.prototype,"load",()=>new Texture());
  const {ChimeraEntrance,CentipedeEntrance,chimera,centipede,Position}=rules;
  const lion={fixture:"chimera",raise:rules.raiseChimera,distance:-rules.chimeraEntryDistance,recall:rules.recallChimera,step:rules.stepChimera,
    enters:()=>ChimeraEntrance.has(chimera),walks:rules.chimeraWalksIn,dismiss:rules.dismissChimera};
  const elder={fixture:"centipede",raise:rules.raiseCentipede,distance:rules.centipedeEntryDistance,recall:rules.recallCentipede,step:rules.stepCentipede,
    enters:()=>CentipedeEntrance.has(centipede),walks:rules.walkingIn,dismiss:rules.dismissCentipede};
  for(const hz of [24,60])for(const boss of [lion,elder]){
    new rules.Game().enter();
    rules.setInputs([rules.idle()]);
    rules.layRun({seed:1,players:1,fixture:boss.fixture});
    boss.raise(new Vector3(),0,entranceSeconds);
    const player=Position.at(rules.fighterAt(0));
    const {score,sounds,tick}=rig();
    try {
      score.follow("approach"); await flush(); tick(0);
      let frames=0;
      while(boss.enters() && frames<10*hz){
        rules.setTime(rules.ticksPerSecond*(frames+1)/hz);
        player.set(0,0,boss.distance);
        rules.clearHits();
        boss.recall();
        boss.step(1/hz);
        if(!boss.walks())score.follow("battle");
        tick(++frames/hz);
      }
      assert.equal(sounds.at(-1).cue,"battle");
      assert.ok(Math.abs(frames/hz-sounds.at(-1).when)<2/hz);
    } finally {boss.dismiss();rules.clearHits();}
  }
});

const acts=["dawn","pursuit","waltz","storm"];
const interludes=["rill","hush","omen"];

test("normal play assigns four different acts in each boss cycle",()=>{
  for(const base of [0,5,10]){
    for(const [i,act] of acts.entries()){
      const wave=base+i+1;
      assert.equal(fieldMusic(wave,0),act);
      assert.equal(fieldMusic(wave,.1),interludes[i] ?? "approach");
      assert.equal(fieldMusic(wave,1.55),acts[i+1] ?? "approach");
      assert.equal(links[act].length,[23,27,23,31][i]);
    }
    assert.equal(fieldMusic(base+5,0),"approach");
  }
  assert.deepEqual([1,2,3,4,5,6].map(w=>fieldMusic(w,0)),["dawn","pursuit","waltz","storm","approach","dawn"]);
});

test("long fights repeat the current act until a wave clears",async()=>{
  for(const act of acts){
    const {score,sounds,tick}=rig();
    score.follow(act); await flush(); tick(0);
    tick(periods[act]-.2);
    tick(periods[act]+.1);
    assert.deepEqual(sounds.map(s=>s.cue),[act,act]);
    sameSample(sounds.at(-1).when,periods[act]);
  }
});

test("clearing a fight lets the whole interlude play and times the next entrance to its final bar",async()=>{
  for(const [i,interlude] of interludes.entries()){
    const wave=i+1;
    const act=acts[i];
    for(const cleared of [.3,4.2,periods[act]-.35,periods[act]+.5]){
      const {score,sounds,tick}=rig();
      score.follow(act); await flush(); tick(0);
      if(cleared>periods[act]-1)tick(periods[act]-.7);
      tick(cleared);
      let start;
      for(let frame=1;frame<=9*30;frame++){
        const elapsed=frame/30;
        score.follow(fieldMusic(wave,elapsed)); await flush(); tick(cleared+elapsed);
        if(elapsed<2.8)continue;
        const lead=score.waveLead(wave,elapsed);
        if(lead===undefined)continue;
        start=cleared+elapsed+lead;
        break;
      }
      const [pause,next]=sounds.slice(-2);
      assert.equal(pause.cue,interlude);
      assert.equal(next.cue,acts[i+1]);
      sameSample(next.when,pause.when+periods[interlude]);
      assert.ok(start-cleared>=6 && start-cleared<=9);
      sameSample(start,next.when+.18);
    }
  }
});

test("Storm hands off directly to the boss entrance without a fourth interlude",async()=>{
  const {score,sounds,tick}=rig();
  score.follow("storm"); await flush(); tick(0);
  score.follow(fieldMusic(4,.01)); await flush(); tick(8.51);
  assert.deepEqual(sounds.map(s=>s.cue),["storm","storm-links","approach"]);
  const entrance=sounds.at(-1);
  assert.equal(score.waveLead(4,2.9),undefined);
  tick(entrance.when+2.4);
  assert.equal(score.waveLead(4,entrance.when+2.4-8.5),0);
});

const seasons=["spring","summer","autumn","winter"];
const yearPeriods={...periods,...JSON.parse(await readFile(new URL("../src/ford/year/periods.json",import.meta.url)))};
const yearLinks={...links,...JSON.parse(await readFile(new URL("../src/ford/year/links.json",import.meta.url)))};

test("each season has its own four waves and interludes, and shares the boss",()=>{
  const heard=new Set();
  for(const season of seasons){
    for(let wave=1;wave<5;wave++)heard.add(fieldMusic(wave,0,season));
    for(let wave=1;wave<4;wave++)heard.add(fieldMusic(wave,.1,season));
    assert.equal(fieldMusic(4,.1,season),"approach");
    assert.equal(fieldMusic(5,0,season),"approach");
  }
  assert.equal(heard.size,28);
  for(const cue of heard)assert.ok(yearPeriods[cue]>5,cue);
});

test("a wave cleared at any time in any season reaches the next one's downbeat in time",async()=>{
  for(const season of seasons)for(let wave=1;wave<4;wave++){
    const act=fieldMusic(wave,0,season), next=fieldMusic(wave+1,0,season), interlude=fieldMusic(wave,.1,season);
    const bars=[0,...yearLinks[act].map(([cut])=>cut),yearPeriods[act]-.35];
    // Just too late for a bar line, which is the longest wait.
    for(const bar of bars.filter((_,i)=>i%5===0 || i===bars.length-1)){
      const cleared=bar+.05, {score,sounds,tick}=rig();
      score.follow(act); await flush(); tick(0);
      if(cleared>yearPeriods[act]-1)tick(yearPeriods[act]-.7);
      tick(cleared);
      let start;
      for(let frame=1;frame<=9*30;frame++){
        const elapsed=frame/30;
        score.follow(fieldMusic(wave,elapsed,season)); await flush(); tick(cleared+elapsed);
        if(elapsed<2.8)continue;
        const lead=score.waveLead(wave,elapsed,season);
        if(lead===undefined)continue;
        start=elapsed+lead;
        break;
      }
      assert.deepEqual(sounds.slice(-2).map(s=>s.cue),[interlude,next]);
      assert.ok(start>=6 && start<=9,`${act} takes ${start}`);
      // A very slow bar may leave the first attack a moment ahead of the music.
      assert.ok(Math.abs(cleared+start-sounds.at(-1).when-.18)<.3,`${act} at ${bar}`);
    }
  }
});

test("a fallen boss hands over to the first wave of the season that follows",async()=>{
  for(const season of seasons){
    const opening=fieldMusic(6,0,season), loaded=[];
    const {score,sounds,tick}=rig(async key=>{loaded.push(key);return {cue:key};});
    score.follow("battle"); await flush(); tick(0);
    score.follow("victory",false,opening); await flush(); tick(.2);
    assert.ok(loaded.includes(opening));
    if(season!=="summer")assert.ok(!loaded.includes("dawn"));
    tick(3); score.follow(opening,false,opening); await flush(); tick(3.1);
    assert.equal(sounds.at(-1).cue,opening);
  }
});

test("each boss has its own battle, ready before it has walked in, and hands over to the victory",async()=>{
  const bossPeriods={battle:periods.battle,...JSON.parse(await readFile(new URL("../src/ford/bosses/periods.json",import.meta.url)))};
  const bossLinks={battle:links.battle,...JSON.parse(await readFile(new URL("../src/ford/bosses/links.json",import.meta.url)))};
  assert.deepEqual(Object.values(bossMusic).sort(),Object.keys(bossPeriods).sort());
  for(const cue of Object.values(bossMusic)){
    const loaded=[], {score,sounds,tick}=rig(async key=>{loaded.push(key);return {cue:key};});
    // Which boss it will be can become known late.
    score.follow("approach"); await flush(); tick(0);
    score.follow("approach",false,"dawn",cue); await flush();
    assert.ok(loaded.includes(cue));
    score.follow(cue,false,"dawn",cue); await flush(); tick(5.1);
    const battle=sounds.at(-1);
    assert.equal(battle.cue,cue);
    sameSample(battle.when,entranceSeconds);
    // It goes on for as long as the boss lives.
    const again=battle.when+bossPeriods[cue];
    tick(battle.when+1); await flush(); tick(again-.5); tick(again+.1);
    assert.equal(sounds.at(-1).cue,cue);
    sameSample(sounds.at(-1).when,again);
    const [cut,offset,duration]=bossLinks[cue][1];
    score.follow("victory",false,"dawn",cue); await flush(); tick(again+cut-.1);
    const [bridge,victory]=sounds.slice(-2);
    assert.deepEqual([bridge.cue,bridge.offset,victory.cue],[cue+"-links",offset,"victory"]);
    sameSample(victory.when,again+cut+duration);
  }
});
