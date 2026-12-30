import * as T from "three";
import { enemyAtlas, type AtlasUniform } from "./enemyAtlases";
import bull from "./creatures/bull.json";
import crocodile from "./creatures/crocodile.json";
import goat from "./creatures/goat.json";
import wolf from "./creatures/wolf.json";
import hyena from "./creatures/hyena.json";
import monkey from "./creatures/monkey.json";
import vulture from "./creatures/vulture.json";
import jackal from "./creatures/jackal.json";
import { jackalSculpted } from "./jackalSculpt";
import { jackalCoatCoverage, jackalCoatFlow } from "./jackalCoat";
import { isFolk, jackalForm, vultureForm } from "./bestiary";
import { isJackalExtremity, jackalAnkle, jackalHock } from "./jackalAnatomy";
import type { EnemyPart } from "./enemySurface";
import type { Splat } from "./splats";

type V = [number, number, number];
const studies = [bull, crocodile, goat, wolf, hyena, monkey, jackal, vulture];
const names = ["bull", "crocodile", "goat", "wolf", "hyena", "monkey", "jackal", "vulture"] as const;
// Width of shoulder and hip sockets, chest height at shoulders and neck,
// forward offset of the neck. All measurements are in actor-space metres.
export const beastBind = [
  { shoulder: 0.58, pelvis: 0.22, chest: 0.76, neck: 0.93, nose: -0.21 },
  { shoulder: 0.45, pelvis: 0.19, chest: 0.68, neck: 0.86, nose: -0.14 },
  { shoulder: 0.36, pelvis: 0.12, chest: 0.86, neck: 1.04, nose: -0.11 },
  { shoulder: 0.46, pelvis: 0.135, chest: 0.85, neck: 1.04, nose: -0.19 },
  { shoulder: 0.43, pelvis: 0.145, chest: 0.74, neck: 0.91, nose: -0.21 },
  { shoulder: .27, pelvis: .14, chest: .61, neck: .77, nose: -.11 },
  { shoulder: .405, pelvis: .18, chest: .86, neck: 1.05, nose: -.12 },
  { shoulder: .29, pelvis: .14, chest: .54, neck: .66, nose: -.13 },
];

// The profile measures the closed bill from its tip towards the nape.
// These landmarks are shared by the projected skin, the hinge and the spray.
export const vultureHinge: V = [0,.102,-.106];
export const vultureLip: V = [0,.069,-.294];
export const vultureOrbit = {
  place:[.099,.221,-.180], normal:[.367,.024,-.93], radius:.047,
  lidHeight:.77, lidTilt:.152,
  front:[.176,.366,.065,.032], side:[.408,.370,.04,.032], mid:.5,
};

function vultureLayout(part: EnemyPart, side: number) {
  // The flight feathers, neck, jaw lining and digits have dedicated surfaces.
  const row = part==="head" || part==="jaw" ? 0 : part==="spine" ? 1 :
    part==="arm" || part==="forearm" ? 2 : part==="thigh" || part==="shin" ? 3 : -1;
  if (row < 0) return;
  const study=vulture[row], [width,height,depth]=study.size;
  let start=0, end=1;
  const local = new T.Matrix4().makeScale(-width,-height,depth);
  if(row===0) {
    local.setPosition(width*.5,.410,-.490);
    if(part==="jaw") local.setPosition(width*.5-vultureHinge[0],.410-vultureHinge[1],-.490-vultureHinge[2]);
  } else if(row===1) {
    local.setPosition(width*.5,.713,-depth*.5-.052);
    // Bring the neck under the leading edge of the ruff and tuck the waist
    // into the pelvis when the breast is pitched forward.
    local.elements[6]=.138;
  } else {
    const arm=row===2, upper=part==="arm" || part==="thigh";
    const joint=arm ? .524 : .517;
    start=upper ? 0 : joint;
    end=upper ? joint : 1;
    const top=upper ? (arm ? .095 : .08) : 0;
    const bottom=upper ? (arm ? -.38 : -.405) : -.43;
    const sx=-side*width, dy=(bottom-top)/(end-start);
    const [x0,z0]=study.centers[Math.round(32*(start+.035))];
    const [x1,z1]=study.centers[Math.round(32*(end-.024))];
    const dx=sx*(x0-x1)/(end-start), dz=depth*(z0-z1)/(end-start);
    local.set(sx,dx,0,-sx*x0-start*dx, 0,dy,0,top-start*dy,
      0,dz,depth,-depth*z0-start*dz, 0,0,0,1);
  }
  return {row,study,local,start,end,part,form:vultureForm};
}

