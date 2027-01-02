import assert from "node:assert/strict";
import { after, before, test } from "node:test";
import { Vector2, Vector3 } from "three";
import { openRules } from "./rules.support.mjs";

let rules, ringLeft, pistolStats, Wheellock, Figure, skeletons, poseSwordsman, supportPalm, forms;
before(async()=>{
  rules=await openRules();
  for(const name of ["moves","arsenal","enemies"])Object.assign(rules,await rules.load(`/src/rules/${name}.ts`));
  ({pistolStats,Wheellock}=await rules.load("/src/wheellock.ts"));
  ({Figure}=await rules.load("/src/figures.ts"));
  ({poseSwordsman,supportPalm}=await rules.load("/src/swordsmanPose.ts"));
  ({bestiary:forms}=await rules.load("/src/bestiary.ts"));
  skeletons=await rules.load("/src/skeleton.ts");
  ringLeft=await openRing();
});
after(async()=>{await rules?.close();});

const v=(x=0,y=0,z=0)=>new Vector3(x,y,z);

// Seconds until the pistol is up, read from the ring that shows them. The page
// only remembers what it is told, and it is only there while the ring is drawn.
// Skins would load their pictures with it.
async function openRing(){
  const nodes={};
  const node=()=>({dataset:{},setAttribute(){},
    style:{setProperty(key,value){this[key]=value;},removeProperty(key){delete this[key];}}});
  const page={getElementById:id=>nodes[id]??={...node(),parentElement:node()}};
  const lay=()=>Object.assign(globalThis,{document:page,matchMedia:()=>({matches:false})});
  const clear=()=>{delete globalThis.document;delete globalThis.matchMedia;};
  lay();
  const {Hud}=await rules.load("/src/view/hud.ts"), hud=new Hud({flash:0});
  clear();
  return f=>{
    lay();
    try{hud.draw(f,true);}finally{clear();}
    const {dataset,style}=page.getElementById("game");
    if(dataset.pistol)return (1-parseFloat(style["--pistol-fill"]))*pistolStats.holdSeconds;
  };
}

// Lays a run on open ground, before anyone else has come.
function newRun(gifts,fixture="answers",study={alone:true}){
  new rules.Game().enter();
  rules.setInputs([rules.idle()]);
  rules.layRun({seed:7,players:1,fixture,gifts,study});
  const f=rules.fighterAt(0);
  rules.Position.at(f).set(0,0,0);
  return f;
}
// What the keeper brings after a boss to a fighter who owns these gifts.
function drawRewards(owned){
  const f=newRun([...owned],undefined);
  rules.beginReward(f,v(0,0,-30));
  const {offers}=rules.Lift, e=rules.liftOf(f);
  return Array.from({length:offers.count[e]},(_,k)=>({id:offers.gift.of(e*offers.room+k)}));
}
// Stands still, with health to spare so that a second hit would show.
function foe(z,x=0,health=20){
  const e=rules.addEnemy(2,x,z);
  rules.Health.left[e]=health;
  return e;
}
// Lets every ball fly on, and tells what they strike in order.
function stepRounds(dt,hit,wound=assert.fail){
  rules.listen((name,args)=>{
    if(name==="enemyHit" || name==="enemyKilled"){
      const [blow,{strike}]=args.slice(-2);
      hit(args[0],{strike,direction:blow.travel});
    }else if(name==="chimeraWound" || name==="centipedeStruck")wound(args[1]);
  });
  try{
    rules.clearHits();
    rules.stepRounds(dt);
    rules.woundEnemies();
    rules.woundCentipede();
    rules.woundChimera();
  }finally{rules.listen();}
}
// A ball that has left the barrel.
class PistolRound{
  constructor(origin,direction,limit,strike){
    this.id=rules.spawn(rules.rounds);
    rules.Position.add(this.id,origin);
    rules.Round.add(this.id,{by:rules.fighterAt(0),direction,limit,strike});
  }
  // Returns whether it flies on.
  advance(dt,hit,wound){
    stepRounds(dt,hit,wound);
    return rules.Round.has(this.id);
  }
}

test("a normal reward draw offers the pistol until it is claimed",async()=>{
  const {rewards}=await rules.load("/src/bossRewards.ts");
  const owned=new Set(rewards.filter(r=>r.id!=="wheellock").map(r=>r.id));
  assert.deepEqual(drawRewards(owned).map(r=>r.id),["wheellock"]);
  owned.add("wheellock");
  assert.deepEqual(drawRewards(owned),[]);
});

test("one ball pierces the line once per target, even across long frames and enemy removal",()=>{
  newRun(["wheellock"]);
  // The first one dies of the hit and is gone at once.
  const front=foe(-3,0,1), middle=foe(-4), rear=foe(-8);
  foe(-6,1.7);foe(2);foe(-10.1);
  const round=new PistolRound(v(0,1,0),v(0,0,-1),10,12);
  const hits=[];
  function hit(e,r){
    hits.push(e);
    assert.equal(r.strike,12);
  }
  assert.equal(round.advance(4/pistolStats.speed,hit),true);
  assert.deepEqual(hits,[front,middle]);
  assert.equal(rules.Health.has(front),false);
  assert.equal(round.advance(.15,hit),false);
  assert.deepEqual(hits,[front,middle,rear]);
  assert.equal(pistolStats.damage,2);
});

test("a shot respects cover and hits the Chimera only once across overlapping parts",()=>{
  newRun(["wheellock"]);
  rules.raiseChimera(v(),0);
  const fire=limit=>new PistolRound(v(0,1.5,8),v(0,-.07,-1),limit,18);
  const blocked=fire(2);
  assert.equal(blocked.advance(1,assert.fail,()=>assert.fail("the ball went through the cover")),false);
  const round=fire(16);
  let hits=0, flying;
  do{
    flying=round.advance(1/120,assert.fail,()=>hits++);
  }while(flying);
  assert.equal(hits,1);
});

