import * as T from "three";
import { baked } from "./baked";
import { orbitalSculpt } from "./chimeraEyes";
import { serpentSections } from "./chimeraDynamics";
import { ramHeadGeometry, ramNeckGeometry } from "./chimeraRam";
import { sculptSamples, type SculptLayout } from "./creatureSculpt";
import { lionLimbGeometry } from "./lionLimbs";
import { dorsalLocks, LionMane } from "./lionMane";
import { keepLionCheek, sculptLionMouth } from "./lionMouth";
import { partitionPelt } from "./lionSkin";
import { splatGeometry, type Splat } from "./splats";
import studies from "./chimera-study.json";

const v = (x=0,y=0,z=0) => new T.Vector3(x,y,z);
const tau = Math.PI*2;
export const lionShoulder = v(.12,.24,-.90);

// Lay tangent splats over curved skins, then comb individual mane locks through them.
class Sculpt {
  samples: Splat[] = [];
  seed = 48271;
  rand() {
    this.seed = (Math.imul(this.seed, 1664525) + 1013904223) >>> 0;
    return this.seed / 4294967296;
  }
  sheet(
    fn: (a: number, t: number) => T.Vector3,
    color: number,
    cols: number,
    rows: number,
    rough = 0.8,
  ) {
    const base = new T.Color(color);
    for (let j = 0; j < rows; j++)
      for (let i = 0; i < cols; i++) {
        const a = (tau * (i + 0.5 + 0.24 * (j % 2))) / cols,
          t = (j + 0.5) / rows;
        const p = fn(a, t),
          du = fn(a + (tau * 0.45) / cols, t).sub(
            fn(a - (tau * 0.45) / cols, t),
          );
        const dv = fn(a, t + 0.45 / rows).sub(fn(a, t - 0.45 / rows));
        const w = du.length(),
          h = dv.length();
        if (w < 0.00001 || h < 0.00001) continue;
        du.normalize();
        const normal = du.clone().cross(dv).normalize();
        const q = new T.Quaternion().setFromRotationMatrix(
          new T.Matrix4().makeBasis(du, normal.clone().cross(du), normal),
        );
        this.samples.push({
          p: p.toArray(),
          s: [w * 0.85, h * 0.85, 0.008],
          q,
          c: base.clone().multiplyScalar(0.76 + 0.42 * this.rand()),
          rough,
        });
      }
  }
  tube(
    points: T.Vector3[],
    radius: (t: number) => number,
    c: number,
    rows = 15,
    cols = 12,
    ridged = false,
  ) {
    const curve = new T.CatmullRomCurve3(points);
    this.sheet(
      (a, t) => {
        const p = curve.getPoint(t),
          dir = curve.getTangent(t);
        const axis = v(1, 0, 0);
        if (Math.abs(dir.x) > 0.9) axis.set(0, 0, 1);
        axis.addScaledVector(dir, -axis.dot(dir)).normalize();
        const r = radius(t) * (ridged ? 1 + 0.055 * Math.cos(t * 74) : 1);
        return p
          .addScaledVector(axis, r * Math.cos(a))
          .addScaledVector(dir.clone().cross(axis), r * Math.sin(a));
      },
      c,
      cols,
      rows,
    );
  }

}

export type ChimeraStudy = ReturnType<typeof studyGeometry>;
// How a study of the plate is laid over its part.
export function studyLayout(row:0|2|3): SculptLayout {
  const study = studies[row === 0 ? "lion" : row === 2 ? "serpent" : "torso"], [w,h,d] = study.size;
  const local = new T.Matrix4().makeScale(-w,-h,d);
  local.setPosition(w/2,h/2,-d/2);
  return { study, row, local, boss: true, form: -1, part: row === 3 ? "spine" : "head", start: 0, end: 1 };
}
function studyGeometry(row:0|2|3) {
  const layout = studyLayout(row), [w,h,d] = layout.study.size;
  const skull: Splat[] = [], mandible: Splat[] = [];
  for (const sample of sculptSamples(layout)) {
    const [x,y,z] = sample.p;
    if(row===0 && !keepLionCheek(sample.p))continue;
    const lowerJaw = row===2 && z < -d*0.04 && y < -h*(0.15+0.09*z/d) && Math.abs(x) < w*.44;
    (lowerJaw ? mandible : skull).push(sample);
  }
  if(row!==3) skull.push(...orbitalSculpt(row,skull));
  if(row===0) sculptLionMouth(skull,mandible);
  const maneMap=row===0 ? LionMane.dress(skull) : undefined;
  if (row===3) skull.push(...dorsalLocks(skull, v()));
  const pieces = (row===3 ? partitionPelt(skull) : [skull]).map(splatGeometry);
  if (maneMap) {
    pieces[0].setAttribute("maneGuide",new T.InstancedBufferAttribute(maneMap,3));
    pieces[0].boundingSphere!.radius+=.26;
  }
  // The lower jaw is modelled around the middle of the skull too, so its skin
  // hangs back from this hinge by as much.
  const hinge = v(0,-h*.16,-d*.04);
  return { row, pieces, hinge, jaw:mandible.length ? splatGeometry(mandible) : undefined };
}

function buildModel() {
  const torso = studyGeometry(3);
  const neck = new Sculpt();
  neck.tube([v(),v(0,.12,-.18),v(0,.18,-.44)],t=>.39*(1-.20*t),0x352d2a,20,22);
  neck.samples.push(...dorsalLocks(neck.samples, lionShoulder));
  const tail = Array.from({length:serpentSections},(_,i)=>{
    const segment = new Sculpt();
    segment.sheet((a,t)=>{
      const r=.185-i*.006-.006*t;
      return v(Math.cos(a)*r,Math.sin(a)*r*.86,(.5-t)*.35);
    },0x817a58,16,8,.46);
    return splatGeometry(segment.samples);
  });
  const legs = [false,true].flatMap(rear=>[-1,1].map(side=>({
    lower:lionLimbGeometry("lower",rear,side),
    ankle:lionLimbGeometry("ankle",rear,side),
    paw:lionLimbGeometry("paw",rear,side),
  })));
  return { torso, lion:studyGeometry(0), serpent:studyGeometry(2), lionNeck:splatGeometry(neck.samples),
    ramNeck:ramNeckGeometry(torso.pieces[0]), ramHead:ramHeadGeometry(), legs, tail };
}

// One immutable set of splat buffers lives for the session. Animation, wounds
// and corpse physics belong to each rig and never write to these attributes.
let model:ReturnType<typeof buildModel> | undefined;
export function chimeraModel() {
  return model ??= baked("chimera", buildModel);
}
