// Offline only. The same periodic height fields and seeded splats feed the game and the bake.
import { mkdir, readFile, writeFile } from "node:fs/promises";
import { Vector3 } from "three";
import { createServer } from "vite";

const output=new URL("../src/light-bakes/",import.meta.url);
const checking=process.argv.includes("--check");
if(!checking) await mkdir(output,{recursive:true});
async function save(name,values){
  const packed=Buffer.alloc(values.length/2);
  const nibble=x=>Math.round(15*Math.max(0,Math.min(1,x)));
  for(let i=0;i<packed.length;i++) packed[i]=16*nibble(values[i*2])+nibble(values[i*2+1]);
  const path=new URL(name+".bin",output);
  if(checking){
    if(!packed.equals(await readFile(path))) throw new Error(name+" is out of date. Run pnpm bake:lighting.");
  }else await writeFile(path,packed);
  console.log(name,packed.length,"bytes");
}

function groundHorizons(texture,channel,period,range,size,finer=1){
  const {width,data}=texture.image, stride=width/size, mask=width-1;
  const values=new Float32Array(size*size*4);
  const height=(x,y)=>data[4*((y&mask)*width+(x&mask))+channel]*range/255;
  const axes=[[1,0],[0,1],[-1,0],[0,-1]];
  for(let y=0;y<width;y++) for(let x=0;x<width;x++){
    const start=height(x,y);
    const cell=4*(Math.floor(y/stride)*size+Math.floor(x/stride));
    axes.forEach(([dx,dy],i)=>{
      let slope=0;
      for(let d=1;d<=32;d++) slope=Math.max(slope,(height(x+d*dx,y+d*dy)-start)*width/(period*d));
      // Store angle in quarter turns. Average the source texels before quantization.
      values[cell+i]+=finer*Math.atan(slope)*(2/Math.PI)/(stride*stride);
    });
  }
  return values;
}

// Bake wet diffuse reflectance and film coverage from the same clods used
// for relief. Average at source resolution before reducing to packed nibbles.
function wetSoil(bed,level,fill,size){
  const {width,data}=bed.image, stride=width/size;
  const heights=new Uint8Array(data.length), material=new Float32Array(size*size*2);
  for(let y=0;y<width;y++)for(let x=0;x<width;x++){
    const i=4*(y*width+x), h=data[i+2]/255, grain=data[i]/255;
    const retained=Math.min(1,Math.max(0,.5+8*(level-h)));
    const film=retained*retained*(3-2*retained);
    heights[i+2]=Math.round(255*(h+fill*Math.max(0,level-h)));
    const dst=2*(Math.floor(y/stride)*size+Math.floor(x/stride));
    material[dst]+=(.62-.35*film+.13*(grain-.5))/(stride*stride);
    material[dst+1]+=(.14+.79*film)/(stride*stride);
  }
  return {bed:{image:{width,data:heights}},material};
}

// For a full stand, integrate the projected area of the real leaves, stems
// and partially transparent plumes above each receiver. Average the random
// rotations here. The actual patch boundaries supply azimuth at runtime.
// Each plant is a list of faces, {area, heights}, in metres.
function canopyTransfer(plants, pitch, peak, size){
  const rotations=16, layers=new Float64Array(size);
  const values=new Float32Array(2*size*size);
  for(let x=0;x<size;x++){
    const up=Math.max(.08,x/(size-1)), side=Math.sqrt(1-up*up);
    layers.fill(0);
    for(const faces of plants)for(const {area,heights} of faces){
      let projected=0;
      for(let i=0;i<rotations;i++){
        const a=2*Math.PI*i/rotations;
        projected+=Math.abs(side*(area.x*Math.cos(a)+area.z*Math.sin(a))+up*area.y);
      }
      const depth=projected/(rotations*plants.length*heights.length*pitch*pitch*up);
      for(const h of heights)layers[Math.max(0,Math.floor(h/peak*(size-1)))]+=depth;
    }
    let depth=0;
    for(let y=size-1;y>=0;y--){
      depth+=layers[y];
      values[2*(y*size+x)]=Math.exp(-depth);
    }
  }
  // R is direct transmission. Uniform samples of elevation sine give G,
  // the fraction of the diffuse sky visible from this height.
  for(let y=0;y<size;y++){
    let sky=0;
    for(let x=0;x<size;x++)sky+=values[2*(y*size+x)]/size;
    for(let x=0;x<size;x++)values[2*(y*size+x)+1]=sky;
  }
  return values;
}

