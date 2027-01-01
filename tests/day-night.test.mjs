import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { gunzipSync } from "node:zlib";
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

test("the wave clock gives daylight a clear blue sky and keeps moonlit shadows dark",()=>{
  const cycle=new DayNightCycle();
  const light=cycle.uniform.value;
  for(let minute=0;minute<1440;minute++){
    const hour=minute/60;
    cycle.setHour(hour);
    if(hour>=7.5 && hour<=16){
      assert.ok(light.direct.r>2.4 && light.zenith.b>light.zenith.r);
      assert.ok(light.diffusion<=.11 && cycle.fog.density<.006);
      assert.ok(cycle.vignetteOpacity<.25);
    }else if(hour>=19.4 || hour<=4.7){
      assert.ok(light.ambient.g<.12 && light.direct.b>.55);
      assert.ok(light.horizon.b<.1 && light.shadowStrength>.65);
      assert.equal(cycle.vignetteOpacity,1);
    }
  }
});

test("the first boss sunset fades into night and daylight returns after dawn",()=>{
  const cycle=new DayNightCycle();
  const skyAt=hour=>{
    cycle.setHour(hour);
    const {ambient,horizon}=cycle.uniform.value;
    return {fill:ambient.g,afterglow:horizon.r,vignette:cycle.vignetteOpacity};
  };
  const sunset=skyAt(waveHour(5)), dusk=skyAt(waveHour(6)), night=skyAt(waveHour(7));
  assert.ok(sunset.fill>dusk.fill && dusk.fill>night.fill);
  assert.ok(sunset.afterglow>dusk.afterglow && dusk.afterglow>night.afterglow);
  const evening=skyAt(16.6), dawn=skyAt(6.8);
  assert.ok(skyAt(waveHour(4)).vignette<evening.vignette && evening.vignette<sunset.vignette);
  assert.ok(skyAt(6.4).vignette>dawn.vignette && dawn.vignette>skyAt(waveHour(1)).vignette);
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

test("the first morning leads to a sunset boss, two night waves and a morning boss",()=>{
  assert.equal(waveHour(1),7.5);
  assert.equal(waveHour(1,1),9);
  assert.equal(waveHour(5),17.65);
  assert.equal(waveHour(5,1),18.35);
  assert.ok(waveHour(7)<24 && waveHour(7,1)>24);
  assert.equal(waveHour(8),24+5.75);
  assert.equal(waveHour(8,1),24+7.5);
  assert.equal(waveHour(10),24+9);
  for(let wave=1;wave<=30;wave++){
    assert.equal(waveHour(wave,1),waveHour(wave+1));
    assert.ok(waveHour(wave,.5)>waveHour(wave));
    if(wave>=5)assert.equal(waveHour(wave+10),waveHour(wave)+24);
  }
});

test("the sun stays above the horizon for roughly three quarters of each ten waves",()=>{
  const cycle=new DayNightCycle();
  for(const first of [1,11,21]){
    let daylight=0;
    for(let wave=first;wave<first+10;wave++)for(let i=0;i<100;i++){
      cycle.setHour(waveHour(wave,(i+.5)/100));
      if(cycle.uniform.value.solar.y>0)daylight++;
    }
    assert.ok(daylight>=720 && daylight<=780);
  }
});

test("the sky eases forward across midnight independently of frame rate and holds at the encounter target", () => {
  for (const hz of [20, 60, 120]) {
    const cycle = new DayNightCycle();
    cycle.setHour(23.9);
    const target=waveHour(7,.5);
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

test("the atmosphere follows the wave clock, with no shaft pass at midday or overnight",async()=>{
  const {atmosphereAt:at,atmosphereCycle:stops}=await server.ssrLoadModule("/src/atmosphereCycle.ts");
  const opening=at(waveHour(1)), boss=at(waveHour(5)), sunrise=at(6.4);
  assert.equal(opening.wind,.65);
  assert.equal(opening.count,38*3.6);
  assert.ok(Math.abs(boss.wind-.7)<1e-8);
  assert.equal(boss.count,64*3.6);
  assert.ok(boss.power>sunrise.power && sunrise.power>opening.power && opening.power>0);
  for(const hour of [9,12,15,19.4,22,0,4.7])assert.equal(at(hour).power,0);
  for(const hour of [19.4,22,0,4.7])assert.equal(at(hour).count,0);
  for(const [index,stop] of stops.entries()){
    const sample=at(stop.minute/60);
    assert.ok(Math.abs(sample.layer*stops.length-index-.5)<1e-8);
    assert.equal(sample.count,stop.dust*3.6);
  }
});

test("cloud maps blend continuously through every stop and wrap at midnight",async()=>{
  const {atmosphereAt:at,atmosphereCycle:stops}=await server.ssrLoadModule("/src/atmosphereCycle.ts");
  assert.deepEqual(at(0),at(24));
  for(const minute of [0,...stops.map(s=>s.minute)]){
    const before=at(minute/60-.00001),after=at(minute/60+.00001);
    for(const key of Object.keys(before)){
      const gap=Math.abs(before[key]-after[key]);
      assert.ok(gap<.0001 || (key==="layer" && Math.abs(gap-1)<.0001),key+" at "+minute);
    }
  }
  assert.ok(at(8.25).wind>at(7.5).wind && at(8.25).wind<at(9).wind);
});

test("cloned actors share the terrain's moving cloud field and light direction",async()=>{
  const {weather,shadowProjection}=await server.ssrLoadModule("/src/cloudLight.ts");
  const geometry=new BufferGeometry(), material=splatMesh(geometry).material, copy=material.clone();
  try {
    assert.equal(copy.uniforms.weather.value,weather);
    assert.equal(shadowProjection.value,dayNight.shadowSlope);
    assert.equal(weather.enabled,false);
    assert.equal(weather.field,null);
    assert.equal(weather.fighter,null);
  } finally {
    material.dispose();copy.dispose();geometry.dispose();
  }
});

async function lightingBake(){
  const {unpackLighting}=await server.ssrLoadModule("/src/atmosphere.ts");
  const bytes=gunzipSync(readFileSync(new URL("../src/atmosphere.bin",import.meta.url)));
  return unpackLighting(bytes.buffer.slice(bytes.byteOffset,bytes.byteOffset+bytes.byteLength));
}

test("high sun keeps broad clearings and shades the requested portion of the map",async()=>{
  const {atmosphereCycle}=await server.ssrLoadModule("/src/atmosphereCycle.ts");
  const {data,width,height}=(await lightingBake()).field.image;
  const area=width*height;
  for(const [layer,stop] of atmosphereCycle.entries()){
    if(stop.minute<540 || stop.minute>900)continue;
    let shaded=0,clear=0;
    for(let i=0;i<area;i++){
      const shade=data[2*(layer*area+i)]/255;
      if(shade>stop.shade*.5)shaded++;
      if(shade<.05)clear++;
    }
    assert.ok(Math.abs(shaded/area-stop.cover/100)<.02);
    assert.ok(clear/area>.35);
  }
});

test("fighter lighting and shadow projection follow the sky at every selectable minute",async()=>{
  const {minuteStride,fighterGrid}=await server.ssrLoadModule("/src/atmosphereCycle.ts");
  const {minutes,fighter}=await lightingBake();
  const clock=new DayNightCycle();
  const [angles,rows,depth]=fighterGrid;
  assert.equal(minutes.length,1440*minuteStride);
  for(let minute=0;minute<1440;minute++){
    clock.setHour(minute/60);
    const {direct,ambient,diffusion}=clock.uniform.value;
    const start=minute*minuteStride;
    const profile=minutes.subarray(start,start+minuteStride);
    const near=(a,b)=>assert.ok(Math.abs(a-b)<1e-5,"minute "+minute);
    near(profile[0],clock.shadowSlope.x);
    near(profile[1],clock.shadowSlope.y);
    // The four samples retain the original nine-tap kernel's second moment.
    near((profile[2]*1024)**2,.5*(.55+3.15*diffusion)**2);
    near(profile[3],.98-.30*diffusion);
    near(profile[4],.94-.32*diffusion);
    near((profile[5]*depth-.5)/(depth-1),2*diffusion);
    [...direct.toArray(),...ambient.toArray()].forEach((value,i)=>near(profile[6+i],value));
  }
  const {data}=fighter.image;
  const pixel=(x,y,z)=>4*((z*rows+y)*angles+x);
  for(let z=0;z<depth;z++){
    const wrap=.27*z/(depth-1);
    for(let x=0;x<angles;x++){
      const expected=Math.max(0,(2*x/(angles-1)-1+wrap)/(1+wrap));
      assert.ok(Math.abs(data[pixel(x,0,z)]/255-expected)<.002);
    }
    assert.equal(data[pixel(0,0,z)+1],0);
    assert.equal(data[pixel(0,rows-1,z)+1],255);
    for(const channel of [2,3]){
      assert.equal(data[pixel(0,0,z)+channel],0);
      assert.equal(data[pixel(angles-1,0,z)+channel],255);
      assert.ok(data[pixel(angles-10,rows-1,z)+channel]>data[pixel(angles-10,0,z)+channel]);
    }
  }
});

test("the shipped cloud transmission and shaft maps match the preset sun angles",()=>{
  execFileSync(process.execPath,["tools/bake_atmosphere.mjs","--check"],{cwd:new URL("../",import.meta.url)});
});

test("the shipped ground, tree and meadow lighting matches the procedural source geometry", () => {
  execFileSync(process.execPath,["tools/bake_lighting.mjs","--check"],{cwd:new URL("../",import.meta.url)});
});

test("dense tall grass admits high sun deeper than grazing light and exposes its tips to the sky",async()=>{
  const {bakedBytes,canopySize:n}=await server.ssrLoadModule("/src/lightingBake.ts");
  const light=bakedBytes("meadow",2*n*n), cycle=new DayNightCycle();
  const elevation=hour=>{
    cycle.setHour(hour);
    return Math.round(cycle.uniform.value.direction.y*(n-1));
  };
  const noon=elevation(12), dusk=elevation(17.65), middle=Math.floor(n/2);
  const at=(x,y)=>2*(y*n+x);
  assert.ok(light[at(noon,middle)]>light[at(dusk,middle)]+80);
  assert.ok(light[at(dusk,n-1)]===255 && light[at(dusk,0)]<30);
  assert.ok(light[at(noon,0)+1]<light[at(noon,middle)+1]);
  for(let y=1;y<n;y++){
    for(const x of [dusk,noon]){
      assert.ok(light[at(x,y)]>=light[at(x,y-1)]);
      assert.equal(light[at(x,y)+1],light[at(0,y)+1]);
    }
  }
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

test("fresh runs avoid the last seed while explicit seeds survive restarts",async t=>{
  const {nextWorldSeed}=await server.ssrLoadModule("/src/worldSeed.ts");
  t.mock.method(Math,"random",()=>.25);
  const first=nextWorldSeed(null);
  assert.notEqual(nextWorldSeed(null,first),first);
  for(const value of ["","  ","invalid","Infinity"])assert.equal(nextWorldSeed(value),first);
  for(const seed of [0,-42,7189])assert.equal(nextWorldSeed(String(seed),seed),seed);
});

// Every clump of short grass that stands around a point.
async function lawnAround(seed,ground,x=0,z=0){
  const {LawnGrid}=await server.ssrLoadModule("/src/lawn.ts"),grid=new LawnGrid(seed,ground);
  grid.stream(x,z);
  return {grid,clumps:()=>[...grid.tiles.values()].flatMap(({plant,site,geometry})=>Array.from({length:geometry.instanceCount},(_,i)=>
    [plant.getX(i),plant.getY(i),plant.getZ(i),plant.getW(i),site.getX(i),site.getY(i)])).sort((a,b)=>a[0]-b[0] || a[1]-b[1])};
}

test("restarting in the same cell refreshes both the ground map and grass",async()=>{
  const {createGround}=await server.ssrLoadModule("/src/world.ts");
  const {Scene}=await import("three");
  const scene=new Scene(),ground=createGround(scene,7189);
  const texture=ground.cover.texture;
  async function layout(seed){
    ground.setSeed(seed);
    ground.update(0,0);
    return {map:texture.image.data.slice(),lawn:(await lawnAround(seed,ground)).clumps()};
  }
  try{
    const original=await layout(7189), next=await layout(-42);
    assert.notDeepEqual(original.map,next.map);
    assert.notDeepEqual(original.lawn,next.lawn);
    assert.deepEqual(await layout(7189),original);
  }finally{
    for(const mesh of scene.children){mesh.geometry.dispose();mesh.material.dispose();}
  }
});

test("short grass keeps its mixture of green and worn stands as the terrain streams past the player",async()=>{
  const {createGround}=await server.ssrLoadModule("/src/world.ts");
  const {Scene,Vector3,Vector4}=await import("three");
  const seed=7189,scene=new Scene(),ground=createGround(scene,seed),{cover,samplePatches}=ground;
  const field=new Vector4(), stand=new Vector3();
  let initial;
  try{
    for(const [x,z] of [[0,0],[-88,144],[0,0]]){
      ground.update(x,z);
      const clumps=(await lawnAround(seed,ground,x,z)).clumps();
      let dry=0,green=0,olive=0,cool=0;
      for(const [px,pz,,,vigour,family] of clumps){
        cover.sample(px,pz,field);
        samplePatches(px,pz,field,stand);
        // Tussocks shift the family a little, but never the vigour.
        assert.ok(Math.abs(vigour-stand.x)<.001 && Math.abs(family-stand.y)<.082);
        if(Math.abs(x-px)>8 || Math.abs(z-pz)>8)continue;
        if(stand.x<.38)dry++;
        if(stand.x>.59){green++;if(stand.y<.3)cool++;if(stand.y>.7)olive++;}
      }
      assert.ok(dry && green && cool && olive,"the playable view lost its mixture of grass stands");
      if(x===0){
        if(initial)assert.deepEqual(clumps,initial);
        initial=clumps;
      }
    }
  }finally{
    for(const mesh of scene.children){mesh.geometry.dispose();mesh.material.dispose();}
  }
});

test("gravel deposits have dirt gaps between their walkable stone pockets",async()=>{
  const {groundSurface}=await server.ssrLoadModule("/src/groundSurface.ts");
  const n=161,step=.25;
  for(const seed of [7189,109]){
    const {cover,material,sampleSurface}=groundSurface(seed);
    try{
      cover.update(0,0);
      const mix={dirt:0,rock:0,grass:0,damp:0},rock=new Uint8Array(n*n);
      for(let z=0;z<n;z++)for(let x=0;x<n;x++){
        sampleSurface((x-80)*step,(z-80)*step,mix);
        rock[z*n+x]=Number(mix.rock>.5);
      }
      let pockets=0,largest=0;
      for(let i=0;i<rock.length;i++){
        if(!rock[i])continue;
        const area=[i];rock[i]=0;
        for(let j=0;j<area.length;j++){
          const cell=area[j],x=cell%n;
          for(const adj of [cell-n,cell+n,x>0?cell-1:-1,x<n-1?cell+1:-1]){
            if(rock[adj]){rock[adj]=0;area.push(adj);}
          }
        }
        const squareMetres=area.length*step*step;
        if(squareMetres>1)pockets++;
        largest=Math.max(largest,squareMetres);
      }
      assert.ok(pockets>10,"stone pockets disappeared from the terrain");
      assert.ok(largest<12,"stone pockets merged into a broad continuous gravel bed");
    }finally{material.dispose();}
  }
});

test("a boot that stands on a stone leaves its mark, and one in the air does not",async()=>{
  const {Footprints}=await server.ssrLoadModule("/src/footprints.ts");
  const {Object3D,Vector4,MeshBasicMaterial}=await import("three");
  const terrain=new MeshBasicMaterial(),trail=new Footprints((x,z,out)=>Object.assign(out,{dirt:1,rock:0,grass:0,damp:0}),new Vector4(),terrain),boot=new Object3D(),told=[];
  trail.trod=(sole,x,z,yaw,right)=>told.push([sole,x,z,yaw,right]);
  try{
    boot.position.set(1,.33,0);boot.rotation.y=.4;
    trail.plant(boot,true,1,1);
    assert.equal(told.length,0,"it hangs in the air");
    trail.plant(boot,true,1,1,.28);
    assert.equal(told.length,1);assert.equal(told[0][0],boot);assert.equal(told[0][4],true);
    assert.ok(Math.abs(told[0][3]-.4)<1e-6);
  }finally{trail.mesh.geometry.dispose();trail.mesh.material.dispose();terrain.dispose();}
});

test("left and right bootprints register at the planted soles, carry the ground mix, and fade on the game clock",async()=>{
  const {Footprints}=await server.ssrLoadModule("/src/footprints.ts");
  const {Object3D,Matrix4,Vector3,Vector4,MeshBasicMaterial}=await import("three");
  const ground=[
    {dirt:0,rock:1,grass:0,damp:0},{dirt:1,rock:0,grass:0,damp:0},{dirt:1,rock:0,grass:0,damp:1},
  ];
  const terrain=new MeshBasicMaterial();
  const trail=new Footprints((x,z,out)=>Object.assign(out,ground[Math.round(x)]),new Vector4(),terrain);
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
    const previousTip=new Vector3(1,.065,1.8),tip=new Vector3(1,-.135,2.2);
    trail.slam(previousTip,tip,21,0);
    trail.mesh.getMatrixAt(0,m);origin.setFromMatrixPosition(m);
    assert.equal(origin.x,tip.x);assert.equal(origin.z,2);
    const scale=new Vector3().setFromMatrixScale(m), patch=trail.mesh.geometry.parameters;
    assert.ok(Math.abs(patch.width*scale.x-patch.height*scale.z)<1e-5,"the tip leaves a round divot");
    trail.slam(previousTip,tip,22,4);assert.ok(contacts.getW(1)>contacts.getW(0));
    boot.position.set(1,.078,0);trail.plant(boot,true,23,1);
    trail.mesh.getMatrixAt(2,m);
    assert.ok(new Vector3().setFromMatrixScale(m).distanceTo(new Vector3(1,1,1))<1e-6);
    assert.equal(contacts.getW(2),0);
    trail.update(55);assert.equal(trail.mesh.visible,false);
  }finally{trail.mesh.geometry.dispose();trail.mesh.material.dispose();terrain.dispose();}
});

test("skid strips grow from the boot, meet at shared edges around bends and stop when it lifts",async()=>{
  const {Footprints}=await server.ssrLoadModule("/src/footprints.ts");
  const {Object3D,Matrix4,Vector3,Vector4,MeshBasicMaterial}=await import("three");
  const boot=new Object3D(), terrain=new MeshBasicMaterial();
  const trail=new Footprints((x,z,out)=>Object.assign(out,{dirt:1,rock:0,grass:0,damp:0}),new Vector4(),terrain), slide=trail.slide();
  try{
    boot.position.y=.08;
    slide.drag(boot,1,.85);
    for(let i=1;i<=6;i++){boot.position.z=-.1*i;slide.drag(boot,1+i/60,.85);}
    for(let i=1;i<=6;i++){boot.position.x=.09*i;boot.position.z-=.04;slide.drag(boot,2+i/60,.6);}
    const count=trail.mesh.count, join=trail.mesh.geometry.getAttribute("skidJoin");
    assert.ok(count>=3 && count<7,"the mark grows by distance rather than one stamp per frame");
    const joint=(i,end,side)=>{
      const m=new Matrix4();trail.mesh.getMatrixAt(i,m);
      const edgeAngle=end ? join.getZ(i) : join.getX(i), width=Math.abs(end ? join.getW(i) : join.getY(i));
      const scale=new Vector3().setFromMatrixScale(m), length=trail.mesh.geometry.parameters.height/1.35;
      return new Vector3(side*width*Math.cos(edgeAngle)/scale.x,0,(end ? -.5 : .5)*length-side*width*Math.sin(edgeAngle)/scale.z).applyMatrix4(m);
    };
    for(let i=1;i<count;i++)for(const side of [-1,1]){
      assert.ok(join.getW(i-1)>0 && join.getY(i)>0);
      assert.ok(joint(i-1,true,side).distanceTo(joint(i,false,side))<1e-5);
    }
    assert.ok(join.getY(0)<0 && join.getW(count-1)<0,"only the ends of the whole slide taper");
    boot.position.y=1;boot.position.z-=1;slide.drag(boot,3,1);
    assert.equal(trail.mesh.count,count);
    trail.update(25);assert.equal(trail.mesh.visible,false);
  } finally {trail.mesh.geometry.dispose();trail.mesh.material.dispose();terrain.dispose();}
});

test("two fighters who slide at the same moment leave two furrows, and none from one to the other",async()=>{
  const {Footprints}=await server.ssrLoadModule("/src/footprints.ts");
  const {Object3D,Matrix4,Vector3,Vector4,MeshBasicMaterial}=await import("three");
  const terrain=new MeshBasicMaterial();
  const trail=new Footprints((x,z,out)=>Object.assign(out,{dirt:1,rock:0,grass:0,damp:0}),new Vector4(),terrain);
  try{
    const sliding=[0,12].map(x=>{
      const boot=new Object3D();boot.position.set(x,.08,0);
      return {x,boot,slide:trail.slide()};
    });
    for(let i=0;i<=20;i++)for(const {boot,slide} of sliding){boot.position.z=-.1*i;slide.drag(boot,1+i/60,.85);}
    const m=new Matrix4(), at=new Vector3(), scale=new Vector3(), furrows=[0,0];
    for(let i=0;i<trail.mesh.count;i++){
      trail.mesh.getMatrixAt(i,m);at.setFromMatrixPosition(m);scale.setFromMatrixScale(m);
      const length=scale.z*trail.mesh.geometry.parameters.height/1.35, side=sliding.findIndex(({x})=>Math.abs(at.x-x)<.01);
      assert.ok(side>=0,`a furrow lies between the two, at ${at.x}`);
      assert.ok(length<.7);
      furrows[side]+=length;
    }
    for(const length of furrows)assert.ok(Math.abs(length-2)<.01,`${length} m of furrow behind a slide of 2 m`);
    // The other foot starts a furrow of its own as well.
    const other=new Object3D(), count=trail.mesh.count;other.position.set(3,.08,0);
    sliding[0].slide.drag(other,2,.85);
    assert.equal(trail.mesh.count,count);
  }finally{trail.mesh.geometry.dispose();trail.mesh.material.dispose();terrain.dispose();}
});

test("a partner out of view is pointed at by a pulsing band of light inside the picture, and one in view is not",async()=>{
  const {Beacon,fairyLight}=await server.ssrLoadModule("/src/fairyLight.ts");
  const {PerspectiveCamera,Vector3}=await import("three");
  const {beacon,course}=fairyLight.value, me=new Vector3(3,0,-4), mark=new Vector3();
  const watch=(light,camera,at,seconds,more={})=>{
    const seen=[];
    for(let i=0;i<seconds*60;i++){light.update(1/60,camera,me,at && {at,amber:true,down:false,away:false,...more});seen.push(beacon.z);}
    return seen;
  };
  const beats=seen=>seen.filter((z,i)=>i>1 && seen[i-1]>z && seen[i-1]>=seen[i-2]).length;
  for(const aspect of [16/9,9/19]){
    const camera=new PerspectiveCamera(38,aspect,.1,200), light=new Beacon();
    camera.position.set(3,14,8);camera.lookAt(3,0,-4);
    watch(light,camera,me.clone().add(new Vector3(1,0,1)),2);
    assert.equal(beacon.z,0);
    for(const way of [[1,0],[-1,0],[0,-1],[0,1],[-.6,.8]].map(([x,z])=>new Vector3(x,0,z))){
      const at=me.clone().addScaledVector(way,45);
      watch(light,camera,at,2);
      const seen=watch(light,camera,at,8.5);
      assert.ok(Math.hypot(course.x-way.x,course.y-way.z)<1e-6,"it leans toward the partner");
      assert.equal(course.z,1);
      mark.set(beacon.x,0,beacon.y).project(camera);
      assert.ok(Math.abs(mark.x)<.95 && Math.abs(mark.y)<.95,`out of the picture at ${mark.x}, ${mark.y}`);
      assert.ok(Math.max(...seen)>3*Math.min(...seen) && Math.min(...seen)>.2,"it pulses without going out");
      assert.ok(beats(watch(light,camera,at,8.5,{down:true}))>beats(seen)*1.7,"a fallen partner's light beats faster");
    }
    watch(light,camera,undefined,3);
    assert.equal(beacon.z,0);
  }
});

test("reseeded ground keeps only the sword patch, even after streaming away and returning",async()=>{
  const {Clearing}=await server.ssrLoadModule("/src/worldSeed.ts");
  const {createGround}=await server.ssrLoadModule("/src/world.ts");
  const {Scene,Vector4}=await import("three");
  const scene=new Scene(), ground=createGround(scene,-549468079);
  const area=new Clearing(-.25,3.5);
  const sample=(x,z)=>ground.cover.sample(x,z,new Vector4()).toArray();
  let lawn;
  const local=()=>({clumps:lawn.clumps().filter(([x,z])=>area.contains(x,z) && Math.hypot(x-area.x,z-area.z)<area.radius-1).map(c=>c.slice(0,6)),
    soil:[sample(area.x,area.z),sample(area.x+3,area.z),sample(-3.1,4)]});
  try{
    ground.update(0,0);
    lawn=await lawnAround(-549468079,ground);
    const old=local(), far=sample(17,7);
    assert.ok(old.clumps.length>0);
    ground.setSeed(-42,area);
    lawn.grid.reseed(-42,area);
    ground.update(0,0);
    lawn.grid.stream(0,0);
    assert.deepEqual(local(),old);
    const fresh=sample(17,7);
    assert.notDeepEqual(fresh,far);
    ground.update(-180,250);
    lawn.grid.stream(-180,250);
    ground.update(0,0);
    lawn.grid.stream(0,0);
    assert.deepEqual(local(),old);
    assert.deepEqual(sample(17,7),fresh);
    ground.setSeed(-42);
    ground.update(0,0);
    assert.notDeepEqual(local().soil,old.soil);
    assert.deepEqual(sample(17,7),fresh);
  }finally{
    for(const mesh of scene.children){mesh.geometry.dispose();mesh.material.dispose();}
  }
});
