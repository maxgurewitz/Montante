import * as T from "three";
import fit from "./bodyFit.json";
import gloveFit from "./gloveFit.json";
import { elbowBind, gloveBindYaw, gorgetLip, humanFit as human } from "./humanFit";
import type { HeroPart } from "./heroSurface";
import type { Splat } from "./splats";

type Section = keyof typeof fit.profiles;
const bytes = (s: string) => Uint8Array.from(atob(s), (c) => c.charCodeAt(0));
const profile = new Map<Section, Uint8Array>();
for (const k of Object.keys(fit.profiles) as Section[])
  profile.set(k, bytes(fit.profiles[k].r));

// Interpolate two angular samples in each of two measured body sections.
function radius(kind: Section, y: number, a: number) {
  const { lo, hi } = fit.profiles[kind],
    values = profile.get(kind)!;
  const t = T.MathUtils.clamp((y - lo) / (hi - lo), 0, 1) * 19,
    j = Math.min(18, Math.floor(t));
  const u = ((a / (2 * Math.PI) + 1) % 1) * 32,
    k = Math.floor(u),
    next = (k + 1) % 32;
  const at = (row: number) =>
    T.MathUtils.lerp(values[row * 32 + k], values[row * 32 + next], u - k);
  return T.MathUtils.lerp(at(j), at(j + 1), t - j) * 0.001;
}

type Template = [number, number, number][];
// Pattern blocks before fitting, stored as height, lateral radius, sagittal radius.
// A radius ratio preserves a seam, rolled edge, or raised fitting on the outer shell.
const pattern: Record<Section, Template> = {
  hip: [
    [-0.145, 0.163, 0.128],
    [-0.064, 0.229, 0.167],
    [0.04, 0.241, 0.166],
    [0.164, 0.193, 0.139],
  ],
  spine: [
    [-0.01, 0.191, 0.129],
    [0.085, 0.2, 0.144],
    [0.19, 0.228, 0.153],
    [0.324, 0.273, 0.176],
    [0.414, 0.295, 0.17],
    [0.494, 0.251, 0.143],
  ],
  arm: [
    [-0.3, 0.069, 0.07],
    [-0.21, 0.096, 0.095],
    [-0.13, 0.112, 0.113],
    [-0.025, 0.134, 0.135],
  ],
  forearm: [
    [-0.24, 0.055, 0.053],
    [-0.18, 0.069, 0.067],
    [-0.11, 0.09, 0.077],
    [-0.037, 0.094, 0.089],
    [0.03, 0.068, 0.072],
  ],
  thigh: [
    [-0.47, 0.074, 0.07],
    [-0.42, 0.08, 0.079],
    [-0.32, 0.093, 0.094],
    [-0.223, 0.109, 0.113],
    [-0.12, 0.128, 0.132],
    [-0.035, 0.124, 0.131],
    [0.036, 0.096, 0.106],
  ],
  shin: [
    [-0.408, 0.062, 0.064],
    [-0.344, 0.06, 0.059],
    [-0.24, 0.074, 0.075],
    [-0.123, 0.092, 0.095],
    [-0.052, 0.082, 0.08],
    [0.03, 0.074, 0.071],
  ],
};
// A rigid garment follows the enclosing cross section, bridging the small
// concavities of the back and groin rather than reproducing them as spikes.
const sections = new Map<Section, number[][]>();
for (const [kind, values] of profile) {
  const rows: number[][] = [];
  for (let j = 0; j < 20; j++) {
    let xmin = 1,
      xmax = -1,
      zmin = 1,
      zmax = -1;
    for (let k = 0; k < 32; k++) {
      const a = (k * 2 * Math.PI) / 32,
        r = values[32 * j + k] * 0.001;
      const x = Math.sin(a) * r,
        z = -Math.cos(a) * r;
      xmin = Math.min(xmin, x);
      xmax = Math.max(xmax, x);
      zmin = Math.min(zmin, z);
      zmax = Math.max(zmax, z);
    }
    rows.push([
      (xmax - xmin) / 2,
      (zmax - zmin) / 2,
      (xmax + xmin) / 2,
      (zmax + zmin) / 2,
    ]);
  }
  sections.set(kind, rows);
}
function envelope(key: Section, y: number) {
  const { lo, hi } = fit.profiles[key],
    rows = sections.get(key)!;
  const v = T.MathUtils.clamp((y - lo) / (hi - lo), 0, 1) * 19,
    i = Math.min(18, Math.floor(v));
  return rows[i].map((w, k) => T.MathUtils.lerp(w, rows[i + 1][k], v - i));
}
function patternAt(key: Section, y: number) {
  const p = pattern[key];
  let i = 0;
  while (i < p.length - 2 && y > p[i + 1][0]) i++;
  const v = T.MathUtils.clamp((y - p[i][0]) / (p[i + 1][0] - p[i][0]), 0, 1);
  return [
    T.MathUtils.lerp(p[i][1], p[i + 1][1], v),
    T.MathUtils.lerp(p[i][2], p[i + 1][2], v),
  ];
}

