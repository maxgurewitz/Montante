import assert from "node:assert/strict";
import { after, before, test } from "node:test";
import { Matrix4, Object3D, PerspectiveCamera, Scene, Texture, TextureLoader, Vector2, Vector3 } from "three";
import { openColumns } from "./columns.support.mjs";
import { openRules } from "./rules.support.mjs";

let r, server, Figure, PlayerKnockdown, DeathScene, DeathDrag, heavyAttacks, bossStagger, lethalLaunch;
let DawnReturn, returnHour, approachDistance, blastBlow, falls, StanceTrack, keepStance;
before(async () => {
  r = await openRules();
  server = {ssrLoadModule:r.load};
  ({Figure} = await server.ssrLoadModule("/src/figures.ts"));
  ({PlayerKnockdown} = await openColumns(r.load));
  falls = await server.ssrLoadModule("/src/playerKnockdown.ts");
  ({keepStance} = await server.ssrLoadModule("/src/swordsmanPose.ts"));
  ({StanceTrack} = await server.ssrLoadModule("/src/view/poses.ts"));
  ({DeathScene} = await server.ssrLoadModule("/src/deathScene.ts"));
  ({DawnReturn,returnHour} = await server.ssrLoadModule("/src/dawnReturn.ts"));
  ({approachDistance} = await server.ssrLoadModule("/src/worldSeed.ts"));
  ({DeathDrag} = await server.ssrLoadModule("/src/deathDrag.ts"));
  ({blastBlow} = await server.ssrLoadModule("/src/cinderBombs.ts"));
  ({heavyAttacks,bossStagger,lethalLaunch} = await server.ssrLoadModule("/src/heavyAttack.ts"));
});
after(async () => { await r?.close(); });

test("lethal hits throw the fighter by tier, release the blade and leave a pool under the final pose", () => {
  const direction = new Vector2(.8,-.6), distances = [], heights = [];
  for (const attack of [undefined,heavyAttacks.horn,bossStagger,heavyAttacks.charge]) {
    const scene = new Scene(), hero = new Figure(false,0);
    hero.root.position.set(17,0,-13);
    scene.add(hero.root);
    const origin = hero.root.position.clone(), blade = hero.bladeTip.parent, hand = blade.parent;
    const grip = blade.position.clone(), camera = new PerspectiveCamera(46,1.2,.12,200);
    const aim = origin.clone().add(new Vector3(1,.55,-2));
    camera.position.copy(origin).add(new Vector3(-4,12,7));
    camera.zoom = 1.18;
    camera.lookAt(aim);
    const rotation = camera.quaternion.clone(), height = camera.position.y;
    const fall = new PlayerKnockdown(hero,direction,lethalLaunch(.9,attack),new Vector2(),0,0,1,true);
    const death = new DeathScene(hero,scene);
    try {
      const film = scene.getObjectByName("player-blood-pool");
      let radius = 0, apex = 0, poolAnchor;
      for (let tick=1; tick<=450; tick++) {
        const dt = 1/60;
        fall.update(dt,tick*dt);
        death.update(dt,fall.torsoAtRest);
        death.follow(camera,aim,dt);
        assert.equal(fall.gettingUp,false);
        apex = Math.max(apex,hero.root.position.y);
        if (!film.count) { assert.equal(death.showReplay,false); continue; }
        assert.ok(fall.landed);
        const matrix = new Matrix4();
        film.getMatrixAt(0,matrix);
        const center = new Vector3().setFromMatrixPosition(matrix);
        poolAnchor ??= center;
        assert.ok(center.distanceTo(poolAnchor)<1e-5);
        const scale = new Vector3().setFromMatrixScale(matrix);
        assert.ok(scale.x>=radius-1e-6);
        radius=scale.x;
      }
      assert.ok(fall.settled && death.showReplay);
      assert.ok(poolAnchor.distanceTo(hero.root.position)<.85 && radius>.9);
      assert.equal(camera.zoom,1.18);
      assert.equal(camera.position.y,height);
      assert.ok(camera.quaternion.angleTo(rotation)<1e-6);
      const delta = hero.root.position.clone().sub(origin);
      distances.push(delta.x*direction.x+delta.z*direction.y);
      heights.push(apex);
      assert.ok(blade.getWorldPosition(new Vector3()).distanceTo(hand.localToWorld(grip.clone()))>.18);
    } finally {
      death.dispose();
      assert.equal(blade.parent,hand);
      assert.ok(blade.position.distanceTo(grip)<1e-6);
      assert.equal(scene.getObjectByName("player-blood-pool"),undefined);
      hero.dispose();
    }
  }
  for (const i of [1,2]) {
    assert.ok(distances[i]>distances[0]+1 && distances[3]>distances[i]+2, String(distances));
    assert.ok(heights[i]>heights[0]+.1 && heights[3]>heights[i]+.4, String(heights));
  }
});

