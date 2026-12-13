import * as T from "three";
import { orbitalSculpt } from "./chimeraEyes";
import type { EnemyPart, Sculpt, TubeRing } from "./enemySurface";
import { jackalCoatFlow } from "./jackalCoat";

type V = [number,number,number];
const {sin,cos,exp,abs,PI} = Math;
const smooth=T.MathUtils.smoothstep;
const bell=(d:number,width:number)=>exp(-((d/width)**2));
const soot=0x24232a, hide=0x463a3b, bruise=0x39232a;
const palate=0x260f16, lip=0x281a21;
export const jackalOrbit={place:[.102,.201,-.237],normal:[.29,.07,-.95],radius:.057,lidHeight:.81,lidTilt:.21};
export const jackalNeck:V=[0,.928,-.073], jackalChin:V=[0,.23,-.199];
export const jackalHinge:V=[0,.047,-.137];
export function jackalEarSocket(side:number):V { return [side*.144,.352,.021]; }
export function jackalSculpted(part:string) {
  return part==="spine" || part==="neck" || part==="head" || part==="ear" || part==="jaw";
}

// The costal arch, sockets and pinnae need folds and hollows within one
// continuous surface. Sample both tangents on the displaced skin itself.
function shell(s:Sculpt,around:number,along:number,shape:(a:number,t:number)=>V,
  color:(a:number,t:number,p:V)=>T.Color) {
  const half=PI/around, dt=.5/along, frame=new T.Matrix4();
  const point=(a:number,t:number)=>new T.Vector3(...shape(a,T.MathUtils.clamp(t,0,1)));
  for(let j=0;j<along;j++)for(let i=0;i<around;i++){
    const a=(i+.31*(j%2))*2*half,t=(j+.5)/along;
    const u=point(a+half,t).sub(point(a-half,t)),v=point(a,t+dt).sub(point(a,t-dt));
    const w=u.length(),h=v.length();
    const n=new T.Vector3().crossVectors(v,u).normalize();
    u.normalize();v.crossVectors(n,u);
    const p=shape(a,t);
    s.splats.push({p,q:new T.Quaternion().setFromRotationMatrix(frame.makeBasis(u,v,n)),
      s:[w*.92,h*.93,.0012+.092*Math.min(w,h)],c:color(a,t,p)});
  }
}

// Part the short black coat at the temples and along the spine. Leave
// the front of the chest, cheeks and throat bare between ragged borders.
function hackles(s:Sculpt,part:EnemyPart) {
  const count=s.splats.length, n=new T.Vector3(),u=n.clone(),v=n.clone(),p=n.clone();
  let seed=count;
  const rand=()=>((seed=Math.imul(seed,1664525)+1013904223>>>0)/4294967296);
  const head=part==="head", neck=part==="neck";
  for(let i=0;i<count;i++){
    const sample=s.splats[i];
    if(!sample.q || sample.s[2]>.013)continue;
    p.fromArray(sample.p);n.set(0,0,1).applyQuaternion(sample.q);
    const crest=smooth(p.y,head ? .22 : .59,head ? .43 : .99);
    const edge=head ? p.z+.166+.046*crest : neck ? p.z+.13 : p.z+.06*crest;
    if(edge<.043*rand() || n.z<-.49 || rand()>.42+.48*crest)continue;
    jackalCoatFlow(v,head?"head":"spine",p,n);
    if(head && crest>.41)v.y+=crest*.59;
    u.crossVectors(v,n).normalize();
    const length=(head ? .127 : neck ? .175 : .125+.123*crest)*(.44+.53*rand());
    v.addScaledVector(u,.41*(rand()-.5)).addScaledVector(n,.085+.23*rand()).normalize();
    u.crossVectors(v,n).normalize();n.crossVectors(u,v);
    s.splats.push({p:p.addScaledVector(v,length*.44).toArray(),s:[.0049+.006*rand(),length*.52,.0017],
      q:new T.Quaternion().setFromRotationMatrix(new T.Matrix4().makeBasis(u,v,n)),
      c:rand()<.78?0x24232b:0x393842,fiber:true});
  }
}

