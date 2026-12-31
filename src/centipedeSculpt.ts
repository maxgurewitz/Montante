import * as T from "three";
import { Sculpt, type TubeRing } from "./enemySurface";
import { elderPart } from "./centipedeSurface";
import { orbitalSculpt } from "./chimeraEyes";
import { bindSculpt, sculptSamples, type SculptLayout } from "./creatureSculpt";
import study from "./creatures/centipede.json";
import { enemyAtlas } from "./enemyAtlases";
import { bakedCloud, splatGeometry } from "./splats";
import { skinOf } from "./skeleton";
import { baked } from "./baked";
import { prepareSkinCells } from "./skinCells";

type Point = [number,number,number];
const sides=[-1,1];
const shell=0x22191c, band=0x652d20, tendon=0x46171b, bone=0xae875f;
const {sin,cos,PI}=Math;

// The rig spans world-space joints with unit-length links pointing down +Z.
class Carving extends Sculpt {
  constructor() {super(new T.Vector3(1,1,1));}
  form(rings:TubeRing[],color:number,around=12,along=rings.length*2,gloss=0) {
    const start=this.splats.length;
    this.loft(rings,color,around,along);
    for(let i=start;i<this.splats.length;i++) {
      const p=this.splats[i], [x,y,z]=p.p;
      const grain=sin(x*61+sin(z*19))*cos(y*58-z*44);
      p.c=new T.Color(color).multiplyScalar(1+.12*grain+.066*sin(i*47.2));
      if(gloss){p.m=.66*gloss;p.rough=.58-.32*gloss;}
    }
  }
  bead(p:Point,r:Point,color:number,gloss=0,tilt=0) {
    this.splats.push({p,s:r,c:color,m:gloss,rough:gloss ? .27 : .75,
      q:new T.Quaternion().setFromAxisAngle(new T.Vector3(0,0,1),tilt)});
  }
  thread(path:Point[],width:number,color:number,gloss=0) {
    this.form(path.map(([x,y,z],i)=>{
      const r=width*(.29+.71*sin(PI*i/(path.length-1)));
      return [x,y,z,r,r];
    }),color,5,path.length+1,gloss);
  }
}

// Unlike the biped rig the elder faces +Z. Keep both face pieces registered
// to the same study even when the jaw opens independently of the skull.
export const elderHinge:Point=[0,-.306,.081];
export const feelerRoot:Point=[.067,.325,.375];
export const pincerTip:Point=[-.105,.035,.394];
export const elderEyes={
  place:[.184,.166,.338], normal:[.20,-.15,.97], radius:.095, lidHeight:.74, lidTilt:-.185,
  front:[-.172,.482,.065,.035], side:[.229,.482,.044,.035], mid:.5,
};
export const broodEyes={...elderEyes,place:[.184,.166,.404],normal:[.19,.08,.98],
  radius:.088,depth:.29,lidHeight:1.86,lidTilt:-.14};

function headLayout(lower:boolean):SculptLayout {
  const [w,h,d]=study.size;
  const local=new T.Matrix4().makeScale(w,-h,-d).setPosition(-w/2,.866,.58);
  if(lower) {
    local.elements[13]-=elderHinge[1];
    local.elements[14]-=elderHinge[2];
  }
  return {local,study,part:lower?"jaw":"head",form:-1,boss:true,row:0,start:0,end:1};
}

function tuft(s:Carving,root:Point,drift:Point,width:number,color:number) {
  const axis=new T.Vector3(...drift);
  const height=axis.length()*.5;
  const mid=new T.Vector3(...root).addScaledVector(axis,.5);
  axis.normalize();
  const u=new T.Vector3(axis.y,-axis.x,0).normalize();
  const q=new T.Quaternion().setFromRotationMatrix(new T.Matrix4().makeBasis(u,axis,u.clone().cross(axis)));
  s.splats.push({p:mid.toArray(),s:[width,height,.0025],q,c:color,fiber:true});
}

