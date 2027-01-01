import * as T from "three";
import { bindOf, bindTurn, cellOf, childrenOf, cyclopsFlesh, cyclopsHeights, cyclopsHinge, cyclopsLimbs, facing, fingerLength, fingerSpread, girth, mouthLine,
  navelAt, nippleAt, skinFront, toeAt, rise as smooth, type Follow, type Sample } from "./cyclopsBody";
import { CyclopsHair } from "./cyclopsHair";
import { cyclopsFinish, hideUniforms } from "./cyclopsSurface";
import { Sculpt, type TubeRing } from "./enemySurface";
import { forearmRoll } from "./cyclopsPosture";
import { growAlong } from "./hornSurface";
import { prepareSkinCells } from "./skinCells";
import { skinOf } from "./skeleton";
import { baked } from "./baked";
import { SkinJoints, skinSurfaces, slotOf } from "./solidSkin";
import { cloudShape, splatGeometry, splatMesh, type Splat } from "./splats";

// What the Mistaken Cyclops looks like, in metres. He faces +Z, his left is +X,
// and every limb hangs down from its joint. cyclopsBody.ts has the shape of his
// flesh. This paints it, grows his hair, and adds whatever is not flesh.
type Point=[number,number,number];
type Row=readonly number[];
const {sin,cos,abs,exp,max,min,PI,hypot,sign}=Math;
const lerp=T.MathUtils.lerp, clamp=T.MathUtils.clamp;
export { cyclopsEye, cyclopsHeights, cyclopsHinge, cyclopsLimbs, navelAt, nippleAt, socketAt } from "./cyclopsBody";
export const cyclopsPalm:Point=[0,-.40,.17];

const skin=new T.Color(0x75665a), pale=new T.Color(0x91806f), dusk=new T.Color(0x3c322d), socket=new T.Color(0x261b18);
const blush=new T.Color(0x86594c), rosy=new T.Color(0x5c352f), nail=0x7d6b50, ivory=0xa8916b, cloth=new T.Color(0x23263c);
const bone=new T.Color(0xc9ab72);

// A measurement between the rows of a table, each led by its height.
function between(rows:readonly Row[],h:number) {
  const last=rows.length-1;
  let i=0;
  while(i<last-1 && rows[i+1][0]<h)i++;
  const a=rows[i],b=rows[i+1],t=clamp((h-a[0])/(b[0]-a[0]),0,1);
  return a.map((_,k)=>lerp(a[k],b[k],t));
}
const mottle=(x:number,y:number,z:number)=>.5+.5*sin(x*7.1+2.1*sin(y*3.7))*cos(y*5.3-z*6.7+sin(x*4.9));
const flesh=(x:number,y:number,z:number,dark=0)=>skin.clone().lerp(pale,.36*mottle(x,y,z)).lerp(dusk,clamp(dark,0,1));

type Hide=Splat & {hide?:readonly [number,number,number,number]; follow?:Follow};
class Carving extends Sculpt {
  declare splats:Hide[];
  constructor(){super(new T.Vector3(1,1,1));}
  // Everything since `from` is made of this.
  finish(from:number,rough:number){for(let i=from;i<this.splats.length;i++){this.splats[i].rough=rough;this.splats[i].m=0;}}
  hide(rings:TubeRing[],around=16,along=rings.length*3,dark:(a:number,t:number)=>number=()=>0) {
    const from=this.splats.length;
    this.loft(rings,(a,t)=>flesh(cos(a),t*3,sin(a),dark(a,t)),around,along);
    this.finish(from,cyclopsFinish.hide);
  }
  form(rings:TubeRing[],color:T.ColorRepresentation,rough:number,around=8,along=rings.length*2) {
    const from=this.splats.length;
    this.loft(rings,(a,t)=>new T.Color(color).multiplyScalar(.93+.12*sin(a*3+t*17)*cos(t*11)),around,along);
    this.finish(from,rough);
  }
  bead(p:Point,s:Point,color:T.ColorRepresentation,rough:number=cyclopsFinish.hide,q=new T.Quaternion()) {
    this.splats.push({p,s,q,c:color,rough});
  }
}

