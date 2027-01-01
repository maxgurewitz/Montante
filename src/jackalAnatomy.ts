import { Color, Vector3 } from "three";
import type { Sculpt, TubeRing } from "./enemySurface";
import { skinOfHand } from "./humanSkin";
import type { Splat } from "./splats";

type V = [number, number, number];
export const jackalHock:V = [0,-.47,.15];
export const jackalAnkle:V = [0,-.155,-.095];
// Both hands are authored around the stave/string contact. The wrist is behind
// it, and four parallel knuckles share a hinge across the width of the palm.
export const jackalWrist = (side:number):V => [side*.063,-.022,.152];
export const jackalKnuckles = (side:number):V => [side*.075,.002,-.030];
export const jackalFingerJoint = (side:number):V => [side*.062,0,-.095];
export const jackalThumbJoint = (side:number):V => [side*.048,.040,.080];
export const jackalToeJoint:V = [0,-.099,-.203];
export type JackalExtremity="hand"|"thumb"|"fingers"|"fingertips"|"foot"|"toes";
export function isJackalExtremity(part:string):part is JackalExtremity {
  return part==="hand" || part==="thumb" || part==="fingers" || part==="fingertips" || part==="foot" || part==="toes";
}

const hide = new Color(0x25252c), ridge = new Color(0x57565f);
function skin(angle:number,t:number) {
  const creases=Math.max(0,Math.cos(19*t+1.1*Math.sin(angle)))**8;
  return hide.clone().lerp(ridge,.15+.20*Math.cos(angle)**2+.13*Math.sin(Math.PI*t)-.15*creases);
}
const nailRoot = new Color(0x29282c), horn = new Color(0x8b8581);
function nail(angle:number,t:number) {
  return nailRoot.clone().lerp(horn,.11+.53*t*t+.11*Math.max(0,Math.cos(angle*3)));
}

// The palm runs forward from the wrist, and the fingers on from it.
const at=new Vector3(), tone=new Color();
function humanHand(splat:Splat,[x,y,z]:V) {
  at.set(splat.p[0]+x,splat.p[1]+y,splat.p[2]+z);
  skinOfHand(tone.set(splat.c),at,jackalWrist(1)[2]-at.z,true);
  splat.c=tone.clone();
}
// The end of the forearm has some of it too, where it runs into the hand.
export function humanWrist(splats:Splat[]) {
  const length=Math.max(...splats.map(splat=>-splat.p[1]))-.03;
  for(const splat of splats){
    skinOfHand(tone.set(splat.c),at.fromArray(splat.p),-at.y-length,true);
    splat.c=tone.clone();
  }
  return splats;
}

