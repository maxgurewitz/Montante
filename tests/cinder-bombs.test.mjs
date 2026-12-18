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

test("range assist favors the nearest reachable pack in each slice without bending the spread",()=>{
  const player=new Vector3(-8,0,14);
  const palm=player.clone().add(new Vector3(.43,2,-.27));
  for(const yaw of [0,3.11,-2.84])for(const scatter of [0,.5,1]){
    const point=(lane,distance,offset=0)=>{
      const angle=yaw+[-.69,-.23,.23,.69][lane]+offset;
      return new Vector3(player.x-distance*Math.sin(angle),groundY,player.z-distance*Math.cos(angle));
    };
    const positions=[
      point(0,6.5),point(0,6),point(0,6.8),point(0,2.6,.07),point(0,2,-.06),
      // Keep the isolated targets more than one blast diameter apart.
      point(1,1),point(1,5.9,.04),point(1,6.6,-.05),
      point(2,6.4,.1),point(2,1.3,-.03),
      point(3,2,.24),point(3,14),point(3,-3),
    ];
    const kit=new bombs.CinderBombs(undefined,undefined,{player,targets:()=>positions.map(position=>({position}))});
    const hits=[];
    kit.release(palm,yaw,0,1,()=>scatter);
    kit.update(4,p=>hits.push(p.clone()));
    assert.equal(hits.length,4);
    hits.forEach((hit,lane)=>{
      const plain=bombs.bombLanding(player,yaw,lane,()=>scatter);
      const ray=p=>p.clone().setY(0).sub(player).normalize();
      assert.ok(ray(hit).distanceTo(ray(plain))<1e-8);
      assert.equal(hit.y,groundY);
    });
    for(const i of [3,4])assert.ok(hits[0].distanceTo(positions[i])<kit.blast.radius);
    for(const i of [6,7])assert.ok(hits[1].distanceTo(positions[i])<kit.blast.radius);
    assert.ok(hits[2].distanceTo(positions[9])<.3);
    assert.ok(hits[3].distanceTo(bombs.bombLanding(player,yaw,3,()=>scatter))<1e-8);
  }
});

test("switching between normal runs and fixtures updates targeting, flares and debris together",()=>{
  const player=new Vector3(), palm=new Vector3(0,1.8,0);
  const ray=bombs.bombLanding(player,0,0,()=>.5).setY(0).normalize();
  const targets=[2,6].map(distance=>({position:ray.clone().multiplyScalar(distance).setY(groundY)}));
  const kit=new bombs.CinderBombs(undefined,undefined,{player,targets:()=>targets});
  const {smoke,shards,nails}=kit.burst;
  const flares=kit.root.children.filter(mesh=>mesh.material?.uniforms?.age);
  assert.equal(flares.length,4);
  for(const [size,scale,range] of [[bombs.mainBlast,1.5,4],[bombs.fixtureBlast,1,2],[bombs.mainBlast,1.5,4]]){
    kit.reset(size);
    const hits=[];
    kit.release(palm,0,0,1,()=>.5);
    kit.update(4,p=>hits.push(p.clone()));
    // Only the main game's blast can reach both targets from their midpoint.
    assert.ok(Math.abs(hits[0].dot(ray)-range)<1e-8);
    for(const mesh of [smoke,shards,nails,...flares])assert.equal(mesh.material.uniforms.blastScale.value,scale);
  }
});

test("a close lunge cannot pull the predicted landing behind the player",()=>{
  const player=new Vector3(), palm=new Vector3(0,1.8,0);
  const ray=bombs.bombLanding(player,0,0,()=>.5).setY(0).normalize();
  const target={position:ray.clone().multiplyScalar(1.1),velocity:ray.clone().multiplyScalar(-12)};
  const kit=new bombs.CinderBombs(undefined,undefined,{player,targets:()=>[target]});
  const hits=[];
  kit.release(palm,0,0,1,()=>.5);
  kit.update(4,p=>hits.push(p.clone()));
  assert.ok(hits[0].dot(ray)>0);
  assert.ok(hits[0].distanceTo(target.position)<kit.blast.radius);
});

test("each pot checks live positions at release, leads a closing target and stays fixed in flight",()=>{
  const player=new Vector3(0,0,0), palm=new Vector3(.2,1.6,0);
  const aim=lane=>bombs.bombLanding(new Vector3(),0,lane,()=>.5).setY(0).normalize();
  const position=aim(0).multiplyScalar(6);
  const velocity=aim(0).multiplyScalar(-2.4);
  const first=position.clone(), released=[],hits=[];
  let samples=0;
  const kit=new bombs.CinderBombs(undefined,()=>released.push(player.clone()),{
    player, targets:()=>{samples++;return [{position,velocity}];},
  });
  kit.release(palm,0,0,9,()=>.5);
  assert.equal(samples,1);
  for(let lane=1;lane<4;lane++){
    player.z+=.75;
    position.copy(player).addScaledVector(aim(lane),4+lane);
    velocity.set(0,0,0);
    for(let step=0;step<60 && released.length<=lane;step++)kit.update(1/60,p=>hits.push(p.clone()));
    assert.equal(samples,lane+1);
  }
  position.set(100,0,100);
  kit.update(3,p=>hits.push(p.clone()));
  assert.equal(samples,4);
  assert.equal(hits.length,4);
  const duration=.46+.055*palm.distanceTo(hits[0]);
  assert.ok(hits[0].distanceTo(first)>1);
  assert.ok(hits[0].distanceTo(first.addScaledVector(aim(0),-2.4*duration))<kit.blast.radius);
  for(let i=1;i<4;i++){
    const at=released[i].addScaledVector(aim(i),4+i).setY(groundY);
    assert.ok(hits[i].distanceTo(at)<1e-8);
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
  assert.ok(tip.distanceTo(subject.position)>bombs.mainBlast.radius);
  const center=tip.clone().add(new Vector3(-1.1,0,0));
  const hit=bombs.blastContact(bones,center,bombs.mainBlast);
  assert.equal(hit.mesh,bones[2].node.children[0]);
  assert.ok(hit.damaging);
  const {blow}=bombs.blastBlow(center,hit.point);
  assert.ok(blow.travel.x>.8 && blow.travel.y>0);
  assert.ok(Math.abs(blow.plane.distanceToPoint(hit.point))<1e-6);
  assert.equal(bombs.blastContact(bones,center.add(new Vector3(-4,0,0)),bombs.mainBlast),undefined);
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
  const center=new Vector3();
  for(const [size,radius,stagger] of [[bombs.mainBlast,2.25,4.5],[bombs.fixtureBlast,1.5,3]]){
    const core=bone(radius), rim=bone(stagger);
    for(const order of [[rim,core],[core,rim]]){
      const hit=bombs.blastContact(order,center,size);
      assert.ok(hit.damaging);
      assert.equal(hit.mesh,core.node.children[0]);
    }
    core.node.position.x+=.001;
    const near=bombs.blastContact([core],center,size), far=bombs.blastContact([rim],center,size);
    assert.equal(near.damaging,false);
    assert.equal(far.damaging,false);
    assert.ok(near.pressure>far.pressure && far.pressure>0);
    rim.node.position.x+=.001;
    assert.equal(bombs.blastContact([rim],center,size),undefined);
  }
  geometry.dispose();
});