test("injuries follow vitality through splatter, healing, death and a new run", async () => {
  const { FighterBlood } = await server.ssrLoadModule("/src/spatter.ts");
  const hero = new Figure(false,0), other = new Figure(false,0), scene = new Scene();
  scene.add(hero.root);
  const face = hero.root.getObjectByName("head").children[0];
  const arm = hero.root.getObjectByName("arm-left").children[0];
  const enemy = other.root;
  enemy.position.set(-2,0,-1);
  const blood = new FighterBlood(hero);
  try {
    hero.injuries.setHealth(82,enemy);
    const state=face.material.uniforms.injuryState;
    assert.equal(state.value.y,-1);
    assert.equal(arm.material.uniforms.injuryState,state);
    blood.mark(face,new Vector3(0,.11,-.06),.04);
    assert.equal(face.material.uniforms.injuryState,state);
    hero.injuries.setHealth(25,enemy);
    assert.equal(state.value.x,.75);
    hero.injuries.setHealth(37);
    assert.equal(state.value.x,.63);
    hero.injuries.setHealth(0,enemy);
    const death=new DeathScene(hero,scene);
    assert.equal(face.material.uniforms.injuryState.value.x,1);
    death.dispose();
    blood.reset();
    hero.injuries.setHealth(100);
    assert.equal(face.material.uniforms.injuryState.value.x,0);
    assert.equal(other.root.getObjectByName("head").children[0].material.uniforms.injuryState.value.x,0);
  } finally { hero.dispose();other.dispose(); }
});

// A fighter who has just been struck down in the open, and who is about.
function deathSetup(t,aspect=1.4){
  t.mock.method(TextureLoader.prototype,"load",()=>new Texture());
  t.mock.method(r.wood,"slide",()=>{});
  t.mock.method(r.wood,"firstImpact",()=>undefined);
  t.mock.method(r.wood,"standing",()=>[]);
  new r.Game().enter();
  r.setInputs([r.idle()]);
  r.layRun({seed:5,players:1,fixture:"monkey",study:{alone:true}});
  r.setTime(0);
  const f=r.fighterAt(0), player=r.Position.at(f).set(0,0,0), rig=r.rigOf(f);
  r.Facing.yaw[f]=0;
  r.recallStance(f);
  r.Health.left[f]=0;
  r.Fallen.add(f,{at:0});
  r.Knocked.add(f);
  falls.beginFall(r.Knocked,f,rig,new Vector2(-1,0),lethalLaunch(.9),new Vector2(),0,0,1,true);
  keepStance(rig);
  const scene=new Scene(), hero=new Figure(false,0), aim=new Vector3(0,.5,-1);
  scene.add(hero.root);
  t.after(()=>hero.dispose());
  const camera=new PerspectiveCamera(46,aspect,.12,200);
  camera.position.set(0,12.5,8.4);
  camera.lookAt(aim);
  // What the page does in each tick of the scene, with the fighter it draws.
  const track=new StanceTrack();
  const show=()=>{track.take(f);track.lay(hero,1);hero.root.updateMatrixWorld(true);};
  const play=(death,i)=>{
    r.setTime(i);
    r.recallStance(f);
    r.recallChimera();r.recallCentipede();r.recallGrizzly();
    death.procession?.update(1/60,i/60);
    r.tumble(1/60);
    track.turn();
    show();
    death.update(1/60,falls.torsoAtRest(r.Knocked,f));
    death.follow(camera,aim,1/60);
  };
  show();
  return {track,scene,hero,f,player,aim,camera,play,beast:(form,x,z)=>r.addEnemy(form,x,z)};
}