test("a shot reaches the low Centipede and cannot hit its new halves again",()=>{
  newRun(["wheellock"]);
  rules.raiseCentipede(v(),0);
  const hits=[];
  const round=new PistolRound(v(0,1.5,4),v(0,-.07,-1),16,23);
  round.advance(5/pistolStats.speed,assert.fail,wound=>hits.push(wound));
  assert.equal(hits.length,1);
  assert.equal(rules.living.crawlers.count,2);
  assert.equal(rules.centipedeHealth(),rules.centipedeMaximum()-2);
  round.advance(1,assert.fail,wound=>hits.push(wound));
  assert.equal(hits.length,1);
});

test("a diagonal shot doubles its lateral reach without hitting ahead of the ball",()=>{
  newRun(["wheellock"]);
  const direction=v(.6,0,-.8), across=v(.8,0,.6);
  function target(distance,offset){
    const p=direction.clone().multiplyScalar(distance).addScaledVector(across,offset);
    return foe(p.z,p.x);
  }
  // A target of size one once registered within .55 on each side.
  const wide=2*(.21+.34*forms[2].size);
  const left=target(4,-wide+.001), right=target(4,wide-.001), ahead=target(6.6,0);
  target(4,-wide-.001);target(4,wide+.001);
  const round=new PistolRound(v(),direction,10,1), hits=[];
  round.advance(6/pistolStats.speed,e=>hits.push(e));
  assert.deepEqual(hits,[left,right]);
  round.advance(1/pistolStats.speed,e=>hits.push(e));
  assert.deepEqual(hits,[left,right,ahead]);
});

// The first fighter's pistol. The player's acts and the rules aim and fire it,
// and after every step the screen draws it in the same hand. `palm` puts that
// hand somewhere, on an arm that is as long as it has to be.
class Gun{
  now=0;
  block=()=>1;
  constructor(t,palm){
    this.f=newRun(["wheellock"]);
    this.palm=palm;
    // The skeleton that the rules pose, and the fighter on the screen.
    this.rig=rules.rigOf(this.f);
    this.rig.bones.rest();
    this.hero=new Figure(false,0);
    t.after(()=>this.hero.dispose());
    this.drawn=new Wheellock(this.hero);
    this.drawn.equip();
    t.mock.method(rules.wood,"projectileContact",(...ray)=>this.block(...ray));
  }
  // The screen takes the pose of the rules.
  follow(){
    const {rig,hero}=this, {bones}=hero.hero;
    if(this.palm){
      const {position,parent}=rig.forearms[0], to=parent.worldToLocal(this.palm(rig).clone());
      position.add(to.sub(parent.worldToLocal(supportPalm(rig,v()))));
    }
    skeletons.writePose(bones,skeletons.readPose(rig.bones,new Float64Array(bones.joints.length*skeletons.poseSize)));
    hero.root.position.copy(rig.root.position);
    hero.root.quaternion.copy(rig.root.quaternion);
    hero.wear();
    hero.root.updateMatrixWorld(true);
  }
  get socket(){return this.drawn.socket;}
  get sight(){return this.drawn.sight;}
  get effects(){return this.drawn.effects;}
  at(now){this.now=now;rules.setTime(now*rules.ticksPerSecond);}
  act(act){rules.perform(this.f,act);}
  draw(){this.drawn.show(this.now,rules.Drawing.has(this.f) ? rules.drawOf(this.f) : undefined,this.block,0,{knockedAt:-Infinity,knockOut:0,slip:0,sweep:0});}

  press(){
    const before=rules.Drawing.has(this.f);
    this.act({k:"press"});
    return !before && rules.Drawing.has(this.f);
  }
  sampleHold(now,x,y,heading){this.at(now);this.act({k:"hold",x,y,heading});}
  aim(yaw){this.sampleHold(this.now,-Math.sin(yaw),-Math.cos(yaw),yaw);}
  release(now){this.at(now);this.act({k:"lift",fired:true});}
  cancel(){this.act({k:"lift",fired:false});this.draw();}
  // Another run begins without it.
  reset(){newRun([]);this.drawn.reset();}

  get holding(){return rules.Drawing.has(this.f) && !rules.Drawing.released[this.f];}
  get recovering(){return rules.pistolRecovering(this.f);}
  aiming(now){this.at(now);return rules.pistolAiming(this.f);}
  drawRemaining(now){this.at(now);return ringLeft(this.f);}

  poseAt(now){
    this.at(now);
    const pose=rules.pistolPose(this.f);
    if(pose)this.pose=pose;
    return pose;
  }
  // `fire` hears of a shot once the screen has drawn it.
  afterPose(now,block,fire){
    this.at(now);
    this.block=block;
    this.follow();
    let origin;
    rules.listen((name,args)=>{
      if(name!=="shot")return;
      const [,muzzle,direction,span]=args;
      origin=muzzle.clone();
      this.drawn.fire(now,muzzle,direction,span);
    });
    try{rules.pistolAfterPose(this.f);}finally{rules.listen();}
    this.draw();
    if(origin)fire(origin);
  }
  update(dt,now,hit){
    this.at(now);
    stepRounds(dt,hit);
    this.drawn.update(now);
  }
}
function holdDirection(gun,now,yaw){
  if(!gun.press())return false;
  gun.sampleHold(now,-Math.sin(yaw),-Math.cos(yaw),yaw);
  return true;
}

