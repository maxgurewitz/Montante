import * as T from "three";
import { enemyAtlas } from "./enemyAtlases";
import { splatGeometry, splatMesh, type Splat } from "./splats";

const v=(x=0,y=0,z=0)=>new T.Vector3(x,y,z);
const tau=2*Math.PI;
type Surface=(a:number,t:number)=>T.Vector3;
type Section=[height:number,width:number,depth:number,centerZ:number];
type Piece="lower"|"ankle"|"paw";

// Distinct radius/ulna and tibia profiles continue from the fused torso skin.
// The pointed calcaneus belongs to the ankle, behind the metatarsus.
const profiles:Record<Exclude<Piece,"paw">,[Section[],Section[]]>={
  lower:[
    [[.11,.056,.080,.048],[.045,.110,.14,.054],[-.075,.137,.172,.049],[-.19,.127,.144,.027],[-.35,.112,.113,-.003],[-.48,.095,.085,-.010],[-.59,.084,.086,-.008],[-.65,.095,.095,.003],[-.704,.053,.065,.015]],
    [[.09,.069,.093,-.032],[.012,.131,.139,-.022],[-.135,.151,.184,.031],[-.24,.133,.169,.052],[-.36,.098,.131,.05],[-.49,.077,.094,.024],[-.57,.074,.087,.022],[-.635,.067,.076,.018],[-.670,.041,.046,.016]]],
  ankle:[
    [[.08,.064,.066,.017],[.035,.101,.105,.012],[-.025,.097,.109,-.003],[-.103,.084,.085,-.007],[-.16,.096,.104,-.016],[-.211,.113,.124,-.027],[-.245,.067,.081,-.037]],
    [[.114,.032,.049,.132],[.084,.062,.093,.097],[.014,.086,.128,.059],[-.068,.081,.099,.027],[-.157,.073,.075,.010],[-.244,.071,.083,-.003],[-.312,.087,.102,-.018],[-.362,.080,.092,-.022]]],
};

class Coat {
  readonly samples:Splat[]=[];
  readonly uv:number[]=[];
  sheet(fn:Surface,around:number,rows:number,color:(a:number,t:number)=>T.Color,rough=.92){
    for(let j=0;j<rows;j++)for(let i=0;i<around;i++){
      const a=tau*(i+.5+.23*(j%2))/around,t=(j+.5)/rows;
      const du=fn(a+Math.PI/around,t).sub(fn(a-Math.PI/around,t));
      const dv=fn(a,t+.49/rows).sub(fn(a,t-.49/rows));
      const w=du.length(),h=dv.length();
      if(w*h<1e-9)continue;
      const u=du.normalize(),n=u.clone().cross(dv).normalize();
      this.uv.push(2*a/tau,1-t,1.64/around,-.86/rows);
      this.samples.push({p:fn(a,t).toArray(),s:[w*.82,h*.86,Math.min(w,h)*.13],
        c:color(a,t),rough,q:new T.Quaternion().setFromRotationMatrix(new T.Matrix4().makeBasis(u,n.clone().cross(u),n))});
    }
  }
}

function shaft(coat:Coat,kind:Exclude<Piece,"paw">,rear:boolean,side:number){
  const profile=profiles[kind][rear?1:0];
  const curve=new T.CatmullRomCurve3(profile.map(([y,w,d])=>v(y,w,d)),false,"catmullrom",.39);
  const spine=new T.CatmullRomCurve3(profile.map(([,, ,z])=>v(0,0,z)),false,"catmullrom",.39);
  const section=(a:number,t:number)=>{
    const {x:y,y:w,z:d}=curve.getPoint(t),z=spine.getPoint(t).z;
    const c=Math.cos(a),s=Math.sin(a),belly=Math.sin(Math.PI*t);
    const long=Math.cos(3*a+side*(rear?-1:1)*2.2*t);
    const tendon=kind==="lower"?.098:.065;
    return v(w*c*(1+tendon*long*belly)+side*.026*belly,y,
      d*s*(1+tendon*(long+.4*Math.cos(2*a))*belly)+z);
  };
  const shadow=new T.Color(0x533d32),tawny=new T.Color(rear?0x83674e:0x8a6b52);
  coat.sheet(section,28,25,(a,t)=>tawny.clone().lerp(shadow,.12+.32*Math.max(0,-side*Math.cos(a))+.20*Math.sin(Math.PI*t)));
  // Short broken tufts follow the back edge of the elbow and haunch.
  if(kind==="lower"){
    for(let i=0;i<115;i++){
      const a=tau*((i*.618034)%1),t=.15+.68*((i*.754878)%1);
      const p=section(a,t),n=v(Math.cos(a),0,Math.sin(a));
      const axis=v(.10*side,-1,.33+.23*Math.sin(a)).normalize(),u=n.clone().cross(axis).normalize();
      const length=.015*(1+.75*Math.max(0,Math.sin(a)));
      coat.uv.push(2*a/tau,1-t,.01,.032);
      coat.samples.push({p:p.addScaledVector(axis,length*.39).toArray(),s:[.005,length,.003],
        q:new T.Quaternion().setFromRotationMatrix(new T.Matrix4().makeBasis(u,axis,u.clone().cross(axis))),
        c:tawny.clone().lerp(shadow,.35+(i%5)*.10),rough:.94});
    }
  }
}

