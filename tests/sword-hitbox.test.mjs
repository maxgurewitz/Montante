import assert from "node:assert/strict";
import { after, before, test } from "node:test";
import { Box3, BufferGeometry, Float32BufferAttribute, Matrix4, Mesh, Plane, Sphere, Texture, TextureLoader, Triangle, Vector2, Vector3 } from "three";
import { createServer } from "vite";
import { surfaceOf } from "./columns.support.mjs";

let server, SwordHitbox, BladeSweepPath, BladeVolume, swordContactInterval, bladeLength, bladeContact, ramContact, trunkContact, skinOf;
before(async () => {
  server = await createServer({ server: { middlewareMode: true, hmr: false, ws: false, watch: null }, appType: "custom" });
  ({ SwordHitbox, BladeVolume, BladeSweepPath } = await server.ssrLoadModule("/src/swordHitbox.ts"));
  ({ swordContactInterval } = await server.ssrLoadModule("/src/motion.ts"));
  ({ bladeLength } = await server.ssrLoadModule("/src/greatsword.ts"));
  ({ skinOf } = await server.ssrLoadModule("/src/skeleton.ts"));
  const { bladeContact: cutSkin } = await server.ssrLoadModule("/src/skin.ts"), { ramContact: cutRam } = await server.ssrLoadModule("/src/chimeraRam.ts");
  bladeContact = (mesh, ...blade) => cutSkin(surfaceOf(skinOf, mesh), ...blade);
  ramContact = (mesh, ...blade) => cutRam(surfaceOf(skinOf, mesh), ...blade);
  ({ trunkContact } = await server.ssrLoadModule("/src/trunk.ts"));
});
after(() => server?.close());

test("the montante keeps the original length and its narrow graft fits over the point", async () => {
  const { greatsword, swordPoint, bladeHalfWidthAt, graftSections } = await server.ssrLoadModule("/src/greatsword.ts");
  const { buildHeroPart, buildSwordPoint } = await server.ssrLoadModule("/src/heroSurface.ts");
  assert.ok(Math.abs(greatsword.tip-greatsword.pommel-2.72)<1e-9);
  assert.ok(Math.abs(bladeLength-2.105)<1e-9);
  assert.ok(Math.abs(swordPoint.tip-greatsword.heel-1.5*bladeLength)<1e-9);
  const base=buildHeroPart("weapon",0), graft=buildSwordPoint();
  const heights=base.map(sample=>sample.p[1]);
  assert.ok(Math.abs(Math.min(...heights)-greatsword.pommel)<.01);
  assert.ok(Math.abs(Math.max(...heights)-greatsword.tip)<.02);
  assert.ok(Math.abs(Math.max(...graft.map(sample=>sample.p[1]))-swordPoint.tip)<.02);
  for (const [height,halfWidth] of graftSections.filter(row=>row[0]<greatsword.tip)) {
    const original=bladeHalfWidthAt(height,false);
    assert.ok(halfWidth>original && halfWidth-original<.01,"socket clears the steel with a narrow lip");
  }
});

function sweep(from, to, extended = false, volume = new SwordHitbox(), slamReach = 0) {
  const reach = bladeLength * (extended ? 1.5 : 1);
  const endpoint = (matrix, y) => new Vector3(0, y, 0).applyMatrix4(matrix);
  const a = new Triangle(endpoint(from, 0), endpoint(from, reach), endpoint(to, reach));
  const b = new Triangle(a.a, a.c, endpoint(to, 0));
  volume.sweep(from, to, extended, slamReach);
  return { a, b, volume };
}

test("the blade's rotating local profile extends at both edges and the tip, and tapers above the heel", () => {
  const pose = new Matrix4().makeRotationZ(-1.3).multiply(new Matrix4().makeRotationY(.8)).setPosition(641, 2.1, -80);
  const {volume} = sweep(pose, pose);
  const inside = (x, y, z = 0) => volume.contains(new Vector3(x, y, z).applyMatrix4(pose));
  for (const sign of [-1, 1]) {
    assert.ok(inside(sign*.29, 1.4));
    assert.ok(!inside(sign*.32, 1.4));
    assert.ok(!inside(sign*.24, 2.2));
  }
  assert.ok(inside(.035, 2.27));
  assert.ok(!inside(.035, 2.30));
  assert.ok(!inside(0, -.02));
  assert.ok(!inside(0, 1, .075));
});

