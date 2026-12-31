import * as T from "three";
import { scannedFace } from "./scannedFace";
import { CoatPanel, KeeperCloth } from "./keeperCloth";
import { KeeperArm } from "./keeperArm";
import { enemyAtlas } from "./enemyAtlases";
import { bakedCloud, type Splat } from "./splats";

const v=(x=0,y=0,z=0)=>new T.Vector3(x,y,z);
const up=v(0,1,0), tau=Math.PI*2;
type Shape=(a:number,t:number)=>T.Vector3;
type Dye=(a:number,t:number)=>number;
type Sheet=[shape:Shape,cols:number,rows:number,color:number|Dye,metal?:number,tile?:number,chart?:(p:T.Vector3,t:number,u:number)=>[number,number,number]];

// All the samples of a rigid part share a draw call, including its seams,
// rivets and individual hairs. The thin axis of each surface follows its normal.
class Sculpture {
  private readonly samples:Splat[]=[];
  // What there is to be done, if nobody has baked it.
  private readonly work:(()=>void)[]=[];
  constructor(private tile=-1,private readonly clothSize?:[number,number]){}
  add(samples:readonly Splat[]){this.work.push(()=>{for(const sample of samples)this.samples.push(sample);});}
  oval(p:T.Vector3, r:T.Vector3, c:number, m=0, q?:T.Quaternion){
    const splat=this.splat(p,r,c,m,q);
    this.work.push(()=>this.samples.push(splat));
  }
  private splat=(p:T.Vector3, r:T.Vector3, c:number, m=0, q?:T.Quaternion):Splat=>({p:p.toArray(),s:r.toArray(),c,m,q,rough:m>.4?.32:.8});
  stroke(a:T.Vector3,b:T.Vector3,w:number,c:number,depth=w,metal=0){
    const d=b.clone().sub(a);
    if(d.lengthSq()<1e-10)return;
    this.oval(a.clone().lerp(b,.5),v(w,d.length()*.54,depth),c,metal,
      new T.Quaternion().setFromUnitVectors(up,d.normalize()));
  }
  line(points:T.Vector3[],w:number,c:number,metal=0){
    for(let i=1;i<points.length;i++)this.stroke(points[i-1],points[i],w,c,w,metal);
  }
  sheet(...how:Sheet){this.work.push(()=>this.weave(...how));}
  private weave(...[shape,cols,rows,color,metal=0,tile=this.tile,chart]:Sheet){
    for(let j=0;j<rows;j++)for(let i=0;i<cols;i++){
      const a=(i+.5)/cols,t=(j+.5)/rows,p=shape(a,t);
      const du=shape(a+.48/cols,t).sub(shape(a-.48/cols,t));
      const dv=shape(a,t+.48/rows).sub(shape(a,t-.48/rows));
      const w=du.length(),h=dv.length(),n=du.clone().cross(dv);
      if(n.lengthSq()<1e-14)continue;
      du.normalize();n.normalize();
      const q=new T.Quaternion().setFromRotationMatrix(new T.Matrix4().makeBasis(du,n.clone().cross(du),n));
      const thickness=(this.clothSize ? .065 : .14)*Math.min(w,h);
      const sample=this.splat(p,v(.86*w,.86*h,Math.max(.001,thickness)),typeof color==="number"?color:color(a,t),metal,q);
      this.samples.push(sample);
      const uv=sample.rewardChart=chart?chart(p,t,a):[a,t,tile===6?(Math.sin(tau*a)>.18?0:5):tile];
      if(this.clothSize){
        const du=chart?chart(p,t,a+1/cols)[0]-uv[0]:1/cols;
        const dv=chart?chart(p,t+1/rows,a)[1]-uv[1]:1/rows;
        sample.clothFootprint=[.86*du,.86*dv];
      }
    }
  }
  finish(){
    for(const step of this.work.splice(0))step();
    return this.samples;
  }
  mesh(name:string){
    const mesh=bakedCloud("keeper/"+name,()=>this.finish());
    if(mesh.geometry.hasAttribute("rewardChart")){
      const mat=mesh.material as T.ShaderMaterial;
      mat.defines.REWARD_SURFACE=1;mat.uniforms.rewardAtlas=enemyAtlas("./keeper-materials.webp");
      if(this.clothSize){
        mat.defines.KEEPER_TEXTILE=1;
        mat.uniforms.clothCutSize={value:new T.Vector2(...this.clothSize)};
      }
      mat.uniforms.tailorAtlas=enemyAtlas("./tailor-materials.webp");
    }
    return mesh;
  }
}

const textile={velvet:7,damask:8,deerskin:10,linen:11,calf:12,wool:13,stripe:14} as const;