// Skin, cuffs and armbands share the same cross-section and muscle relief.
function shapeArm(part: "arm" | "forearm", side: number, p: T.Vector3) {
  const upper = part === "arm";
  const t = -p.y / (upper ? human.upperArm : human.forearm);
  if ((!upper && t <= 0) || t >= 1) return p;
  const [, , cx, cz] = envelope(part, p.y);
  if (upper) {
    // Round the rear of the deltoid where the armhole turns down.
    const back = T.MathUtils.smoothstep(p.z,-.018,.048);
    p.y -= (.012+.017*back)*T.MathUtils.smoothstep(p.y,-.004,.063);
  }
  const x = p.x * side - cx, z = p.z - cz;
  const radius = Math.hypot(x,z);
  if (radius < .001) return p;
  const outward = x/radius, front = -z/radius;
  const belly = (center: number, spread: number) => Math.exp(-((t-center)**2)/(spread*spread));
  const lobe = (direction: number) => Math.max(0,direction)**2;
  const displacement = upper
    ? .017*belly(.53,.26)*lobe(front)                  // biceps
      + .017*belly(.45,.31)*lobe(-front)               // triceps
      + .012*belly(.65,.21)*lobe(outward)              // brachialis
      + .008*belly(.23,.18)*lobe(outward)
      + .004*belly(.47,.34)
    : .015*belly(.31,.23)*lobe(outward*.89+front*.45) // brachioradialis
      + .013*belly(.35,.27)*lobe(front*.80-outward*.60)
      + .008*belly(.42,.29)*lobe(-front)
      + .003*belly(.36,.30);
  const taper = T.MathUtils.smoothstep(t,0,.13)*(1-T.MathUtils.smoothstep(t,.78,.98));
  // Take in the deltoid through the upper arm, blending back into the elbow.
  const trim = upper
    ? .085*T.MathUtils.smoothstep(t,-.34,-.07)*(1-T.MathUtils.smoothstep(t,.78,.98))
    : .055*taper;
  const offset = displacement*taper - radius*trim;
  p.x += side*outward*offset;
  p.z -= front*offset;
  return p;
}

function fitPoint(kind: HeroPart, side: number, p: T.Vector3) {
  const fitted = fitGarmentPoint(kind, side, p);
  return kind === "arm" || kind === "forearm" ? shapeArm(kind, side, fitted) : fitted;
}

export function fittedCapePoint(p: T.Vector3) {
  const width = T.MathUtils.lerp(.71,.8,T.MathUtils.clamp(-p.y,0,1));
  return p.set(p.x * width, p.y * .96, p.z * .83);
}

const throatZ=gorgetLip.z-(human.chinZ-human.spineZ);
const throatY=gorgetLip.y-(human.chinY-human.spineY);
const lipSlope=gorgetLip.rise/gorgetLip.depth;