// Give the posed part one known skin sample, so a positive contact can't
// come from its bounding box overlapping an empty corner of the sweep.
function target(x, y, z) {
  const geo = new BufferGeometry();
  geo.setAttribute("center", new Float32BufferAttribute([0,0,0], 3));
  geo.setAttribute("finish", new Float32BufferAttribute([0], 1));
  geo.boundingBox = new Box3(new Vector3(-.012,-.012,-.012), new Vector3(.012,.012,.012));
  geo.boundingSphere = new Sphere(new Vector3(), .021);
  const mesh = new Mesh(geo);
  mesh.position.set(x, y, z);
  mesh.scale.set(1.2, .7, .9);
  mesh.updateMatrixWorld();
  return mesh;
}

test("between-frame edge and tip grazes hit enemy skin, the ram and bark in either swing direction", () => {
  for (const direction of [-1, 1]) {
    const frame = z => new Matrix4().makeTranslation(0, 0, z * direction);
    const {a, b, volume} = sweep(frame(-.4), frame(.4));
    for (const [x, y, expected] of [[-.28,1,true], [.28,1,true], [.035,2.25,true],
      [.36,1,false], [.035,2.33,false], [.24,2.22,false]]) {
      const mesh = target(x, y, 0);
      const ring = {center:mesh.position, radius:.012};
      assert.equal(bladeContact(mesh, a, b), undefined);
      assert.equal(ramContact(mesh, a, b), undefined);
      assert.equal(trunkContact([ring], a, b), undefined);
      const hit = bladeContact(mesh, a, b, volume);
      const ram = ramContact(mesh, a, b, undefined, volume);
      assert.equal(!!hit, expected);
      assert.equal(!!ram, expected);
      assert.equal(!!trunkContact([ring], a, b, volume), expected);
      if (expected) {
        assert.ok(hit.point.distanceTo(mesh.position) < 1e-8);
        assert.ok(ram.point.distanceTo(mesh.position) < 1e-8);
      }
      mesh.geometry.dispose();
      mesh.material.dispose();
    }
  }
});

test("side cuts stay live into follow-through while cancelled cuts and the slam lift stay harmless", () => {
  const interval = new Vector2();
  for (const [previous,next,special,expected] of [
    [-1,0,undefined,false], [.04,.10,undefined,false], [.24,.29,undefined,true],
    [.65,.67,undefined,true], [.71,.80,undefined,true], [.86,.97,undefined,false],
    [.24,.19,undefined,false], [.24,.24,undefined,false],
    [.18,.28,"slam",false], [.39,.51,"slam",true], [.70,.82,"backSlam",false],
  ]) assert.equal(swordContactInterval(previous,next,special,interval),expected);
  for (const [a,b,special,lo,hi] of [
    [.09,.13,undefined,.5,1], [.84,.89,undefined,0,.2],
    [.28,.32,"backSlam",.5,1], [.64,.68,"slam",0,.5],
  ]) {
    assert.ok(swordContactInterval(a,b,special,interval));
    assert.ok(interval.distanceTo(new Vector2(lo,hi)) < 1e-8);
  }
});

test("fast rotating blades reach the outside of the arc between frames in both directions", () => {
  const path = new BladeSweepPath(), volume = new SwordHitbox();
  const pose = radians => new Matrix4().makeRotationZ(radians).setPosition(2,1,-3);
  for (const direction of [-1,1]) for (const extended of [false,true]) {
    const from = pose(-direction * Math.PI/3), to = pose(direction * Math.PI/3);
    const length = bladeLength * (extended ? 1.5 : 1);
    const touched = target(2,1+length,-3), beyond = target(2,1+length+.3,-3);
    const single = sweep(from,to,extended,volume);
    assert.ok(!bladeContact(touched,single.a,single.b,volume), "the single chord misses the tip's arc");
    let time = 0, hit = false, outside = false;
    path.trace(from,to,new Vector2(0,1),.02,(a,b,dt) => {
      const ribbon = sweep(a,b,extended,volume);
      hit ||= !!bladeContact(touched,ribbon.a,ribbon.b,volume);
      outside ||= !!bladeContact(beyond,ribbon.a,ribbon.b,volume);
      time += dt;
    });
    assert.ok(hit && !outside);
    assert.ok(Math.abs(time-.02)<1e-9);
    // Keep only the first quarter of that movement. The rest belongs to recovery.
    path.trace(from,to,new Vector2(0,.25),.02,(a,b) => {
      const ribbon = sweep(a,b,extended,volume);
      assert.ok(!bladeContact(touched,ribbon.a,ribbon.b,volume));
    });
    for (const mesh of [touched,beyond]) { mesh.geometry.dispose(); mesh.material.dispose(); }
  }
});

