import * as T from "three";
import { cloud, type Splat } from "./splats";

export const bombModelScale = 2 / 3;
const v = (x:number, y:number, z:number) => new T.Vector3(x,y,z);
const up = v(0,1,0);
const wick = new T.CubicBezierCurve3(v(0,.134,0), v(.005,.178,.012), v(.037,.178,.039), v(.065,.163,.052));
export const wickTip = wick.v3;

// The widest part sits high on the belly. Keep the long taper and the small turned lip
// in the silhouette, so they still read when the model is only a few pixels tall.
function vessel(samples:Splat[], profile:number[][], rows:number, color:number, metal:number, rough:number) {
  const curve = new T.CatmullRomCurve3(profile.map(([y,r])=>v(r,y,0)));
  const length = curve.getLength();
  const basis = new T.Matrix4();
  for (let row=0; row<rows; row++) {
    const t=(row+.5)/rows, p=curve.getPointAt(t), slope=curve.getTangentAt(t);
    const cols=Math.max(8,Math.round(38*p.x/.094)), arc=2*Math.PI*p.x/cols;
    for (let col=0; col<cols; col++) {
      const a=2*Math.PI*(col+.5*(row%2))/cols, s=Math.sin(a), c=Math.cos(a);
      const r=p.x*(1+.009*Math.sin(3*a+11*p.y)+.005*Math.sin(5*a-19*p.y));
      const across=v(c,0,-s), along=v(s*slope.x,slope.y,c*slope.x);
      const rotation=new T.Quaternion().setFromRotationMatrix(basis.makeBasis(across,along,across.clone().cross(along)));
      samples.push({p:[r*s,p.y,r*c],s:[arc*.97,length/rows*.98,.00115],q:rotation,c:color,m:metal,rough});
    }
  }
}

export function bombModel() {
  const samples:Splat[]=[];
  vessel(samples,[
    [-.124,0],[-.121,.012],[-.106,.029],[-.079,.050],[-.048,.071],[-.012,.089],
    [.017,.094],[.039,.091],[.061,.081],[.081,.063],[.095,.045],[.103,.034],
  ],25,0x505b39,.075,.58);
  vessel(samples,[
    [.101,.034],[.104,.038],[.109,.038],[.112,.030],[.115,.027],
    [.118,.030],[.123,.029],[.131,.024],[.136,.016],[.137,0],
  ],13,0x717047,.16,.54);

  for (let ply=0; ply<3; ply++) {
    let previous:T.Vector3|undefined;
    for (let i=0; i<=24; i++) {
      const t=i/24, axis=wick.getTangent(t);
      const side=v(axis.y,-axis.x,0).normalize(), other=axis.clone().cross(side);
      const angle=2*Math.PI*(ply/3+2.8*t), radius=.0037*(1-.32*t);
      const point=wick.getPoint(t).addScaledVector(side,radius*Math.cos(angle)).addScaledVector(other,radius*Math.sin(angle));
      if (previous) {
        const delta=point.clone().sub(previous), span=delta.length();
        samples.push({p:previous.clone().lerp(point,.5).toArray(),s:[.0032,.67*span,.0032],
          q:new T.Quaternion().setFromUnitVectors(up,delta.normalize()),
          c:[0x71603e,0x9a8252,0x4e432e][ply],rough:.95});
      }
      previous=point;
    }
  }
  const mesh=cloud(samples);
  (mesh.material as T.ShaderMaterial).defines.CINDER_VESSEL=1;
  mesh.scale.setScalar(bombModelScale);
  mesh.name="Cinder bomb";
  return mesh;
}