export function moccasin(side:number){
  const s=new Sculpture(textile.deerskin);
  // Sections run from the heel seam to the toes. They match the fighter's
  // measured last (30.4 cm long, 11.5 cm wide); the hide is its own sole.
  const last=new T.CatmullRomCurve3([
    v(.007,.075,.073),v(.044,.079,.058),v(.050,.081,.012),
    v(.042,.077,-.052),v(.053,.064,-.112),v(.057,.047,-.163),
    v(.049,.035,-.199),v(.028,.029,-.223),v(.003,.023,-.234)]);
  const chart=(p:T.Vector3,t:number):[number,number,number]=>[side*last.getPoint(t).x,side*.008*t,9];
  const section=(t:number,a:number)=>{
    const p=last.getPoint(t),top=Math.max(0,Math.sin(a)),z=(.073-p.z)/.307;
    // Fold the throat into a lined heel cup; its continuous walls catch
    // grazing light while the insole sits just above the underside.
    const throat=T.MathUtils.smootherstep(z,0,.095)*(1-T.MathUtils.smootherstep(z,.36,.49));
    const rim=Math.max(0,1-Math.abs(top-.70)*3.3);
    const gather=.0017*Math.cos(73*t+side*.3)*rim*Math.sin(Math.PI*t);
    const y=-.073+(Math.sin(a)<0?.005:p.y)*Math.sin(a)-.067*throat*top**5+.021*rim*throat;
    return v(side*.008*t+Math.cos(a)*(p.x+gather),y,p.z);
  };
  s.sheet((u,t)=>section(t,u*tau),34,52,0x895f40,0,9,chart);
  // Edges turn down the outside of the quarters in a soft, narrow cuff.
  for(const d of [-1,1]){
    s.sheet((u,t)=>{
      const k=.023+.38*t, a=d>0?.65:Math.PI-.65,p=section(k,a);
      return p.add(v(d*(.001+.005*u),.004-.011*u,0));
    },5,20,0x816043,0,textile.deerskin);
  }
  const knot=v(side*.026,-.008,-.060);
  s.line([v(-side*.048,-.009,-.062),v(-side*.013,-.003,-.068),knot,v(side*.047,-.009,-.055)],.0025,0x665037);
  for(const d of [-1,1])s.line([knot,v(side*.045,-.010,-.075),v(side*(.047+.005*d),-.018,-.093-.013*d)],.0019,0x7d6243);
  const quill=new T.QuadraticBezierCurve3(v(side*.044,-.018,-.027),v(side*.063,-.009,.006),v(side*.059,-.020,.046));
  s.sheet((u,t)=>quill.getPoint(t).add(v(side*.002,(2*u-1)*.009*Math.sin(Math.PI*t)**.78,.002*(u-.5))),
    5,14,(u,t)=>t>.86?0xd2c6ac:Math.sin(19*t+u)>.55?0x958774:0x67635b,0,4);
  s.line(quill.getPoints(8),.0012,0xc9b691);
  const mesh=s.mesh("moccasin"+side);mesh.name="Feathered moccasin";return mesh;
}


