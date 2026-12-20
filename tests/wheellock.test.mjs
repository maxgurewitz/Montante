import assert from "node:assert/strict";
import { after, before, test } from "node:test";
import { Group, Texture, TextureLoader, Vector3 } from "three";
import { createServer } from "vite";

let server, pistolTarget, pistolStats, PistolRound, Wheellock;
before(async()=>{
  server=await createServer({server:{middlewareMode:true,hmr:false,ws:false,watch:null},appType:"custom"});
  ({pistolTarget,pistolStats,PistolRound,Wheellock}=await server.ssrLoadModule("/src/wheellock.ts"));
});
after(async()=>{await server?.close();});

const v=(x=0,y=0,z=0)=>new Vector3(x,y,z);
function foe(z,x=0){
  const root=new Group();
  root.position.set(x,0,z);
  return {fig:{root,form:2}};
}

test("the pistol is available on the study cloth only",async()=>{
  const {drawRewards,rewards}=await server.ssrLoadModule("/src/bossRewards.ts");
  assert.ok(rewards.some(r=>r.id==="wheellock"));
  const others=new Set(rewards.filter(r=>r.id!=="wheellock").map(r=>r.id));
  assert.deepEqual(drawRewards(others,"wheellock"),[]);
});

test("only a distant nearest enemy in the requested direction triggers a draw",()=>{
  const far=foe(-7), near=foe(1), side=foe(0,5);
  assert.equal(pistolTarget(v(),0,[]),undefined);
  assert.equal(pistolTarget(v(),0,[far,near]),undefined);
  assert.equal(pistolTarget(v(),0,[far,side]),undefined);
  assert.equal(pistolTarget(v(),-Math.PI/2,[far,side]),side);
  assert.equal(pistolTarget(v(),0,[foe(-pistolStats.range-1)]),undefined);
  assert.equal(pistolTarget(v(),pistolStats.cone-.01,[far]),far);
  assert.equal(pistolTarget(v(),pistolStats.cone+.01,[far]),undefined);
});