test("only a live visible enemy can start the drag, even if a closer archer is offscreen",t=>{
  const {f,camera,beast}=deathSetup(t,.48);
  const archer=beast(6,5.6,0),dead=beast(2,0,1);
  assert.equal(DeathDrag.plan(f,camera)?.leader.e,dead);
  const at=r.Position.at(dead).clone(), {blow,patch}=blastBlow(at,at);
  r.clearHits();
  r.strike(dead,f,r.Health.left[dead],blow,{source:"sword",strike:9,joint:0,patch:[patch,patch],depth:1,carry:1});
  r.woundEnemies();
  r.clearHits();
  assert.deepEqual(r.living.enemies.list(),[archer]);
  assert.equal(DeathDrag.plan(f,camera),undefined);
  const visible=beast(3,.3,-7);
  const drag=DeathDrag.plan(f,camera);
  assert.equal(drag.leader.e,visible);
});

test("the nearest hunter pulls one ankle off camera, leaving the sword, pool and a continuous trail",t=>{
  const {scene,hero,f,player,camera,play,beast}=deathSetup(t);
  const far=beast(2,-4,2),near=beast(3,1.7,-1),other=beast(4,3,2);
  const drag=DeathDrag.plan(f,camera);
  assert.equal(drag.leader.e,near);
  const death=new DeathScene(hero,scene,undefined,drag);
  const trail=scene.getObjectByName("player-blood-trail"),pool=scene.getObjectByName("player-blood-pool");
  const matrix=new Matrix4();
  let stop,anchor,sword,departure,gripped=false;
  try {
    for(let i=1;i<=660;i++){
      const dt=1/60;
      play(death,i);
      if(!death.procession){
        assert.equal(trail.geometry.drawRange.count,0);
        assert.equal(death.showReplay,false);
        continue;
      }
      pool.getMatrixAt(0,matrix);
      anchor??=new Vector3().setFromMatrixPosition(matrix);
      stop??=camera.position.clone();
      assert.ok(camera.position.distanceTo(stop)<1e-7);
      assert.ok(anchor.distanceTo(new Vector3().setFromMatrixPosition(matrix))<1e-6);
      if(drag.distance>1 && !death.showReplay){
        const hand=r.bodyOf(near).forearms[1], {Knocked}=r;
        const contact=hand.localToWorld(hand.tip.clone());
        assert.ok(falls.ankleAt(Knocked,f,falls.nearestAnkle(Knocked,f,contact)).distanceTo(contact)<.04);
        assert.ok(Knocked.points.p.y[f*Knocked.points.room+Knocked.pelvis[f]]<.55);
        gripped=true;
        sword??=hero.bladeTip.getWorldPosition(new Vector3());
        assert.ok(hero.bladeTip.getWorldPosition(new Vector3()).distanceTo(sword)<.1);
      }
      if(death.showReplay && !departure){
        departure=i*dt;
        const ndc=player.clone().project(camera);
        assert.ok(Math.max(Math.abs(ndc.x),Math.abs(ndc.y))>1);
        assert.ok(player.distanceTo(anchor)>5);
        assert.ok(trail.geometry.drawRange.count>300);
      }
    }
    assert.ok(gripped && departure>2 && departure<9);
    death.fadeBlood(.5);
    assert.equal(trail.material.uniforms.strength.value,.5);
    assert.equal(pool.material.uniforms.age.value,11.5);
    for(const actor of [near,far,other]){
      assert.ok(r.Position.at(actor).clone().sub(anchor).dot(drag.direction)>10);
    }
    const {position}=trail.geometry.attributes;
    const sample=i=>new Vector3().fromBufferAttribute(position,i);
    for(let i=2;i<trail.samples*2;i+=2){
      const a=sample(i-2).lerp(sample(i-1),.5), b=sample(i).lerp(sample(i+1),.5);
      assert.ok(Math.abs(a.distanceTo(b)-.09)<1e-4);
    }
  }finally{death.dispose();}
  assert.equal(scene.getObjectByName("player-blood-trail"),undefined);
  assert.equal(scene.getObjectByName("player-blood-pool"),undefined);
});

