import * as T from "three";
import type { Splat } from "./splats";
import { scannedFace } from "./scannedFace";
import { bodySurface, fitClothing, gloveCuffPoint, gloveSurface, trouserSurface } from "./fittedAnatomy";
import { gorgetLip, humanFit } from "./humanFit";
import { graftSections, greatsword as bladeShape, montanteSections, swordPoint, type BladeSection } from "./greatsword";

export type HeroPart =
  | "hip"
  | "spine"
  | "hair"
  | "head"
  | "arm"
  | "forearm"
  | "thigh"
  | "shin"
  | "foot"
  | "cape"
  | "weapon";
type Vec = T.Vector3;
type Point = [number, number, number];
type Sheet = (u: number, v: number) => Vec;
type Pigment = number | ((u: number, v: number) => number);
type Finish = { m: number; rough: number; continuous?: boolean };
type Ring = [
  height: number,
  width: number,
  depth: number,
  x?: number,
  z?: number,
];

const vector = (x: number, y: number, z: number) => new T.Vector3(x, y, z);
const mix = T.MathUtils.lerp;
const clamp = (v: number) => T.MathUtils.clamp(v, 0, 1);
const tau = Math.PI * 2;
const cloth = { m: 0, rough: 0.97 },
  hide = { m: 0.04, rough: 0.79 },
  skin = { m: 0, rough: 0.68 };
const iron = { m: 0.46, rough: 0.49 },
  steel = { m: 0.78, rough: 0.33 },
  silver = { m: 0.88, rough: 0.26 },
  brass = { m: 0.7, rough: 0.37 };
const blueSteel = 0x425263,
  paleSteel = 0x939e9e;
const power = (x: number, e: number) => Math.sign(x) * Math.abs(x) ** e;

// A patch is a continuous parametric skin. Its derivatives give each Gaussian
// two tangents; the very short third radius follows the local surface normal.
// The share of the samples to take along each side of a sheet and along each
// seam. The same clothes can be cut again, coarser, to be seen from far away.
let detail = 1;
export function coarser<R>(share: number, build: () => R): R {
  detail = share;
  try { return build(); } finally { detail = 1; }
}
const thinned = (n: number) => detail < 1 ? Math.max(Math.min(n, 2), Math.round(n * detail)) : n;
export class Surface {
  readonly items: Splat[] = [];
  sheet(
    fn: Sheet,
    nu: number,
    nv: number,
    pigment: Pigment,
    finish: Finish,
    thickness = 0.0015,
    waist?: (u: number, v: number) => number,
  ) {
    nu = thinned(nu); nv = thinned(nv);
    const normalAt = (u: number, v: number) => {
      const x = fn(u+.09/nu,v).sub(fn(u-.09/nu,v));
      return x.cross(fn(u,v+.09/nv).sub(fn(u,v-.09/nv))).normalize();
    };
    for (let j = 0; j < nv; j++)
      for (let i = 0; i < nu; i++) {
        // Stagger interior rows. Extra tangent overlap closes the silhouette
        // where tight curvature separates adjacent tangent planes at grazing angles.
        const stagger = i === 0 || i === nu - 1 ? 0 : j % 2 ? 0.2 : -0.2;
        const u = (i + 0.5 + stagger) / nu,
          v = (j + 0.5) / nv;
        const du = fn(u + 0.4 / nu, v)
          .sub(fn(u - 0.4 / nu, v))
          .multiplyScalar(1 / 0.8);
        const dv = fn(u, v + 0.4 / nv)
          .sub(fn(u, v - 0.4 / nv))
          .multiplyScalar(1 / 0.8);
        const dx = du.length();
        if (dx < 0.00005) continue;
        du.multiplyScalar(1 / dx);
        const skew = du.dot(dv);
        dv.addScaledVector(du, -skew);
        const dy = dv.length();
        if (dy < 0.00005) continue;
        dv.multiplyScalar(1 / dy);
        const normal = du.clone().cross(dv);
        const q = new T.Quaternion().setFromRotationMatrix(
          new T.Matrix4().makeBasis(du, dv, normal),
        );
        const c = typeof pigment === "number" ? pigment : pigment(u, v);
        // Carry the change of the forged sheet's normal across each footprint.
        // Adjacent samples then share a reflection, even on a tightly curled lame.
        let plate: Splat["plate"];
        if (finish.continuous) {
          const along = normalAt(u+.30/nu,v).sub(normalAt(u-.30/nu,v)).divideScalar(.60*dx);
          const down = normalAt(u,v+.30/nv).sub(normalAt(u,v-.30/nv))
            .divideScalar(.60).addScaledVector(along,-skew).divideScalar(dy);
          plate = {
            bend: [along.dot(du), .5*(along.dot(dv)+down.dot(du)), down.dot(dv)],
            // Signed distance to the nearest cut edge in each tangent direction.
            edge: [(u>.5?1-u:-u)*nu*dx, (v>.5?1-v:-v)*nv*dy, skew/dy],
          };
        }
        let parentSlope: [number, number] | undefined;
        if (waist) {
          const across=(waist(u+.30/nu,v)-waist(u-.30/nu,v))/(.60*dx);
          const down=((waist(u,v+.30/nv)-waist(u,v-.30/nv))/.60-across*skew)/dy;
          parentSlope=[across,down];
        }
        this.items.push({
          p: fn(u, v).toArray(),
          s: [1.13 * dx + 0.65 * Math.abs(skew), 1.09 * dy, thickness],
          q,
          c,
          m: finish.m, rough: finish.rough,
          ...(plate && { plate }),
          ...(waist && {parentWeight:waist(u,v),parentSlope}),
        });
      }
  }
  loft(
    rings: Ring[],
    color: Pigment,
    mat: Finish,
    nu = 22,
    nv = 10,
    section = 0.9,
  ) {
    this.sheet(
      (u, v) => {
        const y = mix(rings[0][0], rings[rings.length - 1][0], v);
        const descending = rings[0][0] > rings[rings.length - 1][0];
        let i = 0;
        while (
          i < rings.length - 2 &&
          (descending ? y < rings[i + 1][0] : y > rings[i + 1][0])
        )
          i++;
        const a = rings[i],
          b = rings[i + 1],
          t = (y - a[0]) / (b[0] - a[0]);
        const angle = tau * u;
        return vector(
          mix(a[3] ?? 0, b[3] ?? 0, t) +
            mix(a[1], b[1], t) * power(Math.sin(angle), section),
          y,
          mix(a[4] ?? 0, b[4] ?? 0, t) -
            mix(a[2], b[2], t) * power(Math.cos(angle), section),
        );
      },
      nu,
      nv,
      color,
      mat,
    );
  }
  seam(points: Point[], radius: number, c: number, finish: Finish) {
    const last = points.length - 1, step = detail < 1 ? Math.round(1 / detail) : 1;
    if (step > 1) points = points.filter((_, i) => i % step === 0 || i === last);
    for (let i = 1; i < points.length; i++) {
      const a = new T.Vector3(...points[i - 1]),
        b = new T.Vector3(...points[i]);
      const delta = b.clone().sub(a);
      this.items.push({
        p: a.lerp(b, 0.5).toArray(),
        s: [radius, delta.length() * 0.57, radius * 0.94],
        q: new T.Quaternion().setFromUnitVectors(
          vector(0, 1, 0),
          delta.normalize(),
        ),
        c,
        ...finish,
      });
    }
  }
  stud(p: Vec, r: number, c: number, finish: Finish) {
    this.items.push({ p: p.toArray(), s: [r, r, r * 0.8], c, ...finish });
  }
  box(p: Point, w: number, h: number, d: number, c: number, mat: Finish) {
    this.loft(
      [
        [p[1] - h, w * 0.86, d * 0.87, p[0], p[2]],
        [p[1] - h * 0.78, w, d, p[0], p[2]],
        [p[1] + h * 0.82, w, d, p[0], p[2]],
        [p[1] + h, w * 0.87, d * 0.86, p[0], p[2]],
      ],
      c,
      mat,
      16,
      6,
      0.32,
    );
    for (const sign of [-1, 1])
      this.sheet(
        (u, v) =>
          vector(
            p[0] + (u * 2 - 1) * w * 0.88,
            p[1] + sign * h,
            p[2] + (v * 2 - 1) * d * 0.86,
          ),
        5,
        4,
        c,
        mat,
      );
  }
}

