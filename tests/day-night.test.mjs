import { execFileSync } from "node:child_process";
import assert from "node:assert/strict";
import { after, before, test } from "node:test";
import { createServer } from "vite";
import { BufferGeometry } from "three";

let server, DayNightCycle, waveHour, dayNight, splatMesh;
before(async () => {
  server = await createServer({server:{middlewareMode:true,hmr:false,ws:false,watch:null},appType:"custom"});
  ({DayNightCycle, waveHour, dayNight} = await server.ssrLoadModule("/src/dayNight.ts"));
  ({splatMesh} = await server.ssrLoadModule("/src/splats.ts"));
});
after(async () => { await server?.close(); });

test("a new run opens at 7:30 in the morning with the sun above the eastern horizon", () => {
  const cycle = new DayNightCycle();
  const {solar} = cycle.uniform.value;
  assert.equal(cycle.hour, 7.5);
  assert.ok(solar.x > 0 && solar.y > 0);
});

test("the fairy glow narrows through dawn and regains its night radius through dusk", () => {
  const cycle = new DayNightCycle();
  const scale = hour => {
    cycle.setHour(hour);
    return cycle.uniform.value.fairyGlowScale;
  };
  assert.equal(scale(0), 1);
  assert.equal(scale(7.5), .5);
  assert.equal(scale(12), .5);
  assert.equal(scale(21), 1);
  for (const hour of [5.5, 6, 6.5, 7]) {
    assert.ok(scale(hour - .01) > scale(hour));
    assert.ok(Math.abs(scale(hour) - scale(24 - hour)) < 1e-12);
  }
});

test("wave progress holds the opening in morning and the first boss at sunset, then carries on through night",()=>{
  assert.equal(waveHour(1),7.5);
  assert.equal(waveHour(1,1),9);
  assert.equal(waveHour(5),17.65);
  assert.equal(waveHour(5,1),18.35);
  assert.ok(waveHour(8)<24 && waveHour(8,1)>24);
  for(let wave=1;wave<=30;wave++){
    assert.equal(waveHour(wave,1),waveHour(wave+1));
    assert.ok(waveHour(wave,.5)>waveHour(wave));
  }
  assert.equal(waveHour(11)-waveHour(1),24);
});

test("the sky eases forward across midnight independently of frame rate and holds at the encounter target", () => {
  for (const hz of [20, 60, 120]) {
    const cycle = new DayNightCycle();
    cycle.setHour(23.9);
    const target=waveHour(8,.5);
    for (let i=0;i<hz;i++) cycle.approachHour(target,1/hz);
    assert.ok(Math.abs(cycle.hour-(target+(23.9-target)*Math.exp(-2)-24))<1e-8);
    for(let i=0;i<hz*20;i++) cycle.approachHour(target,1/hz);
    assert.ok(Math.abs(cycle.hour-(target-24))<1e-8);
  }
  const cycle = new DayNightCycle();
  const start = cycle.hour, before = cycle.uniform.value.direction.clone();
  for (let i=0;i<1440;i++) {
    cycle.setHour(start+i/60);
    const {direction,diffusion,shadowStrength}=cycle.uniform.value;
    assert.ok(before.angleTo(direction)<.13);
    assert.ok(Math.abs(direction.length()-1)<1e-8 && direction.y>0);
    assert.ok(cycle.shadowSlope.length()<3.71 && diffusion>0 && shadowStrength>0 && shadowStrength<1);
    before.copy(direction);
  }
});

test("dawn and dusk cast opposing long shadows, and moonlit material clones keep following the clock", () => {
  const geometry = new BufferGeometry(), original=splatMesh(geometry).material, copy=original.clone();
  const light=copy.uniforms.daylight.value;
  const originalHour=dayNight.hour;
  try {
    assert.equal(light,dayNight.uniform.value);
    assert.equal(copy.uniforms.companion.value,original.uniforms.companion.value);
    dayNight.setHour(6.5);
    const dawnSoftness=light.diffusion, dawnBlue=light.direct.b/light.direct.r;
    assert.ok(dayNight.shadowSlope.x < -2);
    dayNight.setHour(17.8);
    assert.ok(dayNight.shadowSlope.x > 2);
    assert.ok(light.direct.b/light.direct.r < dawnBlue);
    dayNight.setHour(12);
    assert.ok(dayNight.shadowSlope.length()<.7 && light.diffusion<dawnSoftness);
    const noon=light.direct.r;
    dayNight.setHour(0);
    assert.ok(light.solar.y<0 && light.lunar.y>0 && light.direct.b>light.direct.r);
    assert.ok(light.direct.r<noon*.3 && light.ambient.b>light.ambient.r);
  } finally {
    dayNight.setHour(originalHour);
    original.dispose(); copy.dispose(); geometry.dispose();
  }
});

