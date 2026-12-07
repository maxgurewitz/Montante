import * as T from "three";
import type { Splat } from "./splats";
import { scannedFace } from "./scannedFace";
import { bodySurface, fitClothing } from "./fittedAnatomy";
import { humanFit } from "./humanFit";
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
type Finish = { m: number; rough: number; planished?: boolean };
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
const leather = 0x513e37,
  blueSteel = 0x425263,
  paleSteel = 0x939e9e,
  ochre = 0xad8860;
const power = (x: number, e: number) => Math.sign(x) * Math.abs(x) ** e;

// A patch is a continuous parametric skin. Its derivatives give each Gaussian
// two tangents; the very short third radius follows the local surface normal.
class Surface {
  readonly items: Splat[] = [];
  sheet(
    fn: Sheet,
    nu: number,
    nv: number,
    pigment: Pigment,
    finish: Finish,
    thickness = 0.0015,
  ) {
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
        if (finish.planished) {
          const along = normalAt(u+.30/nu,v).sub(normalAt(u-.30/nu,v)).divideScalar(.60*dx);
          const down = normalAt(u,v+.30/nv).sub(normalAt(u,v-.30/nv))
            .divideScalar(.60).addScaledVector(along,-skew).divideScalar(dy);
          plate = {
            bend: [along.dot(du), .5*(along.dot(dv)+down.dot(du)), down.dot(dv)],
            // Signed distance to the nearest cut edge in each tangent direction.
            edge: [(u>.5?1-u:-u)*nu*dx, (v>.5?1-v:-v)*nv*dy, skew/dy],
          };
        }
        this.items.push({
          p: fn(u, v).toArray(),
          s: [1.13 * dx + 0.65 * Math.abs(skew), 1.09 * dy, thickness],
          q,
          c,
          m: finish.m, rough: finish.rough,
          ...(plate && { plate }),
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

function lineAt(fn: (t: number) => Vec, n = 18): Point[] {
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
      [-0.145, 0.156, 0.121],
      [-0.064, 0.211, 0.146],
      [0.030, 0.215, 0.136],
      [0.079, 0.178, 0.110],
    ],
    0x383238,
    cloth,
    26,
    9,
  );
  belt(s, 0.055, 0.216, 0.146, 0.016, leather, hide);
  for (const side of [-1, 1]) {
    s.box([side * 0.192, 0.092, 0.102], 0.059, 0.07, 0.057, 0x5a4237, hide);
    s.box([side * 0.192, 0.121, 0.15], 0.059, 0.02, 0.019, 0x674f3d, hide);
    s.stud(vector(side * 0.192, 0.113, 0.174), 0.01, ochre, brass);
  }
}

// These plates are shaped in the fitted skeleton's local metres. A rigid sheet
// bridges the ribs and deltoids; it should not inherit the hollows of the scan.
const plateSteel = { m: .69, rough: .40, planished: true };
const shadowSteel = { m: .32, rough: .55, planished: true };
const burnishedSteel = { m: .73, rough: .32, planished: true };
const turnedSteel = 0x8d8a80, edgeShadow = 0x3a3835, latten = 0x9c825b;

function cuirassHalf(side: number, back: boolean, u: number, v: number) {
  const a = u*Math.PI*.5, flank = Math.sin(a), mid = 1-flank;
  const lower = .040 - (back ? .016 : .076)*mid;
  const upper = (back ? .450 : .455) - .107*flank**4;
  const waist = T.MathUtils.smoothstep(v, .04, .72);
  const width = .152 + .058*waist - .021*v**4;
  const x = side*width*flank;
  const y = mix(lower, upper, v);
  if (back) return vector(x, y, -.024 + (.081+.018*Math.sin(Math.PI*v))*Math.cos(a));

  // The low point projects forward as well as down. Beyond the keel, each
  // half swells gently over the ribs and turns back into a cut-away armhole.
  const depth = .134 + .035*Math.sin(Math.PI*v) - .028*v**3;
  const keel = (.059+.026*Math.sin(Math.PI*v**.68)-.046*v)*mid**1.24;
  return vector(x, y, -.024-depth*Math.cos(a)-keel);
}

// The short flared fauld stays at the waist while either tasset lifts with
// its leg. Its top tucks inside the V, closing the gap above the hangers.
const fauldFace: Sheet = (u,v)=>{
  const a=tau*u, front=Math.max(0,Math.cos(a)), mid=1-Math.abs(Math.sin(a));
  const y=.143-.052*mid*front-.101*v+.026*mid*front*v;
  return vector((.136+.078*v)*Math.sin(a),y,
    -.005-(.114+.040*v)*Math.cos(a)-.032*mid*front*(1-.45*v));
};
function fauld(s: Surface) {
  s.sheet(fauldFace,56,10,0x504c45,plateSteel,.0009);
  s.seam(lineAt(u=>fauldFace(u,1),48),.0026,edgeShadow,iron);
}

function shoulderWing(s: Surface, side: number) {
  // Medial and lateral edges of the wing wrap from the pectoral, over the
  // clavicle and down the scapula. The outer edge cuts back around the armhole.
  const rail = (points: Point[]) => new T.CatmullRomCurve3(points.map(p=>vector(...p)));
  const inside = rail([[.088,.288,-.181],[.079,.341,-.194],[.084,.402,-.179],
    [.096,.458,-.133],[.099,.487,-.065],[.100,.479,.001],[.108,.425,.051],[.120,.361,.060]]);
  const outside = rail([[.169,.298,-.140],[.189,.350,-.148],[.220,.400,-.145],
    [.248,.462,-.115],[.265,.488,-.055],[.249,.469,.015],[.214,.411,.049],[.180,.355,.049]]);
  const face = (u:number,v:number, relief=0) => {
    const p=inside.getPoint(v).lerp(outside.getPoint(v),u);
    const crown=Math.sin(Math.PI*u);
    const camber=.016*crown+relief;
    const turn=Math.PI*v;
    p.x=(p.x+.38*camber)*side;
    p.y+=camber*Math.sin(turn)-.027*crown*(1-v)**5;
    p.z-=camber*Math.cos(turn)+.014*(1-T.MathUtils.smoothstep(v,.30,.48));
    return p;
  };
  s.sheet(face,14,34,0x69665e,plateSteel,.0009);
  // A turned-under armhole presents a dark, solid edge even with the arm raised.
  const armhole: Sheet = (v, t) => {
    const lip=face(1,v);
    lip.x-=side*.011*t; lip.y-=.010*t; lip.z+=.004*t*Math.cos(Math.PI*v);
    return lip;
  };
  s.sheet(armhole,34,3,0x413e39,iron,.0012);
  // The front lobes have dark turned edges; they stand clear of the breastplate
  // and frame the rows of small, warm rivets.
  for (const u of [0,1]){
    s.sheet((v,t)=>face(u,v,-.008*t),30,3,0x332f2a,shadowSteel,.0009);
    s.seam(lineAt(v=>face(u,v,.0009),36),.0021,0x69655a,iron);
  }
  for (const v of [0,1]){
    s.sheet((u,t)=>face(u,v,-.008*t),18,3,0x332f2a,shadowSteel,.0009);
    s.seam(lineAt(u=>face(u,v,.0009),20),.0022,0x817b6b,iron);
  }
  for (const v of [.17,.30]) {
    const cut=(u:number)=>v+.128*u-.05*Math.sin(u*Math.PI);
    s.seam(lineAt(u=>face(u,cut(u),.0011),14),.00145,0x454642,iron);
    s.seam(lineAt(u=>face(u,cut(u)+.006,.0011),14),.0010,turnedSteel,steel);
  }
  for (const u of [.075,.92])
    for (const v of [.055,.19,.34,.49,.73,.92])
      s.stud(face(u,v,.0026),.0040,latten,brass);
  for (const u of [.30,.64]) s.stud(face(u,.028,.0025),.0040,latten,brass);
  const tab:Sheet=(u,v)=>face(.19+.19*u,.46+.28*v,.005);
  s.sheet(tab,3,10,0x533f30,hide);
  for (const v of [.17,.83]) s.stud(tab(.50,v),.0045,latten,brass);
}

function gorget(s:Surface) {
  // The lowest lame spreads into a bib. The nested neck bands show a dark
  // underturn and a burnished lip around their full circumference.
  const bands = [
    [.385,.482,.153,.100,.165,.086],
    [.474,.506,.103,.087,.091,.075],
    [.499,.529,.091,.083,.079,.072],
  ];
  for (const [i,[lo,hi,wide,narrow,deep,shallow]] of bands.entries()) {
    const ring=(u:number,v:number,relief=0)=>{
      const a=tau*u, c=Math.cos(a);
      const lower=lo+(i===0 ? .037*(1-c) : -.008*c);
      const upper=hi-.010*c;
      const bow=i===0 ? v*(1.32-.32*v) : v;
      return vector((mix(wide,narrow,bow)+relief)*Math.sin(a),mix(lower,upper,v),
        mix(i===0 ? -.043 : -.065,-.067,v)-(mix(deep,shallow,bow)+relief)*c);
    };
    s.sheet(ring,44,i===0?9:4,i===1?0x5a5850:0x69665e,plateSteel,.0008);
    s.sheet((u,v)=>ring(u,.05*v,-.003*(1-v)),44,2,edgeShadow,iron,.00065);
    s.seam(lineAt(u=>ring(u,.017,.0007),48),.0024,turnedSteel,steel);
    for(let j=0;j<(i===0?12:8);j++)
      s.stud(ring((j+.5)/(i===0?12:8),.45,.0018),i===0?.0035:.0028,latten,brass);
    if(i===2) s.seam(lineAt(u=>ring(u,1),48),.0032,edgeShadow,iron);
  }
}

function torso(s: Surface) {
  for (const side of [-1,1]) {
    for (const back of [false,true]) {
      const face:Sheet=(u,v)=>cuirassHalf(side,back,u,v);
      s.sheet(face,back?14:22,back?13:21,back?0x55544e:0x68655d,plateSteel,.0010);
      // Fold the upper opening inward under the collar and shoulder wings.
      s.sheet((u,t)=>{
        const rim=face(u,1), a=u*Math.PI*.5;
        return rim.lerp(vector(side*.081*Math.sin(a),.475,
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
    // The cuirass closes below the armholes. Run the leathers across the
    // side joint so the uncluttered central face retains its silhouette.
    const strap:Sheet=(u,v)=>{
      const p=cuirassHalf(side,u>.5,1-.37*Math.abs(u-.5),.46+.048*v+.012*u);
      p.x+=side*.005;return p;
    };
    s.sheet(strap,13,3,0x49382d,hide,.001);
    for (const t of [.16,.35]) s.seam(lineAt(v=>strap(t,v),4),.0022,latten,brass);
    for (const t of [0,1]) s.seam(lineAt(u=>strap(.16+.19*u,t),4),.0022,latten,brass);
    s.stud(strap(.92,.5),.0036,latten,brass);
    shoulderWing(s,side);
  }
  gorget(s);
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
    0x9b6c5c,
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
  }, 32), .0062, 0x634b40, skin);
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

function beltArm(
  s: Surface,
  x: number,
  y: number,
  w: number,
  d: number,
  h: number,
) {
  s.loft(
    [
      [y - h, w, d, x],
      [y + h, w, d, x],
    ],
    0x463c39,
    hide,
    16,
    3,
  );
}
function forearm(s: Surface, d: number) {
  // Short duelling cuff leaves the proximal flexor mass exposed.
  s.loft(
    [
      [-0.128, 0.083, 0.077],
      [-0.152, 0.079, 0.072],
      [-0.218, 0.06, 0.057],
    ],
    leather,
    hide,
    19,
    5,
  );
  for (let i = 0; i < 3; i++) {
    const fn = (t: number) => {
      const a = t * tau;
      const r = 0.082 - i * 0.008;
      return vector(
        Math.sin(a) * r,
        -0.139 - i * 0.031 + (t - 0.5) * 0.016,
        -Math.cos(a) * r * 0.95,
      );
    };
    s.seam(lineAt(fn), 0.0045, 0x98775a, hide);
  }
  s.loft(
    [
      [-0.221, 0.05, 0.047, 0, -0.01],
      [-0.262, 0.065, 0.057, 0, -0.023],
      [-0.305, 0.052, 0.052, 0, -0.036],
    ],
    0x56423a,
    hide,
    16,
    6,
    0.6,
  );
  for (let i = 0; i < 4; i++) {
    const x = (i - 1.5) * 0.024;
    const y = -0.269 - Math.abs(i - 1.5) * 0.006;
    s.seam(
      [
        [x, y, -0.056],
        [x, y - 0.031, -0.079],
        [x, y - 0.047, -0.059],
        [x, y - 0.049, -0.039],
      ],
      0.013,
      0x745844,
      hide,
    );
    s.stud(vector(x, y - 0.021, -0.077), 0.012, 0x93755c, hide);
  }
  s.seam(
    [
      [d * 0.052, -0.253, -0.031],
      [d * 0.072, -0.273, -0.05],
      [d * 0.037, -0.291, -0.078],
    ],
    0.016,
    0x705342,
    hide,
  );
}

// An open-backed gold cuff can be pressed onto the upper arm with one hand.
export function berserkerArmband(side: number) {
  const s = new Surface();
  const gold = {m:.76, rough:.32};
  const point = (u: number, v: number, relief = 0) => {
    const a = tau*(.595+.81*u);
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
  fitClothing("arm",side,s.items);
  return s.items;
}

// Silver channels wind through the blue-steel cuffs and across the knuckle plates.
export function galeGlove(side:number) {
  const s=new Surface();
  s.loft([[-.083,.093,.086],[-.106,.095,.087],[-.153,.088,.082],
    [-.205,.071,.067],[-.232,.059,.056]], 0x536a70, iron);
  s.loft([[-.218,.057,.055,0,-.012],[-.261,.071,.063,0,-.023],[-.305,.059,.056,0,-.038]],
    0x3a4446,hide,20,7,.62);
  for(let strand=0;strand<3;strand++){
    s.seam(lineAt(t=>{
      const a=side*(t*2.8+strand*tau/3);
      return vector(Math.sin(a)*mix(.097,.062,t),-.099-.125*t,-Math.cos(a)*mix(.090,.058,t));
    }),.005,0xbfd8d4,silver);
  }
  for(let i=0;i<4;i++){
    const x=(i-1.5)*.027, y=-.276-Math.abs(i-1.5)*.004;
    s.seam([[x,y,-.070],[x,y-.026,-.085],[x,y-.047,-.066],[x,y-.050,-.045]],.015,0x819395,steel);
    s.stud(vector(x,y-.020,-.087),.011,0xc7c9b1,silver);
  }
  s.seam([[side*.056,-.249,-.035],[side*.077,-.273,-.052],[side*.045,-.298,-.083]],.017,0x657779,iron);
  fitClothing("forearm",side,s.items);
  return s.items;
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

function elbowWrap(side: number) {
  // Overlapping arming leather closes the elbow as the forearm rotates. The
  // steel couter lies on the olecranon, leaving the inside free to flex.
  const s = new Surface();
  s.loft(
    [
      [0.039, 0.014, 0.017, 0, 0.004],
      [0.031, 0.041, 0.041, 0, 0.004],
      [0.014, 0.055, 0.052, 0, 0.004],
      [-0.012, 0.055, 0.053, 0, 0.004],
      [-0.042, 0.048, 0.047],
      [-0.054, 0.042, 0.043],
    ],
    0x3c3534,
    hide,
    22,
    9,
  );
  const plate: Sheet = (u, v) => {
    const a = (u - 0.5) * 3.18,
      r = 0.048 + 0.007 * Math.sin(v * Math.PI);
    return vector(
      r * Math.sin(a) + 0.003 * side,
      0.023 - 0.058 * v + 0.006 * Math.cos(a),
      0.008 + r * Math.cos(a),
    );
  };
  s.sheet(plate, 16, 5, 0x4a5257, iron);
  s.seam(
    lineAt((t) => plate(t, 0.98), 14),
    0.0025,
    0x797b78,
    iron,
  );
  return s.items;
}

function thigh(s: Surface) {
  s.loft(
    [
      [0.036, 0.096, 0.106],
      [-0.035, 0.124, 0.131],
      [-0.12, 0.128, 0.132],
      [-0.223, 0.109, 0.113],
      [-0.32, 0.093, 0.094],
      [-0.421, 0.08, 0.079],
      [-0.47, 0.074, 0.07],
    ],
    0x35343b,
    cloth,
    23,
    13,
  );
}

function tasset(s:Surface, side:number) {
  // Each thigh carries its own fan of overlapping lames. The high outer
  // corners wrap the hip; the rounded terminal plate clears the kneecap.
  const arc=(u:number,v:number,raise=0)=>{
    const end=T.MathUtils.smoothstep(v,.80,1);
    const a=mix(-.74+.09*end,1.72-.16*end,u), flank=Math.sin(a), front=Math.cos(a);
    const crown=Math.sin(Math.PI*u), taper=T.MathUtils.smoothstep(v,.17,1);
    const width=mix(.137,.096,taper), depth=mix(.155,.105,taper);
    return vector(side*(.002+(width+raise)*flank),
      .066-.446*v+.016*flank*(1-v)-.020*crown*v**3+.030*end*(2*u-1)**4,
      -.020-(depth+raise)*front-.017*crown);
  };
  const breaks=[0,.228,.347,.465,.580,.690,.806,1];
  const topReturn=.22;
  for(let i=0;i<breaks.length-1;i++){
    const first=s.items.length;
    const face=(u:number,v:number,offset=0)=>arc(u,
      mix(Math.max(0,breaks[i]-.024),breaks[i+1],v),.001+.013*v+offset);
    const color:Pigment=(_u,v)=> i && v<.17 ? 0x48453f : 0x625e54;
    s.sheet(face,22,i===0||i===breaks.length-2?10:7,color,plateSteel,.0009);
    // The broad face kicks out, rolls over the bottom edge, then returns
    // beneath the next plate. A real occlusion line survives a moving light.
    const bead:Sheet=(u,t)=>{
      const p=face(u,1,.0018*Math.sin(t*Math.PI)-.001);
      p.y+=.002-.004*t; return p;
    };
    s.sheet(bead,26,3,0x898679,burnishedSteel,.0008);
    const under:Sheet=(u,t)=>{
      const p=face(u,1,-.001-.010*t);
      p.y-=.002+.003*t; return p;
    };
    s.sheet(under,24,3,0x302e2b,shadowSteel,.0008);
    for (const u of [.06,.94]) {
      s.seam(lineAt(v=>face(u<.5?0:1,v),5),.0019,edgeShadow,iron);
      s.stud(face(u,i===0?.76:.55,.0025),.0038,latten,brass);
    }
    // A lame stays rigid, including its rivets. The upper lames pivot less
    // than the terminal plate, letting their overlaps open and close on a stride.
    const weight=topReturn*Math.max(0,1-i/3);
    if(weight>0) for(let j=first;j<s.items.length;j++) s.items[j].waistWeight=weight;
  }
  const legStrap:Sheet=(u,v)=>{
    const a=(u-.5)*tau;
    return vector(side*(-.010+.095*Math.sin(a)), -.255+.015*v+.009*Math.sin(a), -.009-.107*Math.cos(a));
  };
  s.sheet(legStrap,28,3,0x4f392e,hide,.001);
  // Paired suspension leathers lie against the top plate; the pointed ends
  // hang below the rectangular buckles and cast their own small shadows.
  for(const center of [.29,.72]){
    const first=s.items.length;
    const root=(u:number)=>{
      const p=fauldFace(side*((center<.5?.11:.20)+.018*(u-.5)),.18);
      p.x=p.x*1.035-side*humanFit.hipHalfWidth;
      p.z-=.005;return p;
    };
    const tab:Sheet=(u,v)=>{
      const tip=1-.95*T.MathUtils.smoothstep(v,.77,1);
      const across=center+(u-.5)*.069*tip;
      if(v>=.37){
        const t=(v-.37)/.63;
        return arc(across,.207*t,.011+.014*t);
      }
      // Route over the top lip before descending the face; a straight line
      // from buckle to belt passes through the flared plate.
      const t=v/.37;
      const lip=arc(across,0,.011);
      const p=root(u).lerp(lip,t);
      p.z-=.013*Math.sin(Math.PI*t);
      p.x+=side*.006*Math.sin(Math.PI*t);return p;
    };
    s.sheet(tab,4,15,0x5e4230,hide,.001);
    for (const u of [.03,.97]) s.seam(lineAt(v=>tab(u,.49+.16*v),4),.0018,latten,brass);
    for (const v of [.49,.65]) s.seam(lineAt(u=>tab(u,v),4),.0019,latten,brass);
    s.stud(tab(.5,.10),.0036,latten,brass);
    const buckle=tab(.5,.38).y, anchor=root(.5).y;
    for(let j=first;j<s.items.length;j++){
      const height=s.items[j].p[1];
      s.items[j].waistWeight=mix(topReturn,1,T.MathUtils.smoothstep(height,buckle,anchor));
    }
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
      const welt=.0035*Math.sin(Math.PI*v)**.7;
      return vector((.025+.011*f+welt)*Math.sin(a),mix(gripStart,gripEnd,f),
        (.023+.008*f+welt)*Math.cos(a));
    },16,5,(_u,v)=>v<.2 ? 0x211e20 : v>.7 ? 0x353134 : 0x423c3b,hide);
  }
  const darkSteel = { m: .42, rough: .39 };
  belt(s,-.236,.029,.026,.007,0x50565a,darkSteel);
  belt(s,.253,.039,.035,.012,0x50565a,darkSteel);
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
  if (kind === "spine") { torso(surface); return surface.items; }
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
      beltArm(surface, side * 0.059, -0.262, 0.076, 0.071, 0.015);
      break;
    case "forearm":
      forearm(surface, side);
      break;
    case "thigh":
      thigh(surface);
      break;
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
  if (kind === "hip") fauld(surface);
  if (kind === "thigh") tasset(surface,side);
  if (kind === "arm") return surface.items.concat(bodySurface("arm", side));
  if (kind === "forearm")
    return surface.items.concat(bodySurface("forearm", side), elbowWrap(side));
  if (kind === "head") return surface.items.concat(bodySurface("neck", 0));
  return surface.items;
}
