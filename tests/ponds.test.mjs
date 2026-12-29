import assert from "node:assert/strict";
import { after, before, test } from "node:test";
import { createServer } from "vite";
import { Scene, Vector3, Vector4 } from "three";

let server,TreeField,Ponds,PondLayout,RippleField,createGround,LawnGrid,BloodSpill;
before(async()=>{
  server=await createServer({server:{middlewareMode:true,hmr:false,ws:false,watch:null},appType:"custom"});
  ({TreeField}=await server.ssrLoadModule("/src/trees.ts"));
  ({PondLayout,RippleField}=await server.ssrLoadModule("/src/pondField.ts"));
  ({Ponds}=await server.ssrLoadModule("/src/ponds.ts"));
  ({createGround}=await server.ssrLoadModule("/src/world.ts"));
  ({LawnGrid}=await server.ssrLoadModule("/src/lawn.ts"));
  ({BloodSpill}=await server.ssrLoadModule("/src/blood.ts"));
});
after(async()=>{await server?.close();});

test("the normal opening leaves the player and the keeper on dry ground beside the first pond",()=>{
  const layout=new PondLayout(7189);
  const forward=new Vector3(0,0,-1);
  assert.ok(!layout.wet(0,3));
  assert.ok(layout.dryClearing(new Vector3(0,0,3-3.33),forward));
  assert.ok(layout.wet(8,0));
  assert.ok(!layout.dryClearing(new Vector3(8,0,0),forward));
});

test("new openings vary the bank and oak while leaving the whole keeper approach clear",()=>{
  const trees=new TreeField(new Scene(),0), spawn=new Vector3(0,0,3);
  const charts=new Set(), banks=new Set(), trunks=new Set(), scales=new Set();
  for(let i=0;i<256;i++){
    const seed=Math.imul(i,0xd1359821);
    const layout=new PondLayout(seed), pond=layout.site(0,0);
    trees.drySite=layout.dryTree.bind(layout);
    trees.reset(seed);
    trees.update(spawn);
    const oak=trees.slots.find(s=>s.key==="0,0").mesh;
    assert.ok(layout.depth(oak.position.x,oak.position.z)<-2.2);
    assert.ok(Math.abs(oak.position.x)>3 && oak.position.x*pond.x<0);
    assert.ok(layout.dryClearing(new Vector3(0,0,-.33),new Vector3(0,0,-1)));
    for(let z=-3.25;z<=3.5;z+=.25)for(let x=-1.5;x<=1.5;x+=.25)
      assert.ok(layout.depth(x,z)<-.55,"dry from the far edge of the lift to the player");
    charts.add(pond.chart);
    banks.add(pond.z<-10 ? "far" : pond.x<0 ? "left" : "right");
    trunks.add(Math.round(oak.position.x)+","+Math.round(oak.position.z));
    scales.add(Math.round(100*oak.scale.x));
    layout.site(8,8);
    assert.deepEqual(layout.site(0,0),pond);
    assert.deepEqual(new PondLayout(seed,true).site(0,0),new PondLayout(7189,true).site(0,0));
  }
  assert.equal(charts.size,4);
  assert.equal(banks.size,3);
  assert.ok(trunks.size>25 && scales.size>10);
});

test("the pond under the study's starting pack stays put across streaming and every tree has a dry site",()=>{
  const layout=new PondLayout(7189,true);
  const opening=layout.depth(8,1.7);
  assert.ok(opening>0 && layout.wet(6.75,-5.6) && layout.wet(10.5,-7.8));
  const charts=new Set(), widths=new Set();
  for(let i=-9;i<=9;i++)for(let j=-9;j<=9;j++){
    const site=layout.site(i,j);
    charts.add(site.chart); widths.add(Math.floor(site.rx));
    const tree=new Vector3(site.x,0,site.z);
    layout.dryTree(tree);
    assert.ok(layout.depth(tree.x,tree.z)<-2.2);
    const dry=tree.clone();
    layout.dryTree(tree);
    assert.deepEqual(tree,dry);
  }
  assert.equal(charts.size,4);
  assert.ok(widths.size>=5);
  assert.equal(layout.depth(8,1.7),opening);
});

test("the bank is wet earth, excludes grass and restores the original ground after QA",()=>{
  const ground=createGround(new Scene()), ponds=new PondLayout(7189);
  const at=(x,z)=>ground.cover.sample(x,z,new Vector4());
  ground.update(8,1.7);
  const dry=at(8,0);
  ground.setPonds(ponds.depth.bind(ponds));
  ground.update(8,1.7);
  let rim=0;
  for(let z=-13;z<11;z+=.25)for(let x=-5;x<21;x+=.25){
    const d=ponds.depth(x,z);
    if(d>=-.28 && d<=0){
      const soil=at(x,z);
      assert.ok(soil.w>.7 && soil.x<.16,"mud continues around each inlet");
      rim++;
    }
  }
  assert.ok(rim>100);
  const lawn=new LawnGrid(7189,ground);
  lawn.stream(8,1.7);
  let clumps=0;
  for(const {plant,geometry} of lawn.tiles.values())for(let i=0;i<geometry.instanceCount;i++,clumps++)
    assert.ok(ponds.depth(plant.getX(i),plant.getY(i))<-.84);
  assert.ok(clumps>100);
  ground.setPonds();
  ground.update(8,1.7);
  assert.deepEqual(at(8,0),dry);
});

