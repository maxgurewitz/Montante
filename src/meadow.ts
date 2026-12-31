import * as T from "three";
import { flowerColor, flowering, paintFlower, readFlower, type Flower } from "./blossoms";
import type { FigureShadows } from "./shadows";
import type { BloodPigment } from "./enemyWounds";
import { springAt } from "./season";
import { bentNow, letFall, risen, tallGive } from "./grassFall";
import { CutHeads } from "./cutGrass";
import { groundY, type createGround } from "./world";
import { Chaff, meadowMaterial, meadowRange, stalkGeometry } from "./meadowRender";
import { meadowDensity, noise, stalkHeight } from "./soil";
import type { Clearing } from "./worldSeed";

type Site=Pick<ReturnType<typeof createGround>,"cover"|"samplePatches">;
const span=5, rows=26, cells=rows*rows, pitch=span/rows;
export {pitch as meadowPitch};
const contactReach=4, reach=Math.ceil(meadowRange.horizon/span), width=2*reach+1;
const smooth=T.MathUtils.smoothstep;
const tileSlot=(x:number,z:number)=>(x%width+width)%width+width*((z%width+width)%width);

// A sphere around a ground tile sticks several metres into the air. At a
// grazing angle that can bring entire rows of invisible grass into the draw.
function tileBounds(box:T.Box3,i:number,j:number,pad:number){
  box.min.set(i*span-pad,groundY,j*span-pad);
  box.max.set((i+1)*span+pad,groundY+1.75,(j+1)*span+pad);
  return box;
}

// Distance to the nearest root the tile could contain. Using the centre
// can drop geometry while the plants on the near edge are still visible.
function tileDistanceSq(i:number,j:number,x:number,z:number){
  const dx=Math.max(0,Math.abs((i+.5)*span-x)-span/2);
  const dz=Math.max(0,Math.abs((j+.5)*span-z)-span/2);
  return dx*dx+dz*dz;
}

type OldStalk={x:number;z:number;height:number;phase:number;gold:number;cut:number};
type Roots=Map<number,OldStalk|null>;

// The jittered planting grid doubles as a spatial index. Even a footprint
// across a tile boundary only visits a handful of roots, never the field.
class MeadowTile {
  x=Infinity;
  z=Infinity;
  readonly index=new Int16Array(cells);
  readonly plant=new T.InstancedBufferAttribute(new Float32Array(4*cells),4);
  readonly track=new T.InstancedBufferAttribute(new Float32Array(4*cells),4).setUsage(T.DynamicDrawUsage);
  readonly fall=new T.InstancedBufferAttribute(new Float32Array(4*cells),4).setUsage(T.DynamicDrawUsage);
  readonly pigment=new T.InstancedBufferAttribute(new Float32Array(4*cells),4);
  readonly shelter=new T.InstancedBufferAttribute(new Uint8Array(4*cells),4,true);
  // The color of its flower spike, and whether it has one.
  readonly bloom=new T.InstancedBufferAttribute(new Uint8Array(4*cells),4,true);
  readonly geometry:T.InstancedBufferGeometry;
  mesh?:T.Mesh;

  constructor(model:T.InstancedBufferGeometry) {
    const g=this.geometry=new T.InstancedBufferGeometry();
    g.setAttribute("position",model.getAttribute("position"));
    g.setAttribute("uv",model.getAttribute("uv"));
    g.setIndex(model.index);
    g.setAttribute("plant",this.plant);
    g.setAttribute("track",this.track);
    g.setAttribute("fall",this.fall);
    g.setAttribute("pigment",this.pigment);
    g.setAttribute("shelter",this.shelter);
    g.setAttribute("bloom",this.bloom);
    g.boundingSphere=new T.Sphere(new T.Vector3(),span*.71+1.75);
    g.instanceCount=0;
  }

