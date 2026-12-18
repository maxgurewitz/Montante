import assert from "node:assert/strict";
import { after, before, test } from "node:test";
import { createServer } from "vite";
import { Scene, Vector3, Vector4 } from "three";

let server,Ponds,PondLayout,RippleField,createGround,BloodSpill;
before(async()=>{
  server=await createServer({server:{middlewareMode:true,hmr:false,ws:false,watch:null},appType:"custom"});
  ({PondLayout,RippleField}=await server.ssrLoadModule("/src/pondField.ts"));
  ({Ponds}=await server.ssrLoadModule("/src/ponds.ts"));
  ({createGround}=await server.ssrLoadModule("/src/world.ts"));
  ({BloodSpill}=await server.ssrLoadModule("/src/blood.ts"));
});
after(async()=>{await server?.close();});

test("the pond under the starting pack stays put across streaming and every tree has a dry site",()=>{
  const layout=new PondLayout(7189);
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
  const m=ground.turf.mesh;
  for(let i=0;i<m.count;i++){
    const p=new Vector3().fromArray(m.instanceMatrix.array,i*16+12);
    assert.ok(ponds.depth(p.x,p.z)<-.84);
  }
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
  assert.ok(center>0);
  for(const [x,z] of [[4,4],[-4,4],[4,-4],[0,0]]){
    field.follow(x,z);
    assert.equal(sample(0,0,2),center);
  }
  for(let i=0;i<12;i++)field.update(1/30);
  assert.ok(sample(0,0,2)<center && sample(.5,0,2)>0);
  assert.ok(Math.abs(sample(1,0,0)-128)>3);
  for(let i=0;i<370;i++)field.update(1/30);
  assert.ok(pixels.every((v,i)=>v===(i%4<2?128:0)));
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
  assert.ok(ponds.field.texture.image.data.some((v,i)=>i%4===2 && v>0));
  for(const deposit of [0,.12])
    spill.land({p:new Vector3(20,0,11),v:new Vector3(),radius:.03,deposit});
  assert.equal(spill.film.count,1);
  assert.equal(spill.pools.length,1);
  spill.dispose();
  ponds.dispose();
});
