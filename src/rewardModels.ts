import * as T from "three";
import { scannedFace } from "./scannedFace";
import { enemyAtlas } from "./enemyAtlases";
import { cloud, type Splat } from "./splats";

const v=(x=0,y=0,z=0)=>new T.Vector3(x,y,z);
const up=v(0,1,0), tau=Math.PI*2;
type Shape=(a:number,t:number)=>T.Vector3;
type Dye=(a:number,t:number)=>number;

// All the samples of a rigid part share a draw call, including its seams,
// rivets and individual hairs. The thin axis of each surface follows its normal.
class Sculpture {
  constructor(private tile=-1,private readonly samples:Splat[]=[]){}
  oval(p:T.Vector3, r:T.Vector3, c:number, m=0, q?:T.Quaternion){
    this.samples.push({p:p.toArray(),s:r.toArray(),c,m,q,rough:m>.4?.32:.8});
  }
  stroke(a:T.Vector3,b:T.Vector3,w:number,c:number,depth=w,metal=0){
    const d=b.clone().sub(a);
    if(d.lengthSq()<1e-10)return;
    this.oval(a.clone().lerp(b,.5),v(w,d.length()*.54,depth),c,metal,
      new T.Quaternion().setFromUnitVectors(up,d.normalize()));
  }
  line(points:T.Vector3[],w:number,c:number,metal=0){
    for(let i=1;i<points.length;i++)this.stroke(points[i-1],points[i],w,c,w,metal);
  }
  sheet(shape:Shape,cols:number,rows:number,color:number|Dye,metal=0,tile=this.tile,chart?:(p:T.Vector3,t:number)=>[number,number,number]){
    for(let j=0;j<rows;j++)for(let i=0;i<cols;i++){
      const a=(i+.5)/cols,t=(j+.5)/rows,p=shape(a,t);
      const du=shape(a+.48/cols,t).sub(shape(a-.48/cols,t));
      const dv=shape(a,t+.48/rows).sub(shape(a,t-.48/rows));
      const w=du.length(),h=dv.length(),n=du.clone().cross(dv);
      if(n.lengthSq()<1e-14)continue;
      du.normalize();n.normalize();
      const q=new T.Quaternion().setFromRotationMatrix(new T.Matrix4().makeBasis(du,n.clone().cross(du),n));
      this.oval(p,v(.86*w,.86*h,Math.max(.001,.14*Math.min(w,h))),typeof color==="number"?color:color(a,t),metal,q);
      this.samples[this.samples.length-1].rewardChart=chart?chart(p,t):[a,t,tile===6?(Math.sin(tau*a)>.18?0:5):tile];
    }
  }
  mesh(){
    const mesh=cloud(this.samples);
    if(mesh.geometry.hasAttribute("rewardChart")){
      const mat=mesh.material as T.ShaderMaterial;
      mat.defines.REWARD_SURFACE=1;mat.uniforms.rewardAtlas=enemyAtlas("./keeper-materials.webp");
      mat.uniforms.tailorAtlas=enemyAtlas("./tailor-materials.webp");
    }
    return mesh;
  }
}

const textile={velvet:7,damask:8,deerskin:10,linen:11,calf:12} as const;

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
  const mesh=s.mesh();mesh.name="Feathered moccasin";return mesh;
}


