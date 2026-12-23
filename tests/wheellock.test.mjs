import assert from "node:assert/strict";
import { after, before, test } from "node:test";
import { Group, Texture, TextureLoader, Vector3 } from "three";
import { createServer } from "vite";

let server, pistolStats, PistolRound, Wheellock;
before(async()=>{
  server=await createServer({server:{middlewareMode:true,hmr:false,ws:false,watch:null},appType:"custom"});
  ({pistolStats,PistolRound,Wheellock}=await server.ssrLoadModule("/src/wheellock.ts"));
});
after(async()=>{await server?.close();});

const v=(x=0,y=0,z=0)=>new Vector3(x,y,z);
function foe(z,x=0){
  const root=new Group();
  root.position.set(x,0,z);
  return {fig:{root,form:2}};
}

test("a normal reward draw offers the pistol until it is claimed",async()=>{
  const {drawRewards,rewards}=await server.ssrLoadModule("/src/bossRewards.ts");
  const owned=new Set(rewards.filter(r=>r.id!=="wheellock").map(r=>r.id));
  assert.deepEqual(drawRewards(owned).map(r=>r.id),["wheellock"]);
  owned.add("wheellock");
  assert.deepEqual(drawRewards(owned),[]);
});

test("one ball pierces the line once per target, even across long frames and enemy removal",()=>{
  const front=foe(-3), middle=foe(-4), rear=foe(-8), side=foe(-6,1.7), behind=foe(2), beyond=foe(-10.1);
  const enemies=[front,middle,rear,side,behind,beyond];
  const round=new PistolRound(v(0,1,0),v(0,0,-1),10,12);
  const hits=[];
  function hit(e,r){
    hits.push(e);
    assert.equal(r.strike,12);
    if(e===front)enemies.splice(enemies.indexOf(e),1);
  }
  assert.equal(round.advance(4/pistolStats.speed,enemies,hit),true);
  assert.deepEqual(hits,[front,middle]);
  assert.equal(round.advance(.15,enemies,hit),false);
  assert.deepEqual(hits,[front,middle,rear]);
  assert.equal(pistolStats.damage,2);
});

test("a shot respects cover and hits the Chimera only once across overlapping parts",async t=>{
  t.mock.method(TextureLoader.prototype,"load",()=>new Texture());
  const {Chimera}=await server.ssrLoadModule("/src/chimera.ts");
  const boss=new Chimera();
  t.after(()=>boss.dispose());
  const fire=limit=>new PistolRound(v(0,1.5,8),v(0,-.07,-1),limit,18);
  const blocked=fire(2);
  blocked.advance(1,[],assert.fail);
  assert.equal(blocked.chimeraContact(boss),undefined);
  const round=fire(16);
  let hits=0, flying;
  do{
    flying=round.advance(1/120,[],assert.fail);
    if(round.chimeraContact(boss))hits++;
  }while(flying);
  assert.equal(hits,1);
});

test("a shot reaches the low Centipede and cannot hit its new halves again",async t=>{
  t.mock.method(TextureLoader.prototype,"load",()=>new Texture());
  const {CentipedeBoss}=await server.ssrLoadModule("/src/centipede.ts");
  const {blastBlow}=await server.ssrLoadModule("/src/cinderBombs.ts");
  const actor=new CentipedeBoss(v(),0);
  t.after(()=>actor.dispose());
  const round=new PistolRound(v(0,1.5,4),v(0,-.07,-1),16,23);
  round.advance(5/pistolStats.speed,[],assert.fail);
  const hits=round.centipedeContacts(actor);
  assert.equal(hits.length,1);
  const {blow,patch}=blastBlow(round.origin,hits[0].point);
  actor.damage(hits[0],pistolStats.damage,blow,patch,patch,round.strike,"slam");
  assert.equal(actor.bodies.length,2);
  assert.equal(actor.hp,actor.maximum-2);
  round.advance(1,[],assert.fail);
  assert.deepEqual(round.centipedeContacts(actor),[]);
});

test("a diagonal shot doubles its lateral reach without hitting ahead of the ball",()=>{
  const direction=v(.6,0,-.8), across=v(.8,0,.6);
  function target(distance,offset){
    const p=direction.clone().multiplyScalar(distance).addScaledVector(across,offset);
    return foe(p.z,p.x);
  }
  // A size-one target previously registered within .55 on each side.
  const left=target(4,-1.099), right=target(4,1.099), ahead=target(6.6,0);
  const enemies=[left,right,target(4,-1.101),target(4,1.101),ahead];
  const round=new PistolRound(v(),direction,10,1), hits=[];
  round.advance(6/pistolStats.speed,enemies,e=>hits.push(e));
  assert.deepEqual(hits,[left,right]);
  round.advance(1/pistolStats.speed,enemies,e=>hits.push(e));
  assert.deepEqual(hits,[left,right,ahead]);
});

