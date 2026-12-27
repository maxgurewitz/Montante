import { bakedBytes, horizonShader, horizonSize } from "./lightingBake";
import type { Clearing } from "./worldSeed";
import { shadowReceiver } from "./shadowReceiver";
import * as T from "three";
import { dayNight, daylightShader } from "./dayNight";
import { fairyLight, fairyLightShader } from "./fairyLight";
import { rewardLampShader, rewardLampUniforms } from "./rewardLamp";

const span = 128;
const mask = span - 1;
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
function sampleTexel<V extends T.Vector3|T.Vector4>(bytes:Uint8Array,size:number,x:number,z:number,out:V){
  const ix=Math.floor(x), iz=Math.floor(z),u=x-ix,v=z-iz,wrap=size-1;
  const row=(iz&wrap)*size, next=((iz+1)&wrap)*size;
  const left=ix&wrap,right=(ix+1)&wrap;
  const a=4*(row+left),b=4*(row+right),c=4*(next+left),d=4*(next+right);
  const channels=out instanceof T.Vector4 ? 4 : 3;
  for(let i=0;i<channels;i++)out.setComponent(i,lerp(lerp(bytes[a+i],bytes[b+i],u),lerp(bytes[c+i],bytes[d+i],u),v)/255);
  return out;
}

// A moving window of world samples. Only the strips exposed by travel need new noise.
class GroundCover {
  pondDepth?: (x:number,z:number)=>number;
  setPonds(depth?: (x:number,z:number)=>number){
    this.pondDepth=depth;
    this.left=this.bottom=Infinity;
  }
  readonly data = new Uint8Array(span * span * 4);
  readonly texture = new T.DataTexture(this.data, span, span);
  private left = Infinity;
  private bottom = Infinity;

  constructor(private seed: number) {
    this.texture.magFilter = this.texture.minFilter = T.LinearFilter;
    this.texture.wrapS = this.texture.wrapT = T.RepeatWrapping;
  }

  private saved?:{area:Clearing; samples:Uint8Array};
  setSeed(seed:number,area?:Clearing){
    // Keep a bounded copy of the old texels, including the previous blend
    // if two deaths were nearby. Never chain samplers across playthroughs.
    this.saved=area ? {area,samples:this.data.slice()} : undefined;
    this.seed=seed;
    this.left=this.bottom=Infinity;
  }

  private readonly nearby=new Uint8Array(16);

  private write(x: number, z: number, data=this.data, i=((z & mask)*span + (x & mask))*4) {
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
    if(this.saved){
      const {area,samples}=this.saved;
      const d2=(x-area.x)**2+(z-area.z)**2;
      // Preserve all four bilinear neighbours at the edge of the clearing.
      const outer=area.radius+3;
      if(d2<outer*outer){
        const weight=1-T.MathUtils.smoothstep(Math.sqrt(d2),area.radius+Math.SQRT2,outer);
        const source=((z & mask)*span + (x & mask))*4;
        for(let c=0;c<4;c++)data[i+c]=Math.round(lerp(data[i+c],samples[source+c],weight));
      }
    }
  }

  update(x: number, z: number) {
    const left = x-span/2, bottom = z-span/2;
    for (let j=bottom; j<bottom+span; j++) {
      if (j<this.bottom || j>=this.bottom+span) {
        for (let i=left; i<left+span; i++) this.write(i,j);
      } else {
        for (let i=left; i<Math.min(left+span,this.left); i++) this.write(i,j);
        for (let i=Math.max(left,this.left+span); i<left+span; i++) this.write(i,j);
      }
    }
    this.left = left;
    this.bottom = bottom;
    this.texture.needsUpdate = true;
  }

  sample(x:number,z:number,out:T.Vector4){
    if(x>=this.left && x<this.left+span-1 && z>=this.bottom && z<this.bottom+span-1)
      return sampleTexel(this.data,span,x,z,out);
    const ix=Math.floor(x),iz=Math.floor(z);
    for(let dz=0;dz<2;dz++)for(let dx=0;dx<2;dx++)this.write(ix+dx,iz+dz,this.nearby,4*(dx+2*dz));
    return sampleTexel(this.nearby,2,x-ix,z-iz,out);
  }