// ---- Pigment. Elephants are grey over pink, and the grey wears thin where
// they are oldest: around the ears, down the trunk and over the chest.
const still=new T.Quaternion();
const paint=new T.Color();
function pigment({part,at:[x,y,z],n,shade}:Sample) {
  const ax=abs(x), color=paint.copy(skin).lerp(pale,.55*mottle(x,y,z));
  const worn=.5+.5*sin(x*3.1+1.7*sin(y*2.3+z*1.9))*sin(y*2.9+1.3*sin(x*2.2)), freckle=sin(x*31+3*sin(y*17))*sin(y*29+3*sin(z*19))*sin(z*27+2*sin(x*23));
  let pink=.10*worn, dark=0;
  if(/^(head|jaw|trunk)/.test(part)) {
    const hx=ax, hy=y-cyclopsHeights.head, hz=z-.10, front=smooth(hz,.12,.32);
    if(part.startsWith("trunk"))pink=.22+.34*worn;
    else {
      const e=hypot(hx/.41,(hy-.86)/.31), lip=hy-mouthLine(hx);
      pink=.20*worn+.30*front*exp(-(((hx-.34)/.2)**2+((hy-.35)/.25)**2));
      dark=max(dark,front*.96*(1-smooth(e,.80,1.18)));
      dark=max(dark,.45*exp(-(((hx-.52)/.07)**2+((hy-.86)/.2)**2)));
      const mouth=front*(1-smooth(hx,.34,.43));
      pink+=mouth*.55*exp(-((lip/.085)**2));
      dark=max(dark,mouth*.92*exp(-((lip/.016)**2)));
      dark=max(dark,.35*smooth(hy,1.15,1.45)*worn);
    }
  } else if(/^(hips|spine|chest)/.test(part)) {
    const [nx,nh]=nippleAt;
    pink+=.34*smooth(z,.3,.7)*exp(-(((ax-nx)/.5)**2+((y-nh-.1)/.42)**2))+.16*smooth(z,.6,1);
    dark=max(dark,.34*smooth(-z,.2,.55)*(.5+.5*worn));
    dark=max(dark,.9*smooth(z,.5,.8)*exp(-((x/.05)**2+((y-navelAt)/.05)**2)));
  } else if(/^(thigh|shin|foot)/.test(part)) {
    // Dust and mud, up to the knees.
    dark=max(dark,.62*(1-smooth(y,.05,.75+.25*worn))+.22*exp(-(((y-1.0)/.16)**2))*smooth(z,.05,.3));
  } else {
    dark=max(dark,.42*(1-smooth(y,1.5,2.7)));
    if(/^(hand|knuckles|fingertips|thumb)/.test(part)){pink+=.30*max(0,n.z);dark*=1-.7*max(0,n.z);}
  }
  pink*=1+.7*freckle;
  color.lerp(blush,clamp(pink,0,.85)).lerp(dusk,dark);
  // Dirt stays in the folds.
  return color.multiplyScalar(lerp(.40,1.04,smooth(shade,.15,.95))).clone();
}
function fleshOf(s:Carving,key:string) {
  const r=cellOf(key.replace("-right",""))*.98, turn=bindOf(key).turn, away=new T.Vector3();
  for(const sample of cyclopsFlesh().get(key) ?? []) {
    const {p,n,at,shade,follow}=sample;
    // Lay each one level around him, so that the brushwork runs around a limb.
    away.set(0,1,0).applyQuaternion(turn.clone().invert());
    const q=facing(n,away);
    s.splats.push({p:p.toArray(),s:[r,r,r*.20],q,c:pigment(sample),rough:cyclopsFinish.hide,m:0,hide:[...at,shade],follow});
  }
}

