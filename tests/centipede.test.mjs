import assert from "node:assert/strict";
import { after, before, test } from "node:test";
import clips from "../src/combat-foley.json" with {type:"json"};
import { TextureLoader, Texture, Vector3, Quaternion, Matrix4, Scene, PerspectiveCamera } from "three";
import { openRules } from "./rules.support.mjs";

let rules, rigs, skeletons, readRow, Centipede, blastBlow, SwordHitbox, recalled, outcome;
before(async()=>{
  rules=await openRules();
  rigs=await rules.load("/src/centipedeRig.ts");
  skeletons=await rules.load("/src/skeleton.ts");
  ({readRow}=await rules.load("/src/rules/columns.ts"));
  ({Centipede}=await rules.load("/src/centipede.ts"));
  ({blastBlow}=await rules.load("/src/cinderBombs.ts"));
  ({SwordHitbox}=await rules.load("/src/swordHitbox.ts"));
});
after(()=>rules?.close());

// The pack by the names that the tests know it by. Everything is read from the
// columns, and the parts are the joints of the rules or the meshes of a screen.
function pack(screen) {
  const {crawlers,rings,centipede,Pack,Crawler,Ring,Health,Lunging,Position,Facing,CentipedeEntrance}=rules, rig=rules.centipedeRig;
  const nodes=screen ? screen.nodes : rig.bones.joints, parts=rigs.centipedeParts(nodes), point=()=>new Vector3();
  // One object for each, however often it is asked for.
  const once=(first,make)=>{
    const made=new Map();
    return e=>made.get(e) ?? made.set(e,make(e,e-first)).get(e);
  };
  const ring=once(rings.first,(e,i)=>{
    const {shell,arms}=parts.rings[i];
    const both=arms.map(([upper,forearm,hand],arm)=>({side:rigs.sideOf(arm),upper,forearm,hand,
      get planted(){return Ring.arms.planted[rigs.armOf(e,arm)]===1;}}));
    return {e,shell,
      get arms(){return both.filter((_,arm)=>Ring.arms.present[rigs.armOf(e,arm)]);},
      get pos(){return Position.at(e);},
      get yaw(){return Facing.yaw[e];},
      get pace(){return Ring.pace[e];}};
  });
  const head=once(0,i=>{
    const {pincers,...rest}=parts.heads[i], e=crawlers.first+i;
    return {...rest,pincers,...screen?.faces[i],original:!i,
      get mouth(){return Crawler.mouth.at(e);},
      // From the pose alone, which is there before the world matrices are.
      get tips(){return pincers.map((p,k)=>{p.updateMatrix();return rigs.pincerPoint(p.matrix,k,point());});}};
  });
  const tail=once(0,i=>{
    const {barbs}=parts.tails[i];
    return {barbs,
      get tips(){return barbs.map(b=>{b.updateMatrix();return rigs.hookPoint(b.matrix,point());});},
      get tip(){const [a,b]=this.tips;return a.lerp(b,.5);}};
  });
  const lunge=once(crawlers.first,e=>({
    get kind(){return Lunging.kind.of(e);},
    get windup(){return Lunging.windup[e];},
    get age(){return Lunging.age[e];},
  }));
  const body=once(crawlers.first,(e,index)=>({e,index,head:head(index),
    get tail(){return tail(Crawler.tail[e]);},
    get segments(){return rigs.ringsOf(e).map(ring);},
    get length(){return rigs.ringsOf(e).length;},
    get front(){return this.segments[0];},
    get back(){return this.segments.at(-1);},
    get hp(){return Health.has(e) ? Health.left[e] : 0;},
    get scale(){return Crawler.scale[e];},
    get speed(){return Crawler.speed[e];},
    get attack(){return Lunging.has(e) ? lunge(e) : undefined;},
    get hull(){return rules.hullOf(e);},
    // Everything on it that can be struck.
    get surface(){return rules.partsOf(e).map(({joint})=>nodes[joint.index]);},
    choose(prey,canCharge=true){return rules.suitableLunge(e,prey,canCharge);},
  }));
  const original=crawlers.first;
  return {screen,rig,nodes,
    get bodies(){return Array.from({length:crawlers.size},(_,i)=>original+i).filter(e=>Crawler.has(e)).map(body);},
    get hp(){return rules.centipedeHealth();},
    get dead(){return rules.centipedeFallen();},
    get burstPending(){return !Health.has(original) && Crawler.defeat[original]<clips.centipedeDeath[1];},
    get hunter(){return body(Pack.hunter[centipede]);},
    get time(){return Pack.time[centipede];},
    get entrance(){return CentipedeEntrance.has(centipede) ? {stare:CentipedeEntrance.stare[centipede]} : undefined;},
    begin:(body,kind,prey)=>rules.beginLunge(body.e,kind,prey),
  };
}

// The boss of the rules, alone with a fighter on open ground.
function spawn(t,cues=[],fx={}) {
  t.mock.method(TextureLoader.prototype,"load",()=>new Texture());
  t.mock.method(rules.wood,"slide",()=>{});
  new rules.Game().enter();
  rules.setInputs([rules.idle()]);
  rules.layRun({seed:1,players:1,fixture:"centipede"});
  rules.dismissCentipede();
  const heard={sound:cue=>cues.push(cue),...fx};
  const names={centipedeSound:"sound",centipedeDirt:"dirt",centipedeCrawl:"crawl",centipedeStep:"clack",
    centipedeSpill:"ichor",centipedeSevered:"severed",centipedeStruck:"struck"};
  rules.listen((name,args)=>{
    if(name==="centipedeStruck")outcome=args[2];
    heard[names[name]]?.(...args);
  });
  t.after(()=>rules.listen(undefined));
  recalled=false;
  rules.raiseCentipede(new Vector3(),0);
  return pack();
}
// The one on a screen, with its hairs, eyes and wounds. As in the game, it
// takes each pose from the rules, and hears from them what a blow has done.
function dressed(t,cues,fx) {
  spawn(t,cues,{...fx,severed:(...arm)=>screen.drop(...arm),struck:(_,wound)=>screen.mark(wound)});
  const screen=new Centipede(), boss=pack(screen);
  t.after(()=>screen.dispose());
  show(boss,0);
  return boss;
}
function show({rig:{bones},screen},dt,watch) {
  screen.show(skeletons.readPose(bones,new Float64Array(bones.joints.length*skeletons.poseSize)));
  screen.dress(dt,watch);
}
// Past its entrance.
function awake(boss) {
  rules.CentipedeEntrance.remove(rules.centipede);
  return boss;
}
const inCombat=(t,cues,fx)=>awake(spawn(t,cues,fx));

// A tick puts the skeleton back first. Then come the blows, then the boss.
function recall() {
  if(!recalled)rules.recallCentipede();
  recalled=true;
}
// What it strikes a fighter with in this tick. It leaves them alone unless `active`.
function tick(boss,dt,player,active) {
  recall();
  const f=rules.fighterAt(0);
  rules.Position.at(f).copy(player);
  if(active)rules.Downed.remove(f); else rules.Downed.ensure(f);
  const hit=caught(()=>rules.stepCentipede(dt));
  recalled=false;
  if(boss.screen)show(boss,dt,player);
  return hit;
}
function caught(act) {
  rules.clearHits();
  act();
  const [hit]=readRow(rules.HeroHits,0);
  rules.clearHits();
  return hit;
}
function strike(boss,{who,joint},damage,blow,a,b,swing,source="sword") {
  recall();
  outcome=undefined;
  rules.clearHits();
  rules.strike(who,rules.fighterAt(0),damage,blow,{source,strike:swing,joint,patch:[a,b]});
  rules.woundCentipede();
  rules.clearHits();
  if(boss.screen)show(boss,0);
  return outcome;
}
// A blow to the right side of a ring.
function flank({e,shell}) {
  const point=shell.position.clone().add(new Vector3(.49,0,0));
  return {hit:{who:e,joint:rules.centipedeRig.ring(e).shell.index},...blastBlow(point.clone().add(new Vector3(1,0,0)),point)};
}
// Undefined if this swing has struck the crawler already, which the blade would
// have passed over.
function cut(boss,body,index,swing,amount=1,source="sword") {
  const {lastSwing}=rules.Crawler;
  if(lastSwing[body.e]===swing)return;
  lastSwing[body.e]=swing;
  const {hit,blow,patch}=flank(body.segments[index]);
  return strike(boss,hit,amount,blow,patch,patch,swing,source);
}
// A lunge that is already under way, and whether it catches somebody.
const lunge=({e},attack)=>rules.Lunging.add(e,attack);
function contact(player) {
  const f=rules.fighterAt(0);
  rules.Position.at(f).copy(player);
  return caught(()=>rules.landLunges(f,0));
}