const curve=(points:number[][])=>new T.CatmullRomCurve3(points.map(([x,y,z])=>v(x,y,z)));
const wool=0x413a3c, lapel=0x534448, fob=0xa18b59, ivory=0xd9cdb7;
function torso(){
  const s=new Sculpture(13);
  // Break the coat at its waist seam. The skirts flare around the hips;
  // the open fronts expose the pointed waistcoat and its separate facings.
  const ribs=curve([[.179,-.08,.123],[.172,.04,.116],[.179,.20,.132],[.211,.37,.156],
    [.245,.51,.143],[.267,.57,.119],[.202,.623,.101],[.098,.667,.083]]);
  const chest=(a:number,t:number)=>{
    const p=ribs.getPoint(t);
    return v(Math.sin(a)*p.x,p.y,Math.cos(a)*p.z+.018*Math.sin(Math.PI*t));
  };
  s.sheet((u,t)=>chest(.56+u*(tau-1.12),t),44,27,wool);
  for(const d of [-1,1]){
    const skirt=(u:number,t:number)=>{
      const a=d*(.52+u*(Math.PI-.555)+.27*t*(1-u));
      const fold=.019*t*Math.sin(a*10+.43)*Math.sin(u*Math.PI);
      return v(Math.sin(a)*(.177+.087*t+fold),.033-.495*t+.045*t*Math.cos(2*a),
        Math.cos(a)*(.119+.078*t+fold)-.061*t);
    };
    s.sheet(skirt,26,19,(u)=>u<.034?lapel:wool);
    s.line(Array.from({length:19},(_,i)=>skirt(i/18,1)),.0037,0x66606a);
    s.sheet((u,t)=>skirt(.012+.033*u,t).add(v(-d*.002,0,.005)),4,19,0x693643,0,textile.velvet);
  }
  const vest=(u:number,t:number)=>{
    const x=2*u-1, width=.154-.042*t, y=-.028+.60*t+.047*Math.abs(x);
    return v(x*width,y,.145+.032*Math.sin(t*Math.PI)-.046*x*x);
  };
  s.sheet(vest,24,27,0x926c40,0,textile.damask);
  const panel=(d:number,rows:number[][],color:number,tile=-1)=>{
    const inner=curve(rows.map(([x,,y,z])=>[d*x,y,z]));
    const outer=curve(rows.map(([,x,y,z])=>[d*x,y,z-.033]));
    s.sheet((u,t)=>inner.getPoint(t).lerp(outer.getPoint(t),u),10,22,color,0,tile);
  };
  for(const d of [-1,1]){
    panel(d,[[.017,.060,.12,.174],[.050,.126,.27,.184],[.079,.173,.44,.179],
      [.103,.194,.505,.164],[.108,.157,.517,.173],[.086,.173,.558,.162],[.067,.123,.625,.123]],
      lapel);
    s.line([v(d*.070,.616,.13),v(d*.106,.526,.176),v(d*.072,.40,.185),v(d*.020,.143,.175)],.0038,0x75646a);
    s.line([v(d*.095,.11,.148),v(d*.162,.121,.133)],.0055,0x372f30);
    s.line([v(d*.069,.488,.165),v(d*.136,.505,.148)],.0044,0x50444a);
    for(let i=0;i<2;i++)s.oval(v(d*.138,.18+i*.083,.135),v(.010,.010,.005),0x41404a,.25);
  }
  s.sheet((u,t)=>v((u-.5)*(.055+.129*t),.42+t*.226,.170-.032*t-.012*(2*u-1)**2),
    14,16,ivory,0,textile.linen);
  s.sheet((u,t)=>v((u-.5)*(.039+.032*(1-t)),.457+.143*t,.184-.022*t),9,12,0x572737,0,textile.velvet);
  s.oval(v(0,.590,.167),v(.029,.028,.022),0x692f3e);
  s.oval(v(0,.542,.185),v(.007,.008,.003),fob,.64);
  for(let i=0;i<5;i++)s.oval(v(.010,.058+.078*i,.165+.013*Math.sin(i*.75)),v(.008,.009,.005),0x766348,.38);
  const chain=curve([[.01,.306,.178],[.037,.246,.183],[.085,.215,.172],[.146,.246,.146]]);
  s.line(chain.getPoints(20),.0035,fob,.58);
  for(let i=0;i<16;i+=2){
    const p=chain.getPoint((i+.5)/16);s.oval(p,v(.004,.003,.003),0xc5ac76,.55);
  }
  s.sheet((u,t)=>{const a=tau*u,r=.088+.007*t;return v(Math.sin(a)*r,.621+.083*t-.024*Math.max(0,Math.cos(a)),Math.cos(a)*r+.013);},27,6,ivory,0,textile.linen);
  for(const d of [-1,1])panel(d,[[.007,.038,.596,.142],[.026,.067,.641,.127],[.049,.085,.681,.100]],ivory,textile.linen);
  return s.mesh();
}
function keeperHead(){
  const scan=scannedFace();
  // The scan faces -Z. Fit the hair and spectacle frames in that same space
  // before turning the entire assembly toward the canvas.
  const cols=56, rows=68, slices=64;
  const front=new Float32Array(cols*rows).fill(1);
  const scalp=new Float32Array(slices*rows);
  const row=(y:number)=>T.MathUtils.clamp(Math.round((y+.045)*210),0,rows-1);
  const col=(x:number)=>T.MathUtils.clamp(Math.round((x+.137)*200),0,cols-1);
  const sector=(a:number)=>T.MathUtils.euclideanModulo(Math.round(a*slices/tau),slices);
  const gaussian=(x:number)=>Math.exp(-x*x);
  for(const sample of scan){
    const [x,y,z]=sample.p, ax=Math.abs(x);
    // Hollow the cheeks below the zygoma and lower the jowl beside the chin.
    const cheek=gaussian((ax-.069)/.026)*gaussian((y-.095)/.039)*T.MathUtils.smoothstep(-z,.025,.10);
    sample.p=[x*(1-.083*cheek),y-.006*gaussian((ax-.066)/.038)*gaussian((y-.050)/.027),z+.011*cheek];
    const [sx,sy,sz]=sample.p,i=col(sx)+cols*row(sy);
    front[i]=Math.min(front[i],sz);
    const polar=sector(Math.atan2(sx,-sz))+slices*row(sy);
    scalp[polar]=Math.max(scalp[polar],Math.hypot(sx,sz));
    const r=sample.c>>16,g=(sample.c>>8)&255,b=sample.c&255;
    const underEye=gaussian((ax-.048)/.024)*gaussian((y-.13)/.009)*T.MathUtils.smoothstep(-z,.07,.11);
    const luma=.27*r+.59*g+.14*b;
    const browFold=gaussian((y-.176-.003*Math.cos(50*x))/.0021)
      + .75*gaussian((y-.186-.003*Math.cos(46*x))/.002);
    const cheekFold=gaussian((ax-.030-(.099-y)*.52)/.003)*gaussian((y-.082)/.026);
    const crease=(5*browFold+9*cheekFold)*T.MathUtils.smoothstep(-z,.06,.11);
    sample.c=(Math.round(.80*r+.20*luma+3-12*underEye-crease)<<16)
      |(Math.round(.86*g+.14*luma+3-13*underEye-crease)<<8)|Math.round(.89*b+.11*luma+3-9*underEye-crease);
  }
  const s=new Sculpture(-1,scan);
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
    // The moustache grows out of the upper lip; the tips droop beyond it.
    for(let i=0;i<23;i++){
      const u=i/22,seed=(i*.61803)%1;
      const path=Array.from({length:6},(_,j)=>{
        const t=j/5,x=d*(.004+.020*u+(.024+.015*u)*t);
        const y=.079+.005*seed+.003*u-(.011+.025*u)*t*t;
        return face(x,y).add(v(0,0,-.0018-.002*Math.sin(Math.PI*t)));
      });
      s.line(path,.0017,silver[(i+1)%5]);
    }
    const gaze=face(d*.047,.145);
    s.oval(gaze.clone().add(v(0,0,-.0008)),v(.012,.0035,.0014),0x8e8274);
    s.oval(gaze.clone().add(v(-.0004,0,-.0021)),v(.0039,.0033,.0013),0x342d26);
    s.oval(gaze.clone().add(v(-.0015,.0012,-.0035)),v(.001,.001,.0006),0xe6d8b6);
    const lens=gaze.clone().add(v(0,0,-.015));
    const rim=Array.from({length:31},(_,i)=>{
      const a=tau*i/30;
      return lens.clone().add(v(.023*Math.cos(a),.019*Math.sin(a),.004*d*Math.cos(a)));
    });
    s.line(rim,.0014,fob,.63);
  }
  s.line([face(-.024,.145).add(v(0,0,-.011)),face(0,.155).add(v(0,0,-.009)),
    face(.024,.145).add(v(0,0,-.011))],.0017,fob,.63);
  const head=s.mesh();head.rotation.y=Math.PI;
  head.scale.set(1.86,2.04,1.66);head.position.set(0,-.225,-.072);
  const socket=new T.Group();socket.add(head);return socket;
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
function tailoredLimb(length:number,r0:number,r1:number,kind:"sleeve"|"cuff"|"trouser"){
  const s=new Sculpture(13);
  const cuff=kind==="cuff", trousers=kind==="trouser";
  const surface=(u:number,t:number)=>{
    const a=tau*u;
    const drape=.005*Math.cos(a*5+t*2)+.004*Math.sin(24*t+a*1.6)*Math.sin(Math.PI*t);
    const r=T.MathUtils.lerp(r0,r1,t)+.009*Math.sin(Math.PI*t)+drape;
    const round=Math.pow(Math.max(0,1-(Math.max(0,Math.abs(2*t-1)-.82)/.18)**2),.49);
    return v(Math.cos(a)*r*round,t*(length+.064)-.032,Math.sin(a)*r*.87*round);
  };
  s.sheet(surface,24,19,(u,t)=>trousers?(Math.cos(u*tau*13)>.82?0x655e60:0x494550):cuff && t>.9?ivory:wool);
  if(cuff){
    s.sheet((u,t)=>surface(u,.914+.086*t).multiply(new T.Vector3(1.045,1,1.045)),24,4,ivory,0,textile.linen);
    for(let i=0;i<3;i++)s.oval(surface(.03,.72+.066*i),v(.007,.006,.006),0x817362,.33);
  }else if(trousers)s.line(Array.from({length:14},(_,i)=>surface(.25,i/13)),.0026,0x756f70);
  return s.mesh();
}
function glovedHand(side:number){
  const s=new Sculpture(textile.calf);
  s.sheet((u,t)=>{const a=u*tau,r=.021+.011*Math.sin(t*Math.PI);
    return v(r*Math.cos(a),.022*Math.sin(a),.079*t);},19,10,0x836b50);
  for(let i=0;i<4;i++){
    const x=(i-1.5)*.015,l=.05+.023*Math.sin((i+.5)*.8);
    const pts=[v(x,.001,.068),v(x*1.13,.004,.087),v(x*1.26,-.006,.079+l*.71),v(x*1.26,-.022,.08+l)];
    s.line(pts,.0064,0x947959);s.stroke(pts[2],pts[3],.0043,0x745b48);
  }
  s.line([v(-side*.018,0,.023),v(-side*.040,-.009,.054),v(-side*.043,-.021,.079)],.009,0x665040);
  return s.mesh();
}
function keeperBoot(){
  const s=new Sculpture(textile.calf);
  s.sheet((u,t)=>{const a=tau*u,z=-.062+.224*t,w=.065*Math.sin(Math.PI*t)**.47;
    return v(w*Math.cos(a),.026+Math.sin(a)*(Math.sin(a)>0?.075*(1-.54*t):.019),z);},22,19,0x4c3b32);
  return s.mesh();
}
export const keeperTravel = 1.70;
const stride = keeperTravel / 3;
const stanceFraction = .74;

