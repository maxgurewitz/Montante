import assert from "node:assert/strict";
import { after, before, test } from "node:test";
import { Scene, Triangle, Vector2, Vector3 } from "three";
import { createServer } from "vite";

let server, trees, ObstacleStumble;
before(async () => {
  server = await createServer({server:{middlewareMode:true,hmr:false,ws:false,watch:null},appType:"custom"});
  const {TreeField} = await server.ssrLoadModule("/src/trees.ts");
  ({ObstacleStumble} = await server.ssrLoadModule("/src/stumble.ts"));
  trees = new TreeField(new Scene(), 0);
});
after(async () => { await server?.close(); });

test("a run seed changes tree placements and replays them at the same location", () => {
  const layout = seed => {
    trees.reset(seed);
    trees.update(new Vector3());
    return trees.slots.map(slot => slot.mesh.position.toArray());
  };
  const original = layout(7189);
  assert.notDeepEqual(layout(848), original);
  assert.deepEqual(layout(7189), original);
});

test("a thrown stone meets the standing trunk at flight height and clears its crown", () => {
  trees.update(new Vector3());
  const {placement,model}=trees.slots[4];
  const ring=model.rings[Math.floor(model.rings.length/2)];
  const target=ring.center.clone().applyMatrix4(placement);
  const start=target.clone().add(new Vector3(-2,0,0)), end=target.clone().add(new Vector3(2,0,0));
  const hit=trees.projectileContact(start,end,.135);
  assert.ok(hit>0 && hit<.5);
  start.y=end.y=target.y+8;
  assert.equal(trees.projectileContact(start,end,.135),Infinity);
});

test("a swept player finds the same side of a trunk on a long frame as on short frames", () => {
  for (const region of [new Vector3(), new Vector3(-2500, 0, 720)]) {
    trees.update(region);
    const trunk = trees.slots[4].mesh;
    const r = .24 + .34 * trunk.scale.x;
    for (const side of [-1, 0, 1]) {
      const x = side * .72 * r;
      const start = trunk.position.clone().add(new Vector3(x, 0, 4));
      const hit = trees.firstImpact(start, 0, -8, .24);
      const expected = new Vector2(x, Math.sqrt(r*r-x*x)).divideScalar(r);
      assert.ok(hit.normal.distanceTo(expected) < 1e-8);
      assert.ok(Math.abs(start.z - 8*hit.fraction - trunk.position.z - r*expected.y) < 1e-8);
      for (const hz of [30, 60, 120]) {
        const p = start.clone(), step = -7.5/hz;
        let small;
        for (let i=0; i<hz && !small; i++) {
          small = trees.firstImpact(p, 0, step, .24);
          if (!small) p.z += step;
        }
        assert.ok(small.normal.distanceTo(expected) < 1e-8);
      }
    }
    const surface = trunk.position.clone().add(new Vector3(0, 0, r));
    assert.equal(trees.firstImpact(surface, 0, 1, .24), undefined);
    const miss = trunk.position.clone().add(new Vector3(r+.01, 0, 4));
    assert.equal(trees.firstImpact(miss, 0, -8, .24), undefined);
  }
});

test("tree catches keep moving forward, round either shoulder and clear the bark at all frame rates", () => {
  for (const radius of [.50,.63]) for (const bearing of [0,2.2]) {
    const n = new Vector2(-Math.sin(bearing), Math.cos(bearing));
    const right = new Vector2(n.y,-n.x);
    for (const angle of [-1.3,-.8,-.01,0,.01,.8,1.3]) {
      const forward = n.clone().multiplyScalar(-Math.cos(angle)).addScaledVector(right,Math.sin(angle));
      const incoming = forward.clone().multiplyScalar(7.5);
      const contact = n.clone().multiplyScalar(radius), side = Math.sign(angle) || 1;
      let expected;
      for (const hz of [30,60,120]) {
        const catchStep = ObstacleStumble.fromImpact(incoming,n,radius);
        const pos = contact.clone();
        let t = 0;
        while(t<1) {
          const next = Math.min(1,t+1/(hz*catchStep.duration));
          const step = catchStep.advance(catchStep.distance(next)-catchStep.distance(t));
          assert.ok(step.dot(forward)>=-1e-10);
          pos.add(step);
          assert.ok(pos.length() >= radius-1e-10);
          assert.ok(catchStep.heading.dot(forward)>=-1e-10);
          t=next;
        }
        const traveled = pos.clone().sub(contact);
        assert.ok(traveled.dot(forward)>.3);
        assert.ok(traveled.dot(right)*side>.2);
        assert.ok(catchStep.heading.dot(forward)>.70);
        if (Math.abs(angle)>1.2) assert.ok(catchStep.heading.dot(n)>.1);
        if (expected) assert.ok(expected.distanceTo(pos)<1e-9);
        expected=pos;
      }
    }
    const incoming=n.clone().multiplyScalar(-4);
    const left=ObstacleStumble.fromImpact(incoming,n,radius,right.clone().negate());
    const straight=ObstacleStumble.fromImpact(incoming,n,radius);
    assert.ok(left.heading.dot(right)<-.99 && straight.heading.dot(right)>.99);
    const l=left.advance(.65), r=straight.advance(.65);
    assert.ok(Math.abs(l.dot(n)-r.dot(n))<1e-10 && Math.abs(l.dot(right)+r.dot(right))<1e-10);
  }
});

