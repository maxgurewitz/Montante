import * as T from "three";
import { openingLayout, referenceSeed, type ReturnSite } from "./worldSeed";
import atlasURL from "./pond-atlas.bin?url&inline";

// These are the same bytes the surface shader samples. Keep the tree, bank,
// blood and foot tests in world space, even while distant terrain streams.
const atlasBytes=Uint8Array.from(atob(atlasURL.split(",")[1]),c=>c.charCodeAt(0));
// Layout written by bake_ponds.mjs, with shared views into one allocation.
const currentStart=256*256*4;
const bedStart=currentStart+128*128*4;
const filmStart=bedStart+384*384*2;
export const pondMaps={
  shore:atlasBytes.subarray(0,currentStart),
  currents:atlasBytes.subarray(currentStart,bedStart),
  bed:atlasBytes.subarray(bedStart,filmStart),
  film:atlasBytes.subarray(filmStart),
};
const span=30, halfTile=128;
const clamp=T.MathUtils.clamp, lerp=T.MathUtils.lerp;
export class PondLayout {
  private readonly sites=new Map<number,ReturnType<PondLayout["generate"]>>();
  private readonly opening;
  constructor(private readonly seed:number,study=false,private readonly clearing?:ReturnSite){
    // Translate the entire grid with the opening so streaming, shoreline
    // queries and rendering all agree at the boundaries of neighbouring cells.
    this.opening=study ? {...openingLayout(referenceSeed).pond,x:8} : openingLayout(seed).pond;
    if(clearing){
      // A dropped blade may be anywhere on the map. If a bank crosses the
      // return route, put it at the dry intersection of four pond cells.
      const {x,z,blocks}=clearing;
      for(let v=z-8;v<=z+8;v+=.5)for(let u=x-8;u<=x+8;u+=.5){
        if(!blocks(u,v) || this.depth(u,v)<-.55)continue;
        this.opening.x=x-(Math.floor((x-this.opening.x)/span)+.5)*span;
        this.opening.z=z-(Math.floor((z-this.opening.z)/span)+.5)*span;
        this.sites.clear();
        return;
      }
    }
  }
  private generate(i:number,j:number){
    if(i===0 && j===0){
      const {yaw}=this.opening;
      return {i,j,...this.opening,c:Math.cos(yaw),s:Math.sin(yaw)};
    }
    let state=Math.imul(i,73856093)^Math.imul(j,19349663)^this.seed^0xa750f;
    const rand=()=> (state=Math.imul(state,1664525)+1013904223>>>0)/4294967296;
    const yaw=2*Math.PI*rand();
    const rx=6+rand()*6;
    return {
      i,j, x:this.opening.x+i*span+4*(rand()-.5), z:this.opening.z+j*span+4*(rand()-.5),
      rx,rz:rx*(.68+.32*rand()), yaw, c:Math.cos(yaw),s:Math.sin(yaw),
      chart:Math.floor(rand()*4),
    };
  }
  column(x:number){return Math.round((x-this.opening.x)/span);}
  row(z:number){return Math.round((z-this.opening.z)/span);}
  site(i:number,j:number){
    const key=(i&7)+8*(j&7);
    let site=this.sites.get(key);
    if(!site || site.i!==i || site.j!==j){
      site=this.generate(i,j);
      this.sites.set(key,site);
    }
    return site;
  }
  // Positive inside. Extrapolate the dry side past an atlas tile's border.
  depth(x:number,z:number){
    const p=this.site(this.column(x),this.row(z));
    const dx=x-p.x, dz=z-p.z;
    const u=(dx*p.c-dz*p.s)/p.rx, v=(dx*p.s+dz*p.c)/p.rz;
    const a=clamp(64*(1+u)-.5,0,126.999), b=clamp(64*(1+v)-.5,0,126.999);
    const i=Math.floor(a), j=Math.floor(b);
    const k=4*(i+(p.chart%2)*halfTile+256*(j+(p.chart>>1)*halfTile));
    const d=lerp(lerp(atlasBytes[k],atlasBytes[k+4],a-i),
      lerp(atlasBytes[k+1024],atlasBytes[k+1028],a-i),b-j)/255-.5;
    return (d-Math.max(0,Math.abs(u)-1,Math.abs(v)-1))*p.rz;
  }
  wet(x:number,z:number){return this.depth(x,z)>0;}
  dryClearing(site:T.Vector3,ahead:T.Vector3){
    // Sample the whole platform and canvas in the keeper's orientation.
    // The margin includes the animated lip and space between samples.
    for(let z=-1.8;z<=2.8;z+=.55)for(let x=-1.4;x<=1.41;x+=.56){
      if(this.depth(site.x+z*ahead.x-x*ahead.z,site.z+z*ahead.z+x*ahead.x)>-.55)return false;
    }
    return true;
  }
  dryTree(point:T.Vector3){
    if(this.depth(point.x,point.z)<-2.2 && !this.clearing?.blocks(point.x,point.z))return;
    // Move the entire tree (including collision and shadow) to dry ground.
    const p=this.site(this.column(point.x),this.row(point.z));
    const a=Math.atan2(point.z-p.z,point.x-p.x);
    for(let r=1;r<=18;r++)for(let i=0;i<12;i++){
      const x=point.x+r*Math.cos(a+i*Math.PI/6), z=point.z+r*Math.sin(a+i*Math.PI/6);
      if(this.depth(x,z)<-2.2 && !this.clearing?.blocks(x,z)){point.x=x;point.z=z;return;}
    }
  }
}