test("two distinct sweeps through the same ring take both arms but split at the midpoint",t=>{
  const cues=[],boss=spawn(t,cues),first=boss.bodies[0], oldTail=first.tail;
  const segment=first.segments[4],pos=segment.shell.position;
  const sweep=new SwordHitbox();
  const at=x=>new Matrix4().makeTranslation(pos.x+x,pos.y-.85,pos.z);
  sweep.sweep(at(-.31),at(.31),false,0);
  // The rings that this stroke meets, and whichever crawler it struck before
  // is left out.
  const met=(stroke,within=()=>true)=>rules.cutCentipede(sweep,stroke,within);
  assert.deepEqual(met(2,()=>false),[]);
  const hits=met(2);
  assert.equal(hits.length,1);
  assert.equal(hits[0].who,segment.e);
  const {blow,patch}=blastBlow(pos,hits[0].point);
  assert.deepEqual(strike(boss,hits[0],1,blow,patch,patch,2),{severed:true,split:false,killed:false,bodies:1,over:false});
  assert.deepEqual(cues,["squeal"]);
  assert.equal(boss.hp,rules.centipedeMaximum()-1);
  assert.equal(first.length,32);
  assert.equal(rules.centipedeMaximum(),36);
  assert.equal(segment.arms.length,1);
  assert.equal(met(2).length,0);
  const again=met(3);
  assert.equal(again[0].who,segment.e);
  assert.ok(strike(boss,again[0],1,blow,patch,patch,3).split);
  assert.deepEqual(cues,["squeal","squeal","split"]);
  assert.equal(boss.hp,rules.centipedeMaximum()-2);
  assert.equal(segment.arms.length,0);
  assert.deepEqual(boss.bodies.map(b=>b.length),[16,16]);
  assert.equal(boss.bodies[1].tail,oldTail);
  assert.notEqual(first.tail,oldTail);
  assert.equal(met(3).length,0);
  assert.ok(met(4).length>0);
});

test("an arm struck directly falls free, leaves the hit volume and sinks independently",t=>{
  const boss=dressed(t),body=boss.bodies[0],ring=body.segments[7], arm=ring.arms[1];
  const size=ring.shell.scale.x;
  const point=arm.hand.position.clone();
  const {blow,patch}=blastBlow(point.clone().add(new Vector3(1,0,0)),point);
  const result=strike(boss,{who:ring.e,joint:boss.nodes.indexOf(arm.hand)},2.5,blow,patch,patch,10);
  assert.ok(result.severed && !result.split);
  assert.equal(ring.arms[0].side,1);
  for(const part of [arm.hand,arm.forearm,arm.upper])assert.ok(!body.surface.includes(part));
  const hero=new Vector3(5,0,5);
  for(let i=0;i<15;i++)tick(boss,1/60,hero,true);
  assert.ok(arm.hand.visible && arm.hand.position.distanceTo(point)>.6);
  assert.equal(arm.upper.scale.x,size);
  assert.equal(arm.forearm.scale.x,size);
  assert.equal(arm.hand.scale.x,.5*size);
  for(let i=0;i<180;i++)tick(boss,1/60,hero,true);
  assert.ok(!arm.hand.visible && !arm.forearm.visible && !arm.upper.visible);
  assert.ok(ring.arms[0].hand.visible);
});

test("a slam counts as two cuts and a double jump follows the struck half after division",t=>{
  const boss=spawn(t), original=boss.bodies[0];
  const hit=cut(boss,original,0,1,2,"slam");
  assert.ok(hit.split && !hit.killed);
  assert.equal(boss.hp,rules.centipedeMaximum()-2);
  assert.equal(original.front.arms.length,0);
  assert.equal(rules.Crawler.legLosses[original.e],0);
  const child=boss.bodies[1], ring=child.back;
  const before=boss.hp;
  assert.ok(cut(boss,child,15,2,3,"slam").split);
  const tail=boss.bodies[2];
  assert.equal(tail.back,ring);
  assert.equal(rules.Crawler.legLosses[child.e],0);
  assert.equal(rules.Crawler.legLosses[tail.e],1);
  assert.equal(boss.hp,before-3);
  for(const half of [child,tail])assert.equal(cut(boss,half,0,2,3,"slam"),undefined);
  assert.equal(boss.hp,before-3);
  // One more hit divides this crawler, leaving two hits for the child.
  assert.ok(cut(boss,tail,7,3,3,"slam").killed);
  assert.equal(boss.bodies[3].hp,0);
  assert.equal(tail.hp,2);
  assert.equal(boss.hp,before-6);
});

test("the amethyst returns one heal from each split, even when one slam makes two",async t=>{
  const {BloodSpill}=await rules.load("/src/blood.ts");
  const scene=new Scene(), spills=[];
  // The screen shows the blood coming back. The rules do the healing.
  let shown=0;
  const receiver={torso:new Scene(),alive:()=>true,absorb:points=>{shown+=points;}};
  const boss=spawn(t,[],{ichor(event,at,yaw,recall){
    const spill=new BloodSpill(scene);
    spills.push(spill);
    spill.ichor(event,at,yaw);
    if(recall)spill.recall(receiver);
  }});
  t.after(()=>spills.forEach(spill=>spill.dispose()));
  const hero=rules.fighterAt(0), wounded=50, vitality=()=>rules.healthOf(hero)-wounded;
  rules.grant(hero,"sanguine-amethyst");
  rules.Health.left[hero]=wounded;
  const body=boss.bodies[0];
  cut(boss,body,0,1);
  assert.equal(spills.length,0);
  cut(boss,body,0,2,3,"slam");
  assert.equal(boss.bodies.length,3);
  assert.equal(spills.length,2);
  assert.equal(cut(boss,body,0,2,3,"slam"),undefined);
  for(let frame=0;frame<90;frame++){
    for(const spill of spills)spill.update(1/60);
    rules.setTime(frame+1);
    rules.stepRefill(hero,1/60);
    if(frame<36)assert.deepEqual([shown,vitality()],[0,0]);
  }
  assert.equal(shown,6);
  assert.equal(vitality(),6);
});

test("any two lost arms split one crawler, with independent counts and a spill at the seam",t=>{
  const spills=[];
  const boss=spawn(t,[],{ichor:(event,p)=>spills.push([event,p.clone()])}),b=boss.bodies[0];
  const seam=b.segments[15].shell.position.clone().lerp(b.segments[16].shell.position,.5);
  assert.ok(cut(boss,b,0,0,2,"blast").severed);
  assert.equal(cut(boss,b,31,0),undefined);
  assert.ok(cut(boss,b,31,1).split);
  assert.deepEqual(spills,[["split",seam]]);
  const child=boss.bodies[1];
  assert.equal(child.back.arms.length,1);
  assert.equal(b.front.arms.length,1);
  assert.ok(!cut(boss,b,0,2).split);
  assert.ok(!cut(boss,child,15,2).split);
  assert.ok(cut(boss,child,3,3).split);
  assert.deepEqual(boss.bodies.map(b=>b.length),[16,8,8]);
  assert.ok(cut(boss,b,0,4).split);
  assert.deepEqual(boss.bodies.map(b=>b.length),[8,8,8,8]);
  assert.equal(b.segments[1].arms.length,1);
});

test("seven divisions yield at most eight moving bodies with separate ends and conserved health",t=>{
  const boss=dressed(t), player=new Vector3(-5,0,3);
  const initial=new Set(boss.bodies[0].segments), headSize=boss.bodies[0].head.skull.scale.x;
  const count=boss.screen.bones.length;
  for(let i=0;i<7;i++){
    const longest=boss.bodies.reduce((a,b)=>a.length>=b.length?a:b);
    const prior=boss.hp;
    assert.ok(cut(boss,longest,longest.length/2,2*i).severed);
    assert.ok(cut(boss,longest,longest.length/2,2*i+1).split);
    assert.equal(boss.bodies.length,i+2);
    assert.equal(boss.hp,prior-2);
  }
  const all=boss.bodies.flatMap(b=>b.segments);
  assert.equal(new Set(all).size,initial.size);
  assert.equal(boss.screen.setae.mesh.count,initial.size);
  assert.equal(boss.screen.sideburns.mesh.count,8);
  assert.ok(all.every(r=>initial.has(r)));
  assert.equal(new Set(boss.bodies.map(b=>b.head)).size,8);
  assert.equal(new Set(boss.bodies.map(b=>b.tail)).size,8);
  assert.equal(boss.screen.bones.length,count);
  assert.deepEqual(boss.bodies.map(b=>b.hp),[8,2,2,2,2,2,2,2]);
  for(const {node} of boss.screen.bones) {
    if(node.name==="centipede-stump" && !node.visible)continue;
    assert.ok(node.visible);
    assert.ok(node.scale.x>0);
    assert.ok(Number.isFinite(node.geometry.boundingSphere.radius));
  }
  const positions=boss.bodies.map(b=>b.front.pos.clone());
  for(let i=0;i<180;i++)tick(boss,1/60,player,true);
  for(const [i,b] of boss.bodies.entries()) {
    assert.ok(b.front.pos.distanceTo(positions[i])>.65);
    assert.ok(b.scale<.85);
    assert.equal(b.length,4);
    assert.ok(i ? b.head.skull.scale.x<headSize : b.head.skull.scale.x===headSize);
    assert.ok(b.head.skull.scale.x>.8 && b.tail.barbs.every(h=>h.scale.x>.65));
    assert.ok(b.head.skull.position.distanceTo(b.tail.tip)>1);
  }
  for(const {node} of boss.screen.bones)assert.ok(node.matrixWorld.elements.every(Number.isFinite));
  for(const b of boss.bodies.slice(1)){
    assert.ok(!cut(boss,b,1,22,2,"blast").killed);
    assert.ok(cut(boss,b,2,23,.25).killed);
  }
  assert.equal(boss.hp,8);
  assert.ok(!boss.dead);
  for(let i=0;i<8;i++)assert.equal(cut(boss,boss.bodies[0],0,24+i,5).killed,i===7);
  assert.equal(boss.bodies.length,8);
  assert.equal(boss.hp,0);
  assert.ok(boss.dead);
  for(let i=0;i<195;i++)tick(boss,1/60,player,false);
  assert.ok(boss.screen.bones.every(({node})=>!node.visible));
  assert.equal(boss.screen.setae.mesh.count,0);
  assert.equal(boss.screen.sideburns.mesh.count,0);
});