test("either sword guard settles into a straight shoulder-height aim down the barrel",t=>{
  const gun=new Gun(t), {hero}=gun, weapon=gun.socket.children[0];
  for(const side of [-1,1]){
    const yaw=side*.8;
    rules.setYaw(gun.f,yaw);
    assert.ok(holdDirection(gun,-pistolStats.holdSeconds,yaw));
    const pistol=gun.poseAt(1);
    poseSwordsman(gun.rig,1,0,-1,side,0,{e:gun.f,phase:0,lean:0,bank:0,travelAngle:0,carry:0,brace:0,wheelGuard:true,pistol});
    gun.afterPose(1,()=>1,assert.fail);
    const shoulder=hero.arms[0].node.getWorldPosition(v());
    const hand=hero.supportPalm(v()), elbow=hero.forearms[0].node.getWorldPosition(v());
    const length=shoulder.distanceTo(elbow)+elbow.distanceTo(hand);
    assert.ok(shoulder.distanceTo(hand)>.99*length);
    assert.ok(Math.abs(hand.y-shoulder.y)<.05);
    assert.ok(hand.distanceTo(weapon.getWorldPosition(v()))<.001);
    const eye=hero.head.node.localToWorld(v(-.034,.128,-.067));
    const gaze=hero.head.node.localToWorld(v(-.034,.128,-1.067)).sub(eye);
    const breech=weapon.localToWorld(v(0,-.105,.079));
    const bore=weapon.localToWorld(v(0,-.497,.079)).sub(breech).normalize();
    assert.ok(gaze.dot(bore)>.995);
    assert.ok(eye.sub(breech).cross(bore).length()<.09);
    gun.cancel();
  }
});

const equippedGun=(t,palm=()=>v(0,1,0))=>new Gun(t,palm);

test("the draw needs a continuous two-second hold and never fires on its own",t=>{
  const gun=equippedGun(t);
  assert.ok(holdDirection(gun,0,0));
  assert.equal(gun.poseAt(1.999),undefined);
  gun.release(1.999);
  assert.ok(holdDirection(gun,2,0));
  assert.equal(gun.aiming(3.999),false);
  assert.equal(gun.aiming(4),true);
  assert.equal(gun.poseAt(4).draw,0);
  for(const now of [4.5,12,36]){
    assert.equal(gun.poseAt(now).reach,1);
    gun.afterPose(now,()=>Infinity,assert.fail);
    assert.ok(gun.sight.visible);
  }
  gun.cancel();
  assert.equal(gun.sight.visible,false);
  gun.release(36);
  gun.afterPose(36,()=>1,assert.fail);
  assert.equal(gun.holding,false);
  assert.equal(gun.effects.root.visible,false);
});

test("a centered stick waits for direction and returning to center discards partial progress",t=>{
  const gun=equippedGun(t);
  gun.press();
  gun.sampleHold(0,0,0);
  gun.sampleHold(1,.2,.15);
  assert.equal(gun.drawRemaining(3),undefined);
  assert.equal(gun.aiming(3),false);
  gun.sampleHold(3,.7,0);
  gun.sampleHold(3.5,.32,0);
  assert.equal(gun.drawRemaining(4),1);
  gun.sampleHold(4,0,0);
  assert.equal(gun.drawRemaining(4),undefined);
  gun.sampleHold(5,.7,0);
  assert.equal(gun.aiming(6.99),false);
  gun.release(6.99);
  assert.equal(gun.holding,false);
});

test("the draw allows jitter across the angle wrap and unlocks free steering once steady",t=>{
  const gun=equippedGun(t);
  gun.press();
  const point=(t,degrees,r=1)=>{
    const a=degrees*Math.PI/180;
    gun.sampleHold(t,r*Math.cos(a),r*Math.sin(a));
  };
  point(0,179);
  point(.8,-168,4);
  point(1.8,165,.6);
  assert.ok(gun.aiming(2));
  point(2.05,0);
  gun.sampleHold(2.1,0,0);
  assert.equal(gun.drawRemaining(2.2),0);
  assert.ok(gun.aiming(2.2));
});

// Points the thumb along a bearing in degrees.
const thumb=gun=>(now,degrees)=>{
  const a=degrees*Math.PI/180;
  gun.sampleHold(now,Math.cos(a),Math.sin(a));
};

test("sudden turns and repeated wiggling restart the entire hold",t=>{
  const gun=equippedGun(t), point=thumb(gun);
  gun.press();
  point(0,0);
  point(1.75,30);
  assert.equal(gun.drawRemaining(1.75),2);
  for(let i=0;i<=10;i++){
    point(2+i*.5,i%2?90:-90);
    assert.equal(gun.drawRemaining(2+i*.5),2);
  }
  assert.equal(gun.aiming(8.99),false);
  assert.equal(gun.aiming(9),true);
});

test("the draw survives any amount of slow turning, and a fast turn restarts it",t=>{
  const limit=pistolStats.turnRate*180/Math.PI;
  for(const way of [-1,1])for(const ticks of [1,2,3]){
    const turn=speed=>{
      const gun=equippedGun(t), point=thumb(gun);
      gun.press();
      for(let i=0;i<=120;i+=ticks)point(i/60,way*speed*i/60);
      return gun.aiming(2);
    };
    for(const speed of [20,90,.95*limit])assert.ok(turn(speed),`${speed} degrees a second`);
    for(const speed of [1.25*limit,2*limit,720])assert.ok(!turn(speed),`${speed} degrees a second`);
  }
});

test("no turn is both slow enough for the pistol and fast enough for the gloves",async t=>{
  const {AttackCircle}=await rules.load("/src/whirlwind.ts");
  let spins=0, draws=0;
  for(let speed=0;speed<=900;speed+=20){
    const gun=equippedGun(t), point=thumb(gun), circle=new AttackCircle();
    gun.press();
    let whirled=false;
    for(let i=0;i<=120;i++){
      const a=speed*i/60*Math.PI/180;
      point(i/60,speed*i/60);
      if(circle.sample(Math.cos(a),Math.sin(a),i*1000/60))whirled=true;
    }
    const drawn=gun.aiming(2);
    assert.ok(!(whirled && drawn),`${speed} degrees a second does both`);
    spins+=whirled;draws+=drawn;
  }
  assert.ok(spins && draws);
});

test("a staggering hit loses the charge and a thrown rock does not",t=>{
  const gun=equippedGun(t), point=thumb(gun);
  gun.press();
  point(0,0);
  point(1.5,20);
  const {f}=gun, health=rules.healthOf(f);
  // A thrown rock hurts without breaking the aim.
  rules.wound(f,1,v(0,0,1),0,{strength:.5,staggers:false});
  assert.ok(rules.healthOf(f)<health && gun.holding);
  assert.equal(gun.drawRemaining(1.5),.5);
  rules.wound(f,1,v(0,0,1),0,{strength:.5});
  point(1.6,20);
  assert.equal(gun.holding,false);
  assert.equal(gun.aiming(2),false);
});