export const jawSocket: V = [0,.012,-.028];

export function sculptLayout(
  form: number,
  part: EnemyPart,
  side: number,
  scale: V,
) {
  if (isFolk(form)) return;
  if (form === vultureForm) return vultureLayout(part, side);
  if (part === "neck" || part === "tail" || (form===jackalForm && (jackalSculpted(part) || isJackalExtremity(part)))) return;
  const bind = beastBind[form];
  const row =
    part === "head" || part === "jaw" || part === "ear"
      ? 0
      : part === "hip" || part === "spine"
        ? 1
        : part === "arm" || part === "forearm"
          ? 2
          : 3;
  const study = studies[form][row];
  const [width, height, depth] = study.size;
  const elbow = form === 2 ? 0.44 : 0.43,
    knee = form === jackalForm ? .39 : form === 1 ? .44 : .42,
    ankle = form === jackalForm ? .655 : .815;
  const trunk = 0.8;
  const spans: Record<string, [number, number]> = {
    head: [0, 1],
    jaw: [0, 1],
    ear: [0, 1],
    hip: [trunk, 1],
    spine: [0, trunk],
    arm: [0, elbow],
    forearm: [elbow, form===jackalForm ? .70 : 1],
    thigh: [0, knee],
    shin: [knee, ankle],
    pastern: [ankle, .88],
    foot: [form===jackalForm ? .88 : ankle, 1],
  };
  const [start, end] = spans[part];
  let yTop = 0,
    yBottom = 0;
  switch (part) {
    case "head":
    case "jaw":
    case "ear":
      yTop = height * (form === 2 ? 0.77 : 0.8);
      yBottom = yTop - height;
      break;
    case "spine":
      yTop = bind.neck + 0.055;
      yBottom = 0.035;
      break;
    case "hip":
      yTop = 0.155;
      yBottom = -0.21;
      break;
    case "arm":
      yTop = 0.1;
      yBottom = -(form === 1 ? 0.5 : 0.38) * scale[1];
      break;
    case "forearm":
      yBottom = -(form===jackalForm ? .43 : form === 1 ? 0.57 : 0.55) * scale[1];
      break;
    case "thigh":
      yTop = 0.08;
      yBottom = (form===jackalForm ? -.46 : -.55) * scale[1];
      break;
    case "shin":
      yBottom = (form===jackalForm ? jackalHock[1] : -.47) * scale[1];
      break;
    case "pastern":
      yBottom = jackalAnkle[1];
      break;
    case "foot":
      yBottom = form===jackalForm ? -.155 : -.218;
      break;
  }
  // Registration uses the centers of both photographed joints, so a crooked
  // forearm or hock can rotate at the rig pivot without exposing a gap.
  const landmark = (t: number) => study.centers[Math.round(32 * t)];
  const [ax, az] = row < 2 ? [0.5, 0.5] : landmark(start + 0.025);
  const [bx, bz] =
    row < 2 || part === "foot" || (part === "forearm" && form!==jackalForm)
      ? [ax, az]
      : landmark(end - 0.02);
  const sx = (row >= 2 && side < 0 ? 1 : -1) * width;
  const span = end - start;
  const dx =
    ((ax - bx) * sx + (part === "arm" ? side * 0.06 * scale[0] : 0)) / span;
  const endZ=part==="shin" ? (form===jackalForm ? jackalHock[2] : -.046)*scale[2] : part==="pastern" ? jackalAnkle[2] : part==="forearm" && form===jackalForm ? -.029*scale[2] : 0;
  const dz=((az-bz)*depth+endZ)/span;
  const dy = (yBottom - yTop) / span;
  let zoff = row === 0 ? -(form === 1 ? 0.36 : 0.14) : 0;
  if (part === "foot" && form!==jackalForm) zoff -= 0.055;
  const local = new T.Matrix4().set(
    sx,
    dx,
    0,
    -ax * sx - start * dx,
    0,
    dy,
    0,
    yTop - start * dy,
    0,
    dz,
    depth,
    zoff - az * depth - start * dz,
    0,
    0,
    0,
    1,
  );
  if (part === "jaw") {
    local.elements[13] -= jawSocket[1] * scale[1];
    local.elements[14] -= jawSocket[2] * scale[2];
  }
  return { row, study, local, start, end, part, form };
}
export type SculptLayout = NonNullable<ReturnType<typeof sculptLayout>> & { boss?: boolean };

