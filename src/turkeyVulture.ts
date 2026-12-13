import * as T from "three";
import { orbitalSculpt } from "./chimeraEyes";
import type { EnemyPart, Sculpt } from "./enemySurface";

type V = [number, number, number];
export const vultureHock: V = [0, -.43, 0];
export const vultureAnkle: V = [0, -.335, -.115];
export const vultureWrist: V = [0, -.43, 0];

export const vultureOrbit = {place:[.098,.207,-.192],normal:[.28,.11,-.95],radius:.056};
export const vultureKnuckles:V = [0,-.268,-.065];
export const vultureJoint:V = [0,-.239,0];
export const vultureThumb:V = [0,-.081,-.195];

const mantle = [0x27242a, 0x3a3536, 0x312d2d, 0x211f23, 0x49403a, 0x302d32, 0x332e2b];
const coverts = [0x514339, 0x40352e, 0x443a34, 0x302b2c, 0x695346, 0x524338, 0x3a3334];
const flights = [0x373538, 0x484344, 0x575152, 0x38363b, 0x464345];
const scatter = new T.Vector3(49.3,25.7,33.2), ruffle = new T.Vector3(5.9,13.4,18.6);
const tau = Math.PI * 2;
const { cos, sin } = Math;

// Keep the stiff vane and the soft fringe in the same local frame, including
// when the wing folds or a feathered part separates from the body.
function feather(s: Sculpt, from: V, to: V, breadth: number, across: V, c: number) {
  const base = new T.Vector3(...from), axis = new T.Vector3(...to).sub(base);
  const length = axis.length(), width = new T.Vector3(...across);
  axis.normalize();
  width.addScaledVector(axis, -width.dot(axis)).normalize();
  const normal = new T.Vector3().crossVectors(width, axis);
  const q = new T.Quaternion().setFromRotationMatrix(new T.Matrix4().makeBasis(width, axis, normal));
  s.splats.push({p:base.clone().addScaledVector(axis,.5*length).toArray(),s:[breadth,.51*length,.095*breadth],q,c,skin:"plume"});

  // Loose down lifts out of both faces. Short mantle feathers end in a
  // loose fan, while the long flight feathers only fray along their edges.
  const down = 1-T.MathUtils.smoothstep(length,.34,.62);
  const seed = base.dot(scatter) + axis.dot(ruffle);
  const count = 4 + Math.round(4*down);
  const hue = new T.Color(c);
  for(let i=0;i<count;i++) {
    const a = seed + i*2.4, sign = i%2 ? -1 : 1, face = i%4<2 ? 1 : -1;
    const tip = .54+.40*((i+.5)/count)+.046*sin(a);
    const reach = Math.min(.19,length*(.25+.16*down))*(1+.25*cos(3*a));
    // Anchor inside the tapered vane even at the narrow tips of the tail.
    const along = tip*length-.59*reach;
    const span = breadth*Math.sqrt(1-(2*along/length-1)**2);
    const root = base.clone().addScaledVector(axis,along)
      .addScaledVector(width,sign*span*(.48-.20*down+.14*sin(2*a)))
      .addScaledVector(normal,face*.057*span);
    const tuft = axis.clone().multiplyScalar(reach)
      .addScaledVector(width,sign*span*(.41+.22*down+.24*cos(a)))
      .addScaledVector(normal,face*reach*(.08+.23*down+.1*sin(5*a)));
    const half = .5*tuft.length(), center = root.addScaledVector(tuft,.5);
    const rotation = new T.Quaternion().setFromUnitVectors(axis,tuft.normalize()).multiply(q);
    const radius = breadth*(.13+.17*down)*(.97+.28*sin(a*3));
    s.splats.push({p:center.toArray(),s:[radius,half,.15*radius],q:rotation,
      c:hue.clone().multiplyScalar(1.52+.44*cos(5*a)),fiber:true});
  }
}

// Shingle the breast, shoulders and breeches around their actual contours.
// Lopsided tips break up the outline without changing between animation frames.
function row(s:Sculpt, y:number, z:number, rx:number, rz:number, drop:number, flare:number,
  sweep:number, count:number, seed:number, palette=mantle) {
  for(let i=0;i<count;i++) {
    const a=tau*(i+.38*seed+.14*sin(i*17+seed))/count, x=sin(a), b=cos(a);
    const length=drop*(1+.2*sin(i*7.7+seed*1.31)), spread=flare*(1+.23*cos(i*11+seed));
    feather(s,[x*rx,y,z+b*rz],[x*(rx+spread)+.032*sin(i*5),y-length,z+b*(rz+spread)+sweep],
      (rx+flare*.45)*5.4/count,[b,.15*sin(3*a),-x],palette[(i*3+seed)%palette.length]);
  }
}

