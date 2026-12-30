import * as THREE from "three";
import { bestiary, isFolk, jackalForm, monkeyForm, vultureForm } from "./bestiary";
import { isJackalExtremity, sculptJackalExtremity, type JackalExtremity } from "./jackalAnatomy";
import { jackalSculpted, sculptJackal } from "./jackalSculpt";
import { sculptSamples, sculptLayout, type SculptLayout } from "./creatureSculpt";
import { sculptFolk } from "./beastfolk";
import { sculptVulture } from "./turkeyVulture";
import { minotaurSculpted, sculptMinotaur } from "./minotaur";
import type { Splat } from "./splats";

type V = [number, number, number];
export type TubeRing = [number, number, number, number, number];
type Shade = (angle: number, t: number) => THREE.ColorRepresentation;
export type EnemyPart =
  | "hip"
  | "spine"
  | "head"
  | "ear"
  | "neck"
  | "belly"
  | "jaw"
  | "arm"
  | "forearm"
  | JackalExtremity
  | "thigh"
  | "shin"
  | "pastern"
  | "tail";
const axisX = new THREE.Vector3(1, 0, 0);
const tau = 2 * Math.PI;

// Scale each bone in its own rest space. Geometry, sockets and ragdoll
// endpoints use the same dimensions, without scaling a child hierarchy.
export function beastDimensions(part: EnemyPart, form: number): V {
  // Those are modelled at their full size.
  if (form === vultureForm || isFolk(form)) return [1,1,1];
  const brute = form === 0,
    goat = form === 2;
  if (form === jackalForm) {
    switch (part) {
      case "arm": case "forearm": return [.90,1.64,.92];
      case "thigh": case "shin": return [.90,1.48,.94];
      case "tail": return [.87,.87,.78];
      default: return [1,1,1];
    }
  }
  if (form === monkeyForm) {
    switch (part) {
      case "arm": case "forearm": return [.74,1.39,.72];
      case "thigh": case "shin": return [.77,1,.8];
      case "tail": return [.59,.65,.81];
      default: return [1,1,1];
    }
  }
  if (form === 3 || form === 4) {
    const wolf = form === 3;
    switch (part) {
      case "head":
      case "jaw":
        return wolf ? [1.02, 1.04, 1.49] : [1.28, 1.03, 1.12];
      case "spine":
        return wolf ? [1.05, 1.66, 0.97] : [1.12, 1.34, 0.93];
      case "hip":
        return wolf ? [0.69, 1, 0.76] : [0.71, 0.9, 0.7];
      case "arm":
      case "forearm":
        return wolf ? [0.85, 1.91, 0.79] : [0.94, 1.53, 0.84];
      case "thigh":
      case "shin":
        return wolf ? [0.79, 1.46, 0.78] : [0.78, 1.13, 0.78];
      case "foot":
        return [0.86, 1, 1.13];
      case "tail":
        return wolf ? [0.8, 0.84, 0.7] : [0.76, 0.76, 0.73];
      default:
        return [1, 1, 1];
    }
  }
  switch (part) {
    case "tail":
      return brute ? [1, 1, 0.69] : goat ? [0.87, 0.87, 0.52] : [1, 1, 1];
    case "head":
    case "jaw":
      return brute
        ? [1.23, 1.08, 1.34]
        : goat
          ? [0.86, 1.13, 1.22]
          : [1.22, 0.9, 1.72];
    case "spine":
      return [
        brute ? 1.48 : goat ? 0.85 : 1.14,
        goat ? 1.57 : 1.38,
        brute ? 1.25 : goat ? 0.85 : 0.95,
      ];
    case "hip":
      return [brute ? 0.9 : 0.74, 1, 0.78];
    case "arm":
      return [brute ? 1 : 0.72, goat ? 1.69 : 1.39, 0.82];
    case "forearm":
      return [brute ? 1.14 : 0.72, goat ? 1.68 : 1.46, 0.79];
    case "thigh":
      return [brute ? 0.88 : 0.72, goat ? 1.48 : 1.3, 0.85];
    case "shin":
      return [0.74, goat ? 1.45 : 1.32, 0.73];
    case "foot":
      return [0.8, 1, 1.28];
    default:
      return [1, 1, 1];
  }
}
export class Sculpt {
  constructor(private scale: THREE.Vector3) {}
  readonly splats: Splat[] = [];
  // Blend the skin into the parent across a joint. The derivative carries
  // each splat's tangent frame through the bend along with its centre.
  bindJoint(freeY:number, fixedY:number) {
    const axis=new THREE.Vector3(), span=fixedY-freeY;
    for(const p of this.splats){
      if(!p.q || p.skin || p.fiber) continue;
      const t=THREE.MathUtils.clamp((p.p[1]-freeY)/span,0,1);
      if(t<=0)continue;
      p.parentWeight=t*t*(3-2*t);
      const slope=6*t*(1-t)/span;
      p.parentSlope=[slope*axis.set(1,0,0).applyQuaternion(p.q).y,
        slope*axis.set(0,1,0).applyQuaternion(p.q).y];
    }
  }
  // The costal arch, sockets and pinnae need folds and hollows within one
  // continuous surface. Sample both tangents on the displaced skin itself.
  shell(around:number,along:number,shape:(a:number,t:number)=>V,
    color:(a:number,t:number,p:V)=>THREE.Color) {
    const half=Math.PI/around, dt=.5/along, frame=new THREE.Matrix4();
    const point=(a:number,t:number)=>new THREE.Vector3(...shape(a,THREE.MathUtils.clamp(t,0,1)));
    for(let j=0;j<along;j++)for(let i=0;i<around;i++){
      const a=(i+.31*(j%2))*2*half,t=(j+.5)/along;
      const u=point(a+half,t).sub(point(a-half,t)),v=point(a,t+dt).sub(point(a,t-dt));
      const w=u.length(),h=v.length();
      const n=new THREE.Vector3().crossVectors(v,u).normalize();
      u.normalize();v.crossVectors(n,u);
      const p=shape(a,t);
      this.splats.push({p,q:new THREE.Quaternion().setFromRotationMatrix(frame.makeBasis(u,v,n)),
        s:[w*.92,h*.93,.0012+.092*Math.min(w,h)],c:color(a,t,p)});
    }
  }
  // Sections contain the center and two cross-sectional radii. Their swept surface
  // carries thin oriented Gaussian footprints; the normals follow the anatomy.
  loft(
    rings: TubeRing[],
    tint: THREE.ColorRepresentation | Shade,
    around = 12,
    along = rings.length * 2,
  ) {
    const centerline = new THREE.CatmullRomCurve3(
      rings.map((r) => new THREE.Vector3(r[0], r[1], r[2])),
      false,
      "catmullrom",
      0.35,
    );
    const contour = new THREE.CatmullRomCurve3(
      rings.map((r) => new THREE.Vector3(r[3], r[4], 0)),
      false,
      "catmullrom",
      0.26,
    );
    // Transport the section basis along the curve. Switching guide axes
    // mid-horn rotates the ring abruptly and stretches a surfel across it.
    const steps = along * 2;
    const frames: THREE.Vector3[] = [];
    const turn = new THREE.Quaternion();
    let previous = centerline.getTangent(0).normalize();
    const guide =
      Math.abs(previous.x) > 0.8 ? new THREE.Vector3(0, 1, 0) : axisX;
    let widthAxis = guide
      .clone()
      .addScaledVector(previous, -guide.dot(previous))
      .normalize();
    for (let i = 0; i <= steps; i++) {
      const tangent = centerline.getTangent(i / steps).normalize();
      widthAxis = widthAxis
        .clone()
        .applyQuaternion(turn.setFromUnitVectors(previous, tangent));
      frames.push(widthAxis);
      previous = tangent;
    }
    const sample = (t: number, a: number) => {
      t = THREE.MathUtils.clamp(t, 0, 1);
      const center = centerline.getPoint(t),
        tangent = centerline.getTangent(t).normalize();
      const u = frames[Math.round(t * steps)];
      const w = new THREE.Vector3().crossVectors(tangent, u);
      const r = contour.getPoint(t);
      return center
        .addScaledVector(u, Math.cos(a) * Math.max(0.002, r.x))
        .addScaledVector(w, Math.sin(a) * Math.max(0.002, r.y))
        .multiply(this.scale);
    };
    for (let j = 0; j <= along; j++) {
      const t = j / along;
      // Back the thin skin with recessed solid sections. Oblique fur, teeth
      // and surface samples may cover less than a pixel at the gameplay zoom.
      if (around >= 10 && j > 0 && j < along && j % 2 === 1) {
        const center = centerline.getPoint(t).multiply(this.scale);
        const u = sample(t, 0).sub(center);
        const v = sample(t, Math.PI / 2).sub(center);
        const width = u.length(),
          depth = v.length();
        const axis = centerline.getTangent(t).multiply(this.scale).normalize();
        u.addScaledVector(axis, -u.dot(axis)).normalize();
        v.crossVectors(axis, u).normalize();
        const step = centerline
          .getPoint(Math.min(1, t + 1 / along))
          .sub(centerline.getPoint(Math.max(0, t - 1 / along)))
          .multiply(this.scale)
          .length();
        this.splats.push({
          p: center.toArray(),
          s: [width * 0.88, depth * 0.88, Math.max(0.004, step * 0.87)],
          q: new THREE.Quaternion().setFromRotationMatrix(
            new THREE.Matrix4().makeBasis(u, v, axis),
          ),
          c: typeof tint === "function" ? tint(0, t) : tint,
        });
      }
      for (let i = 0; i < around; i++) {
        const a = ((i + (j % 2) * 0.32) * tau) / around;
        const p = sample(t, a);
        const across = sample(t, a + (0.5 * tau) / around).sub(
          sample(t, a - (0.5 * tau) / around),
        );
        const down = sample(Math.min(1, t + 0.5 / along), a).sub(
          sample(Math.max(0, t - 0.5 / along), a),
        );
        const span = across.length(),
          step = down.length() * (j === 0 || j === along ? 2 : 1);
        across.normalize();
        down.addScaledVector(across, -across.dot(down)).normalize();
        const normal = new THREE.Vector3()
          .crossVectors(across, down)
          .normalize();
        const q = new THREE.Quaternion().setFromRotationMatrix(
          new THREE.Matrix4().makeBasis(across, down, normal),
        );
        this.splats.push({
          p: p.toArray(),
          s: [
            Math.max(0.003, span * 0.92),
            Math.max(0.003, step * 0.99),
            Math.max(0.002, Math.min(span, step) * 0.16),
          ],
          q,
          c: typeof tint === "function" ? tint(a, t) : tint,
        });
      }
    }
  }
  // Sample the authored skin to keep the coat rooted to moving anatomy.
  // Long locks lie over a dense, shorter coat; their axes carry the groom
  // direction into the strand shader and remain intact on a severed piece.
  groom(part: EnemyPart, form: number) {
    const skin = this.splats.slice(),
      head = part === "head",
      wolf = form === 3,
      hyena = form === 4;
    let seed = 196613 + form * 7919 + part.length * 977;
    const random = () => {
      seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
      return seed / 4294967296;
    };
    const furred = (s: Splat) => {
      if (!s.q || s.s[2] > 0.24 * Math.min(s.s[0], s.s[1])) return false;
      const [x, y, z] = s.p;
      if (!head) return true;
      // Leave the nose leather, orbital skin, ears' rims and horn sheaths bare.
      return (
        !!s.skin &&
        z > -0.135 * this.scale.z &&
        y < 0.32 * this.scale.y &&
        Math.abs(x) < 0.28 * this.scale.x
      );
    };
    const roots = skin.filter(furred);
    for (const root of roots) if (!root.skin) root.skin = "undercoat";
    if (!roots.length) return;
    const n = new THREE.Vector3(),
      flow = new THREE.Vector3(),
      cross = new THREE.Vector3(),
      out = new THREE.Vector3(),
      base = new THREE.Vector3(),
      matrix = new THREE.Matrix4();
    const colors = form === jackalForm ? [0x23232a,0x303039,0x434349,0x666568] : form === monkeyForm ? [0x4f4131,0x6a5944,0x87735a,0xa18c70] : wolf
      ? [0x22272a, 0x424548, 0x676666, 0x817c70]
      : hyena
        ? [0x372a24, 0x66503a, 0x98784e, 0xb59a70]
        : form === 2
          ? [0x362e28, 0x57493b, 0x847766, 0xa0957f]
          : [0x201a19, 0x3e302c, 0x60504a, 0x837065];
    const mane = part === "spine" || head;
    const count = head
      ? 345
      : part === "spine"
        ? 500
        : part === "forearm"
          ? 120
          : 95;
    for (let i = 0; i < count; i++) {
      const root = roots[Math.floor(random() * roots.length)];
      base.fromArray(root.p);
      const u = (random() - 0.5) * 1.35,
        v = (random() - 0.5) * 1.35;
      base.add(
        out.set(root.s[0] * u, root.s[1] * v, 0).applyQuaternion(root.q!),
      );
      n.set(0, 0, 1).applyQuaternion(root.q!);
      // Loft rings can run from either end; choose the outward side.
      if (n.x * base.x + n.z * (base.z + (head ? 0.03 : 0)) < 0) n.negate();
      base.addScaledVector(n, 0.008 + random() * 0.012);
      const sweep = head ? 0.85 : mane ? 0.46 : 0.19;
      flow.set(
        0.26 * Math.sign(base.x) + 0.21 * (random() - 0.5),
        -1,
        sweep + 0.23 * random(),
      );
      if ((form === monkeyForm || form === jackalForm) && part === "tail") flow.set(.08*(random()-.5),-.18,1);
      flow
        .addScaledVector(n, -flow.dot(n))
        .addScaledVector(n, 0.3 + 0.32 * random())
        .normalize();
      cross.crossVectors(flow, n);
      if (cross.lengthSq() < 0.001) continue;
      cross.normalize();
      out.crossVectors(cross, flow).normalize();
      const long =
        0.57 *
        (mane ? 0.12 : 0.068) *
        (wolf ? 1.45 : hyena ? 0.94 : form === monkeyForm ? .55 : 1) *
        (0.65 + random());
      const width = (mane ? 0.013 : 0.009) * (0.62 + 0.72 * random());
      const band =
        Math.sin(21 * base.x + Math.sin(base.y * 11)) *
        Math.cos(15 * base.y + base.z * 10);
      const shade = random() + (hyena && band > 0.18 ? -0.42 : 0);
      const color =
        colors[shade < 0.16 ? 0 : shade < 0.56 ? 1 : shade < 0.91 ? 2 : 3];
      this.splats.push({
        p: base.addScaledVector(flow, long * 0.33).toArray(),
        s: [width, long * 0.68, 0.006],
        q: new THREE.Quaternion().setFromRotationMatrix(
          matrix.makeBasis(cross, flow, out),
        ),
        c: color,
        fiber: true,
      });
    }
  }
}