// The upper face rolls back just above the eye sockets. Keep the lower
// jaw, mouthparts and beard on the original hinge line.
function elderProfile(p:T.Vector3) {
  const {x,y,z}=p, smooth=T.MathUtils.smoothstep;
  const temple=smooth(y,.005,.52);
  const front=smooth(z,.08,.37);
  const cheek=front*smooth(y,-.24,-.095)*(1-smooth(y,.025,.20));
  const bridge=1-smooth(Math.abs(x),.024,.152);
  const brow=front*Math.exp(-(((Math.abs(x)-.204)/.133)**2+((y-.35)/.172)**2));
  const vault=Math.max(0,y-.17);
  const height=.285*(1-Math.exp(-vault/.285));
  return p.set(
    x*(1-.28*temple+.14*cheek),
    y-vault+height-.084*temple*(1-front)+.043*brow,
    z*(1-.25*temple*(1-front))-front*(.105*smooth(y,.20,.61)
      +.075*bridge*smooth(y,-.225,-.074)*(1-smooth(y,.175,.36)))+.046*cheek*(1-bridge)+.054*brow,
  );
}

function face(s:Carving,lower:boolean,eyes=elderEyes) {
  const layout=headLayout(lower);
  const point=new T.Vector3(), u=new T.Vector3(), v=new T.Vector3(), n=new T.Vector3();
  const frame=new T.Matrix4();
  for(const p of sculptSamples(layout)) {
    const [,y,z]=p.p;
    // Follow the mouth cleft into the hinge, leaving the nape stationary.
    const depth=z+(lower?elderHinge[2]:0);
    if((y+(lower?elderHinge[1]:0)<-.264-.44*(.44-depth))!==lower)continue;
    if(!lower && y>-.24 && p.q) {
      // Refit each splat's tangent plane so lighting follows the new
      // silhouette across the temples, eye ridges and cheekbones.
      point.fromArray(p.p);
      u.set(.001,0,0).applyQuaternion(p.q).add(point);
      v.set(0,.001,0).applyQuaternion(p.q).add(point);
      elderProfile(point).toArray(p.p);
      elderProfile(u).sub(point);
      elderProfile(v).sub(point);
      n.crossVectors(u,v).normalize();
      u.normalize();
      v.crossVectors(n,u);
      p.q.setFromRotationMatrix(frame.makeBasis(u,v,n));
    }
    s.splats.push(p);
  }
  if(!lower)s.splats.push(...orbitalSculpt(eyes,s.splats));
  // The cheek plates separate with the jaw. Back the gap with a dark
  // palate and an irregular arc of individual teeth on each side.
  const first=s.splats.length;
  if(lower) {
    // The folds at the corner of the mouth tuck behind the cheek. Their
    // upper edge stays inside the skull even with the jaw fully extended.
    for(const k of sides)s.form([[k*.177,-.057,.115,.035,.086],
      [k*.197,-.012,.147,.041,.112],[k*.166,.078,.136,.043,.101],
      [k*.143,.145,.085,.024,.052]],0x241519,12,8);
    s.form([[0,.005,.033,.086,.060],[0,.009,.135,.168,.065],
      [0,.020,.268,.174,.053],[0,.029,.338,.129,.025]],0x4e1b19,20,9);
  }else{
    s.form([[0,-.309,.122,.088,.071],[0,-.278,.248,.19,.084],
      [0,-.244,.371,.16,.072],[0,-.244,.426,.127,.036]],0x310f11,20,9);
  }
  for(let i=-4;i<=4;i++) {
    // Leave room in the tooth row for the two mobile mouthparts.
    if(Math.abs(i)===3 || (!lower && i===-2))continue;
    const x=.033*i+.002*cos(i*1.3), z=(lower ? .34 : .444)-2.7*x*x;
    const y=lower ? .025 : -.231-.012*Math.abs(i/4), length=(lower?1:-1)*(.045+.012*cos(4*i+.2));
    s.form([[x,y,z,.017,.014],[x,y+.53*length,z+.004,.016,.012],
      [x+.003*sin(i*2),y+length,z+.008,.012,.008]],i%3 ? 0xa88a65 : 0xc4ab84,7,4);
  }
  for(let i=first;i<s.splats.length;i++)s.splats[i].skin="mouth";

  // The tips of the beard brush back along the ground below the jaw.
  if(lower) {
    for(let i=0;i<208;i++){
      const x=.19*sin(i*2.368), y=-.087+.042*sin(5.17*i);
      const len=.194+.092*cos(i*7.73)+.149*(1-Math.abs(x/.19));
      tuft(s,[x,y,.388-2.9*x*x+.014*sin(1.9*i)],
        [.067*sin(i*4.4)-x*.19,-.39*len,-.86*len+.047*cos(2.3*i)],.005+.006*sin(i)**2,
        [0x726052,0x897965,0xc1b7a4,0x51443a][i%4]);
    }
  }
}

