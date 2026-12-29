import assert from "node:assert/strict";
import { after, before, test } from "node:test";
import { Vector3 } from "three";
import { openRules } from "./rules.support.mjs";

let rules;
before(async()=>{ rules=await openRules(); });
after(()=>rules?.close());

function hit(swing,weight) {
  new rules.Game().enter();
  rules.setInputs([rules.idle()]);
  rules.layRun({seed:1,players:1,fixture:"chimera"});
  const f=rules.fighterAt(0);
  rules.Position.at(f).set(0,0,0);
  rules.Runner.velocity.at(f).set(1,0);
  rules.Health.left[f]=50;
  rules.setSwing(f,swing);
  rules.wound(f,1,new Vector3(0,0,1),0,{strength:1,weight});
  assert.ok(rules.healthOf(f)<50,"the blow did not land");
  return {swing:rules.swingOf(f),unwinding:rules.isUnwinding(f),stagger:rules.Staggered.has(f) && {heavy:rules.HeavySteps.has(f)}};
}

test("light hits stagger the fighter without stopping a sword swing",()=>{
  for(const swing of [0,.15,.29,.45,.8]) {
    const after=hit(swing);
    assert.equal(after.swing,swing);
    assert.equal(after.unwinding,false,`a light hit unwound the swing at ${swing}`);
    assert.ok(after.stagger && !after.stagger.heavy,"the light hit lost its visual stagger");
  }
});

test("heavy hits stop a sword swing at every phase",()=>{
  for(const swing of [0,.15,.29,.45,.8]) {
    const after=hit(swing,{knockback:2.4,recovery:1.25});
    assert.equal(after.swing,-1);
    assert.ok(after.stagger.heavy);
  }
});
