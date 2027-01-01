import * as THREE from "three";
import { bestiary, bullForm, isFolk, jackalForm, vultureForm } from "./bestiary";
import { humanWrist, isJackalExtremity, sculptJackalExtremity, type JackalExtremity } from "./jackalAnatomy";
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
  const bull = form === bullForm;
  // The others are modelled at their full size.
  if (!bull && form !== jackalForm) return [1,1,1];
  switch (part) {
    case "head": case "jaw": return bull ? [1.23,1.08,1.34] : [1,1,1];
    case "spine": return bull ? [1.48,1.38,1.25] : [1,1,1];
    case "hip": return bull ? [.9,1,.78] : [1,1,1];
    case "arm": return bull ? [1,1.39,.82] : [.90,1.64,.92];
    case "forearm": return bull ? [1.14,1.46,.79] : [.90,1.64,.92];
    case "thigh": return bull ? [.88,1.3,.85] : [.90,1.48,.94];
    case "shin": return bull ? [.74,1.32,.73] : [.90,1.48,.94];
    case "foot": return bull ? [.8,1,1.28] : [1,1,1];
    case "tail": return bull ? [1,1,.69] : [.87,.87,.78];
    default: return [1,1,1];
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
  // Sample the authored skin of a tail to keep the coat rooted to it. Long
  // locks lie over a dense, shorter coat; their axes carry the groom
  // direction into the strand shader and remain intact on a severed piece.
  groomTail(form: number) {
    const roots = this.splats.filter(({ q, s }) => q && s[2] <= 0.24 * Math.min(s[0], s[1])), jackal = form === jackalForm;
    let seed = 200521 + form * 7919;
    const random = () => {
      seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
      return seed / 4294967296;
    };
    const n = new THREE.Vector3(),
      flow = new THREE.Vector3(),
      cross = new THREE.Vector3(),
      out = new THREE.Vector3(),
      base = new THREE.Vector3(),
      matrix = new THREE.Matrix4();
    const colors = jackal ? [0x23232a,0x303039,0x434349,0x666568] : [0x201a19,0x3e302c,0x60504a,0x837065];
    for (let i = 0; i < 95; i++) {
      const root = roots[Math.floor(random() * roots.length)];
      base.fromArray(root.p);
      const u = (random() - 0.5) * 1.35,
        v = (random() - 0.5) * 1.35;
      base.add(
        out.set(root.s[0] * u, root.s[1] * v, 0).applyQuaternion(root.q!),
      );
      n.set(0, 0, 1).applyQuaternion(root.q!);
      // Loft rings can run from either end; choose the outward side.
      if (n.x * base.x + n.z * base.z < 0) n.negate();
      base.addScaledVector(n, 0.008 + random() * 0.012);
      flow.set(
        0.26 * Math.sign(base.x) + 0.21 * (random() - 0.5),
        -1,
        0.19 + 0.23 * random(),
      );
      if (jackal) flow.set(.08*(random()-.5),-.18,1);
      flow
        .addScaledVector(n, -flow.dot(n))
        .addScaledVector(n, 0.3 + 0.32 * random())
        .normalize();
      cross.crossVectors(flow, n);
      if (cross.lengthSq() < 0.001) continue;
      cross.normalize();
      out.crossVectors(cross, flow).normalize();
      const long = 0.57 * 0.068 * (0.65 + random());
      const width = 0.009 * (0.62 + 0.72 * random());
      const shade = random();
      this.splats.push({
        p: base.addScaledVector(flow, long * 0.33).toArray(),
        s: [width, long * 0.68, 0.006],
        q: new THREE.Quaternion().setFromRotationMatrix(
          matrix.makeBasis(cross, flow, out),
        ),
        c: colors[shade < 0.16 ? 0 : shade < 0.56 ? 1 : shade < 0.91 ? 2 : 3],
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
  const scale = new THREE.Vector3(...beastDimensions(part, form));
  if (form === vultureForm) return sculptVulture(new Sculpt(scale), part, side, layout);
  if (form === bullForm && minotaurSculpted(part)) return sculptMinotaur(new Sculpt(new THREE.Vector3(1,1,1)), part, side, scale);
  if (layout) return form === jackalForm && part === "forearm" ? humanWrist(sculptSamples(layout)) : sculptSamples(layout);
  const p = new Sculpt(scale);
  if (part === "tail") return sculptTail(p, form, index);
  if (jackalSculpted(part)) return sculptJackal(p, part, side);
  if (isJackalExtremity(part)) sculptJackalExtremity(p, part, side);
  return p.splats;
}
// One link of the Minotaur's tail, which ends in a tuft, or of the jackal's brush.
function sculptTail(p: Sculpt, form: number, index: number) {
  const count = bestiary[form].tailSegments, bull = form === bullForm, tuft = bull && index === count - 1;
  // The brush broadens through the middle, then tapers to a dark point.
  const width = (u: number) => bull ? Math.max(.005, .045 * (1 - u) ** .76)
    : .009+.10*(1-u)+.101*Math.sin(Math.PI*u)**1.15;
  const w = width(index / count), end = width((index + 1) / count);
  p.loft(
    [
      [0, 0.005, -0.018, w, w],
      [0, -0.006, 0.04, w * (tuft ? 1.8 : 1), w],
      [0, -0.021, 0.177, tuft ? 0.06 : (w + end) * 0.5, tuft ? 0.055 : (w + end) * 0.5],
      [0, -0.042, 0.333, end, end],
    ],
    !bull ? (index>=count-2 ? 0x29282d : 0x454149) : tuft ? 0x28292f : 0x302b30,
    10,
    7,
  );
  if (bull) for (const sample of p.splats) sample.skin = "undercoat";
  if (!bull || tuft) p.groomTail(form);
  return p.splats;
}
