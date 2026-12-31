import * as T from "three";
import { orbitalSculpt } from "./chimeraEyes";
import { jawSocket } from "./creatureSculpt";
import { growAlong } from "./hornSurface";
import type { EnemyPart, Sculpt, TubeRing } from "./enemySurface";

const {sin,cos,exp,abs,PI}=Math;
const smooth=T.MathUtils.smoothstep;
const ridge=(x:number,w:number)=>exp(-((x/w)**2));
const flesh=()=>new T.Color(0x72483c);
export function minotaurSculpted(part:string) {
  return part==="head" || part==="jaw" || part==="spine" || part==="arm" || part==="forearm";
}
export const minotaurLip:[number,number,number]=[0,.054,-.526];
export const minotaurOrbit={
  place:[.127,.298,-.360],normal:[.21,-.25,-.95],radius:.055,lidHeight:.76,lidTilt:.26,
  front:[.109,.476,.043,.027],side:[.216,.482,.041,.027],mid:.5,
};

// Flesh sections from the chin to the poll. The forward plane carries
// the brow, hollows of the orbits, cheekbones and the broad nasal bridge.
function skull(s:Sculpt) {
  const profile=new T.CatmullRomCurve3([
    [.075,-.21,.067],[.189,-.224,.238],[.244,-.184,.286],
    [.31,-.084,.329],[.345,-.064,.388],[.326,-.045,.399],
    [.325,-.024,.389],[.321,-.013,.368],[.288,.015,.324],
    [.251,.03,.281],[.177,.022,.19],[.005,0,.006],
  ].map(p=>new T.Vector3(...p)));
  s.shell(84,57,(a,t)=>{
    const r=profile.getPoint(t), x=r.x*sin(a), y=-.063+.766*t-.061*smooth(t,.76,1), u=abs(x);
    const brow=ridge(y-.33-.27*u,.051)*ridge(u-.124,.118);
    const orbit=ridge(u-.127,.078)*ridge(y-.309,.059);
    const cheek=ridge(u-.175,.105)*ridge(y-.224-.094*u,.071);
    const nose=ridge(u,.064+.12*smooth(.28-y,0,.19))*ridge(y-.194,.137);
    const muzzle=exp(-((u/.149)**4))*ridge(y-.116,.087);
    const sneer=ridge(u-.101-.41*(.2-y),.016)*ridge(y-.152,.09);
    const furrow=ridge(y-.432,.11)*ridge(u,.18)*sin(167*y+3*cos(12*x));
    const relief=.092*brow-.041*orbit+.063*cheek+.094*nose+.124*muzzle-.027*sneer+.004*furrow;
    // Sweep the underside back into the palate above the moving lip.
    const palate=.141*(1-smooth(t,0,.34))*smooth(cos(a),.32,.83);
    return [x,y+palate,r.y-r.z*cos(a)-relief*smooth(cos(a),.21,.87)];
  },flesh);
  mane(s,"head");
  // A separate pair of swept horns leaves open space above the temples.
  // Keratin growth rings follow the curve, thinning to a scarred point.
  for(const side of [-1,1]){
    const first=s.splats.length;
    const horn=new T.CatmullRomCurve3([
      [.171,.424,-.096],[.345,.365,-.106],[.507,.347,-.139],
      [.641,.458,-.105],[.685,.594,-.133],[.64,.709,-.208],
      [.55,.783,-.315],[.506,.80,-.39],
    ].map(([x,y,z])=>new T.Vector3(x*side,y,z)));
    s.shell(25,67,(a,t)=>{
      const tangent=horn.getTangent(t);
      const cross=new T.Vector3(0,0,1).cross(tangent).normalize();
      const along=tangent.clone().cross(cross);
      const growth=sin(111*t+.43*sin(a*3)+3*t*t);
      const r=(.142*(1-t)**.86+.002)*(1+.014*growth-.009*sin(a*11+5*t));
      return horn.getPoint(t).addScaledVector(cross,r*cos(a)).addScaledVector(along,r*sin(a)).toArray();
    },(a,t)=>new T.Color(0x32211e).lerp(new T.Color(0x948576),
      (.20+.60*t+.14*cos(111*t+.43*sin(a*3)+3*t*t))*(1-.89*smooth(t,.68,1))));
    for(let i=first;i<s.splats.length;i++)s.splats[i].rough=.26;
    growAlong(s.splats.slice(first),"horn",horn.getPoints(32).map(p=>p.toArray()),t=>smooth(t,.30,1));
    // A folded, downturned ear below each horn socket.
    s.shell(16,16,(a,t)=>{
      const fold=sin(PI*t)**.72;
      return [side*(.252+.273*t),.292-.159*t+.079*fold*sin(a),
        -.055+.074*t-.049*fold*(cos(a)-.8*cos(a)**5)];
    },flesh);
  }
  s.splats.push(...orbitalSculpt(minotaurOrbit,s.splats));
  // The nostrils recess into a wet bovine nose above a human philtrum.
  const start=s.splats.length;
  s.shell(50,23,(a,t)=>{
    const x=(.118+.061*t)*sin(a)*sin(PI*t)**.38;
    const y=.101+.143*t-.033*smooth(abs(x),.05,.149);
    const nostril=ridge(abs(x)-.081,.035)*ridge(y-.125-.55*abs(x),.022);
    return [x,y,-.572+.067*t-(.109*sin(PI*t)**.46-.031*nostril)*cos(a)];
  },(a,t,[x,y])=>new T.Color(0x483435).lerp(new T.Color(0x060305),
    smooth(ridge(abs(x)-.081,.046)*ridge(y-.125-.55*abs(x),.028),.18,.75)));
  for(let i=start;i<s.splats.length;i++){
    s.splats[i].skin="mouth";
    s.splats[i].rough=.31;
  }
  mouth(s,false);
}