function fitThroat(p:T.Vector3) {
  const z=p.z-throatZ;
  const height=p.y-throatY-lipSlope*z;
  const tuck=1-T.MathUtils.smoothstep(height,-.006,.024);
  if(tuck===0)return p;
  // Leave room for the thickness of the lip and the individual skin splats.
  const radius=Math.hypot(p.x/(gorgetLip.width-.010),z/(gorgetLip.depth-.009));
  if(radius>1){
    const scale=T.MathUtils.lerp(1,1/radius,tuck);
    p.x*=scale;
    p.z=throatZ+z*scale;
  }
  return p;
}

function fitGarmentPoint(kind: HeroPart, side: number, p: T.Vector3) {
  const { x, y, z } = p;
  if (kind === "head" || kind === "hair") {
    const aboveSkull = Math.max(0, y - 0.273);
    p.set(
      x * 0.745,
      (Math.min(y, 0.273) * (human.skullY - human.chinY)) / 0.273 +
        aboveSkull * 0.39,
      z * 0.8,
    );
    return kind === "head" ? fitThroat(p) : p;
  }
  if (kind === "cape") return fittedCapePoint(p);
  if (kind === "foot")
    return p.set(
      (x * (fit.foot.halfWidth + 0.004)) / 0.093,
      y * (y < 0 ? (-fit.foot.floor - 0.008) / 0.074 : 1),
      z < 0
        ? (z * (-fit.foot.toe + 0.006)) / 0.173
        : (z * (fit.foot.heel + 0.007)) / 0.14,
    );
  if (kind === "weapon") return p;
  if (kind === "arm" && y > -0.15) {
    // The shoulder shell follows the *outer* deltoid. On its medial side it
    // meets the gorget instead of growing to enclose the adjoining rib cage.
    const lateral = radius("arm", -0.034, Math.PI * 0.5);
    const sagittal = radius("arm", -0.034, 0) + radius("arm", -0.034, Math.PI);
    return p.set(
      (x * (lateral + 0.017)) / 0.155,
      y * (y > 0 ? 0.48 : 0.74),
      (z * (sagittal * 0.5 + 0.012)) / 0.139,
    );
  }
  if (kind === "forearm" && y < -0.218) {
    const t = (-y - 0.218) / (0.255 - 0.218);
    return p.set(
      x * 0.71,
      -human.forearm - t * (human.gripBelowElbow - human.forearm),
      (z + 0.028) * 0.71 + human.gripForward,
    );
  }
  const newY =
    kind === "hip"
      ? (y * (human.spineY - human.pelvisY)) / 0.12
      : kind === "spine"
        ? (y * (human.shoulderY - human.spineY)) / 0.44
        : kind === "arm"
          ? (y * human.upperArm) / 0.3
          : kind === "forearm"
            ? (y * human.forearm) / 0.218
            : kind === "thigh"
              ? (y * human.thigh) / 0.45
              : (y * human.shin) / 0.398;
  const dx = kind === "arm" ? x - side * 0.059 : x;
  const sampleY = kind === "hip" ? Math.max(-0.034, newY) : newY;
  const [measuredWidth, depth, centerX, centerZ] = envelope(kind, sampleY);
  const [w, h] = patternAt(kind, kind === "hip" ? Math.max(-0.045, y) : y);
  let width = measuredWidth;
  if (kind === "spine")
    width = Math.min(
      width,
      T.MathUtils.lerp(0.185, 0.144, T.MathUtils.smoothstep(newY, 0.35, 0.47)),
    );
  const ease =
    kind === "spine"
      ? 0.011
      : kind === "hip"
        ? 0.008
        : kind === "shin"
          ? 0.007
          : 0.005;
  const lateral = T.MathUtils.clamp((width + ease) / w, 0.39, 1.16);
  const sagittal = T.MathUtils.clamp((depth + ease) / h, 0.39, 1.16);
  p.set(
    dx * lateral + centerX * (side < 0 ? -1 : 1),
    newY,
    z * sagittal + centerZ,
  );
  if (kind === "spine") {
    // Continuous collar transition gives every surfel a finite tangent frame.
    const scarf = T.MathUtils.smoothstep(y, 0.456, 0.518);
    p.x = T.MathUtils.lerp(p.x, x * 0.73, scarf);
    p.z = T.MathUtils.lerp(p.z, z * 0.74 - 0.012, scarf);
  }
  return p;
}