const bruise=new T.Color(0x36232d), hide=new T.Color(0x96675a);
function sinew(a:number,t:number) {
  const tendons=.12*sin(8*a+4*t)+.06*sin(16*a-7*t);
  return bruise.clone().lerp(hide,.35+.17*cos(3*a)+.11*sin(24*t+3*sin(a))+tendons);
}
function wingHand(s:Sculpt,part:EnemyPart,side:number){
  const x=(amount:number)=>side*amount;
  if(part==="thumb"){
    s.loft([[0,.022,.045,.069,.066],[x(-.019),-.036,-.059,.068,.063],
      [x(-.012),-.077,-.143,.04,.042],[x(-.022),-.113,-.177,.05,.045],
      [x(-.055),-.207,-.198,.033,.028]],sinew,11);
    s.loft([[x(-.031),-.178,-.20,.029,.025],[x(-.052),-.223,-.205,.03,.023],
      [x(-.104),-.267,-.187,.016,.012],[x(-.127),-.264,-.161,.002,.002]],0x281d21,9);
    return;
  }
  if(part==="hand"){
    s.loft([[0,.072,-.084,.068,.092],[0,-.03,-.072,.078,.118],[0,-.135,-.077,.073,.169],
      [0,-.215,-.068,.08,.193],[0,-.286,-.068,.043,.166]],sinew,15);
    // The last feathers grow out of the little-finger side of the palm,
    // leaving its leading edge and the four bony knuckles exposed.
    for(let i=0;i<8;i++){
      const u=i/7;
      feather(s,[x(.023),-.18*u,.013],[x(.04-.074*u),-.245-.52*u,.79-.34*u],
        .098-.026*u,[0,0,1],flights[(i+1)%5]);
      feather(s,[x(.064),-.128*u,-.056],[x(.094),-.115-.31*u,.435-.25*u],
        .083,[0,0,1],mantle[i%7]);
    }
  }
  for(let i=0;i<4;i++){
    const knuckle=(i-1.5)*.092, joint=knuckle*1.62, end=knuckle*2.81;
    const length=[.316,.39,.345,.253][i];
    if(part==="hand"){
      for(const face of [-1,1]){
        const r=x(.062*face);
        s.loft([[r*.77,.019,-.07+knuckle*.28,.009,.012],[r*1.13,-.13,-.07+knuckle*.64,.016,.013],
          [r*.86,-.229,-.065+knuckle,.017,.02],[r*.65,-.263,-.065+knuckle,.02,.017]],
          face<0 ? 0x93695b : 0x704946,7,7);
      }
    }else if(part==="fingers"){
      s.loft([[0,.057,knuckle,.044,.048],[0,.005,knuckle,.061,.052],
        [x(.006),-.091,knuckle*1.27,.033,.036],[x(.01),-.206,joint*.96,.031,.032],
        [0,-.236,joint,.047,.04],[0,-.254,joint,.036,.032]],sinew,11,13);
    }else if(part==="fingertips"){
      s.loft([[0,.031,joint,.036,.035],[0,-.015,joint,.042,.041],
        [x(.018),-length*.44,.5*(joint+end),.025,.024],
        [x(.02),-length*.55,.42*joint+.58*end,.034,.032],
        [x(-.022),-length*.83,end*.91,.022,.019],
        [x(-.035),-length*.88,end*.94,.027,.024]],sinew,10,13);
      s.loft([[x(-.006),-length*.78,end*.91,.023,.019],[x(-.017),-length*.88,end*.98,.028,.024],
        [x(-.061),-length,end,.017,.015],[x(-.108),-length*1.05,end*.954,.003,.002]],
        (_a,t)=>t<.28 ? 0x5c4940 : 0x251d21,9,8);
    }
  }
}

