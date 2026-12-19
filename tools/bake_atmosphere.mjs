// Use the game's own sky angles and lighting stops. Nothing here runs in play.
import { readFile, writeFile } from "node:fs/promises";
import { gzipSync, gunzipSync } from "node:zlib";
import { createServer } from "vite";
import { MathUtils } from "three";

const source=await readFile(new URL("./cloud-noise.bin",import.meta.url));
const path=new URL("../src/atmosphere.bin",import.meta.url);
const server=await createServer({server:{middlewareMode:true,hmr:false,ws:false,watch:null},appType:"custom"});
const {atmosphereCycle,cloudSize:size,cloudSpan:span}=await server.ssrLoadModule("/src/atmosphereCycle.ts")
  .finally(()=>server.close());

const {lerp,smoothstep}=MathUtils;
function noise(u,v,channel){
  const x=u*128-.5,y=(1-v)*128-.5;
  const i=Math.floor(x),j=Math.floor(y);
  function sample(a,b){return source[((b&127)*128+(a&127))*3+channel]/255;}
  return lerp(lerp(sample(i,j),sample(i+1,j),x-i),
              lerp(sample(i,j+1),sample(i+1,j+1),x-i),y-j);
}

// Crossfade only near tile boundaries so the diagonal openings wrap at any
// sun angle. The central region keeps the original study's pattern.
function tile(fn,x,y){
  const tx=.5*smoothstep(Math.abs(x),span/3,span/2);
  const ty=.5*smoothstep(Math.abs(y),span/3,span/2);
  const row=z=>tx ? lerp(fn(x,z),fn(x-Math.sign(x)*span,z),tx) : fn(x,z);
  return ty ? lerp(row(y),row(y-Math.sign(y)*span),ty) : row(y);
}

const density=(x,y)=>.76*noise(x/48+.38,y/48+.57,0)+.24*noise(x/32+.12,y/32+.28,1);
const coords=Array.from({length:size},(_,i)=>((i+.5)/size-.5)*span);
const bank=coords.flatMap(y=>coords.map(x=>tile(density,x,y)));
const bytes=Buffer.alloc(size*size*2*atmosphereCycle.length);
// Six significant bits compress well and still upload directly as linear RG8.
const quantize=value=>Math.round(Math.round(63*value)*255/63);
let k=0;
for(const stop of atmosphereCycle){
  const {x:dx,y:dy}=stop.direction;
  function opening(x,y){
    const u=(x*dx+y*dy)*.004+.42,v=(y*dx-x*dy)*.139+.35;
    const slit=.34*noise(u,v,0)+.46*noise(u,v,1)+.20*noise(u,v,2);
    const wisp=smoothstep(slit,.38,.68);
    return .04+1.55*wisp*wisp*(.38+noise(x/48+.38,y/48+.57,1));
  }
  let i=0;
  for(const y of coords)for(const x of coords){
    const cover=smoothstep(bank[i++]+(stop.cover*.01-.5)*1.38,.36,.66);
    // Red attenuates the direct source. Green carries the remaining light
    // through sun-aligned gaps, including the dust lit through those openings.
    bytes[k++]=quantize(cover*stop.shade);
    bytes[k++]=stop.dust || stop.shafts ? quantize((1-cover)*tile(opening,x,y)/2.2) : 0;
  }
}
if(process.argv.includes("--check")){
  if(!bytes.equals(gunzipSync(await readFile(path))))
    throw new Error("Cloud lighting is stale. Run pnpm bake:atmosphere.");
}else{
  await writeFile(path,gzipSync(bytes,{level:9}));
}
console.log(atmosphereCycle.length,"cloud lighting maps,",size,"x",size);
