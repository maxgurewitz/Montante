import assert from "node:assert/strict";
import { before, after, test } from "node:test";
import { BufferGeometry, Float32BufferAttribute, Group, Mesh, Sphere, Vector3 } from "three";
import { createServer } from "vite";

let server, bombs, groundY;
before(async () => {
  server=await createServer({server:{middlewareMode:true,hmr:false,ws:false,watch:null},appType:"custom"});
  bombs=await server.ssrLoadModule("/src/cinderBombs.ts");
  ({groundY}=await server.ssrLoadModule("/src/world.ts"));
});
after(async()=>{ await server?.close(); });

test("the belt bundle swings past a stop and holds all four pots together through a turn",()=>{
  for (const hz of [20,60,120]) {
    const hip=new Group(), thigh=new Group(), kit=new bombs.CinderBombs(thigh);
    hip.position.y=1; thigh.position.x=-.119;
    hip.add(thigh,kit.belt); kit.belt.equip();
    const bundle=kit.belt.getObjectByName("Grenade bundle"), pivot=bundle.parent;
    const pots=bundle.children.filter(p=>p.name==="Cinder bomb");
    assert.equal(pots.length,4);
    assert.equal(kit.belt.children.filter(node=>node.isGroup).length,1);
    const pairs=[];
    for(const [i,pot] of pots.entries())for(const other of pots.slice(0,i)){
      const length=pot.position.distanceTo(other.position);
      assert.ok(length>.09 && length<.17);
      pairs.push([pot,other,length]);
    }
    const offset=()=>{
      const center=bundle.getWorldPosition(new Vector3());
      assert.ok(center.y-.14>=groundY-1e-6);
      const dir=center.sub(pivot.getWorldPosition(new Vector3()));
      assert.ok(Math.abs(dir.length()+bundle.position.y)<1e-7);
      for(const [a,b,length] of pairs){
        const gap=a.getWorldPosition(new Vector3()).distanceTo(b.getWorldPosition(new Vector3()));
        assert.ok(Math.abs(gap-length)<1e-7);
      }
      return dir;
    };
    const step=(seconds,speed,turnRate=0)=>{
      for(let i=0;i<Math.round(seconds*hz);i++){
        hip.rotation.y+=turnRate/hz;
        hip.translateZ(-speed/hz);
        kit.belt.update(1/hz);
        offset();
      }
    };
    step(1,0);
    const rest=offset();
    step(.2,4);
    assert.ok(offset().z>rest.z+.06);
    step(.8,4); step(.2,0);
    assert.ok(offset().z<rest.z-.06);
    step(4,0);
    assert.ok(offset().distanceTo(rest)<.008);
    step(.5,4,Math.PI);
    kit.reset();
    assert.ok(!kit.belt.visible);
    hip.position.set(-23,1,82);hip.rotation.y=Math.PI/2;
    kit.belt.equip();step(1,0);
    assert.ok(offset().distanceTo(rest.applyQuaternion(hip.quaternion))<.008);
  }
});

test("the four landing lanes rotate with aim and never cross under scatter",()=>{
  const origin=new Vector3(108,2.4,-80);
  for(const yaw of [0,-.93,2.88]){
    const forward=new Vector3(-Math.sin(yaw),0,-Math.cos(yaw));
    const right=new Vector3(Math.cos(yaw),0,-Math.sin(yaw));
    let previous=Infinity;
    for(let i=0;i<4;i++){
      const middle=bombs.bombLanding(origin,yaw,i,()=>.5);
      const edges=[0,1].map(n=>{
        const point=bombs.bombLanding(origin,yaw,i,()=>n);
        assert.ok(point.distanceTo(middle)>.15 && point.distanceTo(middle)<.58);
        assert.equal(point.y,groundY);
        const offset=point.sub(origin);
        assert.ok(offset.dot(forward)>1.75);
        return offset.dot(right);
      });
      assert.ok(Math.max(...edges)<previous);
      previous=Math.min(...edges);
    }
  }
});

