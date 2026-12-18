import * as T from "three";
import type { FigureShadows } from "./shadows";
import { groundY, type createGround } from "./world";
import { Chaff, meadowMaterial, stalkGeometry } from "./meadowRender";
import { noise } from "./groundSurface";

type Site=Pick<ReturnType<typeof createGround>,"cover"|"samplePatches">;
const span=5, rows=26, cells=rows*rows, pitch=span/rows;
const reach=4, width=2*reach+1;
const smooth=T.MathUtils.smoothstep;
const tileSlot=(x:number,z:number)=>(x%width+width)%width+width*((z%width+width)%width);

// The jittered planting grid doubles as a spatial index. Even a footprint
// across a tile boundary only visits a handful of roots, never the field.
class MeadowTile {
  x=Infinity;
  z=Infinity;
  readonly index=new Int16Array(cells);
  readonly plant=new T.InstancedBufferAttribute(new Float32Array(4*cells),4);
  readonly track=new T.InstancedBufferAttribute(new Float32Array(4*cells),4).setUsage(T.DynamicDrawUsage);
  readonly pigment=new T.InstancedBufferAttribute(new Float32Array(4*cells),4);
  readonly geometry:T.InstancedBufferGeometry;

  constructor(model:T.InstancedBufferGeometry) {
    const g=this.geometry=new T.InstancedBufferGeometry();
    g.setAttribute("position",model.getAttribute("position"));
    g.setAttribute("uv",model.getAttribute("uv"));
    g.setIndex(model.index);
    g.setAttribute("plant",this.plant);
    g.setAttribute("track",this.track);
    g.setAttribute("pigment",this.pigment);
    g.boundingSphere=new T.Sphere(new T.Vector3(),span*.71+1.75);
    g.instanceCount=0;
  }

  grow(x:number,z:number,seed:number,site:Site){
    this.x=x;this.z=z;
    this.geometry.boundingSphere!.center.set((x+.5)*span,.75,(z+.5)*span);
    let state=Math.imul(x,73856093)^Math.imul(z,19349663)^seed;
    const rand=()=>((state=Math.imul(state,1664525)+1013904223>>>0)/4294967296);
    const field=new T.Vector4(), stand=new T.Vector3();
    let count=0;
    this.index.fill(-1);
    for(let i=0;i<cells;i++){
      const px=x*span+(i%rows+.05+.90*rand())*pitch;
      const pz=z*span+(Math.floor(i/rows)+.05+.90*rand())*pitch;
      site.cover.sample(px,pz,field);
      site.samplePatches(px,pz,field,stand);
      // Use the very same sod, broken shale pockets and damp hollows as
      // the turf below, so tall stands follow its ragged boundaries.
      const fertility=field.x+.075*(stand.x-.5)-.14*stand.z*smooth(field.y,.49,.65);
      // Independent, broad clearings let patches of even the lushest short
      // turf show through. The ground's own colour and footfall mix stay intact.
      const tall=noise(px*.225,pz*.225,seed+1288)+.15*(stand.x-.5);
      const density=smooth(fertility,.315,.465)*smooth(tall,.35,.54);
      // Keep jitter in neighbouring cells independent of the clearing mask.
      const chance=rand(),growth=rand(),phase=rand();
      if(chance>=density)continue;
      const height=(.51+.67*density+.19*stand.x)*(.78+.42*growth);
      const gold=T.MathUtils.clamp(.12+.94*stand.y+.19*(.5-field.w),0,1);
      this.index[i]=count;
      this.plant.setXYZW(count,px,pz,height,phase*Math.PI*2);
      this.track.setXYZW(count,0,0,0,2);
      this.pigment.setXYZW(count,gold,0,0,0);
      count++;
    }
    this.geometry.instanceCount=count;
    this.track.needsUpdate=this.plant.needsUpdate=this.pigment.needsUpdate=true;
  }
}

type Touch=(tile:MeadowTile,i:number,dx:number,dz:number,d2:number)=>void;
type Clippings=Pick<Chaff,"emit">;

export class MeadowGrid {
  readonly tiles:MeadowTile[]=[];
  readonly distantStart:number;
  private cx=Infinity;
  private cz=Infinity;

  constructor(private readonly seed:number,private readonly site:Site) {
    const {geometry,distantStart}=stalkGeometry();
    this.distantStart=distantStart;
    for(let i=0;i<width*width;i++)this.tiles.push(new MeadowTile(geometry));
  }