const curve=(points:number[][])=>new T.CatmullRomCurve3(points.map(([x,y,z])=>v(x,y,z)));
const wool=0x413a3c, lapel=0x534448, fob=0xa18b59, ivory=0xd9cdb7;
const gaussian=(x:number)=>Math.exp(-x*x);
function keeperCoat(){
  const panels:CoatPanel[]=[];
  const s=new Sculpture(textile.wool,[1.65,.625]);
  // Half breadth, front depth and back depth, from the coat waist to the neck.
  const cut=curve([[.208,.161,.161],[.236,.204,.204],[.25,.205,.248],[.28,.194,.28],
    [.325,.177,.296],[.344,.151,.261],[.288,.124,.205],[.098,.095,.093]]);
  function body(a:number,h:number,stand=0){
    const r=cut.getPoint(T.MathUtils.clamp(h,0,1)),c=Math.cos(a),sin=Math.sin(a);
    return v(sin*(r.x+stand),-.04+.625*h+.062*Math.max(-c,0)*Math.sin(Math.PI*h),
      -.042+.185*h*h*h+c*((c>0?r.y:r.z)+stand));
  }
  // A high back seam and a cutaway front follow the same curved shell as
  // the lining. The two long vents separate over the crouched haunches.
  const opening=(h:number)=>.47+.26*Math.sin(Math.PI*h)-.10*h;
  s.sheet((u,h)=>body(opening(h)+u*(tau-2*opening(h)),h),56,32,wool);
  for(const side of [-1,1]){
    const tail=(u:number,t:number)=>{
      const a=side*(.47+u*(Math.PI-.493)+.70*t*(1-u));
      const p=body(a,0), pleat=.032*t*Math.cos(a*9-.42)*Math.sin(Math.PI*u);
      return p.add(v(Math.sin(a)*(.075*t+pleat),-t*(.22+.190*u)+.048*t*t,
        Math.cos(a)*(.081*t+pleat)-.131*t*t));
    };
    const skirt=new Sculpture(textile.wool,[.68,.37]);
    skirt.sheet(tail,32,22,wool);
    skirt.sheet((u,t)=>tail(.008+.045*u,t).add(v(-side*.003,0,.004)),4,18,0x593139,0,textile.velvet,
      (_p,t,u)=>[.008+.045*u,t,textile.velvet]);
    skirt.sheet((u,t)=>tail(u,.974+.026*t).add(v(side*.002,0,-.002)),32,2,0x625456,0,-1,
      (_p,t,u)=>[u,.974+.026*t,-1]);
    const panel=skirt.mesh("tail"+side);panel.name=(side<0?"Left":"Right")+" coat tail";
    panels.push(new CoatPanel(panel,tail,false));
    s.line(Array.from({length:18},(_,i)=>body(side*(Math.PI-.49-.19*i/17),.13+.71*i/17,.004)),.0026,0x595153);
  }
  // A short Inverness cape falls from the neck over the upper back. Its
  // scalloped edge clears the second arm openings and exposes the waistcoat.
  const cape=(u:number,t:number)=>{
    const a=.61+u*(tau-1.22), rear=(1-Math.cos(a))*.5;
    const h=1-t*(.44+.22*rear);
    const fluting=.020*Math.cos(9*a+.74*t)*t*t;
    const p=body(a,h,.014+(.030+.037*rear)*Math.sin(Math.PI*t*.8)+fluting);
    p.y+=.112*rear*Math.sin(Math.PI*t)+.012*t*Math.cos(12*a);
    p.z-=.034*rear*t;
    return p;
  };
  const capelet=new Sculpture(textile.wool,[1.68,.38]);
  capelet.sheet(cape,64,23,0x51484d);
  const binding=(u:number,t:number)=>{
    const p=cape(u,t), a=.61+u*(tau-1.22);
    return p.add(v(.004*Math.sin(a),.001,.004*Math.cos(a)));
  };
  capelet.sheet((u,t)=>binding(u,.968+.032*t),64,3,0x715e5c,0,-1,(_p,t,u)=>[u,.968+.032*t,-1]);
  for(const edge of [0,.992]){
    capelet.sheet((u,t)=>binding(edge+.008*u,t),3,23,0x5b4850,0,-1,(_p,t,u)=>[edge+.008*u,t,-1]);
  }
  const mantle=capelet.mesh("capelet");mantle.name="Inverness capelet";
  panels.push(new CoatPanel(mantle,cape,true));
  const vest=(u:number,h:number)=>body((u-.5)*(.98+.26*h),.05+.83*h,.005)
    .add(v(0,-.048*(1-Math.abs(2*u-1))*(1-h)**3,0));
  s.sheet(vest,29,28,0x846348,0,textile.damask);
  for(const side of [-1,1]){
    const lap=(u:number,h:number)=>{
      const notch=.175*Math.max(0,1-Math.abs(h-.67)/.051);
      const a=.055+.31*h+u*(.18+.28*Math.sin(Math.PI*h)-notch);
      return body(side*a,.20+.77*h,.013+.010*Math.sin(Math.PI*u));
    };
    s.sheet(lap,13,28,lapel,0,textile.velvet);
    s.line(Array.from({length:27},(_,i)=>lap(1,i/26)),.0033,0x726169);
    const pocket=Array.from({length:8},(_,i)=>body(side*(.27+.39*i/7),.22+.033*i/7,.014));
    s.line(pocket,.006,0x3a3033);
    for(let i=0;i<2;i++)s.oval(body(side*.55,.12+i*.14,.018),v(.009,.009,.005),0x504349,.27);
  }
  s.sheet((u,h)=>body((u-.5)*(.22+.51*h),.66+.30*h,.024),16,15,ivory,0,textile.linen);
  s.sheet((u,h)=>body((u-.5)*(.24-.09*h),.60+.32*h,.035),10,12,0x582733,0,textile.velvet);
  s.oval(body(0,.88,.039),v(.033,.023,.021),0x5b2734);
  for(let i=0;i<4;i++)s.oval(body(.02,.11+i*.132,.018),v(.008,.009,.006),fob,.46);
  s.line(Array.from({length:22},(_,i)=>body(.03+.53*i/21,.40-.135*Math.sin(Math.PI*i/21),.021)),.0039,fob,.68);
  s.sheet((u,h)=>{const a=tau*u;return body(a,1,.005).add(v(0,h*.060,0));},32,5,ivory,0,textile.linen);
  const trunk=s.mesh("coat");
  trunk.add(...panels.map(p=>p.mesh));
  return {trunk,cloth:new KeeperCloth(panels)};
}
function keeperHead(){
  const head=bakedCloud("keeper/head",headSurface);head.rotation.y=Math.PI;
  head.scale.set(1.86,2.04,1.66);head.position.set(0,-.225,-.057);
  const socket=new T.Group();socket.add(head);return socket;
}
function headSurface(){
  const scan=scannedFace();
  // The scan faces -Z. Fit the hair and spectacle frames in that same space
  // before turning the entire assembly toward the canvas.
  const cols=56, rows=68, slices=64;
  const front=new Float32Array(cols*rows).fill(1);
  const scalp=new Float32Array(slices*rows);
  const row=(y:number)=>T.MathUtils.clamp(Math.round((y+.045)*210),0,rows-1);
  const col=(x:number)=>T.MathUtils.clamp(Math.round((x+.137)*200),0,cols-1);
  const sector=(a:number)=>T.MathUtils.euclideanModulo(Math.round(a*slices/tau),slices);
  const shapeFace=(x:number,y:number,z:number)=>{
    const ax=Math.abs(x);
    const cheek=gaussian((ax-.069)/.026)*gaussian((y-.095)/.039)*T.MathUtils.smoothstep(-z,.025,.10);
    const nose=gaussian(x/.030)*gaussian((y-.102)/.039)*T.MathUtils.smoothstep(-z,.108,.14);
    const brow=gaussian((ax-.047)/.032)*gaussian((y-.161)/.009)*T.MathUtils.smoothstep(-z,.08,.12);
    return v(x*(1-.12*cheek+.52*nose),y-.023*nose-.008*gaussian((ax-.066)/.038)*gaussian((y-.050)/.027),
      z+.016*cheek-.053*nose-.009*brow);
  };
  const basis=new T.Matrix4(),tx=v(),ty=v(),normal=v();
  for(const sample of scan){
    const [x,y,z]=sample.p, ax=Math.abs(x);
    const pos=shapeFace(x,y,z);
    // Stretch the Gaussian footprints along the reshaped surface as well as
    // their centres, so the nose bridge remains solid in profile.
    tx.set(.001,0,0).applyQuaternion(sample.q!);ty.set(0,.001,0).applyQuaternion(sample.q!);
    tx.copy(shapeFace(x+tx.x,y+tx.y,z+tx.z)).sub(pos);
    ty.copy(shapeFace(x+ty.x,y+ty.y,z+ty.z)).sub(pos);
    sample.s[0]*=tx.length()*1000;sample.s[1]*=ty.length()*1000;
    normal.crossVectors(tx,ty).normalize();tx.normalize();ty.crossVectors(normal,tx).normalize();
    sample.q!.setFromRotationMatrix(basis.makeBasis(tx,ty,normal));
    sample.p=pos.toArray();
    const [sx,sy,sz]=sample.p,i=col(sx)+cols*row(sy);
    front[i]=Math.min(front[i],sz);
    const polar=sector(Math.atan2(sx,-sz))+slices*row(sy);
    scalp[polar]=Math.max(scalp[polar],Math.hypot(sx,sz));
    const r=sample.c>>16,g=(sample.c>>8)&255,b=sample.c&255;
    const underEye=gaussian((ax-.048)/.024)*gaussian((y-.13)/.009)*T.MathUtils.smoothstep(-z,.07,.11);
    const luma=.27*r+.59*g+.14*b;
    const flush=gaussian((y-.095)/.039)*T.MathUtils.smoothstep(-z,.08,.14);
    const browFold=gaussian((y-.176-.003*Math.cos(50*x))/.0021)
      + .75*gaussian((y-.186-.003*Math.cos(46*x))/.002);
    const cheekFold=gaussian((ax-.030-(.099-y)*.52)/.003)*gaussian((y-.082)/.026);
    const crease=(5*browFold+9*cheekFold)*T.MathUtils.smoothstep(-z,.06,.11);
    sample.c=(Math.round(.80*r+.20*luma+3+8*flush-12*underEye-crease)<<16)
      |(Math.round(.86*g+.14*luma+3-13*underEye-crease)<<8)|Math.round(.89*b+.11*luma+3-9*underEye-crease);
  }
  const s=new Sculpture();
  s.add(scan);
  // The swordsman's scan ends underneath his hair. Close that cut at the
  // crown with the pigmentation sampled around its actual border.
  const crown=scan.filter(p=>p.p[1]>.268);
  s.sheet((u,t)=>{
    const a=tau*u;return v(-.002+.044*t*Math.cos(a),.2765-.0074*t*t,-.005+.048*t*Math.sin(a));
  },28,12,u=>{
    const a=tau*u,x=-.002+.040*Math.cos(a),z=-.005+.042*Math.sin(a);
    let nearest=crown[0],dist=Infinity;
    for(const p of crown){const gap=(p.p[0]-x)**2+(p.p[2]-z)**2;
      if(gap<dist){dist=gap;nearest=p;}}
    return nearest.c;
  });
  const face=(x:number,y:number)=>{
    const c=col(x),r=row(y);
    let z=0;
    for(let i=Math.max(0,c-1);i<=Math.min(cols-1,c+1);i++)
      for(let j=Math.max(0,r-1);j<=Math.min(rows-1,r+1);j++)
        z=Math.min(z,front[i+cols*j]);
    return v(x,y,z-.001);
  };
  const hairAt=(a:number,y:number)=>{
    const r=row(y),i=sector(a);
    let radius=.01;
    for(let k=-1;k<=1;k++)for(let h=-1;h<=1;h++){
      radius=Math.max(radius,scalp[(i+k+slices)%slices+slices*T.MathUtils.clamp(r+h,0,rows-1)]);
    }
    return v(Math.sin(a)*(radius+.001),y,-Math.cos(a)*(radius+.001));
  };
  const silver=[0x726b61,0xb0a99c,0xd2c8b5,0xa29989,0x888174];
  for(const d of [-1,1]){
    for(let i=0;i<84;i++){
      const u=(i+.5)/84,a=d*(1.00+2.13*u),seed=(i*.61803)%1;
      const y=.177+.062*Math.sin(Math.PI*u*.85)+.030*seed;
      const path=Array.from({length:7},(_,j)=>{
        const t=j/6;
        return hairAt(a+d*.40*t,y+.008*Math.sin(Math.PI*t)-(.044+.044*seed)*t);
      });
      s.line(path,.0017+.0007*seed,silver[i%5]);
    }
    // Swept side whiskers widen beneath each ear, narrowing to a point
    // along the jaw. These carry the silhouette at gameplay distance.
    for(let i=0;i<32;i++){
      const u=i/31, a=d*(.91+.46*u), y=.173+.018*u;
      const strand=Array.from({length:7},(_,j)=>{
        const t=j/6, p=hairAt(a-d*.15*t,y-(.087+.019*u)*t);
        p.x+=d*.005*Math.sin(Math.PI*t);
        return p;
      });
      s.line(strand,.0024,silver[i%5]);
    }
    // Heavy swept whiskers grow from the lip in overlapping locks. Each lock
    // has a flattened, closed cross-section, visible edge hairs and a pointed tip.
    for(let i=0;i<37;i++){
      const u=(i+.5)/37,seed=(i*.618034)%1,root=face(d*(.006+.036*u),.054+.030*u+.006*seed);
      const mid=root.clone().add(v(d*(.033+.054*u),-.031+.034*u,-.018-.008*seed));
      const end=root.clone().add(v(d*(.043+.088*u+.024*seed),-.090+.103*u-.012*seed,.003+.061*u));
      const w=.013+.006*(1-u*.5);
      const lock=new T.QuadraticBezierCurve3(root,mid,end);
      const pigment=[0x594e45,0x74685a,0x8a7964,0x685c50,0xa18f76][i%5];
      s.sheet((a,t)=>{
        const width=w*(.64+.66*Math.sin(Math.PI*t))*(1-t**1.5);
        return lock.getPoint(t).add(v(0,Math.cos(tau*a)*width,Math.sin(tau*a)*width*.70));
      },7,9,pigment);
      const fly=lock.getPoints(6);
      for(const [j,point] of fly.entries()){
        const t=j/6,width=w*(.64+.66*Math.sin(Math.PI*t))*(1-t**1.5);
        point.y+=width*.19;point.z-=width*.72;
      }
      fly[6].add(v(d*(.006+.011*seed),-.009-.005*seed,0));
      s.line(fly,.0014,silver[i%5]);
    }
    const lens=face(d*.055,.149).add(v(0,.001,-.023));
    const rim=(a:number)=>v(.035*Math.cos(a),.032*Math.sin(a),.009*d*Math.cos(a));
    s.sheet((u,t)=>lens.clone().addScaledVector(rim(tau*u),t).add(v(0,0,-.006*(1-t*t))),
      30,9,0x25222a,.47);
    s.line(Array.from({length:35},(_,i)=>lens.clone().add(rim(tau*i/34))),.0028,fob,.61);
    s.line([lens.clone().add(rim(d<0?Math.PI:0)),face(d*.087,.151),hairAt(d*1.39,.144)],.0021,0x786650,.55);
    // A broken stripe of light on the upper turned edge reads at game scale.
    s.line(Array.from({length:9},(_,i)=>lens.clone().addScaledVector(rim(1.75+i*.125),.91)
      .add(v(0,0,-.004))),.0017,0x98979a,.43);
  }
  s.line([face(-.023,.150).add(v(0,0,-.018)),face(0,.157).add(v(0,0,-.017)),
    face(.023,.150).add(v(0,0,-.018))],.0027,fob,.58);
  return s.finish();
}
type Limb={upper:T.Mesh;lower:T.Mesh;end:T.Mesh;upperLength:number;lowerLength:number};
function poseLimb(limb:Limb,base:T.Vector3,goal:T.Vector3,pole:T.Vector3){
  const axis=goal.clone().sub(base),a=limb.upperLength,b=limb.lowerLength;
  const reach=T.MathUtils.clamp(axis.length(),Math.abs(a-b)+.001,a+b-.001);
  axis.normalize();pole.addScaledVector(axis,-pole.dot(axis)).normalize();
  const along=(a*a-b*b+reach*reach)/(2*reach);
  const joint=base.clone().addScaledVector(axis,along).addScaledVector(pole,Math.sqrt(Math.max(0,a*a-along*along)));
  limb.end.position.copy(base).addScaledVector(axis,reach);
  for(const [mesh,from,to] of [[limb.upper,base,joint],[limb.lower,joint,limb.end.position]] as const){
    mesh.position.copy(from);mesh.quaternion.setFromUnitVectors(up,to.clone().sub(from).normalize());
  }
}
function trouser(length:number,r0:number,r1:number){
  const s=new Sculpture(textile.stripe,[tau*(r0+r1)/2,length]);
  const surface=(u:number,t:number)=>{
    const a=tau*u;
    const drape=.005*Math.cos(a*5+t*2)+.004*Math.sin(24*t+a*1.6)*Math.sin(Math.PI*t);
    const r=T.MathUtils.lerp(r0,r1,t)+.009*Math.sin(Math.PI*t)+drape;
    const round=Math.sqrt(Math.max(0,1-(Math.max(0,Math.abs(2*t-1)-.82)/.18)**2));
    return v(Math.cos(a)*r*round,t*(length+.064)-.032,Math.sin(a)*r*.87*round);
  };
  s.sheet(surface,24,19,0x50474c);
  s.line(Array.from({length:14},(_,i)=>surface(.25,i/13)),.0026,0x716669);
  return s.mesh("trouser"+length);
}
function tailoredSleeve(lengths:readonly [number,number,number],support:boolean){
  const [a,b,c]=lengths, length=a+b+c;
  const s=new Sculpture(textile.wool,[support ? .36 : .40,length]);
  const shape=(u:number,t:number)=>{
    const angle=tau*u,y=-.035+(length+.038)*t;
    const taper=T.MathUtils.lerp(support ? .077 : .089,.037,t**.72);
    const cap=.018*Math.exp(-((t-.10)**2)/.005);
    const gathered=gaussian((y-a)/.11)+.77*gaussian((y-a-b)/.10);
    const fold=.007*gathered*Math.sin(63*y+2*Math.sin(angle))+.0035*Math.cos(5*angle+9*t);
    const forearm=.009*gaussian((y-a-b-.065)/.10);
    const r=taper+cap+fold+forearm;
    return v(r*Math.cos(angle),y,r*(.90-.06*Math.sin(Math.PI*t))*Math.sin(angle));
  };
  s.sheet(shape,25,60,wool);
  s.line(Array.from({length:48},(_,i)=>shape(.73,.02+.95*i/47)),.0029,0x635961);
  // A working coat has worn elbows and a narrow turnover of shirt at the wrist.
  s.sheet((u,t)=>shape(.33+.29*u,(a+.085*(2*t-1))/length).multiply(v(1.012,1,1.012)),
    10,10,0x554745);
  s.sheet((u,t)=>shape(u,.951+.049*t).multiply(v(1.045,1,1.045)),25,5,ivory,0,textile.linen);
  for(let i=0;i<3;i++)s.oval(shape(.17,.86+.029*i),v(.005,.006,.004),fob,.52);
  return s.mesh("sleeve"+lengths+support);
}