// ---- What is not flesh, joint by joint
function belt(s:Carving) {
  const y=cyclopsHeights.hips, first=s.splats.length;
  // The mawashi: a heavy band of cloth, folded lengthwise, and low in front.
  const middle=(a:number)=>2.03-.125*sin(a), rows=16, around=88;
  const waist=Array.from({length:around},(_,i)=>Array.from({length:7},(_,j)=>girth(i/around*2*PI,middle(i/around*2*PI)+(j/6-.5)*.44)));
  const reach=(a:number,t:number)=>{
    const u=((a/(2*PI))%1+1)%1*around,i=Math.floor(u)%around,f=u-Math.floor(u),v=clamp((t+.5)*6,0,5.999),j=Math.floor(v),g=v-j,next=(i+1)%around;
    return lerp(lerp(waist[i][j],waist[next][j],f),lerp(waist[i][j+1],waist[next][j+1],f),g);
  };
  s.shell(around,rows,(a,t)=>{
    const turn=lerp(-1.75,1.75,t), up=.5*sign(sin(turn))*abs(sin(turn))**.8;
    // It is pulled tight, so it bridges the hollows.
    const r=max(reach(a,up*.86),.6*reach(a,0)+.4*reach(a,-.3))+.012+.10*max(0,cos(turn))**.55-.010*cos(turn*10);
    return [cos(a)*r,middle(a)+up*.40-y,sin(a)*r];
  },(a,t)=>cloth.clone().multiplyScalar(.80+.30*cos(lerp(-1.75,1.75,t)*10)**2+.10*sin(a*31)*cos(a*13)));
  const front=reach(PI/2,0), rear=-reach(-PI/2,0);
  // It passes between the legs, and is tied behind.
  s.form([[0,-.02,front+.04,.20,.06],[0,-.24,front-.06,.19,.09],[0,-.44,.46,.18,.10],[0,-.64,.20,.18,.10],[0,-.75,.0,.18,.09],[0,-.65,-.22,.16,.09],[0,-.45,-.46,.12,.09],
    [0,-.18,rear-.03,.10,.07],[0,.10,rear-.07,.12,.06],[0,.22,rear-.08,.12,.05]],cloth,cyclopsFinish.cloth,12,26);
  s.form([[0,.33,rear-.06,.10,.05],[0,.28,rear-.11,.15,.07],[0,.15,rear-.13,.17,.08],[0,.0,rear-.12,.15,.075],[0,-.08,rear-.09,.09,.05]],
    cloth,cyclopsFinish.cloth,14,12);
  for(const k of [-1,1])s.form([[k*.04,.14,rear-.15,.09,.05],[k*.18,.18,rear-.16,.11,.055],[k*.33,.16,rear-.12,.09,.04],[k*.41,.13,rear-.07,.05,.03]],
    cloth,cyclopsFinish.cloth,10,10);
  s.finish(first,cyclopsFinish.cloth);
}
function nipples(s:Carving) {
  const y=cyclopsHeights.chest,[x,h]=nippleAt;
  for(const k of [-1,1]) {
    const on=(x:number,h:number)=>new T.Vector3(x,h-y,skinFront(x,h));
    const p=on(k*x,h),n=on(k*x+.05,h).sub(on(k*x-.05,h)).cross(on(k*x,h+.05).sub(on(k*x,h-.05))).normalize(),q=facing(n);
    for(let r=0;r<4;r++)for(let i=0;i<(r ? 5+r*4 : 1);i++) {
      const a=i*2.4+r,d=r*.030, at=on(k*x+cos(a)*d,h+sin(a)*d*.92);
      s.bead(at.addScaledVector(n,.004).toArray(),[.026,.025,.010],rosy.clone().lerp(skin,r===3 ? .45 : .08*(i%3)),undefined,q);
    }
    s.bead(p.addScaledVector(n,.018).toArray(),[.026,.026,.024],0x3d211c,undefined,q);
  }
}
// Flesh behind the skin, for where it is pulled thin.
function core(s:Carving,at:Point,size:Point){s.bead(at,size,dusk);}
function insideHead(s:Carving) {
  s.bead([0,.86,.06],[.34,.28,.22],socket);
  // The inside of the mouth, behind the lips.
  core(s,[0,.34,.12],[.40,.26,.34]);
  core(s,[0,.05,-.10],[.36,.30,.24]);
  s.bead([0,.03,.16],[.33,.10,.25],0x1a0b0a);
  // Skin gathers over the root of the trunk.
  for(let i=0;i<150;i++){const a=i*2.399,r=.42*Math.sqrt((i+.5)/150);s.bead([cos(a)*r,.86+sin(a)*r*.72,.30-.35*r*r],[.05,.05,.02],socket);}
}
function insideJaw(s:Carving) {
  const [,y,z]=cyclopsHinge;
  s.bead([0,-.045-y,.27-z],[.25,.05,.18],0x24100e);
  // Worn teeth.
  for(let i=-3;i<=3;i++){const x=i*.062;s.bead([x,.0-y-.4*x*x,.47-z-.9*x*x],[.027,.030,.020],0x7d6c4e,cyclopsFinish.horn);}
}
// One whole and curling, on his left. The other was snapped off long ago.
function tusks(s:Carving) {
  const whole:TubeRing[]=[[.19,.09,.36,.055,.055],[.235,.05,.52,.068,.068],[.30,-.015,.655,.068,.068],[.40,-.06,.765,.062,.062],[.515,-.045,.835,.052,.052],
    [.605,.035,.86,.040,.040],[.645,.135,.85,.027,.027],[.64,.22,.825,.012,.012],[.632,.25,.815,.003,.003]];
  s.form(whole,ivory,cyclopsFinish.horn,26,84);
  growAlong(s.splats,"horn",whole,t=>smooth(t,.35,1));
  const first=s.splats.length;
  s.form([[-.19,.09,.36,.055,.055],[-.235,.05,.52,.068,.068],[-.29,-.005,.63,.068,.068],[-.345,-.035,.70,.062,.066],[-.365,-.04,.72,.045,.05]],
    ivory,cyclopsFinish.horn,26,36);
  growAlong(s.splats.slice(first),"horn",[[-.19,.09,.36],[-.29,-.005,.63],[-.365,-.04,.72]],t=>.25*t);
  for(let i=0;i<7;i++){const a=i*.9;s.bead([-.36+.03*cos(a),-.04+.032*sin(a),.715+.018*sin(i*4)],[.02,.024,.022],i%2 ? 0x8c7450 : 0xb6a27a,cyclopsFinish.horn);}
}
function eye(s:Carving){const r=cyclopsLimbs.eye;s.bead([0,0,0],[r,r,r],0xffffff,.1);}
// A lid runs from corner to corner, and turns about the line between them.
function lid(s:Carving,k:number) {
  const r=cyclopsLimbs.eye+.014, rows=k>0 ? 13 : 9, far=k>0 ? 1.45 : 1.15;
  const point=(u:number,t:number)=>{
    const a=u*PI*.47, b=k*t*far, fat=r+(t<.12 ? .020*(1-t/.12) : 0)+.008*cos(t*21)*(1-abs(u));
    return new T.Vector3(fat*sin(a),fat*cos(a)*sin(b),fat*cos(a)*cos(b));
  };
  const n=22, frame=new T.Matrix4();
  for(let j=0;j<=rows;j++)for(let i=0;i<n;i++) {
    const u=(i+.5+(j%2)*.3)*2/n-1,t=j/rows;
    const x=point(u+1/n,t).sub(point(u-1/n,t)),y=point(u,t+.5/rows).sub(point(u,t-.5/rows)).multiplyScalar(k),w=x.length(),h=y.length();
    const out=new T.Vector3().crossVectors(x,y).normalize();x.normalize();y.crossVectors(out,x);
    const color=socket.clone().lerp(skin,.62*(1-t)+.10*cos(t*21)).lerp(blush,.45*(1-smooth(t,0,.12)));
    s.splats.push({p:point(u,t).toArray(),s:[max(.012,w*.95),max(.014,h*.98),.012],q:new T.Quaternion().setFromRotationMatrix(frame.makeBasis(x,y,out)),
      c:color,rough:cyclopsFinish.hide});
  }
}
// Wide above, with a lobe that hangs. Drawn for his left side.
function ear(s:Carving) {
  const out=new T.Vector3(.84,0,-.54),face=new T.Vector3(.54,0,.84),first=s.splats.length;
  for(const side of [1,-1])s.shell(40,11,(a,r)=>{
    if(side<0)a=-a;
    const c=cos(a),v=sin(a), wide=v>0 ? .205*(1-.10*v) : .205*(1+.42*v), tall=v>0 ? .33 : .40;
    const u=.155+r*wide*c+(v<0 ? .03*v*r : 0),y=r*tall*v;
    // A rolled rim, a ridge inside it, and the hollow by the ear hole.
    const rim=exp(-(((r-.90)/.10)**2))*smooth(u,.05,.16)*(1-.5*smooth(-y,.18,.34));
    const ridge=exp(-(((r-.56)/.12)**2))*smooth(u,.10,.18);
    const hollow=exp(-((((u-.09)/.085)**2)+((y+.05)/.12)**2));
    const lift=side>0 ? .058*rim+.026*ridge-.055*hollow+.04*u : -.034*(1-r**4)-.012+.04*u;
    return new T.Vector3(0,y,0).addScaledVector(out,u).addScaledVector(face,lift).toArray();
  },(a,r,p)=>{
    const [x,y]=p,rim=smooth(abs(r-.74),0,.10);
    return flesh(x,y,r,side<0 ? .25 : .62*(1-rim)+.8*exp(-((((x-.09)/.07)**2)+((y+.05)/.09)**2))).lerp(blush,.18);
  });
  s.finish(first,cyclopsFinish.hide);
}
// Two fingers and two nostrils at the end of the trunk.
function trunkTip(s:Carving) {
  const l=cyclopsLimbs.trunkLink, y=-l+.035;
  for(const k of [-1,1])s.bead([k*.030,y-.048,0],[.020,.012,.028],0x1a0c0b);
  s.hide([[0,y+.07,.030,.060,.045],[0,y-.01,.052,.054,.036],[0,y-.075,.080,.041,.030],[0,y-.135,.076,.026,.022],[0,y-.165,.060,.008,.008]],14,14);
  s.hide([[0,y+.07,-.030,.058,.045],[0,y-.01,-.052,.050,.034],[0,y-.062,-.070,.036,.026],[0,y-.105,-.064,.018,.016],[0,y-.12,-.056,.006,.006]],14,12);
}
// A nail that is thick, ridged and set into the skin.
function claw(s:Carving,at:Point,wide:number,tall:number,q=new T.Quaternion()) {
  const p=new T.Vector3(),turn=new T.Quaternion(),axis=new T.Vector3(0,1,0);
  for(let j=0;j<5;j++)for(let i=-3;i<=3;i++) {
    const a=i*.25,h=(j/4-.5)*tall*1.35;
    turn.copy(q).multiply(new T.Quaternion().setFromAxisAngle(axis,a));
    p.set(sin(a)*wide*1.3,h,(cos(a)-1)*wide*1.3+.012*sin(PI*(j+.5)/5)).applyQuaternion(q);
    s.bead([at[0]+p.x,at[1]+p.y,at[2]+p.z],[wide*.33,tall*.32,.009],new T.Color(nail).multiplyScalar(.52+.14*j/4),cyclopsFinish.horn,turn.clone());
  }
}
const about=new T.Vector3(0,1,0);
const behind=(x=0)=>new T.Quaternion().setFromAxisAngle(about,PI+x);
function fingernails(s:Carving) {
  fingerSpread.forEach((x0,i)=>{
    const up=cyclopsLimbs.knuckle*(1-fingerLength[i]),l=.33*fingerLength[i];
    claw(s,[x0*1.15,up-l*.88,-.050],.050,.058,behind());
  });
}
const thumbnail=(s:Carving)=>claw(s,[.205,-.45,-.005],.056,.064,behind(-.5));
function toenails(s:Carving) {
  const low=-cyclopsLimbs.ankle;
  for(let i=-2;i<=2;i++) {
    const [x,,z]=toeAt(i),a=i*.36;
    claw(s,[x+sin(a)*.112,low+.105,z+cos(a)*.122],.092,.105,new T.Quaternion().setFromAxisAngle(about,a).multiply(new T.Quaternion().setFromAxisAngle(new T.Vector3(1,0,0),-.12)));
  }
}
function tail(s:Carving,index:number) {
  const l=cyclopsLimbs.tailLink,at=(i:number)=>(index+i)/cyclopsLimbs.tailLinks,r=(t:number)=>.092*(1-t)**.8+.030+.13*exp(-((t/.10)**2));
  const rings:TubeRing[]=[];
  for(let i=0;i<=10;i++){const y=lerp(index ? .05 : .16,-l-.03,i/10),t=clamp(at(-y/l),0,1),w=r(t)*(1-.10*smooth(cos(y*76),.3,1));rings.push([0,y,0,w,w]);}
  s.hide(rings,16,20,(_a,t)=>.35*smooth(cos(lerp(index ? .05 : .16,-l-.03,t)*76),.3,1));
}