  tuftDensity(x: number, z: number) {
    const ix = Math.floor(x), iz = Math.floor(z);
    const sample = (ox: number, oz: number) => {
      const i = (((iz+oz)&mask)*span + ((ix+ox)&mask))*4;
      return this.data[i]/255 - .24*Math.max(0,this.data[i+1]/255-.46);
    };
    const u=x-ix, v=z-iz;
    const turf = lerp(lerp(sample(0,0),sample(1,0),u),lerp(sample(0,1),sample(1,1),u),v);
    return .035 + .965*T.MathUtils.smoothstep(turf,.41,.60);
  }
}

const texels = 256;
export const bedPeriod = 3.9, shalePeriod = 6.3; // metres across one detail tile
const patchSize = 128, patchPeriod = 17;
export const heightRange = .16, slopeRange = 2;
const index = (x: number,y: number) => 4*((y & (texels-1))*texels + (x & (texels-1)));

// Water settles between clods. These parameters are shared by the offline
// material/horizon bake and the live parallax and normal calculations.
export const mudLevel = .25, mudFill = .78;
function tile(pixels: Uint8Array, size=texels, format:T.PixelFormat=T.RGBAFormat) {
  const texture = new T.DataTexture(pixels,size,size,format);
  texture.wrapS = texture.wrapT = T.RepeatWrapping;
  texture.magFilter = T.LinearFilter;
  texture.minFilter = T.LinearMipmapLinearFilter;
  texture.generateMipmaps = true;
  texture.needsUpdate = true;
  return texture;
}

export function makeDetail() {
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
  return {bed:tile(bed),slopes:tile(slopes),shale:tile(shale),patches:tile(patches,patchSize)};
}

// Shared thresholds for the visible cover and the material under a boot.
const gravelEdges=[.49,.68] as const, turfEdges=[.41,.57] as const, shaleEdges=[.37,.72] as const;
const stoneHeight=[.002,.013] as const;
const soleSamples=[[0,0],[-.067,0],[.067,0],[0,-.085],[0,.085]] as const;

// Calibrate against the clumps in the reference: cool fescue, deep meadow
// green and yellow-green blades; worn ground keeps ochre tips and pale thatch.
// The colors below are linear reflectances, before sky and sun illumination.
export const grassPigmentShader = /* glsl */`
vec3 grassPigment(vec2 stand, float blade) {
  vec3 fescue=vec3(.075,.126,.058), meadow=vec3(.043,.111,.023), olive=vec3(.142,.157,.050);
  vec3 living=mix(fescue,meadow,smoothstep(.13,.38,stand.y));
  living=mix(living,olive,smoothstep(.39,.66,stand.y));
  vec3 thatch=mix(vec3(.150,.091,.046),vec3(.275,.207,.122),blade);
  float vigor=stand.x+.19*(blade-.5);
  vec3 faded=mix(thatch,vec3(.155,.146,.060),smoothstep(.24,.49,vigor));
  return mix(faded,living,smoothstep(.38,.59,vigor))*mix(.73,1.13,blade);
}
`;

// Use the same packed map and calibration for the ground, standing tufts
// and surface sampling. The world field shifts the local pattern as it repeats.
const patchWarp = [.37,-.28,.12,.19] as const;
const vigorGain = [1.65,.56,.52,.20] as const;
const familyGain = 1.9;
const turfBoost = .22;
const patchGLSL = /* glsl */`
uniform sampler2D groundPatches;
vec3 patchMix(vec2 pos,vec4 field) {
  vec2 uv=pos/${patchPeriod}. + field.b*vec2(${patchWarp[0]},${patchWarp[1]}) + field.a*vec2(${patchWarp[2]},${patchWarp[3]});
  vec3 clump=texture2D(groundPatches,uv).rgb;
  float vigor=.53+dot(vec4(clump.r-.5,field.b-.5,field.r-.43,field.a-.5),vec4(${vigorGain.join(",")}));
  return clamp(vec3(vigor,.5+${familyGain}*(clump.g-.5),clump.b),0.,1.);
}
`;

