import * as T from "three";
import type { Splat } from "./splats";
import { scannedFace } from "./scannedFace";
import { bodySurface, fitClothing } from "./fittedAnatomy";
import { greatsword as bladeShape, swordPoint } from "./greatsword";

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
type Finish = { m: number; rough: number };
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
const blackened = { m: 0.25, rough: 0.58 },
  iron = { m: 0.46, rough: 0.49 },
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
        this.items.push({
          p: fn(u, v).toArray(),
          s: [1.13 * dx + 0.65 * Math.abs(skew), 1.09 * dy, thickness],
          q,
          c,
          ...finish,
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
function buckle(
  s: Surface,
  x: number,
  y: number,
  z: number,
  w: number,
  h: number,
) {
  s.seam(
    [
      [x - w, y - h, z],
      [x + w, y - h, z],
      [x + w, y + h, z],
      [x - w, y + h, z],
      [x - w, y - h, z],
    ],
    0.0075,
    ochre,
    brass,
  );
  s.seam(
    [
      [x - w * 0.65, y, z - 0.003],
      [x + w * 0.63, y + 0.003, z - 0.005],
    ],
    0.0048,
    0xc4aa78,
    brass,
  );
}

function pelvis(s: Surface) {
  s.loft(
    [
      [-0.145, 0.156, 0.121],
      [-0.064, 0.229, 0.167],
      [0.041, 0.241, 0.166],
      [0.164, 0.193, 0.139],
    ],
    0x383238,
    cloth,
    26,
    9,
  );
  // Narrow overlapping tassets follow the thigh creases away from the belt.
  for (let k = -2; k <= 2; k++) {
    const face: Sheet = (u, v) => {
      const a = 0.44 * k + (u - 0.5) * 0.445;
      return vector(
        Math.sin(a) * (0.216 + 0.036 * v),
        0.096 -
          v * (0.143 + 0.066 * (1 - Math.abs(k) / 2)) +
          0.02 * (1 - Math.abs(2 * u - 1)) * v,
        -Math.cos(a) * (0.17 + 0.034 * v),
      );
    };
    s.sheet(face, 7, 7, k % 2 ? 0x39404a : 0x353943, blackened);
    s.seam(
      lineAt((t) => face(t, 0.98), 7),
      0.0031,
      0x686869,
      iron,
    );
  }
  belt(s, 0.108, 0.237, 0.171, 0.04, leather, hide);
  buckle(s, 0.015, 0.108, -0.178, 0.047, 0.029);
  for (const side of [-1, 1]) {
    const fn: Sheet = (u, v) => {
      const a = side * (0.8 + u * 1.7);
      const r = 0.221 + v * 0.056;
      return vector(
        Math.sin(a) * r,
        0.075 - 0.245 * v + 0.02 * Math.cos(a * 3),
        -Math.cos(a) * (0.161 + 0.057 * v),
      );
    };
    s.sheet(fn, 13, 7, 0x38434e, iron);
    s.seam(
      lineAt((t) => fn(t, 0.96)),
      0.005,
      paleSteel,
      steel,
    );
    s.box([side * 0.192, 0.092, 0.102], 0.059, 0.07, 0.057, 0x5a4237, hide);
    s.box([side * 0.192, 0.121, 0.15], 0.059, 0.02, 0.019, 0x674f3d, hide);
    s.stud(vector(side * 0.192, 0.113, 0.174), 0.01, ochre, brass);
  }
}

function torso(s: Surface) {
  const shell: Ring[] = [
    [-0.011, 0.191, 0.129],
    [0.085, 0.2, 0.144],
    [0.194, 0.228, 0.153],
    [0.324, 0.273, 0.176],
    [0.414, 0.295, 0.17],
    [0.494, 0.251, 0.143],
    [0.536, 0.158, 0.108],
  ];
  s.loft(shell, 0x303742, iron, 32, 15);
  // The ridged breastplate has a peaked sternum and deep arm cutouts.
  const breast: Sheet = (u, v) => {
    const a = (u - 0.5) * Math.PI * 1.19,
      spread = 0.239 + 0.052 * Math.sin(v * Math.PI * 0.8);
    return vector(
      Math.sin(a) * spread,
      0.211 +
        0.29 * v +
        0.037 * Math.abs(Math.sin(a)) * (1 - v) -
        0.035 * Math.abs(Math.sin(a)) ** 3 * v,
      -0.152 * Math.cos(a) -
        0.051 *
          (1 - Math.abs(u * 2 - 1)) *
          (0.58 + 0.42 * Math.sin(v * Math.PI)),
    );
  };
  s.sheet(breast, 29, 13, (u) => (u < 0.5 ? 0x2e3843 : 0x35414d), blackened);
  for (const sign of [-1, 1]) {
    const first = sign < 0 ? 0.15 : 0.85,
      last = sign < 0 ? 0.44 : 0.56;
    const crease = (t: number) =>
      breast(
        mix(first, last, t),
        0.88 - 0.47 * t + 0.043 * Math.sin(t * Math.PI),
      );
    s.seam(lineAt(crease, 15), 0.0038, 0x717678, iron);
    s.stud(breast(first, 0.76), 0.0083, 0x95938b, steel);
  }
  s.seam(
    lineAt((u) => breast(u, 0.012)),
    0.0062,
    0x889194,
    steel,
  );
  for (let i = 0; i < 3; i++) {
    const plate: Sheet = (u, v) => {
      const a = (u - 0.5) * 3.72,
        width = 0.205 + i * 0.013 + (1 - v) * 0.012;
      return vector(
        Math.sin(a) * width,
        0.011 + 0.074 * i + 0.086 * v + 0.033 * (1 - Math.cos(a)),
        -Math.cos(a) * (0.151 + 0.009 * i + 0.016 * (1 - v)) -
          0.008 * (1 - Math.abs(u * 2 - 1)),
      );
    };
    s.sheet(plate, 22, 4, i % 2 ? 0x36414b : 0x313942, blackened);
    s.seam(
      lineAt((u) => plate(u, 0)),
      0.0045,
      0x889596,
      steel,
    );
    for (const u of [0.14, 0.86]) s.stud(plate(u, 0.4), 0.008, ochre, brass);
  }
  // A worn diagonal baldric crosses the breast; both selvages follow the cuirass.
  const strap: Sheet = (u, v) => {
    const x = mix(-0.193, 0.158, v) + (u - 0.5) * 0.062;
    const y = mix(0.474, 0.027, v) + (0.5 - u) * 0.045;
    const w = 0.231 + 0.047 * Math.sin(v * Math.PI);
    const z = -0.198 * Math.sqrt(Math.max(0.17, 1 - (x / w) ** 2)) - 0.014;
    return vector(x, y, z);
  };
  s.sheet(strap, 4, 21, 0x694c38, hide);
  for (const u of [0.12, 0.85])
    s.seam(
      lineAt((v) => strap(u, v), 14),
      0.0024,
      0xa88660,
      hide,
    );
  const clasp = strap(0.5, 0.36);
  buckle(s, clasp.x, clasp.y, clasp.z - 0.004, 0.029, 0.019);
  // The cowl slouches across one clavicle; backs of the folds join the cape.
  for (let i = 0; i < 3; i++) {
    const scarf: Sheet = (u, v) => {
      const a = u * tau;
      const r = 0.142 + 0.049 * i + 0.031 * Math.sin(v * Math.PI);
      return vector(
        r * Math.sin(a),
        0.594 -
          i * 0.028 -
          v * 0.046 +
          0.018 * Math.sin(a * 2.1 + i * 0.35) -
          0.049 * Math.cos(a + 0.46),
        -Math.cos(a) * r * 0.78,
      );
    };
    s.sheet(scarf, 26, 4, i === 0 ? 0x36363f : 0x2c2b33, cloth);
  }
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

function upperArm(s: Surface, d: number) {
  for (let i = 0; i < 3; i++) {
    const fn: Sheet = (u, v) => {
      const a = (u - 0.5) * Math.PI * 1.91;
      const outer = Math.cos(a) * 0.5 + 0.5;
      const r = 0.107 + 0.016 * i + 0.028 * Math.sin(v * 1.64);
      const pointed = Math.pow(outer, 4);
      return vector(
        d * (0.018 + outer * 0.025 + Math.cos(a) * r),
        0.133 - i * 0.043 - 0.06 * v - 0.037 * outer - 0.024 * pointed * v,
        r * 1.03 * Math.sin(a),
      );
    };
    if (i === 0) {
      const cap: Sheet = (u, v) => {
        const rim = fn(u, 0);
        const bell = Math.sin(v * Math.PI * 0.5);
        return vector(
          mix(d * 0.035, rim.x, bell),
          mix(0.154, rim.y, 1 - Math.cos(v * Math.PI * 0.5)),
          rim.z * bell,
        );
      };
      s.sheet(cap, 27, 8, 0x36434e, blackened);
      for (const azimuth of [0.32, 0.67])
        s.seam(
          lineAt((v) => cap(azimuth, 0.09 + 0.88 * v), 12),
          0.0037,
          0x6f838f,
          iron,
        );
    }
    s.sheet(
      fn,
      27,
      6,
      i === 2 ? 0x374451 : 0x414d5a,
      i === 0 ? iron : blackened,
    );
    s.seam(
      lineAt((u) => fn(u, 0.99), 25),
      0.0045,
      0x939c9d,
      steel,
    );
    for (const u of [0.28, 0.72]) s.stud(fn(u, 0.71), 0.009, 0xac9878, brass);
    if (i === 0)
      for (const side of [-1, 1]) {
        const ridge = (t: number) =>
          fn(
            0.5 + side * (0.07 + 0.28 * t),
            0.77 - 0.55 * Math.sin(Math.PI * t),
          );
        s.seam(lineAt(ridge, 10), 0.0038, 0x839099, steel);
      }
  }
  beltArm(s, d * 0.059, -0.262, 0.076, 0.071, 0.015);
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

function thigh(s: Surface, d: number) {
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
  const guard: Sheet = (u, v) => {
    const a = (u - 0.5) * 2.48 + d * 0.45;
    const width = 0.127 - 0.026 * v;
    return vector(
      Math.sin(a) * width,
      -0.041 - 0.28 * v + 0.035 * v * Math.cos(a),
      -0.135 * Math.cos(a) * (1 - 0.17 * v),
    );
  };
  s.sheet(guard, 15, 8, 0x384754, iron);
  s.seam(
    lineAt((t) => guard(t, 1)),
    0.0049,
    0x798184,
    steel,
  );
  belt(s, -0.31, 0.097, 0.1, 0.012, 0x664c3c, hide);
  for (const u of [0.13, 0.86]) s.stud(guard(u, 0.17), 0.007, ochre, brass);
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

function greatsword(s: Surface) {
  s.loft(
    [
      [-0.32, 0.042, 0.039],
      [-0.29, 0.044, 0.041],
      [0.213, 0.042, 0.039],
      [0.30, 0.042, 0.039],
    ],
    0x59453a,
    hide,
    15,
    19,
  );
  for (let i = 0; i < 11; i++) {
    s.seam(
      lineAt((t) => {
        const a = t * tau;
        return vector(
          0.044 * Math.sin(a),
          -0.32 + 0.055 * (i + t),
          0.042 * Math.cos(a),
        );
      }, 12),
      0.005,
      0xa08b6b,
      hide,
    );
  }
  s.sheet((u,v) => vector(.042*v*Math.cos(u*tau), -.32, .039*v*Math.sin(u*tau)),
    15, 4, 0x49392f, hide);
  // A black forged slab with planar faces, two long ground bevels and a
  // displaced chisel point. All strips share their boundary vertices.
  const {heel, taperStart, tip, heelHalfWidth, taperHalfWidth, tipHalfWidth, tipOffset} = bladeShape;
  const tipFraction = (y: number) => clamp((y - taperStart) / (tip - taperStart));
  const halfWidth = (y: number) => {
    if (y < taperStart) return mix(heelHalfWidth, taperHalfWidth, (y - heel) / (taperStart - heel));
    return mix(taperHalfWidth, tipHalfWidth, tipFraction(y));
  };
  const sections = [-1, -0.77, -0.08, 0.8, 1],
    depths = [0.002, 0.034, 0.045, 0.033, 0.002];
  const forged = { m: 0.085, rough: 0.71 };
  for (const side of [-1, 1])
    for (let k = 0; k < 4; k++) {
      const blade: Sheet = (u, v) => {
        const y = mix(heel, tip, v);
        const taper = Math.max(.06, 1 - tipFraction(y));
        return vector(
          tipOffset * tipFraction(y) + mix(sections[k], sections[k + 1], u) * halfWidth(y),
          y,
          side * mix(depths[k], depths[k + 1], u) * taper,
        );
      };
      const edge = k === 0 || k === 3;
      const color: Pigment = (u, v) => {
        if (v < 0.092) return edge ? 0x707574 : 0x33393d;
        if (edge) return k === 0 ? 0x849296 : 0xc6c8bb;
        return k === 1 ? 0x343c43 : 0x292f35;
      };
      s.sheet(blade, edge ? 3 : 6, 44, color, edge ? silver : forged, 0.0015);
      if (!edge)
        for (const start of [0.11, 0.37, 0.69]) {
          const mark = lineAt((t) => {
            const point = blade(0.36 + 0.23 * t, start + 0.011 * t);
            point.z += side * 0.0018;
            return point;
          }, 3);
          s.seam(mark, 0.0015, 0x626969, iron);
        }
    }
  // Close the flat heel across the full blade width where the grip enters it.
  for (let k=0; k<sections.length-1; k++) {
    s.sheet((u,v) => vector(
      heelHalfWidth*mix(sections[k],sections[k+1],u),
      heel,
      (2*v-1)*mix(depths[k],depths[k+1],u),
    ), 6, 4, 0x42484a, forged);
  }
}

// The open socket jackets the old chisel point. Both versions use weapon
// coordinates so blood marks and the reflected kill flash run across the joint.
export function buildSwordPoint(): Splat[] {
  const s = new Surface();
  const { socket, taperStart, halfWidth, tip } = swordPoint;
  const sections = [-1, -.77, -.08, .8, 1], depths = [.003, .038, .049, .037, .003];
  const rows = [
    [socket, .177, 1.08, .009], [socket + .037, .178, 1.08, .009],
    [socket + .057, .173, 1, .009], [taperStart, halfWidth, .83, .011],
    [tip, bladeShape.tipHalfWidth, .043, bladeShape.tipOffset],
  ];
  for (const side of [-1, 1]) {
    for (let r = 1; r < rows.length; r++) {
      const a = rows[r-1], b = rows[r];
      for (let k = 0; k < sections.length-1; k++) {
        const bevel = k === 0 || k === 3;
        const facet: Sheet = (u,t) => vector(
          mix(a[3],b[3],t) + mix(a[1],b[1],t) * mix(sections[k],sections[k+1],u),
          mix(a[0],b[0],t),
          side * mix(depths[k],depths[k+1],u) * mix(a[2],b[2],t),
        );
        const color = r < 3 ? (bevel ? 0xa4a49d : 0x514e49) :
          bevel ? (k === 0 ? 0x879599 : 0xc6c8bb) : (k === 1 ? 0x41484c : 0x333a3e);
        s.sheet(facet, bevel ? 3 : 6, Math.max(2,Math.ceil((b[0]-a[0])*28)), color, bevel ? silver : blackened);
      }
    }
    // The dark hollow at the mouth slips over the old blade. Leave it open
    // between the lips so the socket reads as a fitting on the cloth.
    s.sheet((u,t) => vector(.009+(u*2-1)*.17,socket,side*mix(.028,.045,t)*(1-.6*Math.abs(2*u-1))),
      22, 3, 0x888681, iron);
    for (const x of [-.085,.09])
      s.stud(vector(x,socket+.092,side*.044),.013,0x979286,steel);
  }
  return s.items;
}

export function buildHeroPart(kind: HeroPart, side: number): Splat[] {
  const surface = new Surface();
  switch (kind) {
    case "hip":
      pelvis(surface);
      break;
    case "spine":
      torso(surface);
      break;
    case "hair":
      hair(surface);
      break;
    case "head":
      face(surface);
      break;
    case "arm":
      upperArm(surface, side);
      break;
    case "forearm":
      forearm(surface, side);
      break;
    case "thigh":
      thigh(surface, side);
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
  if (kind === "arm") return surface.items.concat(bodySurface("arm", side));
  if (kind === "forearm")
    return surface.items.concat(bodySurface("forearm", side), elbowWrap(side));
  if (kind === "head") return surface.items.concat(bodySurface("neck", 0));
  return surface.items;
}