test("the wheellock reaches a third closer without changing its far limit",()=>{
  const near=3.8*2/3, edge=foe(-near), closer=foe(-3), far=foe(-16);
  assert.equal(pistolTarget(v(),0,[edge]),edge);
  assert.equal(pistolTarget(v(),0,[closer,far]),closer);
  assert.equal(pistolTarget(v(),0,[closer,foe(-near+.001)]),undefined);
  assert.equal(pistolTarget(v(),0,[far]),far);
  assert.equal(pistolTarget(v(),0,[foe(-16.001)]),undefined);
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

test("either sword guard settles into a straight shoulder-height aim down the barrel",async t=>{
  const {Figure}=await server.ssrLoadModule("/src/figures.ts");
  t.mock.method(TextureLoader.prototype,"load",()=>new Texture());
  const hero=new Figure(false,0);
  t.after(()=>hero.dispose());
  const gun=new Wheellock(hero), weapon=gun.socket.children[0];
  gun.equip();
  for(const side of [-1,1])for(const range of [2.54,5,15]){
    const yaw=side*.8;
    hero.root.rotation.y=yaw;
    assert.ok(gun.begin(0,yaw,[foe(-range*Math.cos(yaw),-range*Math.sin(yaw))]));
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

test("moving during the draw lowers the pistol without spending a shot, even just before release",()=>{
  for(const at of [0,.075,.25,.5,1,1.499]){
    const gun=equippedGun(), enemies=[foe(-5)];
    assert.ok(gun.begin(0,0,enemies));
    gun.poseAt(at);
    gun.afterPose(at,()=>1,assert.fail);
    const reach=gun.pose.reach;
    gun.cancelAim(at);
    gun.cancelAim(at+.04);
    assert.equal(gun.lifting,false);
    for(const now of [at+.06,at+.18,1.75]){
      gun.poseAt(now);
      gun.afterPose(now,()=>1,assert.fail);
      gun.update(.2,now,enemies,assert.fail);
      assert.equal(gun.remaining(now),0);
      assert.equal(gun.effects.root.visible,false);
      assert.ok(gun.pose.reach<=reach);
    }
    assert.equal(gun.active,false);
    assert.ok(gun.begin(1.8,0,enemies));
  }
});

test("a fresh attack can interrupt lowering and fires once after 1.5 seconds of aiming",()=>{
  const gun=equippedGun(), enemies=[foe(-5),foe(-10)];
  assert.ok(gun.begin(0,0,enemies));
  gun.poseAt(.2);
  gun.cancelAim(.2);
  const start=.25, fireAt=start+1.5;
  assert.ok(gun.begin(start,0,enemies));
  let reports=0;
  const frame=now=>{
    gun.poseAt(now);
    gun.afterPose(now,()=>1,()=>++reports);
  };
  frame(start+.5);
  assert.equal(gun.pose.reach,1);
  assert.equal(reports,0);
  frame(fireAt-.001);
  assert.equal(gun.pose.reach,1);
  assert.equal(reports,0);
  frame(fireAt);
  assert.equal(reports,1);
  assert.equal(gun.remaining(fireAt),pistolStats.cooldown);
  gun.cancelAim(fireAt+.001);
  frame(fireAt+.05);
  assert.ok(gun.pose.kick>.9);
  gun.cancel();
  const hits=[];
  gun.update(.2,fireAt+.2,enemies,e=>hits.push(e));
  assert.deepEqual(hits,enemies);
  assert.equal(reports,1);
  assert.equal(gun.remaining(fireAt+.25),pistolStats.cooldown-.25);
});

test("recovery follows the moving belt, seats the pistol, and releases the hand after one second",()=>{
  const gun=equippedGun(p=>p.copy(gun.pose.grip));
  const weapon=gun.socket.children[0], enemies=[foe(-6)];
  let reports=0;
  // A late simulation tick must still give a full second after the actual shot.
  const fired=1.53125;
  const frame=age=>{
    gun.poseAt(fired+age);
    gun.afterPose(fired+age,()=>1,()=>++reports);
  };
  assert.ok(gun.begin(0,0,enemies));
  frame(0);
  assert.equal(gun.recovering,true);
  gun.cancelAim(fired+.1);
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
  assert.equal(gun.active,false);
  assert.equal(gun.recovering,false);
  assert.equal(gun.remaining(fired+1),pistolStats.cooldown-1);
  assert.equal(reports,1);
});

test("only a discharged ball spends the cooldown and a tree truncates the wake and damage together",()=>{
  const gun=equippedGun(), enemies=[foe(-5),foe(-12)];
  assert.ok(gun.begin(0,0,enemies));
  gun.cancel();
  assert.equal(gun.remaining(.1),0);
  assert.ok(gun.begin(.2,0,enemies));
  const hits=[];
  const weapon=gun.socket.children[0];
  assert.deepEqual(weapon.scale.toArray(),[1,1,1]);
  let reports=0;
  for(let i=0;i/90<pistolStats.aimSeconds+pistolStats.recoverySeconds+.1;i++){
    const now=.2+i/90;
    gun.poseAt(now);
    gun.afterPose(now,()=>.5,origin=>{
      assert.equal(weapon.scale.y,1.3);
      assert.ok(weapon.scale.x>weapon.scale.y);
      assert.ok(weapon.getWorldPosition(v()).distanceTo(v(0,1,0))<.001);
      assert.ok(origin.z<-.6);
      return ++reports;
    });
    gun.update(1/90,now,enemies,e=>hits.push(e));
  }
  assert.equal(reports,1);
  assert.deepEqual(weapon.scale.toArray(),[1,1,1]);
  assert.deepEqual(hits,[enemies[0]]);
  const ready=.2+pistolStats.aimSeconds+pistolStats.cooldown;
  assert.equal(gun.begin(ready-.01,0,enemies),false);
  assert.equal(gun.begin(ready,0,enemies),true);
  gun.reset();
  assert.equal(gun.active,false);
  assert.equal(gun.effects.root.visible,false);
  assert.equal(gun.remaining(0),0);
  assert.equal(gun.begin(0,0,enemies),false);
});