// Each eyebrow becomes a chain of scalloped reddish rings. The roots
// follow the brow bone, then the taper curls back around the temple.
function feeler(s:Carving) {
  const path=new T.CatmullRomCurve3([
    [0,0,-.054],[.059,.024,.044],[.158,.054,.055],[.328,.082,.043],
    [.53,.128,.185],[.715,.231,.237],[.833,.34,.168],
    [.863,.404,.006],[.794,.406,-.152],[.671,.349,-.237],
  ].map(p=>new T.Vector3(...p)));
  const rings:TubeRing[]=[];
  const segments=19;
  for(let i=0;i<=segments*3;i++){
    const t=i/(segments*3), p=path.getPointAt(t);
    const r=(.009+.052*(1-t)**1.36)*(i%3===0 ? .88 : 1)*(1-.92*T.MathUtils.smoothstep(t,.947,1));
    rings.push([p.x,p.y,p.z,r,r*.86]);
  }
  const base=new T.Color(0x30151c), copper=new T.Color(0xa33e30);
  const honey=new T.Color(0xbf7c50), point=new T.Color(0x481e19);
  s.loft(rings,(a,t)=>base.clone().lerp(copper,T.MathUtils.smoothstep(t,0,.23))
    .lerp(honey,T.MathUtils.smoothstep(t,.19,.75)).lerp(point,T.MathUtils.smoothstep(t,.82,1))
    .multiplyScalar((.89+.11*cos(a))*(.66+.34*Math.min(1,Math.abs(sin(PI*t*segments))*2))),10,segments*4);
}

function pincer(s:Carving) {
  s.form([[0,0,-.048,.039,.034],[.005,0,.045,.052,.056],
    [.052,-.007,.145,.049,.053],[.073,-.024,.236,.038,.043],
    [.051,-.026,.315,.029,.036],[-.013,-.009,.375,.019,.024],
    [...pincerTip,.002,.003]],shell,16,23,.55);
  for(let i=0;i<3;i++) {
    const z=.17+.054*i,x=.043+.007*sin(i*1.7);
    s.form([[x,-.018,z,.019,.022],[x-.044,-.015,z+.016,.013,.013],
      [x-.071,-.01,z+.036,.002,.002]],bone,7,5,.22);
  }
}

// Transverse sections from the sagittal ridge to the lower edge behind
// one ear. Keep the sharp prow and the ear cutouts on the same shell.
function crown(s:Carving) {
  const arc=(points:Point[])=>new T.CatmullRomCurve3(points.map(p=>new T.Vector3(...p)),false,"catmullrom");
  const front=arc([[0,.431,.253],[.097,.417,.126],[.202,.377,.047],[.312,.341,-.003],
    [.406,.299,-.061],[.455,.237,-.155],[.471,.154,-.218],[.468,.047,-.249],[.442,-.065,-.23]]);
  const middle=arc([[0,.397,-.102],[.098,.384,-.119],[.195,.373,-.132],[.294,.345,-.161],
    [.371,.306,-.205],[.421,.245,-.256],[.44,.158,-.301],[.435,.056,-.318],[.399,-.063,-.30]]);
  const rear=arc([[0,.285,-.43],[.093,.277,-.425],[.16,.265,-.42],[.221,.253,-.417],
    [.272,.219,-.422],[.305,.17,-.425],[.322,.095,-.428],[.34,.017,-.419],[.306,-.052,-.4]]);
  plate(s,(u,t)=>{
    // Space the splats more closely around the narrow central tip.
    const a=Math.min(1,Math.abs(u)*(.45+.55*Math.abs(u)));
    // Interpolate through all three sections with a continuous curve.
    const p=front.getPoint(a).multiplyScalar((1-t)*(1-2*t))
      .addScaledVector(middle.getPoint(a),4*t*(1-t))
      .addScaledVector(rear.getPoint(a),t*(2*t-1));
    p.x*=Math.sign(u);
    return p;
  },56,20,{thickness:.004,frontRim:true,helmet:true});
}