for(const fps of [24,60])test("the Elder creeps up, stares, flexes and clicks its pincers before combat at "+fps+" fps",t=>{
  const clicks=[],player=new Vector3(0,0,rules.centipedeEntryDistance);
  let steps=0;
  const boss=spawn(t,[],{clack:()=>steps++,sound:(cue,point)=>{
    if(cue==="clack"){
      assert.ok(point.equals(body.head.mouth));
      assert.ok(body.head.tips[0].distanceTo(body.head.tips[1])<.04);
      clicks.push(boss.time);
    }
  }});
  const body=boss.bodies[0],ring=body.segments[3];
  const shells=[],hands=[];
  let peak=0,stop,stoppedAt,stepCount,spread=0,lastStare;
  for(let frame=0;frame<fps*7;frame++) {
    assert.equal(tick(boss,1/fps,player,true),undefined);
    if(body.attack)break;
    peak=Math.max(peak,body.speed);
    if(stop)assert.ok(body.front.pos.distanceTo(player)>12.4);
    if(!boss.entrance?.stare)continue;
    lastStare=boss.time;
    if(!stop) {
      stop=body.front.pos.clone();
      stoppedAt=boss.time;
      stepCount=steps;
      assert.ok(stop.distanceTo(player)>12.4 && stop.distanceTo(player)<=12.5);
      player.x+=3.25;
    }
    assert.ok(body.front.pos.equals(stop));
    assert.equal(steps,stepCount);
    spread=Math.max(spread,body.head.tips[0].distanceTo(body.head.tips[1]));
    shells.push(ring.shell.position.x);
    hands.push(ring.arms[0].hand.position.y);
    if(boss.entrance.stare>1 && boss.entrance.stare<1.7)assert.ok(body.head.skull.rotation.y>.2);
  }
  assert.ok(stop.z>7 && peak>2.7 && peak<3.5 && stepCount>0);
  assert.ok(Math.max(...shells)-Math.min(...shells)>.25);
  assert.ok(Math.max(...hands)-Math.min(...hands)>.14);
  assert.ok(spread>.65);
  assert.equal(clicks.length,3);
  assert.ok(clicks[2]-clicks[1]>2*(clicks[1]-clicks[0]));
  assert.ok(lastStare-stoppedAt>=2 && lastStare-stoppedAt<2.3);
  assert.ok(boss.time-lastStare>.8);
  assert.ok(Math.abs(boss.time-stoppedAt-3)<1/fps);
  assert.equal(body.attack?.kind,"charge");
});

for(const fps of [24,60])test("the first charge leaves room to sidestep after launch at "+fps+" fps",t=>{
  for(const dodge of [false,true]){
    const boss=spawn(t),body=boss.bodies[0],player=new Vector3(0,0,rules.centipedeEntryDistance);
    let launch,impact;
    for(let i=0;i<fps*9;i++){
      if(dodge && launch!==undefined && boss.time>launch+.3)player.x+=6/fps;
      if(tick(boss,1/fps,player,true))impact=boss.time;
      const a=body.attack;
      if(a?.kind==="charge" && a.age>=a.windup)launch??=boss.time-(a.age-a.windup);
    }
    assert.ok(launch>7 && launch<7.25);
    if(dodge)assert.equal(impact,undefined);
    else assert.ok(impact-launch>1 && impact-launch<1.2);
  }
});

for(const fps of [24,60])test("a charge can follow a walk but commits before a running sidestep at "+fps+" fps",t=>{
  for(const speed of [2.5,-6]){
    const boss=inCombat(t),body=boss.bodies[0],player=new Vector3(0,0,10);
    boss.begin(body,"charge",player);
    let hits=0,locked;
    for(let i=0;i<3*fps;i++){
      const elapsed=body.attack.age-body.attack.windup;
      player.x=speed*Math.max(0,elapsed);
      if(tick(boss,1/fps,player,true))hits++;
      if(elapsed>=1.15){
        locked??=body.front.yaw;
        assert.equal(body.front.yaw,locked);
      }
    }
    assert.ok(locked*Math.sign(speed)>.08 && Math.abs(locked)<.36);
    assert.equal(hits,speed===2.5 ? 1 : 0);
  }
});

test("a stopped charge only hits within reach of the mouth",t=>{
  const boss=inCombat(t),body=boss.bodies[0],mouth=body.head.mouth;
  boss.begin(body,"charge",mouth);
  rules.Lunging.age[body.e]=body.attack.windup+1.65;
  rules.Crawling.mouth.at(body.e).copy(mouth);
  assert.equal(contact(mouth.clone().add(new Vector3(8,0,0))),undefined);
  assert.ok(contact(mouth));
});

test("a hit interrupts the stare and a split never restarts it",t=>{
  const sounds=[],boss=spawn(t,sounds),body=boss.bodies[0],player=new Vector3(0,0,3);
  for(let i=0;i<12;i++)tick(boss,1/30,player,true);
  assert.ok(boss.entrance.stare>0 && !body.attack);
  cut(boss,body,0,1);
  assert.equal(boss.entrance,undefined);
  assert.ok(cut(boss,body,1,2).split);
  for(let i=0;i<6*30;i++)tick(boss,1/30,player,true);
  assert.equal(boss.hunter.index,1);
  assert.ok(!sounds.includes("clack"));
});

for(const fps of [24,60])test("turns, reversals and flank lashes leave the spine uncrossed at "+fps+" fps",t=>{
  const boss=inCombat(t),b=boss.bodies[0],rib=b.back;
  const player=rib.pos.clone().addScaledVector(new Vector3(Math.cos(rib.yaw),0,-Math.sin(rib.yaw)),2.65);
  rules.Crawler.cooldown[b.e]=0;
  const gap=(p,q)=>Math.hypot(p.x-q.x,p.z-q.z)/b.scale;
  for(let frame=0;frame<fps*12;frame++){
    const time=frame/fps;
    if(time>7)player.set(5*Math.sin(time*2),0,5*Math.cos(time*2));
    else if(time>3)player.set(0,0,-23);
    tick(boss,1/fps,player,true);
    if(!frame)assert.equal(b.attack?.kind,"lash");
    for(const [i,ring] of b.segments.entries()){
      if(i)assert.ok(gap(ring.pos,b.head.skull.position)>1.25);
      for(let j=0;j<i-1;j++)assert.ok(gap(ring.pos,b.segments[j].pos)>1.75);
      if(i<b.length-1)for(const tip of b.tail.tips)assert.ok(gap(ring.pos,tip)>.82);
    }
  }
});

test("the Elder drags its abdomen and low chin past planted hands and stirs dirt only in motion",async t=>{
  const {groundY}=await rules.load("/src/world.ts");
  let palms=0,scrapes=0;
  const boss=inCombat(t,[],{crawl:(p,d,pace,size,hand)=>{
    assert.ok(d.length()<=1.001 && pace>0);
    if(hand)palms++; else scrapes++;
  }});
  const b=boss.bodies[0],player=new Vector3(0,0,40);
  for(let i=0;i<30;i++)tick(boss,1/60,player,false);
  assert.equal(palms+scrapes,0);
  const arm=b.front.arms[0],palm=arm.hand.position,prior=palm.clone();
  let plants=0;
  for(let i=0;i<90;i++){
    tick(boss,1/60,player,true);
    const size=b.front.shell.scale.x;
    assert.ok(arm.hand.scale.equals(new Vector3().setScalar(.5*size)));
    assert.ok(new Vector3(0,0,1).applyMatrix4(arm.forearm.matrixWorld).distanceTo(palm)<1e-6);
    if(arm.planted)assert.ok(Math.abs(palm.y-groundY-.034*size)<1e-6);
    if(palm.distanceTo(prior)<.001 && b.speed>8)plants++;
    prior.copy(palm);
    for(const ring of b.segments)assert.ok((ring.shell.position.y-groundY)/b.scale<.47);
    const chin=new Vector3(0,-.183,.25).applyMatrix4(b.head.jaw.matrixWorld);
    assert.ok(chin.y>groundY && chin.y<groundY+.15*b.scale);
  }
  assert.ok(Math.abs(b.speed-12.78)<.01 && plants>20 && palms>40 && scrapes>40);
});

