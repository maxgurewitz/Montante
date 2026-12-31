import assert from "node:assert/strict";
import { after, before, test } from "node:test";
import { createServer } from "vite";
import { Frustum, Group, Matrix4, PerspectiveCamera, ShaderMaterial, Vector3 } from "three";

let server, MeadowGrid, groundY, groundSurface;
before(async()=>{
  server=await createServer({server:{middlewareMode:true,hmr:false,ws:false,watch:null},appType:"custom"});
  ({MeadowGrid}=await server.ssrLoadModule("/src/meadow.ts"));
  ({groundY}=await server.ssrLoadModule("/src/world.ts"));
  ({groundSurface}=await server.ssrLoadModule("/src/groundSurface.ts"));
});
after(async()=>{await server?.close();});

const v=(x,y,z)=>new Vector3(x,y,z);
const lush={
  cover:{sample:(_x,_z,out)=>out.set(.72,0,.5,.5)},
  samplePatches:(_x,_z,_field,out)=>out.set(.85,.3,0),
};
function field(){
  const grid=new MeadowGrid(7189,lush);
  grid.stream(0,0);
  return grid;
}
function nearby(grid,x,z,r){
  const found=[];
  for(const tile of grid.tiles){
    const {plant,track,geometry}=tile;
    for(let i=0;i<geometry.instanceCount;i++){
      const dx=plant.getX(i)-x,dz=plant.getY(i)-z;
      if(dx*dx+dz*dz<r*r)found.push({tile,i,dx,dz,bend:Math.hypot(track.getX(i),track.getY(i)),cut:track.getW(i)});
    }
  }
  return found;
}

test("a clearing admits light from the exposed side across tile boundaries",()=>{
  const grid=new MeadowGrid(7189,{
    ...lush,cover:{sample:(x,z,out)=>out.set(x>=0?0:.72,0,.5,.5)},
  });
  grid.stream(0,0);
  const exposure=()=>nearby(grid,-.23,0,.25).map(({tile,i})=>[
    tile.shelter.getX(i),tile.shelter.getZ(i),
  ]);
  const edge=exposure();
  assert.ok(edge.length>0);
  assert.ok(edge.every(([east,west])=>east===0 && west>.8));
  assert.equal(grid.standingCover(1,0,.9),0);
  assert.ok(grid.standingCover(-1,0,.9)>.7);
  grid.stream(80,20);
  grid.stream(0,0);
  assert.deepEqual(exposure(),edge);
});

test("the sprint view streams distant plumes, including on a stationary camera turn",()=>{
  const grid=field(),root=new Group(),material=new ShaderMaterial();
  const camera=new PerspectiveCamera(46,390/844,.12,200);
  camera.zoom=.915*.97;
  camera.updateProjectionMatrix();
  const look=(z,low,sign=1)=>{
    camera.position.set(0,low?4.755:12.15,z+sign*10.77);
    camera.lookAt(0,low?.78:.5,z-sign*2.15);
    camera.updateMatrixWorld();
    const view=new Frustum().setFromProjectionMatrix(new Matrix4().multiplyMatrices(camera.projectionMatrix,camera.matrixWorldInverse));
    grid.stream(0,z,view);
    grid.draw(root,material,0,z,view);
  };
  const visible=(z)=>grid.tiles.find(t=>t.mesh?.visible && t.x===-1 && t.z===z);
  look(0,false);
  const far=visible(-6); // 25–30 m ahead, beyond the old streaming square.
  assert.ok(far && far.geometry.drawRange.count>0);
  const plumeOnly=far.geometry.drawRange.start;
  assert.ok(plumeOnly>0);
  look(-1.5,false);
  assert.equal(visible(-6),far);
  assert.ok(far.geometry.drawRange.start<plumeOnly,"the near edge still needs the tall leaf");
  look(3.8,false);
  assert.equal(visible(-3).geometry.drawRange.start,0,"keep short leaves through the last visible roots");
  look(4.2,false);
  assert.ok(visible(-3).geometry.drawRange.start>0);
  look(0,true);
  assert.ok(visible(-9));
  assert.ok(!visible(6));
  grid.press(v(0,0,0),0,5,.8,1,1);
  const track=nearby(grid,0,0,.5).map(s=>s.bend);
  look(0,true,-1);
  assert.ok(!visible(-9));
  assert.ok(visible(6));
  assert.deepEqual(nearby(grid,0,0,.5).map(s=>s.bend),track);
  const capacity=grid.tiles.length;
  look(0,true);
  assert.ok(visible(-9));
  assert.equal(grid.tiles.length,capacity,"reuse the far tiles on a return pan");
  material.dispose();
});

