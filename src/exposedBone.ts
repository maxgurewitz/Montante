import * as T from "three";
import { splatGeometry, splatMesh, type Splat } from "./splats";

// Intersect the skeleton in the same bind space as the clipped skin. A
// grazing cut through the outside of a muscle can leave the shaft intact.
export function exposedBone(
  kind: string,
  tip: T.Vector3,
  bounds: T.Box3,
  plane: T.Plane,
  cap: T.BufferGeometry,
  retainedSide: number,
  take: (kind: Stump) => T.Mesh,
) {
  const vertebra =
    kind === "spine" || kind === "neck" || kind === "hip" || kind === "tail";
  if (!vertebra && !["arm", "forearm", "thigh", "shin"].includes(kind)) return;
  const size = bounds.getSize(new T.Vector3());
  const start = new T.Vector3(),
    end = tip.clone();
  if (kind === "spine" || kind === "hip") {
    start.z = end.z = bounds.min.z + size.z * 0.68;
    start.y = bounds.min.y;
    end.y = bounds.max.y;
  }
  const axis = end.clone().sub(start).normalize();
  const shaftRadius = Math.min(size.x, size.y, size.z) * (vertebra ? 0.17 : 0.145);
  const da = plane.distanceToPoint(start),
    db = plane.distanceToPoint(end);
  const t =
    Math.abs(db - da) > 1e-6 ? T.MathUtils.clamp(-da / (db - da), 0, 1) : 0.5;
  const anchor = start.clone().lerp(end, t);
  if (Math.abs(plane.distanceToPoint(anchor)) > shaftRadius) return;
  plane.projectPoint(anchor, anchor);
  const face = cap.getAttribute("position"),
    tri = new T.Triangle();
  let inside = false;
  for (let i = 0; i < face.count; i += 3) {
    tri.a.fromBufferAttribute(face, i);
    tri.b.fromBufferAttribute(face, i + 1);
    tri.c.fromBufferAttribute(face, i + 2);
    if (tri.containsPoint(anchor)) {
      inside = true;
      break;
    }
  }
  if (!inside) return;
  const radius = shaftRadius * 0.6;
  const outward = plane.normal.clone().multiplyScalar(-retainedSide);
  if (axis.dot(outward) < 0) axis.negate();
  // Even for a lengthwise split, the chipped edge stands proud of the flesh.
  axis.addScaledVector(outward, 0.35).normalize();
  const u = new T.Vector3(
    Math.abs(axis.x) < 0.8 ? 1 : 0,
    Math.abs(axis.x) < 0.8 ? 0 : 1,
    0,
  )
    .cross(axis)
    .normalize();
  const v = new T.Vector3().crossVectors(axis, u);
  const basis = new T.Matrix4().makeBasis(u, v, axis),
    q = new T.Quaternion().setFromRotationMatrix(basis);
  const mesh = take(vertebra ? retainedSide < 0 ? "exposed-vertebrae" : "exposed-vertebrae-end"
    : retainedSide < 0 ? "exposed-shaft" : "exposed-shaft-end");
  mesh.position.copy(anchor);
  mesh.quaternion.copy(q);
  mesh.scale.setScalar(radius / modelRadius);
  // No two stumps are stained alike.
  const grain: T.Vector3 = (mesh.material as T.ShaderMaterial).uniforms.boneGrain.value;
  grain.copy(anchor)
    .applyQuaternion(q.clone().invert()).multiplyScalar(-1 / radius);
  grain.z /= shownLength(retainedSide < 0);
  return mesh;
}