export function lineAt(fn: (t: number) => Vec, n = 18): Point[] {
  return Array.from({ length: n + 1 }, (_, i) => fn(i / n).toArray());
}
function belt(
  s: Surface,
  y: number,
  w: number,
  d: number,
  h: number,
  c: number,
  mat: Finish,
  z = 0,
) {
  s.loft(
    [
      [y - h, w * 0.99, d * 0.99, 0, z],
      [y - h * 0.68, w, d, 0, z],
      [y + h * 0.68, w, d, 0, z],
      [y + h, w * 0.99, d * 0.99, 0, z],
    ],
    c,
    mat,
    24,
    3,
    0.85,
  );
}
function pelvis(s: Surface) {
  s.loft(
    [
      [-0.145, 0.110, 0.085, 0, .018],
      [-0.064, 0.166, 0.104, 0, .019],
      [0.030, 0.182, 0.110, 0, .018],
      [0.079, 0.178, 0.110],
    ],
    0x383238,
    cloth,
    26,
    9,
  );
}

// These plates are shaped in the fitted skeleton's local metres. A rigid sheet
// bridges the ribs and deltoids; it should not inherit the hollows of the scan.
const plateSteel = { m: .69, rough: .40, continuous: true };
const shadowSteel = { m: .32, rough: .55, continuous: true };
const burnishedSteel = { m: .73, rough: .32, continuous: true };
const edgeShadow = 0x3a3835, latten = 0x9c825b;

const breastFold=(u:number)=>.163+.178*Math.sin(Math.PI*.5*u);
function cuirassHalf(side: number, back: boolean, u: number, v: number) {
  const angle = Math.PI*.5*u, flank = Math.sin(angle), front = Math.cos(angle);
  const crest = 1-flank;
  const bottom = back ? .078-.011*crest : .078-.064*crest;
  const top = back ? .452+.004*Math.sin(Math.PI*flank)-.118*T.MathUtils.smoothstep(flank,.73,1)
    : .444-.110*flank**4;
  const width = .163 + .051*T.MathUtils.smoothstep(v,.04,.64)-.012*v**4;
  const x = side*width*flank, y = mix(bottom,top,v);
  if(back){
    const depth=.089+.019*Math.sin(Math.PI*v);
    const shoulderBlade=.010*Math.exp(-((flank-.52)**2)/.056)*Math.sin(Math.PI*v)**2;
    return vector(x,y,-.020+depth*front+.016*crest**1.35+shoulderBlade);
  }
  // The breast runs from the collar to a low keel in one gently convex
  // plane. Only the short return below the keel changes slope at the belt.
  const fold=breastFold(u);
  const alongChest=(v-fold)/(1-fold);
  const lowerPlane=v/fold, chestPlane=1-alongChest+.42*alongChest*(1-alongChest);
  const fillet=Math.max(0,.22-Math.abs(lowerPlane-chestPlane));
  const beak=Math.min(lowerPlane,chestPlane)-fillet*fillet/.88;
  const sideDepth = .131+.033*Math.sin(Math.PI*v)-.031*v**3;
  const projection = .171+.060*beak-.048*v;
  return vector(x,y,-.026-sideDepth*front-(projection-sideDepth)*crest**1.15);
}

// The shapes that tell one suit of armor from another. The lames, borders,
// rivets and straps are laid over whichever of these it is given.
export interface ArmorCut {
  // A quarter of the cuirass, from the keel or the spine to the flank.
  half(side:number, back:boolean, u:number, v:number): Vec;
  fold(u:number): number;
  // The lower border of the steel skirt, in pelvis space.
  hem(angle:number): Vec;
  // Each band from the breast up: its heights, widths and depths, then how far
  // the lowest rises and tucks in toward the nape.
  collar: readonly (readonly number[])[];
  shoulder(s:Surface, side:number): void;
  // Where a thigh plate runs: across it, and from the skirt to its foot.
  tasset(u:number, t:number, relief:number): Vec;
  lames: readonly number[];
  keepers: readonly number[];
  // How much finer than usual to sample the cuirass.
  detail?: number;
  // How high the cuirass closes in beneath the collar.
  neck?: number;
  // Hard plates that slide over one another instead of flexing: the skirt is
  // left off the cuirass, tucks in this much at the waist, and each lame runs
  // on up beneath the one above it.
  articulated?: { waist: number; overlap: number };
}

const spineRise=humanFit.spineY-humanFit.pelvisY, spineSetback=humanFit.spineZ-humanFit.pelvisZ;

// Both borders below are in pelvis space. The broad steel waist lame and
// the two tasset heads share the lower border, including at the centre V.
function waistSeam(cut:ArmorCut, angle:number) {
  const a=Math.acos(Math.cos(angle)), back=a>Math.PI*.5;
  const u=(back?Math.PI-a:a)/(Math.PI*.5);
  const p=cut.half(Math.sin(angle)<0?-1:1,back,u,0);
  p.y+=spineRise; p.z+=spineSetback;
  return p;
}
function skirtHem(angle:number){
  const sin=Math.sin(angle), cos=Math.cos(angle), crest=1-Math.abs(sin);
  return vector(.197*power(sin,.94), .103-(cos>0?.052:.019)*crest,
    -.009-.141*cos-.023*Math.max(0,cos)*crest);
}
function waistLame(cut:ArmorCut, angle:number, t:number){
  const p=waistSeam(cut,angle);
  p.x*=cut.articulated?.waist ?? .978; p.z*=cut.articulated?.waist ?? .973; p.y+=.009;
  p.lerp(cut.hem(angle),t);
  p.x+=.003*Math.sin(Math.PI*t)*Math.sin(angle);
  return p;
}
export const skirtAngle=(u:number)=>.055+2.10*(.25*u+.75*u**1.85);
const tassetHangers=[.16,.48,.82];
function mountAngle(center:number,u:number){return skirtAngle(center+(u-.5)*.052);}