// ---- What hangs from the belt. Only the screen moves these.
export const panelAt:Point=[0,-.02,.93];
function panel(s:Carving) {
  s.form([[0,.06,-.04,.21,.05],[0,-.10,0,.225,.085],[0,-.28,-.01,.205,.09],[0,-.45,-.05,.15,.075],[0,-.57,-.11,.075,.05],[0,-.61,-.14,.02,.02]],
    cloth,cyclopsFinish.cloth,22,20);
}
function cords(s:Carving) {
  for(const [i,x] of [-.56,-.43,-.31,-.20,.20,.31,.43,.56].entries()) {
    const z=-.10*(x/.5)**2-.0, l=.60+.10*sin(i*2.7);
    s.form([[x,.03,z-.05,.019,.019],[x,-.12,z,.021,.021],[x+.012*sin(i*3),-l*.55,z+.004,.019,.019],[x+.02*sin(i*2),-l,z-.01,.017,.017],[x+.02*sin(i*2),-l-.05,z-.01,.004,.004]],
      new T.Color(0x232746),cyclopsFinish.cloth,6,14);
  }
}

// The outline of his skull, for the bone alone.
const headRows:readonly Row[]=[
  [-.30,.10,.16,.06],[-.26,.28,.38,.20],[-.16,.42,.51,.36],[-.02,.49,.555,.46],[.18,.535,.565,.55],[.45,.585,.555,.61],
  [.80,.622,.545,.645],[1.05,.615,.525,.63],[1.24,.55,.455,.56],[1.38,.42,.34,.44],[1.46,.26,.22,.29],[1.50,.06,.05,.07],
];
function headPoint(a:number,t:number,shrink:number):Point {
  // Pack the rows more closely over the crown and the chin.
  const y0=lerp(-.30,1.50,.5-.5*cos(PI*t)*.55-.225*(1-2*t)), [,w,f,b]=between(headRows,y0);
  const c=cos(a),s=sin(a),k=2/2.3, x=(w-shrink)*sign(c)*abs(c)**k, front=smooth(s,.08,.45), top=smooth(y0,1.02,1.4);
  return [x,y0+top*(.075*exp(-(((abs(x)-.27)/.20)**2))-.035*exp(-((x/.12)**2))),((s>0 ? f : b)-shrink)*sign(s)*abs(s)**k-top*front*.03*exp(-((x/.09)**2))];
}
// ---- What was in there all along: the skull of an elephant
function skull(s:Carving) {
  const first=s.splats.length, hole=(x:number,y:number)=>hypot(x/.33,(y-.84)/.25);
  s.shell(64,54,(a,t)=>{
    const p=headPoint(a,t,.075);
    const [x,y,z]=p;
    if(z>0) {
      // One great opening in the middle, and the tubes of the tusks below it.
      p[2]=min(z,.47)-.42*(1-smooth(hole(x,y),.55,1.0));
      p[2]+=.06*exp(-(((hole(x,y)-1.16)/.18)**2))+.10*exp(-((((abs(x)-.22)/.11)**2)+((y-.24)/.26)**2))-.08*exp(-((x/.07)**2))*(1-smooth(y,.3,.55));
    }
    // The true eyes were small, and far to the sides.
    p[0]-=sign(x)*.17*exp(-((((y-.50)/.13)**2)+((z-.16)/.14)**2));
    if(y<-.02)p[1]=lerp(y,-.02,.75);
    return p;
  },(_a,_t,[x,y,z])=>{
    const crack=max(0,sin(x*37+4*sin(y*9))*sin(y*31+3*sin(x*11)));
    const color=bone.clone().multiplyScalar(.86+.20*mottle(x*2,y*2,z*2)).lerp(new T.Color(0x6d5740),.7*crack**6+.25*(1-smooth(y,0,.3)));
    if(z>-.1)color.lerp(new T.Color(0x140d0a),.96*(1-smooth(hole(x,y),.70,1.02)));
    return color.lerp(new T.Color(0x1d130e),.9*exp(-((((y-.50)/.10)**2)+((z-.16)/.11)**2))*smooth(abs(x),.3,.4));
  });
  s.bead([0,.70,-.12],[.42,.50,.40],0x3a2d22);
  s.finish(first,cyclopsFinish.bone);
}