// A broken end is the same for every bone but for its size. The side that the
// blade came from keeps the longer one.
export const stumps = ["exposed-vertebrae", "exposed-vertebrae-end", "exposed-shaft", "exposed-shaft-end"] as const;
export type Stump = typeof stumps[number];
// About the size of a real one, since the brushwork depends on it.
const modelRadius = .025;
const shownLength = (long: boolean) => long ? 2.8 : 1.65;
const models = new Map<Stump, T.InstancedBufferGeometry>();
export function stump(kind: Stump) {
  const vertebra = kind.startsWith("exposed-vertebrae"), long = !kind.endsWith("-end"), length = shownLength(long);
  let model = models.get(kind);
  if (!model) models.set(kind, model = splatGeometry(fracture(vertebra, long, length)));
  const mesh = splatMesh(model), { defines, uniforms } = mesh.material;
  defines.BLOODIED_BONE = 1;
  // In this frame the cut is at z=0 and the fractured tip is near z=1.
  // Keeping it local lets the blood turn with the severed piece.
  uniforms.boneFromPart = { value: new T.Matrix4().makeScale(1 / modelRadius, 1 / modelRadius, 1 / (modelRadius * length)) };
  uniforms.boneGrain = { value: new T.Vector3() };
  mesh.name = kind;
  return mesh;
}
function fracture(vertebra: boolean, long: boolean, length: number) {
  const radius = modelRadius, anchor = new T.Vector3(), q = new T.Quaternion();
  const u = new T.Vector3(1, 0, 0), v = new T.Vector3(0, 1, 0), axis = new T.Vector3(0, 0, 1);
  const splats: Splat[] = [];
  const add = (
    x: number,
    y: number,
    z: number,
    rx: number,
    ry: number,
    rz: number,
    c: number,
  ) => {
    splats.push({
      p: anchor
        .clone()
        .addScaledVector(u, x * radius)
        .addScaledVector(v, y * radius)
        .addScaledVector(axis, z * radius)
        .toArray(),
      s: [rx * radius, ry * radius, rz * radius],
      q,
      c,
      rough: 0.64,
    });
  };
  if (vertebra) {
    for (let i = 0; i < (long ? 3 : 2); i++) {
      const z = i * 0.88;
      add(0, 0, z, 1.13, 1, 0.64, 0xb6a193);
      add(0, 0, z + 0.42, 0.87, 0.82, 0.23, 0x8b7168);
      for (const sign of [-1, 1])
        add(sign * 0.95, 0.12, z + 0.08, 0.7, 0.29, 0.31, 0xd5c3a7);
      add(0, 0.85, z + 0.12, 0.32, 0.8, 0.3, 0xc2ac94);
    }
  } else {
    // Continuous cortical wall around an irregular fracture, with an inner
    // wall descending into marrow. Tangential splats overlap around the rim.
    const sectors = 24;
    for (let j = 0; j < sectors; j++) {
      const angle = (2 * Math.PI * j) / sectors,
        cs = Math.cos(angle),
        sn = Math.sin(angle);
      const radial = u.clone().multiplyScalar(cs).addScaledVector(v, sn);
      const tangent = u.clone().multiplyScalar(-sn).addScaledVector(v, cs);
      const frame = new T.Quaternion().setFromRotationMatrix(
        new T.Matrix4().makeBasis(tangent, axis, radial),
      );
      const outer = 0.92 + 0.06 * Math.cos(3 * angle);
      const rim =
        length + 0.42 * Math.sin(2 * angle + 0.4) + 0.21 * Math.cos(5 * angle);
      const patch = (
        r: number,
        z: number,
        w: number,
        h: number,
        d: number,
        c: number,
      ) => {
        splats.push({
          p: anchor
            .clone()
            .addScaledVector(radial, r * radius)
            .addScaledVector(axis, z * radius)
            .toArray(),
          s: [w * radius, h * radius, d * radius],
          q: frame,
          c,
          rough: 0.68,
        });
      };
      for (let k = 0; k < 9; k++) {
        const t = k / 8;
        patch(
          outer * (1 - 0.12 * Math.sin(Math.PI * t)),
          -0.42 + (rim + 0.42) * t,
          0.19,
          (rim + 0.42) * 0.13,
          0.07,
          t < 0.25 ? 0xa48172 : j % 5 === 2 ? 0xc9bba4 : 0xd8c6a9,
        );
      }
      patch(outer - 0.11, rim, 0.19, 0.15, 0.17, 0xe1cdb1);
      patch(outer - 0.23, rim - 0.2, 0.18, 0.32, 0.07, 0xa78774);
    }
    add(0, 0, length - 0.32, 0.84, 0.84, 0.23, 0x805548);
    for (let i = 0; i < 15; i++) {
      const a = i * 2.39996,
        r = 0.67 * Math.sqrt(i / 15);
      add(
        r * Math.cos(a),
        r * Math.sin(a),
        length - 0.12,
        0.095,
        0.072,
        0.042,
        i % 3 ? 0xaa8070 : 0x664337,
      );
    }
  }
  return splats;
}
