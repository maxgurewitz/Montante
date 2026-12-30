// How the earth breaks under two enormous hands: a bowl, turf that tips up
// around it, and cracks that run out from there, fork and thin away. Worked out
// once, in metres from the middle.
export const patternRadius = 9, patternSpan = 20, patternSize = 640;

export interface Crack { x: number; z: number; w: number }
export interface Rupture {
  // Height of the raised turf and soil, the distance to the nearest crack, half
  // the width of that crack, and how bare the soil lies.
  readonly map: Float32Array<ArrayBuffer>;
  readonly cracks: readonly (readonly Crack[])[];
}

const { sin, cos, hypot, min, max, floor, PI } = Math;
const clamp = (x: number, a = 0, b = 1) => max(a, min(b, x));
const smooth = (x: number, a: number, b: number) => { const t = clamp((x - a) / (b - a)); return t * t * (3 - 2 * t); };
function hash(i: number, j: number) {
  let h = Math.imul(i, 0x1a9757) ^ Math.imul(j, 0x64d987) ^ 0x2f1d;
  h = Math.imul(h ^ h >>> 16, 0x21f0aaad);
  h = Math.imul(h ^ h >>> 15, 0x735a2d97);
  return ((h ^ h >>> 15) >>> 0) / 4294967296;
}
function noise(x: number, z: number) {
  const i = floor(x), j = floor(z), u = x - i, v = z - j, s = u * u * (3 - 2 * u), t = v * v * (3 - 2 * v);
  const a = hash(i, j), b = hash(i + 1, j), c = hash(i, j + 1), d = hash(i + 1, j + 1);
  return a + (b - a) * s + (c - a) * t + (a - b - c + d) * s * t;
}

