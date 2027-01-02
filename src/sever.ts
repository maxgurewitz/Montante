import * as T from "three";
import { skinCells } from "./skinCells";

// The two triangles are one finite patch swept by the live blade this tick.
export interface Blow {
  point: T.Vector3;
  plane: T.Plane;
  sweep: T.Triangle[];
  travel: T.Vector3;
  speed: number;
  edgeFraction: number;
  edgeSide: number;
  // It broke something, and opened nothing.
  blunt?: boolean;
  // It went deep, and took nothing off.
  whole?: boolean;
}

export function bladeBlow(
  a: T.Triangle,
  b: T.Triangle,
  point: T.Vector3,
  dt: number,
): Blow {
  const edge = b.b.clone().sub(b.c);
  const edgeFraction = T.MathUtils.clamp(
    point.clone().sub(b.c).dot(edge) / Math.max(0.001, edge.lengthSq()),
    0,
    1,
  );
  edge.normalize();
  // Interpolate the heel and tip velocities at the actual point on the edge.
  const heelStep = b.c.clone().sub(a.a),
    tipStep = b.b.clone().sub(a.b);
  const travel = heelStep.lerp(tipStep, edgeFraction);
  const speed = travel.length() / Math.max(dt, 0.001);
  travel.normalize();
  const normal = new T.Vector3().crossVectors(edge, travel).normalize();
  return {
    point,
    plane: new T.Plane().setFromNormalAndCoplanarPoint(normal, point),
    sweep: [],
    travel,
    speed,
    edgeFraction,
    edgeSide: 0,
  };
}

// Is a point less than `reach` from this triangle? Most points are far from it,
// or right above it, and need no search for the closest point on its edges.
export function nearPatch(patch: T.Triangle, reach: number) {
  const { a } = patch, ab = patch.b.clone().sub(a), ac = patch.c.clone().sub(a), normal = ab.clone().cross(ac).normalize();
  const bb = ab.dot(ab), bc = ab.dot(ac), cc = ac.dot(ac), area = bb * cc - bc * bc, flat = area > 1e-10 * bb * cc;
  const bounds = new T.Box3().setFromPoints([a, patch.b, patch.c]).expandByScalar(reach), rel = new T.Vector3(), closest = new T.Vector3();
  return (p: T.Vector3) => {
    if (!bounds.containsPoint(p)) return false;
    if (flat) {
      rel.subVectors(p, a);
      const height = Math.abs(rel.dot(normal));
      if (height >= reach) return false;
      const b = rel.dot(ab), c = rel.dot(ac), u = cc * b - bc * c, v = bb * c - bc * b;
      if (u >= 0 && v >= 0 && u + v <= area) return true;
    }
    return patch.closestPointToPoint(p, closest).distanceToSquared(p) < reach * reach;
  };
}

// How far a box reaches from its middle, in one direction.
function across(box: T.Box3, { x, y, z }: T.Vector3, size: T.Vector3) {
  box.getSize(size);
  return .5 * (Math.abs(x) * size.x + Math.abs(y) * size.y + Math.abs(z) * size.z);
}