function thorax(s:Sculpt) {
  // Width, depth and sagittal offset from pelvis to nape. The barrel hangs
  // forward below very high shoulder blades, over a hollow, twisted waist.
  const sections=new T.CatmullRomCurve3([
    [.242,.20,0],[.244,.19,.013],[.218,.172,.035],[.298,.222,.025],
    [.363,.271,.009],[.395,.293,.018],[.424,.264,.039],[.39,.206,.076],
    [.255,.168,.077],[.095,.082,.055],
  ].map(p=>new T.Vector3(...p)),false,"catmullrom",.43);
  shell(s,64,61,(a,t)=>{
    const r=sections.getPoint(t), y=1.27*t-.133;
    const flank=abs(sin(a)), front=Math.max(0,cos(a)), back=Math.max(0,-cos(a));
    const ribs=bell(y-.571,.153)*smooth(flank,.21,.79)*(1-smooth(a,1.9,2.7)*smooth(2*PI-a,1.9,2.7));
    const rib=cos(75*(y+.145*flank-.035*sin(a))+.49*sin(4*a));
    const blade=bell(flank-.64,.22)*bell(y-.87+.08*sin(a),.22)*back;
    const depth=.012*ribs*rib+.064*blade+.022*bell(y-.78+.07*flank,.119)*front;
    const sternum=.019*bell(flank,.115)*front*bell(y-.69,.28);
    const spine=.042*bell(flank,.147)*back*(.69+.31*cos(y*69));
    return [sin(a)*(r.x+depth)+.024*sin(6*t)*sin(PI*t),y,
      r.z-cos(a)*(r.y+depth)-sternum+spine+.047*front*bell(y-.34-.116*front,.106)];
  },(a,t,[x,y,z])=>{
    const bare=(1-smooth(z+.053*sin(y*19+x*6),-.10,.09))*smooth(y,.085,.38);
    const rib=cos(75*(y+.145*abs(sin(a))-.035*sin(a))+.49*sin(4*a));
    return new T.Color(soot).lerp(new T.Color(0x7b6054),bare*(.64+.17*sin(a*4-t*6)+.15*cos(t*34+3*a)))
      .multiplyScalar(.84+.27*bell(y-.58,.171)*rib+.16*sin(32*x+y*12));
  });
  for(const side of [-1,1]){
    const x=(d:number)=>side*d;
    // Scapular ridge, collar bone and the two obliques that tether the
    // last ribs to the pelvis. One shoulder rides higher than the other.
    s.loft([[x(.03),.97,.12,.085,.08],[x(.17),.99,.116,.102,.114],
      [x(.304),.952+.027*side,.088,.122,.133],[x(.413),.86,.015,.093,.094]],0x373239,18,13);
    s.loft([[0,.791,-.246,.012,.014],[x(.10),.823,-.225,.028,.024],
      [x(.244),.878,-.132,.03,.028],[x(.326),.898+.019*side,.023,.043,.046]],0x60504c,12,15);
    s.loft([[x(.29),.584,-.096,.032,.039],[x(.235),.428,-.087,.041,.037],
      [x(.186),.218,-.079,.033,.026],[x(.109),.022,-.134,.008,.011]],hide,11,13);
  }
  hackles(s,"spine");
}

function throat(s:Sculpt) {
  s.loft([[0,-.134,.122,.24,.173],[0,.045,.05,.226,.21],[0,.175,-.043,.178,.196],
    [0,.267,-.141,.165,.162],[0,.333,-.204,.119,.105]],(a,t)=>new T.Color(soot)
      .lerp(new T.Color(0x72524b),smooth(sin(a),-.17,.72)*(.62+.23*cos(t*37))),32,22);
  for(const k of [-1,1]){
    s.loft([[k*.041,-.137,-.064,.022,.024],[k*.09,.013,-.115,.027,.023],
      [k*.12,.133,-.156,.029,.021],[k*.137,.269,-.259,.019,.016]],0x544241,12,13);
  }
  hackles(s,"neck");
}