// Only this rear piece telescopes. Its narrow end slides beneath the
// crown without carrying the crown's edges along with the first ring.
function napePlate(s:Carving) {
  const surface=(u:number,t:number)=>{
    const a=u*1.36, edge=Math.abs(u), keel=Math.exp(-u*u*74);
    const width=.424+.042*sin(PI*t)-.161*t*t;
    const z=t+.085*edge**4*(1-t)-.05*u*u*t;
    const y=.046*sin(PI*t)+(.321-.17*t)*(cos(a)-1)
      +.02*keel*(1-.74*t)+.019*edge**8;
    return new T.Vector3(width*sin(a),y,z);
  };
  plate(s,(u,t)=>surface(u,1-t),28,14,{thickness:.006,helmet:true});
}

// Across the transverse arch, the crest, fluted flanks and raised
// trailing edge share one surface. Sweep each corner into a hooked spur.
export function trunkPlate(u:number,t:number,collar=false) {
  const a=u*1.65, edge=Math.abs(u), crest=Math.exp(-u*u*130);
  const spur=Math.pow(edge,7)*Math.pow(t,5);
  // Recess the leading bevel where it slides under the preceding plate.
  // Leave a channel between the sheets for the roots of the bristles.
  const recess=collar ? 0 : .063*(1-T.MathUtils.smoothstep(t,.08,.48));
  const x=(.487+.245*sin(t*2.19)+.045*t+.095*spur-recess)*sin(a);
  // The first ring ends in a socket. Leave the rear overlap and hairs
  // in their usual positions while cutting back the lip under the head.
  const socket=collar ? (.446+.051*edge-.052*crest)*(1-t)**2 : 0;
  const z=.541-t*1.112-.098*edge-.182*spur-.062*crest-socket;
  // Keep a broad, nearly flat table across the back, turning down
  // steeply only at the flanks. The lower belly stays on the ground.
  const arch=cos(a)*(1+.31*sin(a)**2);
  const y=.021+(.343+.078*sin(2.13*t)+.042*t-recess)*arch+crest*(.02+.027*t)
    +.085*spur+.018*Math.exp(-((t-.93)**2)/.0028);
  return new T.Vector3(x,y,z);
}

function trunk(s:Carving,collar=false) {
  // A muscular ring under the overhang. The outer lip sits higher than
  // the leading bevel of the next ring, including when the spine curves.
  const front:TubeRing[]=collar
    ? [[0,-.081,.014,.558,.347],[0,-.095,.083,.452,.258],[0,-.079,.13,.192,.136]]
    : [[0,-.073,.286,.542,.407],[0,-.048,.535,.449,.335],[0,0,.642,.16,.172]];
  s.form([[0,-.025,-.661,.27,.225],[0,-.064,-.462,.54,.383],[0,-.061,-.14,.62,.411],
    ...front],tendon,22,11);
  const cap=(u:number,t:number)=>trunkPlate(u,t,collar);
  plate(s,cap,36,16,{frontRim:collar});
  for(const k of sides) {
    // Short flank fuzz stays rigid. Long seam hairs belong to the moving fringe.
    for(let i=0;i<15;i++) {
      const root=cap(k*(.93+.056*sin(5*i)),.21+.77*i/15);
      tuft(s,root.toArray(),[k*(.063+.031*cos(i*7)),.037*sin(i*4),-.082-.04*sin(i*3.53)],
        .0044,i%5 ? 0x56372b : 0x98673b);
    }
    // Socket flanges overlap the soft underside and encircle the upper arm.
    s.form([[k*.417,.081,collar ? -.041 : .175,.142,.205],[k*.556,.012,collar ? -.068 : .034,.18,.211],
      [k*.667,-.086,-.166,.117,.15],[k*.774,-.041,-.476,.003,.007]],band,13,9,.41);
    s.form([[k*.588,.131,-.121,.089,.108],[k*.706,.155,-.328,.069,.064],
      [k*.802,.19,-.527,.041,.036],[k*.825,.247,-.693,.004,.004]],bone,10,7,.45);
  }
}

