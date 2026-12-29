import assert from "node:assert/strict";
import { after, before, test } from "node:test";
import { Scene, Triangle, Vector2, Vector3 } from "three";
import { columnsOf, openColumns } from "./columns.support.mjs";
import { openRules } from "./rules.support.mjs";

let r, trees, readRow, tripFrom, bladeBlow;
before(async () => {
  r = await openRules();
  const {TreeField} = await r.load("/src/trees.ts");
  ({readRow} = await r.load("/src/rules/columns.ts"));
  const stumble = await r.load("/src/stumble.ts"), {oneRow} = await openColumns(r.load);
  const Trip = oneRow(stumble.obstacleStumble, undefined, {methods: {advance: stumble.advanceTripPath, distance: stumble.tripDistance, speedAt: stumble.tripSpeedAt}});
  // The stumble that running into something this way starts, if any.
  tripFrom = (...impact) => {
    const trip = new Trip();
    return stumble.tripFromImpact(() => ({trip: columnsOf(trip), e: 0}), ...impact) ? trip : undefined;
  };
  ({bladeBlow} = await r.load("/src/sever.ts"));
  trees = new TreeField(new Scene(), 0);
});
after(async () => { await r?.close(); });

// The wood as the rules know it, and the oaks that are drawn from it.
function plant() {
  new r.Game().enter();
  r.setInputs([r.idle()]);
  r.layRun({seed:7189,players:1,fixture:"monkey",study:{alone:true}});
  const f=r.fighterAt(0), struck=r.Sword.trees;
  let ticks=0;
  r.setTime(ticks);
  trees.reset(r.Run.seed[r.arena],false);
  const contacts=[];
  r.listen((name,args)=>{
    if(name==="bark"){trees.bite(...args);contacts.push(args.at(-1));assert.equal(r.scarred.count,1);}
    if(name==="treeShaken")trees.shake(...args);
  });
  const show=()=>trees.show(r.scarred.list().map(e=>readRow(r.Scarred,e)));
  return {
    contacts,
    // The opening oak, wherever it is drawn.
    get slot(){return trees.slots.find(s=>s.key==="0,0");},
    get scar(){return readRow(r.Scarred,r.scarred.first);},
    walk(at){trees.update(at);show();},
    beginCut(){struck.clear(f);},
    strike(a,b,damage,allowed=true){
      const result=r.wood.strike(a,b,damage,p=>{
        assert.ok(Math.abs(p.y-a.a.y)<.01);
        return bladeBlow(a,b,p,1/60);
      },()=>allowed,struck,f);
      show();
      return result;
    },
    tick(dt){r.setTime(ticks+=60*dt);show();trees.tick(ticks/60,dt);},
  };
}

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
        const catchStep = tripFrom(incoming,n,radius);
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
    const left=tripFrom(incoming,n,radius,right.clone().negate());
    const straight=tripFrom(incoming,n,radius);
    assert.ok(left.heading.dot(right)<-.99 && straight.heading.dot(right)>.99);
    const l=left.advance(.65).clone(), r=straight.advance(.65);
    assert.ok(Math.abs(l.dot(n)-r.dot(n))<1e-10 && Math.abs(l.dot(right)+r.dot(right))<1e-10);
  }
});

test("catching distance scales with entry speed and a gentle push cannot trigger a stumble", () => {
  const n=new Vector2(0,1), r=.54;
  for(const angle of [0,.65,-.65,1.25]) {
    const heading=new Vector2(Math.sin(angle),-Math.cos(angle));
    const walk=tripFrom(heading.clone().multiplyScalar(2),n,r);
    const run=tripFrom(heading.clone().multiplyScalar(4),n,r);
    assert.ok(run.entrySpeed<4 && run.speedAt(1)<run.entrySpeed);
    assert.ok(Math.abs(run.distance(1)-2*walk.distance(1))<1e-10);
    assert.ok(run.strength>walk.strength);
    let integrated=0;
    for(let i=0;i<100;i++)integrated+=run.speedAt((i+.5)/100)*run.duration/100;
    assert.ok(Math.abs(run.distance(1)-integrated)<.0001);
  }
  assert.equal(tripFrom(new Vector2(0,-.12),n,r),undefined);
  assert.equal(tripFrom(new Vector2(0,5),n,r),undefined);
});