export function sculptJackalExtremity(p:Sculpt,part:JackalExtremity,side:number) {
  const sockets:Record<JackalExtremity,V>={foot:[0,0,0],toes:jackalToeJoint,hand:jackalWrist(side),
    fingers:jackalKnuckles(side),fingertips:jackalFingerJoint(side),thumb:jackalThumbJoint(side)};
  const origin=sockets[part];
  function surface(rings:TubeRing[], keratin=false, around=12, along=rings.length*2) {
    const local:TubeRing[]=rings.map(([x,y,z,w,h])=>[side*x-origin[0],y-origin[1],z-origin[2],w,h]);
    const first=p.splats.length;
    p.loft(local,keratin ? nail : skin,around,along);
    for(let j=first;j<p.splats.length;j++){
      const splat=p.splats[j];
      if(keratin)splat.rough=.4;
      else if(part!=="foot" && part!=="toes")humanHand(splat,origin);
    }
  }
  if(part==="foot" || part==="toes"){
    // The medial edge rises between the calcaneus and the ball of the big toe.
    if(part==="foot"){
      surface([[.004,-.077,.136,.018,.022],[.002,-.070,.102,.068,.075],
      [.012,-.040,.035,.070,.089],[.025,-.041,-.045,.057,.055],
      [.012,-.070,-.12,.084,.060],[-.008,-.092,-.187,.111,.053],
      [-.009,-.103,-.226,.105,.040],[-.014,-.104,-.246,.067,.027]],false,22,24);
      surface([[.006,.025,.026,.042,.044],[.009,-.004,.044,.055,.058],
      [.012,-.054,.078,.052,.046],[.013,-.102,.102,.039,.030]],false,14,10);
    }
    const tips=[.382,.363,.338,.310,.277], widths=[.032,.023,.021,.018,.015];
    for(let i=0;i<5;i++){
      const x=[-.083,-.028,.018,.059,.094][i], w=widths[i], end=-tips[i], splay=(i-1.6)*.006;
      const start=-.212+i*.008, joint=start+(end-start)*.57;
      if(part==="foot"){
        // Extensor tendons fan from the ankle into the knuckles.
        surface([[x*.28,-.004,-.020,.003,.003],[x*.58,-.012,-.100,.006,.005],
          [x*.86,-.038,-.170,.007,.006],[x,-.068,start,.003,.003]],false,7,7);
        continue;
      }
      surface([[x*.84,-.091,start+.035,w*1.12,w*1.12],[x,-.097,start,w*1.08,w*1.09],
        [x+splay*.4,-.103,joint,w*.83,w*.80],[x+splay*.72,-.101,joint-.016,w*.9,w*.85],
        [x+splay,-.116,end+.013,w*.86,w*.70],[x+splay,-.118,end,w*.44,w*.44]],false,12,12);
      surface([[x+splay*.75,-.094,end+.037,w*.45,.004],[x+splay,-.094,end+.020,w*.62,.006],
        [x+splay,-.103,end+.003,w*.47,.005],[x+splay-.002,-.116,end-.013,w*.07,.002]],true,10,7);
    }
    return;
  }
  if(part==="hand"){
    // Thenar and hypothenar masses taper back to a narrow wrist. The wide
    // axis of the palm lies along Y, so the four fingers stack on the stave.
    surface([[.058,-.021,.191,.041,.047],[.064,-.019,.147,.050,.057],
      [.071,-.014,.103,.051,.073],[.078,-.007,.046,.040,.096],
      [.079,-.002,-.006,.035,.102],[.075,0,-.041,.025,.084]],false,20,18);
    surface([[.058,.024,.110,.025,.027],[.044,.040,.083,.035,.036],
      [.032,.055,.059,.027,.027]],false,13,8);
    for(let i=0;i<4;i++){
      const y=.068-.047*i;
      surface([[.097,y*.37,.125,.002,.002],[.111,y*.64,.075,.004,.003],
        [.109,y*.86,.019,.005,.004],[.097,y,-.023,.003,.003]],false,7,7);
    }
    return;
  }
  if(part==="thumb"){
    surface([[.054,.028,.093,.027,.029],[.037,.047,.067,.034,.034],
      [.017,.072,.045,.028,.030],[-.007,.091,.034,.024,.024],
      [-.036,.093,.011,.022,.020],[-.048,.081,-.014,.014,.014]],false,13,13);
    surface([[-.027,.108,.018,.012,.005],[-.041,.104,.004,.013,.007],
      [-.052,.091,-.014,.009,.005],[-.055,.078,-.027,.002,.002]],true,10,7);
    return;
  }
  // Four separate hooked fingers. Each has a proximal knuckle, a narrower
  // middle joint and a flattened nail growing out over the distal phalanx.
  for(let i=0;i<4;i++){
    const y=.067-.046*i, length=[.94,1,.92,.73][i], w=[.021,.022,.020,.017][i];
    const jointZ=-.038-.064*length, tipX=.078-(side<0 ? .119 : .090)*length;
    if(part==="fingers"){
      surface([[.073,y,-.015,w*.84,w*.90],[.080,y,-.037,w*1.12,w],
        [.079,y-.003,-.035-.042*length,w*.79,w*.80],[.064,y-.006,jointZ,w,w*.96],
        [.057,y-.007,jointZ-.003,w*.79,w*.8]],false,12,10);
      continue;
    }
    const tipZ=side<0 ? -.046 : -.014;
    surface([[.070,y-.004,jointZ+.006,w*.76,w*.79],[.061,y-.006,jointZ,w*.98,w*.95],
      [.034,y-.008,jointZ-.004,w*.74,w*.72],[tipX+.009,y-.011,(jointZ+tipZ)*.5,w*.82,w*.76],
      [tipX,y-.015,tipZ,w*.47,w*.43]],false,12,12);
    const mid=(jointZ+tipZ)*.5;
    surface([[tipX+.007,y-.007,mid-.015,.005,w*.45],
      [tipX-.004,y-.009,mid,.007,w*.62],[tipX-.008,y-.013,tipZ+.002,.006,w*.42],
      [tipX-.004,y-.018,tipZ+.018,.002,.002]],true,10,7);
  }
}
