import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { test } from "node:test";
import { runInNewContext } from "node:vm";
import * as T from "three";
import ts from "typescript";

// The game entry needs a browser, so run its impact handler with a stub fighter.
const source = await readFile(new URL("../src/main.ts",import.meta.url),"utf8");
const handler = ["interruptWindup","receiveImpact"].map(name=>{
  const body = source.match(new RegExp(`^function ${name}\\([\\s\\S]*?^}`,"m"));
  assert.ok(body,`${name} is missing from main.ts`);
  return body[0];
}).join("\n");
const {outputText} = ts.transpileModule(handler,{compilerOptions:{target:ts.ScriptTarget.ES2022}});

function hit(swing,weight) {
  const state = {
    T, swing, health:50, hurt:0, unwinding:false, leavingFollowThrough:false, cutStart:.3, cutEnd:.66,
    side:1, spinTravel:0, rebound:false, slamUntil:0, gait:{}, player:new T.Vector3(), velocity:new T.Vector2(1,0),
    hero:{root:new T.Object3D()}, pistol:undefined, downed:false, knockdown:undefined, stagger:undefined, flight:undefined,
    HeavyStumble:class { plant(){} },
    offBalance:()=>false, clearBombCast(){}, stopWhirlwind(){}, releaseTurnPlant(){},
    catchFoot:()=>({foot:0,support:new T.Vector3()}),
  };
  runInNewContext(outputText,state);
  state.receiveImpact(new T.Vector3(0,0,1),0,1,undefined,weight);
  return state;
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