test("the dog follows the body off camera, close behind the head, and runs on when nobody watches",async t=>{
  const {houndStats,mournHounds}=await server.ssrLoadModule("/src/rules/hounds.ts");
  for(const [x,z] of [[1.6,.4],[-1.5,.3],[.2,1.6],[.3,-1.6]]){
    const {scene,hero,f,camera,play,beast}=deathSetup(t);
    beast(3,1.7,-1);beast(4,3,2);beast(2,-4,2);
    const {Hound,Position}=r, body=Position.at(f);
    Hound.add(f,{yaw:0});
    const dog=Hound.at.at(f);
    dog.set(body.x+x,0,body.z+z);
    const drag=DeathDrag.plan(f,camera), death=new DeathScene(hero,scene,undefined,drag);
    let last=dog.clone(), pulled=0, far=0, over=0;
    for(let i=1;i<=660 && !death.showReplay;i++){
      play(death,i);
      if(!death.procession)continue;
      mournHounds(1/60,f,drag.heading);
      assert.ok(dog.distanceTo(last)<=houndStats.speed/60+1e-6,"it never jumps");
      last.copy(dog);
      if(!drag.pulling)continue;
      pulled++;
      const gap=Math.hypot(dog.x-body.x,dog.z-body.z);
      if(pulled>45)far=Math.max(far,gap);
      if(gap<.55)over++;
    }
    assert.ok(death.showReplay && pulled>60);
    assert.ok(far<4.2,"it keeps up: "+far);
    assert.equal(over,0,"it walks over nobody");
    // It is behind them, and looks where they went.
    const {x:dx,z:dz}=drag.heading;
    assert.ok((dog.x-body.x)*dx+(dog.z-body.z)*dz<-.9);
    assert.ok(-Math.sin(Hound.yaw[f])*dx-Math.cos(Hound.yaw[f])*dz>.9);
    const left=dog.clone();
    for(let i=0;i<60;i++)mournHounds(1/60,f,drag.heading,true);
    assert.ok((dog.x-left.x)*dx+(dog.z-left.z)*dz>4);
    death.dispose();
  }
});

test("a grafted point rusts and crumbles overnight, and the old blade under it stays bright",t=>{
  const hero=new Figure(false,0);
  t.after(()=>hero.dispose());
  // Nothing to rust.
  hero.rustPoint(.5);
  hero.setSwordPoint(true);
  const blade=hero.bladeHeel.parent.children[0], point=hero.pointCaster.bones[0].node;
  const shot=new DawnReturn(hero,16.9,new PerspectiveCamera(),new Vector3(),()=>true);
  let previous=-1;
  for(const seconds of [0,1,3,5,5.85]){
    shot.elapsed=seconds;
    hero.rustPoint(shot.rusted);
    assert.ok(point.material.uniforms.graftRust.value>=Math.max(0,previous) && shot.rusted>=previous);
    previous=shot.rusted;
    assert.equal(point.visible,true);
  }
  assert.ok(previous>.9);
  assert.equal(blade.material.uniforms.graftRust.value,0);
  // The same shader, and the same light on both.
  assert.deepEqual(point.material.defines,blade.material.defines);
  assert.equal(point.material.uniforms.daylight,blade.material.uniforms.daylight);
  shot.elapsed=6.3;
  assert.equal(shot.walking,false);
  hero.rustPoint(shot.rusted);
  assert.equal(point.visible,false);
  // The next one to be grafted is new.
  hero.setSwordPoint(false);
  hero.setSwordPoint(true);
  assert.equal(point.visible,true);
  assert.equal(point.material,blade.material);
});

test("the amethyst has faded off the sword before the dawn walk, and a new one is whole",async t=>{
  const {Kit}=await server.ssrLoadModule("/src/view/kit.ts");
  const hero=new Figure(false,0), kit=new Kit(hero,{scene:new Scene()},"crimson",()=>{});
  t.after(()=>hero.dispose());
  const own=(...gifts)=>kit.sync({has:gift=>gifts.includes(gift)});
  // Nothing to fade.
  kit.fadeGem(.5);
  own("sanguine-amethyst");
  const stone=hero.root.getObjectByName("Sanguine amethyst"), gem=stone.parent, {amethystGone,amethystPulse}=stone.material.uniforms;
  assert.equal(amethystGone.value,0);
  const shot=new DawnReturn(hero,16.9,new PerspectiveCamera(),new Vector3(),()=>true);
  let previous=0;
  for(const seconds of [1,2,3,4,5]){
    shot.elapsed=seconds;
    kit.fadeGem(shot.rusted);
    assert.ok(amethystGone.value>previous && gem.visible);
    previous=amethystGone.value;
  }
  assert.ok(previous>.8 && amethystPulse.value<=.16);
  shot.elapsed=6.3;
  assert.equal(shot.walking,false);
  kit.fadeGem(shot.rusted);
  assert.equal(gem.visible,false);
  own();
  own("sanguine-amethyst");
  assert.ok(gem.visible && amethystGone.value===0);
});

