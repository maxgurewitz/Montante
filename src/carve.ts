import { Color, type ColorRepresentation, Matrix4, Quaternion, Vector3 } from "three";
import type { Splat } from "./splats";

// Sculpting in clay. A body is a sum of simple lumps that melt into each other,
// described by how far any point is from its surface. Muscles, brows and
// knuckles so grow out of one skin, without seams, and the hollows between them
// darken by themselves: a point is in the shade when there is clay around it.
export type V3 = readonly [number, number, number];
export interface Lump {
  (x: number, y: number, z: number): number;
  // A ball around the whole lump. Points far from it needn't be measured.
  ball?: readonly [x: number, y: number, z: number, radius: number];
}
export const within = (lump: Lump, ball: Lump["ball"]) => { lump.ball = ball; return lump; };
const { abs, cos, exp, hypot, max, min, sin, sqrt, PI } = Math;
export const clamp01 = (x: number) => min(1, max(0, x));
export const step = (x: number, from: number, to: number) => { const t = clamp01((x - from) / (to - from)); return t * t * (3 - 2 * t); };
export const bump = (x: number, w: number) => exp(-((x / w) ** 2));

export function egg([cx, cy, cz]: V3, [a, b, c]: V3, tilt = 0, roll = 0): Lump {
  // Tilted about x, then rolled about z.
  const ct = cos(tilt), st = sin(tilt), cr = cos(roll), sr = sin(roll), least = min(a, b, c);
  return within((px, py, pz) => {
    let x = px - cx, y = py - cy, z = pz - cz;
    const rx = x * cr + y * sr, ry = y * cr - x * sr;
    x = rx; y = ry * ct + z * st; z = z * ct - ry * st;
    const k = hypot(x / a, y / b, z / c), g = hypot(x / (a * a), y / (b * b), z / (c * c));
    return g < 1e-6 ? -least : k * (k - 1) / g;
  }, [cx, cy, cz, max(a, b, c)]);
}
// A bone with a thickness at either end.
export function rod([ax, ay, az]: V3, [bx, by, bz]: V3, ra: number, rb = ra, flat = 1): Lump {
  const dx = bx - ax, dy = by - ay, dz = bz - az, long = dx * dx + dy * dy + dz * dz;
  return within((x, y, z) => {
    const px = x - ax, py = y - ay, pz = z - az, t = clamp01((px * dx + py * dy + pz * dz) / long);
    return hypot(px - dx * t, py - dy * t, (pz - dz * t) / flat) * min(1, flat) - ra - (rb - ra) * t;
  }, [(ax + bx) / 2, (ay + by) / 2, (az + bz) / 2, sqrt(long) / 2 + max(ra, rb) / min(1, flat) * max(1, flat)]);
}
export function strand(points: readonly V3[], radii: readonly number[], flat = 1): Lump {
  const rods = points.slice(1).map((p, i) => rod(points[i], p, radii[i], radii[i + 1], flat));
  const lows = [0, 1, 2].map(i => min(...points.map(p => p[i]))), highs = [0, 1, 2].map(i => max(...points.map(p => p[i]))), mid = lows.map((a, i) => (a + highs[i]) / 2);
  return within((x, y, z) => { let d = Infinity; for (const r of rods) d = melt(d, r(x, y, z), .006); return d; },
    [mid[0], mid[1], mid[2], hypot(...lows.map((a, i) => highs[i] - a)) / 2 + max(...radii) / min(1, flat) * max(1, flat)]);
}
export function melt(a: number, b: number, k: number) {
  if (k <= 0 || abs(a - b) >= k) return min(a, b);
  const h = k - abs(a - b);
  return min(a, b) - h * h / (4 * k);
}