test("the next grenade leaves the moving palm halfway through the previous flight, even on long frames",()=>{
  const origin=new Vector3(8,2.1,-13);
  const travel=new Vector3(.85,-.4,1.1), offsets=[0,.25,.75,1];
  const cooldown=7.5, readyAt=10+cooldown;
  for(const dt of [1/120,.18,1.5]){
    const thrown=[], impacts=[];
    const kit=new bombs.CinderBombs(undefined,p=>thrown.push(p.clone()));
    const shells=kit.root.children.filter(p=>p!==kit.hand && p.name==="Cinder bomb");
    let draws=0;
    assert.ok(kit.release(origin,0,10,41,()=>{const n=draws++; return n%3===2 ? offsets[Math.floor(n/3)] : .5;}));
    assert.equal(kit.remaining(10),cooldown);
    assert.equal(kit.remaining(10+cooldown/2),cooldown/2);
    assert.deepEqual(shells.map(p=>p.visible),[true,false,false,false]);
    let start=0;
    const schedule=offsets.map((offset,i)=>{
      const at=start, palm=origin.clone().addScaledVector(travel,at);
      const target=bombs.bombLanding(origin,0,i,()=>.5);
      const duration=.46+.055*palm.distanceTo(target)+(offset-.5)*.12;
      start+=duration*.5;
      return {at,palm,target,duration};
    });
    for(let tick=1;tick<=Math.ceil(2.4/dt);tick++){
      const t=tick*dt;
      kit.hand.position.copy(origin).addScaledVector(travel,t);
      kit.update(dt,(p,id)=>{assert.equal(id,41);impacts.push(p.clone())});
      assert.equal(thrown.length,schedule.filter(({at})=>at<=t).length);
      for(const [i,{at,palm,target,duration}] of schedule.entries()){
        const u=(t-at)/duration;
        assert.equal(shells[i].visible,u>=0 && u<1);
        if(u<0 || u>=1)continue;
        const expected=palm.clone().lerp(target,u);
        expected.y+=.5*13*duration**2*u*(1-u);
        assert.ok(shells[i].position.distanceTo(expected)<1e-8);
      }
    }
    thrown.forEach((p,i)=>assert.ok(p.distanceTo(schedule[i].palm)<1e-8));
    assert.equal(impacts.length,4);
    for(let i=0;i<4;i++)assert.ok(impacts.some(p=>p.distanceTo(bombs.bombLanding(origin,0,i,()=>.5))<1e-8));
    assert.ok(!kit.release(origin,0,readyAt-.001,42));
    assert.ok(kit.release(origin,0,readyAt,42));
    kit.reset();
    kit.update(2,()=>assert.fail("old bomb survived a reset"));
    assert.equal(kit.remaining(readyAt),0);
  }
});

test("pausing holds the volley and an interruption only cancels grenades still in hand",()=>{
  const origin=new Vector3(0,2,0), sounds=[], hits=[];
  const kit=new bombs.CinderBombs(undefined,p=>sounds.push(p.clone()));
  kit.release(origin,0,0,9,()=>.5);
  kit.update(.4,p=>hits.push(p.clone()));
  assert.equal(sounds.length,2);
  const phase=kit.throwPose(.4,1);
  kit.update(0,p=>hits.push(p.clone()));
  assert.deepEqual(kit.throwPose(.4,1),phase);
  kit.endCast();
  kit.update(3,p=>hits.push(p.clone()));
  assert.equal(sounds.length,2);
  assert.equal(hits.length,2);
  assert.equal(kit.remaining(3),bombs.bombCooldown-3);
});

