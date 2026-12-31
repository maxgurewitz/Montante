import * as T from "three";

// What the ground is made of, worked out from the seed alone. The shaders
// draw these fields, and the rules ask them where the soil is bare. Neither
// needs the other, so nothing here touches a texture or the screen.
const smooth = (x: number) => x * x * (3 - 2 * x);
const lerp = T.MathUtils.lerp;

function hash(x: number, z: number, seed: number) {
  let h = Math.imul(x, 0x1a9757) ^ Math.imul(z, 0x64d987) ^ seed;
  h = Math.imul(h ^ h >>> 16, 0x21f0aaad);
  h = Math.imul(h ^ h >>> 15, 0x735a2d97);
  return ((h ^ h >>> 15) >>> 0) / 4294967296;
}

export function noise(x: number, z: number, seed: number) {
  const i = Math.floor(x), j = Math.floor(z);
  const u = smooth(x-i), v = smooth(z-j);
  return lerp(lerp(hash(i,j,seed), hash(i+1,j,seed), u),
    lerp(hash(i,j+1,seed), hash(i+1,j+1,seed), u), v);
}

export type GroundMix = {dirt:number; rock:number; grass:number; damp:number};

// Match bilinear filtering of the repeat-wrapped RGBA textures. Coordinates
// are in texels with integer centres, including in negative world space.
export function sampleTexel<V extends T.Vector3|T.Vector4>(bytes:Uint8Array,size:number,x:number,z:number,out:V){
  const ix=Math.floor(x), iz=Math.floor(z),u=x-ix,v=z-iz,wrap=size-1;
  const row=(iz&wrap)*size, next=((iz+1)&wrap)*size;
  const left=ix&wrap,right=(ix+1)&wrap;
  const a=4*(row+left),b=4*(row+right),c=4*(next+left),d=4*(next+right);
  const channels=out instanceof T.Vector4 ? 4 : 3;
  for(let i=0;i<channels;i++)out.setComponent(i,lerp(lerp(bytes[a+i],bytes[b+i],u),lerp(bytes[c+i],bytes[d+i],u),v)/255);
  return out;
}

// Four bytes for each metre: sod, shale, tone and damp.
export class SoilField {
  constructor(protected seed:number,public pondDepth?:(x:number,z:number)=>number){}
  // Where a loose stone leaves the grass no room. Only the eye notices it.
  stone?:(x:number,z:number)=>boolean;
  private readonly nearby=new Uint8Array(16);

  write(x:number,z:number,data:Uint8Array,i:number) {
    const seed = this.seed;
    const wx = x + 6 * noise(x/13, z/13, seed+13);
    const wz = z + 6 * noise(x/13, z/13, seed+17);
    const sod = .54*noise(wx/8, wz/8, seed+29) + .31*noise(wx/3.8, wz/3.8, seed+31)
      + .15*noise(wx/1.8, wz/1.8, seed+37);
    const shale = .66*noise(wx/6.5, wz/6.5, seed+41) + .34*noise(x/2.8, z/2.8, seed+43);
    // Both the ground shader and the standing tufts grow from this field.
    data[i] = Math.round(Math.max(0,sod-.085) * 255);
    data[i+1] = Math.round(shale * 255);
    data[i+2] = Math.round(noise(x/5,z/5,seed+53)*255);
    // Broad damp hollows break into fingers of mud around smaller dry banks.
    data[i+3] = Math.round(255*(.62*noise(wx/6.8,wz/5.2,seed+67)
      + .26*noise(wz/2.7,wx/3.5,seed+71) + .12*noise(x/1.7,z/1.7,seed+73)));
    if(this.pondDepth){
      // Extend the wet soil past the shoreline. It still uses the existing
      // mud reflectance and directional horizon bake under the current sky.
      const bank=T.MathUtils.smoothstep(this.pondDepth(x,z),-2.7,-1.18);
      data[i]=Math.round(data[i]*(1-bank));
      data[i+1]=Math.round(data[i+1]*(1-.88*bank));
      data[i+3]=Math.round(lerp(data[i+3],225+data[i+2]*.11,bank));
    }
  }
  sample(x:number,z:number,out:T.Vector4){
    const ix=Math.floor(x),iz=Math.floor(z);
    for(let dz=0;dz<2;dz++)for(let dx=0;dx<2;dx++)this.write(ix+dx,iz+dz,this.nearby,4*(dx+2*dz));
    return sampleTexel(this.nearby,2,x-ix,z-iz,out);
  }
}

export const texels = 256;
export const bedPeriod = 3.9, shalePeriod = 6.3; // metres across one detail tile
export const patchSize = 128, patchPeriod = 17;
export const heightRange = .16, slopeRange = 2;
const index = (x: number,y: number) => 4*((y & (texels-1))*texels + (x & (texels-1)));