function sculptWing(s:Sculpt, part:EnemyPart, side:number) {
  // In all three wing sections -Y follows the leading edge and +Z trails.
  const outer=part==="forearm", end=outer ? .43 : .38;
  if(outer){
    // A prominent ulna leads into a pinched wrist. Expose the inner
    // forearm between the dark flight feathers and the raised tendons.
    s.loft([[0,.06,-.078,.074,.095],[0,0,-.104,.085,.107],[0,-.088,-.123,.111,.112],
      [0,-.209,-.113,.091,.076],[0,-.37,-.074,.053,.061],
      [0,-.435,-.074,.074,.083]],sinew,14,19);
    for(const f of [-1,1])s.loft([[f*.038,.008,-.137,.027,.039],[f*.088,-.104,-.144,.034,.045],
      [f*.073,-.198,-.134,.023,.031],[f*.046,-.305,-.118,.013,.014],
      [f*.039,-.419,-.094,.012,.014]],0x80564e,9);
    s.loft([[0,.034,-.123,.037,.041],[0,-.134,-.219,.021,.024],
      [0,-.29,-.164,.014,.013],[0,-.391,-.102,.006,.007]],0x9b7262,9);
  }else{
    s.loft([[0,.125,-.023,.067,.092],[0,0,-.034,.162,.182],[0,-.207,-.117,.114,.119],
      [0,-.333,-.074,.08,.081],[0,-.397,-.061,.091,.098]],sinew,16);
    s.loft([[0,-.026,-.137,.078,.071],[0,-.138,-.201,.091,.079],
      [0,-.232,-.181,.054,.052],[0,-.342,-.132,.021,.018]],sinew,13);
    for(let i=0;i<16;i++){
      const a=i*tau/16;
      feather(s,[.118*sin(a),.038,.139*cos(a)-.06],[.181*sin(a),-.212-.064*cos(i*5),.197*cos(a)+.012],
        .065,[cos(a),0,-sin(a)],mantle[(i+2)%7]);
    }
  }
  for(let i=0;i<8;i++){
    const t=i/7, y=-t*end;
    feather(s,[0,y,-.02],[side*(-.05+.032*sin(i)),y-.18-.17*t,
      (outer ? .73 : .61)+.066*sin(i*2.6)+.05*t],.106,[0,1,0],flights[(i+2)%5]);
  }
  for(const face of [-1,1])for(let layer=0;layer<3;layer++)for(let i=0;i<8;i++){
    const t=(i+.28*sin(layer*2+i))/7, y=-t*end;
    const height=face*side*(.047+.017*layer);
    feather(s,[height,y+.025,.07-layer*.043],
      [height+face*side*(.015+.025*sin(9*t)),y-.23+.035*layer,
        .56-layer*.19+.039*cos(4*i+layer)],.077-.006*layer,[0,1,0],
      (face<0?mantle:coverts)[(i*3+layer)%7]);
  }
}