test("tall grass leaves broad areas of short turf without thinning the surviving stands",()=>{
  const grid=new MeadowGrid(7189,lush);
  let total=0, open=0, dense=0;
  for(const [x,z] of [[0,0],[-152,88],[344,192],[0,-192]]){
    grid.stream(x,z);
    for(const tile of grid.tiles){
      if(Math.abs(tile.x*5+2.5-x)>=15 || Math.abs(tile.z*5+2.5-z)>=15)continue;
      const density=tile.geometry.instanceCount/tile.plant.count;
      total++;
      if(density<.05)open++;
      if(density>.8)dense++;
    }
  }
  assert.ok(open>total*.55,`open tiles: ${open}/${total}`);
  assert.ok(dense>=4,`dense tiles: ${dense}/${total}`);
});

test("a dense seeded stand has open paths, even after recycling distant tiles",()=>{
  const site=groundSurface(7189),grid=new MeadowGrid(7189,site);
  const here=(x,z)=>{site.cover.update(Math.floor(x/8)*8,Math.floor(z/8)*8);grid.stream(x,z);};
  try{
    here(7.5,6.4);
    const start=nearby(grid,7.5,6.4,1.8);
    assert.ok(start.length>150);
    assert.ok(start.some(({tile,i})=>tile.plant.getZ(i)>1.3));
    // The opening stand runs across the tile boundaries at z=5 and z=10.
    for(let z=1;z<=10.5;z+=.5)
      assert.ok(nearby(grid,7.5,z,.5).length>10,`gap in the opening stand at z=${z}`);
    assert.ok(nearby(grid,7.5,-3,1.8).length<20);
    const turf={};
    site.sampleSurface(3.25,4,turf);
    assert.ok(turf.grass>.85);
    assert.equal(grid.press(v(3.25,0,4),0,1,.79,1,1),0,"short turf retains its own footsteps only");
    grid.press(v(7.5,0,6.4),1,0,.8,1,2);
    const memory=grid.tiles.map(t=>t.track.array);
    const roots=start.map(({dx,dz})=>[dx,dz]);
    here(-69,87);
    here(7.5,6.4);
    grid.tiles.forEach((t,i)=>assert.equal(t.track.array,memory[i]));
    const fresh=nearby(grid,7.5,6.4,1.8);
    assert.deepEqual(fresh.map(({dx,dz})=>[dx,dz]),roots);
    assert.ok(fresh.every(s=>s.bend===0 && s.cut===2));
  }finally{site.material.dispose();}
});

test("nearby stalks catch wounds and killing sprays at two positions within the same stand",()=>{
  const site=groundSurface(7189), grid=new MeadowGrid(7189,site);
  const x=7.5,z=6.4;
  try{
    site.cover.update(0,0);
    grid.stream(x,z);
    const target=v(x,1,z-1.8);
    grid.stain(target,v(-1,0,0),1,false);
    const stained=(p,time)=>nearby(grid,p.x,p.z,2.2).filter(({tile,i})=>
      tile.pigment.getY(i)>0 && tile.pigment.getW(i)>=time);
    assert.ok(stained(target,1).length>=3);
    target.x+=1;
    grid.stain(target,v(1,0,0),2,true);
    assert.ok(stained(target,2).length>=15);
  }finally{site.material.dispose();}
});

test("rustle strength drops in a trampled track, recovers with the stalks and stops on stubble",()=>{
  const grid=field();
  const step=t=>grid.press(v(0,0,0),0,6,.77,.97,t);
  const fresh=step(1);
  assert.ok(fresh>.8);
  assert.ok(step(1.1)<fresh*.62);
  assert.equal(step(10),fresh);
  const cut=(y,time)=>grid.cut(v(-1,y,-1),v(-1,y,1),v(1,y,-1),v(1,y,1),time,{add(){}});
  assert.ok(cut(groundY+.52,20)>0);
  assert.equal(cut(groundY+.71,21),0);
  assert.ok(cut(groundY+.11,22)>0,"cutting stems below a previous cut is audible");
  assert.equal(step(23),0);
});

test("splashes follow the strike, stay on the cut stalks as they bend, and clear on tile reuse",()=>{
  const grid=field(),p=v(0,.98,0);
  grid.cut(v(-1,.56,-1),v(-1,.56,1),v(1,.56,-1),v(1,.56,1),1,{add(){}});
  grid.stain(p,v(1,0,0),3,true);
  const marks=()=>nearby(grid,0,0,3).filter(({tile,i})=>tile.pigment.getY(i)>0);
  const hit=marks();
  assert.ok(hit.length>20);
  assert.ok(hit.filter(s=>s.dx>0).length>.75*hit.length);
  const heights=hit.map(({tile,i,cut})=>{
    const h=tile.pigment.getZ(i)*tile.plant.getZ(i);
    assert.ok(h>0 && h<=cut);
    assert.ok(tile.pigment.getW(i)>=3 && tile.pigment.getW(i)<3.2);
    return h;
  });
  assert.ok(Math.max(...heights)-Math.min(...heights)>.4);
  grid.press(p,1,0,1,1,3.4);
  assert.deepEqual(marks().map(({tile,i})=>tile.pigment.getZ(i)*tile.plant.getZ(i)),heights);
  grid.stream(-100,100);grid.stream(0,0);
  assert.equal(marks().length,0);
});