test("catching distance scales with entry speed and a gentle push cannot trigger a stumble", () => {
  const n=new Vector2(0,1), r=.54;
  for(const angle of [0,.65,-.65,1.25]) {
    const heading=new Vector2(Math.sin(angle),-Math.cos(angle));
    const walk=ObstacleStumble.fromImpact(heading.clone().multiplyScalar(2),n,r);
    const run=ObstacleStumble.fromImpact(heading.clone().multiplyScalar(4),n,r);
    assert.ok(run.entrySpeed<4 && run.speedAt(1)<run.entrySpeed);
    assert.ok(Math.abs(run.distance(1)-2*walk.distance(1))<1e-10);
    assert.ok(run.strength>walk.strength);
    let integrated=0;
    for(let i=0;i<100;i++)integrated+=run.speedAt((i+.5)/100)*run.duration/100;
    assert.ok(Math.abs(run.distance(1)-integrated)<.0001);
  }
  assert.equal(ObstacleStumble.fromImpact(new Vector2(0,-.12),n,r),undefined);
  assert.equal(ObstacleStumble.fromImpact(new Vector2(0,5),n,r),undefined);
});

test("the finite blade chips one trunk once per stroke, drops two passable pieces on the third, and preserves them on return", async () => {
  const { bladeBlow } = await server.ssrLoadModule("/src/sever.ts");
  trees.reset();
  const origin = new Vector3();
  trees.update(origin);
  const slot = trees.slots.find(s => s.key === "0,0");
  const geometry = slot.mesh.geometry, shadow = slot.shadow;
  const chips = slot.mesh.parent.getObjectByName("Wood splinters");
  const {x,z} = slot.mesh.position;
  const contacts = [];
  const cut = (height, damage=1, allowed=true) => {
    const a = new Triangle(new Vector3(x-.7,height,z-.8),new Vector3(x+.65,height,z-.8),new Vector3(x+.65,height,z+.8));
    const b = new Triangle(a.a.clone(),a.c.clone(),new Vector3(x-.7,height,z+.8));
    return trees.strike(a,b,damage,p=>bladeBlow(a,b,p,1/60),()=>allowed,(point,felled)=>{
      assert.ok(Math.abs(point.y-height)<.01);
      contacts.push(felled);
    });
  };
  const sweep = (p, radius) => trees.firstImpact(new Vector3(p.x,0,p.z+2),0,-4,radius);
  const assertPassable = (p) => {
    for(const radius of [.24,.50]){
      assert.equal(sweep(p,radius),undefined);
      const inside=p.clone(); trees.slide(inside,radius);
      assert.ok(inside.equals(p));
    }
  };
  const footprint=slot.mesh.position.clone();
  assert.equal(cut(15),undefined);
  assert.equal(cut(1,1,false),undefined);
  assert.equal(chips.count,0);
  assert.equal(cut(1),"cut");
  const first=chips.count;
  assert.ok(first>0);
  assert.equal(slot.mesh.geometry,geometry);
  assert.equal(slot.mesh.material.defines.TREE_GOUGES,1);
  assert.equal(cut(1),undefined);
  assert.equal(chips.count,first);
  trees.update(new Vector3(300,0,-350));
  trees.update(origin);
  trees.beginCut();
  assert.equal(cut(.95),"cut");
  assert.ok(sweep(footprint,.24));
  trees.beginCut();
  assert.equal(cut(1.12),"felled");
  assert.deepEqual(contacts,[false,false,true]);
  assert.ok(chips.count-2*first>first);
  assert.ok(slot.top);
  assert.ok(slot.mesh.geometry.instanceCount<geometry.instanceCount*.4);
  assert.notEqual(slot.shadow,shadow);
  assert.ok(slot.mesh.geometry.getAttribute("center").count>25);
  const standing=slot.mesh.matrix.clone();
  assert.ok(standing.equals(slot.top.mesh.matrix));
  assertPassable(footprint); // Collision ends on the strike, before either piece moves.
  trees.tick(.6);
  assert.ok(!standing.equals(slot.mesh.matrix) && !standing.equals(slot.top.mesh.matrix));
  assertPassable(footprint);
  trees.tick(4);
  assert.equal(chips.count,0);
  assert.ok(slot.settled);
  const lower=slot.mesh.matrix.clone(), crown=slot.top.mesh.matrix.clone();
  const section=trees.damage.get(slot.key).cut.center;
  const tip=slot.model.rings.at(-1).center;
  const rootBase=new Vector3().applyMatrix4(lower);
  const lowerEnd=section.clone().applyMatrix4(lower);
  const upperEnd=section.clone().applyMatrix4(crown);
  const crownTip=tip.clone().applyMatrix4(crown);
  // Both shaft endpoints sit at wood-radius height above ground.
  for(const p of [rootBase,lowerEnd,upperEnd,crownTip])assert.ok(p.y>=0 && p.y<.45);
  assert.ok(upperEnd.distanceTo(lowerEnd)>.3);
  const lowerMid=rootBase.clone().lerp(lowerEnd,.5), upperMid=upperEnd.clone().lerp(crownTip,.5);
  for(const p of [footprint,lowerMid,upperMid])assertPassable(p);
  trees.beginCut();assert.equal(cut(1),undefined);
  trees.update(new Vector3(-600,0,400));
  trees.update(origin);
  assert.ok(slot.settled && lower.equals(slot.mesh.matrix) && crown.equals(slot.top.mesh.matrix));
  for(const p of [footprint,lowerMid,upperMid])assertPassable(p);
  trees.reset();trees.update(origin);
  assert.equal(slot.mesh.geometry,geometry);
  assert.equal(slot.shadow,shadow);
  assert.equal(slot.top,undefined);
  assert.ok(standing.equals(slot.mesh.matrix) && sweep(footprint,.24));
  assert.equal(cut(1,5),"cut");
  trees.beginCut();assert.equal(cut(1,5),"felled");
});