// During stance, the wrist or ankle moves backward in keeper space by exactly
// the distance the body travels. Reversing the lift journey retraces each step.
function crawlContact(distance:number, offset:number, side:number, hand:boolean, floor:(x:number,z:number)=>number){
  const phase=(distance/stride+offset)%1;
  const t=T.MathUtils.clamp((phase-stanceFraction)/(1-stanceFraction),0,1);
  const lift=Math.sin(Math.PI*t)**2;
  const advance=T.MathUtils.smootherstep(t,0,1);
  const z=(hand ? .34 : -.31)+(stanceFraction*.5-phase+advance)*stride;
  // The fingers and knees clear the narrow door before the stance widens.
  // Derive the width from the landing position so a planted hand cannot drift.
  const outside=T.MathUtils.smootherstep(distance+z,.88,1.53);
  const width=hand ? .38+.16*outside : .205+.09*outside;
  const x=side*(width+.024*lift);
  const pitch=lift*Math.cos(Math.PI*t);
  const height=hand ? .024 : -.005;
  return {contact:v(x,floor(x,z)+height+lift*(hand ? .145 : .115),z),lift,pitch};
}

export class LiftKeeper {
  readonly root=new T.Group();
  private readonly trunk=torso();
  private readonly head=keeperHead();
  private readonly arms:Limb[]=[];
  private readonly legs:Limb[]=[];
  constructor(){
    this.root.name="Lift keeper";
    this.trunk.name="Keeper coat";
    this.head.scale.setScalar(.49);
    this.trunk.add(this.head);this.root.add(this.trunk);
    for(const d of [-1,1]){
      const side=d<0?"left":"right";
      const leg={upperLength:.432,lowerLength:.412,
        upper:tailoredLimb(.432,.100,.069,"trouser"),lower:tailoredLimb(.412,.071,.060,"trouser"),end:keeperBoot()};
      leg.end.name=side+" keeper boot";
      this.root.add(leg.upper,leg.lower,leg.end);this.legs.push(leg);
      for(let row=0;row<3;row++){
        const length=[.326,.625,.505][row],r=[.070,.065,.053][row];
        const arm={upperLength:length,lowerLength:length*.97,upper:tailoredLimb(length,r,r*.71,"sleeve"),
          lower:tailoredLimb(length*.97,r*.74,r*.46,"cuff"),end:glovedHand(d)};
        const pair=["upper","middle","lower"][row];
        arm.upper.name=side+" "+pair+" shoulder";
        arm.end.name=side+" "+pair+" hand";
        this.root.add(arm.upper,arm.lower,arm.end);this.arms.push(arm);
      }
    }
  }

