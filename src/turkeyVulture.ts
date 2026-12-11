import * as T from "three";
import type { EnemyPart, Sculpt } from "./enemySurface";

type V = [number, number, number];
const plumage = [0x302627, 0x403430, 0x54453c, 0x352e32, 0x67594d];
const coverts = [0x47382f, 0x57483c, 0x403631, 0x5f5041];
const flights = [0x393638, 0x4b4747, 0x575251, 0x424044];

// Give each vane its own tapered outline and lighter shaft. A whole feather
// stays attached to the same wing joint when the bird mantles or takes a cut.
function feather(s: Sculpt, from: V, to: V, breadth: number, widthAxis: V, tint: number) {
  const base = new T.Vector3(...from), axis = new T.Vector3(...to).sub(base);
  const length = axis.length();
  axis.normalize();
  const width = new T.Vector3(...widthAxis);
  width.addScaledVector(axis, -width.dot(axis)).normalize();
  const normal = new T.Vector3().crossVectors(width, axis);
  const q = new T.Quaternion().setFromRotationMatrix(new T.Matrix4().makeBasis(width, axis, normal));
  for (let i = 0; i < 6; i++) {
    const t = (i + .5) / 6, span = breadth * Math.pow(Math.sin(Math.PI * t), .69) * (1.18 - .32 * t);
    const p = base.clone().addScaledVector(axis, length * t);
    p.addScaledVector(normal, length * .045 * Math.sin(Math.PI * t));
    s.splats.push({p:p.toArray(), s:[span,length*.149,.009], q,c:tint,rough:.57});
    p.addScaledVector(normal,.006);
    s.splats.push({p:p.toArray(), s:[.0028*(1.3-.7*t),length*.143,.004], q,c:0x685f55,rough:.52});
  }
}
export function sculptVulture(s: Sculpt, part: EnemyPart, side: number) {
  const darkSkin = new T.Color(0x722c36), litSkin = new T.Color(0xb35b57);
  const skin = (a:number,t:number) => darkSkin.clone().lerp(litSkin,
    .45+.23*Math.cos(a)+.12*Math.sin(27*t+2*Math.sin(a*3+t))+.09*Math.sin(7*a-19*t));
  if (part === "hip") {
    s.loft([[0,.18,-.08,.18,.17],[0,.10,.01,.29,.25],[0,-.02,.12,.28,.23],[0,-.07,.31,.13,.11]],plumage[1],18);
  } else if (part === "spine") {
    s.loft([[0,-.14,.13,.19,.13],[0,.09,.06,.28,.24],[0,.39,0,.35,.29],
      [0,.59,-.04,.28,.24],[0,.69,-.12,.13,.12]],plumage[0],20);
    for (let row=0;row<4;row++) for(let i=0;i<16;i++) {
      const a=(i+.5*(row%2))*Math.PI/8, x=Math.sin(a), z=Math.cos(a);
      const y=.62-row*.12, rad=.26+.061*Math.sin((row+.5)*Math.PI/4);
      feather(s,[x*rad,y,z*rad*.82-.045],[x*(rad+.044),y-.25,z*(rad+.055)*.84+.045],
        .060,[Math.cos(a),0,-Math.sin(a)],plumage[(i*3+row)%5]);
    }
    // Short, raised hackles form the dark ruff around the bare neck.
    for(let i=0;i<16;i++) {
      const a=i*Math.PI/8,x=Math.sin(a),z=Math.cos(a);
      feather(s,[.11*x,.67,-.12+.10*z],[.26*x,.59+.045*Math.cos(3*a),-.10+.23*z],
        .054,[Math.cos(a),0,-Math.sin(a)],plumage[i%5]);
    }
  } else if(part==="neck") {
    s.loft([[0,-.06,.012,.16,.14],[0,.07,.04,.122,.125],[0,.19,.042,.107,.113],
      [0,.29,-.027,.103,.108],[0,.35,-.12,.123,.114]],skin,20,25);
  } else if(part==="head") {
    s.loft([[0,.095,.105,.05,.069],[0,.12,.055,.143,.159],[0,.14,-.047,.164,.151],
      [0,.118,-.144,.122,.108],[0,.091,-.193,.079,.069]],skin,24,22);
    s.loft([[0,.125,-.133,.084,.060],[0,.143,-.213,.071,.053],[0,.117,-.29,.050,.042],
      [0,.081,-.335,.038,.03],[0,.027,-.35,.004,.006]],(_a,t)=>t>.80?0x675240:0xb5a086,15);
    for(const sign of [-1,1]){
      s.splats.push({p:[sign*.129,.152,-.115],s:[.033,.039,.037],c:0x49232b},
        {p:[sign*.151,.156,-.12],s:[.021,.026,.024],c:0xaf6a39,rough:.24},
        {p:[sign*.165,.157,-.122],s:[.012,.017,.015],c:0x211920},
        {p:[sign*.173,.166,-.13],s:[.005,.005,.005],c:0xf5d6aa},
        {p:[sign*.072,.147,-.215],s:[.011,.013,.031],c:0x493932});
      for(let i=0;i<5;i++){
        const u=i/4, x=sign*(.147-.041*u), y=.113-.048*u, z=-.065+.14*u;
        s.loft([[x*.95,y+.018,z,.010,.012],[x,y,z+.012,.012,.009],
          [x*.92,y-.019,z+.027,.006,.007]],i%2 ? 0x914943 : 0xa15a51,8,5);
      }
      s.loft([[sign*.137,.177,-.065,.024,.022],[sign*.144,.194,-.114,.022,.017],
        [sign*.107,.176,-.166,.014,.013]],0xa54545,9);
    }
  } else if(part==="jaw"){
    s.loft([[0,.066,-.06,.089,.032],[0,.064,-.14,.074,.022],
      [0,.057,-.229,.042,.017],[0,.063,-.298,.009,.006]],0x836953,14);
  } else if(part==="arm" || part==="forearm"){
    const outer=part==="forearm", end=outer ? .43 : .38;
    s.loft([[0,.055,-.025,.086,.12],[side*.025,-.06,.015,.11,.19],
      [side*.055,-end*.65,.03,.10,.16],[side*.06,-end,.015,.067,.082]],plumage[1],14);
    // The secondaries form a broad trailing edge. Beyond the wrist the
    // primaries turn spanwise and separate into the vulture's long fingers.
    for(let i=0;i<10;i++){
      const u=i/9, y=-u*end, z=-.078+.033*Math.sin(Math.PI*u);
      const span=outer ? .32+.56*u : .19+.15*u;
      const chord=outer ? .55-.45*u : .45-.061*u;
      feather(s,[side*.048,y,z],[side*(.061+.08*u),y-span,z+chord],
        outer ? .088 : .098,[0,0,1],flights[i%4]);
    }
    for(let row=0;row<2;row++) for(let i=0;i<9;i++){
      const u=(i+.3*(row%2))/8.4, y=-u*end, z=-.14+.10*row;
      const span=outer ? .19+.16*u : .14+.06*u;
      feather(s,[side*(.097-.012*row),y,z],[side*(.14-.008*row),y-span,z+.21+.11*row],
        .072,[0,0,1],coverts[(i+row)%4]);
    }
  } else if(part==="tail"){
    for(let i=-5;i<=5;i++){
      const u=i/5;
      feather(s,[.10*u,.018-.012*u*u,0],[.32*u,-.17-.045*u*u,1.04-.19*u*u],
        .064,[1,0,0],flights[(i+5)%4]);
    }
  } else if(part==="thigh"){
    s.loft([[0,.065,0,.13,.14],[0,-.09,.01,.15,.17],[0,-.26,.02,.12,.12],
      [0,-.42,.01,.080,.074],[0,-.55,0,.059,.055]],plumage[2],14);
  } else if(part==="shin"){
    s.loft([[0,.038,0,.064,.062],[0,-.075,.01,.065,.058],[0,-.32,-.023,.045,.046],
      [0,-.47,-.046,.049,.044]],(_a,t)=>Math.sin(t*86)>.12?0x9b716b:0x705657,14,27);
  } else if(part==="foot"){
    for(const [x,z] of [[-.13,-.17],[0,-.24],[.14,-.16],[0,.115]]){
      s.loft([[0,.014,0,.043,.039],[x*.43,-.012,z*.45,.029,.031],
        [x*.84,-.025,z*.86,.022,.022],[x,-.023,z,.015,.017]],0x977467,10);
      s.loft([[x*.83,-.015,z*.86,.019,.016],[x,-.014,z,.017,.018],
        [x*1.12,-.047,z*1.11,.002,.003]],0x4e4440,8);
    }
  }
  return s.splats;
}