test("the shipped horizons and tree visibility match the procedural source geometry", () => {
  execFileSync(process.execPath,["tools/bake_lighting.mjs","--check"],{cwd:new URL("../",import.meta.url)});
});

test("mud retains a darker pigment and more film in clod hollows, with its own baked horizon",async()=>{
  const {bakedBytes,horizonSize:n}=await server.ssrLoadModule("/src/lightingBake.ts");
  const {makeDetail}=await server.ssrLoadModule("/src/groundSurface.ts");
  const detail=makeDetail();
  try{
    const wet=bakedBytes("mud-material",2*n*n), drySky=bakedBytes("soil",4*n*n), wetSky=bakedBytes("mud",4*n*n);
    const {data,width}=detail.bed.image, step=width/n;
    const low=[], high=[];
    for(let y=0;y<n;y++)for(let x=0;x<n;x++){
      let height=0;
      for(let j=0;j<step;j++)for(let i=0;i<step;i++)height+=data[4*((step*y+j)*width+step*x+i)+2]/(255*step*step);
      const k=2*(y*n+x);
      if(height<.18)low.push(k);
      if(height>.32)high.push(k);
    }
    const mean=(indices,c)=>indices.reduce((sum,k)=>sum+wet[k+c],0)/indices.length;
    assert.ok(low.length>100 && high.length>100);
    assert.ok(mean(low,0)+35<mean(high,0));
    assert.ok(mean(low,1)>mean(high,1)+75);
    assert.ok(wetSky.reduce((s,x)=>s+x,0)<drySky.reduce((s,x)=>s+x,0)*.94,"water fills hollows and lowers the surrounding horizon");
  }finally{for(const texture of Object.values(detail))texture.dispose();}
});

test("left and right bootprints register at the planted soles, carry the ground mix, and fade on the game clock",async()=>{
  const {Footprints}=await server.ssrLoadModule("/src/footprints.ts");
  const {Object3D,Matrix4,Vector3,Vector4}=await import("three");
  const ground=[
    {dirt:0,rock:1,grass:0,damp:0},{dirt:1,rock:0,grass:0,damp:0},{dirt:1,rock:0,grass:0,damp:1},
  ];
  const trail=new Footprints((x,z,out)=>Object.assign(out,ground[Math.round(x)]),new Vector4());
  const boot=new Object3D(),m=new Matrix4(),origin=new Vector3();
  try{
    for(let i=0;i<3;i++){
      boot.position.set(i,.078,0);boot.rotation.y=i*.31;
      trail.plant(boot,i%2===1,4,.8);
      trail.mesh.getMatrixAt(i,m);origin.setFromMatrixPosition(m);
      const sole=boot.localToWorld(new Vector3(0,-.07,-.082));
      assert.ok(Math.hypot(sole.x-origin.x,sole.z-origin.z)<.00001);
      const forward=new Vector3(0,0,-1).transformDirection(m);
      assert.ok(forward.dot(new Vector3(0,0,-1).transformDirection(boot.matrixWorld))>.9999);
    }
    const contacts=trail.mesh.geometry.getAttribute("contact");
    assert.ok(contacts.getZ(0)<0 && contacts.getZ(1)>0 && contacts.getZ(2)<0);
    const strengths=[0,1,2].map(i=>Math.abs(contacts.getZ(i)));
    assert.ok(strengths[0]<strengths[1]*.3 && strengths[1]<strengths[2]*.8);
    assert.ok(contacts.getY(0)<contacts.getY(1) && contacts.getY(1)<contacts.getY(2));
    boot.position.y=2;trail.plant(boot,true,5,1);
    assert.equal(trail.mesh.count,3);
    trail.update(9);assert.equal(trail.mesh.visible,true);
    trail.update(20);assert.equal(trail.mesh.visible,false);
    trail.reset();assert.equal(trail.mesh.count,0);
  }finally{trail.mesh.geometry.dispose();trail.mesh.material.dispose();}
});