function upper(s:Carving) {
  s.form([[0,0,-.079,.074,.059],[0,0,.043,.171,.176],[0,0,.192,.134,.144],
    [0,-.023,.681,.079,.092],[0,0,.939,.117,.131],[0,0,1.045,.07,.069]],0x632b20,14,13,.35);
  s.form([[0,.096,.146,.064,.042],[0,.08,.328,.075,.063],
    [0,.061,.659,.046,.055],[0,.11,.941,.033,.027]],band,8,7,.43);
  s.form([[0,0,.895,.108,.125],[0,.055,.97,.12,.124],
    [0,.151,1.008,.068,.072],[0,.248,1.04,.003,.003]],band,9,7,.4);
}

function forearm(s:Carving) {
  s.form([[0,0,-.063,.059,.061],[0,.007,.046,.114,.12],[0,.018,.236,.131,.129],
    [.003,.012,.482,.094,.097],[0,0,.827,.049,.054],[0,0,.934,.053,.047],
    [0,0,1.015,.039,.034]],0x8d6857,14,14);
  s.form([[0,0,.008,.111,.13],[0,.022,.094,.133,.135],
    [0,.067,.185,.098,.092],[.023,.072,.283,.014,.016]],shell,12,8,.45);
}

function hand(s:Carving) {
  s.form([[0,.034,-.082,.064,.052],[0,.035,.029,.085,.067],
    [.012,.027,.138,.14,.068],[.012,.019,.228,.16,.054],[0,.006,.286,.101,.032]],
    0xa88a70,14,9);
  // Vary the spread, length and flexion at the individual knuckles, with
  // the pads bearing the weight rather than the tips of the curved nails.
  for(let i=0;i<4;i++) {
    const x=(i-1.5)*.079+.005, k=[-.164,-.035,.086,.192][i];
    const end=[.536,.59,.57,.492][i];
    const knuckle=.224-.015*Math.abs(i-1), bend=.05+.014*sin(i*3.9);
    s.form([[x,.02,knuckle-.054,.041,.047],[x,.031,knuckle+.032,.045,.046],
      [x+(k-x)*.39,.037,knuckle+.097,.029,.031],[k*.847,bend,end-.151,.035,.033],
      [k*.927,.018,end-.089,.026,.027],[k,-.013,end-.041,.03,.03],
      [k*1.03,-.039,end,.021,.021]],0xa6856c,8,11);
    s.form([[k,-.002,end-.044,.019,.013],[k*1.052,-.009,end-.002,.023,.013],
      [k*1.106,-.027,end+.027,.015,.01],[k*1.128,-.057,end+.049,.003,.003]],bone,6,5,.36);
  }
  s.form([[-.061,.039,.052,.053,.062],[-.145,.02,.113,.053,.054],
    [-.186,.024,.183,.041,.049],[-.242,-.012,.251,.037,.038],[-.251,-.037,.301,.022,.024]],
    0xb37d57,9,8);
  s.form([[-.237,.009,.24,.018,.009],[-.264,-.008,.293,.024,.014],
    [-.268,-.06,.34,.003,.003]],bone,6,5,.34);
}

// A short terminal shield, then a pair of long jointed legs. The sockets
// sit under the trailing lip. Each limb darkens at its articulations.
function tailShield(s:Carving) {
  s.form([[0,-.03,-.28,.42,.26],[0,-.039,.05,.60,.358],[0,-.008,.41,.556,.322],
    [0,-.004,.78,.398,.238],[0,-.01,1.03,.318,.161],[0,0,1.09,.16,.12]],shell,24,15,.57);
  for(const k of sides) {
    s.form([[k*.17,-.034,.51,.134,.109],[k*.211,.001,.76,.19,.169],
      [k*.208,-.024,1.02,.149,.121],[k*.18,-.035,1.14,.039,.061]],tendon,12,8,.44);
  }
}