  pose(time:number, distance:number, work:number, roll:number, presenting:number, unfold:number,
       floor:(x:number,z:number)=>number){
    const moving=Math.sin(Math.PI*distance/keeperTravel);
    const cycle=tau*distance/stride, transfer=Math.sin(cycle)*moving;
    const working=work*(1-presenting);
    const breath=.007*Math.sin(2.25*time);
    this.trunk.position.set(.047*transfer+(roll-.5)*.44*working,
      .527-.058*(1-unfold)-.024*working+.018*Math.sin(cycle*2)*moving+breath,
      -.088+.040*moving+.040*working);
    this.trunk.rotation.set(.085+.13*moving+.08*working+.05*(1-unfold),
      -.08*transfer+(roll-.5)*.48*working, -.058*transfer);
    this.trunk.updateMatrix();
    this.head.position.set(0,.787,.023);
    this.head.rotation.set(-.12-.12*moving+.22*working+.023*Math.sin(1.4*time),
      .11*Math.sin(.73*time)*presenting+.08*transfer,-.014+.03*transfer);

    for(let i=0;i<2;i++){
      const side=i?1:-1;
      const hip=v(side*.111,-.012,0).applyMatrix4(this.trunk.matrix);
      const foot=crawlContact(distance,i ? .20 : .70,side,false,floor);
      const leg=this.legs[i];
      poseLimb(leg,hip,foot.contact,v(side*.70,0,.88));
      leg.end.rotation.set(-.35*foot.pitch,side*.19,.045*side*foot.lift);

      for(let row=0;row<3;row++){
        const arm=this.arms[i*3+row];
        const socket=v(side*(.24-row*.030),.568-row*.151,.008-row*.039).applyMatrix4(this.trunk.matrix);
        if(row===1){
          const palm=crawlContact(distance,i ? .50 : 0,side,true,floor);
          // Brace the elbow back as the wrist takes weight, then fold it out
          // for fingertip clearance. The hand stays flat through the push.
          poseLimb(arm,socket,palm.contact,v(side*(.43+.32*unfold),.1,-.88));
          arm.end.rotation.set(-.43*palm.pitch,side*.13,side*.065*palm.lift);
          continue;
        }
        if(row===0){
          const proffer=side>0?presenting:0;
          const hand=v(side*(side<0 ? .14 : .29)+side*.113*proffer,
            .47-.045*proffer+.022*side*transfer,
            .24+.11*unfold+.15*proffer-.045*side*transfer).applyMatrix4(this.trunk.matrix);
          poseLimb(arm,socket,hand,v(side*.66,-.54,-.50));
          arm.end.rotation.set(-.18-.33*proffer,side*.27,-side*.19);
          continue;
        }

        const hand=v(side*(.25+.19*unfold),.16+.025*Math.cos(time*.83+side),
          .18+.055*side*transfer).applyMatrix4(this.trunk.matrix);
        const rollerX=(roll-.5)*2.60;
        hand.lerp(v(side<0?Math.min(rollerX,.08):Math.max(rollerX,-.08),.148,.49),working);
        poseLimb(arm,socket,hand,v(side*.80,.02,-.69));
        arm.end.rotation.set(.12+.30*working,side*.30,-side*.23);
      }
    }
  }
}