// Keep the throat dark and continuous through the roar. Lower teeth and
// lip follow the jaw hinge, the upper row stays with the nose.
function mouth(s:Sculpt,lower:boolean) {
  const sign=lower ? -1:1;
  if(lower){
    // Wrap the throat around behind the tongue. Its upper edge stays on
    // the palate as the lower corners follow the jaw through a roar.
    s.shell(32,9,(a,t)=>{
      const fold=sin(PI*t);
      return [(.124-.018*fold)*sin(a),.111*t,
        -.429+.037*fold+.139*abs(cos(a))*(cos(a)>0 ? 1 : .7)];
    },a=>new T.Color(0x210c10).lerp(new T.Color(0x512322),abs(sin(a))**6));
    s.bindJoint(.012,.091);
    for(const p of s.splats)p.skin="mouth";
    s.loft([[0,.04,.028,.119,.085],[0,-.011,-.124,.228,.135],
      [0,-.046,-.296,.192,.083],[0,-.035,-.422,.134,.064],
      [0,-.041,-.485,.083,.046],[0,-.047,-.518,.026,.013]],flesh,28,22);
  }
  const lining=s.splats.length;
  const gum=.054+.041*sign;
  s.loft([[0,.027,-.162,.134,.105],[0,gum,-.31,.122,.037],
    [0,gum,-.439,.104,.024],[0,gum,-.51,.078,.015]],0x200a0f,18,13);
  if(lower)s.loft([[0,.032,-.24,.066,.043],[0,.038,-.36,.077,.032],
    [0,.03,-.43,.064,.022],[0,.026,-.473,.046,.01]],0x67272d,16,13);
  const lip:TubeRing[]=[];
  for(let i=-6;i<=6;i++){
    const u=i/6;
    lip.push([.13*u,.058+sign*(.031-.01*u*u)+.003*cos(u*8)-.012*u*u,
      -.543+.119*u*u+(lower ? .027 : 0),.018,.019]);
  }
  s.loft(lip,0x462926,11,26);
  for(let i=-4;i<=4;i++){
    const u=(i+(lower ? .33 : 0))/4.5, x=.108*u, z=-.529+.084*u*u+(lower ? .014 : 0);
    const root=.054+sign*.037-.008*u*u;
    const long=abs(i)===3, length=(long ? .061 : .038)+.005*sin(i*11+sign);
    const first=s.splats.length;
    s.loft([[x,root,z,.013,.011],[x,root-sign*.018,z-.005,.013,.011],
      [x*.98,root-sign*length,z-(long ? .013 : .006),long ? .003 : .01,.005]],
    (a,t)=>new T.Color(0x765137).lerp(new T.Color(0xd6bb8e),t*.83),8,6);
    growAlong(s.splats.slice(first),"tooth",[[x,root,z],[x*.98,root-sign*length,z-(long ? .013 : .006)]]);
  }
  for(let i=lining;i<s.splats.length;i++)s.splats[i].skin="mouth";
}

// Match the narrower waist and forward-hanging sternum to the shoulder
// sockets. The pectorals and ribs share one continuous skin with the back.
function torso(s:Sculpt){
  const sections=new T.CatmullRomCurve3([
    [.29,.258,.032],[.36,.29,.035],[.35,.285,.039],[.392,.313,.039],
    [.46,.352,.034],[.548,.39,.028],[.618,.404,.023],[.652,.38,.018],
    [.606,.32,.02],[.414,.262,.036],[.23,.183,.057],[.027,.044,.067],
  ].map(p=>new T.Vector3(...p)));
  s.shell(66,46,(a,t)=>{
    const r=sections.getPoint(t), x=r.x*sin(a), y=-.038+1.154*t, u=abs(x);
    const pec=.067*ridge(y-.68-.09*u,.144)*ridge(u-.246,.20);
    const line=.032*ridge(x,.029)*ridge(y-.54,.294);
    const ribs=.018*cos(44*y-8*u)*ridge(y-.418,.143)*ridge(u-.313,.134);
    const abdomen=.031*ridge(u-.10,.083)*ridge(y-.35,.238)*(.69+.31*cos(y*40));
    return [x,y,r.z-cos(a)*(r.y+smooth(cos(a),.04,.67)*(pec+abdomen+ribs-line))];
  },flesh);
  mane(s,"spine");
}