export function fauld(s:Surface, cut:ArmorCut){
  const face:Sheet=(u,t)=>{
    const p=waistLame(cut,tau*u,t);
    p.y-=spineRise;p.z-=spineSetback;return p;
  };
  // Anchor each horizontal course to the breast at the top and the pelvis
  // at the hem. Both sockets keep contact as the swordsman bends or twists.
  s.sheet(face,60,10,0x686054,plateSteel,.00095,(_u,v)=>T.MathUtils.smootherstep(v,0,1));
  const first=s.items.length;
  s.seam(lineAt(u=>face(u,1),70),.0028,0x514a3c,iron);
  for(let i=0;i<24;i++){
    const u=(i+.5)/24;
    const p=face(u,.94);
    p.x+=.002*Math.sin(tau*u);p.z-=.002*Math.cos(tau*u);
    s.stud(p,.0031,latten,brass);
  }
  for(let k=first;k<s.items.length;k++) s.items[k].parentWeight=1;
  for(const side of [-1,1])for(const center of tassetHangers){
    const strap:Sheet=(u,v)=>{
      const angle=side*mountAngle(center,u),p=waistLame(cut,angle,mix(.10,1,v));
      p.x+=.0045*Math.sin(angle);p.z-=spineSetback+.0045*Math.cos(angle);p.y-=spineRise;
      return p;
    };
    const share=(_u:number,v:number)=>T.MathUtils.smootherstep(mix(.10,1,v),0,1);
    s.sheet(strap,4,10,0x674b35,hide,.001,share);
    s.stud(strap(.5,.18),.0036,latten,brass);
    s.items[s.items.length-1].parentWeight=share(.5,.18);
  }
}

function shoulderWing(s: Surface, side: number) {
  // Medial and lateral edges of the wing wrap from the pectoral, over the
  // clavicle and down the scapula. The outer edge cuts back around the armhole.
  const rail = (points: Point[]) => new T.CatmullRomCurve3(points.map(p=>vector(...p)));
  const inside=rail([
    [.120,.271,-.184],[.082,.289,-.208],[.064,.340,-.221],[.072,.401,-.196],
    [.104,.456,-.150],[.116,.479,-.106],[.120,.485,-.060],[.124,.474,-.008],
    [.131,.452,.037],[.148,.425,.051],[.170,.376,.039],[.182,.340,.021],
  ]);
  // Trace the armhole on the fitted shoulder. Its lip lies just above the
  // deltoid at the crown and returns to the side of the backplate at the rear.
  const outside=rail([
    [.170,.288,-.143],[.179,.314,-.139],[.192,.350,-.132],[.207,.392,-.120],
    [.217,.430,-.107],[.224,.448,-.092],[.227,.455,-.065],[.226,.454,-.036],
    [.222,.447,-.011],[.216,.422,.014],[.207,.384,.021],[.186,.336,.020],
  ]);
  const face = (u:number,v:number, relief=0) => {
    const p=inside.getPoint(v).lerp(outside.getPoint(v),u);
    const crown=Math.sin(Math.PI*u);
    const camber=(.007+.011*(1-T.MathUtils.smoothstep(v,.20,.58)))*crown+relief;
    const turn=Math.PI*v;
    p.x=(p.x+.38*camber)*side;
    p.y+=camber*Math.sin(turn)-.025*crown*(1-v)**4;
    p.z-=camber*Math.cos(turn);
    return p;
  };
  // Build the two incisions as recessed channels in the steel itself. The
  // outer surface is also used for the border and pins so they remain proud.
  const grooves=[(u:number)=>.21+.23*u-.034*Math.sin(Math.PI*u),
    (u:number)=>.37+.20*u-.042*Math.sin(Math.PI*u)];
  const armor=face;
  // Keep broad polished faces smooth. Each channel has its own dark bevel
  // and fine highlight, so a specular peak cannot jump across a narrow cut.
  s.sheet(armor,22,38,0x635f56,plateSteel,.0009);
  for(const groove of grooves){
    s.sheet((u,t)=>armor(u,groove(u)+.006*t,.0018),27,2,0x423e38,shadowSteel,.0007);
    s.sheet((u,t)=>armor(u,groove(u)+.006+.004*t,.00165),27,2,0x807b70,burnishedSteel,.0007);
  }
  // Roll the rim around all four boundaries with actual depth. Positive
  // relief follows the exterior of the dome, all the way around the armhole.
  const rims=[
    {lip:(t:number,r:number)=>armor(0,t,r), inset:(t:number,r:number)=>armor(.045,t,r)},
    {lip:(t:number,r:number)=>armor(1,t,r), inset:(t:number,r:number)=>armor(.952,t,r)},
    {lip:(t:number,r:number)=>armor(t,0,r), inset:(t:number,r:number)=>armor(t,.017,r)},
    {lip:(t:number,r:number)=>armor(t,1,r), inset:(t:number,r:number)=>armor(t,.983,r)},
  ];
  for(const {lip,inset} of rims){
    s.sheet((t,v)=>lip(t,mix(-.0045,.0015,v)),31,3,0x302c25,shadowSteel,.0007);
    s.sheet((t,v)=>lip(t,.0015).lerp(inset(t,.0025),v),31,3,0x82796a,burnishedSteel,.0007);
  }
  // An inset scribed border follows the C-cut and curves around the low lobe.
  s.sheet((u,v)=>armor(.073+.006*v,.04+.59*u,.0017),22,2,0x443e34,shadowSteel,.00065);
  s.sheet((u,v)=>armor(.09+.82*u,.052+.006*v-.015*Math.sin(Math.PI*u),.0021),28,2,0x51493b,shadowSteel,.00065);
  for (const u of [.062,.93])
    for (const v of [.050,.16,.29,.41,.54,.71,.91])
      s.stud(armor(u,v,.0030),.0043,latten,brass);
  for (const u of [.27,.51,.75]) s.stud(armor(u,.027,.0030),.0042,latten,brass);
  const tab:Sheet=(u,v)=>{
    const trim=1-.66*T.MathUtils.smoothstep(v,.78,1);
    return armor(.36+(u-.5)*.15*trim,.52+.32*v,.005);
  };
  s.sheet(tab,4,14,0x574030,hide);
  for (const v of [.14,.88]) s.stud(tab(.5,v),.0038,latten,brass);
}

// Continuous wire rolled around a near-horizontal closed rim. Its elliptical
// cross section presents one highlight as it turns from the front to the back.
function rolledRim(s:Surface,path:(t:number)=>Vec,radius:number){
  s.sheet((u,v)=>{
    const p=path(u), tangent=path(u+.001).sub(path(u-.001)).normalize();
    const out=vector(0,1,0).cross(tangent).normalize(), up=tangent.cross(out);
    return p.addScaledVector(out,radius*Math.cos(tau*v))
      .addScaledVector(up,radius*.79*Math.sin(tau*v));
  },66,6,0x5b5447,burnishedSteel,.0007);
}