export type Relief = (x: number, y: number, z: number) => number;
export class Clay {
  private steps: { lump: Lump; k: number; cut: boolean; mirror: boolean; ball: Lump["ball"] }[] = [];
  private readonly reliefs: Relief[] = [];
  private lid?: Lump;
  // Lumps are the same on both sides, unless they say otherwise.
  add(lump: Lump, k = .03, mirror = true) { this.steps.push({ lump, k, cut: false, mirror, ball: lump.ball }); return this; }
  dig(lump: Lump, k = .02, mirror = true) { this.steps.push({ lump, k, cut: true, mirror, ball: lump.ball }); return this; }
  // Raise the finished surface by so much, for ribs, folds and veins.
  raise(relief: Relief) { this.reliefs.push(relief); return this; }
  // Only what lies on this side of a surface is kept.
  within(lid: Lump) { const copy = new Clay(); copy.steps.push(...this.steps); copy.reliefs.push(...this.reliefs); const old = this.lid; copy.lid = old ? (x, y, z) => max(old(x, y, z), lid(x, y, z)) : lid; return copy; }
  at(x: number, y: number, z: number) {
    const d = this.uncut(x, y, z);
    return this.lid ? max(d, this.lid(x, y, z)) : d;
  }
  // Only the clay that lies within reach of a place, which is quicker to measure.
  around(x: number, y: number, z: number, reach: number) {
    const some = Object.assign(new Clay(), this);
    some.steps = this.steps.filter(({ k, mirror, ball }) => !ball || hypot((mirror ? abs(x) : x) - ball[0], y - ball[1], z - ball[2]) <= ball[3] + reach + 1.6 * k);
    return some;
  }
  uncut(x: number, y: number, z: number) {
    let d = Infinity;
    const m = abs(x);
    for (const { lump, k, cut, mirror, ball } of this.steps) {
      if (ball) {
        // A lump that is out of reach changes nothing. Flat ones measure a
        // little short, so there is something to spare.
        const reach = (cut ? -d : d) * 1.6 + k * 1.6 + ball[3] + .01, bx = (mirror ? m : x) - ball[0], by = y - ball[1], bz = z - ball[2];
        if (reach <= 0 || bx * bx + by * by + bz * bz > reach * reach) continue;
      }
      const e = lump(mirror ? m : x, y, z);
      d = cut ? -melt(-d, e, k) : melt(d, e, k);
    }
    if (d < .09) for (const relief of this.reliefs) d -= relief(x, y, z);
    return d;
  }
}