export function bindSculpt(material: T.ShaderMaterial, layout: SculptLayout, atlas?: AtlasUniform) {
  if (material.defines.REBUILT_CREATURE) return;
  const { form, row, local } = layout;
  material.defines.REBUILT_CREATURE = 1;
  if(form===jackalForm && !layout.boss)material.defines.JACKAL_COAT=1;
  material.uniforms.creaturePlate = atlas ?? enemyAtlas(`./creatures/${names[form]}.webp`);
  material.uniforms.partToPlate = { value: local.clone().invert() };
  material.uniforms.plateRow = { value: row };
  material.uniforms.furLag = { value: new T.Vector3() };
  material.needsUpdate = true;
}

export function sculptSamples(layout: SculptLayout): Splat[] {
  const { local, study, start, end, form, row, part } = layout;
  const packed = atob(study.data);
  const normalMatrix = new T.Matrix3().getNormalMatrix(local);
  const p = new T.Vector3(),
    n = new T.Vector3(),
    u = new T.Vector3(),
    v = new T.Vector3();
  const q = new T.Quaternion(),
    basis = new T.Matrix4(),
    result: Splat[] = [];
  const steps = [0, 1, 2].map((i) =>
    new T.Vector3().setFromMatrixColumn(local, i).divideScalar(study.grid[i]),
  );
  const support = (dir: T.Vector3) =>
    Math.hypot(...steps.map((step) => step.dot(dir)));
  const skull=form===vultureForm && row===0;
  const cuff=form===jackalForm && (part==="forearm" || part==="pastern" || part==="shin");
  let seed = 1751 + form * 31 + row;
  const random = () =>
    (seed = (Math.imul(1664525, seed) + 1013904223) >>> 0) / 4294967296;
  for (let i = 0; i < packed.length; i += 6) {
    const x = packed.charCodeAt(i) / 255,
      y = packed.charCodeAt(i + 1) / 255,
      z = packed.charCodeAt(i + 2) / 255;
    if (y < start - 0.046 || y > end + 0.046) continue;
    if (form!==vultureForm && !layout.boss && row === 0) {
      // Separate only the lower muzzle ahead of the jaw hinge. The throat,
      // hanging beard and backward horns stay with the cranium.
      const hinge = form === 1 ? 0.55 : 0.44;
      const lower =
        y > [0.66, 0.66, 0.58, 0.66, 0.65, 0.65][form]+.16*z &&
        z < hinge &&
        Math.abs(x - 0.5) < (form === 1 ? 0.45 : 0.31);
      if (lower !== (part === "jaw")) continue;
    }
    p.set(x, y, z);
    if (y < start || y > end) {
      // Round the concealed ends into the joint. Flat open cuffs become
      // visible where the knee or elbow folds against the neighbouring part.
      const edge = y < start ? start : end,
        t = Math.min(1, Math.abs(y - edge) / 0.046);
      const center = study.centers[Math.round(edge * 32)];
      const radius = Math.sqrt(1 - t * t);
      p.x = center[0] + (x - center[0]) * radius;
      p.z = center[1] + (z - center[1]) * radius;
    }
    if(cuff){
      // Close the coat just past the pivot. A long end cap sticks through the
      // palm or ankle as soon as it bends away from the furred limb.
      const taper=1-.30*T.MathUtils.smoothstep(y,end-.075,end);
      const center=study.centers[Math.round(32*Math.min(y,end))];
      p.x=center[0]+(p.x-center[0])*taper;p.z=center[1]+(p.z-center[1])*taper;
      if(y>end)p.y=end+.20*(y-end);
    }
    p.applyMatrix4(local);
    n.set(
      packed.charCodeAt(i + 3) - 127.5,
      packed.charCodeAt(i + 4) - 127.5,
      packed.charCodeAt(i + 5) - 127.5,
    ).applyNormalMatrix(normalMatrix);
    const jackal = form === jackalForm && !layout.boss;
    const coat = jackal ? jackalCoatCoverage(part, y, z-study.centers[Math.round(y*32)][1], n) : 0;
    if (coat > 0) {
      jackalCoatFlow(v, part, p, n);
      u.crossVectors(v, n).normalize();
    } else {
      u.set(Math.abs(n.y) > 0.85 ? 1 : 0, Math.abs(n.y) > 0.85 ? 0 : 1, 0)
        .cross(n).normalize();
      v.crossVectors(n, u);
    }
    q.setFromRotationMatrix(basis.makeBasis(u, v, n));
    const a = support(u), b = support(v);
    // Overlap the thin socket edges in profile, where one
    // surface sample may cover both the brow and the orbital recess.
    const footprint=skull ? 1.18 : jackal ? 1.14 : 1.02;
    const thickness = Math.min(a,b)*(skull ? .26 : .22);
    result.push({
      p: p.toArray(),
      q: q.clone(),
      s: [a*footprint, b*footprint, thickness],
      c: 0xa89983,
      rough: .82-.65*coat,
    });
    if (jackal) {
      if (coat <= 0 || random() > .76*coat || y < start || y > end) continue;
      const mantle = row === 1 || part === "head";
      const length = (mantle ? .154 : .099) * (.47+.53*coat) * (.69+.59*random());
      const root = p.clone().addScaledVector(u,(random()-.5)*a)
        .addScaledVector(v,(random()-.5)*b).addScaledVector(n,thickness+.001);
      // Fine locks lie against the skin. A little lift clears the underlying
      // curvature and gives trailing tips a readable silhouette during motion.
      v.addScaledVector(u,(random()-.5)*.22).addScaledVector(n,.12+.13*random()).normalize();
      u.crossVectors(v,n).normalize();
      const facing = new T.Vector3().crossVectors(u,v);
      result.push({
        p: root.addScaledVector(v,length*.5).toArray(),
        q: new T.Quaternion().setFromRotationMatrix(basis.makeBasis(u,v,facing)),
        s: [(mantle ? .014 : .010)*(.67+.62*random()), length*.5, .0026],
        c: random()<.72 ? 0x202026 : 0x2b2a30,
        fiber:true,
      });
      continue;
    }
    if (layout.boss || form === vultureForm || form === 1 || (part !== "head" && part !== "spine")) continue;
    const mane =
      part === "spine" &&
      y < 0.72 &&
      z > 0.54 &&
      (form !== 4 || Math.abs(x - 0.5) < 0.25);
    const beard =
      part === "head" &&
      y > 0.59 &&
      z > 0.28 &&
      (form === 2
        ? Math.abs(x - 0.5) < 0.32
        : Math.abs(x - 0.5) > 0.2 || z > 0.55);
    if (!(mane || beard) || random() > .73) continue;
    const length =
      (form === 2 ? 0.245 : form === 3 ? 0.19 : form === 0 ? 0.15 : 0.115) *
      (0.65 + 0.7 * random());
    const axis = new T.Vector3(
      n.x * 0.54,
      -0.85 + n.y * 0.22,
      n.z * 0.47 + 0.28,
    );
    if (form === 4 && mane) axis.set(n.x * 0.25, 0.35, 0.92);
    axis.normalize();
    u.crossVectors(axis, n).normalize();
    v.crossVectors(u, axis).normalize();
    const root = p.clone().addScaledVector(n, -0.008);
    result.push({
      p: root.addScaledVector(axis, length * 0.5).toArray(),
      q: new T.Quaternion().setFromRotationMatrix(basis.makeBasis(u, axis, v)),
      s: [
        (0.01 + random() * 0.012) * (form === 2 ? .85 : 1),
        length * 0.5,
        0.007,
      ],
      fiber: true,
      c: [
        [0x46362d, 0x635343],
        [0, 0],
        [0x332c28, 0x51483c],
        [0x545558, 0x777674],
        [0x554230, 0x81613d],
        [0x76563f, 0xa99678],
      ][form][random() < 0.65 ? 0 : 1],
    });
  }
  return result;
}
