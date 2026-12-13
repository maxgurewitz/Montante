import assert from "node:assert/strict";
import { after, before, test } from "node:test";
import { createServer } from "vite";
import { TextureLoader, Texture, Vector3, Matrix4 } from "three";

let server, CentipedeBoss, blastBlow, SwordHitbox;
before(async()=>{
  server=await createServer({server:{middlewareMode:true,hmr:false,ws:false,watch:null},appType:"custom"});
  ({CentipedeBoss}=await server.ssrLoadModule("/src/centipede.ts"));
  ({blastBlow}=await server.ssrLoadModule("/src/cinderBombs.ts"));
  ({SwordHitbox}=await server.ssrLoadModule("/src/swordHitbox.ts"));
});
after(()=>server?.close());

function spawn(t,cues=[]) {
  t.mock.method(TextureLoader.prototype,"load",()=>new Texture());
  const boss=new CentipedeBoss(new Vector3(),0,{sound:cue=>cues.push(cue)});
  t.after(()=>boss.dispose());
  return boss;
}
function cut(actor,body,index,strike,amount=1) {
  const mesh=body.segments[index].shell, point=mesh.position.clone().add(new Vector3(.49,0,0));
  const {blow,patch}=blastBlow(point.clone().add(new Vector3(1,0,0)),point);
  return actor.damage({body,index,mesh,point},amount,blow,patch,patch,strike);
}

test("a real swept edge divides the ring it touches and cannot subdivide its own offspring",t=>{
  const boss=spawn(t),first=boss.bodies[0], oldTail=first.tail;
  const segment=first.segments[4],pos=segment.shell.position;
  const sweep=new SwordHitbox();
  const at=x=>new Matrix4().makeTranslation(pos.x+x,pos.y-.85,pos.z);
  sweep.sweep(at(-.31),at(.31),false,0);
  assert.deepEqual(boss.bladeContacts(sweep,2,()=>false),[]);
  const hits=boss.bladeContacts(sweep,2,()=>true);
  assert.equal(hits.length,1);
  assert.equal(hits[0].index,4);
  const {blow,patch}=blastBlow(pos,hits[0].point);
  assert.ok(boss.damage(hits[0],1,blow,patch,patch,2).split);
  assert.equal(boss.hp,boss.maximum-1);
  assert.deepEqual(boss.bodies.map(b=>b.length),[5,11]);
  assert.equal(boss.bodies[1].tail,oldTail);
  assert.notEqual(first.tail,oldTail);
  assert.equal(boss.bladeContacts(sweep,2,()=>true).length,0);
  assert.ok(boss.bladeContacts(sweep,3,()=>true).length>0);
});

test("seven cuts yield at most eight moving bodies with separate ends and conserved health",t=>{
  const boss=spawn(t), player=new Vector3(-5,0,3);
  const initial=new Set(boss.bodies[0].segments);
  const count=boss.bones.length;
  for(let i=0;i<7;i++){
    const longest=boss.bodies.reduce((a,b)=>a.length>=b.length?a:b);
    const prior=boss.hp;
    assert.ok(cut(boss,longest,longest.length/2,i).split);
    assert.equal(boss.bodies.length,i+2);
    assert.equal(boss.hp,prior-1);
  }
  assert.deepEqual(new Set(boss.bodies.flatMap(b=>b.segments)),initial);
  assert.equal(new Set(boss.bodies.map(b=>b.head)).size,8);
  assert.equal(new Set(boss.bodies.map(b=>b.tail)).size,8);
  assert.equal(boss.bones.length,count);
  for(const {node} of boss.bones) {
    assert.ok(node.visible);
    assert.ok(node.scale.x>0);
    assert.ok(Number.isFinite(node.geometry.boundingSphere.radius));
  }
  const positions=boss.bodies.map(b=>b.front.pos.clone());
  for(let i=0;i<180;i++)boss.update(1/60,player,true);
  for(const [i,b] of boss.bodies.entries()) {
    assert.ok(b.front.pos.distanceTo(positions[i])>.65);
    assert.ok(b.scale<.85);
    assert.ok(b.head.skull.scale.x>.8 && b.tail.barb.scale.x>.65);
    assert.ok(b.head.skull.position.distanceTo(b.tail.tip)>1);
  }
  for(const {node} of boss.bones)assert.ok(node.matrixWorld.elements.every(Number.isFinite));
  assert.equal(cut(boss,boss.bodies[0],0,8).split,false);
  assert.ok(cut(boss,boss.bodies[0],0,9,5).killed);
  assert.ok(!boss.dead);
  assert.equal(cut(boss,boss.bodies[1],0,10).split,false);
  assert.equal(boss.bodies.length,8);
  for(const b of boss.bodies.slice(1))cut(boss,b,0,11,5);
  assert.equal(boss.hp,0);
  assert.ok(boss.dead);
  for(let i=0;i<195;i++)boss.update(1/60,player,false);
  assert.ok(boss.bones.every(({node})=>!node.visible));
});

for(const kind of ["pincers","sting"])test(kind+" attack chooses the nearby end, telegraphs, hits once and can be sidestepped",t=>{
  const cues=[], boss=spawn(t,cues), body=boss.bodies[0];
  body.cooldown=0;
  const player=kind==="pincers" ? new Vector3(0,0,3.6) :
    body.back.pos.clone().add(new Vector3(-Math.sin(body.back.yaw),0,-Math.cos(body.back.yaw)).multiplyScalar(2.7));
  const run=(actor,dodge)=>{
    const points=[];
    for(let i=0;i<108;i++) {
      if(dodge && i>=41 && i<70)player.x+=.125;
      const hit=actor.update(1/60,player,true);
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
  const other=new CentipedeBoss(new Vector3(),0);
  t.after(()=>other.dispose());
  other.bodies[0].cooldown=0;
  assert.deepEqual(run(other,true),[]);
});

test("striking a single remaining ring hurts it without duplicating either end",t=>{
  const boss=spawn(t), body=boss.bodies[0];
  cut(boss,body,0,1);
  assert.equal(body.length,1);
  const oldHealth=boss.hp;
  assert.equal(cut(boss,body,0,2,.5).split,false);
  assert.equal(boss.hp,oldHealth-.5);
  assert.equal(boss.bodies.length,2);
  assert.ok(boss.firstImpact(new Vector3(2,0,0),-3,0));
  assert.ok(!boss.firstImpact(new Vector3(2,4,0),-3,0));
});