export interface Skinned {
  // The box to look in, and how far apart the corners of the skin lie.
  from: V3; to: V3; grain: number;
  // Boxes with a finer skin of their own.
  fine?: { from: V3; to: V3; grain: number }[];
  paint: (p: Vector3, n: Vector3, shade: number, out: Color) => ColorRepresentation | void;
  rough?: number; shade?: number;
}
const frame = new Matrix4(), u = new Vector3(), w = new Vector3(), up = new Vector3(0, 1, 0), side = new Vector3(1, 0, 0);
type Box = Pick<Skinned, "from" | "to">;
const holds = ({ from, to }: Box, p: readonly number[], by = 0) => p.every((x, i) => x > from[i] - by && x < to[i] + by);
// The surface of the clay as triangles, with a corner in every small cube it
// passes through. The corners come as splats, so that whatever looks for a
// spot on the skin finds one, and the first of them carries the triangles.
export function skinClay(clay: Clay, spec: Skinned): Splat[] {
  const { fine = [], from, to, grain } = spec, parts = fine.map(box => net(clay, spec, box.from, box.to, box.grain, () => true, () => false));
  // The coarse skin reaches a little way under the edge of a fine one.
  return [...net(clay, spec, from, to, grain, p => !fine.some(box => holds(box, p, -grain * 1.2)), p => fine.some(box => holds(box, p, -grain * 5.5))), ...parts.flat()];
}
function net(whole: Clay, { paint, rough, shade: depth = 1 }: Skinned, from: V3, to: V3, cell: number, keep: (p: readonly number[]) => boolean, skip: (p: readonly number[]) => boolean): Splat[] {
  const [nx, ny, nz] = from.map((a, i) => Math.ceil((to[i] - a) / cell) + 1), grid = new Float32Array(nx * ny * nz).fill(NaN), place = new Int32Array(nx * ny * nz).fill(-1), block = 4;
  let clay = whole;
  const at = (i: number, j: number, k: number) => {
    const n = (k * ny + j) * nx + i;
    if (grid[n] !== grid[n]) grid[n] = clay.at(from[0] + i * cell, from[1] + j * cell, from[2] + k * cell);
    return grid[n];
  };
  const splats: Splat[] = [], p = new Vector3(), n = new Vector3(), e = cell * .35, reach = block * cell * 1.15 + .01;
  for (let c = 0; c < nz - 1; c += block) for (let b = 0; b < ny - 1; b += block) for (let a = 0; a < nx - 1; a += block) {
    const mid: V3 = [from[0] + (a + 2) * cell, from[1] + (b + 2) * cell, from[2] + (c + 2) * cell];
    if (skip(mid) || abs(whole.at(...mid)) > reach) continue;
    clay = whole.around(...mid, reach * 2 + .10);
    for (let k = c; k < min(c + block, nz - 1); k++) for (let j = b; j < min(b + block, ny - 1); j++) for (let i = a; i < min(a + block, nx - 1); i++) {
      let inside = 0, count = 0, sx = 0, sy = 0, sz = 0;
      for (let m = 0; m < 8; m++) if (at(i + (m & 1), j + (m >> 1 & 1), k + (m >> 2)) < 0) inside++;
      if (!inside || inside === 8) continue;
      for (let m = 0; m < 8; m++) for (let d = 0; d < 3; d++) {
        if (m >> d & 1) continue;
        const o = m | 1 << d, g = at(i + (m & 1), j + (m >> 1 & 1), k + (m >> 2)), h = at(i + (o & 1), j + (o >> 1 & 1), k + (o >> 2));
        if (g < 0 === h < 0) continue;
        const t = g / (g - h);
        count++; sx += (m & 1) + (d === 0 ? t : 0); sy += (m >> 1 & 1) + (d === 1 ? t : 0); sz += (m >> 2) + (d === 2 ? t : 0);
      }
      p.set(from[0] + (i + sx / count) * cell, from[1] + (j + sy / count) * cell, from[2] + (k + sz / count) * cell);
      // Four corners around it tell how far off the skin is, and which way out.
      const q = clay.at(p.x + e, p.y - e, p.z - e), r = clay.at(p.x - e, p.y - e, p.z + e), s = clay.at(p.x - e, p.y + e, p.z - e), t = clay.at(p.x + e, p.y + e, p.z + e), f = (q + r + s + t) / 4;
      n.set(q - r - s + t, s + t - q - r, r + t - q - s).multiplyScalar(.5);
      const steep = n.length() / (2 * e) || 1;
      n.normalize();
      p.addScaledVector(n, -max(-.5 * cell, min(.5 * cell, f / max(.4, steep))));
      // How much clay stands around it, near and a little farther off.
      let open = 0;
      for (const [far, much] of [[.012, .28], [.035, .34], [.08, .38]]) open += much * clamp01(clay.uncut(p.x + n.x * far, p.y + n.y * far, p.z + n.z * far) / far);
      const shade = 1 - depth * (1 - open), color = new Color(), painted = paint(p, n, shade, color);
      if (painted !== undefined) color.set(painted);
      u.crossVectors(abs(n.y) > .9 ? side : up, n).normalize();
      w.crossVectors(n, u);
      place[(k * ny + j) * nx + i] = splats.length;
      splats.push({ p: [p.x, p.y, p.z], q: new Quaternion().setFromRotationMatrix(frame.makeBasis(u, w, n)), s: [cell * .75, cell * .75, cell * .2], c: color, rough, clay: { open: shade } });
    }
  }
  // Every edge of the grid that goes through the skin has a cube on each of its
  // four sides, and those make a square.
  const fan: Splat[] = [], beside = [[ny * nx, nx], [1, ny * nx], [nx, 1]], stride = [1, nx, ny * nx];
  for (let k = 1; k < nz - 1; k++) for (let j = 1; j < ny - 1; j++) for (let i = 1; i < nx - 1; i++) {
    const m = (k * ny + j) * nx + i, here = grid[m];
    if (here !== here) continue;
    for (let d = 0; d < 3; d++) {
      const there = grid[m + stride[d]];
      if (there !== there || here < 0 === there < 0) continue;
      const [g, h] = beside[d], a = place[m - g - h], b = place[m - h], c = place[m], o = place[m - g];
      if (a < 0 || b < 0 || c < 0 || o < 0) continue;
      for (const three of here < 0 ? [[a, c, b], [a, o, c]] : [[a, b, c], [a, c, o]])
        if (three.some(n => keep(splats[n].p))) fan.push(...three.map(n => splats[n]));
    }
  }
  const used = new Set(fan), kept = splats.filter(s => used.has(s));
  if (kept.length) kept[0].clay!.fan = fan;
  return kept;
}
// Where a ray from inside first leaves the clay.
export function edgeOf(clay: Clay, [x, y, z]: V3, [dx, dy, dz]: V3, far = .8) {
  let t = 0;
  for (let i = 0; i < 90 && t < far; i++) {
    const d = -clay.uncut(x + dx * t, y + dy * t, z + dz * t);
    if (d < .0008) break;
    t += max(.0015, d * .7);
  }
  return new Vector3(x + dx * t, y + dy * t, z + dz * t);
}

// ---- Noise, for what is never quite even: liver spots, veins and scales
const hash = (x: number, y: number, z: number) => { const s = sin(x * 127.1 + y * 311.7 + z * 74.7) * 43758.5453; return s - Math.floor(s); };
export function cloudy(x: number, y: number, z: number) {
  const ix = Math.floor(x), iy = Math.floor(y), iz = Math.floor(z), f = (t: number) => t * t * (3 - 2 * t), fx = f(x - ix), fy = f(y - iy), fz = f(z - iz);
  let sum = 0;
  for (let i = 0; i < 8; i++) sum += hash(ix + (i & 1), iy + (i >> 1 & 1), iz + (i >> 2)) * (i & 1 ? fx : 1 - fx) * (i & 2 ? fy : 1 - fy) * (i & 4 ? fz : 1 - fz);
  return sum;
}
export { PI, abs, cos, exp, hypot, max, min, sin, sqrt };
