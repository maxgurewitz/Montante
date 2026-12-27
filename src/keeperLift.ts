import * as T from "three";
import { enemyAtlas } from "./enemyAtlases";
import { liftLighting } from "./liftLighting";
import { liftRadius, liftRoof } from "./keeperVisit";
import { mergeGeometries } from "three/addons/utils/BufferGeometryUtils.js";

export { liftRadius, liftRoof };
const tau = Math.PI*2;
const shellRadius = 1.00;
const opening = .65;
const soilSegments = 96;
// Circumscribe the round opening so even the chords cover its edge at touchdown.
const soilRadius = liftRadius / Math.cos(Math.PI / soilSegments);

function cutEarth(map?:T.Texture){
  const positions:number[]=[],colors:number[]=[],uv:number[]=[],indices:number[]=[];
  for(let i=0;i<=soilSegments;i++){
    const a=tau*i/soilSegments, x=Math.cos(a), z=Math.sin(a);
    const fault=.5+.27*Math.sin(7*a+.6)+.15*Math.sin(17*a)+.08*Math.cos(31*a);
    const grain=.5+.5*Math.cos(23*a+.8*Math.sin(9*a));
    const depth=.145+.09*fault;
    // A dark root mat over a lighter fracture face and a ragged lower edge.
    const layers=[
      [soilRadius, 0, .61], [soilRadius-.011, -.033-.018*fault, .43],
      [soilRadius-.023, -.069-.020*grain, .84], [soilRadius-.043, -depth+.031, .65],
      [soilRadius-.077-.023*grain, -depth, .40],
    ];
    for(const [j,[r,y,light]] of layers.entries()){
      positions.push(x*r,y,z*r);
      const value=light*(.78+.32*grain);
      colors.push(value,.90*value,.78*value);
      uv.push(10*i/soilSegments,-y*1.35);
      if(i && j){
        const d=i*layers.length+j, c=d-1, b=d-layers.length, a=b-1;
        indices.push(a,c,b,b,c,d);
      }
    }
  }
  // Broken shale and ochre inclusions interrupt the fracture face. Embed
  // their edges in the wall so the thin chips read in profile as well.
  let seed=3017;
  const rand=()=>((seed=Math.imul(seed,1664525)+1013904223|0)>>>0)/4294967296;
  for(let i=0;i<74;i++){
    const a=(i+rand())*tau/74, along=.012+.036*rand(), thick=.004+.011*rand();
    const y=-.048-.088*rand(), r=soilRadius-.010+.15*y;
    const tilt=(rand()-.5)*.8, base=positions.length/3, shale=rand()>.4;
    const tone=.70+rand()*.66;
    for(const [u,v,out,shade] of [[-1,0,0,.64],[-.32,.88,0,.85],[.89,.40,0,.79],
      [1,-.15,0,.54],[-.20,-1,0,.48],[.12,.10,.015,1.18]]){
      const dx=along*u, h=y+v*thick+dx*tilt;
      positions.push((r+out)*Math.cos(a)-dx*Math.sin(a),h,(r+out)*Math.sin(a)+dx*Math.cos(a));
      colors.push(tone*shade*(shale?.94:1.12),tone*shade*(shale?1.08:.84),tone*shade*(shale?1.18:.64));
      uv.push(10*a/tau+dx*1.35,-h*1.35);
    }
    for(let j=0;j<5;j++)indices.push(base+j,base+(j+1)%5,base+5);
  }
  const geometry=new T.BufferGeometry();
  geometry.setAttribute("position",new T.Float32BufferAttribute(positions,3));
  geometry.setAttribute("color",new T.Float32BufferAttribute(colors,3));
  geometry.setAttribute("uv",new T.Float32BufferAttribute(uv,2));
  geometry.setIndex(indices);geometry.computeVertexNormals();
  return new T.Mesh(geometry,new T.MeshStandardMaterial({map:map ?? null,bumpMap:map ?? null,bumpScale:.012,vertexColors:true,roughness:1}));
}

