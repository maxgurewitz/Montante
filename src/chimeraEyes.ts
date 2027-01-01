import * as T from "three";
import type { Splat } from "./splats";

const v=(x=0,y=0,z=0)=>new T.Vector3(x,y,z);
const up=v(0,1,0);
const specs=[
  {place:[.140,.153,-.376],normal:[.42,.26,-.87],radius:.096,front:[.118,.363,.051,.026],side:[.218,.356,.039,.026],mid:.501},
  {place:[.149,.147,-.185],normal:[.72,.31,-.62],radius:.090,front:[.107,.366,.049,.025],side:[.253,.364,.041,.024],mid:.505},
  {place:[.132,.075,-.203],normal:[.37,.67,-.64],radius:.066,front:[.223,.290,.099,.043],side:[.332,.282,.075,.042],mid:.501},
];

// Projected heads register the eye in both views so the shader can erase
// the baked pupil beneath the moving globe. Bare sculpts need only a socket.
type Skull = number | {
  place:number[]; normal:number[]; radius:number; depth?:number; lidHeight?:number; lidTilt?:number;
  lashes?:number;   // how many pieces go around a lid
  reach?:readonly number[];   // how far it can turn to the side, and up or down
  front?:number[]; side?:number[]; mid?:number;
};
function socket(kind:Skull, side:number) {
  const s=typeof kind==="number" ? specs[kind] : kind;
  const center=v(...s.place), axis=v(...s.normal).normalize();
  center.x*=side;
  axis.x*=side;
  const right=up.clone().cross(axis).normalize(), vertical=axis.clone().cross(right);
  const rest=new T.Quaternion().setFromRotationMatrix(new T.Matrix4().makeBasis(right,vertical,axis));
  return {center,right,vertical,axis,rest,r:s.radius,reach:"reach" in s ? s.reach : undefined};
}

// A globe, a hooded upper lid, and a lower lid carried by the cheek shelf.
// They are part of the skull's splat geometry so a severing plane cuts them too.
export function orbitalSculpt(kind:Skull,skull:Splat[]) {
  const samples:Splat[]=[];
  const height=typeof kind==="number" ? 1 : kind.lidHeight ?? 1;
  const tilt=typeof kind==="number" ? .095 : kind.lidTilt ?? .095;
  const depthRatio=typeof kind==="number" ? undefined : kind.depth;
  for(const side of [-1,1]){
    const {center,right,vertical,axis,rest,r}=socket(kind,side);
    samples.push({p:center.toArray(),s:[r,r,r*(depthRatio ?? 1.028)],q:rest,c:0x9c8277,skin:"eye",rough:.10});
    // Fit the outer seam to the animal's actual skin rather than the tangent
    // plane of the socket. The temple falls away sharply behind the ram eye.
    const skin=skull.flatMap(sample=>{
      if(sample.fiber || sample.skin || !sample.q)return [];
      const d=v(...sample.p).sub(center),x=d.dot(right)/r,y=d.dot(vertical)/r,z=d.dot(axis)/r;
      if(Math.abs(x)>2.8 || Math.abs(y)>2.6 || Math.abs(z)>2.5)return [];
      const n=v(0,0,1).applyQuaternion(sample.q),slope=n.dot(axis);
      if(Math.abs(slope)<.23)return [];
      return [{x,y,z,dx:-n.dot(right)/slope,dy:-n.dot(vertical)/slope}];
    });
    const rimDepth=Array.from({length:64},(_,i)=>{
      const a=i*2*Math.PI/64,c=Math.cos(a),s=Math.sin(a);
      const x=1.80*c,y=s*(s>0?1.63:1.455)*(1-.22*c*c)-tilt*side*c;
      const close=skin.map(p=>({p,d:(x-p.x)**2+(y-p.y)**2})).sort((a,b)=>a.d-b.d).slice(0,4);
      let sum=0,weights=0;
      for(const {p,d} of close){
        const w=1/(.012+d);
        sum+=w*(p.z+T.MathUtils.clamp(p.dx*(x-p.x)+p.dy*(y-p.y),-.65,.65));weights+=w;
      }
      return weights?T.MathUtils.clamp(sum/weights-.28,-2.4,1.25):-.9;
    });
    function lid(a:number,t:number) {
      const c=Math.cos(a), s=Math.sin(a), upper=Math.max(s,0), lower=Math.max(-s,0);
      const smooth=T.MathUtils.smoothstep;
      const x=c*(.92+.88*t);
      const aperture=T.MathUtils.lerp((s > 0 ? .51 : .415)*height,s > 0 ? 1.63 : 1.455,t);
      const y=s*aperture*(1-.22*c*c)-tilt*side*c;
      const edge=Math.sqrt(Math.max(.02,1-x*x-y*y))*(depthRatio ?? 1);
      // The fleshy lid clears the cornea. Above the crease a heavy brow grows
      // into the bridge; below, the malar arch rises toward the temple.
      const crease=Math.exp(-(((t-.36)/.13)**2));
      const ridge=Math.exp(-(((t-.58)/.25)**2));
      const seam=(a/(2*Math.PI)*64+128)%64,lo=Math.floor(seam);
      const skinDepth=T.MathUtils.lerp(rimDepth[lo],rimDepth[(lo+1)%64],seam-lo);
      const relief=edge+.060+.088*Math.exp(-((t/.12)**2))-.17*crease*(upper+.45*lower)
        +ridge*(.49*upper+.24*lower+.12*(1-side*c));
      const depth=T.MathUtils.lerp(relief,skinDepth,smooth(t,.50,1));
      return center.clone().addScaledVector(right,x*r).addScaledVector(vertical,y*r).addScaledVector(axis,depth*r);
    }
    const around=typeof kind==="number" ? 48 : kind.lashes ?? 48, rings=11;
    for(let j=0;j<rings;j++)for(let i=0;i<around;i++){
      const a=2*Math.PI*(i+.5+.20*(j%2))/around,t=(j+.5)/rings;
      const du=lid(a+Math.PI/around,t).sub(lid(a-Math.PI/around,t));
      const dv=lid(a,t+.5/rings).sub(lid(a,t-.5/rings));
      const w=du.length(),h=dv.length();
      const normal=dv.clone().cross(du).normalize(),u=du.normalize();
      const q=new T.Quaternion().setFromRotationMatrix(new T.Matrix4().makeBasis(u,normal.clone().cross(u),normal));
      const pigment=new T.Color(t<.12 ? 0x87605a : 0x796352);
      samples.push({p:lid(a,t).toArray(),s:[.76*w,.80*h,around>48 ? .001 : .0022],q,c:pigment,rough:.54+.41*t,skin:"orbit"});
    }
  }
  return samples;
}