function keeperHand(side:number){
  const s=new Sculpture();
  const knuckle=0xa38266,skin=0x92715c,vein=0x78685c;
  s.sheet((u,t)=>{
    const a=tau*u,r=(.027+.029*Math.sin(Math.PI*t*.77))*(.86+.14*Math.sin(Math.PI*t));
    return v(r*Math.cos(a)-side*.007*t,(.014+.010*Math.sin(Math.PI*t))*Math.sin(a),-.018+.105*t);
  },26,13,skin);
  for(let i=0;i<5;i++){
    const thumb=i===4, x=side*(thumb?-.042:(i-1.5)*.024);
    const len=thumb ? .077 : [.109,.122,.112,.087][i],z=thumb ? .027 : .075;
    const finger=(t:number)=>v(x*(1+(thumb ? .90 : .20)*t),
      -.005+.008*Math.sin(Math.PI*t)-.012*t*t,z+len*t);
    s.sheet((u,t)=>{
      const a=tau*u,r=(thumb ? .012 : .0105)*(1-.49*t)
        +.0023*gaussian((t-.46)/.12)+.0018*gaussian((t-.74)/.11);
      return finger(t).add(v(r*Math.cos(a),r*.78*Math.sin(a),0));
    },11,14,knuckle);
    s.oval(finger(.955).add(v(0,.0035,0)),v(.0045,.0022,.009),0x6a5544);
    if(!thumb)s.line([v(x*.30,.012,.001),v(x*.63,.022,.044),v(x,.014,.074)],.0023,vein);
  }
  return s.mesh("hand"+side);
}
function keeperBoot(){
  const s=new Sculpture(textile.calf);
  s.sheet((u,t)=>{const a=tau*u,z=-.062+.224*t,w=.065*Math.sin(Math.PI*t)**.47;
    return v(w*Math.cos(a),.026+Math.sin(a)*(Math.sin(a)>0?.075*(1-.54*t):.019),z);},22,19,0x4c3b32);
  return s.mesh("boot");
}
// Measured along +Z from the center of the car. Leave room for the rear
// boot and coat hem in the folded pose while keeping the roller within reach.
export const keeperCabinZ = -.10;
export const keeperTravel = 1.49 - keeperCabinZ;
const stride = keeperTravel / 2;
const stanceFraction = .66;