test("the two terminal legs spread low, lift together and stab with the actual hooks",t=>{
  const boss=inCombat(t),b=boss.bodies[0],{barbs}=b.tail;
  assert.equal(new Set(barbs).size,2);
  const spread=()=>{const [left,right]=b.tail.tips;return left.distanceTo(right)/b.scale;};
  assert.ok(spread()>1.6 && b.tail.tips.every(p=>p.y<b.back.shell.position.y));
  const player=b.back.pos.clone().addScaledVector(new Vector3(Math.sin(b.back.yaw),0,Math.cos(b.back.yaw)),-3);
  rules.Crawler.cooldown[b.e]=0;
  for(let i=0;i<56;i++)tick(boss,1/60,player,true);
  assert.ok(spread()>2 && b.tail.tips.every(p=>p.y>b.back.shell.position.y));
  const hits=[];
  for(let i=0;i<16;i++){
    const hit=tick(boss,1/60,player,true);
    if(hit)hits.push(barbs.some(barb=>barb.position.equals(hit.from)));
  }
  assert.ok(spread()<.55);
  assert.deepEqual(hits,[true]);
});

test("a swarm shares a bounded clatter of real, grounded hand contacts",t=>{
  const plants=[],heard=[];
  let time=0;
  const boss=spawn(t,[],{
    crawl:(p,d,pace,size,hand)=>{if(hand)plants.push(p.clone());},
    clack:(p,pace,size)=>{
      assert.ok(plants.some(q=>q.equals(p)) && p.y<.1 && pace>.35 && size>0);
      heard.push(time);
    },
  });
  const player=new Vector3(0,0,32);
  for(let i=0;i<7;i++){
    const b=boss.bodies.reduce((a,b)=>a.length>b.length?a:b);
    cut(boss,b,b.length/2,2*i);
    cut(boss,b,b.length/2,2*i+1);
  }
  for(let i=0;i<240;i++){
    time=i/120;
    plants.length=0;
    tick(boss,1/120,player,i<180);
  }
  assert.ok(heard.length>10 && heard.at(-1)<1.5);
  for(let i=1;i<heard.length;i++)assert.ok(heard[i]-heard[i-1]>.03);
});

for(const kind of ["pincers","sting"])test(kind+" attack chooses the nearby end, telegraphs, hits once and can be sidestepped",t=>{
  const cues=[], boss=inCombat(t,cues), body=boss.bodies[0];
  rules.Crawler.cooldown[body.e]=0;
  const player=kind==="pincers" ? new Vector3(0,0,3.6) :
    body.back.pos.clone().add(new Vector3(-Math.sin(body.back.yaw),0,-Math.cos(body.back.yaw)).multiplyScalar(2.7));
  const run=(actor,dodge)=>{
    const points=[];
    for(let i=0;i<108;i++) {
      if(dodge && i>=41 && i<70)player.x+=.125;
      const hit=tick(actor,1/60,player,true);
      if(hit)points.push(hit);
      if(!i)assert.equal(actor.bodies[0].attack?.kind,kind);
    }
    return points;
  };
  const hits=run(boss,false);
  assert.equal(cues[0],"hiss");
  assert.equal(cues[1],kind);
  assert.equal(hits.length,1);
  assert.equal(!!hits[0].weight.launch,kind==="sting");
  const other=inCombat(t);
  rules.Crawler.cooldown[other.bodies[0].e]=0;
  assert.equal(run(other,true).length,0);
});

for(const fps of [24,60])test("the original can bite every 2.25 seconds at "+fps+" fps",t=>{
  const boss=inCombat(t),body=boss.bodies[0],player=new Vector3(0,0,3.6);
  rules.Crawler.cooldown[body.e]=0;
  const starts=[];
  // A stationary target should stay in reach across successive recoveries.
  let hits=0;
  for(let i=0;i<fps*15;i++){
    if(tick(boss,1/fps,player,true))hits++;
    if(body.attack?.kind==="pincers" && body.attack.age===1/fps)starts.push(i);
  }
  assert.deepEqual(starts,Array.from({length:7},(_,i)=>i*fps*2.25));
  assert.equal(hits,7);
});

test("children can repeat a bite before the normal wait for a charge or tail strike ends",t=>{
  const boss=spawn(t),parent=boss.bodies[0];
  cut(boss,parent,0,1);
  cut(boss,parent,0,2);
  const child=boss.bodies[1];
  const ahead=distance=>new Vector3(Math.sin(child.front.yaw)*distance,0,
    Math.cos(child.front.yaw)*distance).add(child.front.pos);
  const player=ahead(3);
  for(let i=0;i<120;i++)tick(boss,1/60,player,false);
  boss.begin(child,"pincers",player);
  // Observe the available moves before the AI can select one.
  rules.Pack.nextAttack[rules.centipede]=Infinity;
  for(let i=0;i<134;i++)tick(boss,1/60,player,true);
  assert.equal(child.attack,undefined);
  assert.equal(child.choose(ahead(3)),undefined);
  tick(boss,1/60,player,true);
  assert.equal(child.choose(ahead(3)),"pincers");
  assert.equal(child.choose(child.tail.tip),undefined);
  assert.equal(child.choose(ahead(9)),undefined);
  for(let i=0;i<46;i++)tick(boss,1/60,player,true);
  assert.equal(child.choose(child.tail.tip),"sting");
  assert.equal(child.choose(ahead(9)),"charge");
});

test("bite and charge reach the wider boundary on the original and every child size",t=>{
  const boss=spawn(t),parent=boss.bodies[0];
  for(let i=0;i<6;i++)cut(boss,parent,0,i);
  for(let i=0;i<90;i++)tick(boss,1/60,new Vector3(),false);
  for(const body of boss.bodies){
    const mouth=body.head.mouth.set(0,.5,1), ends=mouth.clone().add(new Vector3(0,0,.3));
    for(const [i,tip] of body.head.tips.entries()){
      body.head.pincers[i].position.add(ends).sub(tip);
      body.head.pincers[i].updateMatrixWorld();
    }
    rules.Crawling.mouth.at(body.e).set(0,.5,-1);
    for(const [kind,base] of [["charge",.83],["pincers",.69]]){
      const width=(base*body.scale+.24)*1.5;
      const z=kind==="charge"?0:1.15;
      for(const side of [-1,1]){
        lunge(body,{kind,windup:1,age:1.2,spent:false});
        const player=new Vector3(side*(width+.001),0,z);
        assert.equal(contact(player),undefined);
        player.x=side*(width-.001);
        assert.equal(contact(player.clone().setY(3)),undefined);
        assert.ok(contact(player));
        assert.equal(contact(player),undefined);
      }
    }
  }
});

for(const fps of [24,60])test("the Elder preserves charge timing and travel distance through a turn at "+fps+" fps",t=>{
  for(const dodge of [false,true]){
    const sounds=[],dust=[];
    let plumes=0,pulses=0,hits=0,peak=0,peakTime,halfSecondSpeed;
    const boss=awake(dressed(t,sounds,{dirt:(_,kind)=>dust.push(kind),crawl:(_,__,speed,size)=>{
      if(size>1.6 && speed>15)plumes++;
    }}));
    const b=boss.bodies[0],player=new Vector3(0,0,10);
    rules.Crawler.cooldown[b.e]=0;
    for(let i=0;i<fps*3;i++){
      tick(boss,1/fps,player,true);
      assert.equal(b.attack,undefined);
    }
    assert.deepEqual(sounds,[]);
    const start=b.front.pos.clone(),brace=start.clone(),last=start.clone();
    let travel=0;
    for(let i=0;i<fps*3;i++){
      if(dodge && i>fps*.97)player.x+=8/fps;
      const hit=tick(boss,1/fps,player,true);
      if(!i)assert.equal(b.attack.kind,"charge");
      if(i===fps)assert.ok(b.front.pos.z<start.z-.6);
      boss.screen.emitHeat({pulseAt:p=>{assert.ok(p.distanceTo(b.head.mouth)<1e-6);pulses++}});
      const elapsed=b.attack.age-b.attack.windup;
      if(elapsed>=0)travel+=last.distanceTo(b.front.pos);
      last.copy(b.front.pos);
      if(elapsed>=.5)halfSecondSpeed??=b.front.pace;
      if(b.front.pace>peak){
        peak=b.front.pace;
        peakTime=elapsed-.5/fps;
      }
      if(b.front.pos.z<brace.z)brace.copy(b.front.pos);
      if(hit){
        assert.ok(hit.weight.launch && hit.direction.y>.99);
        hits++;
      }
    }
    assert.ok(pulses>fps*.55 && plumes>12);
    assert.ok(halfSecondSpeed>7 && halfSecondSpeed<9);
    assert.ok(peakTime>1.10 && peakTime<1.18);
    assert.ok(Math.abs(peak-20)<.06);
    assert.ok(Math.abs(travel-16.4)<.01);
    if(dodge)assert.ok(b.front.pos.x>brace.x+1);
    else assert.ok(Math.abs(b.front.pos.distanceTo(brace)-16.4)<.01);
    assert.deepEqual(sounds,["hiss","charge","dig"]);
    assert.deepEqual(dust,["push","land"]);
    assert.equal(hits,dodge?0:1);
  }
});