test("the drag deposits blood into water and breaks the land strip at both banks",async()=>{
  const {BloodTrail}=await server.ssrLoadModule("/src/blood.ts");
  const water=[];
  const trail=new BloodTrail(p=>{
    if(p.x<1 || p.x>2)return false;
    water.push(p.x);
    return true;
  });
  try{
    trail.start(new Vector3());
    trail.extend(new Vector3(3,0,0));
    assert.ok(water.length>8);
    const {index,attributes,drawRange}=trail.geometry;
    const used=Array.from(index.array.slice(0,drawRange.count),i=>attributes.position.getX(i));
    assert.ok(used.some(x=>x<1) && used.some(x=>x>2));
    assert.ok(used.every(x=>x<1 || x>2));
    for(let i=0;i<used.length;i+=3)assert.ok(Math.abs(used[i+2]-used[i])<.1);
  }finally{trail.dispose();}
});

for(const from of [[0,-9,0],[2,1.5,.8],[-4,2,3]])test(`the bear takes a boot in its teeth and backs out of the picture with it, from ${from.slice(0,2)}`,t=>{
  const {hero,scene,f,player,camera,play}=deathSetup(t,1.6);
  r.raiseGrizzly(new Vector3(from[0],0,from[1]),from[2]);
  const drag=DeathDrag.plan(f,camera);
  assert.equal(drag?.leader.kind,"bear");
  const death=new DeathScene(hero,scene,undefined,drag), bear=r.Position.at(r.grizzly), was=bear.clone(), way=new Vector3();
  let held=0;
  try {
    for(let i=1;i<=600 && !death.showReplay;i++){
      was.copy(bear);
      play(death,i);
      if(drag.distance<1 || death.showReplay)continue;
      const teeth=r.jawPoint(), {Knocked}=r, ankle=falls.ankleAt(Knocked,f,falls.nearestAnkle(Knocked,f,teeth));
      assert.ok(ankle.distanceTo(teeth)<.12,`teeth ${teeth.toArray()} ankle ${ankle.toArray()}`);
      // It walks backwards, on all fours.
      way.subVectors(bear,was);
      const yaw=r.Facing.yaw[r.grizzly];
      assert.ok(way.x*Math.sin(yaw)+way.z*Math.cos(yaw)>=0);
      assert.ok(bear.y===0);
      held++;
    }
    assert.ok(death.showReplay && held>40 && player.length()>5,`${death.showReplay} ${held} ${player.length()}`);
    assert.ok(death.trail.samples>45);
  }finally{death.dispose();}
});

for(const species of ["chimera","centipede"])test(species+" can retrieve the player after the lethal blow",async t=>{
  const {hero,scene,f,player,camera,play}=deathSetup(t,.65);
  if(species==="chimera")r.raiseChimera(new Vector3(0,0,-4),Math.PI);
  else r.raiseCentipede(new Vector3(0,0,-3),0);
  const drag=DeathDrag.plan(f,camera);
  assert.ok(drag);
  assert.equal(drag.leader.kind,species==="chimera" ? "lion" : "crawler");
  const death=new DeathScene(hero,scene,undefined,drag);
  try {
    for(let i=1;i<=540 && !death.showReplay;i++)play(death,i);
    assert.ok(death.showReplay && player.length()>5);
    assert.ok(death.trail.samples>45);
  }finally{death.dispose();}
});