  // Snapshot only roots near the sword, including their cut lengths. An
  // empty cell here should stay empty even if the new seed grows a thicket.
  preserve(area:Clearing) {
    const keep:Roots=new Map();
    for(let i=0;i<cells;i++){
      const k=this.index[i];
      const px=k<0 ? this.x*span+(i%rows+.5)*pitch : this.plant.getX(k);
      const pz=k<0 ? this.z*span+(Math.floor(i/rows)+.5)*pitch : this.plant.getY(k);
      // Break up the border so an old stand cannot end in a perfect circle.
      const edge=area.radius+1.55*noise(px*1.4,pz*1.4,217);
      if((px-area.x)**2+(pz-area.z)**2>edge*edge)continue;
      keep.set(i,k<0 ? null : {x:px,z:pz,height:this.plant.getZ(k),phase:this.plant.getW(k),
        gold:this.pigment.getX(k),cut:this.track.getW(k)});
    }
    return keep;
  }

  grow(x:number,z:number,seed:number,site:Site,retained?:Roots,flowers=false){
    this.x=x;this.z=z;
    this.geometry.boundingSphere!.center.set((x+.5)*span,.75,(z+.5)*span);
    let state=Math.imul(x,73856093)^Math.imul(z,19349663)^seed;
    const rand=()=>((state=Math.imul(state,1664525)+1013904223>>>0)/4294967296);
    const field=new T.Vector4(), stand=new T.Vector3();
    const densityAt=(px:number,pz:number)=>{
      site.cover.sample(px,pz,field);
      site.samplePatches(px,pz,field,stand);
      return meadowDensity(seed,field,stand,px,pz);
    };
    // Sample the neighbouring stand a metre in each direction. The shared
    // border keeps edges continuous even when the next tile isn't resident.
    const stride=span+3, patch=new Float32Array(stride*stride);
    for(let j=0;j<stride;j++)for(let i=0;i<stride;i++)
      patch[j*stride+i]=densityAt(x*span+i-1,z*span+j-1);
    const lerp=T.MathUtils.lerp;
    const sample=(i:number,u:number,v:number)=>lerp(lerp(patch[i],patch[i+1],u),
      lerp(patch[i+stride],patch[i+stride+1],u),v);
    let count=0;
    this.index.fill(-1);
    for(let i=0;i<cells;i++){
      // Consume the same random sequence outside the preserved patch.
      const sx=x*span+(i%rows+.05+.90*rand())*pitch;
      const sz=z*span+(Math.floor(i/rows)+.05+.90*rand())*pitch;
      const chance=rand(),growth=rand(),phase=rand();
      const old=retained?.get(i);
      if(old===null)continue;
      const px=old?.x ?? sx, pz=old?.z ?? sz;
      if(old && site.cover.pondDepth && site.cover.pondDepth(px,pz)>-.2)continue;
      const density=densityAt(px,pz);
      if(!old && chance>=density)continue;
      const height=old?.height ?? stalkHeight(density,stand.x,growth);
      const gold=old?.gold ?? T.MathUtils.clamp(.12+.94*stand.y+.19*(.5-field.w),0,1);
      this.index[i]=count;
      this.plant.setXYZW(count,px,pz,height,old?.phase ?? phase*Math.PI*2);
      this.track.setXYZW(count,0,0,0,old?.cut ?? 2);
      this.fall.setXYZW(count,0,0,0,0);
      this.pigment.setXYZW(count,gold,0,0,0);
      const ix=Math.floor(px),iz=Math.floor(pz),u=px-ix,v=pz-iz;
      const cell=(iz-z*span+1)*stride+ix-x*span+1;
      this.shelter.setXYZW(count,sample(cell+1,u,v),sample(cell+stride,u,v),
        sample(cell-1,u,v),sample(cell-stride,u,v));
      const spike=flowers && phase*17.3%1<.80*flowering(seed,px,pz);
      paintFlower(this.bloom,count,spike ? flowerColor(seed,px,pz,phase*57.1%1,true,tint) : tint.setRGB(0,0,0),Number(spike));
      count++;
    }
    this.geometry.instanceCount=count;
    this.track.needsUpdate=this.fall.needsUpdate=this.plant.needsUpdate=this.pigment.needsUpdate=this.shelter.needsUpdate=this.bloom.needsUpdate=true;
  }
}