test("the eighth hit on the original kills all seven children",t=>{
  const spills=[],cues=[];
  const boss=spawn(t,cues,{ichor:event=>spills.push(event)}),original=boss.bodies[0];
  for(let i=0;i<14;i++){
    const longest=boss.bodies.reduce((a,b)=>a.length>=b.length ? a : b);
    cut(boss,longest,longest.length/2,i);
  }
  for(let i=0;i<7;i++)assert.ok(!cut(boss,original,0,14+i).killed);
  assert.equal(boss.hp,15);
  assert.ok(boss.bodies.every(b=>b.hp>0));
  spills.length=0;
  assert.ok(cut(boss,original,0,21).killed);
  assert.ok(original.segments.every(s=>s.arms.length===0));
  assert.equal(boss.hp,0);
  assert.equal(cues.filter(c=>c==="squeal").length,21);
  assert.deepEqual(spills,[]);
  for(let i=0;i<150;i++)tick(boss,1/60,new Vector3(),false);
  assert.equal(spills.filter(s=>s==="broodBurst").length,7);
  assert.equal(cues.filter(c=>c==="burst").length,1);
});

test("a severed hand leaves a cut on its own exposed shield, even across a split",t=>{
  const actor=dressed(t),parent=actor.bodies[0],ring=parent.segments[16];
  const mesh=ring.arms[0].hand,point=mesh.position.clone();
  const {blow,patch}=blastBlow(point.clone().addScalar(.43),point);
  const hit={who:ring.e,joint:actor.nodes.indexOf(mesh)};
  assert.ok(strike(actor,hit,1,blow,patch,patch,1).severed);
  assert.ok(!parent.surface.includes(mesh));
  const u=ring.shell.material.uniforms, mark=u.cutCenters.value[0].clone();
  assert.ok(u.tealBlood.value && mark.w>0 && mark.y>.36 && mark.x>0);
  assert.equal(parent.segments[15].shell.material.uniforms.cutCenters,undefined);
  assert.ok(cut(actor,parent,2,2).split);
  const child=actor.bodies[1];
  assert.equal(child.front,ring);
  tick(actor,.1,new Vector3(),true);
  assert.deepEqual(child.front.shell.material.uniforms.cutCenters.value[0],mark);
  cut(actor,child,0,3);
  assert.ok(u.cutCenters.value[1].w>0);
  assert.equal(cut(actor,child,0,3),undefined);
  assert.equal(u.cutCenters.value[2].w,0);
});

test("the brood bursts together at the end of the original's cry, even without audio playback",t=>{
  const spills=[],cues=[],returns=[];
  const boss=spawn(t,cues,{ichor(event,p,yaw,recall){
    spills.push([event,p.clone()]);
    if(recall)returns.push(event);
  }}),body=boss.bodies[0];
  for(let i=0;i<6;i++)cut(boss,body,0,i);
  assert.equal(body.length,4);
  assert.equal(body.hp,8);
  assert.equal(boss.bodies.length,4);
  assert.ok(rules.centipedeBody.firstImpact(new Vector3(2,0,0),-3,0));
  assert.ok(!rules.centipedeBody.firstImpact(new Vector3(2,4,0),-3,0));
  const other=boss.bodies[3];
  assert.equal(other.length,4);
  spills.length=0;
  returns.length=0;
  cut(boss,other,0,6);
  assert.ok(cut(boss,other,2,7).killed);
  assert.equal(cues.at(-1),"childDeath");
  assert.deepEqual(spills,[]);
  assert.ok(!boss.dead && !boss.burstPending);
  const childDuration=clips.centipedeChildDeath[1];
  for(let i=0;i<30;i++)tick(boss,(childDuration-.005)/30,new Vector3(),false);
  assert.ok(other.head.skull.visible && other.segments.every(r=>r.shell.visible));
  assert.deepEqual(spills.map(s=>s[0]),["jet"]);
  tick(boss,.01,new Vector3(),false);
  assert.deepEqual(spills.map(s=>s[0]),["jet","death"]);
  assert.deepEqual(returns,[],"a directly killed child already returned ichor on the hit");
  assert.equal(cues.at(-1),"childBurst");
  assert.ok(other.surface.every(part=>!part.visible));
  assert.ok(body.head.skull.visible && body.hp===8);
  spills.length=0;
  for(let i=0;i<3;i++)assert.ok(!cut(boss,body,1,8+i,2,"slam").killed);
  assert.equal(body.hp,2);
  const survivors=boss.bodies.slice(1,3);
  assert.deepEqual(survivors.map(b=>b.length),[16,8]);
  for(const child of survivors)boss.begin(child,"pincers",child.head.mouth);
  assert.ok(cut(boss,body,0,12,3,"slam").killed);
  assert.ok(boss.burstPending && boss.dead);
  assert.equal(boss.hp,0);
  assert.deepEqual(rules.Pack.deathAt.at(rules.centipede).toArray(),body.front.pos.toArray());
  assert.deepEqual(spills,[]);
  for(const child of survivors) {
    assert.ok(!child.hp && !child.attack);
    assert.equal(cut(boss,child,0,12),undefined);
    assert.equal(rules.centipedeBody.separate(child.front.pos.clone()),false);
  }
  const step=1/30, duration=clips.centipedeDeath[1];
  for(let i=0;i<Math.ceil(duration/step)-1;i++)assert.equal(tick(boss,step,new Vector3(3,0,2),false),undefined);
  assert.deepEqual(spills.map(s=>s[0]),Array(4).fill("jet"));
  assert.ok(new Set(spills.map(s=>Math.round(s[1].z))).size>=3);
  assert.ok(boss.burstPending && !cues.includes("burst"));
  for(const b of [body,...survivors])assert.ok(b.head.skull.visible);
  tick(boss,step,new Vector3(),false);
  assert.deepEqual(spills.slice(4).map(s=>s[0]),["burst",...Array(6).fill("broodBurst")]);
  assert.equal(cues.at(-1),"burst");
  assert.ok(!boss.burstPending && boss.dead);
  for(const b of [body,...survivors])assert.ok(b.surface.every(part=>!part.visible));
  for(let i=0;i<70;i++)tick(boss,1/30,new Vector3(3,0,2),false);
  assert.equal(spills.length,11);
  assert.deepEqual(returns,["broodBurst","broodBurst"],"one heal per surviving child across six bursts");
  assert.equal(cues.filter(c=>c==="burst").length,1);
  assert.equal(cues.filter(c=>c==="childBurst").length,1);
  for(const b of boss.bodies)assert.ok(b.surface.every(part=>!part.visible));
});

test("all offspring deal half the original's damage even after repeated divisions",t=>{
  const boss=spawn(t),b=boss.bodies[0];
  for(let i=0;i<6;i++)cut(boss,b,0,i);
  for(const body of boss.bodies){
    const factor=body===b ? 1 : .5;
    lunge(body,{kind:"charge",windup:1,age:1.45,spent:false});
    rules.Crawling.mouth.at(body.e).copy(body.head.mouth);
    assert.equal(contact(body.head.mouth.clone().setY(0)).damage,31*factor);
    for(const kind of ["pincers","sting","lash"]){
      lunge(body,{kind,windup:1,age:1.2,spent:false});
      for(const [i,tip] of body.tail.tips.entries())rules.Crawling.tips.at(body.e*2+i).copy(tip);
      const at=kind==="pincers" ? body.head.mouth : body.tail.tips[0];
      assert.equal(contact(at.clone().setY(0)).damage,(kind==="pincers"?19:26)*factor);
    }
  }
});

test("the only child keeps pursuing while the original stays on the flank",t=>{
  const boss=spawn(t),b=boss.bodies[0];
  cut(boss,b,8,1);
  cut(boss,b,8,2);
  const player=boss.bodies[1].front.pos.clone().add(new Vector3(2.2,0,0));
  const bearings=()=>boss.bodies.map(b=>b.front.pos.clone().sub(player));
  const before=bearings();
  for(let i=0;i<65;i++) {
    tick(boss,1/60,player,true);
    assert.ok(boss.bodies.every(b=>!b.attack));
  }
  assert.ok(bearings().every((v,i)=>v.length()>before[i].length()+1.4));
  const attacking=new Set();
  let flanked=0;
  for(let i=0;i<60*15;i++) {
    tick(boss,1/60,player,true);
    assert.equal(boss.hunter.index,1);
    const [a,b]=bearings();
    if(a.normalize().dot(b.normalize())<-.7)flanked++;
    for(const b of boss.bodies)if(b.attack)attacking.add(b);
  }
  assert.ok(flanked>90);
  assert.ok(attacking.has(boss.bodies[1]));
});

test("the seven children take ten-second turns in birth order and never pass the hunt to the original",t=>{
  const boss=spawn(t),player=new Vector3(2,0,-14);
  for(let i=0;i<14;i++){
    const b=boss.bodies.reduce((a,b)=>a.length>=b.length ? a : b);
    cut(boss,b,b.length/2,i);
  }
  const charges=new Set();
  let far=0,total=0;
  for(let i=0;i<24*85;i++){
    if(i>24*80)player.set(8*Math.sin(i*.05),0,-14+6*Math.cos(i*.06));
    tick(boss,1/24,player,true);
    const turn=Math.floor(i/(24*10));
    assert.equal(boss.hunter.index,1+turn%7);
    if(i<24)continue;
    for(const b of boss.bodies){
      if(b.attack?.kind==="charge" && b.attack.age===1/24){
        assert.equal(b.index,boss.hunter.index);
        assert.ok(i/24-turn*10>=3);
        assert.ok(!charges.has(turn));
        charges.add(turn);
      }
      if(b!==boss.hunter && i>24*5 && i<=24*80){
        if(b.front.pos.distanceTo(player)>8)far++;
        total++;
      }
      for(const other of boss.bodies)if(other.index>b.index){
        for(const p of b.hull)for(const q of other.hull){
          const gap=Math.hypot(p.point.x-q.point.x,p.point.z-q.point.z);
          assert.ok(gap>.9*(p.radius*b.scale+q.radius*other.scale));
        }
      }
    }
  }
  assert.ok(charges.size>=7);
  assert.ok(far/total>.85);
});