test("smoke, shell fragments and nails burst at each landing and clear after the volley",()=>{
  const kit=new bombs.CinderBombs(), palm=new Vector3(-17,1.8,48);
  const {smoke,shards,nails}=kit.burst, hits=[];
  const debris=[smoke,shards,nails];
  assert.ok(debris.every(mesh=>mesh.parent===kit.root));
  let clock=8;
  const step=now=>{
    kit.update(now-clock,p=>hits.push(p.clone()),now);
    clock=now;
  };
  const targets=Array.from({length:4},(_,i)=>bombs.bombLanding(palm,.8,i,()=>.5));
  const times=[];
  let release=8;
  for(const target of targets){
    const duration=.46+.055*palm.distanceTo(target);
    times.push(release+duration);
    release+=duration*.5;
  }
  kit.release(palm,.8,8,3,()=>.5);
  step(times[0]-.001);
  assert.ok(debris.every(mesh=>!mesh.visible));
  for(const [i,time] of times.entries()){
    step(time+.012);
    assert.equal(hits.length,i+1);
    for(const mesh of debris){
      assert.ok(mesh.visible);
      const hit=mesh.material.uniforms.impacts.value[i];
      assert.ok(new Vector3(hit.x,hit.y,hit.z).distanceTo(hits[i])<1e-8);
      assert.ok(Math.abs(hit.w-time)<1e-8);
    }
  }
  const finish=times.at(-1);
  step(finish+.12);
  assert.ok(nails.visible);
  step(finish+.31);
  assert.ok(!nails.visible && smoke.visible && shards.visible);
  step(finish+.65);
  assert.ok(smoke.visible && shards.visible);
  step(finish+1.4);
  assert.ok(smoke.visible && !nails.visible && !shards.visible);
  step(finish+2);
  assert.ok(debris.every(mesh=>!mesh.visible));
  assert.equal(hits.length,4);
  kit.release(palm,0,24,4,()=>.5);
  step(25);
  assert.ok(debris.every(mesh=>mesh.visible));
  kit.reset();
  clock=0;
  step(0);
  assert.ok(debris.every(mesh=>!mesh.visible));
  assert.ok(smoke.material.uniforms.impacts.value.every(p=>p.w<0));
});

test("a blast can graze a posed extremity, with one outward hit per target",()=>{
  const subject=new Group(), display=bombs.displayCinderBombs();
  subject.position.set(14,0,6);subject.rotation.y=Math.PI/2;
  const bones=display.children.slice().map((mesh,i)=>{
    const node=new Group();subject.add(node);node.add(mesh);
    node.position.set(0,0,i===2?-4:i);
    return {node};
  });
  const tip=bones[2].node.getWorldPosition(new Vector3());
  assert.ok(tip.distanceTo(subject.position)>bombs.blastRadius);
  const center=tip.clone().add(new Vector3(-1.1,0,0));
  const hit=bombs.blastContact(bones,center);
  assert.equal(hit.mesh,bones[2].node.children[0]);
  assert.ok(hit.damaging);
  const {blow}=bombs.blastBlow(center,hit.point);
  assert.ok(blow.travel.x>.8 && blow.travel.y>0);
  assert.ok(Math.abs(blow.plane.distanceToPoint(hit.point))<1e-6);
  assert.equal(bombs.blastContact(bones,center.add(new Vector3(-4,0,0))),undefined);
  assert.equal(bombs.bombDamage,2);
});

test("each grenade resolves the nearest body part once across both blast radii",()=>{
  const geometry=new BufferGeometry();
  geometry.setAttribute("center",new Float32BufferAttribute([0,0,0],3));
  geometry.boundingSphere=new Sphere(new Vector3(),0);
  const bone=x=>{
    const node=new Group();
    node.position.x=x;
    node.add(new Mesh(geometry));
    return {node};
  };
  const center=new Vector3(), core=bone(bombs.blastRadius), rim=bone(bombs.blastStaggerRadius);
  assert.equal(bombs.blastStaggerRadius,2*bombs.blastRadius);
  for(const order of [[rim,core],[core,rim]]){
    const hit=bombs.blastContact(order,center);
    assert.ok(hit.damaging);
    assert.equal(hit.mesh,core.node.children[0]);
  }
  core.node.position.x+=.001;
  const near=bombs.blastContact([core],center), far=bombs.blastContact([rim],center);
  assert.equal(near.damaging,false);
  assert.equal(far.damaging,false);
  assert.ok(near.pressure>far.pressure && far.pressure>0);
  rim.node.position.x+=.001;
  assert.equal(bombs.blastContact([rim],center),undefined);
  geometry.dispose();
});