// The held geometry remains shared. Only a cut part needs two materials
// and a wound face. Both halves use the identical bone-local section.
type Outline = Omit<T.BufferAttribute, "count"> & { count: number };
const rimSlots = 24, rimDepth = .055;
// How many corners the face of a cut can have. `blank` hands over a geometry
// with that much room, once it is certain that the part is cut through.
export const capCorners = 3 * rimSlots;
export function section(mesh: T.Mesh, blow: Blow, finalContact: boolean, blank: () => T.BufferGeometry) {
  if (blow.blunt || blow.whole) return;
  const plane = blow.plane
    .clone()
    .applyMatrix4(mesh.matrixWorld.clone().invert());
  const bounds = mesh.geometry.boundingBox!;
  if (!finalContact && !plane.intersectsBox(bounds)) return;
  if (!finalContact) {
    // A plane extends through the whole animal. Only parts within reach of
    // one of the swept triangles can contribute enough rim points to split.
    const worldBounds = bounds.clone().applyMatrix4(mesh.matrixWorld).expandByScalar(.14);
    const patchBounds = new T.Box3();
    if (!blow.sweep.some(t => patchBounds.setFromPoints([t.a,t.b,t.c]).intersectsBox(worldBounds))) return;
  }
  const centers = mesh.geometry.getAttribute("center");
  const p = new T.Vector3(),
    world = new T.Vector3();
  const rim: T.Vector3[] = [], places: number[] = [],
    means = [new T.Vector3(), new T.Vector3()],
    center = new T.Vector3();
  const counts = [0, 0];
  const cells = skinCells(mesh.geometry);
  const near = finalContact ? [] : blow.sweep.map(patch => nearPatch(patch, .14));
  if (finalContact) {
    // On a grazing finisher the first contact may be tangent to the skin.
    // Keep the blade angle and put the cut just inside the struck surface.
    let low = Infinity, high = -Infinity;
    const measure = (i: number) => {
      const d = p.fromBufferAttribute(centers, i).dot(plane.normal);
      low = Math.min(low, d);
      high = Math.max(high, d);
    };
    if (cells) for (const { bounds, indices } of cells) {
      // Most cells lie between the ends that are known by now.
      const middle = bounds.getCenter(p).dot(plane.normal), reach = across(bounds, plane.normal, world);
      if (middle - reach < low || middle + reach > high) indices.forEach(measure);
    }
    else for (let i = 0; i < centers.count; i++) measure(i);
    const inset = (high - low) * .12;
    plane.constant = -T.MathUtils.clamp(-plane.constant, low + inset, high - inset);
  }
  let reached = 0, rimmed = 0;
  // One sample may stand for several.
  const visit = (i: number, many = 1) => {
    p.fromBufferAttribute(centers, i);
    const d = plane.distanceToPoint(p),
      side = d < 0 ? 0 : 1;
    means[side].addScaledVector(p, many);
    counts[side] += many;
    if (Math.abs(d) > rimDepth) return;
    if (!finalContact) {
      world.copy(p).applyMatrix4(mesh.matrixWorld);
      if (near.some(reaches => reaches(world)))
        reached += many;
    }
    const point = plane.projectPoint(p, new T.Vector3());
    rim.push(point);
    places.push(i);
    rimmed += many;
    center.addScaledVector(point, many);
  };
  if (cells) {
    // Most of a part lies well to one side of the blade, where only the sums count.
    // Beside it, a few samples are plenty for an outline of two dozen corners.
    for (const { bounds, indices, few, many, sum } of cells) {
      bounds.getCenter(p);
      const d = plane.distanceToPoint(p), reach = across(bounds, plane.normal, world) + rimDepth + 1e-6;
      if (Math.abs(d) <= reach) { for (let k = 0; k < few.length; k++) visit(few[k], many[k]); continue; }
      const side = d < 0 ? 0 : 1;
      means[side].add(sum);
      counts[side] += indices.length;
    }
  } else for (let i = 0; i < centers.count; i++) visit(i);
  if (
    Math.min(...counts) < Math.max(3, centers.count * 0.035) ||
    rim.length < 4 ||
    (!finalContact && reached < rimmed * 0.55)
  )
    return;
  means.forEach((m, i) => m.divideScalar(counts[i]));
  const cap = face(rim, places, center.divideScalar(rimmed), plane.normal, skinPose(mesh), blank);
  return cap && { plane, means, cap, fractions: counts.map((n) => n / centers.count) };
}

// Skin near a joint is drawn with a share of the joint's turn. This gives the
// place where a corner of it is seen, as the vertex shaders have it.
type Pose = (at: T.Vector3, corner: number) => T.Vector3;
function skinPose(mesh: T.Mesh): Pose | undefined {
  const { defines, uniforms } = mesh.material as T.ShaderMaterial, bind = mesh.geometry.getAttribute("parentBind");
  const turn = defines?.PARENT_HINGE && bind ? uniforms.garmentTurn?.value as T.Quaternion | undefined : undefined;
  if (!turn) return;
  const undo = turn.clone().conjugate(), share = new T.Quaternion(), bent = new T.Vector3();
  return defines.FOLK_SPLAT
    ? (at, i) => at.applyQuaternion(share.identity().slerp(undo, bind.getX(i)))
    : (at, i) => at.lerp(bent.copy(at).applyQuaternion(undo), bind.getX(i));
}