function skull(s:Sculpt) {
  // A high human forehead and hollow temples over a narrow sagittal crest.
  const sections=new T.CatmullRomCurve3([
    [.067,.102,-.055],[.158,.184,-.038],[.205,.209,-.046],[.236,.21,-.064],
    [.206,.219,-.044],[.218,.234,-.038],[.194,.208,.003],[.134,.14,.015],[.014,.012,.03],
  ].map(p=>new T.Vector3(...p)),false,"catmullrom",.43);
  shell(s,52,38,(a,t)=>{
    const r=sections.getPoint(t),y=.527*t-.051,x=sin(a)*r.x;
    const orbit=bell(abs(x)-.108,.072)*bell(y-.21,.066);
    const brow=bell(y-.258-.24*abs(x),.052);
    const fold=bell(abs(x)-.031,.02)*bell(y-.318,.101);
    const furrow=bell(y-.346-.24*abs(x),.073)*sin(211*(y-.23*abs(x))+.21*sin(a*18));
    return [x,y,r.z-cos(a)*(r.y+(.033*brow+.016*fold-.049*orbit+.006*furrow)*smooth(cos(a),.22,.8))];
  },(a,t,[x,y,z])=>new T.Color(soot).lerp(new T.Color(0x71584d),
    (1-smooth(z+.037*sin(x*27+y*14),-.24,.014))*(.65+.19*cos(29*x+sin(28*t))+.1*cos(31*t))));
  // The bridge grows directly from between the eyes. The nose is much
  // narrower than the cheek arches, with a deeply split, drawn-up lip.
  s.loft([[0,.24,-.226,.06,.061],[0,.183,-.279,.052,.074],
    [0,.116,-.383,.079,.092],[0,.086,-.486,.071,.081],
    [0,.084,-.545,.065,.063],[0,.082,-.569,.047,.038]],
    (a,t)=>new T.Color(0x71544b).lerp(new T.Color(0x27252b),.23+.49*t+.15*cos(4*a)),22,26);
  s.loft([[0,.088,-.513,.074,.047],[0,.103,-.553,.083,.048],[0,.093,-.578,.075,.038],
    [0,.083,-.59,.031,.024]],0x19171d,18,9);
  s.loft([[0,.05,-.162,.161,.069],[0,.055,-.269,.126,.038],[0,.033,-.393,.098,.025],
    [0,.026,-.503,.086,.02],[0,.033,-.54,.048,.012]],palate,18,12);
  for(const k of [-1,1]){
    const x=(d:number)=>d*k;
    const sneer = k === 1 ? .019 : 0;
    s.loft([[x(.021),.271,-.277,.022,.023],[x(.071),.251,-.263,.028,.031],
      [x(.146),.254+sneer,-.221,.033,.034],[x(.212),.267,-.141,.026,.028],
      [x(.20),.229,-.052,.01,.022]],0x594642,13,16);
    s.loft([[x(.064),.116,-.264,.027,.026],[x(.137),.126,-.217,.046,.039],
      [x(.208),.159,-.127,.031,.037],[x(.218),.19,-.01,.013,.017]],0x654b44,14,14);
    // Draped skin runs from the lower eyelid to the corner of the jaw.
    // Sink the infraorbital groove between the cheek and the nasal bridge.
    const arch=.016*k;
    s.loft([[x(.119),.126,-.131,.085,.056],[x(.103),.097,-.239,.068,.066],
      [x(.078),.084,-.343,.051,.067],[x(.075),.068+arch,-.434,.04,.053],
      [x(.049),.048,-.516,.046,.053],[x(.023),.039,-.555,.022,.029]],
      (a,t)=>new T.Color(0x55413c).lerp(new T.Color(0x241f26),.38+.36*t+.19*cos(a*2)),16,16);
    s.loft([[x(.018),.094,-.588,.012,.012],[x(.044),.109,-.586,.019,.015],
      [x(.068),.108,-.568,.009,.008]],0x06060b,10,7);
    s.loft([[x(.013),.106,-.585,.008,.009],[x(.04),.124,-.58,.011,.012],
      [x(.068),.118,-.563,.007,.007],[x(.077),.095,-.55,.003,.003]],0x352e33,8,8);
    s.loft([[x(.17),.005,-.132,.022,.029],[x(.143),-.012,-.234,.019,.028],
      [x(.112),.002+arch,-.361,.02,.025],[x(.093),.017+arch,-.449,.018,.019],
      [x(.075),.005,-.514,.018,.023],[0,.008,-.548,.016,.023]],lip,11,17);
    for(let i=0;i<3;i++){
      const y=.146-i*.018;
      s.loft([[x(.045),y+.042,-.289,.004,.003],[x(.071),y,-.285,.008,.009],
        [x(.115),y-.009,-.253,.009,.007],[x(.18),y+.019,-.187,.003,.004]],
        i===1?0x3b2828:0x705248,8,9);
    }
    s.loft([[x(.022),.243,-.283,.008,.012],[x(.031),.287,-.283,.01,.013],
      [x(.044),.328,-.254,.008,.009],[x(.071),.369,-.181,.004,.004]],0x5f453d,8,12);
    s.loft([[x(.074),.149,-.294,.004,.005],[x(.096),.134,-.32,.006,.009],
      [x(.10),.12,-.35,.006,.007],[x(.099),.095,-.39,.003,.005]],0x745244,8,10);
    // Pulled-back cheek over a visible masseter and a torn corner of the lip.
    for(let i=0;i<4;i++){
      const u=i/3;
      s.loft([[x(.198-.03*u),.116,.016-.124*u,.009,.009],
        [x(.19-.027*u),.072,-.093-.119*u,.016,.013],
        [x(.153-.04*u),.048-.01*u,-.246-.075*u,.007,.007]],i%2?bruise:0x69403d,7,8);
    }
  }
  teeth(s,false);
  hackles(s,"head");
  s.splats.push(...orbitalSculpt(jackalOrbit,s.splats));
}

