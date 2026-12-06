import assert from "node:assert/strict";
import { before,after,test } from "node:test";
import { createServer } from "vite";

let server, LeapArc, slamRadius, normalLeapCeiling;
before(async()=>{
  server=await createServer({server:{middlewareMode:true,hmr:false,ws:false,watch:null},appType:"custom"});
  ({LeapArc,slamRadius,normalLeapCeiling}=await server.ssrLoadModule("/src/leapArc.ts"));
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
    const feather=new LeapArc(1.82*normalLeapCeiling,true);
    feather.advance(feather.duration/2,false);
    const apex=feather.height;
    assert.ok(feather.boost());near(feather.height,apex);
    assert.equal(feather.boost(),false);
    const glideTime=feather.remaining(true);
    const ballisticTime=feather.remaining(false);
    assert.ok(glideTime>2*ballisticTime);
    const start=feather.age;
    while(feather.height>0)feather.advance(dt,true);
    near(feather.age-start,glideTime);near(feather.peak,apex+1.72);
    near(slamRadius(feather.peak)/slamRadius(apex),feather.peak/apex);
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