const stockCollar = [
    [.375,.483,.148,.100,.174,.086],
    [.474,.506,.103,.087,.091,.075],
    [.499,gorgetLip.y,.091,gorgetLip.width,.079,gorgetLip.depth],
];
function gorget(s:Surface, bands:ArmorCut["collar"]) {
  // The lowest lame spreads into a bib. The nested neck bands show a dark
  // underturn and a burnished lip around their full circumference.
  for (const [i,[lo,hi,wide,narrow,deep,shallow,lift=.062,tuck=.048]] of bands.entries()) {
    const ring=(u:number,v:number,relief=0)=>{
      const a=tau*u, c=Math.cos(a);
      const lower=lo+(i===0 ? lift*(1-Math.max(0,c))+.011*Math.max(0,-c) : -.008*c);
      const upper=hi-gorgetLip.rise*c;
      const bow=i===0 ? v*(1.32-.32*v) : v;
      const baseDepth=i===0 ? deep-tuck*T.MathUtils.smoothstep(-c,0,.89) : deep;
      return vector((mix(wide,narrow,bow)+relief)*Math.sin(a),mix(lower,upper,v),
        mix(i===0 ? -.043 : -.065,gorgetLip.z,v)-(mix(baseDepth,shallow,bow)+relief)*c);
    };
    s.sheet(ring,44,i===0?9:4,i===1?0x5a5850:0x69665e,plateSteel,.0008);
    s.sheet((u,v)=>ring(u,.05*v,-.003*(1-v)),44,2,edgeShadow,iron,.00065);
    rolledRim(s,u=>ring(u,.018,.0011),i===0?.0033:.0019);
    for(let j=0;j<(i===0?12:8);j++)
      s.stud(ring((j+.5)/(i===0?12:8),.45,.0018),i===0?.0035:.0028,latten,brass);
    if(i===2) rolledRim(s,u=>ring(u,1),.0025);
  }
}