// The new heads are only in builds that have fixtures.
const trial=import.meta.env.DEV || import.meta.env.MODE==="qa";
const tint=new T.Color();
type Touch=(tile:MeadowTile,i:number,dx:number,dz:number,d2:number)=>void;
type Clippings=Pick<Chaff,"emit"> & { heads?:Pick<CutHeads,"add"> };

export class MeadowGrid {
  readonly tiles:MeadowTile[]=[];
  private readonly model=stalkGeometry();
  private readonly slots=new Array<MeadowTile|undefined>(width*width);
  private readonly spare:MeadowTile[]=[];
  private readonly pending:number[]=[];
  private readonly bounds=new T.Box3();

  private retained?:Map<string,Roots>;
  constructor(private seed:number,private readonly site:Site) {}

  // Give the stalks the flowers that they open in spring.
  flowers=false;
  wear(flowers:boolean){
    if(flowers===this.flowers)return;
    this.flowers=flowers;
    for(const tile of this.slots)if(tile)tile.x=Infinity;
  }

  reseed(seed:number,area:Clearing){
    this.seed=seed;
    this.retained=new Map();
    for(const tile of this.slots){
      if(!tile)continue;
      if(tileDistanceSq(tile.x,tile.z,area.x,area.z)<=(area.radius+1.55)**2)
        this.retained.set(tile.x+","+tile.z,tile.preserve(area));
      // Stream will recycle these same buffers at their new coordinates.
      tile.x=Infinity;
    }
  }

  stream(x:number,z:number,view?:T.Frustum){
    const cx=Math.floor(x/span),cz=Math.floor(z/span);
    // Keep the original interaction square even behind the camera. Outside
    // it, only prepare tiles in the current view plus a margin for motion.
    // Visit each wraparound slot once and free old tiles before reusing them.
    this.pending.length=0;
    for(let j=cz-reach;j<=cz+reach;j++)for(let i=cx-reach;i<=cx+reach;i++){
      const slot=tileSlot(i,j),tile=this.slots[slot];
      const near=Math.abs(i-cx)<=contactReach && Math.abs(j-cz)<=contactReach;
      const needed=near || (view && tileDistanceSq(i,j,x,z)<meadowRange.horizon**2 &&
        view.intersectsBox(tileBounds(this.bounds,i,j,4)));
      if(needed && tile?.x===i && tile.z===j)continue;
      if(tile){
        tile.geometry.instanceCount=0;
        this.spare.push(tile);
        this.slots[slot]=undefined;
      }
      if(needed)this.pending.push(i,j);
    }
    for(let k=0;k<this.pending.length;k+=2){
      const i=this.pending[k],j=this.pending[k+1];
      let tile=this.spare.pop();
      if(!tile){
        tile=new MeadowTile(this.model.geometry);
        this.tiles.push(tile);
      }
      this.slots[tileSlot(i,j)]=tile;
      tile.grow(i,j,this.seed,this.site,this.retained?.get(i+","+j),this.flowers);
    }
  }

  draw(root:T.Group,material:T.ShaderMaterial,x:number,z:number,view:T.Frustum){
    for(const tile of this.tiles){
      const g=tile.geometry;
      if(!g.instanceCount || !view.intersectsBox(tileBounds(this.bounds,tile.x,tile.z,2))){
        if(tile.mesh)tile.mesh.visible=false;
        continue;
      }
      if(!tile.mesh){
        tile.mesh=new T.Mesh(g,material);
        tile.mesh.frustumCulled=false;
        root.add(tile.mesh);
      }
      tile.mesh.visible=true;
      const d2=tileDistanceSq(tile.x,tile.z,x,z);
      const skip=d2>=meadowRange.tallLeaf**2 ? this.model.stemStart :
        d2>=meadowRange.shortLeaves**2 ? this.model.distantStart : 0;
      g.setDrawRange(skip,g.index!.count-skip);
    }
  }