test("a quick circle with a charged pistol keeps the shot and never starts the gloves",async t=>{
  const gun=equippedGun(t), point=thumb(gun);
  gun.f=newRun(["wheellock","gale-gloves"]);
  const {Hands}=await rules.load("/src/hands.ts");
  const hands=new Hands({yaw:0,heading:(x,y)=>Math.atan2(-x,-y)},()=>gun.f);
  const circle=from=>{
    for(let i=0;i<=30;i++){
      const a=i/30*2*Math.PI;
      gun.at(from+i/60);
      hands.trace(Math.cos(a),Math.sin(a),(from+i/60)*1000);
      for(const act of hands.acts.splice(0))gun.act(act);
    }
  };
  gun.press();
  point(0,0);
  assert.ok(gun.aiming(2));
  circle(2);
  gun.act({k:"whirl",way:1});
  assert.ok(gun.holding && gun.aiming(2.5) && !rules.Whirling.has(gun.f));
  // The same circle during the charge belongs to the gloves.
  gun.cancel();
  hands.startCircle();
  gun.at(3);
  gun.press();
  circle(3);
  assert.ok(rules.Whirling.has(gun.f) && !rules.Drawing.has(gun.f));
});

test("draw indicator follows the held shot, stays full at aim and clears even on early release or cancellation",t=>{
  const gun=equippedGun(t);
  assert.equal(gun.drawRemaining(0),undefined);
  holdDirection(gun,1,0);
  assert.equal(gun.drawRemaining(1),pistolStats.holdSeconds);
  gun.release(1.25);
  assert.equal(gun.drawRemaining(1.25),undefined);
  holdDirection(gun,2,0);
  assert.equal(gun.drawRemaining(3),1);
  gun.cancel();
  assert.equal(gun.drawRemaining(3),undefined);
  holdDirection(gun,4,0);
  assert.equal(gun.drawRemaining(6),0);
  assert.equal(gun.drawRemaining(9),0);
  gun.release(9);
  assert.equal(gun.drawRemaining(9),undefined);
});

test("manual aim moves with the shooter, ignores the nearest foe and fires once along the sight",t=>{
  const gun=equippedGun(t,({root})=>root.position.clone().setY(1));
  foe(-.85);
  const across=foe(0,4), far=foe(0,9), hits=[];
  assert.ok(holdDirection(gun,0,0));
  gun.poseAt(5.5);
  gun.afterPose(5.5,()=>1,assert.fail);
  const muzzle=gun.sight.position.clone();
  rules.Position.x[gun.f]=1;
  gun.aim(-Math.PI/2);
  assert.equal(gun.poseAt(6).aim,-Math.PI/2);
  gun.afterPose(6,()=>1,assert.fail);
  assert.ok(gun.sight.position.x>muzzle.x+1.5);
  const bore=v(0,0,-1).applyQuaternion(gun.sight.quaternion);
  const start=gun.sight.position.clone();
  assert.ok(bore.x>.99);
  gun.release(6);
  gun.aim(0);
  let reports=0;
  for(const now of [6.01,6.06,6.2]){
    gun.poseAt(now);
    gun.afterPose(now,()=>1,()=>++reports);
    assert.equal(gun.sight.visible,false);
    gun.update(.1,now,(e,r)=>{
      assert.ok(r.direction.clone().normalize().distanceTo(bore)<1e-6);
      hits.push(e);
    });
  }
  assert.ok(gun.effects.root.position.distanceTo(start)<1e-6);
  assert.equal(reports,1);
  assert.deepEqual(hits,[across,far]);
});

test("release during the draw completes the lift and hits at point-blank range",t=>{
  const gun=equippedGun(t);
  holdDirection(gun,0,0);
  const drawAt=pistolStats.holdSeconds;
  gun.release(drawAt);
  gun.poseAt(drawAt+.2);
  gun.afterPose(drawAt+.2,()=>1,assert.fail);
  gun.poseAt(drawAt+.4);
  gun.afterPose(drawAt+.4,()=>1,()=>1);
  const hits=[], front=foe(-.35);
  foe(.35);
  gun.update(.001,drawAt+.401,e=>hits.push(e));
  assert.deepEqual(hits,[front]);
});

test("recovery follows the moving belt, seats the pistol, and releases the hand after one second",t=>{
  const gun=equippedGun(t,()=>gun.pose.grip);
  const weapon=gun.socket.children[0];
  let reports=0;
  // A late simulation tick must still give a full second after the actual shot.
  const fired=5.53125;
  const frame=age=>{
    gun.poseAt(fired+age);
    gun.afterPose(fired+age,()=>1,()=>++reports);
  };
  assert.ok(holdDirection(gun,0,0));
  gun.release(5.5);
  frame(0);
  assert.equal(gun.recovering,true);
  assert.equal(holdDirection(gun,fired+.1,0),false);
  frame(.35);
  assert.ok(gun.pose.reach>0 && gun.pose.reach<1);
  const {hip}=gun.rig;
  hip.rotation.y=1.2;
  hip.position.set(2,0,3);
  frame(.57);
  assert.ok(gun.pose.draw===1 && gun.pose.reach===0);
  assert.ok(weapon.position.y>.1 && weapon.position.z>.07);
  assert.ok(weapon.getWorldPosition(v()).distanceTo(gun.pose.grip)<.001);
  frame(.78);
  assert.equal(weapon.position.length(),0);
  assert.equal(weapon.quaternion.w,1);
  assert.deepEqual(weapon.scale.toArray(),[1,1,1]);
  assert.equal(gun.pose.draw,1);
  frame(.90);
  assert.ok(gun.pose.draw>0 && gun.pose.draw<1);
  frame(.999);
  assert.equal(gun.recovering,true);
  frame(1);
  assert.equal(gun.recovering,false);
  assert.ok(holdDirection(gun,fired+1,0));
  assert.equal(reports,1);
});