const face=(a,b,c,opacity=1)=>({area:b.clone().sub(a).cross(c.clone().sub(a)).multiplyScalar(.5*opacity),
  heights:[a,b,c].map(v=>(a.y+b.y+c.y+3*v.y)/6)});

function meadowPlants({geometry}, stalkHeight){
  const position=geometry.getAttribute("position"), uv=geometry.getAttribute("uv"), indices=geometry.index.array;
  return Array.from({length:12},(_,growth)=>{
    const scale=stalkHeight(1,.5,(growth+.5)/12), faces=[];
    const vertex=i=>{
      const v=new Vector3().fromBufferAttribute(position,i);
      v.x+=.24*v.y*v.y; // representative wind bend
      return v.multiplyScalar(scale);
    };
    for(let i=0;i<indices.length;i+=3)
      faces.push(face(vertex(indices[i]),vertex(indices[i+1]),vertex(indices[i+2]),uv.getX(indices[i])>=0 ? .43 : 1));
    return faces;
  });
}

function treeTransfer({geometry,leafStart}){
  const center=geometry.getAttribute("center"), radii=geometry.getAttribute("radii");
  const box={lo:[Infinity,Infinity,Infinity],hi:[-Infinity,-Infinity,-Infinity]};
  for(let i=0;i<center.count;i++) for(let k=0;k<3;k++){
    const v=center.array[3*i+k];
    box.lo[k]=Math.min(box.lo[k],v);box.hi[k]=Math.max(box.hi[k],v);
  }
  const cell=.24, size=box.hi.map((v,k)=>Math.ceil((v-box.lo[k])/cell)+3);
  const [nx,ny,nz]=size, grid=new Float32Array(nx*ny*nz);
  const index=(x,y,z)=>x+nx*(y+ny*z);
  const coord=(i,k)=>(center.array[3*i+k]-box.lo[k])/cell+1;
  // Deposit projected area into neighbouring cells. Leaf cards overlap but
  // transmit some light. Dense bark and branch clusters obstruct more.
  for(let i=0;i<center.count;i++){
    const p=[0,1,2].map(k=>coord(i,k)), b=p.map(Math.floor);
    const [r,s,t]=[radii.getX(i),radii.getY(i),radii.getZ(i)].sort((a,b)=>b-a);
    const area=Math.min(2.5,(r*s+s*t+r*t)/(cell*cell))*(i<leafStart?1.13:.72);
    for(let z=0;z<2;z++)for(let y=0;y<2;y++)for(let x=0;x<2;x++){
      grid[index(b[0]+x,b[1]+y,b[2]+z)]+=area*(1-Math.abs(p[0]-b[0]-x))*
        (1-Math.abs(p[1]-b[1]-y))*(1-Math.abs(p[2]-b[2]-z));
    }
  }
  const rays=Array.from({length:48},(_,i)=>{
    const y=1-2*(i+.5)/48, r=Math.sqrt(1-y*y), a=i*Math.PI*(3-Math.sqrt(5));
    return [r*Math.cos(a),y,r*Math.sin(a)];
  });
  const probes=new Map();
  function probe(x,y,z){
    const id=index(x,y,z);
    if(probes.has(id))return probes.get(id);
    const coeff=[0,0,0,0];
    for(const ray of rays){
      let depth=0;
      for(let d=1;d<Math.max(nx,ny,nz)*1.75 && depth<5;d++){
        const a=Math.round(x+d*ray[0]), b=Math.round(y+d*ray[1]), c=Math.round(z+d*ray[2]);
        if(a<0||a>=nx||b<0||b>=ny||c<0||c>=nz)break;
        depth+=grid[index(a,b,c)];
      }
      const visibility=Math.exp(-depth)/rays.length;
      for(let k=0;k<3;k++)coeff[k]+=3*ray[k]*visibility;
      coeff[3]+=visibility;
    }
    probes.set(id,coeff);
    return coeff;
  }
  const values=new Float32Array(center.count*4);
  for(let i=0;i<center.count;i++){
    const p=[0,1,2].map(k=>coord(i,k)), b=p.map(Math.floor);
    for(let z=0;z<2;z++)for(let y=0;y<2;y++)for(let x=0;x<2;x++){
      const w=(1-Math.abs(p[0]-b[0]-x))*(1-Math.abs(p[1]-b[1]-y))*(1-Math.abs(p[2]-b[2]-z));
      const coeff=probe(b[0]+x,b[1]+y,b[2]+z);
      for(let k=0;k<4;k++)values[4*i+k]+=w*coeff[k];
    }
    // Exact neutral is nibble 7. Encode signed first-order spherical coefficients.
    for(let k=0;k<3;k++)values[4*i+k]=(7+7*values[4*i+k])/15;
  }
  return values;
}