test("the animated steel contacts skin at the opening, middle and finish of either slash", async t => {
  t.mock.method(TextureLoader.prototype, "load", () => new Texture());
  const { Figure } = await server.ssrLoadModule("/src/figures.ts");
  const hero = new Figure(false,0), path = new BladeSweepPath(), interval = new Vector2();
  const volume = new SwordHitbox();
  try {
    for (const side of [-1,1]) for (const speed of [0,1]) {
      const gait = { phase: .6, lean: .42*speed, bank: 0, travelAngle: 0, carry: speed, brace: 0 };
      const pose = phase => {
        hero.animate(phase,speed,phase,side,0,gait);
        hero.bladeHeel.updateWorldMatrix(true,false);
        return hero.bladeHeel.matrixWorld.clone();
      };
      for (const phase of [.23,.49,.75]) {
        const point = new Vector3(0,bladeLength*.92,0).applyMatrix4(pose(phase));
        const mesh = target(...point.toArray());
        const previous = phase-.008, next = phase+.008;
        assert.ok(swordContactInterval(previous,next,undefined,interval));
        let hit = false;
        path.trace(pose(previous),pose(next),interval,.02,(a,b) => {
          const ribbon = sweep(a,b,false,volume);
          hit ||= !!bladeContact(mesh,ribbon.a,ribbon.b,volume);
        });
        assert.ok(hit, `missed blade at phase ${phase}, speed ${speed}, side ${side}`);
        mesh.geometry.dispose(); mesh.material.dispose();
      }
    }
  } finally { hero.dispose(); }
});

test("fitting the point extends ordinary, boss and tree contact, including the swept bevel", () => {
  const volume = new SwordHitbox(), local = new BladeVolume();
  const from = new Matrix4().makeTranslation(0,0,-.3), to = new Matrix4().makeTranslation(0,0,.3);
  const transform = new Matrix4().makeRotationZ(1.2).setPosition(7,-2,3);
  for (const extended of [false, true, false]) {
    const {a,b} = sweep(from, to, extended, volume);
    local.mapFrom(volume,p=>p.clone().applyMatrix4(transform));
    const length = extended ? 1.5*bladeLength : bladeLength;
    assert.ok(Math.abs(volume.bounds.max.y-length-.18)<1e-8);
    for (const [x,y,expected] of [[.17,2.7,extended],[.035,3.28,extended],[.035,3.36,false],[.34,2.7,false]]) {
      const mesh = target(x,y,0);
      assert.equal(!!bladeContact(mesh,a,b,volume),expected);
      assert.equal(!!ramContact(mesh,a,b,undefined,volume),expected);
      assert.equal(!!trunkContact([{center:mesh.position,radius:.008}],a,b,volume),expected);
      assert.equal(local.contains(mesh.position.clone().applyMatrix4(transform)),expected);
      mesh.geometry.dispose();mesh.material.dispose();
    }
  }
});

test("Gale gloves sweep a quarter beyond the bare blade", async () => {
  const {whirlwindBladeScale}=await server.ssrLoadModule("/src/whirlwind.ts");
  const volume=new SwordHitbox();
  // Lay the sword horizontally and move it past a target between frames.
  const pose=z=>new Matrix4().makeRotationZ(-Math.PI/2).setPosition(4,1,z);
  const near=target(4+1.20*bladeLength,1,0), far=target(4+1.25*(bladeLength+.18)+.08,1,0);
  for(const spinning of [false,true,false]){
    const from=pose(-.25), to=pose(.25);
    if(spinning){from.scale(whirlwindBladeScale);to.scale(whirlwindBladeScale);}
    const {a,b}=sweep(from,to,false,volume);
    assert.equal(!!bladeContact(near,a,b,volume),spinning);
    assert.equal(!!bladeContact(far,a,b,volume),false);
  }
  for(const mesh of [near,far]){mesh.geometry.dispose();mesh.material.dispose();}
});