test("a dead hunter immediately hands off to the next living child, then the original when alone",t=>{
  const boss=dressed(t),player=new Vector3(2,0,-14),center=new Vector3();
  let strike=0;
  for(let i=0;i<14;i++){
    const longest=boss.bodies.reduce((a,b)=>a.length>=b.length?a:b);
    cut(boss,longest,longest.length/2,++strike);
  }
  const kill=index=>{
    const b=boss.bodies[index];
    cut(boss,b,0,++strike);
    assert.ok(cut(boss,b,0,++strike).killed);
  };
  const check=index=>{
    assert.equal(boss.hunter.index,index);
    boss.screen.cameraLandmarks(center,[]);
    assert.ok(center.equals(boss.bodies[index].head.skull.position));
    for(let i=0;i<3*24;i++) {
      tick(boss,1/24,player,true);
      assert.equal(boss.hunter.index,index);
      assert.notEqual(boss.hunter.attack?.kind,"charge");
    }
  };
  check(1);
  kill(2);
  assert.equal(boss.hunter.index,1);
  kill(1);
  check(3);
  for(const index of [4,5,6])kill(index);
  kill(3);
  check(7);
  for(let i=0;i<24*10;i++){
    tick(boss,1/24,player,true);
    assert.equal(boss.hunter.index,7);
  }
  kill(7);
  check(0);
});

test("a long hunter turns back into biting range after charging past a stationary player",t=>{
  const boss=spawn(t),main=boss.bodies[0],player=new Vector3(2,0,-14);
  cut(boss,main,16,1);
  cut(boss,main,16,2);
  const child=boss.bodies[1],attacks=[];
  for(let i=0;i<60*12;i++){
    tick(boss,1/60,player,true);
    if(child.attack?.age===1/60)attacks.push(child.attack.kind);
  }
  assert.deepEqual(attacks.slice(0,2),["charge","pincers"]);
});

test("the camera turns toward the hunting child even with the original right beside the player",async t=>{
  const {BossCamera,bossZoom}=await rules.load("/src/bossCamera.ts");
  const boss=dressed(t),main=boss.bodies[0];
  cut(boss,main,0,1);
  cut(boss,main,1,2);
  const child=boss.bodies[1],player=main.front.pos.clone().add(new Vector3(2,0,0));
  tick(boss,1/60,player,true);
  const head=child.head.skull.position;
  assert.ok(main.front.pos.distanceTo(player)<head.distanceTo(player));
  for(const aspect of [390/844,844/390,16/9]){
    const rig=new BossCamera(),camera=new PerspectiveCamera(46,aspect,.12,200);
    camera.zoom=bossZoom(Math.max(1,aspect));
    camera.updateProjectionMatrix();
    camera.position.copy(player).add(new Vector3(0,12,9));
    const target=player.clone();
    let yaw=0;
    for(let i=0;i<60*3;i++)yaw=rig.follow(camera,target,player,boss.screen,0,0,0,1/60);
    assert.ok(Math.cos(yaw-Math.atan2(player.x-head.x,player.z-head.z))>.999);
    camera.updateMatrixWorld();
    for(const point of [head,player,player.clone().setY(2)]){
      const p=point.clone().project(camera);
      assert.ok(Math.abs(p.x)<.85 && Math.abs(p.y)<.76 && Math.abs(p.z)<1);
    }
  }
});

test("each hunt reserves three seconds for the camera and splits do not reset the window",t=>{
  const boss=spawn(t),main=boss.bodies[0],player=new Vector3();
  cut(boss,main,0,1);
  cut(boss,main,1,2);
  const starts=[];
  for(let i=0;i<60*14;i++){
    const b=boss.bodies[i<600 ? 1 : 2];
    if(i===300){
      cut(boss,b,0,3);
      cut(boss,b,1,4);
    }
    // Keep offering a clear shot, even once the seven-second timer expires.
    player.set(Math.sin(b.front.yaw)*9,0,Math.cos(b.front.yaw)*9).add(b.front.pos);
    tick(boss,1/60,player,true);
    assert.equal(boss.hunter.index,b.index);
    if(b.attack?.kind==="charge" && b.attack.age===1/60)starts.push(i/60);
    if(i===60*11)assert.ok(rules.Crawler.chargeRest[b.e]<=0 && b.attack?.kind!=="charge");
  }
  assert.equal(starts.length,2);
  assert.equal(starts[0],3);
  // A defensive attack can still delay the second opening.
  assert.ok(starts[1]>=13);
});

test("the opening and final lone crawlers can both charge again after their own cooldown",t=>{
  const boss=spawn(t),original=boss.bodies[0],player=new Vector3();
  const run=b=>{
    const charges=[];
    rules.Crawler.cooldown[b.e]=0;
    // Allow the original to finish its previous cooldown across the split.
    for(let i=0;i<60*14 && charges.length<2;i++){
      player.set(Math.sin(b.front.yaw)*9,0,Math.cos(b.front.yaw)*9).add(b.front.pos);
      tick(boss,1/60,player,true);
      assert.equal(boss.hunter.index,0);
      if(b.attack?.kind==="charge" && b.attack.age===1/60)charges.push(i);
    }
    assert.equal(charges.length,2);
    assert.ok(Math.abs(charges[1]-charges[0]-60*7)<=1);
  };
  run(original);
  let swing=0;
  for(let i=0;i<14;i++){
    const b=boss.bodies.reduce((a,b)=>a.length>=b.length?a:b);
    cut(boss,b,0,++swing);
  }
  for(let i=0;i<120;i++)tick(boss,1/60,player,true);
  assert.equal(boss.hunter.index,1);
  for(const b of boss.bodies.slice(1))while(b.hp)cut(boss,b,0,++swing);
  run(original);
});

test("a circling crawler can defend itself locally but cannot launch a charge",t=>{
  const b=spawn(t).bodies[0];
  assert.equal(b.choose(new Vector3(0,0,10),false),undefined);
  assert.equal(b.choose(new Vector3(0,0,3),false),"pincers");
  assert.equal(b.choose(b.tail.tip,false),"sting");
});

for(const side of [-1,1])test("only the rear is guarded by a short, dodgeable sweep on side "+side,t=>{
  for(const dodge of [false,true]){
    const cues=[],actor=inCombat(t,cues),b=actor.bodies[0],rib=b.back;
    rules.Crawler.cooldown[b.e]=0;
    const across=new Vector3(Math.cos(rib.yaw)*side,0,-Math.sin(rib.yaw)*side);
    for(const index of [6,16,24,28]){
      const beside=b.segments[index].pos.clone().addScaledVector(across,2.4);
      assert.ok(!["lash","sting"].includes(b.choose(beside)));
    }
    assert.equal(b.choose(rib.pos.clone().addScaledVector(across,3.2*b.scale)),undefined);
    const player=rib.pos.clone().addScaledVector(across,2.65);
    const origin=b.back.pos.clone(),hits=[];
    let widest=0,previous;
    for(let i=0;i<70;i++) {
      if(dodge && i>=28 && i<39)player.addScaledVector(across,.16);
      const hit=tick(actor,1/30,player,true);
      if(hit)hits.push(hit);
      if(!i)assert.equal(b.attack.kind,"lash");
      assert.ok(origin.distanceTo(b.back.pos)<.001);
      if(i>=39 && i<=48) {
        const dir=b.tail.tip.clone().sub(b.back.pos).setY(0);
        assert.ok(dir.length()<3*b.scale);
        previous??=dir;
        widest=Math.max(widest,previous.angleTo(dir));
      }
    }
    assert.ok(widest>.25 && widest<1.1);
    assert.deepEqual(cues.slice(0,2),["hiss","lash"]);
    assert.equal(hits.length,dodge?0:1);
    if(!dodge)assert.ok(hits[0].weight.launch);
  }
});

test("divided Elders share projected skin but keep independent eyes and beard motion",t=>{
  const actor=dressed(t), parent=actor.bodies[0];
  cut(actor,parent,7,1);
  assert.ok(cut(actor,parent,7,2).split);
  const child=actor.bodies[1];
  const a=parent.head, b=child.head;
  const skin=a.skull.material.uniforms.creaturePlate;
  assert.notEqual(a.skull.geometry,b.skull.geometry);
  assert.ok(b.skull.material.uniforms.orbitRadius.value<a.skull.material.uniforms.orbitRadius.value);
  assert.equal(b.skull.material.defines.ELDER_BROOD,1);
  assert.equal(a.skull.material.defines.ELDER_BROOD,undefined);
  for (const head of [a,b]) {
    const {finish,radii}=head.skull.geometry.attributes;
    const eyes=Array.from({length:finish.count},(_,i)=>i).filter(i=>finish.getX(i)===-6);
    assert.equal(eyes.length,2);
    for(const i of eyes)assert.equal(radii.getZ(i)/radii.getX(i)<.35,head===b);
  }
  assert.equal(skin,b.skull.material.uniforms.creaturePlate);
  assert.equal(skin,b.jaw.material.uniforms.creaturePlate);
  for(const {node} of actor.screen.bones) {
    const u=node.material.uniforms;
    assert.equal(u.creaturePlate ?? u.elderPlate,skin);
  }
  const eye=a.skull.material.uniforms.eyeRotation.value[0];
  const other=b.skull.material.uniforms.eyeRotation.value[0];
  const before=other.clone();
  a.gaze.track(new Vector3(10,0,1),.1);
  assert.ok(other.equals(before));
  assert.ok(eye.angleTo(other)>.1);
  a.gaze.stop();
  assert.equal(b.skull.material.uniforms.eyeLife.value,1);
  assert.notEqual(a.jaw.onBeforeRender,b.jaw.onBeforeRender);
});

