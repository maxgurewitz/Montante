import assert from "node:assert/strict";
import { after, before, test } from "node:test";
import { Vector2, Vector3 } from "three";
import { createServer } from "vite";
import { openColumns } from "./columns.support.mjs";

let server, Figure, PlayerKnockdown, heavyAttacks, rollWindow, rollDuration, rollPlants;
before(async()=>{
  server=await createServer({server:{middlewareMode:true,hmr:false,ws:false,watch:null},appType:"custom"});
  ({Figure}=await server.ssrLoadModule("/src/figures.ts"));
  ({rollWindow,rollDuration,rollPlants}=await server.ssrLoadModule("/src/playerKnockdown.ts"));
  ({PlayerKnockdown}=await openColumns(path=>server.ssrLoadModule(path)));
  ({heavyAttacks}=await server.ssrLoadModule("/src/heavyAttack.ts"));
});
after(()=>server?.close());

function launch(t,attack=heavyAttacks.acid,fatal=false,yaw=0){
  const hero=new Figure(false,0);
  t.after(()=>hero.dispose());
  hero.root.rotation.y=yaw;
  hero.animate(0,0,-1,1,0);
  const direction=new Vector2(Math.sin(yaw),Math.cos(yaw));
  const fall=new PlayerKnockdown(hero,direction,attack.launch,new Vector2(),0,attack.recovery,1,fatal);
  let time=0;
  const step=(dt=1/60)=>fall.update(dt,time+=dt);
  return {hero,fall,step,direction,press:()=>fall.requestRoll(time),now:()=>time};
}

test("the roll window straddles physical contact, independent of frame rate and launch",t=>{
  for(const [attack,dt] of [[heavyAttacks.acid,1/60],[heavyAttacks.charge,1/90],[heavyAttacks.pounce,1/30]]){
    const reference=launch(t,attack);
    while(!reference.fall.landed && reference.now()<2)reference.step(dt);
    assert.ok(reference.fall.landed);
    const contact=reference.now()-reference.fall.timeSinceContact;
    for(const offset of [-rollWindow-.005,-rollWindow,0,rollWindow,rollWindow+.005]){
      const {fall,step,press,now}=launch(t,attack);
      const pressTime=contact+offset;
      while(now()<pressTime-1e-9)step(Math.min(dt,pressTime-now()));
      press();
      if(offset<0)assert.equal(fall.rolling,false,"buffering cannot protect the flight");
      while(!fall.landed && now()<2)step(dt);
      assert.ok(Math.abs(fall.jumpOffset-offset)<1e-6);
      const success=Math.abs(offset)<=rollWindow;
      assert.equal(fall.rolling,success,"press at "+offset);
      let stood=false;
      while(!stood && now()<5){
        stood=step(dt);
        if(success)assert.equal(fall.rolling,!stood);
      }
      assert.ok(stood);
      const recovery=now()-contact;
      if(success)assert.ok(Math.abs(recovery-rollDuration-Math.max(offset,0))<=dt+.0001);
      else assert.ok(recovery>attack.recovery+.39);
    }
  }
});

test("a successful roll turns over the shoulder, clears the blade and plants both feet facing the attacker",t=>{
  const {hero,fall,step,press,now,direction}=launch(t,heavyAttacks.acid,false,1.18);
  const joint=name=>hero.root.getObjectByName(name);
  const at=n=>n.getWorldPosition(new Vector3());
  while(!fall.landed && now()<2)step();
  const start=hero.root.position.clone(), head=joint("head"),hip=joint("hip");
  const landedTip=at(hero.bladeTip);
  press();
  assert.ok(at(hero.bladeTip).distanceTo(landedTip)<.0001);
  let inverted=false,finished=false;
  while(!finished && now()<3){
    finished=step();
    const boots=["left","right"].map(side=>at(joint("foot-"+side)));
    if(boots.every(b=>b.y>at(hip).y+.15) && at(hip).y>at(head).y+.3)inverted=true;
    assert.ok(at(hero.bladeTip).y>=0);
    assert.ok(at(head).y>.09);
    if(fall.rollProgress>.72)assert.ok(boots.every(b=>b.y<.13));
    if(fall.rollProgress>.3)press(); // Extra presses cannot renew protection.
  }
  assert.ok(finished && inverted && !fall.rolling);
  assert.ok(at(head).y>1.5 && now()<1.44);
  const shift=hero.root.position.clone().sub(start);
  assert.ok(shift.x*direction.x+shift.z*direction.y>1.4);
  assert.ok(Math.abs(hero.root.rotation.y-1.18)<.001);
});

test("no press, a held early press and a fatal throw cannot enter a roll",t=>{
  for(const kind of ["none","held","fatal"]){
    const {fall,step,press,now}=launch(t,heavyAttacks.acid,kind==="fatal");
    if(kind==="held")press();
    let stood=false;
    while(!stood && now()<4){
      stood=step();
      if(kind==="fatal" && fall.landed)press();
      assert.equal(fall.rolling,false);
    }
    assert.equal(stood,kind!=="fatal");
    assert.equal(fall.rollProgress,0);
  }
});

test("the free palm carries the tuck until both toe plants, then the heels settle without skating",t=>{
  for(const [attack,delay,yaw] of [[heavyAttacks.acid,0,0],[heavyAttacks.pounce,.1,1.18],[heavyAttacks.charge,.05,-2],[heavyAttacks.acid,.325,0]]){
    const {hero,fall,step,press,now}=launch(t,attack,false,yaw);
    const dt=1/120;
    while(!fall.landed && now()<2)step(dt);
    for(let i=0;i<Math.round(delay/dt);i++)step(dt);
    press();
    const hip=hero.root.getObjectByName("hip");
    const feet=["left","right"].map(side=>hero.root.getObjectByName("foot-"+side));
    const toes=[],heels=[];
    let support;
    while(fall.rolling){
      step(dt);
      const phase=fall.rollProgress;
      const palm=hero.supportPalm(new Vector3());
      if(phase>.26 && phase<.63){
        support??=palm;
        assert.ok(palm.y<.055 && palm.distanceTo(support)<.012,"the supporting hand must stay planted");
      }
      for(const [i,foot] of feet.entries()){
        const toe=foot.localToWorld(new Vector3(0,-.065,-.178));
        const heel=foot.localToWorld(new Vector3(0,-.068,.044));
        if(!toes[i] && phase>=rollPlants[i]){
          toes[i]=toe;
          heels[i]=heel.y;
          assert.ok(toe.y<.04 && heel.y>toe.y+.09,"toes first");
          assert.ok(hip.getWorldPosition(new Vector3()).y>.67,"keep the pelvis up through the catch");
          assert.ok(palm.distanceTo(support)<.012);
        }
        if(toes[i] && phase<.88)assert.ok(toe.distanceTo(toes[i])<.008,"the boot pivots on the toe");
        if(phase>.79 && phase<.85){
          assert.ok(heels[i]-heel.y>.085 && palm.y>.32,"settle heels and press off the mat");
        }
      }
    }
    assert.equal(toes.length,2);
  }
});