test("cover truncates the sight, the wake and the hit test at the same point",t=>{
  const gun=equippedGun(t), enemies=[foe(-5),foe(-12)], hits=[];
  const weapon=gun.socket.children[0];
  assert.ok(holdDirection(gun,0,0));
  gun.poseAt(5.5);
  gun.afterPose(5.5,()=>.5,assert.fail);
  const sightLength=gun.sight.material.uniforms.span.value;
  assert.ok(sightLength>7 && sightLength<8.1);
  gun.release(5.5);
  gun.poseAt(5.51);
  gun.afterPose(5.51,()=>.5,origin=>{
    assert.equal(weapon.scale.y,1.3);
    assert.ok(weapon.scale.x>weapon.scale.y);
    assert.ok(weapon.getWorldPosition(v()).distanceTo(v(0,1,0))<.001);
    assert.ok(origin.z<-.6);
  });
  assert.equal(gun.effects.span.value,sightLength);
  gun.update(.2,5.71,e=>hits.push(e));
  assert.deepEqual(hits,[enemies[0]]);
  gun.reset();
  assert.equal(gun.effects.root.visible,false);
  assert.equal(holdDirection(gun,6,0),false);
});

// Plays whole ticks, with a pistol that has just been fired.
function afterShot(gifts=[]){
  const f=newRun(["wheellock",...gifts],"answers",{alone:true});
  const tick=(...acts)=>rules.advance([{...rules.idle(),acts}]);
  const wait=(seconds,...acts)=>{for(let i=0;i<Math.round(seconds*60);i++)tick(...acts);};
  const aim={k:"hold",x:0,y:-1,heading:0}, lift={k:"lift",fired:true};
  tick({k:"press"},aim);
  wait(pistolStats.holdSeconds+.1,aim);
  assert.ok(rules.pistolAiming(f));
  const fire=()=>{
    while(!rules.pistolRecovering(f))tick();
    return rules.now;
  };
  return {f,tick,wait,aim,lift,fire,swinging:()=>rules.swingOf(f)>=0,holding:()=>rules.Drawing.has(f)};
}

test("a flick before the recoil has passed is kept, and the last one counts",()=>{
  for(const early of [true,false]){
    const g=afterShot();
    g.tick(g.lift);
    if(early)g.tick({k:"strike",heading:.4},g.lift);
    const at=g.fire();
    assert.ok(!g.swinging());
    if(!early)g.tick({k:"strike",heading:2},g.lift);
    g.tick({k:"strike",heading:.9});
    g.tick({k:"aim",heading:1.1});
    while(!g.swinging()){g.tick();assert.ok(rules.now-at<.25,"the swing was lost");}
    assert.ok(rules.now-at>=pistolStats.recoilSeconds-1e-9);
    assert.ok(Math.abs(rules.Sword.aim[g.f]-1.1)<1e-6);
    assert.ok(g.holding());
  }
});

test("a swing while the pistol is put away starts at once, and both hands are back for the cut",()=>{
  const g=afterShot();
  g.tick(g.lift);
  const at=g.fire();
  g.wait(.3);
  g.tick({k:"strike",heading:.5},g.lift);
  assert.ok(g.swinging() && g.holding());
  while(g.holding()){g.tick();assert.ok(rules.swingOf(g.f)<.3);}
  assert.ok(rules.now-at<.8);
  assert.ok(g.swinging());
});

test("a leap right after the shot leaves the pistol to the free hand",()=>{
  const g=afterShot();
  g.tick(g.lift);
  g.fire();
  g.tick({k:"leap"});
  assert.ok(rules.Leaping.has(g.f) && g.holding());
  g.wait(.7);
  assert.ok(!g.holding());
  // Before the shot, a leap still calls it off.
  const h=afterShot();
  h.tick({k:"leap"});
  assert.ok(rules.Leaping.has(h.f) && !h.holding());
});

test("a thumb that stays down begins the next draw once the pistol is home",()=>{
  for(const held of [true,false]){
    const g=afterShot();
    g.tick(g.lift);
    const at=g.fire();
    g.wait(.3);
    g.tick({k:"press"},g.aim,{k:"strike",heading:0});
    if(!held)g.tick(g.lift);
    while(rules.pistolRecovering(g.f))g.tick();
    assert.equal(g.holding(),held);
    if(!held)continue;
    const home=rules.now;
    assert.ok(home-at<pistolStats.recoverySeconds);
    // The thumb never moves again.
    while(!rules.pistolAiming(g.f)){g.tick();assert.ok(rules.now-home<2.1);}
    assert.ok(rules.now-home>1.9);
  }
});

test("bombs and Whirlwind wait for the hand that holds the pistol",()=>{
  const g=afterShot(["cinder-bombs","gale-gloves"]), {f}=g;
  g.tick(g.lift);
  g.fire();
  g.tick({k:"whirl",way:1});
  assert.ok(!rules.Whirling.has(f));
  g.tick({k:"leap"});
  g.tick({k:"strike",heading:0});
  while(rules.pistolRecovering(f)){assert.ok(!rules.BombCast.has(f));g.tick();}
  assert.ok(rules.BombCast.has(f) || g.swinging(),"the attack was lost");
});

test("the lift is heard however many samples of the thumb came with it",async()=>{
  const {Hands}=await rules.load("/src/hands.ts");
  const g=afterShot(), controls={movement:way=>way.set(0,0),blade:v(),jumpHeld:false};
  const hands=new Hands({yaw:0,view:()=>({eye:[0,9,9],look:[0,0,0],fov:46,aspect:1.6,yaw:0}),heading:(x,y)=>Math.atan2(-x,-y)},()=>g.f);
  for(let i=0;i<40;i++){
    hands.trace(.02*i,-1,2000+i);
    hands.refineAim(.02*i,-1);
  }
  hands.lift(true);
  const {acts}=hands.read(controls);
  assert.deepEqual(acts.map(({k})=>k),["hold","aim","lift"]);
  assert.equal(acts[0].x,.78);
  g.tick(...acts);
  assert.equal(rules.Drawing.released[g.f],1);
  // More than the room takes at once is told over several ticks.
  for(let i=0;i<20;i++)hands.lift(true);
  assert.deepEqual([1,2,3].map(()=>hands.read(controls).acts.length),[12,8,0]);
});

