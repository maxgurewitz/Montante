import * as T from "three";
import { sweptHorn } from "./hornSurface";
import type { Splat } from "./splats";

const v=(x=0,y=0,z=0)=>new T.Vector3(x,y,z);
const tau=2*Math.PI;
const smooth=T.MathUtils.smoothstep;
type Surface=(u:number,t:number)=>T.Vector3;
type Pigment=number|((u:number,t:number)=>T.Color);

// The whisker pad ends at the upper lip. Behind the corners the cheek and
// mane remain anchored to the cranium while the mandible turns beneath them.
export function keepLionCheek([x,y,z]:Splat["p"]) {
  const side=smooth(Math.abs(x),.153,.315);
  const corner=smooth(z,-.34,-.115);
  const lip=-.098-.021*smooth(Math.abs(x),.032,.14)-.032*corner;
  return z>-.115-.095*side || y>=lip-.27*side*corner;
}

class JawSurface {
  constructor(private readonly samples:Splat[]) {}

  sheet(shape:Surface,cols:number,rows:number,pigment:Pigment,rough:number,tooth?:(t:number)=>number){
    for(let j=0;j<rows;j++) for(let i=0;i<cols;i++){
      const u=(i+.5)/cols,t=(j+.5)/rows,p=shape(u,t);
      const across=shape(u+.49/cols,t).sub(shape(u-.49/cols,t));
      const down=shape(u,t+.49/rows).sub(shape(u,t-.49/rows));
      const w=across.length(),h=down.length();
      if(w*h<1e-10)continue;
      const x=across.normalize(),z=x.clone().cross(down).normalize();
      const q=new T.Quaternion().setFromRotationMatrix(new T.Matrix4().makeBasis(x,z.clone().cross(x),z));
      this.samples.push({p:p.toArray(),s:[.84*w,.85*h,Math.max(.0007,.13*Math.min(w,h))],
        q,c:typeof pigment==="number"?pigment:pigment(u,t),rough,skin:"mouth",...tooth && {horn:sweptHorn("tooth",q,tooth(t))}});
    }
  }

  rim(points:T.Vector3[],width:number,height:number,color:number,rough:number){
    const curve=new T.CatmullRomCurve3(points,false,"catmullrom",.42);
    this.sheet((u,t)=>{
      const p=curve.getPoint(t),dir=curve.getTangent(t);
      const normal=v(dir.z,0,-dir.x).normalize();
      return p.addScaledVector(normal,width*Math.cos(tau*u)).addScaledVector(v(0,1,0),height*Math.sin(tau*u));
    },10,38,color,rough);
  }

  tooth(root:T.Vector3,upper:boolean,length:number,width:number,depth:number,hook:number,flat=false){
    const sign=upper?-1:1,side=Math.sign(root.x);
    const canine=length>.065;
    const worn=canine && side<0 && upper;
    const end=worn?.934:1;
    const profile=(u:number,t:number)=>{
      const a=tau*u,r=(1-t)**.69*(.94+.10*Math.sin(Math.PI*t));
      const center=root.clone();
      center.y+=sign*length*t;
      center.z+=hook*t*(.18+.82*t);
      center.x-=side*.115*length*t*t;
      // A small incisor ends in a broad scraping edge. A canine narrows
      // on its trailing edge and turns inward as it curves back.
      const lateral=flat?1.-.40*t:r*(1.-.17*Math.sin(a));
      const fore=flat?.12+.88*(1.-t)**.58:r;
      if(flat) center.y+=sign*.0013*t*(1.-Math.cos(2*a));
      return center.add(v(width*lateral*Math.cos(a),0,depth*fore*Math.sin(a)));
    };
    const enamel=flat?0xb8ad97:0xc4b79d;
    this.sheet((u,t)=>profile(u,end*t),canine?22:10,canine?15:6,enamel,canine?.16:.28,t=>t);
    if(flat || worn){
      // Close the polished wear facet on the incisors and the older canine.
      const mid=profile(.0,end).lerp(profile(.5,end),.5);
      this.sheet((u,t)=>mid.clone().lerp(profile(u,end),t),flat?10:14,3,0xc5baa4,.27,()=>.8);
    }
  }
}

const upperArc=[
  [.153,-.139,-.169],[.162,-.125,-.270],[.153,-.122,-.353],
  [.120,-.126,-.439],[.101,-.114,-.463],[.056,-.109,-.482],[0,-.106,-.490],
];
const lowerArc=[
  [.125,-.173,-.142],[.143,-.205,-.254],[.132,-.239,-.338],
  [.103,-.242,-.412],[.084,-.240,-.437],[.046,-.244,-.450],[0,-.245,-.455],
];