function tailLink(s:Carving) {
  s.form([[0,0,-.094,.05,.051],[0,0,.029,.134,.12],[0,0,.204,.139,.129],
    [0,.011,.56,.112,.099],[0,.008,.884,.092,.082],[0,0,.965,.105,.094],
    [0,0,1.064,.038,.04]],tendon,15,16,.53);
  // A small backward tooth on the underside of the first joint.
  s.form([[0,-.068,.61,.048,.041],[0,-.134,.78,.034,.038],
    [0,-.177,.852,.004,.003]],shell,8,6,.52);
}

function tailShank(s:Carving) {
  s.form([[0,0,-.092,.04,.04],[0,0,.025,.106,.094],[0,.001,.115,.093,.085],
    [0,.006,.57,.064,.054],[0,0,.887,.057,.051],[0,0,.966,.069,.055],
    [0,0,1.047,.036,.034]],bone,12,14,.46);
}

export const stingPoint:Point=[0,-.118,1];
function barb(s:Carving) {
  s.form([[0,0,-.09,.028,.031],[0,0,.002,.068,.064],[0,.006,.134,.058,.054],
    [0,.019,.439,.041,.038],[0,.009,.626,.034,.031],[0,-.008,.736,.039,.037],
    [0,-.044,.882,.024,.023],[...stingPoint,.002,.003]],bone,12,18,.58);
}

function plate(s:Carving,cap:(u:number,t:number)=>T.Vector3,n:number,rows:number,
  {thickness=.013,frontRim=false,helmet=false}={}) {
  // Thin helmet surfaces need more overlap at grazing angles, with
  // the rolled edge tucked below the face of the plate.
  const cover=helmet ? 1.22 : 1;
  for(let j=0;j<=rows;j++)for(let i=0;i<=n;i++){
    const u=i*2/n-1, t=j/rows;
    const a=cap(u+1/n,t).sub(cap(u-1/n,t));
    const b=cap(u,t+.5/rows).sub(cap(u,t-.5/rows));
    const w=a.length(),h=b.length()*(frontRim && j===0 ? .72 : 1);
    const normal=new T.Vector3().crossVectors(a,b).normalize();
    a.normalize();
    const q=new T.Quaternion().setFromRotationMatrix(new T.Matrix4().makeBasis(a,b.crossVectors(normal,a),normal));
    s.splats.push({p:cap(u,t).toArray(),s:[w*.99*cover,h*.95*cover,thickness],q,c:band,m:.31,rough:.29});
    if((frontRim && j===0) || j===rows || i===0 || i===n) {
      const rim=cap(u,frontRim && j===0 ? .36/rows : t);
      s.splats.push({p:rim.addScaledVector(normal,helmet ? -.05 : -.043).toArray(),
        s:[w*.86*cover,h*.81*cover,.044+thickness],q,c:bone,m:.42,rough:.36});
    }
  }
}

function neck(s:Carving) {
  // Keep the tendon and lateral folds below the sliding nape shield,
  // including when the head rocks back against the collar.
  s.form([[0,-.043,-.087,.289,.233],[0,-.041,.221,.341,.296],
    [0,-.026,.643,.307,.234],[0,-.013,1.05,.232,.19]],0x814733,15,9);
  for(const k of sides) {
    s.thread([[k*.281,.036,.11],[k*.312,.059,.282],
      [k*.281,.033,.684],[k*.219,.007,.969]],.041,0xb27350);
  }
}

function stump(s:Carving) {
  s.form([[0,0,-.1,.145,.153],[0,0,.04,.19,.19],[0,0,.128,.168,.161],
    [0,0,.141,.059,.058]],0x020b0e,13,6);
  s.bead([0,.017,.143],[.064,.06,.045],0x06191b);
  for(let i=0;i<7;i++) {
    const x=.124*cos(i*.9),y=.131*sin(i*.9);
    s.thread([[x,y,.035],[x,y,.13],[x*.91,y-.055,.17+.056*sin(i*5)]],.042,i%4===0 ? 0x01433f : 0x031216);
  }
}

const shapes = { skull:(s:Carving)=>face(s,false), broodSkull:(s:Carving)=>face(s,false,broodEyes),
  jaw:(s:Carving)=>face(s,true), crown, napePlate, feeler, pincer, trunk, upper, forearm, hand, tailShield, tailLink, tailShank, barb, neck, stump };