  private within(x:number,z:number,r:number,visit:Touch){
    for(let b=Math.floor((z-r)/span);b<=Math.floor((z+r)/span);b++){
      for(let a=Math.floor((x-r)/span);a<=Math.floor((x+r)/span);a++){
        const tile=this.slots[tileSlot(a,b)];
        if(!tile || tile.x!==a || tile.z!==b || !tile.geometry.instanceCount)continue;
        const u=x-span*a,v=z-span*b;
        const left=Math.max(0,Math.floor((u-r)/pitch)), right=Math.min(rows-1,Math.floor((u+r)/pitch));
        const top=Math.max(0,Math.floor((v-r)/pitch)), bottom=Math.min(rows-1,Math.floor((v+r)/pitch));
        for(let j=top;j<=bottom;j++)for(let k=left;k<=right;k++){
          const i=tile.index[j*rows+k];
          if(i<0)continue;
          const dx=tile.plant.getX(i)-x,dz=tile.plant.getY(i)-z,d2=dx*dx+dz*dz;
          if(d2<r*r)visit(tile,i,dx,dz,d2);
        }
      }
    }
  }

  standingCover(x:number,z:number,r:number){
    let stalks=0;
    this.within(x,z,r,({plant,track},i)=>{
      stalks+=smooth(Math.min(plant.getZ(i),track.getW(i)),.22,.85);
    });
    return Math.min(1,stalks*pitch*pitch/(Math.PI*r*r));
  }

  // Track the steel as a line so stems fall to either side of the blade.
  bedBlade(grip:T.Vector3,tip:T.Vector3,weight:number,now:number){
    const x=tip.x-grip.x,z=tip.z-grip.z, length=Math.hypot(x,z);
    if(length<.01)return;
    const u=x/length,v=z/length;
    this.within((grip.x+tip.x)*.5,(grip.z+tip.z)*.5,length*.5+1.5,(tile,i,dx,dz)=>{
      const along=u*dx+v*dz, across=v*dx-u*dz;
      const end=Math.max(0,Math.abs(along)-length*.5);
      const d=Math.hypot(across,end);
      const phase=tile.plant.getW(i);
      const bend=.985*weight*(1-smooth(d,.45,1.2+.2*Math.cos(phase)));
      if(bend<=0)return;
      const angle=Math.atan2(-u,v)+(across<0 ? Math.PI : 0)+.24*Math.sin(phase)
        +Math.sign(along*across)*Math.min(1,end*1.45);
      letFall(tile.track,tile.fall,i,now,tallGive);
      tile.track.setXYZ(i,bend*Math.cos(angle),bend*Math.sin(angle),now);
      tile.track.needsUpdate=true;
    });
  }

  // A `shock` runs out over the ground from something heavy.
  press(p:T.Vector3,vx:number,vz:number,r:number,weight:number,now:number,shock=0){
    const speed=Math.hypot(vx,vz);
    const drift=Math.min(.73,.19*speed)/Math.max(.01,speed);
    let contact=0;
    this.within(p.x,p.z,r,(tile,i,dx,dz,d2)=>{
      const track=tile.track;
      const amount=Math.min(.985,weight*(1-smooth(d2/(r*r),.08,1)));
      // Trailing contacts must not pull an already flattened stalk upright.
      const was=Math.hypot(track.getX(i),track.getY(i));
      const flat=was*risen(was,now-track.getZ(i));
      const height=Math.min(track.getW(i),tile.plant.getZ(i));
      contact+=(1-d2/(r*r))*smooth(height,.19,.96)*(1-.78*flat);
      if(amount<flat)return;
      const radial=(1-.65*drift*speed)/Math.max(.005,Math.sqrt(d2));
      const x=dx*radial+vx*drift,z=dz*radial+vz*drift;
      const scale=amount/Math.max(.001,Math.hypot(x,z));
      letFall(track,tile.fall,i,now,tallGive,shock,Math.sqrt(d2),tile.plant.getW(i));
      track.setXYZ(i,x*scale,z*scale,now);
      track.needsUpdate=true;
    });
    // Normalize the radial weight by the expected roots in a full stand.
    return Math.min(1,contact*pitch*pitch/(Math.PI*.5*r*r));
  }

