import assert from "node:assert/strict";
import { after, before, test } from "node:test";
import { openColumns } from "./columns.support.mjs";
import { openRules } from "./rules.support.mjs";

let r, AttackCircle, GaleGloves, Whirlwind, whirlwindDuration, glovesRemaining;
before(async()=>{
  r=await openRules();
  ({AttackCircle,whirlwindDuration,glovesRemaining}=await r.load("/src/whirlwind.ts"));
  ({GaleGloves,Whirlwind}=await openColumns(r.load));
});
after(async()=>{await r?.close()});

// A spin out of a plain guard.
const spin=(direction,attackRate)=>new Whirlwind(new GaleGloves().entry,direction,undefined,attackRate);
// A fighter with the gloves on, in a quiet field. Each call plays one tick.
function gloved() {
  new r.Game().enter();
  r.setInputs([r.idle()]);
  r.layRun({seed:3,players:1,fixture:"answers",study:{alone:true},gifts:["gale-gloves"]});
  const f=r.fighterAt(0);
  return {f,rest:at=>glovesRemaining(r.Gloves,f,at),now:()=>r.now,tick:(...acts)=>r.advance([{...r.idle(),acts}])};
}

function trace(detector,from,to,start,ms,steps=20) {
  const results=[];
  for(let i=0;i<=steps;i++){
    const a=from+(to-from)*i/steps;
    const fired=detector.sample(Math.cos(a),Math.sin(a),start+ms*i/steps);
    if(fired)results.push(fired);
  }
  return results;
}

test("one quick rim circle triggers once in either direction across different sampling rates",()=>{
  for(const sign of [-1,1])for(const n of [6,24,130]){
    const ring=new AttackCircle();
    assert.deepEqual(trace(ring,2.9,2.9+sign*Math.PI*2,0,615,n),[sign]);
  }
});
test("armbands speed up the whirlwind draw and blade without spending its sustained duration",()=>{
  const plain=spin(1), buffed=spin(1,1.30);
  plain.advance(.1);buffed.advance(.1);
  assert.ok(buffed.weight>plain.weight && buffed.angle>plain.angle);
  for(let i=0;i<Math.ceil((whirlwindDuration-.1)/.01);i++){
    plain.sustain();buffed.sustain();
    const normal=plain.advance(.01), rate=i<240 ? 1.30 : 1.10;
    const boosted=buffed.advance(.01,rate);
    if(i>20 && plain.age<whirlwindDuration-.4) assert.ok(Math.abs(boosted-normal*rate)<1e-10);
  }
  plain.advance(.001);buffed.advance(.001);
  assert.ok(plain.finished && buffed.finished);
  assert.equal(buffed.age,whirlwindDuration);
  assert.ok(buffed.pass>plain.pass);
});

test("ordinary aiming, reversals, separate drags and slow turns never add up to a whirlwind",()=>{
  const ring=new AttackCircle();
  for(let i=0;i<8;i++)
    assert.deepEqual(trace(ring,(i%2)*1.8,((i+1)%2)*1.8,100*i,100),[]);
  assert.deepEqual(trace(new AttackCircle(),0,4*Math.PI,0,3000,120),[]);
  for(const interruption of ["center","release","gap"]){
    ring.reset();
    assert.deepEqual(trace(ring,0,Math.PI,0,150),[]);
    if(interruption==="center")ring.sample(0,0,154);
    if(interruption==="release")ring.reset();
    assert.deepEqual(trace(ring,Math.PI,2*Math.PI,interruption==="gap"?440:158,150),[]);
  }
  ring.reset();
  assert.deepEqual([0,Math.PI,0,Math.PI,0,Math.PI].map((a,i)=>ring.sample(Math.cos(a),Math.sin(a),30*i)),[0,0,0,0,0,0]);
  assert.deepEqual(trace(ring,0,Math.PI*2,1000,320),[1]);
});