function holdDirection(gun,now,yaw){
  if(!gun.press())return false;
  gun.sampleHold(now,-Math.sin(yaw),-Math.cos(yaw));
  gun.aim(yaw);
  return true;
}

test("either sword guard settles into a straight shoulder-height aim down the barrel",async t=>{
  const {Figure}=await server.ssrLoadModule("/src/figures.ts");
  t.mock.method(TextureLoader.prototype,"load",()=>new Texture());
  const hero=new Figure(false,0);
  t.after(()=>hero.dispose());
  const gun=new Wheellock(hero), weapon=gun.socket.children[0];
  gun.equip();
  for(const side of [-1,1]){
    const yaw=side*.8;
    hero.root.rotation.y=yaw;
    assert.ok(holdDirection(gun,-pistolStats.holdSeconds,yaw));
    const pistol=gun.poseAt(1);
    hero.animate(1,0,-1,side,0,{phase:0,lean:0,bank:0,travelAngle:0,carry:0,brace:0,wheelGuard:true,pistol});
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

function equippedGun(supportPalm=p=>p.set(0,1,0)){
  const root=new Group(), hip=new Group(), thigh=new Group();
  thigh.name="thigh-left";hip.add(thigh);root.add(hip);
  const gun=new Wheellock({root,bones:[{node:hip}],supportPalm});
  gun.equip();
  return gun;
}

test("the draw needs a continuous two-second hold and never fires on its own",()=>{
  const gun=equippedGun();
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

test("a centered stick waits for direction and returning to center discards partial progress",()=>{
  const gun=equippedGun();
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

test("the draw allows jitter across the angle wrap and unlocks free steering once steady",()=>{
  const gun=equippedGun();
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

test("large turns, slow circles and repeated wiggling restart the entire hold",()=>{
  const gun=equippedGun();
  gun.press();
  const point=(t,degrees)=>{
    const a=degrees*Math.PI/180;
    gun.sampleHold(t,Math.cos(a),Math.sin(a));
  };
  point(0,0);
  point(1.75,16);
  assert.equal(gun.drawRemaining(1.75),2);
  for(let i=0;i<=72;i++){
    point(2+i*.1,i*5);
    assert.equal(gun.aiming(2+i*.1),false);
  }
  for(let i=0;i<=10;i++){
    point(10+i*.5,i%2?90:-90);
    assert.equal(gun.drawRemaining(10+i*.5),2);
  }
  assert.equal(gun.aiming(16.99),false);
  assert.equal(gun.aiming(17),true);
});

test("draw indicator follows the held shot, stays full at aim and clears even on early release or cancellation",()=>{
  const gun=equippedGun();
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

test("manual aim moves with the shooter, ignores the nearest foe and fires once along the sight",()=>{
  const gun=equippedGun(p=>p.copy(gun.hero.root.position).setY(1));
  const near=foe(-.85), across=foe(0,4), far=foe(0,9), enemies=[near,across,far];
  const hits=[];
  assert.ok(holdDirection(gun,0,0));
  gun.poseAt(5.5);
  gun.afterPose(5.5,()=>1,assert.fail);
  const muzzle=gun.sight.position.clone();
  gun.hero.root.position.x=1;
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
    gun.update(.1,now,enemies,(e,r)=>{
      assert.ok(r.direction.clone().normalize().distanceTo(bore)<1e-6);
      hits.push(e);
    });
  }
  assert.ok(gun.effects.root.position.distanceTo(start)<1e-6);
  assert.equal(reports,1);
  assert.deepEqual(hits,[across,far]);
});

test("release during the draw completes the lift and hits at point-blank range",()=>{
  const gun=equippedGun();
  holdDirection(gun,0,0);
  const drawAt=pistolStats.holdSeconds;
  gun.release(drawAt);
  gun.poseAt(drawAt+.2);
  gun.afterPose(drawAt+.2,()=>1,assert.fail);
  gun.poseAt(drawAt+.4);
  gun.afterPose(drawAt+.4,()=>1,()=>1);
  const hits=[], front=foe(-.35), rear=foe(.35);
  gun.update(.001,drawAt+.401,[front,rear],e=>hits.push(e));
  assert.deepEqual(hits,[front]);
});

test("recovery follows the moving belt, seats the pistol, and releases the hand after one second",()=>{
  const gun=equippedGun(p=>p.copy(gun.pose.grip));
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
  gun.socket.parent.rotation.y=1.2;
  gun.socket.parent.position.set(2,0,3);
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

test("cover truncates the sight, the wake and the hit test at the same point",()=>{
  const gun=equippedGun(), enemies=[foe(-5),foe(-12)], hits=[];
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
    return 1;
  });
  assert.equal(gun.effects.span.value,sightLength);
  gun.update(.2,5.71,enemies,e=>hits.push(e));
  assert.deepEqual(hits,[enemies[0]]);
  gun.reset();
  assert.equal(gun.effects.root.visible,false);
  assert.equal(holdDirection(gun,6,0),false);
});