  stain(p:T.Vector3,travel:T.Vector3,now:number,lethal:boolean,color:BloodPigment="red"){
    // One local spray fan per wound. A vertical blow spreads around the
    // impact, a lateral cut throws a longer trail along the blade's travel.
    const reach=lethal ? 2.15 : 1.38;
    const cx=.38*reach*travel.x,cz=.38*reach*travel.z;
    this.within(p.x+cx,p.z+cz,.73*reach,(tile,i,dx,dz,d2)=>{
      const {plant,track,pigment}=tile;
      const phase=plant.getW(i);
      const across=dx*travel.z-dz*travel.x;
      const density=1-(d2+across*across*1.32)/(.53*reach*reach);
      const scatter=.5+.5*Math.sin(phase*19+now*13);
      if(density<.06 || scatter>density*.78+.13)return;
      const distance=Math.hypot(dx+cx,dz+cz);
      const height=plant.getZ(i),top=Math.min(height,track.getW(i));
      const arc=p.y-groundY+distance*(.23+.43*travel.y-.31*distance);
      const hit=T.MathUtils.clamp(arc+.37*Math.sin(phase*3+now),.13*top,top*(.82+.14*Math.sin(phase*5)));
      const amount=(.33+.67*density)*(.69+.31*Math.cos(phase*7)**2);
      if(amount<Math.abs(pigment.getY(i))*.72) return;
      // The sign distinguishes ichor without a second per-stalk attribute.
      pigment.setY(i,color==="teal" ? -amount : amount);
      pigment.setZ(i,hit/height);
      pigment.setW(i,now+distance*.075);
      pigment.needsUpdate=true;
    });
  }

  // Something heavy comes down and knocks the flowers off their stalks here.
  strip(at:T.Vector3,radius:number,stripped:Flower[]){
    if(!this.flowers || springAt(at.x,at.z)<.5)return;
    this.within(at.x,at.z,radius,({plant,track,bloom},i,_dx,_dz,d2)=>{
      const height=plant.getZ(i);
      if(!bloom.getW(i) || track.getW(i)<.9*height || plant.getW(i)*9.7%1<smooth(Math.sqrt(d2)/radius,.6,1))return;
      track.setW(i,.68*height);
      track.needsUpdate=true;
      const color=readFlower(bloom,i,new T.Color()), x=plant.getX(i), z=plant.getY(i);
      // A spike is many flowers.
      for(const y of [.72,.80,.88,.96])stripped.push({x,y:groundY+y*height,z,color});
    });
  }

  // Rasterize each substep of the actual swept steel into the planting grid.
  // Sampling both axes also handles vertical and edge-on blade paths whose
  // projection onto the ground has zero triangle area.
  cut(a:T.Vector3,b:T.Vector3,c:T.Vector3,d:T.Vector3,now:number,clippings:Clippings){
    if(Math.min(a.y,b.y,c.y,d.y)>1.7)return 0;
    const steps=Math.max(1,Math.ceil(Math.max(a.distanceTo(c),b.distanceTo(d))/.11));
    const samples=Math.max(1,Math.ceil(Math.max(a.distanceTo(b),c.distanceTo(d))/.11));
    const tx=d.x-b.x,tz=d.z-b.z;
    const thrust=2.8/Math.max(.01,Math.hypot(tx,tz));
    let y=0,severed=0;
    const cutRoot:Touch=(tile,i)=>{
      const {track,plant}=tile;
      const before=Math.min(plant.getZ(i),track.getW(i));
      const bend=Math.hypot(track.getX(i),track.getY(i));
      const flat=bend*risen(bend,now-track.getZ(i));
      const height=Math.max(.075,y/Math.sqrt(1-flat*flat));
      if(height>=before)return;
      // A grazing contact may remove just a few fibres before this
      // substep reaches the ear. Release each ear only once.
      const ear=plant.getZ(i)*.95;
      if(before>=ear && height<ear){
        const x=plant.getX(i),z=plant.getY(i);
        const spring=this.flowers && springAt(x,z)>.5, flower=spring && tile.bloom.getW(i)>0;
        // A cut spike drops where it stood.
        const {heads}=clippings;
        if(heads && (flower || !spring)){
          const {pigment}=tile, [bendX,bendZ]=bentNow(track,tile.fall,i,now,tallGive);
          heads.add({x,z,size:plant.getZ(i),phase:plant.getW(i),gold:pigment.getX(i),at:Math.min(.95,height/plant.getZ(i)),
            bendX,bendZ,throwX:tx*thrust,throwZ:tz*thrust,flower:flower ? readFlower(tile.bloom,i,tint) : undefined,
            blood:pigment.getY(i),bloodAt:pigment.getZ(i),bloodSince:pigment.getW(i)},now);
        }else if(flower)clippings.emit(x,y+groundY,z,tx*thrust*.25,tz*thrust*.25,now,true,readFlower(tile.bloom,i,tint));
        else if(!spring)clippings.emit(x,y+groundY,z,tx*thrust,tz*thrust,now,true);
        if(!heads && before-height>.37)clippings.emit(x,y+groundY,z,tx*thrust*.73,tz*thrust*.73,now,false);
        severed++;
      }else if(before<ear && before-height>.035)severed++;
      track.setW(i,height);
      track.needsUpdate=true;
    };
    const mix=T.MathUtils.lerp;
    for(let i=0;i<=steps;i++){
      const f=i/steps;
      const ax=mix(a.x,c.x,f),ay=mix(a.y,c.y,f),az=mix(a.z,c.z,f);
      const bx=mix(b.x,d.x,f),by=mix(b.y,d.y,f),bz=mix(b.z,d.z,f);
      for(let j=0;j<=samples;j++){
        const t=j/samples;
        y=mix(ay,by,t)-groundY;
        if(y<-.075 || y>1.7)continue;
        this.within(mix(ax,bx,t),mix(az,bz,t),.135,cutRoot);
      }
    }
    return severed;
  }
}