test("the small ones and what they throw leave the pistol in his hand, and anyone bigger takes it",async()=>{
  const {bestiary}=await rules.load("/src/bestiary.ts");
  const forms={monkey:"small",wolf:"small",hyena:"small",goat:"medium",bull:"large"};
  for(const [species,size] of Object.entries(forms)){
    const g=afterShot(), form=bestiary.findIndex(b=>b.species===species), by=rules.addEnemy(form,0,-5);
    assert.equal(bestiary[form].sizeClass,size);
    const hit=how=>{
      rules.clearHits();
      rules.strikeHero(g.f,by,1,v(0,0,-1),0,how);
      rules.hurtFighters();
      rules.clearHits();
    };
    const health=rules.healthOf(g.f);
    hit({strength:.64});
    assert.ok(rules.healthOf(g.f)<health);
    assert.equal(g.holding(),size==="small",species);
    if(size!=="small")continue;
    assert.ok(rules.pistolAiming(g.f));
    // It still fires.
    g.tick(g.lift);
    g.fire();
  }
});

// What the left hand does while a press is held, tick by tick.
function charge(g,seconds,before=()=>[]){
  const seen=[], clicks=[];
  rules.listen(name=>{if(name==="cocked")clicks.push(rules.now);});
  const from=rules.now;
  try{
    g.tick({k:"press"},g.aim,...before(0));
    for(let i=1;i<seconds*60;i++){g.tick(g.aim);seen.push({at:rules.now-from,grasp:rules.Gait.grasp[g.f],swing:g.swinging()});}
  }finally{rules.listen();}
  return {seen,clicks:clicks.map(at=>at-from)};
}
function rested(){
  const g=afterShot();
  g.tick({k:"lift",fired:false});
  g.wait(.5);
  assert.equal(rules.Gait.grasp[g.f],0);
  return g;
}

test("the hand goes to the pistol, and the lock clicks once before the draw",()=>{
  const g=rested(), {seen,clicks}=charge(g,1.98,()=>[{k:"strike",heading:0}]);
  // Nobody is near.
  assert.ok(seen.every(s=>!s.swing));
  assert.ok(seen.findLast(s=>s.at<1.75).grasp===1);
  assert.equal(clicks.length,1);
  assert.ok(clicks[0]>1.7 && clicks[0]<1.85);
  // It is let go: the hand goes back to the sword.
  g.tick({k:"lift",fired:true});
  g.wait(.3);
  assert.ok(!g.holding() && rules.Gait.grasp[g.f]===0);
});

test("a click never moves the hand, and a sudden turn sends the arm back to the front",()=>{
  const g=rested();
  g.tick({k:"press"},g.aim);
  g.tick(g.lift);
  for(let i=0;i<30;i++){g.tick();assert.equal(rules.Gait.grasp[g.f],0);}
  charge(g,1.5);
  assert.equal(rules.Gait.grasp[g.f],1);
  assert.ok(rules.Gait.sweep[g.f]>.6);
  g.tick({k:"hold",x:0,y:1,heading:Math.PI});
  g.wait(.35);
  assert.ok(rules.Gait.sweep[g.f]<.35);
});

// ---- How he handles it
// Alone in the field, but for whoever is asked for.
function handled(species,distance=0,{gifts}={}){
  const g=afterShot(gifts);
  g.tick({k:"lift",fired:false});
  g.wait(.5);
  for(const e of rules.living.enemies.list())rules.destroy(e);
  g.tick();
  const at=rules.Position.at(g.f);
  if(species)g.foe=rules.addEnemy(forms.findIndex(b=>b.species===species),at.x,at.z-distance);
  const place={x:at.x,z:at.z-distance};
  // The enemy stays where it is.
  g.play=(seconds,...acts)=>{
    const seen=[];
    for(let i=0;i<Math.round(seconds*60);i++){
      if(g.foe)rules.Position.at(g.foe).set(place.x,0,place.z);
      g.tick(...i ? acts.filter(a=>a.k==="hold") : acts);
      seen.push({swing:g.swinging(),phase:rules.Swinging.phase[g.f],grasp:rules.Gait.grasp[g.f],slip:rules.Gait.slip[g.f],pose:{...rules.pistolPose(g.f)}});
    }
    return seen;
  };
  g.press=[{k:"press"},g.aim,{k:"strike",heading:0}];
  return g;
}

test("with nobody near, a hold draws the pistol at once and a click swings when it is let go",()=>{
  const held=handled(), seen=held.play(1.5,...held.press);
  assert.ok(seen.every(t=>!t.swing));
  const at=seen.findIndex(t=>t.grasp===1)/60;
  assert.ok(at>.2 && at<.45,`${at}`);
  held.play(1/60,{k:"lift",fired:true});
  assert.ok(held.play(1).every(t=>!t.swing),"letting go halfway does nothing else");
  assert.equal(rules.Gait.grasp[held.f],0);

  const clicked=handled();
  assert.ok(clicked.play(.1,...clicked.press).every(t=>!t.swing));
  assert.ok(clicked.play(.1,{k:"lift",fired:true})[0].swing);
  assert.ok(!clicked.holding());

  const full=handled();
  full.play(pistolStats.holdSeconds+.1,...full.press);
  assert.ok(rules.pistolAiming(full.f));
});

test("how far is near depends on how fast each kind of enemy is",()=>{
  // The furthest that each could be and still walk into the swing.
  const arrives={bull:7.2,"wolf":6.2,"crocodile":5.2,"goat":4.2,"hyena":4.3};
  for(const [species,distance] of Object.entries(arrives)){
    const near=handled(species,distance+1);
    assert.ok(near.play(.1,...near.press)[0].swing,species);
    const far=handled(species,16);
    assert.ok(far.play(1,...far.press).every(t=>!t.swing),species);
  }
  const first=species=>[...Array(60)].findIndex((_,i)=>{const g=handled(species,6+i*.25);return !g.play(1/60,...g.press)[0].swing;});
  assert.ok(first("bull")>first("crocodile"));
});