test("the fitted Whirlwind blade, its bloodied steel and its hitbox extend and retract together", async t => {
  t.mock.method(TextureLoader.prototype,"load",()=>new Texture());
  const {Figure}=await server.ssrLoadModule("/src/figures.ts");
  const {FighterBlood}=await server.ssrLoadModule("/src/spatter.ts");
  const {setWhirlwindBlade}=await server.ssrLoadModule("/src/swordsmanPose.ts");
  const hero=new Figure(false,0), blood=new FighterBlood(hero), volume=new SwordHitbox();
  const spin=weight=>{setWhirlwindBlade(hero.hero,weight);hero.wear();};
  const weapon=hero.bladeHeel.parent;
  const pointAt=ratio=>weapon.localToWorld(new Vector3(.035,hero.bladeHeel.position.y+ratio*bladeLength,0));
  try {
    hero.setSwordPoint(true);
    const mesh=hero.pointCaster.bones[0].node;
    const stretch=mesh.material.uniforms.bladeStretch;
    for(const weight of [0,.5,1,.5,0]) {
      spin(weight);
      const heel=hero.bladeHeel.getWorldPosition(new Vector3());
      const tip=hero.bladeTip.getWorldPosition(new Vector3());
      const length=1.5*(1+.5*weight)*bladeLength;
      assert.ok(Math.abs(heel.distanceTo(tip)-length)<1e-6);
      assert.equal(mesh.material.uniforms.bladeStretch,stretch);
      assert.equal(stretch.value,1+.5*weight);
      volume.sweep(hero.bladeHeel.matrixWorld,hero.bladeHeel.matrixWorld,true);
      assert.ok(volume.contains(tip));
      assert.equal(volume.contains(pointAt(2.1)),weight===1);
      assert.ok(!volume.contains(pointAt(2.45)));
      if(weight===1) {
        blood.hit({point:pointAt(15),edgeFraction:.95,edgeSide:1,speed:12},false);
        assert.equal(mesh.material,weapon.children[0].material);
        assert.ok(Math.abs(mesh.material.uniforms.bloodMarks.value[0].y -
          (hero.bladeHeel.position.y+.95*1.5*bladeLength))<1e-6);
      }
    }
    hero.setSwordPoint(false);
    spin(1);
    assert.equal(stretch.value,1);
    assert.ok(!mesh.visible);
    assert.equal(hero.restingBladeLength,bladeLength);
  } finally {blood.reset();hero.dispose();}
});

test("edge blood stays on the steel while the kill sheen crosses both the base blade and its graft", async t => {
  t.mock.method(TextureLoader.prototype,"load",()=>new Texture());
  const {Figure}=await server.ssrLoadModule("/src/figures.ts");
  const {FighterBlood}=await server.ssrLoadModule("/src/spatter.ts");
  const {killFlash}=await server.ssrLoadModule("/src/killFlash.ts");
  const {bladeHalfWidthAt,greatsword}=await server.ssrLoadModule("/src/greatsword.ts");
  const hero=new Figure(false,0), blood=new FighterBlood(hero);
  const blade=hero.bladeHeel.parent.children[0], clean=blade.material;
  // First stain the base, fit the point to the bloodied sword, then hit with the extension.
  try {
    for(const [index,edgeFraction] of [.57,.89].entries()){
      const fitted=index===1;
      hero.setSwordPoint(fitted);
      if(fitted) assert.equal(hero.pointCaster.bones[0].node.material,blade.material);
      const y=greatsword.heel+edgeFraction*hero.restingBladeLength;
      blood.hit({point:new Vector3(40,1,0),edgeFraction,edgeSide:-1,speed:14},true);
      const {uniforms,defines}=blade.material;
      assert.ok(defines.BLADE_BLOOD && defines.SWORD_BLADE);
      assert.equal(uniforms.killPulse,killFlash.uniform);
      assert.equal(uniforms.killFrame,killFlash.frame);
      const stain=uniforms.bloodMarks.value[index*2];
      assert.ok(stain.w>0 && Math.abs(stain.y-y)<1e-6);
      assert.ok(stain.x<0 && -stain.x<=bladeHalfWidthAt(y,fitted));
      assert.ok(!fitted || y>greatsword.tip);
      const mark=stain.clone();
      killFlash.trigger(index,index*2);
      killFlash.update(.06);
      const early=uniforms.killPulse.value.y;
      killFlash.update(.13);
      assert.ok(early<.2 && uniforms.killPulse.value.y>.85 && uniforms.killPulse.value.x>0);
      killFlash.update(.1);
      assert.equal(uniforms.killPulse.value.x,0);
      assert.deepEqual(stain,mark);
    }
    // The Elder's blood and an ordinary enemy's blood can coexist on the blade.
    blood.hit({point:new Vector3(40,1,0),edgeFraction:.35,edgeSide:1,speed:14},true,"teal");
    const marks=blade.material.uniforms.bloodMarks.value;
    assert.ok(marks[0].w>0 && marks[2].w>0 && marks[4].w<0 && marks[5].w<0);
    blood.reset();
    assert.equal(blade.material,clean);
    assert.equal(hero.pointCaster.bones[0].node.material,clean);
  } finally {killFlash.reset();blood.reset();hero.dispose();}
});