export function rupture(): Rupture {
  let state = 4711;
  const rand = () => (state = Math.imul(state, 1664525) + 1013904223 >>> 0) / 4294967296;
  const cracks: Crack[][] = [], spokes: { angle: number; line: Crack[] }[] = [], count = 11;
  const run = (x: number, z: number, heading: number, length: number, width: number, wander: number) => {
    const line = [{ x, z, w: width }];
    let zig = rand() < .5 ? -1 : 1;
    for (let gone = 0; gone < length;) {
      const step = .16 + .44 * rand() ** 1.5, way = heading + zig * wander * (.25 + rand());
      if (rand() < .72) zig = -zig;
      x += step * sin(way);
      z += step * cos(way);
      gone += step;
      line.push({ x, z, w: width * (1 - min(1, gone / length)) ** .75 * (.7 + .6 * rand()) + .022 });
    }
    cracks.push(line);
    return line;
  };
  for (let i = 0; i < count; i++) {
    const angle = 2 * PI * (i + .62 * (rand() - .5)) / count, far = i % 3 === 0 ? 7.7 : 3 + 3.6 * rand(), width = (i % 3 === 0 ? .34 : .20) * (.8 + .5 * rand());
    const line = run(1.15 * sin(angle), 1.15 * cos(angle), angle, far, width, .52);
    spokes.push({ angle, line });
    for (let k = 3; k < line.length - 2; k++) if (rand() < .17) run(line[k].x, line[k].z, angle + (rand() < .5 ? -1 : 1) * (.55 + .5 * rand()), .7 + 2.2 * rand() ** 2, .62 * line[k].w, .6);
  }
  // The ground slumps along broken arcs where the shock gives out.
  for (let i = 0; i < 8; i++) {
    const from = 2 * PI * (i + .7 * rand()) / 8, span = .22 + .46 * rand(), r = 8.75 + .3 * (rand() - .5), steps = Math.ceil(span * r / .3), line: Crack[] = [];
    for (let k = 0; k <= steps; k++) {
      const angle = from + span * k / steps, out = r + .24 * (rand() - .5);
      line.push({ x: out * sin(angle), z: out * cos(angle), w: .025 + .075 * sin(PI * k / steps) });
    }
    cracks.push(line);
  }

  const n = patternSize, cell = patternSpan / n, distance = new Float32Array(n * n).fill(1.3), width = new Float32Array(n * n), side = new Float32Array(n * n);
  for (const [which, line] of cracks.entries()) for (let k = 1; k < line.length; k++) {
    const a = line[k - 1], b = line[k], reach = 1.15, dx = b.x - a.x, dz = b.z - a.z, l2 = dx * dx + dz * dz;
    const at = (p: number) => clamp(floor(p / cell + n / 2), 0, n - 1);
    for (let j = at(min(a.z, b.z) - reach); j <= at(max(a.z, b.z) + reach); j++) for (let i = at(min(a.x, b.x) - reach); i <= at(max(a.x, b.x) + reach); i++) {
      let x = (i + .5 - n / 2) * cell, z = (j + .5 - n / 2) * cell;
      // Its edges crumble.
      const ragged = noise(x * 7, z * 7) - .5, fine = noise(x * 19 + 40, z * 19) - .5;
      x += .10 * ragged + .045 * fine;
      z += .10 * (noise(x * 7 + 90, z * 7) - .5) - .045 * fine;
      const t = clamp(((x - a.x) * dx + (z - a.z) * dz) / l2), d = hypot(x - a.x - t * dx, z - a.z - t * dz), w = a.w + (b.w - a.w) * t, k2 = j * n + i;
      // The nearest edge counts, so that a wide crack isn't cut by its own twig.
      if (d - w >= distance[k2] - width[k2]) continue;
      distance[k2] = min(1.3, d);
      width[k2] = w;
      side[k2] = (which % 2 ? -1 : 1) * Math.sign((x - a.x) * dz - (z - a.z) * dx);
    }
  }

  // The bearing of each spoke at some distance from the middle.
  const bearing = ({ angle, line }: typeof spokes[number], r: number) => {
    let last = line[0];
    for (const p of line) { if (hypot(p.x, p.z) >= r) return angle + turn(Math.atan2(p.x, p.z) - angle); last = p; }
    return angle + turn(Math.atan2(last.x, last.z) - angle);
  };
  const turn = (a: number) => Math.atan2(sin(a), cos(a));
  const plates = spokes.map(() => ({ lift: .30 + .38 * rand(), out: 3.1 + 1.8 * rand(), inner: 1.3 + .45 * rand(), roll: .9 * (rand() - .5) }));
  const map = new Float32Array(4 * n * n), bearings: number[][] = [];
  for (let r = 0; r < 68; r++) bearings.push(spokes.map(spoke => bearing(spoke, r * .08)));
  for (let j = 0, k = 0; j < n; j++) for (let i = 0; i < n; i++, k++) {
    const x = (i + .5 - n / 2) * cell, z = (j + .5 - n / 2) * cell, r = hypot(x, z);
    let up = 0, bare = 0;
    const lumps = noise(x * 6, z * 6), grit = noise(x * 17, z * 17 + 60);
    if (r < 5.3) {
      const angle = Math.atan2(x, z), row = bearings[min(67, floor(r / .08))];
      for (let s = 0; s < count; s++) {
        const from = row[s], wide = (row[(s + 1) % count] - from + 4 * PI) % (2 * PI), into = (angle - from + 4 * PI) % (2 * PI);
        if (into >= wide) continue;
        const { lift, out, inner, roll } = plates[s], edge = inner + .28 * (noise(x * 2.3 + 11 * s, z * 2.3) - .5) + .10 * (lumps - .5), end = out + .5 * (noise(x * 1.7, z * 1.7 + 7 * s) - .5);
        if (r > edge && r < end) up = lift * (1 - (r - edge) / (end - edge)) * (1 + roll * (2 * into / wide - 1)) * smooth(r, edge, edge + .05);
        // Under the hands everything is crushed.
        if (r <= edge + .05) { bare = 1; up = .13 * lumps * grit * smooth(r, .4, 1.2); }
        // Loose earth lies on the turned-up edge.
        else bare = max(bare, (1 - smooth(r - edge, .05, .45)) * smooth(lumps * .6 + grit * .5, .36, .6));
        break;
      }
    }
    const d = distance[k], w = width[k], strong = clamp(w / .22), beyond = max(0, d - w);
    if (d < 1.3 && w > .002) {
      // One side stands a little higher than the other, and crumbs line both.
      const scarp = side[k] > 0 ? .17 * strong * (1 - smooth(beyond, 0, .85)) : 0;
      up += scarp + (.012 + .10 * strong) * Math.exp(-beyond / .16) * (.3 + lumps);
      const crumbs = strong * Math.exp(-beyond / .34) * smooth(grit * .55 + lumps * .55, .55, .8);
      up += .10 * crumbs;
      bare = max(bare, (1 - smooth(beyond, .01, .04 + .30 * strong * (lumps + .2))), .9 * crumbs);
    }
    map[4 * k] = up;
    map[4 * k + 1] = d;
    map[4 * k + 2] = w;
    map[4 * k + 3] = clamp(bare);
  }
  return { map, cracks };
}