function sculptHead(s:Sculpt) {
  // Bony wedge, recessed orbits, and loose oxidised-red skin across the poll.
  const dark=new T.Color(0x340f20), red=new T.Color(0x893c39);
  s.loft([[0,.163,.169,.025,.039],[0,.185,.092,.15,.161],[0,.202,-.016,.192,.187],
    [0,.186,-.112,.18,.172],[0,.171,-.181,.14,.137],[0,.11,-.222,.085,.042]],
    (a,t)=>dark.clone().lerp(red,.48+.27*sin(4*a-6*t)+.2*cos(25*a+33*t)),30,29);
  // The forehead descends into a narrow nasal bridge between the sockets.
  s.loft([[0,.342,-.072,.077,.041],[0,.30,-.136,.103,.062],[0,.258,-.17,.067,.057],
    [0,.194,-.193,.041,.046],[0,.147,-.23,.049,.049]],0x732c2b,18);
  // Deep palate and continuous, hooked, horn-coloured bill.
  s.loft([[0,.086,-.105,.127,.045],[0,.085,-.212,.101,.035],
    [0,.074,-.305,.066,.018],[0,.052,-.373,.017,.006]],0x33141a,14);
  const horn=new T.Color(0xac925f), root=new T.Color(0x4f3933), tip=new T.Color(0x261f24);
  s.loft([[0,.105,-.15,.09,.05],[0,.112,-.215,.088,.058],[0,.104,-.29,.069,.048],
    [0,.093,-.361,.050,.044],[0,.051,-.411,.031,.032],[0,.001,-.423,.016,.014],
    [0,-.032,-.405,.002,.002]],(a,t)=>root.clone().lerp(horn,.85*T.MathUtils.smoothstep(t,.06,.35)+.1*cos(3*a))
      .lerp(tip,T.MathUtils.smoothstep(t,.57,.90)),19,23);
  for(const sign of [-1,1]){
    const x=(n:number)=>n*sign;
    // High cheekbones over hollow cheeks, a tear trough and a pinched
    // furrow between the brows. These also shape the outer eyelid seam.
    const lift=sign<0 ? .013 : 0;
    s.loft([[x(.023),.236,-.208,.015,.018],[x(.051),.254,-.218,.034,.031],
      [x(.108),.275+lift,-.192,.031,.035],[x(.153),.272+lift,-.143,.022,.023],
      [x(.171),.249,-.087,.013,.013]],0x702729,16,18);
    s.loft([[x(.033),.264,-.205,.005,.006],[x(.070),.287,-.201,.007,.009],
      [x(.123),.295+lift,-.166,.006,.008],[x(.161),.273,-.12,.004,.004]],0x461924,8);
    s.loft([[x(.045),.115,-.199,.027,.024],[x(.113),.132,-.172,.052,.05],
      [x(.159),.134,-.104,.038,.039],[x(.158),.136,-.013,.029,.031]],0x792d2b,13);
    s.loft([[x(.08),.146,-.223,.008,.011],[x(.127),.134,-.192,.014,.015],
      [x(.158),.133,-.14,.009,.01]],0x35151c,9);
    s.loft([[x(.014),.245,-.203,.012,.016],[x(.025),.289,-.192,.016,.022],
      [x(.052),.343,-.119,.009,.01]],0x582329,9);
    s.loft([[x(.064),.139,-.222,.012,.015],[x(.086),.10,-.211,.017,.019],
      [x(.114),.061,-.178,.012,.015],[x(.123),.016,-.123,.009,.012]],0x86312a,10);
    // A torn ear behind the temple, partly swallowed by the neck folds.
    s.loft([[x(.159),.169,-.016,.019,.031],[x(.202),.193,.01,.031,.046],
      [x(.209),.14,.026,.027,.037],[x(.177),.076,.022,.019,.024]],0x6e292b,11);
    s.loft([[x(.179),.162,-.007,.016,.011],[x(.208),.161,-.009,.016,.016],
      [x(.202),.111,.005,.009,.012]],0x33121a,8);
    s.loft([[x(.056),.124,-.321,.004,.008],[x(.07),.122,-.277,.011,.013],
      [x(.084),.117,-.236,.006,.009]],0x32201f,9);
    // Folds of cheek skin tuck under the bill into a hanging wattle.
    for(let i=0;i<6;i++){
      const z=-.096+i*.035, r=.158-.002*i*i;
      s.loft([[x(r*.91),.142,z,.022,.021],[x(r),.093,z+.009,.022,.028],
        [x(.13-i*.01),.037,z-.025,.02,.024],[x(.084),-.032-.027*sin(i),z-.049,.009,.016]],
        [0x6b2b31,0x421b25,0x54202c][i%3],9,9);
    }
    for(let j=0;j<22;j++){
      const u=(j+.5)/22, a=.4+1.17*(j*.618%1), radius=.007+.01*(.5+.5*sin(j*11));
      s.splats.push({p:[x(.19*cos(a)),.198+(.182-.026*u)*sin(a),.078-.227*u],
        s:[radius,radius*1.32,radius*.9], c:[0x722726,0x9e4e3e,0x4c1d24][j%3]});
    }
  }
  for(let i=0;i<18;i++){
    const a=(i-9)*.15;
    feather(s,[.135*sin(a),.192+.121*cos(a),.091],[.174*sin(a),.204+.172*cos(a),.244+.066*sin(i*4)],
      .024,[cos(a),-sin(a),0],mantle[i%7]);
  }
}