test("the falling slam sweeps a height-scaled damage core inside the stagger ring", async () => {
  const {slamRadius,slamDamageFraction,normalLeapCeiling}=await server.ssrLoadModule("/src/leapArc.ts");
  const volume=new SwordHitbox();
  for (const extended of [false,true]) {
    const length=bladeLength*(extended ? 1.5 : 1);
    const frame=y=>new Matrix4().makeRotationX(Math.PI).setPosition(14,length+y,-9);
    const from=frame(2.3), to=frame(.03);
    const lower=slamRadius(1.9), higher=slamRadius(3.8);
    const probe=target(14+2,1.16,-9);
    for(const [ring,expected] of [[lower,false],[higher,true],[slamRadius(normalLeapCeiling),false]]){
      const {a,b}=sweep(from,to,extended,volume,ring*slamDamageFraction);
      assert.equal(!!bladeContact(probe,a,b,volume),expected);
      assert.equal(!!ramContact(probe,a,b,undefined,volume),expected);
      if(ring){
        for(const angle of [0,.54,1.74,3.01,4.2,5.68]){
          const p=r=>new Vector3(14+r*Math.cos(angle),1.16,-9+r*Math.sin(angle));
          assert.ok(volume.contains(p(ring*.72)));
          assert.ok(!volume.contains(p(ring*.78)));
        }
        assert.ok(!volume.contains(new Vector3(14+.6,-.7,-9)));
      }
    }
    probe.geometry.dispose();probe.material.dispose();
  }
});

test("indexed skin returns the same hits and wound anchors across a flexed ram collar", async () => {
  const {Skin, bladeContact: cutSkin} = await server.ssrLoadModule("/src/skin.ts"), {ramContact: cutRam} = await server.ssrLoadModule("/src/chimeraRam.ts");
  const {EnemyWounds} = await server.ssrLoadModule("/src/enemyWounds.ts");
  const {splatGeometry,splatMesh} = await server.ssrLoadModule("/src/splats.ts");
  const samples = Array.from({length:1024}, (_,i) => {
    const a = 2*Math.PI*(i%32)/32, y = Math.floor(i/32)/31;
    return {p:[.32*Math.cos(a), y, .34*Math.sin(a)], s:[.025,.025,.025], c:0x463626};
  });
  const mesh=splatMesh(splatGeometry(samples)), indexed=splatMesh(mesh.geometry.clone());
  // The same points in a single box, so that a blade is compared with every one.
  const whole=new Skin(mesh.geometry.clone()), {min,max}=whole.box;
  Object.assign(whole,{boxes:Float64Array.of(...min,...max),starts:Uint32Array.of(0,whole.count),order:Uint32Array.from({length:whole.count},(_,i)=>i)});
  const cells=skinOf(indexed.geometry);
  assert.ok(cells.cells>1 && whole.cells===1);
  const frames=[-.45,.1,.67].map(a=>new Matrix4().makeRotationZ(a).setPosition(0,.04,a*.28));
  const from=new Matrix4(), to=new Matrix4();
  const wounds=new EnemyWounds(true);
  let hits=0, misses=0;
  try {
    for(const target of [mesh,indexed]){
      target.rotation.y=.31; target.scale.set(1.1,.84,1.2); target.updateMatrixWorld();
    }
    for(const x of [-1.2,-.55,-.31,0,.24,.51,1.2]) {
      const {a,b,volume}=sweep(from.makeTranslation(x,-.3,-.13),to.makeTranslation(x+.03,-.25,.14));
      for(const query of [s=>volume.skinContact(s),s=>cutSkin(s,a,b,volume),s=>cutRam(s,a,b,frames,volume)]) {
        const exhaustive=query({skin:whole,matrixWorld:mesh.matrixWorld}), fast=query({skin:cells,matrixWorld:indexed.matrixWorld});
        assert.deepEqual(fast?.point.toArray(),exhaustive?.point.toArray());
        if(fast) hits++; else misses++;
      }
      const point=new Vector3(x,.27,0), blow={point,plane:a.getPlane(new Plane()),travel:new Vector3(0,0,1),speed:14};
      for(const m of [mesh,indexed]) wounds.slash(m,blow,a,b,1);
      assert.deepEqual(indexed.material.uniforms.cutCenters.value,mesh.material.uniforms.cutCenters.value);
    }
    assert.ok(hits && misses);
  } finally {
    for(const m of [mesh,indexed]) { m.geometry.dispose(); m.material.dispose(); }
    wounds.dispose();
  }
});
