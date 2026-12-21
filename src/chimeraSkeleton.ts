import { ramHornProfile } from "./chimeraRam";

export type ChimeraPart = "barrel" | "upper" | "lower" | "ankle" | "paw" | "lionNeck" | "ramNeck" |
  "lion" | "ram" | "serpent" | "lionJaw" | "serpentJaw" | "tail";
type Point=[number,number,number];
type Path=(a:Point,b:Point,base:number,end?:number,tint?:number)=>void;
type Bead=(at:Point,r:number,tint?:number)=>void;

// All coordinates are relative to the same joints as the living skin. In
// particular the long axis of the barrel is Z, and a tail link pivots
// about its middle, unlike any of the upright enemies.
export function traceChimera(part:ChimeraPart,tip:Point,path:Path,bead:Bead){
  const sides=[-1,1], origin:Point=[0,0,0];
  if(part==="barrel"){
    const back=(z:number)=>.255+.096*Math.cos((z+.44)*2.32);
    for(let i=0;i<18;i++){
      const z=-.97+.11*i, y=back(z);
      path([0,y,z],[0,back(z+.11),z+.11],.061,.054,.73);
      bead([0,y,z],.074);
      path([0,y,z],[0,y+.13-.036*z,z+.044],.043,.018,.84);
    }
    for(const s of sides){
      // The chest deepens towards the shoulders. Short floating ribs
      // taper into a waist in front of the two pelvic arches.
      for(let i=0;i<10;i++){
        const z=-.805+i*.119, swell=Math.sin(.55+i*.262);
        const width=.22+.172*swell, depth=.235+.15*swell;
        let a:Point=[0,back(z),z];
        for(let j=1;j<=9;j++){
          const angle=j*(2.97-.94*(i/9)**3)/9;
          const b:Point=[s*width*Math.sin(angle),back(z)-depth*(1-Math.cos(angle)),
            z+.128*Math.sin(angle)+.052*(1-Math.cos(angle))];
          path(a,b,.027-j*.001,.026-j*.001,.84+.14*Math.sin(angle));
          a=b;
        }
      }
      path([0,.32,-.73],[s*.31,.14,-.76],.049,.067);
      path([s*.31,.14,-.76],[s*.25,.38,-.38],.086,.036,.9);
      path([0,.25,.49],[s*.246,.24,.56],.053,.094);
      path([s*.246,.24,.56],[s*.232,.105,.76],.074,.087,.85);
      path([s*.232,.105,.76],[0,.16,.91],.056,.047);
    }
    path([0,-.305,-.80],[0,-.395,-.275],.034,.042,.8);
    path([0,back(.9),.9],[0,.13,1.12],.071,.052);
  }else if(part==="tail" || part==="lionNeck" || part==="ramNeck"){
    const tail=part==="tail", n=tail?3:part==="ramNeck"?8:5;
    const radius=tail?.044:part==="ramNeck"?.066:.087;
    const joint=(t:number):Point=>tail ? [0,0,.16-.32*t] :
      [tip[0]*t,tip[1]*t+.08*Math.sin(Math.PI*t),tip[2]*t];
    for(let i=0;i<n;i++){
      const a=joint(i/n), b=joint((i+1)/n);
      path(a,b,radius*.84,radius*.74,.69);
      const [x,y,z]=joint((i+.5)/n);
      bead([x,y,z],radius*1.13);
      for(const s of sides)
        path([x,y,z],[x+s*radius*1.95,y-radius*.51,z+.03],radius*.57,radius*.20,.88);
    }
  }else if(part==="upper" || part==="lower" || part==="ankle"){
    const r=part==="upper"?.061:part==="lower"?.040:.033;
    const knee:Point=[0,tip[1]*.45,part==="upper"?-.029:.025];
    path(origin,knee,r*1.28,r*.82);
    path(knee,tip,r*.82,r*1.13);
    for(const s of sides){
      bead([s*r*.65,0,0],r*1.19,.87);
      bead([s*r*.69,tip[1],0],r*1.22);
    }
    if(part==="lower")path([.04,.025,.055],[.036,tip[1],.02],.022,.017,.86);
    if(part==="ankle")path(origin,[0,.045,.103],.048,.032);
  }else if(part==="paw"){
    bead(origin,.058,.80);
    for(const digit of [-1.5,-.5,.5,1.5]){
      const x=digit*.053,z=-.242+.034*Math.abs(digit);
      path(origin,[x,-.012,z*.67],.022,.029);
      path([x,-.012,z*.67],[x*1.24,-.01,z],.027,.016,.78);
      path([x*1.24,-.01,z],[x*1.26,-.048,z-.043],.017,.005);
    }
  }else if(part==="lionJaw" || part==="serpentJaw"){
    const lion=part==="lionJaw", w=lion?.172:.103, z=lion?-.425:-.285;
    for(const s of sides){
      path([s*w,.077,0],[s*w,-.079,-.08],.038,.044);
      path([s*w,-.079,-.08],[s*w*.58,-.048,z],.043,.022,.88);
      path([s*w*.58,-.048,z],[0,-.049,z],.023);
      path([s*w*.58,-.048,z],[s*w*.5,lion?.072:.01,z-.021],.023,.004);
    }
  }else{
    const lion=part==="lion", ram=part==="ram";
    const r=lion?.258:ram?.213:.127, w=lion?.14:ram?.149:.132;
    const y=lion?.153:ram?.147:.075, z=lion?-.376:ram?-.185:-.203;
    const nose:Point=[0,ram?-.102:lion?-.057:.008,tip[2]];
    path([0,.38*r,.26*r],[0,.53*r,z*.54],r*.87,r,.92);
    path([0,.72*r,z*.69],nose,.65*r,.33*r,.89);
    for(const s of sides){
      // Recessed sockets, zygomatic arches, tapered fangs and incisors.
      const rim:Point=[s*(w+.45*r),y-.24*r,z+.4*r];
      // Set the shadow inside a sloping orbit, under the brow.
      const orbit=(angle:number):Point=>{
        const across=.41*r*Math.cos(angle), up=.39*r*Math.sin(angle);
        return [s*(w+.75*across-.24*up),y+up,z+.66*across+.27*up];
      };
      bead([s*(w-.065*r),y-.04*r,z+.085*r],r*.39,.04);
      for(let i=0;i<10;i++)
        path(orbit(i*Math.PI/5),orbit((i+1)*Math.PI/5),.086*r,.086*r,.83);
      path([0,y+.28*r,z],[s*(w+.39*r),y+.35*r,z+.22*r],.25*r,.19*r);
      path([s*(w+.39*r),y+.35*r,z+.22*r],rim,.18*r,.13*r);
      path(rim,[s*.74*r,y-.35*r,.18*r],.14*r,.21*r,.86);
      const fang:Point=[s*.45*r,nose[1]-.24*r,nose[2]+.035];
      path(rim,fang,.22*r,.14*r);
      path(fang,[fang[0]*.9,fang[1]-(lion?.153:ram?.045:.104),fang[2]+.014],.135*r,.006);
      for(let j=0;j<3;j++)bead([s*r*(.085+.123*j),fang[1],nose[2]],.085*r);
      if(ram){
        // Use the living model's spiral, including the hollow in the curl.
        const {center,size}=ramHornProfile(s);
        for(let i=0;i<25;i++){
          const t=i/25,u=(i+1)/25;
          path(center.getPoint(t).toArray(),center.getPoint(u).toArray(),
            size.getPoint(t).x*.85,size.getPoint(u).x*.85,.68-.33*t);
        }
      }
    }
  }
}