export function buildEnemyPart(
  part: EnemyPart,
  form: number,
  index = 0,
  side = 1,
  layout: SculptLayout | undefined = sculptLayout(form,part,side,beastDimensions(part,form)),
): Splat[] {
  if (isFolk(form)) return sculptFolk(part, form, index, side);
  if(form===0 && minotaurSculpted(part))
    return sculptMinotaur(new Sculpt(new THREE.Vector3(1,1,1)),part,side,new THREE.Vector3(...beastDimensions(part,form)));
  if (layout && form !== vultureForm) return sculptSamples(layout);
  const scale = new THREE.Vector3(...beastDimensions(part, form));
  if (form === vultureForm) return sculptVulture(new Sculpt(scale), part, side, layout);
  const p = new Sculpt(scale),
    reptile = form === 1,
    goat = form === 2;
  const wolf = form === 3,
    hyena = form === 4;
  if(form===jackalForm && jackalSculpted(part))return sculptJackal(p,part,side);
  if(form===jackalForm && isJackalExtremity(part)){
    sculptJackalExtremity(p,part,side);
    return p.splats;
  }
  const flesh = form === jackalForm ? 0x403a36 : form === monkeyForm ? 0x725b43 : wolf
      ? 0x323843
      : hyena
        ? 0x926e43
        : reptile
          ? 0x354c4a
          : goat
            ? 0x563637
            : 0x302b30,
    light = wolf
      ? 0xa2a8ab
      : hyena
        ? 0xb99765
        : reptile
          ? 0x939879
          : goat
            ? 0xb48572
            : 0x84695a;
  const fur = 0x28292f;
  const muscle = (a: number, t: number) => {
    if (
      hyena &&
      Math.cos(8 * a + Math.sin(t * 15)) * Math.cos(t * 22 + Math.sin(5 * a)) >
        0.42
    )
      return 0x392e2c;
    const ridge = Math.cos(a * (reptile ? 11 : 7) + 2.1 * Math.sin(t * 4 + a));
    const grain = reptile
      ? Math.cos(t * 45 + 2.8 * Math.sin(a * 9))
      : Math.cos(3 * a + t * 9);
    return new THREE.Color(flesh).lerp(
      new THREE.Color(light),
      0.11 + 0.13 * Math.max(0, ridge) + 0.075 * Math.max(0, grain),
    );
  };
  if (part === "neck") {
    p.loft(
      [
        [0, -0.08, 0.035, 0.16, 0.14],
        [0, 0.07, 0.018, 0.146, 0.145],
        [0, 0.23, -0.03, 0.116, 0.13],
        [0, 0.34, -0.12, 0.125, 0.115],
      ],
      (angle, t) =>
        Math.sin(angle) > 0.13
          ? Math.cos(t * 34) > 0.54
            ? 0x80765e
            : 0xb9a480
          : muscle(angle, t),
      16,
      20,
    );
    for (let i = 0; i < 3; i++) {
      const y = 0.05 + i * 0.09,
        z = 0.14 - i * 0.034;
      p.loft(
        [
          [0, y, z, 0.05, 0.04],
          [0, y + 0.035, z + 0.048, 0.039, 0.03],
          [0, y + 0.071, z + 0.082, 0.004, 0.004],
        ],
        0x535d51,
        7,
        4,
      );
    }
  } else if (part === "tail") {
    const count = bestiary[form].tailSegments,
      t = index / count;
    const width = (u: number) =>
      Math.max(
        0.005,
        (form === 0
          ? 0.045
          : goat
            ? 0.092
            : hyena
              ? 0.093
              : reptile
                ? 0.215
                : 0.13) *
          (1 - u) ** 0.76,
      );
    // A jackal's brush broadens through the middle, then tapers to a dark point.
    const profile=form===jackalForm
      ? (u:number)=>.009+.10*(1-u)+.101*Math.sin(Math.PI*u)**1.15
      : width;
    const w = profile(t),
      end = profile((index + 1) / count);
    const tuft = form === 0 && index === count - 1;
    p.loft(
      [
        [0, 0.005, -0.018, w, w],
        [0, -0.006, 0.04, w * (tuft ? 1.8 : 1), w],
        [
          0,
          -0.021,
          0.177,
          tuft ? 0.06 : (w + end) * 0.5,
          tuft ? 0.055 : (w + end) * 0.5,
        ],
        [0, -0.042, 0.333, end, end],
      ],
      reptile ? muscle : form===jackalForm ? (index>=count-2 ? 0x29282d : 0x454149) : tuft ? fur : flesh,
      10,
      7,
    );
    if (reptile) {
      for (const side of [-1, 1])
        p.loft(
          [
            [side * w * 0.5, w * 0.6, 0.06, w * 0.23, w * 0.27],
            [side * w * 0.54, w * 1.22, 0.12, w * 0.16, w * 0.18],
            [side * w * 0.55, w * 1.38, 0.17, 0.002, 0.003],
          ],
          0x596354,
          6,
          3,
        );
    }
  }
  if (part === "tail" && (wolf || hyena)) {
    const width = (wolf ? 0.15 : 0.105)*(1-index/(wolf ? 5 : 3));
    for (let i = 0; i < 7; i++) {
      const a = (i * tau) / 7,
        x = width * Math.cos(a),
        y = width * Math.sin(a);
      p.loft(
        [
          [x * 0.5, y * 0.5, 0.015, 0.069, 0.066],
          [x, y, 0.15, 0.072, 0.067],
          [x * 1.08, y * 1.08, 0.29, 0.045, 0.041],
          [x * 0.91, y * 0.92, 0.4, 0.003, 0.004],
        ],
        index >= 2 ? fur : wolf ? 0x686e75 : 0x785d44,
        6,
        5,
      );
    }
  }
  if (part === "tail" && !reptile) {
    if (form !== 0 || index === bestiary[form].tailSegments - 1)
      p.groom(part, form);
    for (const sample of p.splats) {
      if (form === monkeyForm || form === jackalForm) delete sample.skin;
      else if (!sample.fiber && !sample.skin) sample.skin = "undercoat";
    }
  }
  if (reptile)
    for (const sample of p.splats)
      if (!sample.skin && sample.q) sample.skin = "scales";
  return p.splats;
}