test("ripples travel, pigment remains world-locked through diagonal motion and clears after settling",()=>{
  const field=new RippleField(), pixels=field.texture.image.data;
  const n=field.texture.image.width;
  const sample=(x,z,c)=>pixels[4*((n/2+8*(z-field.center.y))*n+n/2+8*(x-field.center.x))+c];
  field.disturb(0,0,.56,.7,1);
  field.update(1/30);
  const center=sample(0,0,2);
  assert.ok(center>128);
  for(const [x,z] of [[4,4],[-4,4],[4,-4],[0,0]]){
    field.follow(x,z);
    assert.equal(sample(0,0,2),center);
  }
  for(let i=0;i<12;i++)field.update(1/30);
  assert.ok(sample(0,0,2)<center && sample(.5,0,2)>128);
  assert.ok(Math.abs(sample(1,0,0)-128)>3);
  for(let i=0;i<370;i++)field.update(1/30);
  assert.ok(pixels.every((v,i)=>v===(i%4<3?128:0)));
  const settled=field.texture.version;
  field.update(.05);
  assert.equal(field.texture.version,settled);
});

test("only droplets landing in a pond feed the underwater plume, including bleeding wounds",()=>{
  const scene=new Scene(), spill=new BloodSpill(scene), ponds=new Ponds(7189,{receiverUniforms:{}});
  spill.waterContact=ponds.bleed;
  ponds.field.follow(8,0);
  for(const deposit of [0,.12]){
    spill.land({p:new Vector3(8,0,0),v:new Vector3(),radius:.03,deposit});
    assert.equal(spill.film.count,0);
    assert.equal(spill.pools.length,0);
  }
  ponds.field.update(1/30);
  const pixels=ponds.field.texture.image.data;
  assert.ok(pixels.some((v,i)=>i%4===2 && v>128));
  spill.ichor("split",new Vector3(12,0,0),0);
  assert.equal(spill.pools.length,0);
  ponds.field.update(1/30);
  assert.ok(pixels.some((v,i)=>i%4===2 && v<128));
  assert.ok(pixels.some((v,i)=>i%4===2 && v>128));
  for(const deposit of [0,.12])
    spill.land({p:new Vector3(20,0,11),v:new Vector3(),radius:.03,deposit});
  assert.equal(spill.film.count,1);
  assert.equal(spill.pools.length,1);
  spill.dispose();
  ponds.dispose();
});

test("a wet strike and footsteps share one bounded spray batch that empties as drops land",()=>{
  const ponds=new Ponds(7189,{receiverUniforms:{}});
  const {mesh}=ponds.spray, g=mesh.geometry;
  for(const tex of [ponds.bed,ponds.spray.film]){
    const {data,width,height}=tex.image;
    assert.equal(data.length,width*height*2);
  }
  assert.equal(ponds.impact(new Vector3(20,0,11),1,.7),false);
  assert.equal(mesh.visible,false);
  assert.ok(ponds.impact(new Vector3(8,0,1),.38,.3,2,-3));
  assert.equal(g.instanceCount,1);
  assert.ok(g.attributes.plume.getX(0)>0 && g.attributes.plume.getY(0)<0);
  ponds.sweep(new Vector3(7,1,0),new Vector3(9,1,0));
  assert.equal(g.instanceCount,1,"high cuts disturb the surface without throwing a sheet");
  ponds.sweep(new Vector3(7,.1,0),new Vector3(9,.1,0));
  assert.ok(g.instanceCount>1);
  ponds.impact(new Vector3(8,0,1),1.78,.9);
  ponds.spray.update(.52);
  assert.equal(g.instanceCount,1);
  assert.ok(g.attributes.origin.getW(0)>1.7,"the larger slam lasts longer");
  for(let i=0;i<80;i++)ponds.impact(new Vector3(8,0,1),.55,.33);
  assert.equal(g.instanceCount,g.attributes.origin.count);
  ponds.spray.update(.8);
  assert.equal(g.instanceCount,0);
  assert.equal(mesh.visible,false);
  ponds.dispose();
});

test("pond recordings only load for water and vary with contact, force and slide",async()=>{
  const {GameSound}=await server.ssrLoadModule("/src/gameSound.ts");
  const {pondFoley}=await server.ssrLoadModule("/src/ponds.ts");
  const at={x:8,z:1},heard=[],decoded=[],bank={};
  const sound=new GameSound(at,()=>0,()=>{});
  sound.bank=sound.fieldWind=sound.fairyBank={};
  sound.decode=async url=>{decoded.push(url);return bank;};
  sound.prepare();
  assert.deepEqual(decoded,[]);
  sound.setPond(pondFoley);
  await sound.loadingPond;
  assert.deepEqual(decoded,[pondFoley.url]);
  sound.scene="game";
  sound.context={state:"running"};
  sound.mixer={play:(...args)=>heard.push(args)};
  for(const [kind,force] of [["walk",.26],["run",.70],["slide",.44],["impact",1.4]]){
    for(let i=0;i<16;i++){
      sound.splash(at,force,kind==="slide");
      const [group,source,start,duration,where]=heard.at(-1);
      assert.equal(source,bank);
      assert.equal(group,"movement");
      assert.equal(where,at);
      assert.ok(pondFoley.cues[kind].some(([s,d])=>s===start && d===duration));
      assert.notEqual(start,heard.at(-2)?.[2]);
    }
  }
  sound.setPond();
  sound.splash(at,1.1);
  assert.equal(heard.length,64);
});
