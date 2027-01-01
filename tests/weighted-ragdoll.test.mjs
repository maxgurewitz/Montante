import assert from "node:assert/strict";
import { after, before, mock, test } from "node:test";
import { Group, Plane, Scene, Texture, TextureLoader, Triangle, Vector3 } from "three";
import { createServer } from "vite";

let server, Figure, DeathFX, PoseHistory, isFolk;
before(async()=>{
  mock.method(TextureLoader.prototype,"load",()=>new Texture());
  server=await createServer({server:{middlewareMode:true,hmr:false,ws:false,watch:null},appType:"custom"});
  ({Figure,DeathFX}=await server.ssrLoadModule("/src/figures.ts"));
  ({PoseHistory}=await server.ssrLoadModule("/src/weightedRagdoll.ts"));
  ({isFolk}=await server.ssrLoadModule("/src/bestiary.ts"));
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

function strike(form,{travel=new Vector3(1,0,0),drive=new Vector3(),speed=25,cut=false,height=.5}={}){
  const rig=new Figure(true,form),scene=new Scene(),events=[];
  scene.add(rig.root);
  rig.animate(0,0,-1,1,0);
  const point=rig.spine.node.localToWorld(new Vector3(0,height,0));
  const plane=new Plane(new Vector3(0,1,0),-point.y);
  const a=new Triangle(...[[-2,-2],[2,-2],[2,2]].map(([x,z])=>point.clone().add(new Vector3(x,0,z))));
  const b=new Triangle(a.a,a.c,point.clone().add(new Vector3(-2,0,2)));
  const blow={point,travel,speed,plane,sweep:cut?[a,b]:[]};
  const motion={history:new PoseHistory(),drive,away:new Vector3(0,0,-1),
    contact:(p,v,strength,boss)=>events.push({p,v,strength,boss})};
  const body=new DeathFX(rig,scene,blow,new Vector3(),undefined,undefined,motion);
  const center=()=>{
    const sum=new Vector3();
    let mass=0;
    for(const point of body.points){
      sum.addScaledVector(point.p,point.mass);
      mass+=point.mass;
    }
    return sum.divideScalar(mass);
  };
  const part=name=>body.fragments.find(f=>f.node.name===name).end.p;
  function advance(steps){
    for(let i=0;i<steps;i++)body.update(1/60);
    return body.points.map(p=>p.p.toArray());
  }
  return {body,center,part,events,advance,scene};
}

test("heavy foes pivot over a planted foot before a staggered, forceful landing",()=>{
  for(const form of [0,6]){
    const {body,center,part,advance,events,scene}=strike(form);
    try{
      const x=center().x, shoulder=part("spine").x, foot=part("foot-left").x;
      advance(6);
      assert.ok(part("spine").x-shoulder>.3);
      assert.ok(Math.abs(part("foot-left").x-foot)<.15);
      advance(114);
      const travel=center().x-x;
      assert.ok(events.length>=2 && events.length<=4);
      assert.ok(events.every(({p,v})=>p.y===0 && v.y<0));
      assert.ok(events.some(e=>e.strength>.65));
      const contacts=events.length;
      advance(180);
      assert.equal(events.length,contacts);
      assert.ok(travel>1);
      assert.ok(events.every(e=>!e.boss));
      assert.equal(body.caster,undefined,"retire shadows once settled");
    }finally{body.dispose();}
    assert.equal(scene.children.length,0);
  }
});

test("a lighter target travels farther, running adds drive, and rising and descending blows diverge",()=>{
  function sample(form,options){
    const {body,center,advance}=strike(form,options);
    const start=center();
    try{advance(12);return center().sub(start);}finally{body.dispose();}
  }
  const heavy=sample(0);
  assert.ok(sample(4).x>heavy.x*1.7);
  assert.ok(sample(0,{speed:8}).x<heavy.x);
  assert.ok(sample(0,{drive:new Vector3(0,0,-7)}).z<heavy.z-.08);
  const up=sample(0,{travel:new Vector3(0,1,0)});
  const down=sample(0,{travel:new Vector3(0,-1,0)});
  assert.ok(up.y>0 && down.y<0 && down.z<-.08);
});

test("severed pieces inherit the same strike and decay without sinking",()=>{
  const a=strike(0,{cut:true}), b=strike(0,{cut:true});
  try{
    assert.ok(a.body.fragments.some(f=>f.side!==0));
    assert.ok(a.body.caster && !a.body.boss);
    assert.deepEqual(a.advance(45),b.advance(45));
    assert.ok(a.body.points.every(pt=>Number.isFinite(pt.p.lengthSq()) && pt.p.y>=pt.radius-1e-6));
    for(let i=0;i<600;i++)assert.ok(a.body.update(1/60));
    assert.equal(a.body.remains.position.y,0);
    assert.ok(a.body.remains.getObjectByName("Bone dust").visible);
    assert.equal(a.body.update(2),false);
  }finally{a.body.dispose();b.body.dispose();}
  assert.equal(a.scene.children.length,0);
});

test("ordinary kills freeze the cut pieces and reuse the skeleton buffer for the gust",()=>{
  const {body,advance,scene}=strike(0,{cut:true});
  let released=0;
  try {
    advance(232);
    assert.equal(body.remains.getObjectByName("Bone dust"),undefined);
    const settled=advance(20);
    const dust=body.remains.getObjectByName("Bone dust");
    const bones=body.remains.getObjectByName("Settled bones");
    assert.ok(bones && dust && dust.geometry.isInstancedBufferGeometry);
    assert.equal(bones.geometry,dust.geometry);
    assert.equal(bones.material.depthWrite,true);
    assert.equal(dust.material.depthWrite,false);
    assert.equal(dust.visible,false);
    const rest=bones.geometry.getAttribute("rest"), edge=bones.geometry.getAttribute("edge");
    const centers=rest.array.slice(), axes=edge.array.slice();
    assert.equal(dust.geometry.instanceCount,rest.count);
    assert.ok(rest.count>100 && rest.count<3000);
    assert.ok(rest.array.every(Number.isFinite));
    assert.equal(body.blood.outlets.length,0);
    assert.ok(body.fragments.some(f=>f.side && f.node.visible));
    dust.geometry.addEventListener("dispose",()=>released++);
    dust.material.addEventListener("dispose",()=>released++);
    bones.material.addEventListener("dispose",()=>released++);
    advance(170);
    assert.ok(bones.visible && !dust.visible);
    assert.ok(body.fragments.every(f=>!f.node.visible));
    assert.ok(body.organs.every(o=>!o.mesh.visible));
    assert.deepEqual(advance(90),settled);
    assert.ok(bones.visible && dust.visible);
    assert.deepEqual(rest.array,centers);
    assert.deepEqual(edge.array,axes);
    assert.deepEqual(advance(150),settled);
    assert.ok(!bones.visible && dust.visible);
    assert.equal(body.remains.position.y,0);
    assert.equal(dust.geometry.getAttribute("rest"),rest);
    assert.ok(dust.material.uniforms.age.value>11);
    assert.equal(body.update(1),false);
  } finally { body.dispose(); }
  assert.equal(released,3);
  assert.equal(scene.children.length,0);
});

test("a living enemy sharing the corpse's skin does not inherit its decay",()=>{
  const {body,advance}=strike(3);
  const other=new Figure(true,3);
  try {
    advance(330);
    const surface=body.fragments.find(f=>f.node.name==="hip").node.children[0];
    const shared=other.bones.find(b=>b.node.name==="hip").node.children[0].material;
    assert.equal(surface.material,shared);
    surface.onBeforeRender();
    assert.ok(shared.uniforms.decay.value>0 && shared.uniforms.decay.value<1);
    surface.onAfterRender();
    assert.equal(shared.uniforms.decay.value,0);
  } finally {body.dispose();other.dispose();}
});

test("sharing pose history across enemies keeps their launch velocities independent",()=>{
  const history=new PoseHistory();
  const actors=[-1,1].map(()=>({root:new Group(), bones:[]}));
  for(const actor of actors){
    actor.bones.push({node:actor.root});
    history.sample(actor,1/60);
  }
  actors[0].root.position.x=-.05;
  actors[1].root.position.z=.08;
  for(const actor of actors)history.sample(actor,1/60);
  for(const {root} of actors){
    const v=history.velocity(root,root.position,new Vector3());
    assert.ok(v.distanceTo(root.position.clone().multiplyScalar(60))<1e-8);
  }
});

test("a dead body hangs together at its joints, and none of them folds or wrings",()=>{
  for(const form of [0,1,2,3,4,5])for(const travel of [new Vector3(1,0,0),new Vector3(-.3,-.4,1).normalize()]){
    const {body,advance,scene}=strike(form,{travel});
    try{
      const pairs=body.joints.pairs, folk=isFolk(form);
      assert.ok(pairs.length>10);
      const neck=body.fragments.find(f=>f.node.name==="head"), carrier=pairs.find(p=>p.child===neck).parent;
      const skin=body.hinges.find(h=>h.child===neck), before=skin?.turn.clone();
      if(folk)assert.ok(skin,"the skin of the neck follows the head");
      advance(230);
      for(const {parent,child,inParent,inChild,limit} of pairs){
        const a=inParent.clone().applyQuaternion(parent.turn).add(parent.start.p), b=inChild.clone().applyQuaternion(child.turn).add(child.start.p);
        assert.ok(a.distanceTo(b)<.06,`${form} ${child.node.name} is ${a.distanceTo(b).toFixed(2)} m out of its socket`);
        const swung=child.axis.clone().applyQuaternion(parent.turn).angleTo(child.axis.clone().applyQuaternion(child.turn));
        // The short jaw of a monkey may hang more open: by .23 to .34, as it happened to stand.
        assert.ok(swung<limit+(child.node.name==="jaw" ? .35 : .2),`${form} ${child.node.name} folds by ${swung}`);
      }
      // The skin bends as far as the joint does, and no farther.
      const turned=carrier.turn.clone().invert().multiply(neck.turn).angleTo(body.fragments[0].turn.clone().identity());
      if(skin)assert.ok(Math.abs(skin.turn.angleTo(before)-turned)<.01 && turned<1.2);
      // It lies down, and lies still.
      const now=body.points.map(({p})=>p.clone());
      assert.ok(Math.max(...body.points.map(({p,radius})=>p.y-radius))<1);
      advance(6);
      assert.ok(Math.max(...body.points.map(({p},i)=>p.distanceTo(now[i])))<.12);
    }finally{body.dispose();}
    assert.equal(scene.children.length,0);
  }
});

test("a part that a cut lays open is closed with flesh, and no thin slice is left standing",()=>{
  for(const form of [0,1,2,3]){
    const {body}=strike(form,{cut:true,height:.1});
    try{
      const cuts=body.fragments.filter(f=>f.side).length/2;
      assert.ok(body.caps.length>cuts,"more faces than cuts");
      for(const {cap} of body.caps)assert.ok(cap.getAttribute("position").array.every(Number.isFinite));
      for(const f of body.fragments)if(!f.node.visible)assert.ok(f.side && f.share<.3);
    }finally{body.dispose();}
  }
});

test("a head that was cut comes to rest, and doesn't spin where it lies",()=>{
  let seed=7919;
  const rnd=()=>(seed=seed*16807%2147483647)/2147483647, within=(a,b,from,share)=>a+(b-a)*(from+share*rnd());
  for(const form of [1,1,1,1,1,1,1,1,1,1,1,1,2,3,6,7]){
    const rig=new Figure(true,form), scene=new Scene();
    scene.add(rig.root);
    rig.animate(.3,0,-1,1,0);
    rig.root.updateMatrixWorld(true);
    const skin=rig.bones.find(b=>b.node.name==="head").node.children[0];
    skin.geometry.computeBoundingBox();
    const {min,max}=skin.geometry.boundingBox;
    const point=skin.localToWorld(new Vector3(within(min.x,max.x,.3,.4),within(min.y,max.y,.15,.7),within(min.z,max.z,.1,.8)));
    const way=rnd()*Math.PI*2, travel=new Vector3(Math.cos(way),(rnd()-.6)*1.2,Math.sin(way)).normalize();
    const normal=new Vector3(rnd()-.5,rnd()-.5,rnd()-.5).cross(travel).normalize(), side=normal.clone().cross(travel);
    const at=(a,b)=>point.clone().addScaledVector(travel,a).addScaledVector(side,b);
    const sweep=[new Triangle(at(-2,-2),at(2,-2),at(2,2)),new Triangle(at(-2,-2),at(2,2),at(-2,2))];
    const blow={point,travel,speed:24,plane:new Plane().setFromNormalAndCoplanarPoint(normal,point),sweep};
    const body=new DeathFX(rig,scene,blow,new Vector3(),undefined,undefined,{history:new PoseHistory(),drive:new Vector3(),away:new Vector3(0,0,-1),contact(){}});
    try{
      const step=()=>body.update(1/60);
      for(let i=0;i<190;i++)step();
      const turned=body.fragments.map(()=>0);
      for(let i=0;i<40;i++){
        const last=body.fragments.map(f=>f.node.quaternion.clone());
        step();
        body.fragments.forEach((f,j)=>{turned[j]+=last[j].angleTo(f.node.quaternion);});
      }
      const fastest=turned.indexOf(Math.max(...turned));
      assert.ok(turned[fastest]<1.5,`${form} ${body.fragments[fastest].node.name} turns by ${turned[fastest].toFixed(1)} while it should lie still`);
    }finally{body.dispose();}
  }
});