// During stance, the wrist or ankle moves backward in keeper space by exactly
// the distance the body travels. Reversing the lift journey retraces each step.
function crawlContact(distance:number, offset:number, side:number, hand:boolean, floor:(x:number,z:number)=>number){
  const phase=(distance/stride+offset)%1;
  const t=T.MathUtils.clamp((phase-stanceFraction)/(1-stanceFraction),0,1);
  const lift=Math.sin(Math.PI*t)**2;
  const advance=T.MathUtils.smootherstep(t,0,1);
  const z=(hand ? .36 : -.245)+(stanceFraction*.5-phase+advance)*stride;
  // The fingers and knees clear the narrow door before the stance widens.
  // Derive the width from the landing position so a planted hand cannot drift.
  const outside=T.MathUtils.smootherstep(keeperCabinZ+distance+z,1.06,1.47);
  const width=hand ? .30+.31*outside : .175+.045*outside;
  const x=side*(width+.024*lift);
  const pitch=lift*Math.cos(Math.PI*t);
  const height=hand ? .024 : -.005;
  return {contact:v(x,floor(x,z)+height+lift*(hand ? .190 : .10),z),lift,pitch};
}

type KeeperSide={side:number;leg:Limb;support:KeeperArm;working:KeeperArm};

type HeldCanvas={roll:T.Group;lift:number;feed:number;release:number};
const pocket=v(-.16,.16,.123);
export class LiftKeeper {
  readonly root=new T.Group();
  readonly bones:{node:T.Mesh}[]=[];
  private readonly trunk:T.Mesh;
  private readonly cloth:KeeperCloth;
  private readonly head=keeperHead();
  private readonly sides:KeeperSide[]=[];
  constructor(){
    const {trunk,cloth}=keeperCoat();
    this.trunk=trunk;this.cloth=cloth;
    this.root.name="Lift keeper";
    this.trunk.name="Keeper coat";this.head.name="Keeper head";
    this.head.scale.setScalar(.66);
    this.trunk.add(this.head);this.root.add(this.trunk);
    for(const side of [-1,1]){
      const name=side<0?"left":"right";
      const leg={upperLength:.345,lowerLength:.327,
        upper:trouser(.345,.103,.078),lower:trouser(.327,.080,.048),end:keeperBoot()};
      leg.end.name=name+" keeper boot";
      this.root.add(leg.upper,leg.lower,leg.end);
      const arm=(pair:string,lengths:readonly [number,number,number],support:boolean)=>
        new KeeperArm(this.root,name+" "+pair,tailoredSleeve(lengths,support),keeperHand(side),lengths);
      this.sides.push({side,leg,support:arm("lower",[.41,.435,.462],true),
        working:arm("upper",[.455,.495,.525],false)});
    }
    for(const {leg,support,working} of this.sides){
      this.cloth.addLimb(leg.upper,leg.lower,.104);
      this.cloth.addLimb(leg.lower,leg.end,.072);
      this.cloth.addLimb(support.links[0],support.links[1],.085);
      this.cloth.addLimb(working.links[0],working.links[1],.10);
    }
    this.root.traverse(node=>{if(node instanceof T.Mesh)this.bones.push({node});});
  }