test("a blade hit shakes only its tree and releases the matching canopy leaves once", async () => {
  const {bladeBlow}=await server.ssrLoadModule("/src/sever.ts");
  trees.reset();trees.update(new Vector3());
  const slot=trees.slots.find(s=>s.key==="0,0");
  const nearby=trees.slots.find(s=>s!==slot);
  const leaves=slot.mesh.parent.getObjectByName("Falling leaves");
  const {x,z}=slot.mesh.position;
  const a=new Triangle(new Vector3(x-.7,1,z-.8),new Vector3(x+.65,1,z-.8),new Vector3(x+.65,1,z+.8));
  const b=new Triangle(a.a.clone(),a.c.clone(),new Vector3(x-.7,1,z+.8));
  const strike=()=>trees.strike(a,b,1,p=>bladeBlow(a,b,p,1/60),()=>true);
  assert.equal(strike(),"cut");
  assert.equal(strike(),undefined);
  trees.tick(.08);
  const motion=slot.canopy, state=trees.damage.get(slot.key);
  assert.equal(motion.deform(new Vector3(1,.1,0)).x,1);
  assert.ok(motion.deform(new Vector3(0,5,0)).applyMatrix4(slot.placement).z>z+.15);
  assert.equal(nearby.canopy.flex.value.lengthSq(),0);
  const count=leaves.geometry.instanceCount;
  assert.ok(count>0 && count<state.shed);
  const sample=slot.model.leafStart;
  assert.equal(slot.model.geometry.getAttribute("leafOrder").getX(sample),1);
  const branch=motion.deform(new Vector3().fromBufferAttribute(slot.model.geometry.getAttribute("center"),sample)).applyMatrix4(slot.placement);
  const first=new Vector3().fromBufferAttribute(leaves.geometry.getAttribute("center"),0);
  assert.ok(first.distanceTo(branch)<.6 && first.y>1.8);
  assert.equal(leaves.geometry.getAttribute("pigment").getX(0),slot.model.geometry.getAttribute("pigment").getX(sample));
  for(let i=0;i<32;i++)trees.tick(1/60);
  assert.equal(leaves.geometry.instanceCount,state.shed);
  assert.equal(slot.mesh.material.uniforms.releasedLeaves.value,state.shed);
  assert.ok(new Vector3().fromBufferAttribute(leaves.geometry.getAttribute("center"),0).y<first.y);
  const total=state.shed;
  trees.update(new Vector3(200,0,500));trees.update(new Vector3());
  assert.equal(slot.canopy.released.value,total);
  for(let i=0;i<480;i++)trees.tick(1/60);
  assert.equal(leaves.geometry.instanceCount,0);
  assert.equal(slot.canopy.flex.value.lengthSq(),0);
  trees.bump(slot,new Vector2(1,0),5);
  trees.tick(.1);
  assert.ok(leaves.geometry.instanceCount>0 && state.shed>total);
  assert.equal(state.damage,1);
  trees.beginCut();assert.equal(strike(),"cut");
  trees.beginCut();assert.equal(strike(),"felled");
  trees.tick(.5);
  assert.equal(slot.top.mesh.material.uniforms.releasedLeaves.value,state.shed);
  assert.ok(leaves.geometry.instanceCount>total);
  trees.reset();trees.update(new Vector3());
  assert.equal(leaves.geometry.instanceCount,0);
  assert.equal(slot.canopy.released.value,0);
});