const server=await createServer({server:{middlewareMode:true,hmr:false,ws:false,watch:null},appType:"custom"});
try{
  const {makeDetail,bedPeriod,shalePeriod,heightRange,mudLevel,mudFill}=await server.ssrLoadModule("/src/groundSurface.ts");
  const {growTree}=await server.ssrLoadModule("/src/trees.ts");
  const {treeSeeds,horizonSize,canopySize}=await server.ssrLoadModule("/src/lightingBake.ts");
  const {stalkGeometry,stalkHeight}=await server.ssrLoadModule("/src/meadowRender.ts");
  const {meadowPitch}=await server.ssrLoadModule("/src/meadow.ts");
  const {lawnPlants,lawnPitch,lawnHeight}=await server.ssrLoadModule("/src/lawn.ts");
  const {bed,shale}=makeDetail();
  for(const [name,texture,channel,period] of [["soil",bed,2,bedPeriod],["turf",bed,3,bedPeriod],["shale",shale,1,shalePeriod]])
    await save(name,groundHorizons(texture,channel,period,heightRange,horizonSize));
  // The drifts of the snow, at its usual depth. They are so low that their
  // horizon is stored five times as high.
  const {driftBytes}=await server.ssrLoadModule("/src/snow.ts"), drifts=driftBytes(), coarse=new Float32Array(4*horizonSize**2);
  for(let z=0;z<512;z++)for(let x=0;x<512;x++)coarse[4*((z>>2)*horizonSize+(x>>2))]+=drifts[2*(z*512+x)]/16;
  await save("snow",groundHorizons({image:{width:horizonSize,data:coarse}},0,25.6,.09*.76,horizonSize,5));
  const mud=wetSoil(bed,mudLevel,mudFill,horizonSize);
  await save("mud",groundHorizons(mud.bed,2,bedPeriod,heightRange,horizonSize));
  await save("mud-material",mud.material);
  await save("meadow",canopyTransfer(meadowPlants(stalkGeometry(),stalkHeight),meadowPitch,stalkHeight(1,1,1),canopySize));
  await save("lawn",canopyTransfer(lawnPlants().map(blades=>blades.map(([a,b,c])=>face(a,b,c))),lawnPitch,lawnHeight,canopySize));
  for(const seed of treeSeeds) await save("oak-"+seed,treeTransfer(growTree(seed,new Vector3())));
}finally{await server.close();}
