import * as T from "three";
import { mergeGeometries } from "three/addons/utils/BufferGeometryUtils.js";
import { seeded } from "../trunk";

// The shapes of the small things of the land, as small as they can be.
const golden = 2.39996, tau = 2 * Math.PI;
type Row = readonly number[];
function build(attributes: Record<string, { size: number; values: number[] }>, index: number[]) {
  const geometry = new T.BufferGeometry();
  for (const [name, { size, values }] of Object.entries(attributes)) geometry.setAttribute(name, new T.Float32BufferAttribute(values, size));
  // Three counts vertices by this one.
  geometry.setIndex(index);
  return geometry;
}
const ladder = (index: number[], first: number, rows: number) => { for (let i = 0; i < rows - 1; i++) { const k = first + 2 * i; index.push(k, k + 1, k + 2, k + 2, k + 1, k + 3); } };

// A plant of narrow blades. Every blade is two pieces, below and above the
// place where a sword goes through, so that the upper one can fall off.
export function bladesModel() {
  const position: number[] = [], part: number[] = [], shape: number[] = [], index: number[] = [];
  const strip = (type: number, piece: number, rows: Row, own: Row) => {
    const first = part.length / 2;
    for (const u of rows) for (const side of [-1, 1]) { position.push(side, u, 0); part.push(type, piece); shape.push(...own); }
    ladder(index, first, rows.length);
  };
  for (let i = 0; i < 8; i++) {
    const own = [i * golden, 1 - .09 * (i * 3 % 5), .42 + .20 * (i * 2 % 4), .016 + .011 * Math.sqrt(i)];
    strip(0, 0, [0, 1], own);
    strip(0, 1, [0, .5, 1], own);
  }
  for (let i = 0; i < 2; i++) {
    const own = [1 + i * 2.6, 1 - .17 * i, .10 + .06 * i, .012];
    strip(1, 0, [0, 1], own);
    strip(1, 1, [0, 1], own);
    strip(2, 1, [0, .14, .86, 1], own);
  }
  // Six petals of a flower at the top of the first stem.
  for (let i = 0; i < 6; i++) {
    const first = part.length / 2;
    for (const [side, u] of [[0, 0], [-1, .62], [1, .62], [0, 1]]) { position.push(side, u, 0); part.push(3 + i % 2, 1); shape.push(1, 1, .10, i * tau / 6); }
    index.push(first, first + 1, first + 2, first + 2, first + 1, first + 3);
  }
  return build({ position: { size: 3, values: position }, part: { size: 2, values: part }, shape: { size: 4, values: shape } }, index);
}

// Seven fronds, whose leaflets the shader cuts out.
export function fernModel() {
  const position: number[] = [], shape: number[] = [], index: number[] = [], rows = [0, .3, .62, 1];
  for (let i = 0; i < 7; i++) {
    const first = position.length / 3;
    for (const u of rows) for (const side of [-1, 1]) { position.push(side, u, 0); shape.push(i * golden, 1 - .10 * (i * 3 % 4), .72 + .12 * (i * 2 % 3)); }
    ladder(index, first, rows.length);
  }
  return build({ position: { size: 3, values: position }, shape: { size: 3, values: shape } }, index);
}

// A leaf on the water with a notch in it, and a flower over it.
export function padModel() {
  const position: number[] = [0, 0, 0], shape: number[] = [0, 0, 0], index: number[] = [], edge = 14;
  for (let i = 0; i <= edge; i++) {
    const a = .13 + (tau - .26) * i / edge;
    position.push(Math.cos(a), 0, Math.sin(a)); shape.push(1, 0, 0);
    if (i) index.push(0, i + 1, i);
  }
  for (const [ring, count] of [[0, 7], [1, 5]]) for (let i = 0; i < count; i++) {
    const first = position.length / 3, a = (i + .5 * ring) * tau / count, c = Math.cos(a), s = Math.sin(a), long = ring ? .62 : 1, high = ring ? .82 : .40;
    for (const [side, u] of [[0, .06], [-1, .55], [1, .55], [0, 1]]) {
      const r = long * u, w = .25 * side * long;
      position.push(r * c - w * s, high * u ** 1.4 + .06, r * s + w * c); shape.push(u, 1, ring);
    }
    index.push(first, first + 1, first + 2, first + 2, first + 1, first + 3);
  }
  return build({ position: { size: 3, values: position }, shape: { size: 3, values: shape } }, index);
}

// A boulder that is worn round above and broken along a few planes, one wide
// and one high. What would be under the soil is left out.
export function stoneModel(detail: number) {
  const ball = new T.IcosahedronGeometry(1, detail), at = ball.getAttribute("position"), p = new T.Vector3(), rand = seeded(7741);
  const planes = Array.from({ length: 11 }, () => ({ normal: new T.Vector3(2 * rand() - 1, 1.5 * rand() - .25, 2 * rand() - 1).normalize(), far: .66 + .24 * rand() }));
  const spots = new Map<string, number>(), position: number[] = [], index: number[] = [];
  const corner = (i: number) => {
    p.fromBufferAttribute(at, i);
    const key = p.toArray().map(n => Math.round(500 * n)).join();
    let found = spots.get(key);
    if (found !== undefined) return found;
    // Cut the ball back to each plane, but not quite to an edge.
    for (const { normal, far } of planes) { const over = p.dot(normal) - far; if (over > 0) p.addScaledVector(normal, -.93 * over); }
    p.multiplyScalar(1 + .05 * Math.sin(5 * p.x + 2) * Math.cos(4 * p.z + 1));
    found = position.length / 3;
    position.push(p.x, p.y, p.z);
    spots.set(key, found);
    return found;
  };
  for (let i = 0; i < at.count; i += 3) {
    if ([0, 1, 2].every(k => at.getY(i + k) < -.12)) continue;
    index.push(corner(i), corner(i + 1), corner(i + 2));
  }
  let high = 0;
  for (let i = 1; i < position.length; i += 3) high = Math.max(high, position[i]);
  for (let i = 1; i < position.length; i += 3) position[i] /= high;
  const geometry = build({ position: { size: 3, values: position } }, index);
  geometry.computeVertexNormals();
  return paint(geometry, 0, () => [0, 0, 0]);
}