test("with somebody near, the hand leaves the sword as soon as the cut is done",async()=>{
  const {cutEnd}=await rules.load("/src/motion.ts");
  const g=handled("crocodile",5), seen=g.play(1.9,...g.press), from=seen.findIndex(t=>t.grasp>0);
  assert.ok(seen[0].swing);
  // The sword is still coming to rest by then.
  assert.ok(from>.4*60 && from<.6*60 && seen[from].swing && seen[from].phase>cutEnd,`${from}`);
});

test("unsteady aim makes the hand slip, and a blow knocks it away",()=>{
  const g=handled(), cues=[];
  g.play(1,...g.press);
  rules.listen(name=>cues.push(name));
  try{
    const turned={k:"hold",x:1,y:0,heading:-Math.PI/2};
    g.play(1/60,turned);
    assert.ok(g.play(.12,turned).at(-1).slip>.9);
    assert.ok(g.holding());
    assert.ok(rules.Gait.sweep[g.f]<.4,"back towards the front");
    const after=g.play(.6,turned).at(-1);
    assert.ok(after.slip===0 && after.grasp===1);
    assert.deepEqual(cues.filter(c=>c.startsWith("pistol")),["pistolSlipped"]);
    const by=rules.addEnemy(forms.findIndex(b=>b.species==="bull"),0,-5);
    rules.clearHits();rules.strikeHero(g.f,by,1,v(0,0,-1),0,{strength:.64});rules.hurtFighters();rules.clearHits();rules.destroy(by);
    assert.ok(!g.holding());
    const thrown=g.play(.7);
    assert.ok(Math.max(...thrown.map(t=>t.pose.knock ?? 0))>.95);
    assert.equal(thrown.at(-1).pose.knock ?? 0,0);
    assert.equal(cues.filter(c=>c==="pistolLost").length,1);
  }finally{rules.listen();}
});

test("circling for the gloves goes straight into the spin",()=>{
  const g=handled(undefined,0,{gifts:["gale-gloves"]});
  g.play(1,...g.press);
  g.play(1/60,{k:"hold",x:1,y:0,heading:-Math.PI/2});
  assert.equal(rules.Gait.slip[g.f],0);
  g.play(1/60,{k:"whirl",way:1});
  assert.ok(rules.Whirling.has(g.f) && !g.holding());
});

test("the arm goes round for the whole of the charge, and is on the grip before the draw",()=>{
  for(const [species,distance] of [[undefined,0],["crocodile",5]]){
    const g=handled(species,distance), {holdSeconds,coilSeconds}=pistolStats;
    const sweep=[];
    let last=new Vector3(), still=0;
    for(let i=0;i<holdSeconds*60;i++){
      const [t]=g.play(1/60,...i ? [g.aim] : g.press);
      sweep.push(rules.Gait.sweep[g.f]);
      // Whoever was cut at would hit him before the draw.
      if(g.foe && i>30 && !t.swing){rules.destroy(g.foe);g.foe=undefined;}
      if(t.grasp===1 && i<(holdSeconds-coilSeconds)*60-1)assert.ok(sweep.at(-1)>sweep.at(-2),`it stops at ${i}`);
      const palm=supportPalm(rules.rigOf(g.f),new Vector3()).sub(rules.Position.at(g.f)), speed=palm.distanceTo(last)*60;
      if(i>10 && !t.swing){
        assert.ok(speed<14,`the hand jumps at ${i}: ${speed.toFixed(1)} m/s`);
        still=speed<.12 ? still+1 : 0;
        assert.ok(still<8,`nothing moves at ${i}`);
      }
      last=palm;
    }
    assert.ok(sweep[Math.round((holdSeconds-coilSeconds)*60)+1]>.97);
  }
});

test("while he feels for the grip his elbow stays behind his chest, the way an arm bends",()=>{
  const g=handled(), rig=rules.rigOf(g.f);
  let seen=0;
  for(let i=0;i<150;i++){
    g.play(1/60,...i ? [g.aim] : g.press);
    if(rules.Gait.sweep[g.f]<.9 || !rules.Drawing.has(g.f) || rules.Drawing.drawAt[g.f]<=rules.now)continue;
    rig.root.updateMatrixWorld(true);
    const own=p=>rig.spine.worldToLocal(p), at=n=>own(n.localToWorld(v()));
    const elbow=at(rig.forearms[0]), middle=at(rig.arms[0]).add(own(supportPalm(rig,v()))).multiplyScalar(.5);
    const points=elbow.sub(middle).normalize();
    assert.ok(points.z>.35,`it points ${points.z.toFixed(2)} back at ${i}`);
    seen++;
  }
  assert.ok(seen>20);
});