function groundBytes() {
  // Bed RG holds the colours of soil and turf; BA holds their heights. The
  // separate gradient map lets the GPU filter subpixel blades as it zooms out.
  const bed = new Uint8Array(texels*texels*4);
  const slopes = new Uint8Array(bed.length);
  const shale = new Uint8Array(bed.length); // colour, height, two slopes
  const heightByte = 255 / heightRange;
  let state = 2381491;
  const rand = () => ((state = (Math.imul(state,1664525)+1013904223)>>>0) / 4294967296);
  const lattice = Float32Array.from({length:32*32},rand);
  const grain = (x: number, y: number, cell: number) => {
    const i = Math.floor(x/cell), j = Math.floor(y/cell), n = texels/cell;
    const at = (a: number,b: number) => lattice[(b & (n-1))*32 + (a & (n-1))];
    return lerp(lerp(at(i,j),at(i+1,j),smooth(x/cell-i)),lerp(at(i,j+1),at(i+1,j+1),smooth(x/cell-i)),smooth(y/cell-j));
  };
  for (let y=0; y<texels; y++) for (let x=0; x<texels; x++) {
    const i=index(x,y), grit=rand(), hollow=grain(x,y,32);
    // Warp the grain and cross two directions so clods have irregular outlines.
    const u=x+14*(grain(x+29,y-13,32)-.5), v=y+13*(grain(x-43,y+27,32)-.5);
    const clod=.56*grain(u,v,8)+.44*grain(u+v, v-u+37,16);
    const seam=(1-T.MathUtils.smoothstep(Math.abs(grain(u-11,v+27,16)-.49),.012,.067))*
      T.MathUtils.smoothstep(hollow,.36,.70);
    bed[i]=22+83*clod+62*hollow+59*grit+(grit>.966?28:0)-17*seam;
    const dirt=.008+.016*hollow+.036*T.MathUtils.smoothstep(clod,.24,.83)+.005*grit**3-.010*seam;
    bed[i+2]=heightByte*dirt;
    bed[i+3]=bed[i+2];
  }
  for (let clump=0;clump<1150;clump++) {
    const cx=rand()*texels, cy=rand()*texels, lay=rand()*Math.PI*2;
    const growth=T.MathUtils.smoothstep(grain(cx,cy,32),.22,.57);
    for (let blade=0; blade<8; blade++) {
      const a=lay+(rand()-.5)*1.8, dx=Math.cos(a), dy=Math.sin(a);
      const x=cx+(rand()-.5)*8, y=cy+(rand()-.5)*8;
      const len=4+rand()*8, curl=(rand()-.5)*2.5, value=rand()<.3?36:106+rand()*133;
      const arch=heightByte*(.010+.017*rand());
      // Short, narrow leaves fan out from each crown. The shorter leaf
      // carries some straw between green blades even inside a healthy stand.
      for(let leaf=0;leaf<2;leaf++){
        const length=leaf ? len*.71 : len;
        const tint=leaf ? .77*value : value;
        for (let s=0; s<length; s+=.70) {
          const t=s/length, bend=curl*t*t + leaf*(blade%2 ? 1 : -1)*s*.55;
          const u=x+s*dx-bend*dy, v=y+s*dy+bend*dx;
          const ix=Math.floor(u), iy=Math.floor(v);
          const lift=arch*(.32+.68*Math.sin(Math.PI*t));
          for(let oy=0;oy<2;oy++) for(let ox=0;ox<2;ox++) {
            const i=index(ix+ox,iy+oy);
            const cover=growth*Math.max(0,1-Math.hypot(ix+ox-u,iy+oy-v)/(1.02-.38*t));
            bed[i+1]=lerp(bed[i+1],tint,.94*cover);
            bed[i+3]=Math.max(bed[i+3],bed[i+2]+cover*lift);
          }
        }
      }
    }
  }
  for (let p=0;p<1250;p++) {
    const cx=rand()*texels, cy=rand()*texels;
    const r=1.2+5.8*rand()**2.8, aspect=.43+.45*rand(), angle=rand()*Math.PI*2;
    const c=Math.cos(angle), s=Math.sin(angle), skew=(rand()-.5)*.55, tone=.26+.59*rand();
    const thickness=r*shalePeriod/texels*(.24+.30*rand());
    const tilt=(rand()-.5)*.5;
    for(let y=Math.floor(cy-r-2);y<=cy+r+2;y++) for(let x=Math.floor(cx-r-2);x<=cx+r+2;x++) {
      const dx=x-cx, dy=y-cy;
      const u=(dx*c+dy*s)/r, v=(-dx*s+dy*c)/(r*aspect);
      const edge=Math.max(Math.abs(u)*.87,Math.abs(v+skew*u)*.83,(Math.abs(u)+Math.abs(v))*.66);
      const bevel=T.MathUtils.clamp((1-edge)*2.7,0,1);
      const h=Math.round(thickness*heightByte*bevel*(.83+.13*u+tilt*v-.12*Math.abs(u-.31)));
      const i=index(x,y);
      if(h<=shale[i+1]) continue;
      shale[i]=255*(tone+.060*u);
      shale[i+1]=h;
    }
  }

  // Differentiate in metres, with wrapped neighbours even at the tile edges.
  function slope(data: Uint8Array, channel: number, x: number, y: number, dx: number, dy: number, period: number) {
    const rise=(data[index(x+dx,y+dy)+channel]-data[index(x-dx,y-dy)+channel])/heightByte;
    return Math.round(127.5*(1+T.MathUtils.clamp(rise*texels/(2*period*slopeRange),-1,1)));
  }
  for(let y=0;y<texels;y++) for(let x=0;x<texels;x++) {
    const i=index(x,y);
    for(let axis=0;axis<2;axis++) {
      const dx=1-axis, dy=axis;
      slopes[i+axis]=slope(bed,2,x,y,dx,dy,bedPeriod);
      slopes[i+2+axis]=slope(bed,3,x,y,dx,dy,bedPeriod);
      shale[i+2+axis]=slope(shale,1,x,y,dx,dy,shalePeriod);
    }
  }
  // Grass vigor and leaf color have separate metre-scale patterns. Warp both
  // lattices so neighbouring clumps interlock along ragged, uneven edges.
  // A stone pocket ends both at its own apron and before its neighbour's
  // apron. Even a broad shale deposit contains continuous paths of dirt.
  const pocketGrid=7;
  const pockets=Array.from({length:pocketGrid*pocketGrid},()=>({
    x:.16+.68*rand(), z:.16+.68*rand(), radius:.39+.22*rand(),
  }));
  const wrapPocket=(i:number)=>(i+pocketGrid)%pocketGrid;
  function pocketCover(x:number,z:number){
    const ix=Math.floor(x),iz=Math.floor(z);
    let closest=Infinity,next=Infinity,radius=0;
    for(let j=iz-1;j<=iz+1;j++)for(let i=ix-1;i<=ix+1;i++){
      const p=pockets[wrapPocket(j)*pocketGrid+wrapPocket(i)];
      const distance=(x-i-p.x)**2+(z-j-p.z)**2;
      if(distance<closest){next=closest;closest=distance;radius=p.radius;}
      else if(distance<next)next=distance;
    }
    const d=Math.sqrt(closest);
    const gap=T.MathUtils.smoothstep(Math.sqrt(next)-d,.09,.29);
    return gap*(1-T.MathUtils.smoothstep(d,.60*radius,radius));
  }
  const patches=new Uint8Array(patchSize*patchSize*4);
  for(let y=0;y<patchSize;y++)for(let x=0;x<patchSize;x++){
    const u=texels*(x+.5)/patchSize, v=texels*(y+.5)/patchSize;
    const a=u+20*(grain(u+39,v-17,32)-.5), b=v+16*(grain(u-69,v+43,32)-.5);
    const i=4*(y*patchSize+x);
    patches[i]=255*(.64*grain(a,b,32)+.36*grain(a+29,b-67,16));
    patches[i+1]=255*(.70*grain(a-79,b+37,16)+.30*grain(a+17,b-41,8));
    patches[i+2]=255*pocketCover(a*pocketGrid/texels,b*pocketGrid/texels);
    patches[i+3]=255;
  }
  return {bed,slopes,shale,patches};
}
// The same tiles serve every landscape, so they are painted once.
let painted:ReturnType<typeof groundBytes>|undefined;
export const soilBytes=()=>painted??=groundBytes();