// Sample the same eased trouser pattern as the visible cloth. Its fitted
// center runs inward from the hip socket and forward over the quadriceps.
export function trouserSurface(side: number, height: number, angle: number, clearance: number) {
  const y = T.MathUtils.clamp(height, -.47 * human.thigh / .45, .036 * human.thigh / .45);
  const patternY = y * .45 / human.thigh;
  const [width, depth] = patternAt("thigh", patternY);
  const sin = Math.sin(angle), cos = Math.cos(angle);
  const p = fitGarmentPoint("thigh", side, new T.Vector3(
    side * width * Math.sign(sin) * Math.abs(sin)**.9, patternY,
    -depth * Math.sign(cos) * Math.abs(cos)**.9,
  ));
  p.x += side * clearance * sin;
  p.y = height;
  p.z -= clearance * cos;
  return p;
}

// Transform each Gaussian covariance with the local derivative of the garment
// fit. Its mapped tangent frame stays attached to the new plate surface.
export function fitClothing(kind: HeroPart, side: number, items: Splat[]) {
  if (kind === "weapon") return;
  const q = new T.Quaternion(),
    basis = new T.Matrix4(),
    center = new T.Vector3();
  const axes = [new T.Vector3(), new T.Vector3(), new T.Vector3()];
  const at = new T.Vector3();
  for (const g of items) {
    center.fromArray(g.p);
    q.copy(g.q ?? new T.Quaternion());
    const mapped = fitPoint(kind, side, center.clone());
    for (let k = 0; k < 3; k++) {
      axes[k].set(0, 0, 0).setComponent(k, 1).applyQuaternion(q);
      at.copy(center).addScaledVector(axes[k], 0.0002);
      axes[k]
        .copy(fitPoint(kind, side, at))
        .sub(mapped)
        .multiplyScalar(5000);
      g.s[k] *= T.MathUtils.clamp(axes[k].length(), 0.22, 1.8);
    }
    axes[0].normalize();
    axes[1].addScaledVector(axes[0], -axes[1].dot(axes[0])).normalize();
    axes[2].crossVectors(axes[0], axes[1]).normalize();
    g.q = new T.Quaternion().setFromRotationMatrix(
      basis.makeBasis(axes[0], axes[1], axes[2]),
    );
    g.p = mapped.toArray();
    if(kind==="head"){
      // Pin the throat in the gorget. The attachment fades out below the
      // jawline, higher at the nape than at the tip of the chin.
      const pitch=.40;
      const h=mapped.y-throatY-pitch*(mapped.z-throatZ);
      const lo=-.006, hi=.054;
      if(h<hi){
        g.parentWeight=1-T.MathUtils.smoothstep(h,lo,hi);
        const t=T.MathUtils.clamp((h-lo)/(hi-lo),0,1), slope=-6*t*(1-t)/(hi-lo);
        g.parentSlope=[slope*(axes[0].y-pitch*axes[0].z),slope*(axes[1].y-pitch*axes[1].z)];
      }
    }
  }
}

