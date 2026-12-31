import * as T from "three";
import { fittedCapePoint } from "./fittedAnatomy";
import { bakedCloud, type Splat } from "./splats";

const v = (x=0,y=0,z=0) => new T.Vector3(x,y,z);
const mix = T.MathUtils.lerp;

function cloakHem(w: number) {
  const tear = (x: number, width: number, depth: number) =>
    depth * Math.max(0, 1 - Math.abs(w - x) / width);
  return (
    1.09 -
    0.17 * Math.abs(w) +
    0.064 * Math.sin(w * 9) +
    0.045 * Math.sin(w * 18.6) -
    tear(-0.68, 0.055, 0.105) -
    tear(0.17, 0.09, 0.128) -
    tear(0.63, 0.06, 0.089)
  );
}
function cloakSurface(u: number, t: number) {
  const w = 2 * u - 1,
    wave = w * 12.4 + t * 0.8 + Math.sin(w * 4.1 + t * 2.5) * 0.85;
  const width = 0.252 + t * 0.225;
  const drag = t * t;
  const yoke = 1 - T.MathUtils.smoothstep(t, 0, .26);
  return v(
    w * width - 0.165 * drag + 0.041 * Math.sin(t * 4.8 + w * 2) * t,
    0.027 - t * cloakHem(w) - 0.047 * (1 - t) * (1 - w * w)
      + yoke * (.014 + .108 * (1 - w * w)),
    0.045 +
      0.251 * t +
      0.206 * drag +
      0.054 * (1 - w * w) +
      (0.016 + t * 0.051) * Math.cos(wave) +
      0.035 * t * Math.sin(t * 5 + w * 5) +
      yoke * (.025 + .037 * (1 - w * w)),
  );
}

// Rows of coverts overlap long flight feathers. Every vane has two cambered
// faces, a curved quill, and breaks in its trailing edge.
export function featherCloak(folded: boolean) {
  const mesh=bakedCloud(folded ? "gift/cloak-folded" : "gift/cloak",()=>plumage(folded));
  mesh.name="Layered raven plumage";
  return mesh;
}
function plumage(folded: boolean) {
  const samples:Splat[]=[];
  const point=(u:number,t:number,loft:number)=>{
    if (!folded) {
      const p=fittedCapePoint(cloakSurface(u,t));
      p.z+=loft;
      return p;
    }
    const w=2*u-1, fold=Math.cos(w*7+t*1.7);
    return v(w*(.19+.19*t)-.035*t*t, -.051+.016*fold+.028*(1-w*w)+loft,
      -.36+.72*t+.035*w*w);
  };
  function patch(p:T.Vector3,across:T.Vector3,along:T.Vector3,color:T.Color,rough:number,depth:number){
    const normal=across.clone().cross(along);
    if(normal.lengthSq()<1e-16)return;
    const width=across.length(),length=along.length();
    across.normalize();normal.normalize();
    const q=new T.Quaternion().setFromRotationMatrix(new T.Matrix4().makeBasis(across,normal.clone().cross(across),normal));
    samples.push({p:p.toArray(),s:[width,length,depth],q,c:color.getHex(),m:.18,rough});
  }
  const quill=new T.Color(0xb3a992), ink=new T.Color(0x19242e), blue=new T.Color(0x495964), silver=new T.Color(0x8c9896);
  for(let row=0;row<6;row++){
    const count=8+row, start=.008+.137*row;
    for(let i=0;i<count;i++){
      const u=(i+.47+.12*Math.sin(i*4+row))/count, side=u*2-1;
      const seed=.5+.5*Math.sin((i+row*17)*29.6);
      const length=.185+.065*row/5+.053*seed+.077*(row===5?1:0);
      const half=(.70+.14*seed)/count;
      const surface=(t:number,w:number)=>{
        const arch=Math.sin(Math.PI*t), rachis=u+(side*.115+.023*Math.cos(row+i*1.7))*t*t+.018*Math.sin(i+row)*arch;
        const breadth=half*Math.pow(Math.max(0,arch),.68)*(1+.18*w*side);
        const notch=(1-.26*(Math.sin(t*30+i*7+row)> .90 ? 1:0)*Math.abs(w)*t);
        return point(rachis+w*breadth*notch,start+length*t+.047*Math.abs(w)*arch,
          .025+.008*(5-row)+.014*arch+.017*(1-Math.abs(w))*arch+.025*t*t);
      };
      for(let j=0;j<13;j++){
        const t=(j+.5)/13;
        for(const face of [-1,1]) for(let strip=0;strip<3;strip++){
          const width=(strip+.5)/3, w=face*width, at=surface(t,w);
          const cross=surface(t,w+1/6).sub(surface(t,w-1/6)).multiplyScalar(.89);
          const along=surface((j+.99)/13,w).sub(surface((j+.01)/13,w)).multiplyScalar(.90);
          const pigment=ink.clone().lerp(blue,.10+.43*seed+(face>0?.15:0))
            .lerp(silver,(.08+.30*seed)*t*t + (j%4===1?.05:0) + .11*width);
          patch(at,cross,along,pigment,.51+.18*seed,.0015);
        }
        const p=surface(t,0);
        if(folded)p.y+=.003;else p.z+=.003;
        const path=surface((j+1)/13,0).sub(surface(j/13,0));
        const q=new T.Quaternion().setFromUnitVectors(v(0,1,0),path.clone().normalize());
        const radius=.0015+.002*(1-t);
        samples.push({p:p.toArray(),s:[radius,path.length()*.59,radius],q,c:quill.clone().lerp(blue,.38+.5*t).getHex(),rough:.56});
      }
    }
  }
  // An oxblood leather binding turns around the neck opening. Small brass
  // studs follow the curve and a tarnished two-piece clasp closes the mantle.
  const binding=(u:number,t:number)=>point(u,.008+.075*(2*u-1)**2+.067*t,.092+.006*Math.sin(Math.PI*t));
  const hide=new T.Color(0x382a26), brass=new T.Color(0xa98c60);
  for(let i=0;i<30;i++)for(let j=0;j<4;j++){
    const u=(i+.5)/30,t=(j+.5)/4;
    patch(binding(u,t),binding(u+1/60,t).sub(binding(u-1/60,t)).multiplyScalar(.87),
      binding(u,t+.125).sub(binding(u,t-.125)).multiplyScalar(.90),hide,.78,.003);
    if(j===2 && i%3===1) {
      const p=binding(u,t);if(folded)p.y+=.005;else p.z+=.005;
      samples.push({p:p.toArray(),s:[.006,.006,.005],c:brass.getHex(),m:.61,rough:.48});
    }
  }
  for(const side of [-1,1]){
    const p=binding(.50+side*.048,.48);if(folded)p.y+=.008;else p.z+=.008;
    samples.push({p:p.toArray(),s:folded?[.022,.004,.018]:[.022,.018,.005],c:0x937650,m:.65,rough:.48});
  }
  return samples;
}

export function foldedFeatherCloak() {
  const bundle=new T.Group();
  const folded=featherCloak(true);
  folded.rotation.y=Math.PI; // The clasp faces the approaching fighter.
  bundle.add(folded);
  return bundle;
}