  coatPocket(out:T.Vector3){
    return this.trunk.localToWorld(out.copy(pocket));
  }

  // Work in the keeper's frame. The near spindle travels from the left
  // hand to the lapel. The other end swings across for the right hand.
  private gather({roll,lift,feed,release}:HeldCanvas){
    const near=roll.position.clone().sub(this.root.position);
    near.z-=.605;
    const mouth=pocket.clone().applyMatrix4(this.trunk.matrix);
    near.lerp(mouth,lift);
    const arc=Math.sin(lift*Math.PI);
    near.y+=.16*arc;
    near.z+=.31*arc;
    const yaw=.95*lift-.12*feed, pitch=-.065*lift-.17*arc+.06*feed;
    const axis=v(Math.sin(yaw)*Math.cos(pitch),Math.sin(pitch),Math.cos(yaw)*Math.cos(pitch));
    // Only the portion outside the coat remains visible. The opening
    // stays put while the guiding hand feeds the free end into it.
    const length=1.21*(1-feed);
    const radius=.132-.035*lift-.022*feed;
    roll.position.copy(this.root.position).add(near).addScaledVector(axis,length*.5);
    roll.quaternion.setFromUnitVectors(v(0,0,1),axis);
    roll.scale.set(radius,radius,Math.max(.001,length/1.21));
    const left=near.clone().add(v(-.018-.092*lift,.106+.034*lift,-.074+.113*lift));
    const right=near.clone().addScaledVector(axis,length*.83).add(v(.063,radius+.056,-.041));
    return [
      {wrist:left,hold:1-release,turn:lift*(1-release)},
      {wrist:right,hold:T.MathUtils.smootherstep(lift,.18,.78)*(1-release),turn:lift*(1-release)},
    ];
  }