function pad(coat:Coat,x:number,z:number,w:number,d:number,y:number,big=false){
  coat.sheet((a,t)=>{
    const b=Math.PI*t,s=Math.sin(b),lobes=big?1+.15*Math.cos(3*a+.2):1;
    return v(x+w*s*Math.cos(a)*lobes,y+(big?.021:.018)*Math.cos(b),z+d*s*Math.sin(a)*lobes);
  },big?20:12,8,()=>new T.Color(0x4a3630),.65);
}

function claw(coat:Coat,x:number,y:number,z:number,length:number,direction:number) {
  coat.sheet((a,t)=>{
    const rad=.016*(1-t)**.72;
    return v(x+direction*.012*t+rad*Math.cos(a),y+.010*Math.sin(t*Math.PI)-.035*t*t+rad*Math.sin(a),
      z-length*t);
  },10,9,(_a,t)=>new T.Color(0x795a43).lerp(new T.Color(0xd3bc97),t),.31);
}

function foot(coat:Coat,rear:boolean,side:number){
  const width=rear?.143:.177, length=rear?.32:.37;
  const tawny=new T.Color(0x96785c),groove=new T.Color(0x5c473b);
  // The palm narrows at the heel, broadens across the metacarpals, and
  // overlaps the roots of four toes. Each phalanx then has its own outline.
  coat.sheet((a,t)=>{
    const angle=t*Math.PI,s=Math.sin(angle),z=.08-(length*.77)*(1-Math.cos(angle))*.5;
    const w=width*(.76+.26*t)*s**.68,c=Math.cos(a),dy=Math.sin(a);
    return v(w*c,.026+(.045*(1-t))+(dy>0?.103:.092)*s**.74*dy,z);
  },28,20,(a,t)=>tawny.clone().lerp(groove,.14+.24*Math.max(0,-Math.sin(a))+.23*t));
  pad(coat,0,-.095,width*.66,.081,-.047,true);
  for(const k of [-1.5,-.5,.5,1.5]){
    const outer=Math.abs(k)>1, middle=k*width*.44;
    const tip=.087-length+(outer?.040:0)+(k*side<0?.007:0);
    const rootZ=-.084+(outer?.015:0),span=rootZ-tip;
    const knuckle=(a:number,t:number)=>{
      const arc=Math.sin(Math.PI*t)**.68,l=(1-Math.cos(Math.PI*t))*.5;
      const c=Math.cos(a),dy=Math.sin(a);
      const x=middle*(.68+.39*l)+width*(outer?.255:.267)*arc*c;
      const h=(.061+.021*Math.exp(-(((t-.60)/.17)**2)))*(outer?.93:1);
      return v(x,.039-.040*l+arc*dy*(dy>0?h:.046),rootZ-l*span);
    };
    coat.sheet(knuckle,18,17,(a,t)=>tawny.clone().lerp(groove,.12+.30*(1-Math.max(0,Math.sin(a)))+.18*t));
    pad(coat,middle*1.05,tip+.053,width*.198,.041,-.035);
    claw(coat,middle*1.065,.009,tip+.019,.034,Math.sign(k));
  }
  if(!rear)claw(coat,-side*width*.64,.089,-.015,.043,-side);
}

export function lionLimbGeometry(kind:Piece,rear:boolean,side:number){
  const coat=new Coat();
  if(kind==="paw")foot(coat,rear,side);else shaft(coat,kind,rear,side);
  const geometry=splatGeometry(coat.samples);
  geometry.setAttribute("coatChart",new T.InstancedBufferAttribute(Float32Array.from(coat.uv),4));
  return geometry;
}

export function lionLimb(geometry:T.BufferGeometry,kind:Piece){
  const mesh=splatMesh(geometry), material=mesh.material;
  material.defines.LION_LIMB=1;
  material.uniforms.limbFur=enemyAtlas("./chimera-lion-coat.webp");
  material.uniforms.jointReturn={value:new T.Quaternion()};
  if(kind==="paw"){
    material.defines.LION_PAW=1;
    material.uniforms.pawLoad={value:new T.Vector2()};
  }
  return mesh;
}