// Shared thresholds for the visible cover and the material under a boot.
export const gravelEdges=[.49,.68] as const, shaleEdges=[.37,.72] as const;
// How far grass spreads over plain soil. Pockets of gravel hold it back by as
// much, so that it takes ground from the dirt and not from the stones.
export const turfSpread = .16;
export const turfEdges=[.41-turfSpread,.57-turfSpread] as const;
export const stoneHeight=[.002,.013] as const;
const soleSamples=[[0,0],[-.067,0],[.067,0],[0,-.085],[0,.085]] as const;
export const patchWarp = [.37,-.28,.12,.19] as const;
// Above one half, most turf is green and thick rather than worn to straw.
export const vigorBase = .64;
export const vigorGain = [1.65,.56,.52,.20] as const;
export const familyGain = 1.9;
export const turfBoost = .22;

export function soilSampler(cover:SoilField){
  const field=new T.Vector4(),bed=new T.Vector3(),shale=new T.Vector3();
  const {bed:bedBytes,shale:shaleBytes,patches:patchBytes}=soilBytes(), stand=new T.Vector3();
  function samplePatches(x:number,z:number,field:T.Vector4,out:T.Vector3){
    const u=x/patchPeriod+field.z*patchWarp[0]+field.w*patchWarp[2];
    const v=z/patchPeriod+field.z*patchWarp[1]+field.w*patchWarp[3];
    sampleTexel(patchBytes,patchSize,u*patchSize-.5,v*patchSize-.5,out);
    return out.set(
      vigorBase+vigorGain[0]*(out.x-.5)+vigorGain[1]*(field.z-.5)+vigorGain[2]*(field.x-.43)+vigorGain[3]*(field.w-.5),
      .5+familyGain*(out.y-.5),out.z
    ).clampScalar(0,1);
  }
  function sampleSurface(x:number,z:number,out:GroundMix){
    let grass=0,rock=0,damp=0;
    for(const [dx,dz] of soleSamples){
      const px=x+dx,pz=z+dz;
      cover.sample(px,pz,field);
      sampleTexel(bedBytes,texels,(px/bedPeriod+.19*field.z)*texels-.5,
        (pz/bedPeriod-.13*field.z)*texels-.5,bed);
      sampleTexel(shaleBytes,texels,((.8*px-.6*pz)/shalePeriod+.17*field.z)*texels-.5,
        ((.6*px+.8*pz)/shalePeriod+.17*field.z)*texels-.5,shale);
      const grain=bed.x-.5;
      samplePatches(px,pz,field,stand);
      const deposit=T.MathUtils.smoothstep(field.y+.18*grain,...gravelEdges);
      const gravel=deposit*stand.z;
      const turf=T.MathUtils.smoothstep(field.x-.13*deposit-turfSpread*gravel+.24*grain+turfBoost*(stand.x-.5),...turfEdges);
      const stones=T.MathUtils.smoothstep(field.y+.16*grain,...shaleEdges)*(1-.89*turf)*stand.z;
      const chip=stones*T.MathUtils.smoothstep(shale.y*heightRange*stones,...stoneHeight);
      // Matted turf cushions the sole even between individual visible blades.
      const leafy=T.MathUtils.smoothstep(stand.x,.37,.66);
      const blades=lerp(Math.min(1,bed.y*1.12),T.MathUtils.smoothstep(bed.y,.015,.38),leafy);
      const straw=turf*(.52+.48*blades);
      damp+=(1-chip)*(1-straw)*(1-gravel)*T.MathUtils.smoothstep(field.w-.13*grain,.45,.68);
      grass+=(1-chip)*straw;
      rock+=chip+(1-chip)*(1-straw)*gravel;
    }
    out.damp=damp/soleSamples.length;
    out.grass=grass/soleSamples.length;out.rock=rock/soleSamples.length;
    out.dirt=Math.max(0,1-out.grass-out.rock);
    return out;
  }
  return {samplePatches,sampleSurface};
}