export function bodySurface(
  part: keyof typeof fit.meshes,
  side: number,
): Splat[] {
  const elbowPlane = new T.Vector3(0,1,0).applyQuaternion(new T.Quaternion(...elbowBind(side)).invert());
  const data = fit.meshes[part],
    xyz = new Int16Array(bytes(data.p).buffer),
    faces = new Uint16Array(bytes(data.f).buffer);
  const points: T.Vector3[] = [],
    normals: T.Vector3[] = [];
  for (let i = 0; i < xyz.length; i += 3) {
    points.push(
      new T.Vector3(
        xyz[i] * (side < 0 ? -1 : 1),
        xyz[i + 1],
        xyz[i + 2],
      ).divideScalar(32767),
    );
    shapeArm(part, side, points[points.length-1]);
    normals.push(new T.Vector3());
  }
  for (let i = 0; i < faces.length; i += 3) {
    const a = points[faces[i]],
      b = points[faces[i + 1]],
      c = points[faces[i + 2]];
    const normal = b
      .clone()
      .sub(a)
      .cross(c.clone().sub(a))
      .multiplyScalar(side < 0 ? -1 : 1);
    for (let k = 0; k < 3; k++) normals[faces[i + k]].add(normal);
  }
  normals.forEach((n) => n.normalize());
  const result: Splat[] = [];
  const dark = new T.Color(0x684d37),
    pale = new T.Color(0x9d7957),
    basis = new T.Matrix4();
  // Triangular barycentric sampling preserves the original shoulder, upper
  // arm, antecubital crease and wrist topology, including self-occluding areas.
  for (let i = 0; i < faces.length; i += 3) {
    const [ia, ib, ic] = [faces[i], faces[i + 1], faces[i + 2]];
    const a = points[ia],
      ab = points[ib].clone().sub(a),
      ac = points[ic].clone().sub(a);
    const n = Math.max(
      1,
      Math.ceil(
        Math.max(ab.length(), ac.length(), points[ib].distanceTo(points[ic])) /
          0.012,
      ),
    );
    const patch = Math.max(0.002, Math.sqrt(ab.clone().cross(ac).length()) / n);
    const sample = (u: number, v: number) => {
      const pos = a.clone().addScaledVector(ab, u).addScaledVector(ac, v);
      // Cut both halves at one plane in the humerus bind frame. The small
      // overlap remains coincident as the elbow skin bends through the joint.
      if (part === "arm" && pos.y < -human.upperArm + .035) return;
      if (part === "forearm" && (pos.dot(elbowPlane) > .038 || pos.y < -.259)) return;
      const normal = normals[ia]
        .clone()
        .multiplyScalar(1 - u - v)
        .addScaledVector(normals[ib], u)
        .addScaledVector(normals[ic], v)
        .normalize();
      const tan = ab
        .clone()
        .addScaledVector(normal, -ab.dot(normal))
        .normalize();
      const binormal = normal.clone().cross(tan);
      // Tint tracks anatomy gently; the renderer supplies illumination.
      const t =
        part === "arm" ? -pos.y / human.upperArm : -pos.y / human.forearm;
      const hollow =
        Math.exp(-((t - 0.77) ** 2) / 0.018) * (0.5 + 0.5 * Math.abs(normal.x));
      const color = dark
        .clone()
        .lerp(
          pale,
          T.MathUtils.clamp(
            0.53 - 0.11 * normal.y - 0.13 * normal.z - 0.12 * hollow,
            0,
            1,
          ),
        );
      const skew = Math.abs(ac.dot(tan)) / n;
      result.push({
        p: pos.toArray(),
        s: [
          Math.max(0.003, (ab.length() * 0.79) / n + skew * 0.34),
          Math.max(0.003, patch * 0.87),
          0.00075,
        ],
        q: new T.Quaternion().setFromRotationMatrix(
          basis.makeBasis(tan, binormal, normal),
        ),
        c: color.getHex(),
        rough: 0.83,
      });
    };
    for (let row = 0; row < n; row++)
      for (let col = 0; col < n - row; col++) {
        sample((col + 1 / 3) / n, (row + 1 / 3) / n);
        if (row + col < n - 1) sample((col + 2 / 3) / n, (row + 2 / 3) / n);
      }
  }
  return result;
}