test("the feelers stay rooted over the eyes while short pincers close from inside the mouth",t=>{
  const actor=dressed(t), body=actor.bodies[0], head=body.head;
  const roots=head.feelers.map(f=>head.skull.worldToLocal(f.position.clone()));
  const {orbitCenter:{value:eye},orbitRadius:{value:radius}}=head.skull.material.uniforms;
  const crown=head.skull.geometry.boundingBox.max.y;
  assert.ok(crown>roots[0].y && crown-eye.y<3.5*radius, "low crown above the brow");
  assert.ok(roots[0].x<0 && roots[1].x>0);
  assert.ok(roots.every(p=>Math.abs(p.x)<eye.x && p.y>eye.y+radius && Math.abs(p.z-eye.z)<radius),
    "feelers start just above the inner corners of the eyes");
  const rest=head.feelers[0].quaternion.clone();
  const pose=(load,snap,close)=>{
    poseHead(actor,body,{time:.4,size:body.scale,load,snap,close,fold:0});
    for(const [i,p] of head.pincers.entries()){
      const local=head.skull.worldToLocal(p.position.clone());
      assert.ok(Math.abs(local.x)<.13 && local.y<-.2 && local.z<.42);
      assert.ok(head.tips[i].distanceTo(head.mouth)<.52*body.scale);
      const root=head.skull.worldToLocal(head.feelers[i].position.clone());
      assert.ok(root.distanceTo(roots[i])<1e-5);
    }
    return head.tips[0].distanceTo(head.tips[1]);
  };
  const open=pose(1,0,0);
  assert.ok(head.feelers[0].quaternion.angleTo(rest)>.1);
  assert.ok(open>.4 && pose(0,1,1)<.10);
});

test("the thicker seam hairs clear the rolled edge before bending over the next plate",t=>{
  const boss=dressed(t), batch=boss.screen.setae.mesh;
  const {position,shaft,uv}=batch.geometry.attributes;
  const sides=new Set(), roots=new Set(), path=[];
  assert.equal(batch.count,boss.bodies[0].length);
  for(let i=0;i<position.count;i++){
    if(uv.getY(i)>0 || uv.getX(i)<0 || position.getZ(i)>-.45)continue;
    const root=new Vector3().fromBufferAttribute(position,i);
    if(uv.getY(i)<0){
      const next=new Vector3().fromBufferAttribute(position,i+2);
      assert.ok(next.z<root.z);
      for(let k=0;k<5;k++)path.push(root.clone().lerp(next,k/5));
      continue;
    }
    path.push(root);
    const axis=new Vector3().fromBufferAttribute(shaft,i);
    assert.ok(root.z<-.54 && axis.z<0);
    if(Math.abs(root.x)<.55)assert.ok(root.y>.22 && axis.y>0);
    assert.ok(shaft.getW(i)>.2 && shaft.getW(i)<.65);
    roots.add(root.x);
    sides.add(Math.sign(root.x));
  }
  assert.equal(sides.size,2);
  assert.ok(roots.size>=40 && path.length>roots.size);
  // Include the faded outer shoulder of each metal splat, on both the
  // original collar and an ordinary ring. The path is in shell space.
  for(const ring of boss.bodies[0].segments.slice(0,2)){
    const {center,rotation,radii,finish}=ring.shell.geometry.attributes;
    const p=new Vector3(),size=new Vector3(),q=new Quaternion(),local=new Vector3();
    for(let i=0;i<center.count;i++){
      if(finish.getX(i)<.3 || center.getZ(i)>-.42)continue;
      p.fromBufferAttribute(center,i);
      size.fromBufferAttribute(radii,i);
      q.fromBufferAttribute(rotation,i).invert();
      for(const point of path){
        if(point.distanceToSquared(p)>.09)continue;
        assert.ok(local.subVectors(point,p).applyQuaternion(q).divide(size).length()>1.12);
      }
    }
  }
});

test("a rolling plate tucks the pinched side of the fringe until the seam splits",t=>{
  const boss=dressed(t),body=boss.bodies[0],{seamGap}=boss.screen.setae.mesh.geometry.attributes;
  const i=body.segments.length/2-1;
  const plate=body.segments[i].shell,next=body.segments[i+1].shell;
  const roll=angle=>{
    next.position.set(0,0,-.96).applyMatrix4(plate.matrix);
    next.quaternion.copy(plate.quaternion);
    next.rotateZ(angle);
    next.updateMatrix();
    boss.screen.setae.update(0);
  };
  roll(0);
  assert.ok(seamGap.getX(i)>.9 && seamGap.getZ(i)>.9);
  roll(.35);
  assert.ok(seamGap.getX(i)>.9 && seamGap.getZ(i)<.25);
  roll(-.35);
  assert.ok(seamGap.getX(i)<.25 && seamGap.getZ(i)>.9);
  cut(boss,body,0,1);
  cut(boss,body,4,2);
  roll(-.35);
  assert.equal(seamGap.getX(i),1);
});

test("the tufts behind the arms respond to the linked arm and release when severed",t=>{
  const boss=dressed(t),body=boss.bodies[0],ring=body.front;
  const {position,uv,shaft,armSweep}=boss.screen.setae.mesh.geometry.attributes;
  const sides=[0,0];
  for(let i=0;i<position.count;i++){
    if(uv.getY(i)!==0 || uv.getX(i)<0 || position.getZ(i)<-.45)continue;
    assert.ok(position.getZ(i)<0 && position.getX(i)*shaft.getX(i)>0 && shaft.getZ(i)<0);
    sides[Number(position.getX(i)>0)]++;
  }
  assert.ok(sides.every(n=>n>=8));
  const arm=ring.arms.find(a=>a.side===1);
  arm.upper.quaternion.copy(ring.shell.quaternion);
  arm.upper.rotateY(Math.PI*.75);
  boss.screen.setae.update(0);
  assert.ok(armSweep.getY(0)>.7);
  cut(boss,body,0,1);
  boss.screen.setae.update(0);
  assert.equal(armSweep.getY(0),0);
});

test("dense cheek bristles fan backward, stay out of the eyes and recoil with the head",t=>{
  const boss=dressed(t),body=boss.bodies[0],batch=boss.screen.sideburns.mesh;
  const {position,uv,shaft,rightLag}=batch.geometry.attributes;
  const sides=[0,0];
  for(let i=0;i<position.count;i++){
    if(uv.getY(i)!==0 || uv.getX(i)<0)continue;
    assert.ok(Math.abs(position.getX(i))>.31 && position.getZ(i)<.25);
    assert.ok(shaft.getZ(i)<-Math.abs(shaft.getY(i)) && shaft.getX(i)*position.getX(i)>0);
    sides[Number(position.getX(i)>0)]++;
  }
  assert.ok(sides.every(n=>n>=100));
  assert.equal(batch.count,1);
  cut(boss,body,0,1);
  tick(boss,1/60,new Vector3(),false);
  assert.ok(rightLag.getX(0)<-.04);
  cut(boss,body,4,2);
  assert.equal(batch.count,2);
});

test("the seam trails a moving plate, overshoots on braking and settles at different frame rates",t=>{
  const boss=dressed(t), shell=boss.bodies[0].front.shell;
  const {leftLag}=boss.screen.setae.mesh.geometry.attributes;
  const lag=()=>leftLag.getZ(0);
  for(const fps of [24,60,120]){
    for(let i=0;i<fps/2;i++){
      shell.position.z+=4/fps;
      shell.updateMatrix();
      boss.screen.setae.update(1/fps);
    }
    assert.ok(lag()<-.04 && lag()>-.09);
    let overshoot=0;
    for(let i=0;i<fps;i++){
      boss.screen.setae.update(1/fps);
      overshoot=Math.max(overshoot,lag());
    }
    assert.ok(overshoot>.035 && Math.abs(lag())<.001);
  }
});

test("a blow kicks the near fringe harder, with no shared impulse across the brood",t=>{
  const boss=dressed(t), body=boss.bodies[0];
  const {leftLag,rightLag}=boss.screen.setae.mesh.geometry.attributes;
  cut(boss,body,0,1);
  for(let i=0;i<3;i++)boss.screen.setae.update(1/60);
  assert.ok(rightLag.getX(0)<leftLag.getX(0) && leftLag.getX(0)<-.05);
  assert.equal(rightLag.getX(1),0);
  assert.equal(leftLag.getX(1),0);
  cut(boss,body,16,2);
  const child=boss.bodies[1];
  const frame=new Matrix4();
  boss.screen.setae.mesh.getMatrixAt(16,frame);
  frame.elements.forEach((x,i)=>assert.ok(Math.abs(x-child.front.shell.matrix.elements[i])<1e-5));
  for(let i=0;i<60;i++)boss.screen.setae.update(1/60);
  assert.ok(Math.abs(rightLag.getX(0))<.001);
});