export class ChimeraEyes {
  private readonly sockets;
  private readonly rotations:T.Quaternion[];
  private readonly target=v();
  private readonly direction=v();
  private readonly turn=new T.Quaternion();
  private readonly local=new T.Euler(0,0,0,"YXZ");
  private readonly life={value:1};
  // The light that the iris gives off by itself, and the warmth in the tips of
  // the horns beside it (see eyeGlow.ts).
  readonly glow={value:new T.Color(0,0,0)};
  readonly hornHeat={value:0};
  private readonly at=v();
  private readonly way=v();

  constructor(private readonly skull:T.Object3D, mesh:T.Mesh, kind:Skull) {
    this.sockets=[socket(kind,-1),socket(kind,1)];
    this.rotations=this.sockets.map(s=>s.rest.clone());
    const material=mesh.material as T.ShaderMaterial;
    material.defines.CHIMERA_GAZE=1;
    const spec=typeof kind==="number" ? specs[kind] : kind;
    if(spec.front && spec.side && spec.mid!==undefined){
      Object.assign(material.uniforms,{
        orbitFront:{value:new T.Vector4(...spec.front)},orbitSide:{value:new T.Vector4(...spec.side)},orbitMid:{value:spec.mid},
      });
    }
    Object.assign(material.uniforms,{
      eyeRotation:{value:this.rotations},eyeLife:this.life,eyeGlow:this.glow,hornHeat:this.hornHeat,
      orbitRadius:{value:this.sockets[1].r},orbitCenter:{value:this.sockets[1].center},
      orbitAxis:{value:this.sockets[1].axis},orbitRight:{value:this.sockets[1].right},orbitUp:{value:this.sockets[1].vertical},
    });
  }
  // Once more for each eye: where it is in the world, which way it looks and how large it is.
  each(visit:(at:T.Vector3,way:T.Vector3,radius:number)=>void){
    const {matrixWorld}=this.skull,size=matrixWorld.getMaxScaleOnAxis();
    for(let i=0;i<2;i++){
      const s=this.sockets[i];
      visit(this.at.copy(s.center).addScaledVector(s.axis,.7*s.r).applyMatrix4(matrixWorld),this.way.copy(s.axis).transformDirection(matrixWorld),s.r*size);
    }
  }
  stop(){this.life.value=0;this.glow.value.setRGB(0,0,0);this.hornHeat.value=0;}
  wake(){this.life.value=1;}
  // Eyes that never quite hold still are off by this much.
  track(player:T.Vector3,dt:number,drift?:{x:number; y:number}){
    if(!this.life.value)return;
    this.target.copy(player).y+=1.36;
    this.skull.worldToLocal(this.target);
    const follow=-Math.expm1(-dt*18);
    for(let i=0;i<2;i++){
      const s=this.sockets[i],dir=this.direction.subVectors(this.target,s.center);
      const x=dir.dot(s.right), y=dir.dot(s.vertical), z=dir.dot(s.axis);
      if(dir.lengthSq()<1e-10)continue;
      const yaw=T.MathUtils.clamp(Math.atan2(x,Math.max(.0001,z))+(drift?.x ?? 0),-(s.reach?.[0] ?? .98),s.reach?.[0] ?? .98);
      const pitch=T.MathUtils.clamp(Math.atan2(y,Math.hypot(x,z))+(drift?.y ?? 0),-(s.reach?.[1] ?? .76),s.reach?.[1] ?? .69);
      this.turn.setFromEuler(this.local.set(-pitch,yaw,0)).premultiply(s.rest);
      this.rotations[i].slerp(this.turn,follow);
    }
  }
}