export function gloveCuffPoint(side:number, angle:number, y:number, ease:number, hand=1) {
  const r=radius("forearm",y,angle)+ease;
  const sin=Math.sin(angle), cos=-Math.cos(angle);
  const p=shapeArm("forearm",side,new T.Vector3(side*sin*r,y,cos*r));
  const ringU=(((angle+side*gloveBindYaw(side))/(2*Math.PI))%1+1)%1*32, i=Math.floor(ringU);
  const ring=gloveFit.cuff.map(row=>T.MathUtils.lerp(row[i],row[(i+1)%32],ringU-i)*.0001);
  const wrist=T.MathUtils.lerp(ring[0],ring[1],T.MathUtils.smoothstep(-y,.276,.284))*hand+ease;
  const blend=T.MathUtils.smoothstep(-y,.253,.283);
  p.x=T.MathUtils.lerp(p.x,side*sin*wrist,blend);
  p.z=T.MathUtils.lerp(p.z,cos*wrist+human.gripForward,blend);
  return p;
}

// The leather follows one continuous, posed hand surface. Each finger has its
// own knuckles, web and fingertip, including the thumb crossing over the grip.
export function gloveSurface(side: number, gale: boolean,
    dye = gale ? { leather: 0x36464a, wear: 0x809397, seam: 0x879895 } : { leather: 0x49362c, wear: 0x8a6950, seam: 0x75563f }, size = 1): Splat[] {
  const xyz = new Int16Array(bytes(gloveFit.p).buffer);
  const faces = new Uint16Array(bytes(gloveFit.f).buffer);
  const welts = bytes(gloveFit.welt), ambient=bytes(gloveFit.ambient);
  const points: T.Vector3[] = [], normals: T.Vector3[] = [];
  for (let i=0;i<xyz.length;i+=3) {
    points.push(new T.Vector3(side*xyz[i],xyz[i+1],xyz[i+2]).divideScalar(32767));
    normals.push(new T.Vector3());
  }
  const ab=new T.Vector3(), ac=new T.Vector3(), n=new T.Vector3();
  for(let i=0;i<faces.length;i+=3){
    const [a,b,c]=[faces[i],faces[i+1],faces[i+2]];
    n.crossVectors(ab.subVectors(points[b],points[a]),ac.subVectors(points[c],points[a])).multiplyScalar(side);
    normals[a].add(n); normals[b].add(n); normals[c].add(n);
  }
  for(let i=0;i<points.length;i++){
    normals[i].normalize();
    const lining=(gale?.0034:.001)+welts[i]/255*.0011;
    points[i].addScaledVector(normals[i],lining);
    points[i].y-=human.gripBelowElbow;
    points[i].z+=human.gripForward;
  }
  const result:Splat[]=[];
  const leather=new T.Color(dye.leather);
  const wear=new T.Color(dye.wear);
  const tangent=new T.Vector3(), bitangent=new T.Vector3(), pos=new T.Vector3();
  const color=new T.Color(), basis=new T.Matrix4();
  const dnAB=new T.Vector3(), dnAC=new T.Vector3(), across=new T.Vector3(), down=new T.Vector3();
  for(let i=0;i<faces.length;i+=3){
    const [a,b,c]=[faces[i],faces[i+1],faces[i+2]];
    ab.subVectors(points[b],points[a]); ac.subVectors(points[c],points[a]);
    dnAB.subVectors(normals[b],normals[a]); dnAC.subVectors(normals[c],normals[a]);
    const resolution=Math.max(1,Math.ceil(Math.max(ab.length(),ac.length(),points[b].distanceTo(points[c]))/.008));
    // One surfel at each subtriangle centroid, with anisotropic radii in its
    // tangent plane. Fine fingertip triangles keep their original silhouette.
    const sample=(u:number,v:number)=>{
      n.copy(normals[a]).multiplyScalar(1-u-v).addScaledVector(normals[b],u).addScaledVector(normals[c],v).normalize();
      tangent.copy(ab).addScaledVector(n,-ab.dot(n)).normalize();
      bitangent.crossVectors(n,tangent);
      pos.copy(points[a]).addScaledVector(ab,u).addScaledVector(ac,v);
      const welt=((1-u-v)*welts[a]+u*welts[b]+v*welts[c])/255;
      const exposure=((1-u-v)*ambient[a]+u*ambient[b]+v*ambient[c])/255;
      const scuff=.15+.23*Math.max(0,n.z)*exposure+.49*welt;
      // Transport the vertex normals along each tangent footprint, so the
      // leathers shade continuously around the phalanges at close range.
      across.copy(dnAB).divideScalar(Math.max(.0001,ab.dot(tangent)));
      const height=ac.dot(bitangent);
      down.copy(dnAC).addScaledVector(across,-ac.dot(tangent))
        .divideScalar(Math.sign(height || 1)*Math.max(.0001,Math.abs(height)));
      const bend=(k:number)=>T.MathUtils.clamp(k,-220,220);
      result.push({p:pos.toArray(),
        s:[Math.max(.001,(ab.length()*.91+Math.abs(ac.dot(tangent))*.32)/resolution),
           Math.max(.001,Math.abs(ac.dot(bitangent))*.95/resolution),.00031],
        q:new T.Quaternion().setFromRotationMatrix(basis.makeBasis(tangent,bitangent,n)),
        c:color.copy(leather).lerp(wear,scuff).multiplyScalar(exposure).getHex(),rough:.77-.18*welt,
        plate:{bend:[bend(across.dot(tangent)),bend(.5*(across.dot(bitangent)+down.dot(tangent))),bend(down.dot(bitangent))],
          edge:[1,1,0]}});
    };
    for(let row=0;row<resolution;row++)for(let col=0;row+col<resolution;col++){
      sample((col+1/3)/resolution,(row+1/3)/resolution);
      if(row+col<resolution-1)sample((col+2/3)/resolution,(row+2/3)/resolution);
    }
  }
  // Bound finger sidewalls are sewn before turning the glove right-side out.
  // Place the fine welts directly on the baked skin, following every joint.
  for(const path of gloveFit.seams){
    const seam=path.map(([x,y,z])=>new T.Vector3(side*x,y,z).multiplyScalar(.0001));
    for(let i=1;i<seam.length;i++){
      const a=seam[i-1], b=seam[i], delta=ab.subVectors(b,a), length=delta.length();
      if(length<.0001)continue;
      const center=pos.copy(a).lerp(b,.5);
      // The seam follows the outside of the curved hand rather than sinking
      // underneath the thickness of the leather lining.
      n.set(0,center.y,center.z).normalize();
      center.addScaledVector(n,gale?.0039:.0015);
      center.y-=human.gripBelowElbow; center.z+=human.gripForward;
      result.push({p:center.toArray(),s:[.00095,length*.61,.00095],
        q:new T.Quaternion().setFromUnitVectors(new T.Vector3(0,1,0),delta.normalize()),
        c:dye.seam,rough:.83});
    }
  }
  const bind=new T.Quaternion().setFromAxisAngle(new T.Vector3(0,1,0),gloveBindYaw(side));
  const grip=new T.Vector3(0,-human.gripBelowElbow,human.gripForward);
  for(const sample of result){
    sample.p=pos.fromArray(sample.p).sub(grip).applyQuaternion(bind).multiplyScalar(size).add(grip).toArray();
    if(size!==1){
      sample.s=[sample.s[0]*size,sample.s[1]*size,sample.s[2]];
      if(sample.plate)sample.plate={...sample.plate,bend:sample.plate.bend.map(k=>k/size) as [number,number,number]};
    }
    sample.q!.premultiply(bind);
  }
  return result;
}