const reliefShader = /* glsl */`
${grassPigmentShader}
${patchGLSL}
${rewardLampShader}
${daylightShader}
${shadowReceiver}
${fairyLightShader}
varying vec3 terrainWorld;
uniform vec3 fairyPosition,amberPosition;
uniform vec4 vigilHalo,vigilBend;
uniform sampler2D groundCover,groundBed,groundSlopes,groundShale;
uniform sampler2D soilHorizon,turfHorizon,shaleHorizon,mudHorizon,mudMaterial;
const mat2 shaleTurn=mat2(.8,.6,-.6,.8);
const float bedPeriod=${bedPeriod}, shalePeriod=${shalePeriod}, heightRange=${heightRange};

struct GroundUV {
  vec2 bed, shale, bedDx, bedDy, shaleDx, shaleDy;
};
vec2 shaleOffset(vec2 offset) { return shaleTurn*offset/shalePeriod; }
vec4 bedAt(GroundUV uv,vec2 offset) {
  return textureGrad(groundBed,uv.bed+offset/bedPeriod,uv.bedDx,uv.bedDy);
}
vec4 shaleAt(GroundUV uv,vec2 offset) {
  return textureGrad(groundShale,uv.shale+shaleOffset(offset),uv.shaleDx,uv.shaleDy);
}
float reliefHeight(vec4 bed,vec4 shale,float turf,float stones,float damp) {
  float wetBed=bed.b+damp*${mudFill}*max(0.,${mudLevel}-bed.b);
  return (mix(wetBed,bed.a,turf)+shale.g*stones)*heightRange;
}
float heightAt(GroundUV uv,vec2 offset,float turf,float stones,float damp) {
  return reliefHeight(bedAt(uv,offset),shaleAt(uv,offset),turf,stones,damp);
}

// March from above the tallest chips down to the walking plane. Interpolate
// the crossing between layers so orbiting the camera doesn't reveal steps.
vec2 parallax(GroundUV uv,vec2 ray,float turf,float stones,float damp) {
  float top=.086+.074*stones, stepHeight=top*.25, previousGap=stepHeight;
  for(int i=1;i<=4;i++) {
    float level=top-float(i)*stepHeight;
    float gap=level-heightAt(uv,ray*level,turf,stones,damp);
    if(gap<=0.) return ray*(level+stepHeight*(-gap)/max(.0001,previousGap-gap));
    previousGap=gap;
  }
  return vec2(0.);
}

${horizonShader}
#ifdef BOOT_IMPRINT
varying vec2 imprintUV,skidCaps;
varying float imprintStrength,markSize;
// The toe and outside edge carry weight through the stride. The inside arch
// barely meets the soil, and a separate block heel cuts in at the back.
vec2 soleProfile(vec2 p,float grain,float looseSoil) {
  float arch=exp(-15.*(p.y+.18)*(p.y+.18));
  float center=.19*arch-.10*smoothstep(.25,.83,p.y);
  vec2 fore=vec2((p.x-center)/(.76-.26*arch),(p.y-.17)/.70);
  float toe=length(fore)-1.;
  vec2 h=abs(p-vec2(.035,-.59))-vec2(.31,.105);
  float heel=(length(max(h,0.))+min(max(h.x,h.y),0.)-.216)/.44;
  float edge=min(toe,heel)+.19*(grain-.5);
  const float bevel=.29;
  float contact=1.-smoothstep(-bevel*1.4,bevel,edge);
  float heelBreast=1.-smoothstep(.024,.105,abs(p.y+.27));
  float flex=p.y-.29+.10*p.x+.12*p.x*p.x;
  float crease=1.-smoothstep(.018,.085,abs(flex));
  float pressure=contact*(1.-.72*arch*(1.-smoothstep(-.08,.53,p.x)))
                  *(1.-.48*heelBreast)*(1.-.14*crease);
  // Push up clods ahead of the toe and beside the heel. The rim thins out
  // along the instep where little weight was applied.
  float rim=(1.-smoothstep(.01,.17+bevel+.10*looseSoil,abs(edge-.10-.055*looseSoil)))
             *(.40+.34*smoothstep(-.25,.75,p.y)+.28*grain)*(1.-.66*heelBreast);
  return vec2(pressure,rim);
}
// The tip presses a circular bowl into the bed. Grain breaks up the rim.
vec2 divotProfile(vec2 p,float grain) {
  float r=length(p)+.15*(grain-.5);
  float bowl=.78*(1.-smoothstep(.30,.95,r))+.22*(1.-smoothstep(.04,.31,r));
  float lip=(1.-smoothstep(.025,.27,abs(r-.96)))*(.54+.61*grain);
  return vec2(bowl,lip);
}
// A moving sole scours parallel flutes and rolls up earth along either side.
vec2 skidProfile(vec2 p,float grain,float halfLength){
  float across=p.x+.12*(grain-.5);
  vec2 taper=skidCaps*max(vec2(0.),1.-vec2(p.y,1.-p.y)*2.*halfLength/.11);
  float end=max(taper.x,taper.y);
  float r=length(vec2(across,end));
  float grooves=.82+.18*cos(17.*across+1.8*grain);
  float bed=(1.-smoothstep(.62,1.,r))*grooves;
  float rim=(1.-smoothstep(.015,.27,abs(abs(across)-.94)))*(1.-smoothstep(.2,1.,end));
  return vec2(bed,rim*(.44+.66*grain));
}
vec2 reliefGradient(float height,vec2 pos) {
  vec2 dx=dFdx(pos), dy=dFdy(pos);
  float det=dx.x*dy.y-dx.y*dy.x;
  vec2 rise=vec2(dFdx(height),dFdy(height));
  if(abs(det)<1e-11) return vec2(0.);
  return clamp(vec2(dy.y*rise.x-dx.y*rise.y,dx.x*rise.y-dy.x*rise.x)/det,-1.6,1.6);
}
#endif
vec3 groundColor() {
  vec2 pos=terrainWorld.xz;
  vec4 field=texture2D(groundCover,(pos+.5)/${span}.);
  GroundUV uv;
  uv.bed=pos/bedPeriod+field.b*vec2(.19,-.13);
  uv.shale=shaleOffset(pos)+field.bb*.17;
  uv.bedDx=dFdx(uv.bed); uv.bedDy=dFdy(uv.bed);
  uv.shaleDx=dFdx(uv.shale); uv.shaleDy=dFdy(uv.shale);
  float grain=bedAt(uv,vec2(0.)).r;
  vec3 stand=patchMix(pos,field);
  float deposit=smoothstep(${gravelEdges.join(",")},field.g+(grain-.5)*.18);
  float gravel=deposit*stand.z;
  float turf=smoothstep(${turfEdges.join(",")},field.r-deposit*.13+(grain-.5)*.24+${turfBoost}*(stand.x-.5));
  float stones=smoothstep(${shaleEdges.join(",")},field.g+(grain-.5)*.16)*(1.-.89*turf)*stand.z;
  float damp=smoothstep(.45,.68,field.a + .13*(.5-grain))*(1.-.72*gravel);
  vec3 view=cameraPosition-terrainWorld;
  float footprint=max(length(dFdx(pos)),length(dFdy(pos)));
  float resolved=1.-smoothstep(.045,.14,footprint);
  vec2 ray=view.xz/max(.01,max(view.y,.48*length(view.xz))) * resolved;
  vec2 offset=vec2(0.);
  if(resolved>.015) offset=parallax(uv,ray,turf,stones,damp);

  vec4 shale=shaleAt(uv,offset);
  float rock=smoothstep(${stoneHeight.join(",")},shale.g*heightRange*stones)*stones;
#ifdef BOOT_IMPRINT
  float looseSoil=(1.-damp)*(1.-turf)*(1.-gravel);
  vec2 mark=markSize>0. ? divotProfile(imprintUV,grain) : markSize<0.
    ? skidProfile(imprintUV,grain,-markSize) : soleProfile(imprintUV,grain,looseSoil);
  float yielding=(1.-rock)*(1.-.78*gravel);
  // Surface scuffs remain legible on shale, where the stone yields very little.
  float scuff=markSize!=0. ? mark.x*imprintStrength : 0.;
  float load=imprintStrength*yielding;
  float press=mark.x*load, ridge=mark.y*load;
  float soilDepth=mix(.070,.074,damp);
  float cutDepth=mix(soilDepth,.042,turf), lipHeight=mix(.013,.003,turf)+.012*looseSoil;
  if(markSize>0.){
    cutDepth=markSize*mix(.68,.52,turf);
    lipHeight=markSize*(.115+.10*looseSoil);
  }else if(markSize<0.){
    cutDepth=mix(.092,.05,turf);
    lipHeight=.033+.022*looseSoil;
  }
  float depression=ridge*lipHeight-press*cutDepth;
  // The rim screens some sky from the floor. Its apparent height is the
  // depth divided by the approximate distance to undisturbed ground.
  float rimSlope=max(0.,-depression)/max(.072,.72*markSize);
  vec2 bootSlope=reliefGradient(depression,pos);
  if(max(mark.x,mark.y)<.002)discard;
  // Move the actual grains/blades down the camera ray; the chips stay in place.
  offset+=ray*depression;
#endif
  vec4 bed=bedAt(uv,offset);
  vec4 grad=textureGrad(groundSlopes,uv.bed+offset/bedPeriod,uv.bedDx,uv.bedDy);
  vec2 bedUV=uv.bed+offset/bedPeriod;
  vec2 mud=textureGrad(mudMaterial,bedUV,uv.bedDx,uv.bedDy).rg;
  vec2 soilSlope=(grad.rg-.5)*(1.-damp*${mudFill}*(1.-smoothstep(${mudLevel}-.02,${mudLevel}+.02,bed.b)));
  vec2 slope=mix(soilSlope,grad.ba-.5,turf);
  slope+=transpose(shaleTurn)*(shale.ba-.5)*stones;
  slope *= ${(2*slopeRange).toFixed(1)};
#ifdef BOOT_IMPRINT
  // Compacted grains and bent grass blades present a smoother surface.
  slope=slope*(1.-press*mix(.42,.78,turf))+bootSlope;
#endif
  vec3 normal=normalize(vec3(-slope.x,1.,-slope.y));
  vec3 soil=mix(vec3(.021,.009,.005),vec3(.13,.068,.037),bed.r*bed.r*1.65);
  soil*=mix(vec3(1.),mud.r*vec3(.97,.91,.87),damp);
  // bed.g carries the variation painted by each procedural blade stroke.
  float bladeTone=clamp(1.27*bed.g+.32*(bed.a-bed.b),0.,1.);
  vec3 grass=grassPigment(stand.xy,bladeTone);
#ifdef BOOT_IMPRINT
  grass*=1.+press*.19;
  // Loose, dry grains scatter light on the raised lip. The recessed soil
  // retains its own color and grain as the light moves across the trail.
  soil*=1.+ridge*(.19+looseSoil*(.34+.55*bed.r))-press*(.025+.045*damp);
  if(markSize!=0.)soil*=1.+.28*ridge-.28*press;
#endif
  vec3 gravelBed=vec3(.059,.051,.040)*(.47+bed.r);
  // The blade channel is zero on bare soil, including gaps inside a grass patch.
  float leafy=smoothstep(.37,.66,stand.x);
  float bladeCover=turf*mix(min(1.,bed.g*1.12),smoothstep(.015,.38,bed.g),leafy);
#ifdef BOOT_IMPRINT
  // Parting the thatch exposes small gaps of soil between compressed blades.
  bladeCover*=1.-clamp(press*(markSize!=0. ? .87 : .12+.24*(1.-bladeTone)),0.,1.);
#endif
  // Pebbles sit in the earth. Fine gravel stains it between the chips.
  vec3 color=mix(mix(soil,gravelBed,gravel*(.32+.50*bed.r)),grass,bladeCover);
  color=mix(color,mix(vec3(.048,.040,.032),vec3(.20,.18,.15),shale.r),rock);

#ifdef BOOT_IMPRINT
  color+=vec3(.054,.042,.029)*scuff*(rock+.42*gravel*(1.-rock));
#endif
  vec3 sun=daylight.direction;
  float openSky=1., localSun=1.;
  if(daylight.surfaceBake>.5) {
    vec4 soilSky=mix(textureGrad(soilHorizon,bedUV,uv.bedDx,uv.bedDy),
                     textureGrad(mudHorizon,bedUV,uv.bedDx,uv.bedDy),damp);
    vec4 horizon=mix(soilSky,
                     textureGrad(turfHorizon,bedUV,uv.bedDx,uv.bedDy),turf);
    vec4 chips=textureGrad(shaleHorizon,uv.shale+shaleOffset(offset),uv.shaleDx,uv.shaleDy)*stones;
    float bedAngle=dot(horizon,horizonWeights(sun.xz));
    float chipAngle=dot(chips,horizonWeights(shaleTurn*sun.xz));
    float obstruction=max(bedAngle,chipAngle);
    float elevation=asin(clamp(sun.y,0.,1.))*.63662;
    float softness=.035+.10*daylight.diffusion;
    localSun=mix(.20,1.,smoothstep(-softness,softness,elevation-obstruction));
    // Preserve integrated crevice shade once individual blades become subpixel.
    openSky=1.-min(.49,.36*dot(horizon,vec4(1.))+.29*dot(chips,vec4(1.)));
  }
#ifdef BOOT_IMPRINT
  openSky/=1.+rimSlope*rimSlope;
  float sunSlope=sun.y/max(.1,length(sun.xz));
  localSun*=1.-.52*smoothstep(sunSlope,sunSlope+.40,rimSlope);
#endif
  float sunVisibility=localSun*projectedKeyVisibility();
  float ndl=dot(normal,sun);
  float direct=skyDiffuse(ndl)*sunVisibility;
  vec3 light=(daylight.ambient*openSky+daylight.direct*direct)*(.81+.36*field.b)
    +fairyIrradiance(fairyPosition-terrainWorld,normal);
  if(amberPosition.y>-900.)light+=amberIrradiance(amberPosition-terrainWorld,normal);
  // Light slanting out from the fairy picks out the relief it lands on.
  if(vigilHalo.z>0.){
    vec2 from=terrainWorld.xz-vigilHalo.xy;
    vec3 ray=normalize(vec3(-from.x,1.05,-from.y));
    light+=haloIrradiance(vigilHalo,vigilBend,from,terrainWorld.y)*(.30+1.05*max(0.,dot(normal,ray)));
  }
  if(lampSource.w>0.){
    vec4 lamp=lampAt(terrainWorld);
    light+=lampColor*lamp.w*max(0.,dot(normal,lamp.xyz))*.31831;
  }
  vec3 halfLight=normalize(sun+normalize(view));
  float glint=pow(max(0.,dot(normal,halfLight)),24.)*rock*.065*direct;
  // A thin film in the low spots reflects the moving sky. Raised grit
  // interrupts the sheen even inside a dark patch.
  float film=damp*mud.g*(1.-bladeCover)*(1.-rock);
#ifdef BOOT_IMPRINT
  film+=damp*press*(1.-bladeCover)*(1.-film)*.38;
#endif
  vec3 eye=normalize(view);
  float grazing=1.-max(0.,dot(normal,eye));
  vec3 reflected=reflect(-eye,normal);
  vec3 sky=mix(horizonLight(reflected),daylight.zenith,smoothstep(0.,.8,reflected.y));
  float fresnel=.012+.18*pow(grazing,5.);
  float highlight=pow(max(0.,dot(normal,halfLight)),mix(26.,63.,mud.g));
  float backlit=daylight.twilight*bladeCover*bladeTone*sunVisibility*(.08+.18*max(0.,ndl));
  return grass*daylight.direct*backlit+color*light+daylight.direct*(glint*daylight.surfaceBake)
    + film*(sky*(fresnel*openSky)+daylight.direct*(.11*highlight*direct));
}
`;