test("the sword lies still between two ticks too, however wildly the arm is dragged about",async t=>{
  const {bestiary}=await server.ssrLoadModule("/src/bestiary.ts");
  const {track,scene,hero,f,camera,play,beast}=deathSetup(t);
  beast(bestiary.findIndex(({species})=>species==="folk-crocodile"),1.7,-3.2);
  const drag=DeathDrag.plan(f,camera), death=new DeathScene(hero,scene,undefined,drag), blade=hero.bladeTip.parent;
  let lies,seen=0;
  try{
    for(let i=1;i<=700 && !death.showReplay;i++){
      play(death,i);
      if(!drag.pulling)continue;
      for(const between of [.25,.5,.75]){
        track.lay(hero,between);
        hero.root.updateMatrixWorld(true);
        const {elements}=blade.matrixWorld;
        lies??=[...elements];
        assert.ok(elements.every((x,k)=>Math.abs(x-lies[k])<1e-4),`${i} ${between}`);
        seen++;
      }
    }
    assert.ok(seen>300 && drag.distance>5);
  }finally{death.dispose();}
});

test("the Cyclops stoops for a boot, and backs away with it in his fist",async t=>{
  const {hero,scene,f,player,camera,play}=deathSetup(t);
  const {raiseCyclops,cyclopsRig,handAt}=await server.ssrLoadModule("/src/rules/cyclops.ts");
  raiseCyclops(new Vector3(-2,0,-4.5),.4);
  r.Cyclops.state.set(r.cyclops,"roam");
  const {nearestAnkle,ankleAt}=falls;
  const drag=DeathDrag.plan(f,camera);
  assert.equal(drag.leader.kind,"giant");
  const death=new DeathScene(hero,scene,undefined,drag), palm=new Vector3(), at=new Vector3(), feet=[new Vector3(),new Vector3()], was=[null,null];
  let held=0,took=0,slid=0;
  try {
    for(let i=1;i<=840 && !death.showReplay;i++){
      play(death,i);
      if(!drag.pulling)continue;
      took||=i/60;
      if(drag.distance<1)continue;
      held++;
      const arm=r.Cyclops.arm[r.cyclops], yaw=r.Facing.yaw[r.cyclops];
      handAt(arm,palm);
      assert.ok(palm.distanceTo(ankleAt(r.Knocked,f,nearestAnkle(r.Knocked,f,palm)))<.12,`${palm.toArray()}`);
      assert.ok(palm.y>.2 && palm.y<.9);
      // His hand is in front of him, and he looks at what he drags.
      assert.ok(at.copy(palm).sub(r.Position.at(r.cyclops)).dot({x:Math.sin(yaw),y:0,z:Math.cos(yaw)})>1.6);
      assert.ok(r.Knocked.points.p.y[f*r.Knocked.points.room+r.Knocked.pelvis[f]]<.6);
      // A foot that is down stays where it is.
      for(const n of [0,1]){
        const planted=r.Cyclops.feet.t[r.cyclops*2+n]>=1;
        cyclopsRig.parts.feet[n].getWorldPosition(feet[n]);
        if(planted && was[n])slid=Math.max(slid,feet[n].distanceTo(was[n]));
        was[n]=planted ? feet[n].clone() : null;
      }
    }
    assert.ok(took>0 && took<6,`${took}`);
    assert.ok(held>60 && slid<.05,`${held} ${slid}`);
    assert.ok(death.showReplay && player.length()>5);
    assert.ok(death.trail.samples>45);
  }finally{death.dispose();}
});

test("the restart clock moves forward to the very next sunrise, including after midnight",()=>{
  for(const start of [0,5.8,6.4,7.5,16.9,18.8,23.5]){
    let previous=start;
    assert.ok(Math.abs(returnHour(start,0)-start)<1e-8);
    for(let frame=1;frame<=900;frame++){
      const hour=returnHour(start,frame/60);
      assert.ok(hour>=previous-1e-8 && hour-previous<.5);
      previous=hour;
    }
    assert.equal(previous,start<6.4 ? 7.5 : 31.5);
  }
});

