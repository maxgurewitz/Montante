import type * as T from "three";

// How high the blade passes over this spot, as it sweeps from the line ab to cd.
export function heightOver(a: T.Vector3, b: T.Vector3, c: T.Vector3, d: T.Vector3, x: number, z: number) {
  for (const [p, q, r] of [[a, b, c], [c, b, d]]) {
    const ux = q.x - p.x, uz = q.z - p.z, vx = r.x - p.x, vz = r.z - p.z, area = ux * vz - uz * vx;
    if (Math.abs(area) < 1e-6) continue;
    const s = ((x - p.x) * vz - (z - p.z) * vx) / area, t = (ux * (z - p.z) - uz * (x - p.x)) / area;
    if (s < 0 || t < 0 || s + t > 1) continue;
    const y = p.y + s * (q.y - p.y) + t * (r.y - p.y);
    if (y > -.1 && y < 1.6) return y;
  }
  return undefined;
}