function teeth(s:Sculpt,lower:boolean) {
  for(const side of [-1,1])for(let i=0;i<10;i++){
    if((i===1 && side>0 && lower) || (side<0 && i===5)) continue;
    const canine = i === 3, sign = lower ? 1 : -1;
    const z = i < 3 ? -.519 + .007*i*i : -.455 + (i-3)*.035;
    const x = side*((i < 3 ? .011 + .019*i : .078 + .009*(i-3)) - (lower ? .011 : 0));
    const y = (lower ? -.041 : .009) + (i > 3 ? (i-3)*.002 : 0) + (lower ? 0 : side*.012);
    const h = (canine ? (lower ? .059 : .092) : .024 + .008*sin(i*4+side)) * (side < 0 ? .88 : 1);
    const w = canine ? .019 : .012;
    const rings:TubeRing[]=[[x,y,z,w,w*1.11],[x*.99,y+sign*h*.46,z+.002,w*.72,w*.77],
      [x*.956,y+sign*h,z+h*.24,canine ? .003 : .006,.003]];
    s.loft(rings,(_,t)=>new T.Color(0x5a3929).lerp(new T.Color(0xac8c68),smooth(t,0,.94)),canine?10:6,canine?6:3);
  }
}

function mandible(s:Sculpt) {
  s.loft([[0,.042,-.091,.125,.082],[0,-.029,-.186,.148,.070],
    [0,-.062,-.282,.122,.068],[0,-.071,-.408,.099,.061],
    [0,-.06,-.489,.087,.046],[0,-.054,-.535,.039,.023]],hide,21,19);
  s.loft([[0,.04,-.126,.112,.07],[0,-.012,-.214,.116,.043],
    [0,-.037,-.358,.077,.026],[0,-.041,-.47,.059,.021]],palate,14,14);
  for(const k of [-1,1])s.loft([[k*.161,.064,-.114,.021,.024],[k*.145,-.002,-.233,.025,.019],
    [k*.10,-.03,-.373,.015,.019],[k*.071,-.043,-.476,.016,.021],[0,-.044,-.526,.016,.024]],lip,10,11);
  // Dark floor of the mouth and a ridged tongue behind the incisors.
  s.loft([[0,.025,-.151,.079,.05],[0,-.008,-.246,.111,.046],
    [0,-.022,-.369,.074,.028],[0,-.031,-.471,.038,.013]],
    (a,t)=>new T.Color(palate).lerp(new T.Color(0x733032),.29+.18*cos(a*4)+.14*t),15,12);
  teeth(s,true);
  for(const sample of s.splats)for(let i=0;i<3;i++)sample.p[i]-=jackalHinge[i];
}

function pinna(s:Sculpt,side:number) {
  shell(s,26,32,(a,t)=>{
    const notch=side<0?1-.42*bell(t-.66,.036)*Math.max(0,-sin(a)):1;
    const span=(.07*(1-t)+.047*sin(PI*t)**.8)*notch;
    const fold=.067*sin(a)**2*sin(PI*t);
    return [side*(.111*t+.009*sin(PI*t))+span*sin(a),.546*t-.079,
      .14*t-.068*cos(a)*(1-t**1.6)-fold+.012*sin(7*t)];
  },(a,t)=>new T.Color(soot).lerp(new T.Color(0x583637),smooth(cos(a),.26,.97)*sin(PI*t)));
  // Curved cartilage folds rise out of the dark inner bowl.
  s.loft([[side*.028,-.07,-.019,.024,.017],[side*.038,.027,-.068,.023,.027],
    [side*.07,.098,-.038,.012,.017],[side*.097,.244,.003,.005,.007]],0x483033,9,11);
}

export function sculptJackal(s:Sculpt,part:EnemyPart,side:number) {
  if(part==="spine")thorax(s);
  if(part==="neck")throat(s);
  if(part==="head")skull(s);
  if(part==="jaw")mandible(s);
  if(part==="ear")pinna(s,side);
  return s.splats.sort((a,b)=>Number(!!a.fiber)-Number(!!b.fiber));
}