test("blood and ichor fade off the dropped sword and graft before the dawn walk",async t=>{
  const {FighterBlood}=await server.ssrLoadModule("/src/spatter.ts");
  const scene=new Scene(), hero=new Figure(false,0), blood=new FighterBlood(hero);
  scene.add(hero.root);
  hero.setSwordPoint(true);
  const blade=hero.bladeHeel.parent.children[0], clean=blade.material;
  const hit={point:new Vector3(40,1,0),edgeFraction:.43,edgeSide:1,speed:12};
  blood.hit(hit,true);
  blood.hit({...hit,edgeFraction:.93},true,"teal");
  const death=new DeathScene(hero,scene);
  t.after(()=>{death.dispose();blood.reset();hero.dispose();});
  const shot=new DawnReturn(hero,16.9,new PerspectiveCamera(),new Vector3(),()=>true);
  death.leaveBlade(scene);
  const {bladeBloodOpacity,bloodMarks}=blade.material.uniforms;
  assert.equal(hero.pointCaster.bones[0].node.material.uniforms.bladeBloodOpacity,bladeBloodOpacity);
  assert.equal(bladeBloodOpacity.value,1);
  for(const seconds of [1,3,5,6]){
    shot.elapsed=seconds;
    const previous=bladeBloodOpacity.value;
    blood.fadeBlade(shot.faded);
    assert.ok(bladeBloodOpacity.value<previous);
  }
  assert.equal(shot.walking,false);
  assert.equal(bladeBloodOpacity.value,0);
  assert.ok(bloodMarks.value[0].w>0 && bloodMarks.value[2].w<0);
  blood.reset();
  assert.equal(blade.material,clean);
  blood.hit(hit,false);
  assert.equal(blade.material.uniforms.bladeBloodOpacity.value,1);
});

test("the fighter walks back to the same fallen blade, grips it before lifting and keeps it in hand",()=>{
  const scene=new Scene(), hero=new Figure(false,0), camera=new PerspectiveCamera();
  scene.add(hero.root);
  camera.position.set(-1,11,8);
  const blade=hero.bladeTip.parent, hand=blade.parent;
  const death=new DeathScene(hero,scene);
  const lying=new Object3D();
  lying.position.set(2,.04,-3);
  lying.quaternion.setFromAxisAngle(new Vector3(0,0,1),-Math.PI/2);
  // Make the approach oblique. A world yaw passed as a local stride
  // angle makes the planted boots skate sideways on this path.
  lying.rotateOnWorldAxis(new Vector3(0,1,0),-.84);
  // The rules pose the blade in the grass, though it is still the hand's.
  hand.updateWorldMatrix(true,false);
  lying.updateMatrix();
  lying.matrix.premultiply(hand.matrixWorld.clone().invert()).decompose(blade.position,blade.quaternion,blade.scale);
  const tip=hero.bladeTip.getWorldPosition(new Vector3());
  const shot=new DawnReturn(hero,16.9,camera,new Vector3(),()=>true);
  death.leaveBlade(scene);
  assert.equal(hero.root.visible,false);
  assert.ok(hero.bladeTip.getWorldPosition(new Vector3()).distanceTo(tip)<1e-6);
  death.dispose();
  assert.equal(hero.root.visible,true);
  let gripped=false;
  const steps=[], boots=["foot-left","foot-right"].map(name=>hero.root.getObjectByName(name));
  const at=new Vector3(), support=new Vector3();
  for(let frame=0;!shot.finished && frame<900;frame++){
    shot.elapsed=frame/60;
    if(!shot.walking)continue;
    shot.poseHero(shot.elapsed,foot=>steps.push({foot,time:shot.elapsed}));
    if(steps.length){
      const {foot,time}=steps.at(-1);
      const age=shot.elapsed-time;
      if(age>=.12 && age<=.38){
        boots[foot].localToWorld(at.set(0,-.0786,-.06));
        if(age<.12+1/60)support.copy(at);
        assert.ok(Math.abs(at.y)<.001 && support.distanceTo(at)<.001,"boot drifted during support");
      }
    }
    if(!shot.lifting){
      assert.ok(blade.getWorldPosition(at).distanceTo(shot.grip)<1e-6);
      assert.ok(hero.bladeTip.getWorldPosition(at).distanceTo(tip)<1e-6);
      if(hero.palmAt(1,at).distanceTo(shot.grip)<.08)gripped=true;
    }
  }
  assert.ok(shot.finished && gripped && steps.length>=6);
  for(let i=1;i<steps.length;i++){
    assert.notEqual(steps[i].foot,steps[i-1].foot);
    const gap=steps[i].time-steps[i-1].time;
    assert.ok(gap>.48 && gap<.6);
  }
  assert.ok(hero.root.position.distanceTo(shot.stand)<1e-6);
  assert.equal(blade.parent,hand);
  assert.ok(blade.getWorldPosition(at).y>.7);
  shot.dispose();
  assert.equal(blade.parent,hand);
});

