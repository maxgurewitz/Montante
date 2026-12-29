import assert from "node:assert/strict";
import { before,after,test } from "node:test";
import { createServer } from "vite";
import { Vector2 } from "three";
import { openColumns } from "./columns.support.mjs";

let server, featherJump, LeapArc, slamRadius, normalLeapCeiling;
before(async()=>{
  server=await createServer({server:{middlewareMode:true,hmr:false,ws:false,watch:null},appType:"custom"});
  ({featherJump,slamRadius,normalLeapCeiling}=await server.ssrLoadModule("/src/leapArc.ts"));
  ({LeapArc}=await openColumns(path=>server.ssrLoadModule(path)));
});
after(()=>server?.close());
const near=(a,b)=>assert.ok(Math.abs(a-b)<1e-6,a+" vs "+b);

test("ordinary leaps stay ballistic, cloaked leaps can take a second impulse at their actual elevation",()=>{
  for(const hz of [30,60,120]){
    const dt=1/hz, base=new LeapArc(normalLeapCeiling,false);
    const expected=base.remaining();
    base.advance(.12,true);assert.equal(base.boost(),false);
    while(base.height>0)base.advance(dt,true);
    near(base.age,expected);near(base.peak,normalLeapCeiling);assert.equal(slamRadius(base.peak),0);
    const feather=new LeapArc(featherJump.heightMultiplier*normalLeapCeiling,true);
    feather.advance(feather.duration/2,false);
    const apex=feather.height;
    near(apex,3.70);
    near(slamRadius(apex),3.0525);
    assert.ok(feather.boost());near(feather.height,apex);
    assert.equal(feather.boost(),false);
    const glideTime=feather.remaining(true);
    const ballisticTime=feather.remaining(false);
    assert.ok(glideTime>2*ballisticTime);
    const start=feather.age;
    while(feather.height>0)feather.advance(dt,true);
    near(feather.age-start,glideTime);near(feather.peak,6.10);
    near(slamRadius(feather.peak),5.0325);
    near(slamRadius(feather.peak)/slamRadius(apex),feather.peak/apex);
  }
});
test("a slam counts two strikes until a second takeoff, even through gliding and landing",()=>{
  for(const [rise,feathered,double] of [[.94,false,false],[normalLeapCeiling,false,false],[3.7,true,false],[2.1,true,true]]){
    const arc=new LeapArc(rise,feathered);
    assert.equal(arc.slamDamage,2);
    assert.equal(arc.boost(),false);
    arc.advance(.1,true);
    if(double)assert.ok(arc.boost());
    const hits=double ? 3 : 2;
    assert.equal(arc.slamDamage,hits);
    arc.advance(arc.remaining(true)*.8,true);
    assert.equal(arc.slamDamage,hits);
    arc.advance(5,false);
    assert.equal(arc.height,0);
    assert.equal(arc.slamDamage,hits);
  }
});

test("opening the cloak brakes an existing fall, and releasing it resumes gravity",()=>{
  const arc=new LeapArc(2.5,true);arc.advance(arc.duration*.75,false);
  const downward=arc.vy,remaining=arc.remaining(true);
  assert.ok(remaining>arc.remaining(false));arc.advance(.1,true);
  assert.ok(arc.vy>downward && arc.vy<0);
  const before=arc.vy;arc.advance(.04,false);near(arc.vy,before-38*.04);
  assert.ok(arc.boost());assert.equal(arc.doubled,true);
});

test("only the held, descending part of a cloaked jump can redirect flight",()=>{
  const travel=new Vector2(0,-9), right=new Vector2(1,0), left=new Vector2(-1,0);
  const plain=new LeapArc(2,false);
  plain.advance(plain.duration*.75,true);
  near(plain.steerGlide(travel,right),0);
  const arc=new LeapArc(2,true);
  arc.advance(arc.duration*.5-.015,true);
  near(arc.steerGlide(travel,right),0);
  near(travel.x,0);
  arc.advance(.035,true); // Only the last 20 ms of this tick are gliding.
  near(arc.glideSeconds,.020);
  near(arc.steerGlide(travel,right),-.020*Math.PI);
  const turned=travel.clone();
  arc.advance(.1,false);
  assert.ok(arc.glide>0);
  near(arc.steerGlide(travel,left),0);
  assert.deepEqual(travel,turned);
  arc.advance(.1,true);
  assert.ok(arc.steerGlide(travel,left)>0);
  assert.ok(arc.boost());
  near(arc.steerGlide(travel,right),0);
  arc.advance(.12,true);
  near(arc.steerGlide(travel,right),0);
  arc.advance(.30,false);
  near(arc.steerGlide(travel,right),0);
  arc.advance(.05,true);
  assert.ok(arc.steerGlide(travel,right)<0);
  near(travel.length(),9);
});

test("glide turns preserve speed, respond to stick pressure and stop at the intended bearing",()=>{
  for (const hz of [30,60,120]){
    const dt=1/hz;
    for (const start of [1,-1]) {
      const arc=new LeapArc(2.5,true), travel=new Vector2(0,8*start);
      const right=new Vector2(1,0);
      arc.advance(arc.duration*.5,true);
      arc.advance(dt,true);
      near(arc.steerGlide(travel,new Vector2(.07,0)),0);
      arc.advance(dt,true);
      const half=arc.steerGlide(travel,new Vector2(.55,0));
      near(half,start*dt*Math.PI*.5);
      // Turning all the way back from either launch direction remains continuous.
      const reverse=travel.clone().negate().normalize();
      let yaw=0;
      for(let i=0;i<hz;i++){
        arc.advance(dt,true);
        const step=arc.steerGlide(travel,reverse);
        assert.ok(Math.abs(step)<=dt*Math.PI+1e-10);yaw+=step;
        near(travel.length(),8);
      }
      near(Math.abs(yaw),Math.PI);
      assert.ok(travel.clone().normalize().dot(reverse)>.99999);
      arc.advance(dt,true);
      near(arc.steerGlide(travel,reverse),0);
      const remaining=arc.remaining(true);
      arc.advance(remaining+.2,true);
      near(arc.glideSeconds,remaining);
      near(arc.height,0);
      arc.advance(dt,true);
      near(arc.steerGlide(travel,right),0);
    }
  }
});