test("the finite blade chips one trunk once per stroke, drops two passable pieces on the third, and preserves them on return", async () => {
  let world = plant();
  const origin = new Vector3();
  world.walk(origin);
  let {slot} = world;
  const geometry = slot.mesh.geometry, shadow = slot.shadow;
  const chips = slot.mesh.parent.getObjectByName("Wood splinters");
  const {x,z} = slot.mesh.position;
  const {contacts} = world;
  const cut = (height, damage=1, allowed=true) => {
    const a = new Triangle(new Vector3(x-.7,height,z-.8),new Vector3(x+.65,height,z-.8),new Vector3(x+.65,height,z+.8));
    const b = new Triangle(a.a.clone(),a.c.clone(),new Vector3(x-.7,height,z+.8));
    return world.strike(a,b,damage,allowed);
  };
  const sweep = (p, radius) => {
    const hit = r.wood.firstImpact(new Vector3(p.x,0,p.z+2),0,-4,radius);
    // The scene after a death asks the trees that are drawn.
    assert.deepEqual(trees.firstImpact(new Vector3(p.x,0,p.z+2),0,-4,radius)?.normal,hit?.normal);
    return hit;
  };
  const assertPassable = (p) => {
    for(const radius of [.24,.50]){
      assert.equal(sweep(p,radius),undefined);
      for(const wood of [trees,r.wood]){
        const inside=p.clone(); wood.slide(inside,radius);
        assert.ok(inside.equals(p));
      }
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
  world.walk(new Vector3(300,0,-350));
  world.walk(origin);
  ({slot} = world);
  assert.equal(slot.mesh.material.defines.TREE_GOUGES,1);
  world.beginCut();
  assert.equal(cut(.95),"cut");
  assert.ok(sweep(footprint,.24));
  world.beginCut();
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
  world.tick(.6);
  assert.ok(!standing.equals(slot.mesh.matrix) && !standing.equals(slot.top.mesh.matrix));
  assertPassable(footprint);
  world.tick(4);
  assert.equal(chips.count,0);
  assert.ok(slot.settled);
  const lower=slot.mesh.matrix.clone(), crown=slot.top.mesh.matrix.clone();
  const section=slot.cut.center;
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
  world.beginCut();assert.equal(cut(1),undefined);
  world.walk(new Vector3(-600,0,400));
  world.walk(origin);
  ({slot} = world);
  world.tick(0);
  assert.ok(slot.settled && lower.equals(slot.mesh.matrix) && crown.equals(slot.top.mesh.matrix));
  for(const p of [footprint,lowerMid,upperMid])assertPassable(p);
  world=plant();world.walk(origin);
  ({slot} = world);
  assert.equal(slot.mesh.geometry,geometry);
  assert.equal(slot.shadow,shadow);
  assert.equal(slot.top,undefined);
  assert.ok(standing.equals(slot.mesh.matrix) && sweep(footprint,.24));
  assert.equal(cut(1,5),"cut");
  world.beginCut();assert.equal(cut(1,5),"felled");
});

test("a blade hit shakes only its tree and releases the matching canopy leaves once", async () => {
  const world=plant();world.walk(new Vector3());
  let {slot}=world;
  const nearby=trees.slots.find(s=>s!==slot);
  const leaves=slot.mesh.parent.getObjectByName("Falling leaves");
  const {x,z}=slot.mesh.position;
  const a=new Triangle(new Vector3(x-.7,1,z-.8),new Vector3(x+.65,1,z-.8),new Vector3(x+.65,1,z+.8));
  const b=new Triangle(a.a.clone(),a.c.clone(),new Vector3(x-.7,1,z+.8));
  const strike=()=>world.strike(a,b,1);
  assert.equal(strike(),"cut");
  assert.equal(strike(),undefined);
  world.tick(.08);
  const motion=slot.canopy, shed=()=>trees.shed.get(slot.key);
  assert.equal(motion.deform(new Vector3(1,.1,0)).x,1);
  assert.ok(motion.deform(new Vector3(0,5,0)).applyMatrix4(slot.placement).z>z+.15);
  assert.equal(nearby.canopy.flex.value.lengthSq(),0);
  const count=leaves.geometry.instanceCount;
  assert.ok(count>0 && count<shed());
  const sample=slot.model.leafStart;
  assert.equal(slot.model.geometry.getAttribute("leafOrder").getX(sample),1);
  const branch=motion.deform(new Vector3().fromBufferAttribute(slot.model.geometry.getAttribute("center"),sample)).applyMatrix4(slot.placement);
  const first=new Vector3().fromBufferAttribute(leaves.geometry.getAttribute("center"),0);
  assert.ok(first.distanceTo(branch)<.6 && first.y>1.8);
  assert.equal(leaves.geometry.getAttribute("pigment").getX(0),slot.model.geometry.getAttribute("pigment").getX(sample));
  for(let i=0;i<32;i++)world.tick(1/60);
  assert.equal(leaves.geometry.instanceCount,shed());
  assert.equal(slot.mesh.material.uniforms.releasedLeaves.value,shed());
  assert.ok(new Vector3().fromBufferAttribute(leaves.geometry.getAttribute("center"),0).y<first.y);
  const total=shed();
  world.walk(new Vector3(200,0,500));world.walk(new Vector3());
  ({slot}=world);
  assert.equal(slot.canopy.released.value,total);
  for(let i=0;i<480;i++)world.tick(1/60);
  assert.equal(leaves.geometry.instanceCount,0);
  assert.equal(slot.canopy.flex.value.lengthSq(),0);
  r.wood.bump({oak:slot.oak},new Vector2(1,0),5);
  world.tick(.1);
  assert.ok(leaves.geometry.instanceCount>0 && shed()>total);
  assert.equal(world.scar.damage,1);
  world.beginCut();assert.equal(strike(),"cut");
  world.beginCut();assert.equal(strike(),"felled");
  world.tick(.5);
  assert.equal(slot.top.mesh.material.uniforms.releasedLeaves.value,shed());
  assert.ok(leaves.geometry.instanceCount>total);
  plant().walk(new Vector3());
  assert.equal(leaves.geometry.instanceCount,0);
  assert.equal(slot.canopy.released.value,0);
});
