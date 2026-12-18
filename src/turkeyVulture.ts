import * as T from "three";
import { sculptSamples, vultureHinge, vultureOrbit, type SculptLayout } from "./creatureSculpt";
import { orbitalSculpt } from "./chimeraEyes";
import type { EnemyPart, Sculpt, TubeRing } from "./enemySurface";

type V = [number, number, number];
export const vultureHock: V = [0, -.43, 0];
export const vultureAnkle: V = [0, -.335, -.115];
export const vultureToeJoint: V = [0, -.028, -.188];
export const vultureWrist: V = [0, -.43, 0];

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
  const plume={root:from,shaft:axis.clone().multiplyScalar(length).toArray()};
  s.splats.push({plume,p:base.clone().addScaledVector(axis,.5*length).toArray(),s:[breadth,.51*length,.095*breadth],q,c,skin:"plume"});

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
    s.splats.push({plume,p:center.toArray(),s:[radius,half,.15*radius],q:rotation,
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
    s.loft([[0,.064,-.005,.026,.029],[0,.023,-.008,.048,.054],[0,-.045,-.036,.057,.089],
      [0,-.135,-.069,.066,.156],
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
        s.loft([[r*.54,.004,-.035+knuckle*.16,.008,.011],[r*1.13,-.13,-.07+knuckle*.64,.016,.013],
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
  // Scapulars overlap the leading edge. Their roots stay in the wing;
  // the tips follow the arm as the elbow opens.
  if(!outer)for(let j=0;j<2;j++)for(let i=-7;i<=7;i++){
    const a=i*.253+.114*j, x=sin(a), z=cos(a), r=.113+.034*j;
    feather(s,[r*x,.038-j*.099,r*z],[x*(r+.061),-.18-j*.093+.034*sin(6*a),.098+.205*z],
      .051,[z,0,-x],mantle[(i+j+9)%7]);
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

// Lower edge of the side study in the closed pose. Give the two bills
// separate interiors so the palate and tongue are visible during the cast.
function mandible(s:Sculpt) {
  const [,hy,hz]=vultureHinge;
  const ring=(z:number,y:number,w:number,r:number):[number,number,number,number,number] =>
    [0,y-hy,z-hz,w,r];
  s.loft([ring(-.108,.076,.047,.026),ring(-.158,.062,.111,.056),
    ring(-.218,.054,.092,.047),ring(-.272,.058,.082,.031),
    ring(-.335,.050,.061,.027),ring(-.377,.041,.043,.021),
    ring(-.4,.033,.025,.012),ring(-.42,.027,.004,.005)],0xb49172,24,29);
  const start=s.splats.length;
  s.loft([ring(-.125,.088,.057,.041),ring(-.191,.078,.078,.031),
    ring(-.245,.075,.064,.022),ring(-.319,.062,.043,.014),
    ring(-.388,.034,.017,.007)],0x3c1018,18,17);
  s.loft([ring(-.149,.094,.042,.027),ring(-.215,.093,.061,.021),
    ring(-.289,.072,.033,.015),ring(-.355,.045,.006,.005)],0x823d42,12,12);
  for(let i=start;i<s.splats.length;i++)s.splats[i].skin="mouth";
}

function dressHead(s:Sculpt) {
  s.splats.push(...orbitalSculpt(vultureOrbit,s.splats));
  const start=s.splats.length;
  s.loft([[0,.094,-.129,.057,.063],[0,.098,-.194,.079,.034],
    [0,.089,-.265,.065,.023],[0,.069,-.324,.063,.016],[0,.049,-.374,.022,.006]],
    0x3a151a,16,15);
  for(let i=start;i<s.splats.length;i++)s.splats[i].skin="mouth";
  // Thread short nape feathers out from under the bare crown. Keep the
  // forward edge behind the temples so it never crosses the moving lids.
  for(let j=0;j<3;j++)for(let i=-10;i<=10;i++){
    const a=i*.136+.043*j, x=sin(a), b=cos(a), k=i*11+j*7;
    const y=.312-.063*j-.064*x*x, r=.139+.019*j;
    feather(s,[r*x,y,.011+r*b],[x*(r+.045),y-.117+.042*sin(k),.101+b*(r+.011)],
      .033,[b,0,-x],mantle[(k+140)%7]);
  }
}

function dressBreast(s:Sculpt) {
  // Sparse mantle over the continuous feather bed. Leave the bare keel
  // visible between the shoulders, including when the wings open.
  for(let j=0;j<4;j++)for(let i=-11;i<=11;i++){
    const a=i*.181+j*.069, x=sin(a), b=cos(a);
    const y=.609-.157*j, r=[.31,.381,.354,.30][j];
    feather(s,[x*r,y,b*r*.77-.045+j*.026],
      [x*(r+.048),y-.218+.038*sin(i*7+j),b*r*.89+.026+.027*j],
      .056,[b,0,-x],coverts[(i+21+3*j)%7]);
  }
  const ruff=[0x78675c,0x655546,0x96836a,0x554a40,0x806d5c];
  for(let i=0;i<44;i++){
    const a=2.4*i, x=sin(a), b=cos(a);
    feather(s,[.185*x,.57,-.098+.178*b],[.343*x,.438+.059*sin(a*6),-.11+.288*b],
      .059,[b,0,-x],coverts[i%7]);
  }
  for(let i=0;i<60;i++){
    const a=2.4*i, x=sin(a), b=cos(a), r=.185+.026*sin(i*8);
    feather(s,[r*x,.600,-.117+r*b],[.29*x,.73+.059*sin(7*a),-.097+.29*b],
      .026,[b,0,-x],ruff[i%5]);
  }
}

// Blend through the shoulder, elbow, knee and base of the neck. The
// derivative carries each splat's tangent frame along with its centre.
function bindJoint(s:Sculpt,neck:boolean) {
  const axis=new T.Vector3(), span=neck ? .24 : .143;
  for(const p of s.splats){
    if(!p.q || p.skin || p.fiber) continue;
    const t=T.MathUtils.clamp((neck ? .19-p.p[1] : p.p[1]+.118)/span,0,1);
    if(t<=0)continue;
    p.parentWeight=t*t*(3-2*t);
    const slope=(neck ? -1 : 1)*6*t*(1-t)/span;
    p.parentSlope=[slope*axis.set(1,0,0).applyQuaternion(p.q).y,
      slope*axis.set(0,1,0).applyQuaternion(p.q).y];
  }
}

// Author the heel, tendons and digits in ankle space so that the roots
// of all five toes slip under the ball when the heel rolls off the ground.
function vultureFoot(s:Sculpt, part:"foot"|"toes", side:number) {
  const origin:V=part==="foot" ? [0,0,0] : vultureToeJoint;
  const skin=new T.Color(0x976453), bone=new T.Color(0x817158), bed=new T.Color(0x302225);
  function flesh(a:number,t:number) {
    const fold=Math.max(0,cos(29*t+.65*sin(a)))**8;
    return bruise.clone().lerp(skin,.51-.12*sin(a)+.05*cos(6*a+8*t)-.10*fold);
  }
  function surface(rings:TubeRing[],around:number,along:number,nail=false) {
    const start=s.splats.length;
    s.loft(rings.map(([x,y,z,w,h])=>[x*side,y-origin[1],z-origin[2],w,h]),
      nail ? (a,t)=>bed.clone().lerp(bone,.2+.52*t+.08*cos(8*a)) : flesh,around,along);
    if(nail)for(let i=start;i<s.splats.length;i++)s.splats[i].rough=.36;
  }
  // Inside to outside: root, pad centre, reach, half-width. The first toe
  // is heavy and nearly straight, the smaller ones curl and spread laterally.
  const digits=[
    [-.073,-.089,.345,.034],[-.018,-.022,.333,.024],
    [.029,.033,.314,.021],[.069,.081,.291,.019],[.098,.119,.26,.016],
  ];
  if(part==="foot"){
    surface([[0,-.012,.091,.017,.019],[0,-.009,.067,.052,.051],
      [.003,-.004,.014,.061,.062],[.008,-.004,-.038,.062,.055],
      [.012,-.009,-.087,.073,.047],[.009,-.016,-.135,.102,.046],
      [.002,-.024,-.17,.114,.04],[-.005,-.029,-.192,.098,.031],
      [-.021,-.031,-.208,.055,.02]],32,33);
    // Raise the arch on the inside and sculpt extensor tendons directly
    // into the dorsum. The ridges spread from the ankle towards each digit.
    for(const p of s.splats){
      const [x,y,z]=p.p;
      const arch=Math.max(0,1-((z+.066)/.102)**2)**2;
      p.p[1]+=arch*T.MathUtils.smoothstep(-side*x,-.053,.04)*Math.max(0,-y)*.6;
      p.p[2]+=.020*T.MathUtils.smoothstep(-z,.148,.216)*T.MathUtils.smoothstep(side*x,.005,.095);
      const t=T.MathUtils.smoothstep(-z,.01,.18);
      for(const [root] of digits){
        const offset=side*x-root*(.26+.74*t);
        const ridge=Math.exp(-((offset/.012)**2))*sin(Math.PI*t)*T.MathUtils.smoothstep(y,-.014,.012);
        p.p[1]+=.005*ridge;
        (p.c as T.Color).multiplyScalar(1+.17*ridge);
      }
    }
    return;
  }
  for(const [i,[x,tip,length,w]] of digits.entries()){
    const root=-.171+i*.004, z=-length, mid=(root+z)*.5;
    const pad=-.063+w*.79, joint=(x+tip)*.5;
    surface([[x*.87,-.024,root,w*1.14,w*1.04],[x,-.027,root-.029,w*1.07,w],
      [joint,pad+.010,mid+.01,w*.78,w*.76],[joint,pad+.012,mid-.006,w*.92,w*.88],
      [tip,pad+.003,z+w*1.49,w*.73,w*.69],[tip,pad,z+w*.77,w*.94,.79*w],
      [tip,pad,z+.005,w*.72,w*.60],[tip,pad,z,w*.26,w*.22]],14,21);
    const top=pad+w*.74;
    surface([[tip,top-.003,z+w*1.17,w*.32,.003],[tip,top,z+w*.93,w*.57,.004],
      [tip,top-.002,z+w*.4,w*.58,.004],[tip,top-w*.20,z+.002,w*.51,.003],
      [tip,top-w*.33,z-.002,w*.34,.002]],9,8,true);
  }
}

export function sculptVulture(s:Sculpt, part:EnemyPart, side:number,
  layout:SculptLayout|undefined) {
  if(layout && part!=="jaw") s.splats.push(...sculptSamples(layout));
  if (part === "hip") {
    s.loft([[0,.16,-.12,.16,.18],[0,.12,.02,.32,.29],[0,.012,.16,.30,.255],[0,0,.37,.09,.09]],mantle[1],18);
    row(s,.095,.068,.29,.22,.23,.026,.16,20,1);
  } else if (part === "spine") {
    dressBreast(s);
  } else if(part==="neck") {
    // Broad flaring base, taut throat and overhanging nape. Put folds
    // in the actual hide, with shallow transverse wrinkles in the material.
    s.loft([[0,-.19,.085,.103,.067],[0,-.083,.051,.16,.134],
      [0,.018,.042,.178,.156],[0,.135,.042,.134,.141],[0,.281,.021,.116,.129],
      [0,.39,-.051,.123,.141],[0,.446,-.142,.119,.119],
      [0,.494,-.228,.062,.073]],sinew,36,47);
    for(const p of s.splats) {
      const [x,y,z]=p.p;
      const front=1-T.MathUtils.smoothstep(z,-.116,.021);
      const envelope=front*T.MathUtils.smoothstep(y,-.032,.127)*(1-T.MathUtils.smoothstep(y,.284,.438));
      const crease=sin(86*y-3*cos(x*19)+.64*sin(21*y+28*x));
      p.p[2]+=envelope*(.005*crease-.012*cos(75*x+sin(y*19)));
    }
  } else if(part==="head") {
    dressHead(s);
  } else if(part==="jaw"){
    mandible(s);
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
    row(s,-.061,0,.142,.156,.179,.015,.022,15,2);
  } else if(part==="shin"){
    row(s,-.013,.043,.079,.089,.119,-.015,.026,10,1);
  } else if(part==="pastern"){
    s.loft([[0,.073,0,.023,.028],[0,.021,0,.042,.044],[0,-.042,-.008,.046,.043],
      [0,-.157,-.047,.032,.036],[0,-.261,-.088,.039,.042],[0,-.325,-.109,.054,.055]],
      (a,t)=>sinew(a,t).lerp(new T.Color(sin(t*99+1.5*cos(a))>.56?0x594836:0x715b45),
        1-T.MathUtils.smoothstep(t,.45,.95)),16,41);
  } else if(part==="foot" || part==="toes"){
    vultureFoot(s,part,side);
  }
  if(part==="arm" || part==="forearm" || part==="hand" || part==="neck" || part==="shin")bindJoint(s,part==="neck");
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
