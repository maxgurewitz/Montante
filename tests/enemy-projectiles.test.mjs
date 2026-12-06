import assert from "node:assert/strict";
import { before, after, test } from "node:test";
import { Vector2, Vector3 } from "three";
import { createServer } from "vite";

let server, EnemyProjectiles, fighterContact, monkeyAttack, steer, sprintSpeed;
before(async () => {
  server=await createServer({server:{middlewareMode:true,hmr:false,ws:false,watch:null},appType:"custom"});
  ({EnemyProjectiles,fighterContact}=await server.ssrLoadModule("/src/enemyProjectiles.ts"));
  ({monkeyAttack}=await server.ssrLoadModule("/src/bestiary.ts"));
  ({steer,sprintSpeed}=await server.ssrLoadModule("/src/motion.ts"));
});
after(()=>server?.close());

test("the monkey chooses a swipe up close, a stone at medium range, and approaches from afar",()=>{
  assert.equal(monkeyAttack(1.5),"melee");
  assert.equal(monkeyAttack(3.1),"throw");
  assert.equal(monkeyAttack(7.5),"throw");
  assert.equal(monkeyAttack(13),undefined);
});

test("a released stone hits a stationary fighter once and a normal sidestep can evade it",()=>{
  for (const hz of [30,60,120]) for (const range of [3.1,6.5,9.4]) for (const dodge of [false,true]) {
    const shots=new EnemyProjectiles(), dt=1/hz, player=new Vector3(0,0,range), speed=new Vector2();
    const aim=player.clone();aim.y=.95;
    shots.throwRock(new Vector3(0,1.35,0),aim,9);
    // The original aim vector can move or disappear once the thrower lets go.
    aim.x=20;
    const contacts=[];
    for(let i=0;i<2*hz;i++) {
      const before=player.clone();
      if(dodge) {
        steer(speed,new Vector2(1,0),sprintSpeed,dt);
        player.x+=speed.x*dt;
      }
      shots.advance(dt,before,player,()=>Infinity,(kind,mesh,v,damage)=>{
        assert.equal(damage,9);assert.ok(v.z>0);
        contacts.push(kind);
      });
    }
    assert.deepEqual(contacts,[dodge?"ground":"fighter"],JSON.stringify({range,hz,dodge}));
    assert.equal(shots.active,false);
  }
});

test("swept collisions respect jump height and an intervening trunk",()=>{
  const vec=(x,y,z)=>new Vector3(x,y,z), from=vec(0,1,0),to=vec(0,1,5);
  assert.equal(fighterContact(from,to,vec(-1,3,2.5),vec(1,3,2.5)),Infinity);
  const hit=fighterContact(from,to,vec(-1,0,2.5),vec(1,0,2.5));
  assert.ok(hit>0&&hit<1);
  const shots=new EnemyProjectiles(), player=vec(0,0,5), impacts=[];
  const block=(p,q)=>p.z<=2&&q.z>=2?(2-p.z)/(q.z-p.z):Infinity;
  shots.throwRock(from,vec(0,1,5),8);
  for(let n=0;n<60;n++)shots.advance(1/60,player,player,block,kind=>impacts.push(kind));
  assert.deepEqual(impacts,["tree"]);
  shots.throwRock(from,to,8);shots.clear();
  assert.equal(shots.active,false);
});