test("keeping the same orbit sustains Whirlwind for 7.5 seconds at different frame rates",()=>{
  for(const dt of [1/120,1/45,.129])for(const sign of [-1,1]){
    const whirl=spin(sign);
    let yaw=0;
    while(!whirl.finished){
      whirl.sustain();
      const delta=whirl.advance(dt);assert.ok(delta*sign>=-1e-9);yaw+=delta;
    }
    assert.equal(whirl.age,7.5);assert.equal(whirl.age,whirlwindDuration);
    assert.equal(whirl.weight,0);assert.equal(whirl.pass,12);
    assert.ok(Math.abs(yaw-sign*whirl.angle)<1e-8);
    whirl.sustain();assert.equal(Math.abs(whirl.advance(dt)),0);
  }
});

test("the gloves rest for five seconds after each spin, however short it was",()=>{
  for(const way of [-1,1]){
    const {f,rest,now,tick}=gloved(), {Whirling}=r;
    tick({k:"whirl",way});
    assert.ok(Whirling.has(f));
    for(let i=0;i<30;i++)tick({k:"sustain"},{k:"whirl",way});
    assert.ok(Whirling.age[f]>.4,"a second circle doesn't start the spin again");
    while(Whirling.has(f))tick({k:"sustain"});
    const end=now();
    assert.ok(Math.abs(rest(end)-5)<1e-9);
    while(now()<end+4.95)tick({k:"whirl",way});
    assert.ok(!Whirling.has(f));
    for(let i=0;i<4;i++)tick({k:"whirl",way});
    assert.ok(Whirling.has(f));
    assert.ok(now()-end>=5 && now()-end<5.1);
    r.stopWhirl(f,false);
    assert.ok(Math.abs(rest(now())-5)<1e-9);
  }
});

test("one circle starts the spin, and holding still keeps it going until he lets go or tires",async()=>{
  const {Hands}=await r.load("/src/hands.ts");
  const controls={movement:way=>way.set(0,0),blade:{x:0,y:-1,lengthSq:()=>1},jumpHeld:false};
  for(const held of [2,Infinity])for(const pull of [1,.1]){
    const {f,now,tick}=gloved(), {Whirling}=r;
    const hands=new Hands({yaw:0,view:()=>({eye:[0,9,9],look:[0,0,0],fov:46,aspect:1.6,yaw:0}),heading:(x,y)=>Math.atan2(-x,-y)},()=>f);
    const play=()=>tick(...hands.read(controls).acts);
    hands.startCircle();hands.press();
    const from=now();
    for(let i=0;!Whirling.has(f);i++){
      assert.ok(i<40);
      hands.trace(Math.cos(i/30*2*Math.PI),Math.sin(i/30*2*Math.PI),1000*(now()-from));play();
    }
    // The thumb rests where it is, or near the middle of the stick.
    const start=now();
    let free;
    while(Whirling.has(f)){
      if(free===undefined && now()-start>=held){hands.lift(true);free=now();}
      if(free===undefined)hands.trace(pull,0,1000*(now()-from));
      play();
    }
    const lasted=now()-start;
    if(held===2)assert.ok(lasted>=2 && lasted<2.4,`${lasted}`);
    else{
      assert.ok(Math.abs(lasted-whirlwindDuration)<.05,`${lasted}`);
      // It doesn't begin again by itself.
      for(let i=0;i<360;i++){hands.trace(pull,0,1000*(now()-from));play();assert.ok(!Whirling.has(f));}
    }
  }
});

test("release gives one short follow-through, can finish mid-windup, and cannot be extended during braking",()=>{
  for(const releaseAt of [0,.06,1.4,7]){
    const whirl=spin(1);
    for(let i=0;i<Math.round(releaseAt*100);i++){whirl.sustain();whirl.advance(.01);}
    const before=whirl.angle;whirl.release();
    for(let i=0;i<50;i++){whirl.sustain();whirl.release();assert.ok(whirl.advance(.01)>=-1e-9);}
    assert.ok(whirl.finished && whirl.age-releaseAt<.36);
    assert.ok(whirl.angle>before);assert.equal(whirl.weight,0);
  }
});