test("the riding cape lies over the arm that reaches back under it, and leaves the forearm in view",async t=>{
  const {RidingCape}=await rules.load("/src/ridingCape.ts");
  const g=handled(), rig=rules.rigOf(g.f), hero=new Figure(false,0), {bones}=hero.hero, cape=new RidingCape(hero);
  t.after(()=>hero.dispose());
  hero.wearCape(cape);
  cape.hang.reaching=true;
  const node=hero.root.getObjectByName("cape"), {center,rewardChart:chart}=cape.mesh.geometry.attributes, p=v(), q=new Vector2();
  const cell=p=>Math.round(p.x*40)+","+Math.round(p.y*40);
  // As the camera sees him: from behind and high up.
  const seen=p=>p.set(p.x,.55*p.y-.835*p.z,.835*p.y+.55*p.z);
  let met=0, bare=0, hidden=0;
  for(let i=0;i<150;i++){
    g.play(1/60,...i ? [g.aim] : g.press);
    skeletons.writePose(bones,skeletons.readPose(rig.bones,new Float64Array(bones.joints.length*skeletons.poseSize)));
    hero.root.position.copy(rig.root.position);
    hero.root.quaternion.copy(rig.root.quaternion);
    hero.wear();
    hero.root.updateMatrixWorld(true);
    cape.hang.update(1+i/60);
    // Until the hand comes off his hip with the pistol.
    if(i<102 || i>132 || i%3)continue;
    const back=new Map();
    for(let j=0;j<center.count;j+=3){
      cape.hang.sample(p.fromBufferAttribute(center,j),q.set(chart.getX(j),chart.getY(j)));
      seen(node.localToWorld(p));
      back.set(cell(p),Math.max(back.get(cell(p)) ?? -Infinity,p.z));
    }
    // Along the arm, as thick as the sleeve is.
    const joints=[hero.arms[0].node,hero.forearms[0].node].map(n=>n.getWorldPosition(v()));
    joints.push(hero.forearms[0].node.localToWorld(v(0,-.2,0)));
    for(const k of [0,1])for(let s=.2;s<1;s+=.1){
      const at=joints[k].clone().lerp(joints[k+1],s);
      seen(at);
      const cloth=back.get(cell(at));
      if(cloth===undefined)continue;
      met++;
      if(cloth<at.z+.07)bare++;
      if(k && cloth>at.z)hidden++;
    }
  }
  assert.ok(met>40 && bare<.06*met,`${bare} of ${met} places show`);
  // His elbow is out to the side, so the forearm and the hand stay in view.
  assert.equal(hidden,0);
});

test("the arm that is left with the sword bends the same natural way, whatever he did before",()=>{
  const ends=[];
  for(const cuts of [0,1,2]){
    const g=handled(), rig=rules.rigOf(g.f);
    for(let i=0;i<cuts;i++){g.play(.05,{k:"strike",heading:0});g.play(1.5);}
    let last, aimed;
    for(let i=0;i<220;i++){
      g.play(1/60,...i ? [g.aim] : g.press);
      const pose=rules.pistolPose(g.f);
      rig.root.updateMatrixWorld(true);
      const own=p=>rig.spine.worldToLocal(p), shoulder=own(rig.arms[1].getWorldPosition(v())), hand=own(rig.forearms[1].localToWorld(rig.hold.clone()));
      const elbow=own(rig.forearms[1].getWorldPosition(v())).sub(shoulder.lerp(hand,.5)).normalize();
      if(pose?.draw===1 && pose.sweep>.2)assert.ok(elbow.z>-.05,`forwards at ${i}: ${elbow.z.toFixed(2)}`);
      if(last && pose?.lead>.99){
        assert.ok(elbow.x>-.10,`into the ribs at ${i}: ${elbow.x.toFixed(2)}`);
        assert.ok(elbow.distanceTo(last)<.05,`it snaps at ${i}`);
        aimed=elbow;
      }
      last=elbow;
    }
    ends.push(aimed);
  }
  for(const end of ends)assert.ok(end.distanceTo(ends[0])<.03);
});

test("his body leans away from the arm that goes round, and his eyes stay on the target",()=>{
  const g=handled(), rig=rules.rigOf(g.f), up=v(), seen=[];
  for(let i=0;i<200;i++){
    g.play(1/60,...i ? [g.aim] : g.press);
    const pose=rules.pistolPose(g.f);
    if(!pose)continue;
    rig.root.updateMatrixWorld(true);
    up.set(0,1,0).transformDirection(rig.spine.matrixWorld);
    seen.push({sweep:pose.sweep,lead:pose.lead,side:up.x,ahead:-up.z,height:rig.hip.position.y,level:v(0,1,0).transformDirection(rig.head.matrixWorld).y});
  }
  const near=s=>seen.filter(t=>!t.lead && Math.abs(t.sweep-s)<.03), out=near(.22)[0], behind=near(.72)[0], grip=near(1).at(-1), aims=seen.at(-1);
  assert.ok(out.side>.18 && out.ahead<.25,JSON.stringify(out));
  assert.ok(behind.side>.15 && behind.ahead>.28,JSON.stringify(behind));
  assert.ok(grip.height<out.height-.05 && aims.height>grip.height+.02,JSON.stringify([out,grip,aims]));
  assert.ok(Math.abs(aims.side)<.15);
  for(const t of seen)assert.ok(t.level>.8,JSON.stringify(t));
});

test("the arm that takes the pistol stays outside his body, from the reach to the aim",()=>{
  const hero=new Figure(false,0), widest=new Map();
  let shape;hero.spine.node.traverse(n=>{shape??=n.geometry?.getAttribute("center");});
  // How far his trunk goes out, by height and direction.
  const place=p=>`${Math.round(p.y*25)}:${Math.floor((Math.atan2(p.x,p.z)/Math.PI+1)*12)}`;
  for(let i=0;i<shape.count;i++){const p=v().fromBufferAttribute(shape,i), k=place(p);widest.set(k,Math.max(widest.get(k)??0,Math.hypot(p.x,p.z)));}
  hero.dispose();
  for(const cuts of [0,1]){
    const g=handled(), rig=rules.rigOf(g.f);
    for(let i=0;i<cuts;i++){g.play(.05,{k:"strike",heading:0});g.play(1.5);}
    let met=0;
    for(let i=0;i<170;i++){
      g.play(1/60,...i ? [g.aim] : g.press);
      const pose=rules.pistolPose(g.f);
      if(!pose || pose.draw<1 || pose.sweep<.6)continue;
      rig.root.updateMatrixWorld(true);
      const elbow=rig.forearms[0].getWorldPosition(v()), palm=supportPalm(rig,v());
      for(const along of [0,.25,.5,.75,1]){
        const p=rig.spine.worldToLocal(elbow.clone().lerp(palm,along)), trunk=widest.get(place(p));
        if(trunk===undefined)continue;
        met++;
        const room=Math.hypot(p.x,p.z)-trunk;
        assert.ok(room>.05,`${room.toFixed(3)} at ${i}, ${along} along the forearm, after ${cuts} cuts`);
      }
    }
    assert.ok(met>200,`${met}`);
  }
});
