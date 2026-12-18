// R = signed shoreline distance, G = absorption through the shallows.
// BA form a separate, seamless wind-normal tile at the full atlas resolution.
import { readFile, writeFile } from "node:fs/promises";

import { bakeBed, bakeSpray } from "./pond_bed.mjs";

const size=256, tile=size/2, tau=Math.PI*2;
const bytes=Buffer.alloc(size*size*4+tile*tile*4), height=new Float32Array(size*size);
let seed=95172;
const rand=()=> (seed=Math.imul(1664525,seed)+1013904223>>>0)/4294967296;
const waves=Array.from({length:54},(_,i)=>{
  const k=3*Math.pow(22,i/54), theta=(rand()-.5)*(i%5===0 ? 4.8 : 1.26)-.39;
  return [Math.round(k*Math.cos(theta)),Math.round(k*Math.sin(theta)),rand()*tau,1/k];
});
const pack=n=>Math.max(0,Math.min(255,Math.round(n*255)));
const banks=[
  [[-.19,.06,.55,.65],[.34,-.2,.40,.46],[.36,.27,.19,.19]],
  [[-.33,-.24,.39,.43],[.12,.08,.51,.52],[.53,.33,.23,.3],[-.25,.52,.28,.19]],
  [[-.11,-.26,.61,.42],[-.29,.12,.41,.52],[.34,.44,.34,.28]],
  [[.34,.05,.37,.64],[-.21,-.04,.41,.4],[-.56,-.36,.17,.32],[.04,.33,.28,.39]],
];
for(let j=0;j<size;j++)for(let i=0;i<size;i++){
  const x=2*((i%tile+.5)/tile)-1, z=2*((j%tile+.5)/tile)-1;
  const region=(i>=tile?1:0)+(j>=tile?2:0);
  const p=x+.07*Math.sin(6*z+region)+.024*Math.cos(17*z+6*x)+.013*Math.sin(47*z-28*x);
  const q=z+.058*Math.cos(9*x-region)+.031*Math.sin(19*x-9*z)+.012*Math.cos(39*x+47*z);
  // Smooth unions yield inlets, necks and shelves without circular outlines.
  let d=-2;
  for(const [cx,cz,rx,rz] of banks[region]){
    const b=(1-Math.hypot((p-cx)/rx,(q-cz)/rz))*Math.min(rx,rz);
    d=Math.max(d,b)+Math.max(0,.16-Math.abs(d-b))**2/.64;
  }
  const k=j*size+i;
  bytes[k*4]=pack(.5+d);
  const depth=Math.max(0,d)*(1+.18*Math.sin(11*p-9*q)+.12*Math.sin(18*q+4*p));
  bytes[k*4+1]=pack(1-Math.exp(-depth*6.7));
  for(const [u,v,phase,a] of waves) height[k]+=a*Math.sin(tau*(i*u+j*v)/size+phase);
}
const at=(x,z)=>height[(z&255)*size+(x&255)];
for(let j=0;j<size;j++)for(let i=0;i<size;i++){
  const k=4*(j*size+i);
  bytes[k+2]=pack(.5+.92*(at(i+1,j)-at(i-1,j)));
  bytes[k+3]=pack(.5+.92*(at(i,j+1)-at(i,j-1)));
}
// A seamless curl field for suspended pigment and small-scale turbulence.
// The other channels store irregular pebbles and the bands of focused light
// cast by shallow waves. Neither requires runtime noise or caustic tracing.
const eddies=Array.from({length:39},(_,i)=>{
  const k=1+Math.floor(2**(i/8)), theta=rand()*tau;
  return [Math.round(k*Math.cos(theta)),Math.round(k*Math.sin(theta)),rand()*tau,k];
});
const stones=Array.from({length:16*16},()=>[rand(),rand(),.05+.35*rand()**2,rand()]);
for(let j=0;j<tile;j++)for(let i=0;i<tile;i++){
  const x=i/tile,z=j/tile, k=size*size*4+4*(j*tile+i);
  let u=0,v=0, light=0;
  for(const [a,b,phase,f] of eddies){
    const w=Math.sin((a*x+b*z)*tau+phase);
    u+=w*b/f**1.53;v-=w*a/f**1.53;
    light+=w/Math.sqrt(f);
  }
  let grit=0;
  const px=x*16,pz=z*16;
  for(let y=Math.floor(pz)-1;y<=Math.floor(pz)+1;y++)
    for(let h=Math.floor(px)-1;h<=Math.floor(px)+1;h++){
      const [dx,dy,r,tint]=stones[(y&15)*16+(h&15)];
      const a=(px-h-dx)/r,b=(pz-y-dy)*1.3/r;
      const d=1-Math.hypot(a,b);
      if(d>0)grit=Math.max(grit,(.24+.5*tint+.21*b)*Math.min(1,7*d));
    }
  bytes[k]=pack(.5+.104*u);
  bytes[k+1]=pack(.5+.104*v);
  bytes[k+2]=pack(grit);
  bytes[k+3]=pack(Math.exp(-1.9*Math.abs(light)));
}
const atlas=Buffer.concat([bytes,bakeBed(384,rand),bakeSpray(rand)]);
const path=new URL("../src/pond-atlas.bin",import.meta.url);
if(process.argv.includes("--check")){
  if(!atlas.equals(await readFile(path)))throw new Error("Run pnpm bake:ponds to rebuild the pond atlas.");
}else await writeFile(path,atlas);
console.log("Pond atlas",atlas.length,"bytes");
