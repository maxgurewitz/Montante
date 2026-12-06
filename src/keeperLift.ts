import * as T from "three";
import { enemyAtlas } from "./enemyAtlases";
import { liftLighting } from "./liftLighting";
import { mergeGeometries } from "three/addons/utils/BufferGeometryUtils.js";

const tau = Math.PI*2;
const shellRadius = 1.00;
const opening = .65;
export const liftRoof = 2.54;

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
  private readonly shed={value:0};
  private readonly restFrame = new T.Matrix4();
  private readonly indicator = new T.MeshStandardMaterial({color:0xb69e71,emissive:0xad5313});
  constructor(terrain:T.Material) {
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
    // An iron rose covers the shaft. Seen from above, each petal is a pair
    // of curved bars over a recessed dark well with open space between ribs.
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
    collar(.974,2.465,.028,edge);collar(.258,2.48,.025,trim);
    for(let i=0;i<10;i++){
      const a=tau*i/10;
      for(const d of [-1,1]){
        bar(this.root,[polar(a,.23,2.47),polar(a+d*.16,.53,2.502),
          polar(a+d*.117,.79,2.483),polar(a,.99,2.451)],.026,rib);
      }
      bar(this.root,[polar(a,.99,2.455),polar(a,1.10,2.39),polar(a,1.035,2.27)],.040,edge);
    }
    for(let i=-2;i<=2;i++){
      const x=i*.081;
      place(this.root,new T.BoxGeometry(.021,.026,2*Math.sqrt(.248**2-x*x)),rib,x,2.454);
    }
    for(let bay=0;bay<8;bay++){
      const a=opening+(bay+.5)*(tau-2*opening)/8, half=(tau-2*opening)/16;
      for(const side of [-1,1]){
        bar(this.root,[polar(a+side*half,1.038,.21),polar(a+side*half*.98,1.052,1.42),
          polar(a+side*half*.75,1.058,1.76),polar(a,1.048,2.04)],.029,edge);
      }
    }
    const soil=terrain.clone();
    soil.customProgramCacheKey=()=>"elevator-soil-roof";
    soil.onBeforeCompile=(shader,renderer)=>{
      terrain.onBeforeCompile(shader,renderer);
      shader.uniforms.liftOpening={value:new T.Vector3()};
      shader.uniforms.liftRestFrame={value:this.restFrame};
      shader.uniforms.shed=this.shed;
      shader.fragmentShader="uniform float shed;\n"+shader.fragmentShader.replace("void main() {",`
        void main() {
          float crust=.48+.19*sin(terrainWorld.x*9.2+sin(terrainWorld.z*5.))+.17*cos(terrainWorld.z*12.)+.12*sin(dot(terrainWorld.xz,vec2(21.3,28.6)));
          if(crust<shed)discard;
      `);
      shader.vertexShader="uniform mat4 liftRestFrame;\n"+shader.vertexShader.replace("terrainWorld=(modelMatrix*","terrainWorld=(liftRestFrame*");
    };
    this.roofSoil=new T.Mesh(new T.CircleGeometry(1.168,64).rotateX(-Math.PI/2),soil);
    this.roofSoil.position.y=liftRoof;this.root.add(this.roofSoil);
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
  captureRestingSoil(){
    this.roofSoil.updateWorldMatrix(true,false);
    this.restFrame.copy(this.roofSoil.matrixWorld);
  }
  pose(height:number,door:number,rattle:number,arrived:boolean){
    this.shed.value=T.MathUtils.smoothstep(height,.055,.83);
    this.roofSoil.visible=height<.84;
    this.root.position.y=(height-1)*liftRoof+rattle;
    this.root.updateWorldMatrix(true,false);
    this.lightUniforms.worldToLift.value.copy(this.root.matrixWorld).invert();
    this.lightUniforms.liftDoorOpen.value=door;
    this.leaves[0].rotation.y=-door*(opening+.045);
    this.leaves[1].rotation.y=door*(opening+.045);
    this.indicator.emissiveIntensity=arrived?1.40:.048;
  }
}
