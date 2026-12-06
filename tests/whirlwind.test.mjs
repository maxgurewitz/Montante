import assert from "node:assert/strict";
import { after, before, test } from "node:test";
import { createServer } from "vite";

let server, AttackCircle, Whirlwind, whirlwindDuration;
before(async()=>{
  server=await createServer({server:{middlewareMode:true,hmr:false,ws:false,watch:null},appType:"custom"});
  ({AttackCircle,Whirlwind,whirlwindDuration}=await server.ssrLoadModule("/src/whirlwind.ts"));
});
after(async()=>{await server?.close()});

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

test("four physical turns ease in and out, and recharge starts on completion or interruption",()=>{
  for(const dt of [1/120,1/45,.129])for(const sign of [-1,1]){
    const whirl=new Whirlwind();assert.ok(whirl.start(10,sign));assert.ok(!whirl.start(11,sign));
    let yaw=0;const passes=new Set();
    while(whirl.age<whirlwindDuration){
      const delta=whirl.advance(dt);assert.ok(delta*sign>=0);yaw+=delta;
      passes.add(whirl.pass);
    }
    assert.ok(Math.abs(yaw-sign*8*Math.PI)<1e-8);
    assert.equal(passes.size,4);assert.equal(whirl.weight,0);
    const end=10+whirlwindDuration;
    whirl.stop(end);assert.ok(Math.abs(whirl.remaining(end)-15)<1e-9);
    assert.ok(!whirl.start(end+14.99,sign));assert.ok(whirl.start(end+15,sign));
    const gather=whirl.advance(.1);
    whirl.advance(.3);assert.ok(Math.abs(whirl.advance(.1))>2*Math.abs(gather));
    whirl.stop(end+15.5);assert.ok(Math.abs(whirl.remaining(end+15.5)-15)<1e-9);
    whirl.reset();assert.ok(whirl.start(0,-sign));
  }
});
