import assert from "node:assert/strict";
import { after, before, mock, test } from "node:test";
import { Group, Plane, Scene, Texture, TextureLoader, Triangle, Vector3 } from "three";
import { createServer } from "vite";

let server, Figure, DeathFX, PoseHistory, RagdollStudy, bestiary;
before(async()=>{
  mock.method(TextureLoader.prototype,"load",()=>new Texture());
  server=await createServer({server:{middlewareMode:true,hmr:false,ws:false,watch:null},appType:"custom"});
  ({Figure,DeathFX}=await server.ssrLoadModule("/src/figures.ts"));
  ({PoseHistory,RagdollStudy}=await server.ssrLoadModule("/src/ragdollStudy.ts"));
  ({bestiary}=await server.ssrLoadModule("/src/bestiary.ts"));
});
after(async()=>{mock.restoreAll();await server?.close();});

test("a point leaving a rotating, airborne limb inherits its own velocity",()=>{
  const history=new PoseHistory(), root=new Group(), node=new Group();
  root.add(node);
  const actor={root,bones:[{node}]}, fallback=new Vector3(0,0,2);
  const tip=()=>node.localToWorld(new Vector3(.8,0,0));
  const start=tip();
  history.sample(actor,1/60);
  assert.deepEqual(history.velocity(node,start,fallback),fallback);
  root.position.set(0,.05,2/60);
  node.rotation.y=.06;
  history.sample(actor,1/60);
  const end=tip(), v=history.velocity(node,end,fallback);
  assert.ok(v.distanceTo(end.sub(start).multiplyScalar(60))<1e-8);
  assert.ok(v.y>2.9 && v.z<0);
});

function strike(form,{travel=new Vector3(1,0,0),drive=new Vector3(),speed=25,cut=false,original=false}={}){
  const rig=new Figure(true,form),scene=new Scene(),events=[];
  scene.add(rig.root);
  rig.animate(0,0,-1,1,0);
  const point=rig.spine.node.localToWorld(new Vector3(0,.5,0));
  const plane=new Plane(new Vector3(0,1,0),-point.y);
  const a=new Triangle(...[[-2,-2],[2,-2],[2,2]].map(([x,z])=>point.clone().add(new Vector3(x,0,z))));
  const b=new Triangle(a.a,a.c,point.clone().add(new Vector3(-2,0,2)));
  const blow={point,travel,speed,plane,sweep:cut?[a,b]:[]};
  const study=original?undefined:new RagdollStudy(new PoseHistory(),drive,new Vector3(0,0,-1),
    bestiary[form].sizeClass,(p,v,strength)=>events.push({p,v,strength}));
  const body=new DeathFX(rig,scene,blow,new Vector3(),undefined,undefined,study);
  const part=name=>body.fragments.find(f=>f.node.name===name).end.p;
  function advance(steps){
    for(let i=0;i<steps;i++)body.update(1/60);
    return body.points.map(p=>p.p.toArray());
  }
  return {body,study,part,events,advance,scene};
}

test("heavy foes pivot over a planted foot before a staggered, forceful landing",()=>{
  for(const form of [0,6]){
    const {body,study,part,advance,events,scene}=strike(form);
    try{
      const x=study.focus.x, shoulder=part("spine").x, foot=part("foot-left").x;
      advance(6);
      assert.ok(part("spine").x-shoulder>.3);
      assert.ok(Math.abs(part("foot-left").x-foot)<.15);
      advance(114);
      const travel=study.focus.x-x;
      assert.ok(events.length>=2 && events.length<=4);
      assert.ok(events.every(({p,v})=>p.y===0 && v.y<0));
      assert.ok(events.some(e=>e.strength>.65));
      const contacts=events.length;
      advance(180);
      assert.equal(events.length,contacts);
      body.replay(false);
      advance(120);
      assert.equal(events.length,contacts);
      assert.ok(travel>1.45*(study.focus.x-x));
    }finally{body.dispose();}
    assert.equal(scene.children.length,0);
  }
});

test("a lighter target travels farther, running adds drive, and rising and descending blows diverge",()=>{
  function sample(form,options){
    const {body,study,advance}=strike(form,options);
    const start=study.focus.clone();
    try{advance(12);return study.focus.clone().sub(start);}finally{body.dispose();}
  }
  const heavy=sample(0);
  assert.ok(sample(4).x>heavy.x*1.7);
  assert.ok(sample(0,{speed:8}).x<heavy.x);
  assert.ok(sample(0,{drive:new Vector3(0,0,-7)}).z<heavy.z-.08);
  const up=sample(0,{travel:new Vector3(0,1,0)});
  const down=sample(0,{travel:new Vector3(0,-1,0)});
  assert.ok(up.y>0 && down.y<0 && down.z<-.08);
});

test("the same severed rig can replay both launches with the original physics matching gameplay",()=>{
  const trial=strike(0,{cut:true}), game=strike(0,{cut:true,original:true});
  try{
    assert.ok(trial.body.fragments.some(f=>f.side!==0));
    assert.equal(game.body.replay,undefined);
    const weighted=trial.advance(45);
    trial.body.replay(false);
    const original=trial.advance(45);
    assert.deepEqual(original,game.advance(45));
    assert.notDeepEqual(weighted,original);
    trial.body.replay(true);
    assert.deepEqual(trial.advance(45),weighted);
    assert.ok(trial.body.points.every(pt=>Number.isFinite(pt.p.lengthSq()) && pt.p.y>=pt.radius-1e-6));
  }finally{trial.body.dispose();game.body.dispose();}
  assert.equal(trial.scene.children.length,0);
});