// Four more numbers for each vertex: a color or a place on the bark, and the sort.
function paint(geometry: T.BufferGeometry, sort: number, color: (p: T.Vector3, i: number) => readonly number[]) {
  const at = geometry.getAttribute("position"), tone: number[] = [], p = new T.Vector3();
  for (let i = 0; i < at.count; i++) tone.push(...color(p.fromBufferAttribute(at, i), i), sort);
  geometry.setAttribute("tone", new T.Float32BufferAttribute(tone, 4));
  geometry.deleteAttribute("uv");
  return geometry;
}

// The roots of an oak where they come up out of the soil, in the measure of the
// tree itself. They wander, fork and dive under again.
export function rootsModel() {
  const rand = seeded(4177), parts: T.BufferGeometry[] = [], sides = 6;
  const between = (low: number, high: number) => low + (high - low) * rand();
  const root = (angle: number, from: number, length: number, thick: number, forks: number) => {
    const rows = Math.max(5, Math.round(length / .24)), position: number[] = [], tone: number[] = [], index: number[] = [], start = from;
    const swing = between(-.5, .5), phase = rand() * tau, dives = between(.45, .7);
    let a = angle, x = start * Math.cos(angle), z = start * Math.sin(angle), fork: readonly [number, number, number] | undefined;
    for (let j = 0; j <= rows; j++) {
      const t = j / rows, r = thick * (1 - t) ** .7 * (1 + .12 * Math.sin(9 * t + phase)) + .006;
      // Its back shows above the soil, but for one dip and the end.
      const y = -.50 * r + .28 * r * Math.sin(5 * t + phase) - 1.4 * r * Math.exp(-90 * (t - dives) ** 2) - 1.2 * r * T.MathUtils.smoothstep(t, .8, 1) + .10 * (1 - T.MathUtils.smoothstep(t, 0, .22));
      for (let i = 0; i <= sides; i++) {
        const b = Math.PI * (1.15 * i / sides - .075), side = Math.cos(b) * r, up = Math.sin(b) * r * 1.12;
        position.push(x - side * Math.sin(a), y + up, z + side * Math.cos(a));
        tone.push(1.3 * i / sides, .8 * length * t + phase, 1 - t, 1);
        if (i && j) { const k = position.length / 3 - 1, w = sides + 1; index.push(k - w - 1, k, k - w, k - w - 1, k - 1, k); }
      }
      a += (swing + 1.1 * Math.sin(3.3 * t * length + phase)) / rows * 1.15;
      x += length / rows * Math.cos(a); z += length / rows * Math.sin(a);
      if (!fork && t > .35) fork = [x, z, a];
    }
    const geometry = build({ position: { size: 3, values: position }, tone: { size: 4, values: tone } }, index);
    geometry.computeVertexNormals();
    parts.push(geometry);
    if (forks && fork) {
      const [fx, fz, fa] = fork, first = parts.length;
      root(fa + (rand() < .5 ? -1 : 1) * between(.5, .8), 0, .55 * length, .55 * thick, forks - 1);
      parts[first].translate(fx, 0, fz);
    }
  };
  for (let i = 0; i < 7; i++) root(i * tau / 7 + between(-.3, .3), .30, between(1.5, 2.9), between(.060, .105), 1);
  return mergeGeometries(parts);
}

const turned = (points: readonly (readonly [number, number])[], around: number) => {
  const geometry = new T.LatheGeometry(points.map(([r, y]) => new T.Vector2(r, y)), around);
  return geometry;
};
// A mushroom one unit wide: a stem, and a cap with pale gills below.
export function capModel() {
  const stem = turned([[.17, -.2], [.14, .5], [.12, .95]], 6), cap = turned([[.10, .90], [.46, .84], [.50, .92], [.40, 1.12], [.20, 1.26], [0, 1.30]], 13);
  return mergeGeometries([paint(stem, 2, () => [0, 0, 0]), paint(cap, 2, p => [p.y > .88 && Math.hypot(p.x, p.z) > .12 || p.y > 1 ? 1 : .3, p.y > 1.15 ? 1 : 0, 0])]);
}
export function acornModel() {
  const nut = turned([[0, -1.5], [.28, -1.3], [.62, -.7], [.70, 0], [.66, .3]], 9), cup = turned([[.70, .1], [.86, .35], [.66, .8], [.2, 1], [.1, 1.45], [0, 1.5]], 9);
  const geometry = mergeGeometries([paint(nut, 3, () => [0, 0, 0]), paint(cup, 3, () => [1, 0, 0])]);
  return geometry.rotateZ(1.25).translate(0, .55, 0);
}