const numbered=<K extends string>(name:K,count:number,shape:(s:Carving,i:number)=>void)=>
  Object.fromEntries(Array.from({length:count},(_,i)=>[name+i,(s:Carving)=>shape(s,i)])) as Record<`${K}${number}`,(s:Carving)=>void>;
const shapes:Record<string,(s:Carving)=>void>={
  hips:belt,chest:nipples,head:insideHead,jaw:insideJaw,tusks,skull,eye,upperLid:s=>lid(s,1),lowerLid:s=>lid(s,-1),ear,
  [`trunk${cyclopsLimbs.trunkLinks-1}`]:trunkTip,fingertips:fingernails,thumb:thumbnail,foot:toenails,
  ...numbered("tail",cyclopsLimbs.tailLinks,tail),panel,cords,
};
export type CyclopsPart=string;

// Each part is carved once. The rules measure the same skin that is drawn.
// `node` is what the screen hangs from the joint, and `node.children` whatever
// is not hide.
const templates=new Map<string,{skin:T.BufferGeometry;node:T.Mesh}>();
const keyOf=(name:CyclopsPart,side:number)=>side<0 ? name+"-right" : name;
function template(name:CyclopsPart,side:number) {
  const key=keyOf(name,side);
  const known=templates.get(key);
  if(known)return known;
  const {skin,hide,extra,shadow}=baked("cyclops/"+key,()=>carve(name,side,key));
  prepareSkinCells(skin);
  const loose=extra ? splatPart(name,key,extra) : undefined;
  let node=loose;
  if(hide) {
    prepareSkinCells(hide);
    node=splatMesh(hide,true);
    const material=node.material as T.ShaderMaterial;
    if(name==="head"||name==="jaw"||name==="neck")material.side=T.DoubleSide;
    Object.assign(material.defines,{CYCLOPS_HIDE:1,SOLID_SKIN:1,...name.startsWith("trunk") && {CYCLOPS_TRUNK:1}});
    material.transparent=false;
    if(loose)node.add(loose);
    node.userData.shadow=shadow;
  }
  node!.name="cyclops-"+key;
  const made={skin,node:node!};
  templates.set(key,made);
  return made;
}
function carve(name:CyclopsPart,side:number,key:string) {
  const sculpt=new Carving();
  shapes[name]?.(sculpt);
  // The other side is a mirror image. Reflect the samples and not the mesh.
  if(side<0)for(const splat of sculpt.splats) {
    splat.p=[-splat.p[0],splat.p[1],splat.p[2]];
    const {q}=splat;
    if(q)splat.q=new T.Quaternion(q.x,-q.y,-q.z,q.w);
  }
  const loose=sculpt.splats.slice(), hide=skinSurfaces(pigment).get(key);
  if(hide)fleshOf(sculpt,key);
  const {splats}=sculpt;
  // His shadow needs far fewer of them.
  const thin=8, wide=Math.sqrt(thin)*1.05;
  return {
    skin:splatGeometry(splats), hide, extra:loose.length ? splatShape(key,loose) : undefined,
    shadow:hide && splatGeometry([...loose,...splats.slice(loose.length).filter((_,i)=>i%thin===0).map(s=>({...s,s:[s.s[0]*wide,s.s[1]*wide,s.s[2]*wide] as Point}))]),
  };
}
// Whatever is not hide: cloth, horn, his eye, and what is inside him.
function splatShape(key:string,splats:Hide[]) {
  const geometry=cloudShape(splats);
  // Where each sample was on him before he moved, and which other joint pulls it.
  const at=bindOf(key), spot=new T.Vector3(), undo=new T.Quaternion(), turned=new T.Quaternion();
  const add=(name:string,size:number,value:(s:Hide)=>readonly number[])=>
    geometry.setAttribute(name,new T.InstancedBufferAttribute(Float32Array.from(splats.flatMap(s=>value(s) as number[])),size));
  add("hideAt",4,({hide,p})=>hide ?? (at ? [...spot.fromArray(p).applyQuaternion(at.turn).add(at.at).toArray(),1] : [p[0]+3.7*key.length,p[1],p[2],1]));
  // How fast that pull changes across the sample, along either side of it.
  add("jointFollow",4,({follow,q})=>{
    if(!follow)return [0,0,0,0];
    undo.copy(q!).invert();
    if(at)undo.multiply(turned.copy(at.turn).invert());
    spot.set(...follow.slope).applyQuaternion(undo);
    return [follow.slot,follow.weight,spot.x,spot.y];
  });
  return geometry;
}
function splatPart(name:CyclopsPart,key:string,geometry:T.BufferGeometry) {
  const mesh=splatMesh(geometry,true), {defines}=mesh.material;
  defines.CYCLOPS_HIDE=1;
  mesh.name="cyclops-"+key;
  if(name==="eye")defines.CYCLOPS_EYE=1;
  return mesh;
}
export const cyclopsSkin=(name:CyclopsPart,side=1)=>skinOf(template(name,side).skin);