  pose(time:number,distance:number,work:number,roll:number,presenting:number,
       floor:(x:number,z:number)=>number, retreating=false, canvas?:HeldCanvas){
    const progress=distance/keeperTravel, moving=Math.sin(Math.PI*progress);
    const carZ=keeperCabinZ+distance;
    const spread=T.MathUtils.smootherstep(carZ,.99,1.49);
    const tucked=1-spread;
    const shoulderLead=tucked*T.MathUtils.smootherstep(carZ,-.08,.54);
    const cycle=tau*distance/stride, transfer=Math.sin(cycle+.35)*moving;
    const labor=work*(1-presenting), direction=retreating?-1:1;
    const load=(.5-.5*Math.cos(2*cycle+.45))*moving;
    // Hips give under the newly planted palm, then travel past it. Counter-
    // rotation keeps the head watching the work through the shoulder swing.
    this.trunk.position.set((.081-.043*tucked)*transfer+(roll-.5)*.47*labor,
      .451-(.056-.035*tucked)*load-.037*labor+.007*Math.sin(2.1*time),
      -.113+.053*load*direction+.094*labor);
    this.trunk.rotation.set(.13+.17*load+.20*labor+.10*shoulderLead,
      -.17*transfer+(roll-.5)*.66*labor+.34*shoulderLead,-.094*transfer-(roll-.5)*.11*labor-.055*shoulderLead);
    // Straighten under the lifted roll, then lean over the pocket as the
    // right wrist pushes home. Keep both weight-bearing hands planted.
    const gather=canvas ? canvas.lift*(1-canvas.release) : 0;
    this.trunk.rotation.y-=.18*gather;
    this.trunk.rotation.x-=.08*gather;
    this.trunk.updateMatrix();
    const handles=canvas && this.gather(canvas);
    this.head.position.set(.011*transfer,.620,.240);
    this.head.rotation.set(-.11-.106*load+.32*labor+.023*Math.sin(1.51*time),
      .13*transfer+(roll-.5)*.73*labor+.12*presenting*Math.sin(.66*time)-.23*shoulderLead,.046*transfer);
    this.head.rotation.x+=.29*gather;
    this.head.rotation.y+=.18*gather;

    for(const {side,leg,support,working} of this.sides){
      const right=side===1;
      const foot=crawlContact(distance,right ? .15 : .65,side,false,floor);
      const hip=v(side*.128+.050*transfer+(roll-.5)*.15*labor,
        this.trunk.position.y+.009,-.126+.020*load);
      poseLimb(leg,hip,foot.contact,v(side*.69,.10,.93));
      leg.end.rotation.set(-.46*foot.pitch*direction,side*.23,.06*side*foot.lift);

      const palm=crawlContact(distance,right ? .50 : 0,side,true,floor);
      const mount=v(side*.238,.235,-.070).applyMatrix4(this.trunk.matrix);
      // A high outer elbow opens at load; the second joint recoils toward
      // the wrist as the hand releases. Only the fingers curl during transfer.
      support.pose(mount,palm.contact,v(side*1.03,.83,-.60),
        v(side*.85,-.26,.68),1.14+.68*palm.lift+.14*side*transfer,.48*palm.lift,tucked);
      support.hand.rotation.set(-.42*palm.pitch*direction,side*(.14+.16*palm.lift),side*.07*palm.lift);

      const socket=v(side*.305,.432,.014).applyMatrix4(this.trunk.matrix);
      // One hand gathers near the vest as the opposite wrist sweeps forward.
      const look=.5+.5*Math.sin(time*.85+.6), swing=Math.sin(cycle-.67)*moving*direction;
      const rest=right?v(.32,.464-.031*look,.45+.137*swing):
        v(.062+.065*look,.42+.090*look,.39-.12*swing);
      // Draw one wrist against the waistcoat and send the other through
      // first, leaving space for the lower palms to take the keeper's weight.
      rest.lerp(v(side*(right ? .22 : .18),right ? .49 : .50,
        (right ? .37 : .55+.08*shoulderLead)+.046*side*swing),tucked);
      const hand=rest.applyMatrix4(this.trunk.matrix);
      if(presenting){
        const show=.5+.5*Math.sin(time*.80-.43);
        const gesture=right?v(.45+.12*show,.49+.068*show,.70+.178*show):
          v(-.25-.054*look,.70+.103*look,.40+.066*look);
        hand.lerp(gesture,presenting);
      }
      const handoff=T.MathUtils.smootherstep(roll,right ? .31 : .47,right ? .51 : .69);
      const contact=right?handoff:1-handoff;
      // The active fingers ride the near roller spindle. The other hand holds
      // a fold, then lifts far enough to clear the incoming hand at the exchange.
      const canvasHand=v((roll-.5)*2.60+side*.018,.175+.093*(1-roll),.341);
      const waiting=right?v(.34,.46,.43):v(-.39,.30,.41);
      hand.lerp(waiting.lerp(canvasHand,contact),labor);
      const handle=handles?.[right ? 1 : 0];
      if(right && canvas)hand.lerp(v(-.08,.48,1.12),
        T.MathUtils.smootherstep(canvas.lift,0,.33)*(1-canvas.feed));
      if(handle)hand.lerp(handle.wrist,handle.hold);
      const lead=.13*side*swing;
      const grip=.34+.21*(right?look:1-look)+.34*labor*contact-.26*presenting*(right?1:0);
      working.pose(socket,hand,v(side*1.06,-.48+lead+.63*gather,-.31),
        v(-side*.16*spread,-.61,.86),1.94-.58*labor*contact+.23*side*swing+.13*look,
        handle ? T.MathUtils.lerp(grip,.95,handle.hold) : grip,-tucked);
      // The hand continues the diagonal of the final forearm. It pronates
      // to grip the spindle and opens sideways to present the reward.
      const forearm=hand.clone().sub(working.links[2].position).normalize();
      const aim=v(-side*.32,-.13+.29*presenting,.84).lerp(forearm,.58-.37*labor*contact).normalize();
      aim.lerp(v(-side*.22,0,1),.86*labor*contact).normalize();
      aim.lerp(v(side*.10,-.16,1),.72*tucked).normalize();
      if(handle)aim.lerp(right ? v(-.61,-.24,.74) : v(.84,-.49,.18),handle.turn).normalize();
      const back=v(side*(.40+.70*presenting),1-.76*presenting*(right?1:0),.04);
      const across=back.clone().cross(aim).normalize();
      working.hand.quaternion.setFromRotationMatrix(new T.Matrix4().makeBasis(across,aim.clone().cross(across),aim));
    }
    this.cloth.update(time,this.root,this.trunk,floor);
  }
}