function arcade(half:number[][]) {
  return [...half.map(([x,y,z])=>v(-x,y,z)),...half.slice(0,-1).reverse().map(([x,y,z])=>v(x,y,z))];
}

function teeth(jaw:JawSurface,upper:boolean) {
  for(const side of [-1,1]){
    const canine=upper?v(side*.115,-.115,-.444):v(side*.082,-.243,-.442);
    jaw.tooth(canine,upper,(upper?.119:.077)*(side<0?.97:1),upper?.0185:.0135,
      upper?.027:.0195,upper?.039:.014);
    for(let i=0;i<3;i++){
      const x=.009+i*.019;
      jaw.tooth(v(side*x,upper?-.106:-.243,(upper?-.485:-.451)+x*.105),upper,
        (upper?.013:.012)+.004*i+(side<0?.0015:0),.0075+i*.0008,.009,.003,true);
    }
    // At the back, the long carnassial shears against its opposing blade.
    // The rostral premolars are smaller and separated by a diastema.
    const cheekTeeth=upper
      ? [[.147,-.124,-.354,.014,.010],[.155,-.125,-.308,.025,.015],[.159,-.129,-.243,.040,.025]]
      : [[.125,-.241,-.338,.021,.014],[.133,-.231,-.280,.032,.019],[.137,-.215,-.214,.038,.023]];
    for(const [x,y,z,length,depth] of cheekTeeth){
      jaw.tooth(v(side*x,y,z),upper,length,.009,depth,.012);
      if(depth>.018) jaw.tooth(v(side*x,y,z+depth*.80),upper,length*.57,.008,depth*.67,.004,true);
    }
  }
}

// Shorter than the lion's, broad, thick and round at the end, with a pale coat
// down the middle: a tongue that has said words. GRIZZLY_TONGUE moves it.
function personTongue(jaw:JawSurface){
  const spine=new T.CatmullRomCurve3([
    v(.052,-.186,-.112),v(.082,-.206,-.180),v(.090,-.222,-.245),
    v(.087,-.231,-.305),v(.076,-.236,-.355),v(.055,-.238,-.394),v(.030,-.239,-.410),v(.001,-.240,-.416),
  ],false,"catmullrom",.45);
  const edge=new T.Color(0x96474b),back=new T.Color(0x7e3a40),coat=new T.Color(0xb98a7e),tip=new T.Color(0xa9575b),under=new T.Color(0x8a3540);
  jaw.sheet((u,t)=>{
    const a=tau*u,e=spine.getPoint(t),s=Math.sin(a),across=Math.cos(a),x=e.x*across;
    const thick=Math.sin(Math.PI*(.16+.84*t))**.42;
    const groove=.0045*Math.exp(-((x/.013)**2))*Math.max(0,s)*smooth(t,.05,.25)*(1-smooth(t,.72,.92));
    return v(x,e.y+.012+(s>0?.026:.015)*s*thick-groove,e.z);
  },40,44,(u,t)=>{
    const top=Math.max(0,Math.sin(tau*u)),middle=1-Math.abs(Math.cos(tau*u));
    return Math.sin(tau*u)<0?under.clone():back.clone().lerp(edge,smooth(t,0,.35)).lerp(coat,.62*smooth(middle,.05,.7)*top*(1-smooth(t,.62,.95))).lerp(tip,smooth(t,.68,1));
  },.49);
}