  stream(x:number,z:number){
    const cx=Math.floor(x/span),cz=Math.floor(z/span);
    if(cx===this.cx && cz===this.cz)return;
    this.cx=cx;this.cz=cz;
    for(let j=cz-reach;j<=cz+reach;j++)for(let i=cx-reach;i<=cx+reach;i++){
      const tile=this.tiles[tileSlot(i,j)];
      if(tile.x!==i || tile.z!==j)tile.grow(i,j,this.seed,this.site);
    }
  }

  private within(x:number,z:number,r:number,visit:Touch){
    for(let b=Math.floor((z-r)/span);b<=Math.floor((z+r)/span);b++){
      for(let a=Math.floor((x-r)/span);a<=Math.floor((x+r)/span);a++){
        const tile=this.tiles[tileSlot(a,b)];
        if(tile.x!==a || tile.z!==b || !tile.geometry.instanceCount)continue;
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

  press(p:T.Vector3,vx:number,vz:number,r:number,weight:number,now:number){
    const speed=Math.hypot(vx,vz);
    const drift=Math.min(.73,.19*speed)/Math.max(.01,speed);
    let contact=0;
    this.within(p.x,p.z,r,(tile,i,dx,dz,d2)=>{
      const track=tile.track;
      const amount=Math.min(.985,weight*(1-smooth(d2/(r*r),.08,1)));
      // Trailing contacts must not pull an already flattened stalk upright.
      const was=Math.hypot(track.getX(i),track.getY(i));
      const flat=was*(1-smooth(now-track.getZ(i),.4,2.1+5.8*was));
      const height=Math.min(track.getW(i),tile.plant.getZ(i));
      contact+=(1-d2/(r*r))*smooth(height,.19,.96)*(1-.78*flat);
      if(amount<flat)return;
      const radial=(1-.65*drift*speed)/Math.max(.005,Math.sqrt(d2));
      const x=dx*radial+vx*drift,z=dz*radial+vz*drift;
      const scale=amount/Math.max(.001,Math.hypot(x,z));
      track.setXYZ(i,x*scale,z*scale,now);
      track.needsUpdate=true;
    });
    // Normalize the radial weight by the expected roots in a full stand.
    return Math.min(1,contact*pitch*pitch/(Math.PI*.5*r*r));
  }

  stain(p:T.Vector3,travel:T.Vector3,now:number,lethal:boolean){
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
      if(amount<pigment.getY(i)*.72) return;
      pigment.setY(i,amount);
      pigment.setZ(i,hit/height);
      pigment.setW(i,now+distance*.075);
      pigment.needsUpdate=true;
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
      const flat=bend*(1-smooth(now-track.getZ(i),.4,2.1+5.8*bend));
      const height=Math.max(.075,y/Math.sqrt(1-flat*flat));
      if(height>=before)return;
      // A grazing contact may remove just a few fibres before this
      // substep reaches the ear. Release each ear only once.
      const ear=plant.getZ(i)*.95;
      if(before>=ear && height<ear){
        const x=plant.getX(i),z=plant.getY(i);
        clippings.emit(x,y+groundY,z,tx*thrust,tz*thrust,now,true);
        if(before-height>.37)clippings.emit(x,y+groundY,z,tx*thrust*.73,tz*thrust*.73,now,false);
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
  private readonly material:T.ShaderMaterial;

  constructor(site:Site,seed:number,shadows:FigureShadows) {
    this.grid=new MeadowGrid(seed,site);
    this.material=meadowMaterial(shadows);
    this.root.name="Silver grass";
    this.root.position.y=groundY;
    for(const tile of this.grid.tiles)this.root.add(new T.Mesh(tile.geometry,this.material));
    this.chaff=new Chaff(this.material);
    this.root.add(this.chaff.mesh);
  }
  update(player:T.Vector3,time:number){
    if(!this.root.visible)return;
    this.grid.stream(player.x,player.z);
    for(const tile of this.grid.tiles){
      const g=tile.geometry,center=g.boundingSphere!.center;
      const d2=(center.x-player.x)**2+(center.z-player.z)**2;
      // Skip the two shorter leaves in the distance, keeping the tall
      // blade, stem and plume without a second model or instance buffer.
      const skip=d2>14*14 ? this.grid.distantStart : 0;
      g.setDrawRange(skip,d2>24*24 ? 0 : g.index!.count-skip);
    }
    this.material.uniforms.focus.value.set(player.x,player.z);
    this.material.uniforms.time.value=time;
    this.chaff.update(time);
  }
  dispose(){
    this.root.removeFromParent();
    for(const tile of this.grid.tiles)tile.geometry.dispose();
    this.chaff.mesh.geometry.dispose();this.chaff.mesh.material.dispose();
    this.material.uniforms.silk.value.dispose();
    this.material.dispose();
  }
}
