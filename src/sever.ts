import * as T from "three";

// The two triangles are one finite patch swept by the live blade this tick.
export interface Blow {
  point: T.Vector3;
  plane: T.Plane;
  sweep: T.Triangle[];
  travel: T.Vector3;
  speed: number;
  edgeFraction: number;
  edgeSide: number;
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

// The held geometry remains shared. Only a cut part needs two materials
// and a wound face. Both halves use the identical bone-local section.
export function section(mesh: T.Mesh, blow: Blow, finalContact = false) {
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
  const rim: T.Vector3[] = [],
    means = [new T.Vector3(), new T.Vector3()];
  const counts = [0, 0];
  const closest = new T.Vector3();
  if (finalContact) {
    // On a grazing finisher the first contact may be tangent to the skin.
    // Keep the blade angle and put the cut just inside the struck surface.
    let low = Infinity, high = -Infinity;
    for (let i = 0; i < centers.count; i++) {
      const d = p.fromBufferAttribute(centers, i).dot(plane.normal);
      low = Math.min(low, d);
      high = Math.max(high, d);
    }
    const inset = (high - low) * .12;
    plane.constant = -T.MathUtils.clamp(-plane.constant, low + inset, high - inset);
  }
  let reached = 0;
  for (let i = 0; i < centers.count; i++) {
    p.fromBufferAttribute(centers, i);
    const d = plane.distanceToPoint(p),
      side = d < 0 ? 0 : 1;
    means[side].add(p);
    counts[side]++;
    if (Math.abs(d) > 0.055) continue;
    if (!finalContact) {
      world.copy(p).applyMatrix4(mesh.matrixWorld);
      if (blow.sweep.some(patch => patch.closestPointToPoint(world, closest).distanceToSquared(world) < .14 ** 2))
        reached++;
    }
    rim.push(plane.projectPoint(p, new T.Vector3()));
  }
  if (
    Math.min(...counts) < Math.max(3, centers.count * 0.035) ||
    rim.length < 4 ||
    (!finalContact && reached < rim.length * 0.55)
  )
    return;
  means.forEach((m, i) => m.divideScalar(counts[i]));
  const center = rim
    .reduce((sum, p) => sum.add(p), new T.Vector3())
    .divideScalar(rim.length);
  const u = new T.Vector3(
    Math.abs(plane.normal.x) < 0.85 ? 1 : 0,
    Math.abs(plane.normal.x) < 0.85 ? 0 : 1,
    0,
  )
    .cross(plane.normal)
    .normalize();
  const v = new T.Vector3().crossVectors(plane.normal, u);
  const bins: (T.Vector3 | undefined)[] = Array(24);
  for (const point of rim) {
    const rel = world.subVectors(point, center);
    const slot = Math.min(
      23,
      Math.floor(
        ((Math.atan2(rel.dot(v), rel.dot(u)) + Math.PI) * 24) / (2 * Math.PI),
      ),
    );
    if (!bins[slot] || rel.lengthSq() > bins[slot]!.distanceToSquared(center))
      bins[slot] = point;
  }
  const ring = bins.filter((p): p is T.Vector3 => !!p);
  if (ring.length < 3) return;
  const vertices: number[] = [],
    colors: number[] = [];
  for (let i = 0; i < ring.length; i++) {
    vertices.push(
      ...center.toArray(),
      ...ring[i].toArray(),
      ...ring[(i + 1) % ring.length].toArray(),
    );
    colors.push(0.19, 0.018, 0.025, 0.075, 0.009, 0.013, 0.075, 0.009, 0.013);
  }
  const cap = new T.BufferGeometry();
  cap.setAttribute("position", new T.Float32BufferAttribute(vertices, 3));
  cap.setAttribute("color", new T.Float32BufferAttribute(colors, 3));
  return { plane, means, cap, fractions: counts.map((n) => n / centers.count) };
}