export class Meadow {
  readonly root=new T.Group();
  readonly grid:MeadowGrid;
  readonly chaff:Chaff;
  readonly heads?:CutHeads;
  private readonly material:T.ShaderMaterial;
  private readonly view=new T.Frustum();
  private readonly projection=new T.Matrix4();

  constructor(site:ReturnType<typeof createGround>,seed:number,shadows:FigureShadows) {
    this.material=meadowMaterial(shadows,site.hatch,site.canvasClearing,site.partnerCanvas);
    this.grid=new MeadowGrid(seed,site);
    this.root.name="Silver grass";
    this.root.position.y=groundY;
    this.chaff=new Chaff(this.material);
    this.root.add(this.chaff.mesh);
    if(trial){
      this.heads=new CutHeads(this.material);
      this.root.add(this.heads.mesh);
    }
  }
  fadeBlood(amount:number) {
    const opacity=this.material.uniforms.stainOpacity;
    if(amount===1 && opacity.value>0) {
      // Clear the old stains once, without regenerating or uncutting the field.
      for(const {geometry,pigment} of this.grid.tiles){
        let dirty=false;
        for(let i=0;i<geometry.instanceCount;i++){
          if(!pigment.getY(i))continue;
          pigment.setY(i,0);
          dirty=true;
        }
        if(dirty)pigment.needsUpdate=true;
      }
    }
    opacity.value=1-amount;
  }
  emit(...clipping:Parameters<Chaff["emit"]>){ this.chaff.emit(...clipping); }
  update(player:T.Vector3,time:number,camera:T.PerspectiveCamera){
    if(!this.root.visible)return;
    camera.updateMatrixWorld();
    this.view.setFromProjectionMatrix(this.projection.multiplyMatrices(camera.projectionMatrix,camera.matrixWorldInverse));
    this.grid.stream(player.x,player.z,this.view);
    this.grid.draw(this.root,this.material,player.x,player.z,this.view);
    this.material.uniforms.focus.value.set(player.x,player.z);
    this.material.uniforms.time.value=time;
    this.chaff.update(time);
    this.heads?.update(time);
  }
  dispose(){
    this.root.removeFromParent();
    for(const tile of this.grid.tiles)tile.geometry.dispose();
    this.heads?.dispose();
    this.chaff.mesh.geometry.dispose();this.chaff.mesh.material.dispose();
    this.material.uniforms.silk.value.dispose();
    this.material.uniforms.canopyLight.value.dispose();
    this.material.dispose();
  }
}