// Standing blades of short grass, in metres from the player. Each clump first
// loses its outer blades, then all, and the painted ground takes over.
export const lawnRange={outer:15, fade:21, end:29} as const;
// How much of the ground at a point is turf, before the grain of the soil
// frays it. The ground shader and sampleSurface work from the same edges.
export function turfCover(field:T.Vector4,stand:T.Vector3){
  const {smoothstep}=T.MathUtils, deposit=smoothstep(field.y,...gravelEdges);
  return smoothstep(field.x-(.13+turfSpread*stand.z)*deposit+turfBoost*(stand.x-.5),...turfEdges);
}

// How closely tall grass has grown at a point, from none to a full thicket.
export function meadowDensity(seed:number,field:T.Vector4,stand:T.Vector3,px:number,pz:number){
  const {smoothstep}=T.MathUtils;
  // Use the very same sod, broken shale pockets and damp hollows as
  // the turf below, so tall stands follow its ragged boundaries.
  const fertility=field.x+.075*(stand.x-.5)-.14*stand.z*smoothstep(field.y,.49,.65);
  // A broad field spans multiple tiles. Keep only its high patches and
  // let local ground variation fray the edges without splitting the stand.
  const tall=noise(px*.10,pz*.10+.25,seed+2092)+.06*(stand.x-.5);
  // Leave whole stretches as short turf, preserving spacing and light
  // transmission inside the remaining stands.
  const density=smoothstep(fertility,.24,.40)*smoothstep(tall,.56,.69);
  return density>0 ? density*smoothstep(noise(px/17,pz/17,seed+4342),.41,.53) : 0;
}
// World metres. A short stalk can sit entirely in its neighbours' shade.
export function stalkHeight(density:number, patch:number, growth:number) {
  return (.51+.67*density+.19*patch)*(.78+.42*growth);
}
