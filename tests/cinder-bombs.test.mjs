import assert from "node:assert/strict";
import { before, after, test } from "node:test";
import { Group, Vector3 } from "three";
import { createServer } from "vite";

let server, bombs, groundY;
before(async () => {
  server=await createServer({server:{middlewareMode:true,hmr:false,ws:false,watch:null},appType:"custom"});
  bombs=await server.ssrLoadModule("/src/cinderBombs.ts");
  ({groundY}=await server.ssrLoadModule("/src/world.ts"));
});
after(async()=>{ await server?.close(); });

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

test("one cast arcs from the palm and detonates once per bomb regardless of tick size",()=>{
  const origin=new Vector3(8,2.1,-13);
  for(const dt of [1/120,.18,1.5]){
    const kit=new bombs.CinderBombs(), impacts=[];
    assert.ok(kit.release(origin,0,10,41,()=>.5));
    assert.equal(kit.remaining(10),30);
    kit.update(.10,()=>assert.fail("burst during ascent"));
    const shells=kit.root.children.filter(p=>p.visible && p.name==="Cinder bomb");
    assert.equal(shells.length,4);
    assert.ok(shells.every(p=>p.position.y>origin.y));
    for(let t=0;t<2;t+=dt)kit.update(dt,(p,id)=>{assert.equal(id,41);impacts.push(p.clone())});
    assert.equal(impacts.length,4);
    for(let i=0;i<4;i++)assert.ok(impacts.some(p=>p.distanceTo(bombs.bombLanding(origin,0,i,()=>.5))<1e-8));
    assert.ok(!kit.release(origin,0,39.99,42));
    assert.ok(kit.release(origin,0,40,42));
    kit.reset();
    kit.update(2,()=>assert.fail("old bomb survived a reset"));
    assert.equal(kit.remaining(40),0);
  }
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
  const {blow}=bombs.blastBlow(center,hit.point);
  assert.ok(blow.travel.x>.8 && blow.travel.y>0);
  assert.ok(Math.abs(blow.plane.distanceToPoint(hit.point))<1e-6);
  assert.equal(bombs.blastContact(bones,center.add(new Vector3(-4,0,0))),undefined);
  assert.equal(bombs.bombDamage,2);
});