export function sculptVulture(s: Sculpt, part: EnemyPart, side: number) {
  if (part === "hip") {
    s.loft([[0,.16,-.12,.16,.18],[0,.12,.02,.32,.29],[0,.012,.16,.30,.255],[0,0,.37,.09,.09]],mantle[1],18);
    row(s,.095,.068,.29,.22,.23,.026,.16,20,1);
  } else if (part === "spine") {
    s.loft([[0,-.22,.16,.14,.15],[0,-.03,.062,.31,.273],[0,.22,0,.39,.335],
      [0,.43,-.012,.414,.344],[0,.59,-.058,.331,.289],[0,.70,-.13,.155,.154]],mantle[0],22);
    for(let k=0;k<5;k++) {
      const r=.327+.091*sin((k+.48)*Math.PI/5);
      row(s,.62-.135*k,-.05+.022*k,r,r*.85,.33,.024,.07,23,k);
    }
    // Raised collar with pale, rubbed tips and a broken fringe of hackles.
    row(s,.632,-.123,.159,.165,-.092,.247,.008,29,3);
    row(s,.657,-.098,.23,.216,.047,.285,.024,31,5);
    row(s,.605,-.057,.29,.252,.147,.218,.021,29,1);
    for(let i=0;i<43;i++) {
      const a=i*2.4,b=cos(a),x=sin(a);
      feather(s,[.25*x,.61,-.08+.24*b],[.49*x,.49+.21*sin(7*a),-.04+.46*b],
        .033,[b,0,-x],mantle[i%7]);
    }
    for(let i=0;i<44;i++){
      const a=i*2.4, x=sin(a), b=cos(a);
      feather(s,[.155*x,.65,-.129+.156*b],[.32*x,.768+.089*sin(i*7),-.088+.32*b],
        .043,[b,0,-x],mantle[(i+2)%7]);
    }
  } else if(part==="neck") {
    const dark=new T.Color(0x351423), red=new T.Color(0x74312f);
    s.loft([[0,-.11,.03,.193,.186],[0,.033,.036,.165,.18],[0,.146,.046,.127,.148],
      [0,.285,.018,.109,.123],[0,.384,-.062,.112,.135],[0,.433,-.18,.122,.123]],
      (a,t)=>dark.clone().lerp(red,.5+.22*cos(a*4+t*9)+.22*sin(61*t+sin(a*3+t))),23,32);
    for(let i=0;i<7;i++){
      const y=.084+i*.039,z=.036-.0016*i*i, r=.146-.005*i;
      const rings: Parameters<Sculpt["loft"]>[0]=[];
      for(let j=-4;j<=4;j++) {
        const a=j*.46;
        rings.push([r*sin(a),y-.021*cos(a)+.006*sin(a*3+i),z-(r+.014)*cos(a),.012,.013]);
      }
      s.loft(rings,i%2 ? 0x6a2a29 : 0x54202a,6,14);
    }
    for(const sign of [-1,1])s.loft([[sign*.052,.33,-.115,.025,.022],[sign*.083,.208,-.10,.036,.032],
      [sign*.075,.081,-.112,.048,.048],[sign*.056,-.015,-.122,.013,.015]],0x63252a,11);
  } else if(part==="head") {
    sculptHead(s);
    s.splats.push(...orbitalSculpt(vultureOrbit,s.splats));
  } else if(part==="jaw"){
    s.loft([[0,0,0,.116,.055],[0,-.026,-.093,.114,.058],[0,-.019,-.187,.084,.038],
      [0,.005,-.283,.026,.011]],(_a,t)=>t>.59?0x9c7854:0x62202a,16);
    s.loft([[0,.024,.01,.083,.023],[0,.018,-.082,.073,.017],
      [0,.012,-.18,.044,.012],[0,.016,-.224,.008,.004]],0x42151e,12);
    for(const sign of [-1,1])s.loft([[sign*.113,.01,0,.02,.022],[sign*.108,.006,-.092,.016,.018],
      [sign*.076,.003,-.187,.014,.01],[0,.003,-.28,.013,.008]],0xb89672,9);
  } else if(part==="hand" || part==="thumb" || part==="fingers" || part==="fingertips"){
    wingHand(s,part,side);
  } else if(part==="arm" || part==="forearm"){
    sculptWing(s,part,side);
  } else if(part==="tail"){
    for(let i=-7;i<=7;i++){
      const u=i/7;
      feather(s,[.124*u,.028-.022*u*u,0],[.42*u,-.015-.112*u*u,1.14-.2*u*u+.037*cos(i*5)],
        .094,[1,0,0],flights[(i+10)%5]);
      feather(s,[.11*u,.044,0],[.37*u,.055-.1*u*u,.69+.07*sin(i*11)],.095,[1,0,0],coverts[(i+7)%7]);
    }
  } else if(part==="thigh"){
    s.loft([[0,.08,0,.125,.151],[0,-.08,.014,.169,.185],[0,-.24,.017,.157,.154],
      [0,-.412,0,.094,.08]],mantle[1],16);
    for(let k=0;k<3;k++)row(s,-.053-.103*k,0,.167-k*.014,.187-k*.023,.183,.002,.018,12,k);
  } else if(part==="shin"){
    s.loft([[0,.064,0,.087,.08],[0,-.083,.025,.113,.129],[0,-.194,.015,.081,.093],
      [0,-.35,0,.048,.044],[0,-.427,0,.061,.068],[0,-.466,0,.02,.018]],(_a,t)=>t<.56?mantle[1]:0x62484a,13);
    row(s,-.048,.023,.105,.136,.22,-.028,.01,12,1);
  } else if(part==="pastern"){
    s.loft([[0,.03,0,.057,.054],[0,-.09,-.024,.04,.046],[0,-.25,-.081,.036,.039],
      [0,-.325,-.109,.064,.073]],(_a,t)=>sin(t*110)>.2?0x806461:0x543e43,15,36);
  } else if(part==="foot"){
    for(const [x,z] of [[-.157,-.17],[0,-.276],[.165,-.17],[0,.124]]){
      s.loft([[0,.017,0,.057,.051],[x*.45,-.006,z*.43,.031,.033],[x*.68,-.012,z*.69,.039,.039],
        [x*.86,-.018,z*.84,.024,.026],[x,-.016,z,.026,.03]],(_a,t)=>cos(39*t)>.6?0x594343:0x83665c,11,18);
      s.loft([[x*.97,-.009,z*.97,.02,.022],[x*1.10,-.011,z*1.10,.022,.02],
        [x*1.20,-.037,z*1.2,.013,.013],[x*1.23,-.063,z*1.23,.002,.003]],0x30272a,9);
    }
  }
  // Depth-writing tufts must blend over the vane beneath them.
  return s.splats.sort((a,b)=>Number(!!a.fiber)-Number(!!b.fiber));
}