// Tapered tufts around the temples, nape and scapulae. The figure's fur
// springs use each strand's root to drag the tips through turns and impacts.
function mane(s:Sculpt,part:"head"|"spine"|"arm"){
  const head=part==="head";
  const count=s.splats.length, frame=new T.Matrix4();
  let seed=1931;
  const rand=()=>((seed=Math.imul(seed,1664525)+1013904223>>>0)/4294967296);
  for(let i=0;i<count;i++){
    const p=s.splats[i], [x,y,z]=p.p;
    const tuft=head ? abs(x)>.214 && y<.389 : part==="arm" ? y>-.125 : y>.51 && abs(x)>.355;
    const crown=head ? y>.477 && z>-.257 : y>.56 && z>0;
    if(!(tuft || crown) || rand()>.77)continue;
    const n=new T.Vector3(0,0,1).applyQuaternion(p.q!);
    const length=(tuft ? .137 : .093)*(.35+.92*rand());
    const axis=new T.Vector3(.36*n.x+.5*(rand()-.5),-.84+.43*n.y,.46*n.z+.29+.34*(rand()-.5));
    if(part==="arm")axis.x*=.53;
    if(head && crown)axis.set(.5*n.x+.61*(rand()-.5),.58*n.y-.18+.45*(rand()-.5),.66);
    axis.normalize();
    const across=axis.clone().cross(n).normalize();
    s.splats.push({p:new T.Vector3(...p.p).addScaledVector(axis,length*.44).toArray(),
      q:new T.Quaternion().setFromRotationMatrix(frame.makeBasis(across,axis,across.clone().cross(axis))),
      s:[.005+.008*rand(),length*.52,.0023],c:rand()<.6?0x392c2a:0x211c1d,fiber:true});
  }
}

function arm(s:Sculpt,lower:boolean,side:number) {
  if(!lower){
    const profile=new T.CatmullRomCurve3([
      [.042,.046,.06],[.095,.107,.06],[.134,.144,.055],[.153,.178,.043],
      [.158,.184,.032],[.191,.212,.018],[.22,.24,.006],[.211,.222,0],
      [.159,.174,-.011],[.029,.04,-.024],
    ].map(p=>new T.Vector3(...p)));
    s.shell(34,31,(a,t)=>{
      const r=profile.getPoint(t), y=-.588+.786*t;
      const biceps=.035*ridge(y+.29,.11)*ridge(cos(a)-1,.44);
      const triceps=.027*ridge(y+.267,.159)*ridge(cos(a)+1,.46);
      const tendon=.014*ridge(sin(a)-.67*side,.21)*ridge(y+.253,.127);
      return [r.z*side+sin(a)*(r.x-tendon),y,-cos(a)*(r.y+biceps+triceps)];
    },flesh);
    mane(s,"arm");
    return;
  }
  s.loft([[0,.196,0,.107,.124],[0,.123,0,.136,.151],[0,.019,0,.129,.132],[side*.016,-.127,-.005,.148,.153],
    [side*.014,-.227,-.01,.135,.133],[0,-.397,-.024,.089,.083],[0,-.47,-.052,.101,.089],
    [0,-.57,-.081,.146,.099],[0,-.637,-.094,.132,.072],[0,-.674,-.088,.078,.036]],flesh,24,36);
  // Splayed proximal knuckles curl towards the palm at different depths.
  for(let i=0;i<4;i++){
    const x=side*(i-1.5)*.063, length=[.199,.223,.192,.144][i], y=-.611+.01*i;
    const w=.035-i*.0019;
    s.loft([[x*.9,y+.042,-.102,w*1.18,w],[x,y-.014,-.134,w*1.09,w],
      [x*1.12,y-length*.50,-.143,w*.88,w*.91],[x*1.14,y-length*.65,-.116,w,w*.95],
      [x*1.09,y-length*.84,-.073,w*.72,w*.7],[x*.98,y-length*.89,-.013,w*.76,w*.72],
      [x*.89,y-length*.74,.026,w*.47,w*.41]],flesh,11,15);
  }
  s.loft([[-side*.065,-.485,-.065,.056,.067],[-side*.136,-.564,-.079,.054,.053],
    [-side*.161,-.647,-.053,.044,.043],[-side*.13,-.702,-.006,.039,.036],
    [-side*.079,-.703,.01,.02,.021]],flesh,12,15);
}

export function sculptMinotaur(s:Sculpt,part:EnemyPart,side:number,scale:T.Vector3) {
  if(part==="head")skull(s);
  else if(part==="jaw"){
    mouth(s,true);
    const hinge=new T.Vector3(...jawSocket).multiply(scale);
    for(const {p} of s.splats){p[1]-=hinge.y;p[2]-=hinge.z;}
  }
  else if(part==="spine")torso(s);
  else arm(s,part==="forearm",side);
  // Give the thin skin enough depth at grazing angles. Keep the rim of
  // the eye and the mouth interior on their own close-fitting surfaces.
  for(const p of s.splats)if(!p.fiber && !p.skin){
    p.s[0]*=1.06;
    p.s[1]*=1.06;
    p.s[2]=Math.max(p.s[2],.28*Math.min(p.s[0],p.s[1]));
  }
  if(part==="forearm")s.bindJoint(-.226,.112);
  return s.splats;
}