// Flesh in the open end of a part, where a cut has taken away the neighbour that
// covered it. `outward` points from the part through that end, which is at `mouth`.
// Of a part that is cut itself, `left` is the plane before which its skin is kept.
export function plug(mesh: T.Mesh, mouth: T.Vector3, outward: T.Vector3, left: T.Vector4 | undefined, blank: () => T.BufferGeometry) {
  const centers = mesh.geometry.getAttribute("center"), p = new T.Vector3(), plane = new T.Plane(outward, 0);
  let high = -Infinity;
  const cells = skinCells(mesh.geometry), size = new T.Vector3();
  const measure = (i: number) => { high = Math.max(high, p.fromBufferAttribute(centers, i).dot(outward)); };
  if (cells) { for (const { bounds, indices } of cells) if (bounds.getCenter(p).dot(outward) + across(bounds, outward, size) > high) indices.forEach(measure); }
  else for (let i = 0; i < centers.count; i++) measure(i);
  // Just inside the rim, or at the joint if the part goes on beyond it.
  plane.constant = -Math.min(high - .5 * rimDepth, mouth.dot(outward) + rimDepth);
  const rim: T.Vector3[] = [], places: number[] = [];
  const visit = (i: number) => {
    if (Math.abs(plane.distanceToPoint(p.fromBufferAttribute(centers, i))) > .5 * rimDepth) return;
    rim.push(plane.projectPoint(p, new T.Vector3()));
    places.push(i);
  };
  if (cells) { for (const { bounds, few } of cells) if (Math.abs(plane.distanceToPoint(bounds.getCenter(p))) <= across(bounds, outward, size) + .5 * rimDepth) few.forEach(visit); }
  else for (let i = 0; i < centers.count; i++) visit(i);
  if (rim.length < 4) return;
  if (left) {
    // Draw in what lies beyond the cut, as far as the line where both planes meet.
    const inwards = new T.Vector3(left.x, left.y, left.z), steep = inwards.projectOnPlane(outward).lengthSq();
    let deepest = 0;
    for (const point of rim) {
      const depth = point.x * left.x + point.y * left.y + point.z * left.z + left.w;
      deepest = Math.max(deepest, depth);
      if (depth < 0 && steep > .001) point.addScaledVector(inwards, -depth / steep);
      else if (depth < 0) return;
    }
    if (deepest < .01) return;
  }
  const center = rim.reduce((sum, point) => sum.add(point), new T.Vector3()).divideScalar(rim.length);
  return face(rim, places, center, outward, skinPose(mesh), blank);
}

// A fan from the middle of the cut to the skin around it.
function face(rim: T.Vector3[], places: number[], center: T.Vector3, normal: T.Vector3, pose: Pose | undefined, blank: () => T.BufferGeometry) {
  const world = new T.Vector3(), corners = new Map(rim.map((point, i) => [point, places[i]]));
  const u = new T.Vector3(
    Math.abs(normal.x) < 0.85 ? 1 : 0,
    Math.abs(normal.x) < 0.85 ? 0 : 1,
    0,
  )
    .cross(normal)
    .normalize();
  const v = new T.Vector3().crossVectors(normal, u);
  const bins: (T.Vector3 | undefined)[] = Array(rimSlots);
  for (const point of rim) {
    const rel = world.subVectors(point, center);
    const slot = Math.min(
      rimSlots - 1,
      Math.floor(
        ((Math.atan2(rel.dot(v), rel.dot(u)) + Math.PI) * rimSlots) / (2 * Math.PI),
      ),
    );
    if (!bins[slot] || rel.lengthSq() > bins[slot]!.distanceToSquared(center))
      bins[slot] = point;
  }
  const ring = bins.filter((p): p is T.Vector3 => !!p);
  if (ring.length < 3) return;
  if (pose) {
    for (const point of ring) pose(point, corners.get(point)!);
    center.set(0, 0, 0);
    for (const point of ring) center.addScaledVector(point, 1 / ring.length);
  }
  const cap = blank(), fan = cap.getAttribute("position") as Outline;
  for (const [i, point] of ring.entries()) {
    const next = ring[(i + 1) % ring.length];
    fan.setXYZ(3 * i, center.x, center.y, center.z);
    fan.setXYZ(3 * i + 1, point.x, point.y, point.z);
    fan.setXYZ(3 * i + 2, next.x, next.y, next.z);
  }
  // A narrow cut leaves the rest of the buffer unused.
  fan.count = 3 * ring.length;
  fan.needsUpdate = true;
  return cap;
}