test("the dawn walk and sword pickup hold the gameplay lens, range and heading",()=>{
  const hero=new Figure(false,0);
  const base={height:12.5,back:8.4,aim:.5,lead:1.1};
  for(const zoom of [.74,1,1.28]){
    const camera=new PerspectiveCamera(46,1,.12,200), target=new Vector3(0,.5,-1.1);
    camera.position.set(0,12.5,8.4);
    camera.zoom=zoom;
    const shot=new DawnReturn(hero,16.9,camera,target,()=>true);
    const offset=shot.back.clone().multiplyScalar(base.back+base.lead).setY(base.height-base.aim);
    let entered=false;
    for(let i=0;!shot.finished && i<900;i++){
      shot.elapsed=i/60;
      shot.frame(camera,target,zoom,base);
      assert.ok(Math.abs(camera.zoom-zoom)<1e-6);
      assert.ok(Math.abs(camera.position.distanceTo(target)-offset.length())<1e-6);
      if(!shot.walking)continue;
      assert.ok(camera.position.clone().sub(target).distanceTo(offset)<1e-6);
      if(!entered){
        camera.updateMatrixWorld();
        const entry=shot.stand.clone().addScaledVector(shot.back,approachDistance).setY(2);
        assert.ok(entry.project(camera).y < -1, "fighter appeared inside the viewport");
        entered=true;
      }
    }
    assert.ok(entered && shot.finished);
    assert.ok(camera.position.distanceTo(shot.stand.clone().addScaledVector(shot.back,base.back).setY(base.height))<1e-6);
    shot.dispose();
  }
});

test("the overnight dissolve captures one frame and changes the landscape exactly once before dawn",()=>{
  const hero=new Figure(false,0), camera=new PerspectiveCamera();
  camera.position.set(0,12,8);
  for(const start of [16.9,19,22,1,5.8]){
    const shot=new DawnReturn(hero,start,camera,new Vector3(),()=>true);
    let captures=0, swaps=0, draws=0, disposed=0;
    const renderer={
      domElement:{width:900,height:600},autoClear:true,
      copyFramebufferToTexture(tex){
        captures++;
        tex.addEventListener("dispose",()=>disposed++);
      },
      render(){draws++;assert.equal(this.autoClear,false);},
    };
    for(let i=0;i<420;i++){
      shot.elapsed=i/60;
      shot.blendNight(renderer,current=>{
        swaps++;
        assert.equal(current,shot);
        assert.equal(shot.walking,false);
        if(start===16.9)assert.ok(shot.hour>22 && shot.hour<24);
      });
    }
    assert.equal(swaps,1);
    assert.equal(captures,1);
    assert.equal(disposed,1);
    assert.ok(draws>20 && renderer.autoClear);
    shot.dispose();
  }
});

test("the new dawn terrain keeps the full approach and reward site dry and free of trees",async()=>{
  const {PondLayout}=await server.ssrLoadModule("/src/pondField.ts");
  const {openingDistance}=await server.ssrLoadModule("/src/keeperVisit.ts");
  const {returnSite}=await server.ssrLoadModule("/src/worldSeed.ts");
  const hero=new Figure(false,0), camera=new PerspectiveCamera();
  for(let i=0;i<100;i++){
    hero.root.position.set(145*Math.sin(i*7),0,98*Math.cos(i*3));
    hero.root.rotation.y=i*.31;
    const shot=new DawnReturn(hero,16.9,camera,new Vector3(),()=>true);
    const site=returnSite(shot.landing);
    const layout=new PondLayout(Math.imul(i,0xa7b831d5),site);
    const lift=shot.stand.clone().addScaledVector(shot.back,-openingDistance);
    assert.ok(layout.dryClearing(lift,shot.back.clone().negate()));
    for(let step=0;step<=6;step+=.5){
      const p=shot.stand.clone().addScaledVector(shot.back,step);
      assert.ok(!layout.wet(p.x,p.z));
      assert.ok(site.blocks(p.x,p.z));
      layout.dryTree(p);
      assert.ok(!site.blocks(p.x,p.z) && !layout.wet(p.x,p.z));
    }
    shot.dispose();
  }
});