// Author the sweep of each section in the bird's frame. Resolving back into
// the joint frame keeps a wing from diving underground as the chest heaves.
const axisY=new T.Vector3(0,1,0);
const angles=new T.Euler();
const frame=new T.Quaternion(), twist=new T.Quaternion();
export function mantleWing(shoulder:T.Object3D, elbow:T.Object3D, wrist:T.Object3D,
  side:number, cycle:number, beat:number, flinch:number, casting:number) {
  frame.copy(shoulder.parent!.quaternion);
  function section(joint:T.Object3D,index:number,sweep:number,lift:number,pitch:number,raised:number) {
    const t=cycle-.031*index+.012*side;
    const smooth=T.MathUtils.smootherstep;
    const fan=casting*smooth(t,.08,.32)*(1-smooth(t,.71,.926));
    const gather=casting*smooth(t,.02,.105)*(1-smooth(t,.105,.26));
    const heave=casting*smooth(t,.125,.31)*(1-smooth(t,.315,.455));
    const pump=casting*Math.sin((t-.47)*25)*smooth(t,.37,.53)*(1-smooth(t,.73,.88));
    const fold=casting*smooth(t,.695,.788)*(1-smooth(t,.785,.926));
    const elevation=T.MathUtils.lerp(lift,raised,fan)+.50*heave-.19*gather+.29*fold+
      (.094+.048*index)*pump+.49*flinch+beat*(1-.8*fan);
    const rake=T.MathUtils.lerp(sweep,index===0 ? .63 : index===1 ? -.62 : .27,fan)+.06*pump-.29*flinch;
    const roll=T.MathUtils.lerp(pitch,.73+.16*index,fan)+.14*heave-.103*pump;
    joint.quaternion.copy(frame).invert();
    frame.setFromEuler(angles.set(0,-side*rake,side*(Math.PI/2+elevation),"YZX"))
      .multiply(twist.setFromAxisAngle(axisY,-side*roll));
    joint.quaternion.multiply(frame);
  }
  section(shoulder,0,1.06,.01,1.14,.43);
  section(elbow,1,1.48,-.19,1.31,.35);
  section(wrist,2,1.91,-.77,1.02,.18);
}