const unbent=()=>({jointTurns:{value:Array.from({length:4},()=>new T.Vector4(0,0,0,1))},jointPivots:{value:Array.from({length:4},()=>new T.Vector3())}});
export class CyclopsSculpt {
  readonly root=new T.Group();
  readonly bones:{node:T.Mesh}[]=[];
  private readonly materials:T.ShaderMaterial[]=[];
  private readonly joints=new Map<string,{node:T.Mesh;turns:T.Vector4[];roll:{value:number};uniforms:Record<string,T.IUniform>}>();
  private readonly hair:CyclopsHair[]=[];
  // The wear of time, on everything that isn't bone, and later on his skull.
  readonly decay={value:0};
  readonly boneDecay={value:0};
  readonly eye={cyclopsGaze:{value:new T.Vector4(0,0,1,.38)},cyclopsSight:{value:new T.Vector2(1,0)},eyeGlow:{value:new T.Color(0,0,0)}};

  // Where every joint is, for his hide, and how his fat hangs from them.
  private readonly palette=new SkinJoints();
  private readonly soft={softAt:{value:Array.from({length:7},()=>new T.Vector4(0,-99,0,1))},softSway:{value:Array.from({length:7},()=>new T.Vector3())}};
  private readonly carriers=new Map<string,T.Object3D>();