test("centipede ichor uses the teal side of the grass stain channel",()=>{
  const grid=field();
  grid.stain(v(0,1,0),v(1,0,0),3,true,"teal");
  const splashes=nearby(grid,0,0,3).filter(({tile,i})=>tile.pigment.getW(i)>=3);
  assert.ok(splashes.length>20);
  assert.ok(splashes.every(({tile,i})=>tile.pigment.getY(i)<0));
});

test("a moving contact bends the trail forward across tile seams, then lighter contact can take over after recovery",()=>{
  const grid=field();
  grid.press(v(0,0,0),0,-8,.85,1,5);
  const inside=nearby(grid,0,0,.24);
  assert.equal(new Set(inside.map(s=>s.tile)).size,4);
  assert.ok(inside.every(({tile,i,bend})=>bend>.95 && tile.track.getY(i)<0));
  assert.ok(nearby(grid,0,0,2).filter(s=>s.dx**2+s.dz**2>.85**2).every(s=>s.bend===0));
  grid.press(v(0,0,0),0,9,.85,.64,5.1);
  assert.ok(inside.every(({tile,i})=>tile.track.getY(i)<0));
  grid.press(v(0,0,0),0,9,.85,.64,14);
  assert.ok(inside.every(({tile,i})=>tile.track.getY(i)>0));
  grid.press(v(0,0,0),0,0,1.6,1.2,15);
  assert.ok(inside.every(({tile,i,dx,dz})=>tile.track.getX(i)*dx+tile.track.getY(i)*dz>0));
});

test("the swept blade cuts at its actual height, frees each head once, and leaves stubble across adjacent tiles",()=>{
  const grid=field(),heads=[];
  const debris={add:head=>heads.push(head)};
  const swipe=(y,t)=>grid.cut(v(-1,y,-1),v(-1,y,1),v(1,y,-1),v(1,y,1),t,debris);
  swipe(2,1);
  assert.equal(heads.length,0);
  swipe(groundY+.57,2);
  assert.ok(heads.length>90 && heads.every(h=>h.throwX>0 && h.at>0 && h.at<=.95));
  const count=heads.length;
  swipe(groundY+.75,3);
  assert.equal(heads.length,count);
  grid.stream(-.5,-.5);
  const zone=nearby(grid,0,0,2);
  assert.ok(zone.filter(s=>Math.max(Math.abs(s.dx),Math.abs(s.dz))<.95).every(s=>Math.abs(s.cut-.57)<.001));
  assert.ok(zone.filter(s=>Math.max(Math.abs(s.dx),Math.abs(s.dz))>1.2).every(s=>s.cut===2));
  swipe(groundY+.27,4);
  assert.ok(nearby(grid,0,0,.8).every(s=>Math.abs(s.cut-.27)<.001));
});

test("vertical strokes leave narrow cuts, and high swings pass over pressed grass",()=>{
  const grid=field(),debris={add(){}};
  grid.press(v(0,0,0),0,4,1,1,1);
  grid.cut(v(-1,.72,0),v(1,.72,0),v(-1,.72,.3),v(1,.72,.3),1.2,debris);
  assert.ok(nearby(grid,0,0,.25).every(s=>s.cut===2));
  const fresh=field();
  fresh.cut(v(-1,1,0),v(1,1,0),v(-1,1,0),v(1,groundY,0),10,debris);
  const strip=nearby(fresh,0,0,1.2);
  assert.ok(strip.some(s=>s.dx>.75 && s.cut<.2));
  assert.ok(strip.some(s=>s.dx<-.6 && s.cut>.65 && s.cut<1.1));
  assert.ok(strip.filter(s=>Math.abs(s.dz)>.2).every(s=>s.cut===2));
});

test("a new seed preserves the grass and cuts at the sword without keeping distant stands",async()=>{
  const {Clearing}=await server.ssrLoadModule("/src/worldSeed.ts");
  const grid=field(),area=new Clearing(0,0);
  const local=()=>nearby(grid,0,0,3.1).map(({dx,dz,cut})=>[dx,dz,cut]).sort();
  const distant=()=>nearby(grid,0,0,13).filter(({dx,dz})=>dx*dx+dz*dz>36).map(({dx,dz})=>[dx,dz]).sort();
  const [root]=nearby(grid,0,0,2);
  root.tile.track.setW(root.i,.17);
  const patch=local(),fieldBefore=distant();
  grid.reseed(-42,area);
  grid.stream(0,0);
  assert.deepEqual(local(),patch);
  assert.notDeepEqual(distant(),fieldBefore);
  grid.stream(170,150);
  grid.stream(0,0);
  assert.deepEqual(local(),patch);
});