export function sculptLionMouth(skull:Splat[],mandible:Splat[],person=false){
  const top=new JawSurface(skull),bottom=new JawSurface(mandible);
  const upper=arcade(upperArc),lower=arcade(lowerArc);
  // Fill the underside of the muzzle to the dental arch. The roof recedes
  // into the head and carries transverse palatal rugae behind the incisors.
  const upperEdge=new T.CatmullRomCurve3(upperArc.map(([x,y,z])=>v(x,y,z)),false,"catmullrom",.4);
  top.sheet((u,t)=>{
    const e=upperEdge.getPoint(t),s=2*u-1;
    const ridge=.0036*Math.cos(46*t+.9*s*s)*(1-s*s)*Math.sin(Math.PI*t);
    return v(s*e.x,e.y+.045*(1-s*s)*Math.sin(Math.PI*t)+ridge,e.z);
  },20,37,(_u,t)=>new T.Color(0x321a23).lerp(new T.Color(0x785052),t*.71),.48);
  top.rim(upper,.016,.011,0x613938,.43);
  for(const side of [-1,1]){
    top.sheet((u,t)=>{
      const a=tau*u,cuff=1.-.32*t;
      return v(side*.115+.023*cuff*Math.cos(a),-.110-.014*t+.003*Math.cos(2*a),
        -.444+.029*cuff*Math.sin(a));
    },16,4,0x6a4642,.43);
  }
  for(const side of [-1,1]){
    // The split upper lip has two pendulous whisker pads. Each folds down
    // over the canine root and recedes into the cheek at the commissure.
    const lipPoint=(u:number,t:number)=>{
      const e=upperEdge.getPoint(u),dir=upperEdge.getTangent(u);
      const outward=v(-dir.z,0,dir.x).normalize();
      const lobe=Math.exp(-(((e.x-.080)/.049)**2));
      const edge=e.y+.004-.023*lobe+.005*smooth(u,.86,1);
      const bulge=Math.sin(Math.PI*t)*.017+.007*t-.011*(1-t);
      e.addScaledVector(outward,bulge);
      return v(side*e.x,T.MathUtils.lerp(edge+.059,edge,t),e.z);
    };
    top.sheet(lipPoint,32,10,0x735d4e,.79);
    const seam=new T.CatmullRomCurve3(Array.from({length:12},(_,i)=>lipPoint(i/11,1)),false,"catmullrom",.42);
    top.rim(seam.getPoints(15),.007,.005,0x302324,.63);
  }
  // The rear of the oral cavity is recessed beyond the tooth rows.
  top.sheet((u,t)=>{
    const edge=2*u-1;
    const arch=Math.sin(Math.PI*t);
    return v(edge*(.120+.036*arch),-.109-.172*t+.018*edge*edge,
      -.104-.067*edge*edge+.045*arch*(1-edge*edge));
  },18,14,(u,t)=>new T.Color(0x160d12).lerp(new T.Color(0x4f2b30),
    .62*(2*u-1)**2+.16*Math.abs(2*t-1)),.51);

  // The bony jaw has a broad ramus at the hinge and a padded, furry chin.
  // Its upper surface, gum line and tongue all rotate on that same bone.
  const sections=[
    [.045,-.172,-.070],[.114,-.193,-.127],[.147,-.218,-.237],
    [.142,-.250,-.330],[.117,-.273,-.407],[.089,-.271,-.449],[.008,-.267,-.474],
  ];
  const chin=new T.CatmullRomCurve3(sections.map(([w,y,z])=>v(w,y,z)),false,"catmullrom",.4);
  bottom.sheet((u,t)=>{
    const e=chin.getPoint(t),a=Math.PI*(.91+1.18*u),s=Math.sin(a);
    const pad=Math.sin(Math.PI*t)**.44;
    return v(e.x*Math.cos(a),e.y+(s>0?.035:.066)*s*pad,e.z);
  },24,28,(u,t)=>new T.Color(0x44342f).lerp(new T.Color(0x8c7564),.30+.40*t+.16*Math.abs(2*u-1)),.90);
  // The fur stops at the lips. Inside the mandible the tongue nests in
  // a shallow fleshy trough that rises to the gum on either side.
  bottom.sheet((u,t)=>{
    const e=chin.getPoint(t),s=2*u-1;
    return v(.966*e.x*s,e.y+(.013*s*s-.008)*Math.sin(Math.PI*t)**.44,e.z);
  },19,24,0x49282a,.47);
  bottom.rim(lower.map(p=>v(p.x*1.06,p.y-.006,p.z-.003)),.013,.009,0x402e2c,.61);
  bottom.rim(lower,.013,.010,0x644644,.44);
  for(const side of [-1,1]){
    bottom.sheet((u,t)=>{
      const fold=Math.sin(Math.PI*u);
      return v(side*(.093+.039*fold+.014*t),-.180-.054*u+(.055*(1-u)+.013*fold)*t,
        -.119-.191*u-.012*t*fold);
    },14,7,0x482a30,.50);
  }
  // A single tapered tongue with a central sulcus seated between the lower teeth.
  const tongue=new T.CatmullRomCurve3([
    v(.041,-.180,-.103),v(.090,-.207,-.193),v(.090,-.231,-.271),
    v(.073,-.241,-.343),v(.045,-.248,-.392),v(.002,-.249,-.405),
  ]);
  if(person) personTongue(bottom);
  else bottom.sheet((u,t)=>{
    const a=tau*u,e=tongue.getPoint(t),s=Math.sin(a),x=e.x*Math.cos(a);
    const crest=s>0?.020:.010;
    const groove=.009*Math.exp(-((x/.012)**2))*Math.max(0,s)*Math.sin(Math.PI*t);
    return v(x,e.y+.011+s*crest*Math.sin(Math.PI*t)**.50-groove,e.z);
  },24,29,(_u,t)=>new T.Color(0x42232b).lerp(new T.Color(0x89595a),.78*t),.49);
  teeth(top,true);
  teeth(bottom,false);
}