  part(name:CyclopsPart,side=1) {
    const key=keyOf(name,side), {node:first}=template(name,side), node=first.clone(), bind=bindOf(key);
    // A clone only has a copy in words of this.
    node.userData=first.userData;
    const {jointTurns,jointPivots}=unbent(), turns=jointTurns.value, pivots=jointPivots.value;
    childrenOf[key]?.forEach((child,i)=>pivots[i+1].copy(bindOf(child).at).sub(bind.at).applyQuaternion(bind.turn.clone().invert()));
    const bent={jointTurns,jointPivots,hideTurn:{value:bind ? bind.turn : still},forearmRoll:{value:0}};
    // What hangs from another joint comes later, so these are all this part's own.
    for(const mesh of [node,...node.children] as T.Mesh[]) {
      const source=mesh.material as T.ShaderMaterial, material=source.clone();
      material.uniforms={...source.uniforms,...hideUniforms(),...bent};
      if(material.defines.SOLID_SKIN)Object.assign(material.uniforms,this.soft,{skinJoints:{value:this.palette.texture},ownJoint:{value:slotOf(key)}});
      material.uniforms.decay=name==="skull" || name==="tusks" ? this.boneDecay : this.decay;
      if(name==="eye")Object.assign(material.uniforms,this.eye);
      mesh.material=material;
      this.materials.push(material);
    }
    if(bind) {
      this.joints.set(key,{node,turns,roll:bent.forearmRoll,uniforms:bent});
      this.carriers.set(key,node);
    }
    this.bones.push({node});
    this.root.add(node);
    return node;
  }
  // Tell the skin on either side of every joint how far that joint has turned.
  bend() {
    for(const [key,{node,turns}] of this.joints) {
      const {parent}=bindOf(key), above=parent && this.joints.get(parent);
      if(!above)continue;
      const q=bindTurn(key).invert().premultiply(node.quaternion);
      if(q.w<0)q.set(-q.x,-q.y,-q.z,-q.w);
      above.turns[childrenOf[parent!].indexOf(key)+1].set(q.x,q.y,q.z,q.w);
      // The same turn undone, in the frame of this joint.
      let undone=node.quaternion.clone().invert().multiply(bindTurn(key));
      if(key.startsWith("hand")) {
        // His forearm rolls along its whole length, so only the bend of the
        // wrist is left for the wrist.
        const roll=forearmRoll(node.quaternion), rolled=new T.Quaternion().setFromAxisAngle(about,roll);
        above.roll.value=roll;
        q.copy(node.quaternion).multiply(rolled.clone().invert());
        if(q.w<0)q.set(-q.x,-q.y,-q.z,-q.w);
        above.turns[childrenOf[parent!].indexOf(key)+1].set(q.x,q.y,q.z,q.w);
        undone=node.quaternion.clone().invert().multiply(rolled);
      }
      if(undone.w<0)undone.set(-undone.x,-undone.y,-undone.z,-undone.w);
      turns[0].set(undone.x,undone.y,undone.z,undone.w);
    }
  }
  // Once every joint is where it belongs in the world.
  lay() { this.palette.read(this.carriers); }
  // Grow the hair of one part, on the mesh that wears its skin.
  hairOn(node:T.Mesh,part:string) {
    const hair=new CyclopsHair(part,this.joints.get(part)?.uniforms ?? unbent(),this.decay,cyclopsLimbs.tailLink);
    node.add(hair.mesh);
    this.hair.push(hair);
    return hair;
  }
  // Fat that swings: the middle of each place and how far it reaches, as he was
  // modelled, and how far it has swung in the world.
  soften(at:readonly T.Vector4[],by:readonly T.Vector3[]){this.soft.softAt.value=[...at];this.soft.softSway.value=[...by];}
  // The same in the frame of one joint, for the hair and the cloth on it.
  loosen(part:string,at:readonly T.Vector4[],by:readonly T.Vector3[]) {
    const {node,uniforms}=this.joints.get(part)!;
    Object.assign(uniforms,{fleshAt:{value:at},fleshSway:{value:by}});
    for(const {material} of node.children as T.Mesh<T.BufferGeometry,T.ShaderMaterial>[]) if(material?.defines?.CYCLOPS_HIDE) {
      material.defines.LOOSE_FLESH=1;
      Object.assign(material.uniforms,uniforms);
    }
  }
  // The shapes stay for the next one, as the rules keep theirs.
  dispose() {
    this.root.removeFromParent();
    for(const material of this.materials)material.dispose();
    for(const hair of this.hair)hair.dispose();
    this.palette.texture.dispose();
  }
}