// Sample the assembled panel in car-local coordinates so corrosion neither
// stretches over narrow trim nor slides over the steel as the elevator moves.
function weatherMetal(material:T.MeshStandardMaterial, doorOpen:T.IUniform<number>){
  material.onBeforeCompile=(shader)=>{
    shader.uniforms.forgePlate=enemyAtlas("./keeper-materials.webp");
    shader.uniforms.liftDoorOpen=doorOpen;
    shader.vertexShader="varying vec3 forgedAt;\n"+shader.vertexShader.replace("#include <begin_vertex>","#include <begin_vertex>\nforgedAt=position;");
    shader.fragmentShader=`
      ${liftLighting}
      uniform sampler2D forgePlate;
      varying vec3 forgedAt;
      float forgeHash(vec3 p){p=fract(p*.1031);p+=dot(p,p.yzx+33.33);return fract((p.x+p.y)*p.z);}
      float forgeNoise(vec3 p){
        vec3 i=floor(p),f=fract(p); f=f*f*(3.-2.*f);
        return mix(mix(mix(forgeHash(i),forgeHash(i+vec3(1,0,0)),f.x),mix(forgeHash(i+vec3(0,1,0)),forgeHash(i+vec3(1,1,0)),f.x),f.y),
          mix(mix(forgeHash(i+vec3(0,0,1)),forgeHash(i+vec3(1,0,1)),f.x),mix(forgeHash(i+vec3(0,1,1)),forgeHash(i+1.),f.x),f.y),f.z);
      }
    `+shader.fragmentShader.replace("#include <color_fragment>",`
      #include <color_fragment>
      float damp=forgeNoise(forgedAt*vec3(11.,2.6,11.));
      float pits=forgeNoise(forgedAt*83.);
      float drip=forgeNoise(forgedAt*vec3(43.,3.6,43.));
      float rust=smoothstep(.52,.82,damp*.70+drip*.21+pits*.15);
      float around=atan(forgedAt.x,forgedAt.z)/6.2831853;
      vec2 plateUV=vec2(fract(8.*around+.5),clamp((forgedAt.y-.17)/2.,.02,.98));
      vec3 plate=texture2D(forgePlate,vec2((1.01+.98*plateUV.x)/3.,.504+.49*plateUV.y)).rgb;
      diffuseColor.rgb=mix(diffuseColor.rgb,plate*1.37,.53);
      diffuseColor.rgb*=.56+.49*damp+.45*pits;
      diffuseColor.rgb=mix(diffuseColor.rgb,vec3(.105,.051,.029)*(.49+.68*pits),rust*.77);
    `).replace("#include <roughnessmap_fragment>","#include <roughnessmap_fragment>\nroughnessFactor=clamp(roughnessFactor+.18*rust+.13*(pits-.5),.2,1.);")
      .replace("#include <opaque_fragment>",`
        // The lining is at radius .87; the door leaves and exterior ribs
        // sit beyond it. End the enclosure at the underside of the roof.
        float enclosed = (1. - smoothstep(.875, .93, length(forgedAt.xz)))
                       * (1. - smoothstep(2.15, 2.22, forgedAt.y));
        outgoingLight *= mix(1., liftDaylight(forgedAt), enclosed);
        #include <opaque_fragment>
      `);
  };
}

