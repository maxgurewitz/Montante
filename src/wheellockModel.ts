import * as T from "three";
import { Surface } from "./heroSurface";
import { cloud } from "./splats";

const walnut={m:0,rough:.46,continuous:true}, steel={m:.78,rough:.29,continuous:true};
const brass={m:.68,rough:.37}, leather={m:0,rough:.78};
const iron=0x636263, bright=0xbab5a8, bronze=0xc08d50;
const tau=2*Math.PI;
const v=(x:number,y:number,z:number)=>new T.Vector3(x,y,z);
export const muzzle = v(0,-.497,.079);

// The hand pivot stays at the crook of the stock. Local -Y runs down
// the length of the weapon and the exposed wheel faces -X.
function pistolSurface(){
  const s=new Surface();
  const grain=(u:number,t:number)=>{
    const stripe=Math.sin(97*u+7*Math.sin(5*t+8*u)+18*t);
    return new T.Color(0x64321d).lerp(new T.Color(0xa56138),.42+.19*stripe+.18*Math.sin(41*u+4*t)).getHex();
  };
  s.loft([[.09,.022,.021,0,-.043],[.025,.019,.02,0,-.014],[-.058,.024,.033,0,.023],
    [-.128,.025,.039,0,.035],[-.196,.022,.028,0,.039],[-.245,.017,.016,0,.048],
    [-.457,.013,.011,0,.051]],grain,walnut,18,62,.81);
  // Turned ball butt with an inlaid equator and a small metal button.
  s.loft([[.065,.019,.019,0,-.033],[.079,.037,.035,0,-.04],[.096,.041,.041,0,-.047],
    [.117,.034,.033,0,-.054],[.132,.008,.009,0,-.058]],grain,walnut,18,12);
  s.loft([[.093,.042,.042,0,-.046],[.099,.042,.042,0,-.048]],bronze,brass,19,2);
  s.stud(v(0,.133,-.058),.008,bright,steel);
  // Faceted steel, a dark open muzzle, and the slender rod along the fore-end.
  const barrel=(start:number,end:number,r:number,color:number,steps:number)=>{
    s.loft([[start,r,r,0,.079],[end,r,r,0,.079]],color,steel,12,steps,.89);
  };
  barrel(-.105,-.49,.017,iron,39);
  for(const y of [-.12,-.214,-.399,-.453,-.497])barrel(y,y+.009,.019,bright,2);
  s.sheet((u,t)=>v(.016*t*Math.sin(tau*u),-.496,.079+.016*t*Math.cos(tau*u)),14,4,0x120f0e,leather);
  s.loft([[-.22,.004,.004,0,.029],[-.464,.004,.004,0,.029]],bright,steel,7,24);
  for(const y of [-.246,-.385,-.444])s.box([0,y,.036],.009,.005,.009,bronze,brass);
  // Scalloped lockplate, wheel, axle and the hinged cock.
  s.loft([[-.025,.004,.007,-.021,.018],[-.104,.007,.034,-.024,.036],
    [-.165,.006,.033,-.023,.043],[-.206,.004,.008,-.02,.041]],0x817d72,steel,12,23);
  const wheel=(x:number,r:number,color:number)=>{
    s.sheet((u,t)=>v(x-.004*Math.cos(t*1.57),-.133+r*t*Math.sin(tau*u),.035+r*t*Math.cos(tau*u)),20,6,color,steel);
  };
  wheel(-.031,.032,0x302a24);wheel(-.035,.027,bright);wheel(-.04,.009,iron);
  s.box([-.047,-.133,.035],.005,.006,.006,bronze,brass);
  s.seam([[-.035,-.185,.023],[-.045,-.199,.041],[-.043,-.19,.101],[-.036,-.154,.098],
    [-.034,-.149,.074]],.006,bright,steel);
  s.box([-.035,-.153,.085],.012,.009,.017,iron,steel);
  for(const y of [-.067,-.164,-.183])s.stud(v(-.034,y,.032),.005,bright,steel);
  // Open trigger bow and hook.
  s.sheet((u,t)=>v(.005*Math.sin(tau*u),-.065+(.056+.003*Math.cos(tau*u))*Math.cos(Math.PI*t),
    .003-(.048+.003*Math.cos(tau*u))*Math.sin(Math.PI*t)),7,27,0x98938b,steel);
  s.seam([[0,-.089,.008],[0,-.082,-.012],[0,-.07,-.024],[0,-.059,-.026]],.004,iron,steel);
  return s.items;
}

let samples:ReturnType<typeof pistolSurface>|undefined;
export function wheellockModel(){
  return cloud(samples??=pistolSurface());
}

export function pistolOnCloth(){
  const group=new T.Group(), pistol=wheellockModel();
  pistol.rotation.z=-Math.PI/2;
  pistol.position.set(.18,-.01,-.04);
  group.add(pistol);
  return group;
}

export function beltHook(){
  const s=new Surface();
  s.seam([[-.203,.129,-.087],[-.224,.097,-.119],[-.222,.039,-.166],[-.205,.023,-.185]],.011,0x613823,leather);
  s.sheet((u,t)=>v(-.207+(.021+.004*Math.cos(tau*u))*Math.cos(tau*t),
    .013+(.021+.004*Math.cos(tau*u))*Math.sin(tau*t),-.185+.004*Math.sin(tau*u)),7,22,bronze,brass);
  s.stud(v(-.226,.074,-.135),.006,bright,steel);
  return cloud(s.items);
}