export const chimeraEyeShader = /* glsl */`
#ifdef CHIMERA_GAZE
uniform vec4 orbitFront,orbitSide;
uniform float orbitMid,orbitRadius,eyeLife;
uniform vec3 eyeGlow;
uniform vec3 orbitCenter,orbitAxis,orbitRight,orbitUp;
vec3 orbitSpace(vec3 p) {
  p.x=abs(p.x);
  vec3 d=(p-orbitCenter)/orbitRadius;
  return vec3(dot(d,orbitRight),dot(d,orbitUp),dot(d,orbitAxis));
}
#ifdef REBUILT_CREATURE
// Remove the photographed cornea from both projection plates. Preserve skin
// folds outside the opening, including on surfaces seen edge-on.
vec4 orbitalStudy(float column,vec2 uv,float side){
  vec4 shape=column>.5?orbitSide:orbitFront;
  vec2 c=vec2(column>.5?shape.x:orbitMid-side*shape.x,shape.y);
  vec2 p=(uv-c)/shape.zw;
  vec4 skin=studyView(column,uv);
  float mask=1.-smoothstep(.92,1.55,length(p*vec2(.86,.92)));
  if(mask>0.) {
    vec4 fold=studyView(column,vec2(uv.x,c.y+shape.w*(1.65+.22*p.y)));
    skin.rgb=mix(skin.rgb,fold.rgb,mask);
  }
  return skin;
}
#endif
#ifdef GRIZZLY_COAT
// Not an animal's: a dark-ringed iris in the whites that only people show, which
// stay bright under the brow. Wide pupils and small glints tell you from a
// distance where it looks.
vec3 personEye(vec3 sphere,vec3 n,vec3 viewDir,vec3 key,float sky){
  vec3 q=normalize(sphere);
  float radial=length(q.xy),r=radial/.61,a=atan(q.y,q.x+.00001);
  float fiber=.5+.5*sin(41.*a+3.*sin(9.*a)+5.*r),fine=.5+.5*sin(97.*a+4.*sin(7.*a));
  vec3 iris=mix(vec3(.030,.066,.092),vec3(.17,.29,.35),.25+.50*fiber+.25*fine);
  iris=mix(iris,vec3(.20,.115,.035),.62*(1.-smoothstep(.50,.70,r+.07*fiber)));
  iris*=1.-.94*smoothstep(.76,.93,r);
  iris=mix(vec3(.002),iris,smoothstep(.43,.48,r));
  float vein=sin(a*15.+4.*sin(5.*a)+radial*17.);
  vec3 white=mix(vec3(.72,.68,.62),vec3(.56,.27,.22),smoothstep(.66,1.,radial));
  white=mix(white,vec3(.60,.12,.09),.42*smoothstep(.88,1.,vein)*smoothstep(.62,.9,radial));
  vec3 pigment=mix(iris,white,q.z<0.?1.:smoothstep(.95,1.04,r));
  // The upper lid lays its shadow across the top.
  float shade=1.-.72*smoothstep(-.05,.50,q.y);
  vec3 light=daylight.ambient*(.62+.30*sky)+daylight.direct*(.10+.34*max(0.,.35+.65*dot(n,key)));
  float glint=1.-smoothstep(.03,.075,length(q.xy-vec2(-.17,.19)));
  glint+=.25*(1.-smoothstep(.02,.06,length(q.xy-vec2(.15,-.17))));
  float wet=pow(max(0.,dot(n,normalize(viewDir+key))),60.);
  vec3 color=pigment*light*shade+pigment*.05*eyeLife;
  return color+eyeLife*(vec3(.80,.85,.92)*glint*(.18+.5*daylight.ambient)+.05*wet*daylight.direct);
}
#endif
#ifdef BEASTFOLK
uniform vec3 folkIris;
uniform float folkPupil;
// The eyes of a person in the head of a beast: a ringed iris of its own colour
// in the whites that only people show.
vec3 folkEye(vec3 sphere,vec3 n,vec3 viewDir,vec3 key,float sky){
  vec3 q=normalize(sphere);
  float radial=length(q.xy),r=radial/(folkPupil==2.?.64:.86),a=atan(q.y,q.x+.00001);
  float fiber=.5+.5*sin(41.*a+3.*sin(9.*a)+5.*r),fine=.5+.5*sin(97.*a+4.*sin(7.*a));
  // Some have eyes like beads, dark from corner to corner.
  float bead=folkPupil==2.?1.:0., slot=folkPupil==1.?1.:0., slit=folkPupil==3.?1.:0.;
  vec3 iris=folkIris*(.30+.75*fiber+.35*fine);
  iris=mix(iris,iris*vec3(.75,.42,.30),.55*(1.-smoothstep(.42,.66,r+.07*fiber)));
  iris*=1.-.93*smoothstep(.78,.95,r);
  float hole=mix(r,max(abs(q.x)/.42,abs(q.y)/.15)*.45,slot);
  hole=mix(hole,max(abs(q.x)/.13,abs(q.y)/.50)*.45,slit);
  iris=mix(vec3(.002),iris,smoothstep(.36,.42,hole));
  float vein=sin(a*15.+4.*sin(5.*a)+radial*17.);
  vec3 white=mix(vec3(.66,.60,.50),vec3(.46,.22,.17),smoothstep(.66,1.,radial));
  white=mix(white,vec3(.50,.10,.08),.42*smoothstep(.88,1.,vein)*smoothstep(.62,.9,radial));
  white=mix(white,vec3(.010,.006,.005),folkPupil==2.?1.:.38);
  vec3 pigment=mix(iris,white,q.z<0.?1.:smoothstep(.95,1.04,r));
  float shade=1.-.60*smoothstep(.10,.58,q.y);
  vec3 light=daylight.ambient*(.62+.30*sky)+daylight.direct*(.10+.34*max(0.,.35+.65*dot(n,key)));
  float glint=1.-smoothstep(.03,.085,length(q.xy-vec2(-.17,.19)));
  glint+=.25*(1.-smoothstep(.02,.06,length(q.xy-vec2(.15,-.17))));
  float wet=pow(max(0.,dot(n,normalize(viewDir+key))),60.);
  // Its own light comes out between the pupil and the dark ring.
  float lit=smoothstep(.36,.46,hole)*(1.-smoothstep(.70,.93,r))*step(0.,q.z)*(.55+.60*fiber);
  return pigment*light*shade+pigment*.10*eyeLife+eyeGlow*lit
    +eyeLife*(vec3(.80,.85,.92)*glint*(.18+.5*daylight.ambient)+.05*wet*daylight.direct);
}
#endif
vec3 eyeball(vec3 sphere,vec3 n,vec3 viewDir,vec3 key,float sky,vec4 fire){
  #ifdef BEASTFOLK
  return folkEye(sphere,n,viewDir,key,sky);
  #endif
  vec3 q=normalize(sphere);
  float radial=length(q.xy),r=radial/.57;
  #ifdef MINOTAUR
    r=radial/.74;
  #elif defined(HOUND_SKIN)
    r=radial/.79;
  #endif
  float a=atan(q.y,q.x+.00001);
  float fiber=.5+.5*sin(51.*a+4.1*sin(13.*a)+7.*r);
  float light=skyDiffuse(dot(n,key));
  vec3 iris=mix(vec3(.082,.043,.023),vec3(.26,.154,.074),fiber*(.58+.22*cos(12.*r)));
  iris*=1.-.72*smoothstep(.75,.98,r);
  iris=mix(vec3(.006,.004,.004),iris,smoothstep(.37,.49,r));
  vec3 sclera=mix(vec3(.43,.366,.285),vec3(.22,.135,.103),smoothstep(.38,.96,radial));
  float vein=sin(a*17.+5.*sin(6.*a+q.y*7.)+radial*19.);
  sclera*=1.-.21*smoothstep(.88,1.,vein)*smoothstep(.53,.90,radial);
  vec3 pigment=mix(iris,sclera,q.z<0.?1.:smoothstep(.94,1.04,r));
  #ifdef ELDER_BROOD
  // A shallow black lens. Only a pin of sky and a faint reflected arc
  // on its lower rim interrupt the dark face.
  float glintSky=1.-smoothstep(.018,.094,length((q.xy-vec2(-.29,.33))*vec2(.87,1.27)));
  glintSky+=.43*(1.-smoothstep(.01,.064,length(q.xy-vec2(-.38,.21))));
  float arc=smoothstep(.57,.68,radial)*(1.-smoothstep(.68,.76,radial))*max(0.,.4*q.x-q.y);
  return vec3(.0007,.0007,.0013)+vec3(.57,.72,.93)*(.38*glintSky+.045*arc)*(.32+.68*sky)*eyeLife;
  #elif defined(CENTIPEDE_FACE)
  // Keep the clouding at the outer edge of the iris so the gaze stays
  // readable through the narrow opening between the lids.
  float cloud=smoothstep(.34,.76,r)*(1.-smoothstep(.82,1.12,r));
  pigment=mix(pigment,vec3(.31,.33,.27),.06+.55*cloud);
  pigment*=.26+.60*smoothstep(.41,.85,r);
  pigment+=vec3(.53,.55,.51)*eyeLife*pow(max(0.,dot(n,normalize(viewDir+vec3(.12,.32,.04)))),138.);
  #endif
  #if defined(VULTURE) || defined(MINOTAUR)
  // The recessed eyes pick up a small skylight under the ridge.
  pigment*=vec3(1.23,1.07,.91);
  pigment+=vec3(.69,.62,.50)*eyeLife*pow(max(0.,dot(n,normalize(viewDir+vec3(.15,.28,.06)))),126.);
  #endif
  #ifdef MINOTAUR
  // A warm amber iris remains distinct from the dark eyelids in shade.
  float ring=smoothstep(.34,.51,r)*(1.-smoothstep(.76,1.,r))*step(0.,q.z);
  pigment+=vec3(.39,.163,.031)*ring*(.52+.48*fiber)*eyeLife;
  pigment+=vec3(.88,.84,.73)*eyeLife*pow(max(0.,dot(n,normalize(viewDir+vec3(-.09,-.16,.02)))),106.);
  #endif
  #ifdef HOUND_SKIN
  // Brown eyes with light in them, ringed darkly, over a sliver of clean white.
  float bright=smoothstep(.34,.48,r)*(1.-smoothstep(.78,1.02,r))*step(0.,q.z);
  pigment=mix(pigment*.55,mix(vec3(.62,.57,.50),vec3(.30,.19,.15),smoothstep(.70,.98,radial))*.75,smoothstep(.98,1.08,r));
  pigment+=vec3(.36,.098,.016)*bright*(.42+.58*fiber)*(.62+.62*smoothstep(.35,-.5,q.y));
  pigment+=vec3(1.5,1.55,1.6)*eyeLife*pow(max(0.,dot(n,normalize(viewDir+vec3(.12,.55,.10)))),150.);
  #endif
  #ifdef JACKAL_COAT
  float gold=smoothstep(.33,.42,r)*(1.-smoothstep(.64,.87,r))*step(0.,q.z);
  float detail=.39+.53*fiber+.28*pow(max(0.,cos(5.91*r)),5.);
  pigment*=vec3(.34,.25,.18);
  pigment+=eyeLife*vec3(1.,.59,.11)*detail*gold;
  pigment+=eyeLife*vec3(.067,.032,.006)*exp(-1.7*r*r);
  pigment+=vec3(.81,.74,.56)*pow(max(0.,dot(n,normalize(viewDir+vec3(.25,.29,.0)))),86.);
  #endif
  vec3 h=normalize(key+viewDir);
  float wet=pow(max(0.,dot(n,h)),82.);
  float glint=fire.w*pow(max(0.,dot(n,normalize(fire.xyz+viewDir))),40.);
  float own=smoothstep(.36,.47,r)*(1.-smoothstep(.72,.96,r))*step(0.,q.z)*(.55+.60*fiber);
  return eyeGlow*own+pigment*(daylight.ambient*(.84+.65*sky)+daylight.direct*.55*light)+(.42*daylight.direct*wet+vec3(.24,.085,.032)*glint)*(.30+.70*eyeLife);
}
#endif
`;