export function groundSurface(seed: number, fairyPosition=new T.Vector3(0,-1000,0), hatch=new T.Vector4(0,0,0,0)) {
  const cover = new GroundCover(seed), detail = makeDetail();
  const horizons=["soil","turf","shale","mud"].map(name=>tile(bakedBytes(name,4*horizonSize*horizonSize),horizonSize));
  const mudMaterial=tile(bakedBytes("mud-material",2*horizonSize*horizonSize),horizonSize,T.RGFormat);
  const lampUniforms=rewardLampUniforms();
  const material = new T.MeshBasicMaterial();
  material.customProgramCacheKey = () => "ground-relief-v7";
  material.onBeforeCompile = shader => {
    Object.assign(shader.uniforms,lampUniforms,{daylight:dayNight.uniform,
      liftOpening:{value:hatch},fairyPosition:{value:fairyPosition},amberPosition:{value:fairyLight.value.amber},
      vigilHalo:{value:fairyLight.value.halo},vigilBend:{value:fairyLight.value.bend},groundCover:{value:cover.texture},groundPatches:{value:detail.patches},groundBed:{value:detail.bed},
      soilHorizon:{value:horizons[0]},turfHorizon:{value:horizons[1]},shaleHorizon:{value:horizons[2]},
      mudHorizon:{value:horizons[3]},mudMaterial:{value:mudMaterial},
      groundSlopes:{value:detail.slopes},groundShale:{value:detail.shale},
    });
    shader.vertexShader = 'varying vec3 terrainWorld;\n' + shader.vertexShader.replace(
      '#include <worldpos_vertex>', `#include <worldpos_vertex>
      vec4 groundPoint=vec4(transformed,1.);
      #ifdef USE_INSTANCING
        groundPoint=instanceMatrix*groundPoint;
      #endif
      terrainWorld=(modelMatrix*groundPoint).xyz;`);
    shader.fragmentShader = 'uniform vec4 liftOpening;\n' + reliefShader + shader.fragmentShader.replace('void main() {',
      'void main() { if(liftOpening.w>0. && distance(terrainWorld.xz,liftOpening.xy)<liftOpening.z) discard;').replace(
      '#include <color_fragment>', '#include <color_fragment>\n diffuseColor.rgb *= groundColor();');
  };
  material.addEventListener("dispose",()=>{
    horizons.forEach(texture=>texture.dispose());
    mudMaterial.dispose(); detail.bed.dispose(); detail.slopes.dispose(); detail.shale.dispose(); cover.texture.dispose();
  });
  const field=new T.Vector4(),bed=new T.Vector3(),shale=new T.Vector3();
  const bedBytes=detail.bed.image.data as Uint8Array,shaleBytes=detail.shale.image.data as Uint8Array;
  const patchBytes=detail.patches.image.data as Uint8Array, stand=new T.Vector3();
  function samplePatches(x:number,z:number,field:T.Vector4,out:T.Vector3){
    const u=x/patchPeriod+field.z*patchWarp[0]+field.w*patchWarp[2];
    const v=z/patchPeriod+field.z*patchWarp[1]+field.w*patchWarp[3];
    sampleTexel(patchBytes,patchSize,u*patchSize-.5,v*patchSize-.5,out);
    return out.set(
      .53+vigorGain[0]*(out.x-.5)+vigorGain[1]*(field.z-.5)+vigorGain[2]*(field.x-.43)+vigorGain[3]*(field.w-.5),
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
      const turf=T.MathUtils.smoothstep(field.x-.13*deposit+.24*grain+turfBoost*(stand.x-.5),...turfEdges);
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
  return { material, cover, samplePatches, sampleSurface, lampUniforms };
}