// One moving patch for every visible body of water. R/G store slopes, B
// suspended pigment, A aerated crests. No per-drop draw calls or GPU readback.
const n=160, pitch=.125, count=n*n;
export const waterSpan=n*pitch;
export class RippleField {
  readonly center=new T.Vector2();
  private height=new Float32Array(count);
  private previous=new Float32Array(count);
  private dye=new Float32Array(count);
  private diluted=new Float32Array(count);
  private foam=new Float32Array(count);
  private readonly pixels=new Uint8Array(count*4);
  readonly texture=new T.DataTexture(this.pixels,n,n);
  private lifetime=0;
  private accumulator=0;
  constructor(){
    this.texture.magFilter=this.texture.minFilter=T.LinearFilter;
    for(let k=0;k<count;k++)this.pixels[4*k]=this.pixels[4*k+1]=this.pixels[4*k+2]=128;
    this.texture.needsUpdate=true;
  }
  follow(x:number,z:number){
    const dx=Math.round((x-this.center.x)/2)*16, dz=Math.round((z-this.center.y)/2)*16;
    if(!dx && !dz)return;
    this.center.x+=dx*pitch;
    this.center.y+=dz*pitch;
    if(this.lifetime<=0)return;
    for(const data of [this.height,this.previous,this.dye,this.foam]){
      if(Math.abs(dx)>=n || Math.abs(dz)>=n){data.fill(0);continue;}
      const offset=dx+n*dz;
      data.copyWithin(Math.max(0,-offset),Math.max(0,offset),Math.min(count,count+offset));
      // Keep the finite-difference stencil's outer samples at rest as the
      // patch moves. Otherwise a clipped crest becomes a permanent source.
      data.fill(0,(n-Math.max(1,dz))*n);
      data.fill(0,0,Math.max(1,-dz)*n);
      for(let j=0;j<n;j++){
        const a=n*j;
        data.fill(0,a+n-Math.max(1,dx),a+n);
        data.fill(0,a,a+Math.max(1,-dx));
      }
    }
    this.pack();
  }
  disturb(x:number,z:number,radius:number,strength:number,ink=0){
    const cx=(x-this.center.x)/pitch+n/2-.5, cz=(z-this.center.y)/pitch+n/2-.5;
    const r=Math.max(1.5,radius/pitch);
    if(cx < -r || cx>=n+r || cz < -r || cz>=n+r)return;
    this.lifetime=Math.max(this.lifetime,ink ? 12 : 3);
    for(let j=Math.max(1,Math.ceil(cz-r));j<=Math.min(n-2,cz+r);j++)
      for(let i=Math.max(1,Math.ceil(cx-r));i<=Math.min(n-2,cx+r);i++){
        const f=1-((i-cx)**2+(j-cz)**2)/(r*r);
        if(f<=0)continue;
        const k=j*n+i;
        this.height[k]=Math.max(-2.4,this.height[k]-strength*f*f);
        this.foam[k]=Math.min(1,this.foam[k]+strength*f*.86);
        this.dye[k]=clamp(this.dye[k]+ink*f*f,-5,5);
      }
  }
  private step(){
    const h=this.height, old=this.previous, d=this.dye, next=this.diluted;
    for(let j=1;j<n-1;j++)for(let k=j*n+1;k<(j+1)*n-1;k++){
      const lap=h[k-1]+h[k+1]+h[k-n]+h[k+n]-4*h[k];
      const v=(h[k]-old[k])*.938+.39*lap;
      old[k]=(h[k]+v)*.998;
      this.foam[k]=this.foam[k]*.852+Math.max(0,Math.abs(v)-.15)*.09;
      // Local turbulence mixes a fresh hit faster than undisturbed ink.
      const mix=.041+Math.min(.105,Math.abs(v)*.45);
      const level=(d[k]+mix*(d[k-1]+d[k+1]+d[k-n]+d[k+n]-4*d[k])
        +.024*(d[k-1]-d[k])+.012*(d[k+n]-d[k]))*.986;
      next[k]=level<0 ? Math.min(0,level+.00018) : Math.max(0,level-.00018);
    }
    this.previous=h;this.height=old;this.dye=next;this.diluted=d;
  }
  private pack(){
    const h=this.height, b=this.pixels;
    for(let k=n;k<count-n;k++){
      b[4*k]=clamp(128+Math.round(107*(h[k-1]-h[k+1])),0,255);
      b[4*k+1]=clamp(128+Math.round(107*(h[k-n]-h[k+n])),0,255);
      // One signed channel carries both blood (+) and centipede ichor (-).
      b[4*k+2]=clamp(128+Math.round(this.dye[k]*117),1,255);
      b[4*k+3]=Math.min(255,this.foam[k]*255);
    }
    this.texture.needsUpdate=true;
  }
  update(dt:number){
    if(this.lifetime<=0)return;
    this.accumulator+=Math.min(.1,dt);
    if(this.accumulator<1/30)return;
    while(this.accumulator>=1/30){
      this.step();
      this.accumulator-=1/30;
      this.lifetime-=1/30;
    }
    if(this.lifetime<=0)
      for(const field of [this.height,this.previous,this.dye,this.diluted,this.foam])field.fill(0);
    this.pack();
  }
}