// Hold a head, or its first ring, in a pose of the test's own.
function poseHead(boss,{e,front},how) {
  const {rig}=boss;
  rigs.poseHead(rig.head(e),e,front.e,rig.ring(front.e).shell,how);
  settle(boss);
}
function settle({rig:{bones},screen}) {
  skeletons.placeJoints(bones);
  screen?.show(skeletons.readPose(bones,new Float64Array(bones.joints.length*skeletons.poseSize)));
}

// Compare the outer face of the helmet to the actual oriented ellipsoids
// in the moving part. The ring and nape rotate independently of the scalp.
function assertCrownClear(samples,crown,part) {
  const {center,radii,rotation}=part.geometry.attributes;
  const local=new Matrix4().copy(part.matrixWorld).invert().multiply(crown.matrixWorld);
  const points=samples.map(p=>p.clone().applyMatrix4(local)).filter(p=>part.geometry.boundingBox.containsPoint(p));
  const origin=new Vector3(),delta=new Vector3(),size=new Vector3(),inv=new Quaternion();
  for(let i=0;i<center.count;i++){
    origin.fromBufferAttribute(center,i);
    size.fromBufferAttribute(radii,i);
    inv.fromBufferAttribute(rotation,i).invert();
    const radius=Math.max(size.x,size.y,size.z);
    for(const point of points){
      if(origin.distanceToSquared(point)>radius*radius)continue;
      assert.ok(delta.subVectors(point,origin).applyQuaternion(inv).divide(size).lengthSq()>1,
        part.name+" broke through the head plate");
    }
  }
}

test("the crown clears the scalp and collar through a bite, recoil and brood growth",t=>{
  const actor=awake(dressed(t)),parent=actor.bodies[0], {Ring,Crawler}=rules;
  cut(actor,parent,4,1);
  assert.ok(cut(actor,parent,4,2).split);
  assert.equal(parent.front.shell.geometry,actor.bodies[1].front.shell.geometry);
  assert.notEqual(parent.front.shell.geometry,parent.segments[1].shell.geometry);
  for(const b of actor.bodies){
    const h=b.head,cap=h.crown.geometry.attributes,skin=h.skull.geometry.attributes.center;
    // Check along the outer shell's normals. The sides behind the ears
    // are close to vertical, so a height comparison misses those cuts.
    const scalp=Array.from({length:skin.count},(_,i)=>new Vector3().fromBufferAttribute(skin,i))
      .filter(p=>p.y>-.18 && p.z<.35);
    const p=new Vector3(),normal=new Vector3(),q=new Quaternion(),behindEars=new Set(),surface=[];
    let point=0,flank=0;
    for(let i=0;i<cap.center.count;i++){
      if(cap.radii.getZ(i)>.02)continue; // The rolled rim seats into the skin.
      p.fromBufferAttribute(cap.center,i);
      normal.set(0,0,1).applyQuaternion(q.fromBufferAttribute(cap.rotation,i));
      surface.push(p.clone().addScaledVector(normal,cap.radii.getZ(i)));
      let closest=scalp[0],distance=Infinity;
      for(const sample of scalp){
        const d=p.distanceToSquared(sample);
        if(d<distance){distance=d;closest=sample;}
      }
      assert.ok(distance<.1**2 && normal.dot(p)-normal.dot(closest)>.014,"plate should hug and clear the skull");
      if(Math.abs(p.x)<.01)point=Math.max(point,p.z);
      if(Math.abs(p.x)>.10)flank=Math.max(flank,p.z);
      if(Math.abs(p.x)>.4 && p.y<.02 && p.z<-.22)behindEars.add(Math.sign(p.x));
    }
    assert.ok(point>flank+.1);
    assert.equal(behindEars.size,2);
    for(const [age,load,snap,turn,recoil,lift=0,missing=0,time=1.5] of [
      [.12,0,0,0,0],[.34,0,0,0,0],[1,0,0,.94,0],[1,0,0,-.94,0],
      [1,1,0,0,0,.21],[1,1,0,0,.5,.21],[1,1,0,0,0,-.073],[1,0,1,0,0],[1,0,0,0,.5],
      // Recoil rolls a one-armed ring much farther than a normal stride.
      [1,0,0,0,.5,0,1,1.05],[1,0,0,0,.5,0,-1,2.3],[1,1,0,0,.5,.21,-1,1.05],
    ]){
      Crawler.headAge[b.e]=h.original?2:age;
      Ring.recoil[b.front.e]=recoil;
      for(const [i,side] of [1,-1].entries())Ring.arms.present[rigs.armOf(b.front.e,i)]=Number(side!==missing);
      if(missing)Ring.phase[b.front.e]=time*.9%1;
      rigs.poseRing(actor.rig.ring(b.front.e),b.front.e,new Vector3(),{dt:0,size:b.scale,time,lift,fold:0,ripple:turn?1:0,still:false,seen:true});
      poseHead(actor,b,{time,size:h.original?1.14:.925,load,snap,close:snap,fold:0,display:turn?{tension:1,turn,clench:0}:undefined});
      assert.ok(h.crown.matrixWorld.equals(h.skull.matrixWorld));
      for(const part of [b.front.shell,h.neck,h.nape])assertCrownClear(surface,h.crown,part);
      // Both ends of the sliding plate must stay tucked into their seats.
      const rear=h.nape.position.clone().sub(b.front.shell.position)
        .applyAxisAngle(new Vector3(0,1,0),-b.front.yaw).divideScalar(b.front.shell.scale.x);
      const front=h.skull.worldToLocal(new Vector3(0,0,1).applyMatrix4(h.nape.matrixWorld));
      assert.ok(Math.abs(rear.x)<.01 && rear.y>.13 && rear.y<.21 && rear.z>.07 && rear.z<.14);
      assert.ok(Math.abs(front.x)<.01 && front.z>-.53 && front.z<-.40 && front.y>.11 && front.y<.26);
    }
  }
});

test("the eyebrows flick independently of the skull",t=>{
  const actor=spawn(t),b=actor.bodies[0],h=b.head;
  const previous=[],flicks=[0,0];
  for(let i=0;i<120;i++){
    poseHead(actor,b,{time:i/60,size:b.scale,load:0,snap:0,close:0,fold:0});
    const steps=h.feelers.map((f,j)=>{
      const q=h.skull.quaternion.clone().invert().multiply(f.quaternion);
      const d=previous[j]?.angleTo(q)??0;
      previous[j]=q;
      return d;
    });
    for(const j of [0,1])if(steps[j]>.05 && steps[1-j]<.025)flicks[j]++;
  }
  assert.ok(flicks.every(n=>n>1));
});

test("ichor sprays settle into expanding ground pools with a larger final splash",async t=>{
  const {BloodSpill}=await rules.load("/src/blood.ts");
  const {groundY}=await rules.load("/src/world.ts");
  const spill=new BloodSpill(new Scene()),origin=new Vector3(3,.6,2);
  t.after(()=>spill.dispose());
  const areas=[];
  for(const event of ["jet","death","split","burst"]){
    spill.ichor(event,origin,1.6);
    const [spray,film]=spill.meshes;
    assert.ok(spill.meshes.every(m=>m.material.uniforms.tealBlood.value));
    const count=spray.geometry.instanceCount;
    assert.ok(count>=30 && count<film.instanceMatrix.count);
    const m=new Matrix4();
    spill.update(1/60);
    film.getMatrixAt(count,m);
    const start=m.determinant();
    for(let i=0;i<100;i++)spill.update(1/60);
    assert.equal(spray.geometry.instanceCount,0);
    film.getMatrixAt(count,m);
    assert.ok(Math.abs(m.elements[13]-groundY)<.01);
    assert.ok(m.determinant()>start && m.determinant()>(areas.at(-1)??0));
    areas.push(m.determinant());
  }
});

test("the Elder's blue-green wounds and spills don't recolor reused red blood effects",async t=>{
  const actor=dressed(t),body=actor.bodies[0],ring=body.segments[4];
  const {BloodSpill}=await rules.load("/src/blood.ts");
  assert.ok(cut(actor,body,4,1).severed);
  assert.equal(ring.shell.material.uniforms.tealBlood.value,true);
  const scene=new Scene(), spill=new BloodSpill(scene), other=new BloodSpill(scene);
  t.after(()=>{spill.dispose();other.dispose();});
  const {blow}=blastBlow(new Vector3(0,1,0),new Vector3(1,1,0));
  const check=(s,teal)=>s.meshes.forEach(m=>assert.equal(m.material.uniforms.tealBlood.value,teal));
  spill.begin(blow,true,actor.screen.wounds.blood,actor.screen.wounds.pigment);
  other.begin(blow,false);
  check(spill,true);
  check(other,false);
  spill.detach();
  spill.begin(blow,false);
  check(spill,false);
});