export type CentipedePart = keyof typeof shapes;

// Each shape is carved once. The rules measure the skin of the same mesh that
// the screen draws.
const templates = new Map<string,T.Mesh>();
function template(name:CentipedePart,side:number) {
  const key=side<0 ? name+"-left" : name;
  let mesh=templates.get(key);
  if(mesh)return mesh;
  mesh=bakedCloud("centipede/"+key,()=>{
    const sculpt = new Carving();
    shapes[name](sculpt);
    // Reflect sample frames, not the mesh transform. The camera-facing
    // Gaussian quads have a fixed winding on either side of the body.
    if(side<0)for(const {p,q} of sculpt.splats) {
      p[0]*=-1;
      if(q)q.set(q.x,-q.y,-q.z,q.w);
    }
    return sculpt.splats;
  },false,true);
  mesh.name="centipede-"+name;
  const material=mesh.material as T.ShaderMaterial;
  if(name==="skull" || name==="broodSkull" || name==="jaw") {
    material.defines.CENTIPEDE_FACE=1;
    if(name==="broodSkull")material.defines.ELDER_BROOD=1;
    bindSculpt(material,headLayout(name==="jaw"),enemyAtlas("./creatures/centipede.webp"));
  }else {
    material.defines.CENTIPEDE_SHELL=1;
    material.uniforms.elderPlate=enemyAtlas("./creatures/centipede.webp");
    material.uniforms.elderLink={value:new T.Vector4(elderPart[name],side,0,0)};
  }
  prepareSkinCells(mesh.geometry);
  templates.set(key,mesh);
  return mesh;
}
// The first ring of a crawler wears the socket of a neck. A split promotes
// an ordinary ring, so all heads share the same fitted one.
let collar:T.BufferGeometry|undefined;
function collarGeometry() {
  if(!collar) {
    collar=baked("centipede/collar",()=>{
      const sculpt=new Carving();
      trunk(sculpt,true);
      return splatGeometry(sculpt.splats);
    });
    prepareSkinCells(collar);
  }
  return collar;
}
export const centipedeSkin = (name:CentipedePart,side:number) => skinOf(template(name,side).geometry);
export const collarSkin = () => skinOf(collarGeometry());

export class CentipedeSculpt {
  readonly root = new T.Group();
  readonly bones:{node:T.Mesh}[] = [];
  private readonly eyeMaterials:T.ShaderMaterial[]=[];

  // Retain the mesh, its material and its wound bindings on a promotion.
  fitCollar(shell:T.Mesh,front:boolean) {
    shell.geometry=front ? collarGeometry() : template("trunk",1).geometry;
  }

  part(name:CentipedePart,side=1) {
    const from=template(name,side), node=from.clone();
    if(name==="trunk" || name==="forearm") {
      // Keep each limb's mottling fixed when it separates, while sharing
      // a single geometry and material across all rings.
      const finish=(this.bones.length*.618034)%1;
      node.onBeforeRender=(_renderer,_scene,_camera,_geometry,material)=>{
        const shader=material as T.ShaderMaterial;
        if(shader.uniforms?.elderLink) {
          shader.uniforms.elderLink.value.z=finish;
          shader.uniforms.elderLink.value.w=node.userData.glowDots ?? 0;
          shader.uniformsNeedUpdate=true;
        }
      };
    }
    if(name==="skull" || name==="broodSkull") {
      // Eyes follow independently. Reuse the same geometry and live atlas
      // uniform so a split during the preview upgrade cannot strand a head.
      const material=from.material as T.ShaderMaterial;
      const eyes=material.clone();
      eyes.uniforms={...material.uniforms};
      node.material=eyes;
      this.eyeMaterials.push(eyes);
    }
    this.bones.push({node});
    this.root.add(node);
    return node;
  }

  dispose() {
    this.root.removeFromParent();
    // Only the graphics memory is given back. The shapes are used again.
    collar?.dispose();
    for(const m of this.eyeMaterials)m.dispose();
    for(const mesh of templates.values()) {
      mesh.geometry.dispose();
      (mesh.material as T.Material).dispose();
    }
  }
}