export function torso(s: Surface, cut: ArmorCut) {
  const { detail = 1, neck = .475 } = cut;
  for (const side of [-1,1]) {
    for (const back of [false,true]) {
      const face:Sheet=(u,v)=>cut.half(side,back,u,v);
      if(back) s.sheet(face,20*detail,16*detail,0x59574d,plateSteel,.0010);
      else{
        s.sheet((u,v)=>face(u,v*cut.fold(u)),24*detail,7*detail,0x5f5a50,plateSteel,.0009);
        s.sheet((u,v)=>face(u,mix(cut.fold(u),1,v)),24*detail,19*detail,0x645f55,plateSteel,.0009);
      }
      if(back){
        const edge:Sheet=(u,v)=>{
          const p=face(u,.956+.044*v);
          p.z+=.003;return p;
        };
        s.sheet(edge,24,4,0x706b60,burnishedSteel,.0008);
        s.seam(lineAt(u=>edge(u,0),26),.0023,edgeShadow,iron);
        for(let j=0;j<6;j++)s.stud(edge((j+.45)/6,.46),.0035,latten,brass);
        const border:Sheet=(u,v)=>{
          const p=face(.625+.074*u+.24*(1-v)**1.7,.11+.89*v);
          p.x+=side*.004;p.z+=.005;return p;
        };
        s.sheet(border,4,22,0x665f52,plateSteel,.0009);
        for(const u of [0,1])
          s.seam(lineAt(v=>border(u,v),25),.0018,0x3b372e,iron);
        for(const v of [.08,.29,.52,.73,.93]){
          const p=border(.5,v);p.z+=.002;
          s.stud(p,.0036,latten,brass);
        }
        s.sheet((u,v)=>{
          const p=face(.65*u,.897+.055*Math.sin(u*Math.PI*.62)+.006*v);
          p.z+=.0023;return p;
        },22,2,0x514d43,shadowSteel,.0007);
      }
      // Fold the upper opening inward under the collar and shoulder wings.
      s.sheet((u,t)=>{
        const rim=face(u,1), a=u*Math.PI*.5;
        return rim.lerp(vector(side*.081*Math.sin(a),neck,
          -.064+(back?1:-1)*.081*Math.cos(a)),t);
      },18,8,0x524f48,plateSteel,.0009);
      s.seam(lineAt(v=>face(1,v),16),.0029,edgeShadow,iron);
      // The narrow leather binding follows the V of the waist all the way around.
      const welt:Sheet=(u,v)=>{
        const p=face(u,v*.036);
        p.x*=1.030;p.z=(p.z+.024)*1.041-.024;
        return p;
      };
      s.sheet(welt,26,4,0x75583b,hide,.0012);
      s.sheet((u,t)=>{
        const p=welt(u,0);p.y-=.005*t;p.z+=(back?-1:1)*.005*t;return p;
      },24,2,0x3d3028,hide,.001);
      s.seam(lineAt(u=>welt(u,0),24),.0021,0x8a6b4d,hide);
    }
    if(side<0){
      const keeper=(u:number,v:number,lift=0)=>{
        const p=cut.half(side,false,.27+.102*u,.003+.031*v);
        p.x*=1.036+lift;p.z=(p.z+.024)*(1.048+lift)-.024;
        return p;
      };
      s.sheet((u,v)=>keeper(.69+.19*u,v,.009),4,4,0x4c3729,hide,.0015);
      for(const u of [0,.59])s.seam(lineAt(v=>keeper(u,v,.012),4),.0024,0x85715a,brass);
      for(const v of [0,1])s.seam(lineAt(u=>keeper(.59*u,v,.012),6),.0024,0x85715a,brass);
      s.seam(lineAt(u=>keeper(.09+.46*u,.51,.014),4),.0015,latten,brass);
    }
    // The cuirass closes below the armholes. Run the leathers across the
    // side joint so the uncluttered central face retains its silhouette.
    const strap:Sheet=(u,v)=>{
      const p=cut.half(side,u>.5,1-.37*Math.abs(u-.5),.46+.048*v+.012*u);
      p.x+=side*.005;return p;
    };
    s.sheet(strap,13,3,0x49382d,hide,.001);
    for (const t of [.16,.35]) s.seam(lineAt(v=>strap(t,v),4),.0022,latten,brass);
    for (const t of [0,1]) s.seam(lineAt(u=>strap(.16+.19*u,t),4),.0022,latten,brass);
    s.stud(strap(.92,.5),.0036,latten,brass);
    cut.shoulder(s,side);
  }
  gorget(s,cut.collar);
  if(!cut.articulated)fauld(s,cut);
}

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
export const cloakSurface: Sheet = (u, t) => {
  const w = 2 * u - 1,
    wave = w * 12.4 + t * 0.8 + Math.sin(w * 4.1 + t * 2.5) * 0.85;
  const width = 0.252 + t * 0.225;
  const drag = t * t;
  const yoke = 1 - T.MathUtils.smoothstep(t, 0, .26);
  return vector(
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
};

function cloak(s: Surface) {
  const sheet = cloakSurface;
  // Single flowing surface with a scalloped, torn hem and broad woven folds.
  s.sheet(
    sheet,
    49,
    29,
    (u, v) => {
      const wave =
        (u * 2 - 1) * 12.4 +
        v * 0.8 +
        Math.sin((u * 2 - 1) * 4.1 + v * 2.5) * 0.85;
      const col = new T.Color(0x1d2027).lerp(
        new T.Color(0x44434c),
        clamp(0.35 + 0.45 * Math.cos(wave) + 0.12 * v),
      );
      return col.getHex();
    },
    cloth,
    0.0027,
  );
  for (const edge of [0.006, 0.994])
    s.seam(
      lineAt((v) => sheet(edge, v), 30),
      0.0045,
      0x554c4d,
      cloth,
    );
  for (let k = 0; k < 10; k++) {
    const u = (k + 0.54) / 10,
      a = sheet(u, 0.95),
      b = sheet(u + 0.016, 0.98),
      tip = sheet(u + 0.009, 1);
    tip.y -= 0.025 + 0.032 * Math.sin(k * 2) ** 2;
    s.sheet((x, y) => a.clone().lerp(b, x).lerp(tip, y), 3, 3, 0x332e35, cloth);
  }
}

function face(s: Surface) {
  const anatomy = scannedFace();
  // The scan includes the bald crown. Clip only the region covered by the
  // authored hair cap so forehead color cannot show through between locks.
  for (const sample of anatomy) {
    const [x, y, z] = sample.p;
    const a = Math.atan2(x, -z);
    if (y < 0.137 + 0.053 * Math.cos(a) + 0.008 * Math.cos(3 * a))
      s.items.push(sample);
  }

  // Conform the scar and brows to the scanned brow ridge rather than letting
  // either intersect the skin when the head turns.
  function skinDepth(x: number, y: number) {
    let front = 0;
    for (const { p } of anatomy) {
      if (
        Math.abs(x - p[0]) < 0.006 &&
        Math.abs(y - p[1]) < 0.006 &&
        p[2] < front
      )
        front = p[2];
    }
    return front - 0.002;
  }
  for (const d of [-1, 1]) {
    const brow: Sheet = (u, v) => {
      const x = d * (0.018 + 0.073 * u),
        y = 0.15 + 0.021 * u + 0.01 * v - 0.007 * u * u;
      return vector(x, y, skinDepth(x, y));
    };
    s.sheet(brow, 11, 2, 0x37312e, cloth);
  }
  s.seam(
    lineAt((t) => {
      const x = 0.051 + 0.019 * t,
        y = 0.166 - 0.061 * t;
      return vector(x, y, skinDepth(x, y) - 0.002);
    }, 10),
    0.0018,
    0x895e42,
    skin,
  );
}

function hair(s: Surface) {
  // Each ribbon starts beside the sagittal part, rolls over the skull,
  // then falls past the jaw. Adjacent ribbons overlap until their tapered tips.
  const locks = 15;
  const finish = { m: 0, rough: 0.89 };
  const tint = new T.Color();
  const variation = (seed: number) => T.MathUtils.euclideanModulo(Math.sin(seed * 127.1 + 311.7) * 43758.5453, 1);
  const crown = (z: number) => .291 - .083 * (z/.15)**2;
  s.seam(lineAt(t => {
    const z = mix(-.144,.123,t);
    return vector(0,crown(z)-.003,z);
  }, 32), .0062, 0x55422f, skin);
  for (const side of [-1, 1]) {
    for (let i = 0; i < locks; i++) {
      const id = i + (side > 0 ? locks : 0);
      const temple = Math.exp(-.5 * ((i - (side < 0 ? 3.2 : 4)) / 2.1) ** 2);
      const greyFraction = .13 + .48 * temple + .09 * variation(id);
      // Pigment belongs to the follicle. Keep each group continuous from the
      // part to the loose tip, even where the ribbon folds over the temple.
      const strands = Array.from({length: 5}, (_, lane) => {
        const seed = 5 * id + lane;
        const grey = variation(seed + 71) < greyFraction;
        const bright = variation(seed + 231) < .32 + .28 * temple;
        const base = grey ? (bright ? 0x74797a : 0x53595a) : (bright ? 0x383635 : 0x252426);
        const edge = grey ? (bright ? 0xb8bec0 : 0x92999a) : (bright ? 0x504d49 : 0x343234);
        return {base, edge, u: (lane + .25 + .5 * variation(seed + 171)) / 5};
      });
      const ribbon: Sheet = (u,v) => {
        const taper = 1 - .95*T.MathUtils.smoothstep(v,.51,1);
        const band = (i + .5 + (u-.5)*1.32*taper)/locks;
        const z = mix(-.145,.144,band);
        const a = mix(.48,Math.PI+.025,band);
        const lift = Math.sin(Math.PI*u)*.002;
        const radius = 1 + .024*Math.sin(i*4.76) + lift*6;
        const x = side*.147*Math.sin(a)*radius;
        const outerZ = -.158*Math.cos(a)*radius;
        const rim = .143 + .025*Math.cos(a);
        if (v < .46) {
          const arc = v/.46*Math.PI*.5;
          return vector(side*.0048 + x*Math.sin(arc),
            rim + (crown(z)-rim+lift)*Math.cos(arc) + .013*Math.sin(2*arc),
            mix(z,outerZ,Math.sin(arc)) - .010*Math.sin(2*arc)*Math.cos(a));
        }
        const t = (v-.46)/.54;
        const wave = Math.sin(t*6.2+band*5)*.009*t;
        const sweep = Math.sin(t*Math.PI*.65);
        return vector(x*(1+.12*sweep)+side*(wave+.016*t),
          mix(rim,-.153+.029*Math.sin(i*5.3+side)+.022*Math.cos(a),t),
          outerZ + (.039+.021*Math.cos(a))*sweep + wave);
      };
      const first = s.items.length;
      s.sheet(ribbon, 5, 29, (u,v) => {
        const strand = strands[Math.floor(u * strands.length)];
        const shade = .78 + .15 * T.MathUtils.smoothstep(v, 0, .23) + .07 * Math.cos(u * 20 + i + v * 3);
        return tint.setHex(strand.base).multiplyScalar(shade).getHex();
      }, finish, .0013);
      // Fine, uneven filaments break up the grouped silhouette and hang
      // from the same guides as their parent lock.
      for (const [strand, {u, edge}] of strands.entries()) {
        const line = lineAt(t => {
          const along = .025 + .975 * t;
          const p = ribbon(u,along);
          const curl = Math.sin(t*6+i*3.1+strand)*t*t;
          const over = T.MathUtils.smoothstep(along,0,.46);
          p.y += .0025 * (1-over);
          p.x += side*(.0025*over + curl*.011);
          p.z += curl*.014;
          p.y -= (.009+.007*strand)*t*t;
          return p;
        },24);
        s.seam(line,.0012,edge,finish);
      }
      const startY = ribbon(.5,.46).y, tipY = ribbon(.5,1).y;
      for (let j=first;j<s.items.length;j++) {
        const t = (startY-s.items[j].p[1])/(startY-tipY);
        s.items[j].hairGuide = [id, t<-.045 ? -1 : clamp(t)];
      }
    }
  }
}

function gloveCuff(s:Surface, side:number, gale:boolean) {
  const rim=gale ? -.111 : -.169;
  const point=(u:number,v:number,relief=0)=>{
    const a=tau*u;
    const top=rim+.009*Math.cos(a-.45);
    const y=mix(top,-.283,v);
    return gloveCuffPoint(side,a,y,(gale?.006:.003)+relief);
  };
  const material=gale ? iron : {m:0,rough:.80};
  s.sheet(point,44,19,gale?0x46575a:0x483429,material,.00065);
  for(const v of [0,1]){
    s.seam(lineAt(u=>point(u,v,.0003),48),gale?.0024:.0017,gale?0x93a5a3:0x795b44,material);
  }
  if(gale){
    for(let strand=0;strand<3;strand++)
      s.seam(lineAt(t=>point(t*.34+strand/3,t,.0015),30),.0019,0xc1ceca,silver);
  }else{
    // A single lapped leather seam with paired saddle stitches.
    const join=(v:number)=>.66+.07*v;
    s.sheet((u,v)=>point(join(v)+.027*u,v,.0011),3,23,0x594133,material,.0005);
    for(let i=0;i<14;i++){
      const v=(i+.23)/14;
      s.seam([point(join(v)+.011,v,.0018).toArray(),point(join(v)+.014,v+.027,.0018).toArray()],
        .00075,0x987d5e,material);
    }
  }
}

// An open-backed gold cuff can be pressed onto the upper arm with one hand.
// It lies on the keeper's cloth in a round of its own. On a fighter it follows
// `worn`, the surface at an angle, a height down the band and a relief.
export function berserkerArmband(side: number, worn?: (angle: number, v: number, relief: number) => T.Vector3) {
  const s = new Surface();
  const gold = {m:.76, rough:.32};
  const point = (u: number, v: number, relief = 0) => {
    const a = tau*(.595+.81*u);
    if (worn) return worn(side < 0 ? -a : a, v, relief);
    const radius = mix(.115,.103,v) + relief;
    return vector(side*.059 + Math.sin(a)*radius, -.169-.063*v, -Math.cos(a)*radius);
  };
  s.sheet((u,v)=>point(u,v),48,8,(u,v)=>
    Math.sin(u*tau*12+Math.sin(v*8))>.45 ? 0xc28c38 : 0xb58132, gold);
  s.sheet((u,v)=>point(u,v,-.009),40,4,0x775026,brass);
  for (const edge of [0,1]) {
    s.sheet((u,v)=>point(u,edge,-.009*v),48,2,0xe0b763,gold);
    s.seam(lineAt(u=>point(u,edge,.001),48),.0045,0xf2c96d,gold);
    s.sheet((u,v)=>point(edge,v,-.009*u),2,6,0xb98b48,gold);
    s.seam(lineAt(v=>point(edge,v),8),.0045,0xe4b657,gold);
  }
  for (let i=0;i<12;i++) {
    const chevron = lineAt(t=>point((i+t)/12,.27+.46*(1-Math.abs(2*t-1)),.002),6);
    s.seam(chevron,.0033,0xe4b657,gold);
  }
  if (!worn) fitClothing("arm",side,s.items);
  return s.items;
}

// Silver channels wind through the blue-steel cuffs and across the knuckle plates.
export function galeGlove(side:number) {
  const s=new Surface();
  gloveCuff(s,side,true);
  return s.items.concat(gloveSurface(side,true));
}

// Open gloved hand in its weight-bearing pose. The wrist is the origin;
// fingers point forward with their pads and the heel of the palm on the soil.
export function plantedHand(side: number) {
  const s = new Surface();
  s.loft([
    [-.035,.032,.041,0,-.042],[-.027,.048,.055,0,-.045],
    [-.010,.047,.055,0,-.044],[.012,.026,.027,0,-.012],
  ],0x654a39,hide,18,6);
  for (let i=0;i<4;i++) {
    const x = side*(i-1.5)*.020, length = [.064,.076,.071,.053][i];
    s.seam([[x,-.018,-.077],[x*1.12,-.021,-.090],
      [x*1.30,-.029,-.082-length*.68],[x*1.44,-.030,-.08-length]],
      .010,0x795c47,hide);
  }
  s.seam([[-side*.027,-.012,-.030],[-side*.052,-.024,-.051],
    [-side*.066,-.03,-.073]],.013,0x705342,hide);
  return s.items;
}

function breeches(s:Surface,side:number) {
  const fabric={...cloth,continuous:true};
  const outer:Sheet=(u,v)=>{
    const a=tau*u, y=mix(.036,-.47,v)*humanFit.thigh/.45;
    // Shallow compressions on the exposed rear cloth above each keeper.
    const rear=Math.max(0,-Math.cos(a));
    const fold=(Math.cos(40*v+2.5*Math.sin(a))+.46*Math.sin(57*v+3*a))*.0018*rear;
    return trouserSurface(side,y,a,fold);
  };
  s.sheet(outer,38,23,0x35343b,fabric,.0012);
}

function stockTasset(u:number,t:number,relief:number) {
  const waistAngle=skirtAngle(u);
  const waist=skirtHem(waistAngle);
  waist.x-=humanFit.hipHalfWidth;
  const upperAngle=mix(-.90,2.10,u);
  const kneeAngle=mix(-1.27,2.10,u);
  const upper=trouserSurface(1,-.17,upperAngle,.009+.002*Math.max(0,Math.cos(upperAngle)));
  const knee=trouserSurface(1,-humanFit.thigh+.069,kneeAngle,.0075);
  const hipEnd=.30;
  const open=T.MathUtils.smoothstep(t,0,hipEnd);
  const taper=T.MathUtils.clamp((t-hipEnd)/(1-hipEnd),0,1)**1.8;
  const lipAngle=mix(waistAngle,mix(upperAngle,kneeAngle,taper),open);
  const x=mix(waist.x,upper.x,open)+(knee.x-upper.x)*taper;
  const z=mix(waist.z,upper.z,open)+(knee.z-upper.z)*taper;
  const corner=Math.abs(2*u-1);
  const hemRise=.043*corner**2+.014*corner**6;
  const terminal=T.MathUtils.smoothstep(t,.82,1);
  const dip=.009*Math.cos(lipAngle)*open*(1-terminal);
  const y=mix(waist.y,-humanFit.thigh+.048,t)+hemRise*terminal-dip;
  return vector(x+relief*Math.sin(lipAngle),y,z-relief*Math.cos(lipAngle));
}
const stockCut: ArmorCut = {
  half: cuirassHalf, fold: breastFold, hem: skirtHem, collar: stockCollar, shoulder: shoulderWing, tasset: stockTasset,
  lames: [0,.215,.294,.374,.455,.536,.618,.700,.779,.855,1], keepers: [.59,.85],
};

// All of the lames are cut from one loft. The waist opens over the hip;
// below it the same high-thigh and knee sections define every plate.
export function tasset(s:Surface, side:number, cut:ArmorCut) {
  tassetLames(s,side,cut,0,cut.lames.length-1);
  tassetKeepers(s,side,cut);
  tassetStraps(s,side,cut);
}
const hipShare=(t:number)=>1-T.MathUtils.smootherstep(t,.016,.26);
const tassetArc=(side:number,cut:ArmorCut)=>(u:number,t:number,relief=0)=>{const p=cut.tasset(u,t,relief);p.x*=side;return p;};

export function tassetLames(s:Surface, side:number, cut:ArmorCut, from:number, to:number) {
  const arc=tassetArc(side,cut), divisions=cut.lames, overlap=cut.articulated?.overlap ?? 0;
  for(let i=from;i<to;i++){
    const begin=Math.max(0,divisions[i]-.006-(i<5 ? overlap : 0)), end=divisions[i+1];
    const at=(v:number)=>mix(begin,end,v);
    // Sliding lames lie like shingles, each clear of the one above it.
    const under=(v:number)=>overlap && i ? .008*(1-v) : 0;
    const face=(u:number,v:number,extra=0)=>arc(u,at(v),.001+.0018*v+extra-under(v));
    s.sheet(face,25,i===0?12:i===divisions.length-2?8:overlap ? 7 : 4,
      (_u,v)=>i && at(v)<divisions[i]+.05*(end-begin)?0x39352f:0x504c42,plateSteel,.00085,(_u,v)=>hipShare(at(v)));
    const start=s.items.length;
    const rimHeight = i===divisions.length-2 ? .0045 : .0032;
    const rimWidth=rimHeight/((end-begin)*(humanFit.thigh+.045));
    s.sheet((u,v)=>face(u,1-rimWidth*(1-v),.0004+.00065*Math.sin(Math.PI*v)),
      38,3,0x767266,burnishedSteel,.0006);
    s.sheet((u,v)=>{
      const p=face(u,1,.0004-.003*v);p.y-=.0014*v;return p;
    },25,2,0x312d29,shadowSteel,.0007);
    for(let j=start;j<s.items.length;j++)s.items[j].parentWeight=hipShare(end);
    for(const u of [.055,.947]){
      const v=i===0?.82:.35;
      s.stud(face(u,v,.0022),.0032,latten,brass);
      s.items[s.items.length-1].parentWeight=hipShare(at(v));
    }
  }
}

export function tassetKeepers(s:Surface, side:number, cut:ArmorCut) {
  const arc=tassetArc(side,cut);
  // Two keepers follow the uncovered back of the trousers and terminate
  // under the riveted sides. The plate and both straps travel with the thigh.
  for(const level of cut.keepers){
    const outer=arc(.975,level,-.001), inner=arc(.025,level,-.001);
    const strap:Sheet=(u,v)=>{
      const a=mix(2.02,tau-1.02,u);
      const y=mix(outer.y,inner.y,u)-.017*Math.sin(Math.PI*u);
      const p=trouserSurface(side,y,a,.0045);
      // Seat the leather ends under the steel before wrapping the exposed cloth.
      p.lerp(outer,1-T.MathUtils.smoothstep(u,0,.12));
      p.lerp(inner,T.MathUtils.smoothstep(u,.88,1));
      p.y+=.014*(v-.5);
      return p;
    };
    s.sheet(strap,34,3,0x574032,hide,.0012);
    for(const t of [.14,.23])s.seam(lineAt(v=>strap(t,v),4),.0017,latten,brass);
    for(const v of [0,1])s.seam(lineAt(u=>strap(.14+.09*u,v),5),.0017,latten,brass);
  }
}

export function tassetStraps(s:Surface, side:number, cut:ArmorCut) {
  const arc=tassetArc(side,cut);
  for(const center of tassetHangers){
    const strap:Sheet=(u,v)=>{
      const width=.052*(1-.94*T.MathUtils.smoothstep(v,.68,1));
      const across=center+(u-.5)*width;
      return arc(across,.17*v,.0045+.007*v);
    };
    const share=(_u:number,v:number)=>hipShare(.17*v);
    s.sheet(strap,4,15,0x654833,hide,.001,share);
    const first=s.items.length;
    for(const v of [.20,.36])s.seam(lineAt(u=>strap(u,v),4),.0017,latten,brass);
    for(const u of [.02,.98])s.seam(lineAt(v=>strap(u,.20+.16*v),4),.0017,latten,brass);
    for(let j=first;j<s.items.length;j++)s.items[j].parentWeight=share(.5,.28);
  }
}
function lowerLeg(s: Surface) {
  s.loft(
    [
      [0.03, 0.074, 0.071],
      [-0.052, 0.082, 0.08],
      [-0.123, 0.092, 0.095, 0, 0.019],
      [-0.24, 0.074, 0.075, 0, 0.011],
      [-0.344, 0.06, 0.059],
      [-0.408, 0.062, 0.064],
    ],
    0x483b36,
    hide,
    20,
    12,
  );
  const greave: Sheet = (u, v) => {
    const a = (u - 0.5) * 3.78,
      r = 0.088 - 0.027 * v;
    return vector(
      Math.sin(a) * r,
      -0.065 - 0.272 * v - 0.017 * Math.cos(a),
      -Math.cos(a) * r - 0.021 * (1 - Math.abs(2 * u - 1)),
    );
  };
  s.sheet(greave, 17, 10, blueSteel, steel);
  for (const u of [0.04, 0.5, 0.96])
    s.seam(
      lineAt((v) => greave(u, v), 12),
      0.0038,
      0x7e8d92,
      steel,
    );
  const knee: Sheet = (u, v) => {
    const a = (u - 0.5) * 3.58,
      r = 0.086 + 0.011 * Math.sin(v * Math.PI);
    return vector(
      Math.sin(a) * r,
      0.05 - 0.127 * v + 0.034 * Math.abs(Math.sin(a)) * v,
      -0.097 * Math.cos(a) - 0.022 * Math.sin(v * Math.PI),
    );
  };
  s.sheet(knee, 18, 6, 0x53626e, steel);
  s.seam(
    lineAt((t) => knee(t, 1)),
    0.0045,
    paleSteel,
    silver,
  );
  for (const [y, w] of [
    [-0.155, 0.095],
    [-0.299, 0.07],
  ])
    belt(s, y, w, w * 0.96, 0.011, 0x67503d, hide, 0.009);
}

function foot(s: Surface) {
  s.loft(
    [
      [-0.472, 0.084, 0.151, 0, -0.059],
      [-0.451, 0.093, 0.156, 0, -0.062],
      [-0.426, 0.093, 0.151, 0, -0.063],
      [-0.395, 0.081, 0.124, 0, -0.048],
      [-0.37, 0.068, 0.079, 0, -0.015],
      [-0.34, 0.064, 0.064],
    ],
    (u, v) => (v < 0.15 ? 0x262529 : 0x4c3e37),
    hide,
    24,
    10,
    0.59,
  );
  for (let k = 0; k < 3; k++) {
    const toe: Sheet = (u, v) => {
      const w = 2 * u - 1;
      return vector(
        w * (0.075 + 0.005 * k),
        -0.416 + 0.029 * (1 - w * w) + k * 0.008,
        -0.201 + k * 0.041 + 0.034 * v + 0.018 * w * w,
      );
    };
    s.sheet(toe, 9, 3, k === 2 ? 0x545b5e : 0x636c73, iron);
  }
  // Bind these points relative to the ankle, so footwear can plant separately.
  for (const item of s.items) {
    item.p[1] += 0.398;
    item.p[2] += 0.046;
  }
}

// Sample both faces of the steel. The central fuller fades into a raised
// diamond ridge, so the highlight changes sides when the blade rolls.
function bladeSteel(s: Surface, rows: readonly BladeSection[]) {
  const across = [0, .13, .23, .78, 1];
  const diamond = [1, .89, .81, .31, .045], fluted = [.63, .64, .99, .70, .07];
  for (let row=1; row<rows.length; row++) {
    const a=rows[row-1], b=rows[row];
    for (const face of [-1,1]) for (const edge of [-1,1]) {
      for (let k=0; k<across.length-1; k++) {
        const facet: Sheet = (u,v) => {
          const relief = mix(diamond[k],diamond[k+1],u);
          const fuller = mix(fluted[k],fluted[k+1],u);
          return vector(edge*mix(a[1],b[1],v)*mix(across[k],across[k+1],u), mix(a[0],b[0],v),
            face*mix(a[2],b[2],v)*mix(relief,fuller,mix(a[3],b[3],v)));
        };
        const burnished = edge*face>0;
        const broadFace = burnished ? 0xb7bdc0 : 0x929a9f;
        const edgeColor = burnished ? 0xe0dfd7 : 0xc9cfd0;
        const pigment: Pigment = (_u,v) => {
          if (k===3) return edgeColor;
          if (k===0 && mix(a[3],b[3],v)>.4) return 0x898f95;
          return broadFace;
        };
        s.sheet(facet,k===2 ? 3 : 1,Math.max(2,Math.ceil((b[0]-a[0])*44)),pigment,
          k===3 ? silver : steel, .0009);
      }
    }
  }
}

function greatsword(s: Surface) {
  // Long oval leather grip with a helical lap and dark turned ferrules.
  const gripStart=-.239, gripEnd=.26, wraps=13;
  for (let i=-1; i<wraps; i++) {
    s.sheet((u,v)=>{
      const f=clamp((i+u+v)/wraps), a=u*tau;
      const welt=.0014*Math.sin(Math.PI*v)**.8;
      return vector((.021+.003*f+welt)*Math.sin(a),mix(gripStart,gripEnd,f),
        (.019+.002*f+welt)*Math.cos(a));
    },32,6,(_u,v)=>v<.15 ? 0x292527 : v>.78 ? 0x373032 : 0x423b39,{m:0,rough:.79},.0007);
  }
  const darkSteel = { m: .42, rough: .39 };
  belt(s,-.236,.023,.021,.007,0x50565a,darkSteel);
  belt(s,.253,.026,.023,.012,0x50565a,darkSteel);
  // Pear pommel: a narrow neck opens into a weighted, rounded end.
  s.loft([[bladeShape.pommel,.002,.002],[-.316,.020,.018],[-.305,.031,.028],[-.287,.035,.032],
    [-.271,.031,.028],[-.254,.023,.021],[-.244,.021,.020],[-.233,.024,.023]],
    0x41474c,darkSteel,22,20);

  // Straight quillons, subtly flared at the ends. An oval side ring arches
  // out of each face, with open space between the ring, blade and quillons.
  const guardY=.274, guardSpan=.34;
  s.sheet((u,v)=>{
    const x=2*v-1, at=Math.abs(x), a=tau*u+Math.PI/4;
    const flare=1+.5*T.MathUtils.smoothstep(at,.80,1);
    const ry=(.011+.008*(1-at)**4)*flare;
    return vector(x*guardSpan,guardY-.009*at+ry*power(Math.sin(a),.55),
      (.012+.009*(1-at)**4)*flare*power(Math.cos(a),.55));
  },12,42,0x666768,iron);
  for (const side of [-1,1]) {
    s.sheet((u,v)=>vector(side*guardSpan,guardY-.009+.0165*v*power(Math.sin(tau*u+Math.PI/4),.55),
      .018*v*power(Math.cos(tau*u+Math.PI/4),.55)),12,3,0x747676,iron);
    const ring: Sheet=(u,v)=>{
      const a=v*Math.PI, tube=tau*u;
      return vector((.131+.011*Math.cos(tube))*Math.cos(a),
        guardY+.022*Math.sin(a)+.010*Math.sin(tube),
        side*(.004+(.092+.011*Math.cos(tube))*Math.sin(a)));
    };
    s.sheet(ring,12,28,0x4e5052,darkSteel);
  }
  s.box([0,.281,0],.044,.020,.024,0x626569,iron);
  bladeSteel(s,montanteSections);

  // Paired integral parrying hooks have a swept heel and a faceted point.
  for (const side of [-1,1]) for (const face of [-1,1]) {
    for (const upper of [false,true]) {
      const hook: Sheet=(u,v)=>{
        const reach=1-v;
        const rootY=upper ? .652 : .543;
        const edgeY=mix(rootY,.651,v)+(upper ? -.016 : .017)*Math.sin(Math.PI*v);
        const ridgeY=mix(.596,.651,v);
        return vector(side*mix(.031,.124,v),mix(ridgeY,edgeY,u),
          face*reach*mix(.014,.0016,u));
      };
      s.sheet(hook,3,10,upper ? 0xbfc5c5 : 0x90999f,steel,.001);
    }
  }
}

export function buildSwordPoint(): Splat[] {
  const s = new Surface();
  bladeSteel(s,graftSections);
  // Two burnished lips frame the open mouth of the sleeve.
  for (const face of [-1,1]) {
    s.sheet((u,v)=>{
      const x=2*u-1;
      return vector(.029*x,swordPoint.socket,face*mix(.0075,.0115,v)*(1-.94*Math.abs(x)));
    },10,3,0x85898b,steel,.0008);
    s.seam([[-.023,swordPoint.socket+.033,face*.003],[0,swordPoint.socket+.033,face*.012],
      [.023,swordPoint.socket+.033,face*.003]],.0019,0x696b6c,iron);
  }
  return s.items;
}

export function buildHeroPart(kind: HeroPart, side: number): Splat[] {
  const surface = new Surface();
  // The cuirass is authored directly around the fitted spine and shoulder sockets.
  if (kind === "spine") { torso(surface,stockCut); return surface.items; }
  if (kind === "thigh") {
    breeches(surface,side);
    tasset(surface,side,stockCut);
    return surface.items;
  }
  switch (kind) {
    case "hip":
      pelvis(surface);
      break;
    case "hair":
      hair(surface);
      break;
    case "head":
      face(surface);
      break;
    case "arm":
      return bodySurface("arm", side);
    case "forearm":
      gloveCuff(surface,side,false);
      return surface.items.concat(bodySurface("forearm",side),gloveSurface(side,false));
    case "shin":
      lowerLeg(surface);
      break;
    case "foot":
      foot(surface);
      break;
    case "cape":
      cloak(surface);
      break;
    case "weapon":
      greatsword(surface);
      break;
  }
  fitClothing(kind, side, surface.items);

  return surface.items;
}