// Panels use azimuth measured from the doorway (+z). Each curved door
// retracts concentrically behind the fixed cylinder, preserving its silhouette.
export class KeeperLift {
  readonly root = new T.Group();
  readonly lightUniforms = {worldToLift:{value:new T.Matrix4()},liftDoorOpen:{value:0}};
  private readonly leaves = [new T.Group(), new T.Group()];
  private readonly roofSoil:T.Mesh;
  soilRise=0;
  private readonly indicator = new T.MeshStandardMaterial({color:0xb69e71,emissive:0xad5313});
  constructor(terrain:T.Material, earthMap?:T.Texture) {
    this.root.name="Buried iron elevator";
    const steel=(color:number,roughness=.66,metalness=.49,side:T.Side=T.FrontSide)=>
      new T.MeshStandardMaterial({color,roughness,metalness,side});
    const skin=steel(0x464d4c,.72,.47,T.DoubleSide),rib=steel(0x59584d),
      dark=steel(0x242825,.85,.25,T.DoubleSide),edge=steel(0x85816a,.53,.60),
      door=steel(0x59615b,.66,.47,T.DoubleSide),trim=steel(0x857453,.58,.52),
      throat=steel(0x343936,.94,.16,T.DoubleSide);
    for(const mat of [skin,rib,dark,edge,door,trim,throat])weatherMetal(mat,this.lightUniforms.liftDoorOpen);
    const buckets=new Map<T.Group,Map<T.Material,T.BufferGeometry[]>>();
    const place=(parent:T.Group,g:T.BufferGeometry,m:T.Material,x=0,y=0,z=0,rx=0,ry=0,rz=0)=>{
      const pose=new T.Object3D();pose.position.set(x,y,z);pose.rotation.set(rx,ry,rz);pose.updateMatrix();
      const flat=(g.index?g.toNonIndexed():g).applyMatrix4(pose.matrix);
      let bins=buckets.get(parent);if(!bins)buckets.set(parent,bins=new Map());
      let list=bins.get(m);if(!list)bins.set(m,list=[]);list.push(flat);
      if(flat!==g)g.dispose();
    };
    const drum=(r:number,h:number,y:number,m:T.Material)=>place(this.root,new T.CylinderGeometry(r,r,h,64),m,0,y,0);
    const panel=(parent:T.Group,r:number,lo:number,hi:number,a:number,b:number,m:T.Material)=>
      place(parent,new T.CylinderGeometry(r,r,hi-lo,Math.max(4,Math.ceil((b-a)*12)),1,true,a,b-a),m,0,(hi+lo)/2);
    const strap=(parent:T.Group,r:number,y:number,h:number,a:number,b:number,m:T.Material)=>{
      panel(parent,r,y-h/2,y+h/2,a,b,m);
    };
    const post=(parent:T.Group,a:number,r:number,y:number,w:number,h:number,dep:number,m:T.Material)=>
      place(parent,new T.BoxGeometry(w,h,dep),m,r*Math.sin(a),y,r*Math.cos(a),0,a);
    const bolt=(parent:T.Group,a:number,r:number,y:number,m:T.Material)=>
      place(parent,new T.SphereGeometry(.018,6,4),m,r*Math.sin(a),y,r*Math.cos(a));
    // A continuous inner lining and a black recess give the open threshold depth.
    panel(this.root,.87,.08,2.32,opening+.07,tau-opening-.07,throat);
    for(const a of [2.05,2.48,2.92,3.36,3.80,4.23]){
      post(this.root,a,.854,1.11,.041,2.07,.034,dark);
      for(const h of [.27,1.38,1.89])bolt(this.root,a,.829,h,trim);
    }
    for(const y of [.31,1.44,1.94])strap(this.root,.844,y,.037,1.26,tau-1.26,rib);
    const top=2.26;
    panel(this.root,shellRadius,.09,top,opening,tau-opening,skin);
    for(let i=0;i<=14;i++){
      const a=opening+(tau-2*opening)*i/14;
      post(this.root,a,1.007,1.18,i===0||i===14?.071:.035,2.15,.045,rib);
      for(const y of [.25,.82,1.72,2.12])bolt(this.root,a,1.042,y,edge);
    }
    for(const y of [.17,.83,1.87,2.20]){
      strap(this.root,1.033,y,.069,opening,tau-opening,rib);
      strap(this.root,1.038,y+.025,.012,opening,tau-opening,edge);
    }
    drum(1.08,.12,.035,rib);
    drum(.977,.035,.108,dark);
    for(let i=-6;i<=6;i++){
      const x=i*.12, length=2*Math.sqrt(.91**2-x*x);
      place(this.root,new T.BoxGeometry(.025,.012,length),rib,x,.13);
    }
    // A rolled iron lip supports the packed earth above the car.
    const v=(x:number,y:number,z:number)=>new T.Vector3(x,y,z);
    const polar=(a:number,r:number,y:number)=>v(Math.sin(a)*r,y,Math.cos(a)*r);
    const bar=(parent:T.Group,points:T.Vector3[],thick:number,m:T.Material)=>{
      const path=new T.CatmullRomCurve3(points);
      place(parent,new T.TubeGeometry(path,12,thick,5,false),m);
    };
    const collar=(r:number,y:number,width:number,m:T.Material)=>{
      place(this.root,new T.TorusGeometry(r,width,7,64),m,0,y,0,Math.PI/2);
    };
    drum(1.056,.10,2.20,dark);
    panel(this.root,1.083,2.20,2.44,0,tau,skin);
    collar(1.07,2.29,.043,edge);collar(1.105,2.43,.049,rib);
    drum(1.145,.085,2.493,dark);
    for(let i=0;i<10;i++){
      const a=tau*i/10;
      bar(this.root,[polar(a,.99,2.455),polar(a,1.10,2.39),polar(a,1.035,2.27)],.040,edge);
    }
    for(let bay=0;bay<8;bay++){
      const a=opening+(bay+.5)*(tau-2*opening)/8, half=(tau-2*opening)/16;
      for(const side of [-1,1]){
        bar(this.root,[polar(a+side*half,1.038,.21),polar(a+side*half*.98,1.052,1.42),
          polar(a+side*half*.75,1.058,1.76),polar(a,1.048,2.04)],.029,edge);
      }
    }
    // The car travels vertically. Its world XZ is the original footprint,
    // while its actual Y keeps parallax, fairy light and shadows at roof height.
    const soil=terrain.clone();
    soil.customProgramCacheKey=()=>terrain.customProgramCacheKey();
    soil.onBeforeCompile=(shader,renderer)=>{
      terrain.onBeforeCompile(shader,renderer);
      shader.uniforms.liftOpening={value:new T.Vector4(0,0,0,0)};
    };
    this.roofSoil=new T.Mesh(new T.CircleGeometry(soilRadius,soilSegments).rotateX(-Math.PI/2),soil);
    this.roofSoil.name="Lifted terrain";
    this.roofSoil.position.y=liftRoof;
    this.roofSoil.add(cutEarth(earthMap));this.root.add(this.roofSoil);
    const lintel=1.82;
    panel(this.root,1.009,lintel,2.22,-opening,opening,skin);
    strap(this.root,1.044,lintel,.067,-opening,opening,edge);
    for(let i=-4;i<=4;i++){
      post(this.root,i*.067,1.020,2.015,.027,.13,.024,dark);
    }
    // A caged brass arrival lamp sits above the seam between the doors.
    place(this.root,new T.BoxGeometry(.24,.11,.07),trim,0,1.975,1.043);
    place(this.root,new T.BoxGeometry(.176,.043,.018),this.indicator,0,1.975,1.085);
    for(const side of [-1,1]){
      const leaf=this.leaves[side<0?0:1];this.root.add(leaf);
      const lo=side<0?-opening-.035:0, hi=side<0?0:opening+.035;
      panel(leaf,.975,.13,1.18,lo,hi,door);
      panel(leaf,.975,1.53,1.83,lo,hi,door);
      for(const a of [lo+.018,hi-.018])post(leaf,a,.980,.98,.038,1.70,.039,edge);
      // Narrow physical observation grilles, with recessed vertical bars.
      for(let i=1;i<8;i++)post(leaf,lo+(hi-lo)*i/8,.953,1.354,.022,.37,.033,rib);
      for(const y of [.20,1.17,1.535,1.76])strap(leaf,.985,y,.034,lo,hi,trim);
      for(let k=1;k<=3;k++){
        const a=lo+(hi-lo)*k/4;
        post(leaf,a,.979,.662,.017,.77,.014,rib);
        bolt(leaf,a,.989,.28,trim);
      }
      post(this.root,side*opening,1.014,.977,.067,1.72,.076,rib);
    }
    // Consolidate static ribs, bolts and slats by material for mobile.
    for(const [parent,bins] of buckets)for(const [mat,parts] of bins){
      const geo=mergeGeometries(parts)!;for(const part of parts)part.dispose();
      parent.add(new T.Mesh(geo,mat));
    }
  }
  pose(height:number,door:number,rattle:number,arrived:boolean){
    this.soilRise=Math.max(0,height*liftRoof+rattle);
    this.root.position.y=this.soilRise-liftRoof;
    this.root.visible=this.soilRise>0;
    this.root.updateWorldMatrix(true,false);
    this.lightUniforms.worldToLift.value.copy(this.root.matrixWorld).invert();
    this.lightUniforms.liftDoorOpen.value=door;
    this.leaves[0].rotation.y=-door*(opening+.045);
    this.leaves[1].rotation.y=door*(opening+.045);
    this.indicator.emissiveIntensity=arrived?1.40:.048;
  }
}
