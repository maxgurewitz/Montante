// Use the game's own sky angles and lighting stops. Nothing here runs in play.
import { readFile, writeFile } from "node:fs/promises";
import { gzipSync, gunzipSync } from "node:zlib";
import { createServer } from "vite";
import { MathUtils } from "three";

const source=await readFile(new URL("./cloud-noise.bin",import.meta.url));
const path=new URL("../src/atmosphere.bin",import.meta.url);
const server=await createServer({server:{middlewareMode:true,hmr:false,ws:false,watch:null},appType:"custom"});
const [{atmosphereCycle,cloudSize:size,cloudSpan:span,fighterGrid,minuteStride},{DayNightCycle}]=await Promise.all([
  server.ssrLoadModule("/src/atmosphereCycle.ts"),server.ssrLoadModule("/src/dayNight.ts"),
]).finally(()=>server.close());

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
// Smaller, broken clouds cross the playable area more often under high sun.
// Use a percentile of the actual field so e.g. 28% cover doesn't collapse
// into a few isolated dark pixels when the noise has a narrow distribution.
const cumulus=(x,y)=>.34*density(x,y)+.52*noise(x/18+.67,y/18+.26,0)+.14*noise(x/10+.4,y/10+.77,1);
const highSun=coords.flatMap(y=>coords.map(x=>tile(cumulus,x,y)));
const ranked=highSun.slice().sort((a,b)=>a-b);
const [angles,rows,depth]=fighterGrid;
const bytes=Buffer.alloc(size*size*2*atmosphereCycle.length+angles*rows*depth*4+1440*minuteStride*4);
// Six significant bits compress well and still upload directly as linear RG8.
const quantize=value=>Math.round(Math.round(63*value)*255/63);
let k=0;
for(const stop of atmosphereCycle){
  const {x:dx,y:dy}=stop.direction;
  const midday=smoothstep(stop.minute,384,480)*(1-smoothstep(stop.minute,900,1059));
  const threshold=ranked[Math.round((ranked.length-1)*(1-stop.cover*.01))];
  function opening(x,y){
    const u=(x*dx+y*dy)*.004+.42,v=(y*dx-x*dy)*.139+.35;
    const slit=.34*noise(u,v,0)+.46*noise(u,v,1)+.20*noise(u,v,2);
    const wisp=smoothstep(slit,.38,.68);
    return .04+1.55*wisp*wisp*(.38+noise(x/48+.38,y/48+.57,1));
  }
  let i=0;
  for(const y of coords)for(const x of coords){
    const broad=smoothstep(bank[i]+(stop.cover*.01-.5)*1.38,.36,.66);
    const broken=smoothstep(highSun[i++],threshold-.095,threshold+.095);
    const cover=lerp(broad,broken,midday);
    // Red attenuates the direct source. Green carries the remaining light
    // through sun-aligned gaps, including the dust lit through those openings.
    bytes[k++]=quantize(cover*stop.shade);
    bytes[k++]=stop.dust || stop.shafts ? quantize((1-cover)*tile(opening,x,y)/2.2) : 0;
  }
}
// The same table works through every pose. RG gives the wrapped direct and
// hemispheric diffuse factors. BA prefilter the sun and silver sky highlights
// on the sword and armor over all roughnesses, including the narrow glints.
for(let z=0;z<depth;z++)for(let y=0;y<rows;y++)for(let x=0;x<angles;x++){
  const diffusion=.5*z/(depth-1), wrap=.54*diffusion;
  const cosine=x/(angles-1), roughness=y/(rows-1);
  const spread=.14*(roughness+diffusion);
  const exponent=lerp(54,12,roughness+.17*diffusion*(1-roughness));
  const sun=1.65*smoothstep(cosine,.86-spread,.99)*(1-.38*roughness)+2.65*cosine**exponent;
  bytes[k++]=Math.round(255*Math.max(0,(2*cosine-1+wrap)/(1+wrap)));
  bytes[k++]=Math.round(255*smoothstep(2*roughness-1,-.8,.9));
  bytes[k++]=Math.round(255*sun/4.3);
  bytes[k++]=Math.round(255*smoothstep(cosine,.79-.20*roughness,.975));
}

// Render the moving silhouette live. Bake its projection, bilinear filter
// radius and opacity, plus the sky colors and lookup depth at each clock tick.
const clock=new DayNightCycle();
for(let minute=0;minute<1440;minute++){
  clock.setHour(minute/60);
  const {diffusion:d,direct,ambient}=clock.uniform.value;
  const profile=[clock.shadowSlope.x,clock.shadowSlope.y,
    (.55+3.15*d)*Math.SQRT1_2/1024,.98-.30*d,.94-.32*d,
    (.5+2*d*(depth-1))/depth,...direct.toArray(),...ambient.toArray()];
  if(profile.length!==minuteStride)throw new Error("Unexpected lighting profile size");
  for(const value of profile)k=bytes.writeFloatLE(value,k);
}
if(k!==bytes.length)throw new Error("Unexpected atmosphere bake size");
if(process.argv.includes("--check")){
  if(!bytes.equals(gunzipSync(await readFile(path))))
    throw new Error("Cloud lighting is stale. Run pnpm bake:atmosphere.");
}else{
  await writeFile(path,gzipSync(bytes,{level:9}));
}
console.log(atmosphereCycle.length,"cloud maps, fighter response and 1440 shadow profiles");
