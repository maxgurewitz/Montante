import { type BufferGeometry, InstancedBufferAttribute, LOD, Matrix4, Mesh, Quaternion, type ShaderMaterial, Vector3 } from "three";
import { splatGeometry, splatMesh, type Splat } from "./splats";

// The skin of an animal drawn anew, as splats in place of triangles. It is only
// on show beside the closed skin, in the fixture of the enemies' personalities.
//
//   corners of the closed skin ──► pool() ──► near     one splat for about 4 corners
//                                       └───► far      one for about 20
//   the closed skin itself stays, unseen: blades and wounds measure that one
//
// Two things keep the skin whole where it bends. A splat near a joint turns with
// both sides of it, and is pulled out of shape as the skin around it is (see
// PARENT_HINGE in splats.ts). And each knows how the skin curves and how its
// colour changes from one side of it to the other, so neighbours meet unseen.
// `offered` has both made ready while the game loads.
export const folkSkins = { splats: false, offered: false };

const near = 2, far = 4.6;
const shapes = new WeakMap<BufferGeometry, { near: BufferGeometry; far: BufferGeometry }>();
function shapesOf(skin: BufferGeometry) {
  let both = shapes.get(skin);
  if (!both) {
    const made = both = { near: pool(skin, near), far: pool(skin, far) };
    // Its eyes and its shadow are the same.
    made.near.userData = skin.userData;
    shapes.set(skin, made);
    skin.addEventListener("dispose", () => { made.near.dispose(); made.far.dispose(); });
  }
  return both;
}
// What a cut half of this part is drawn with.
export const drawnShape = (mesh: Mesh) => (mesh.material as ShaderMaterial).defines?.FOLK_SPLAT ? shapesOf(mesh.geometry).near : mesh.geometry;

const dressed = new WeakMap<Mesh, Mesh>();
// The same part as `clay`, seen as splats.
export function inSplats(clay: Mesh) {
  let mesh = dressed.get(clay);
  if (!mesh) {
    const skin = clay.geometry, shape = shapesOf(skin), levels = new LOD();
    const { material } = mesh = splatMesh(skin, true) as Mesh<BufferGeometry, ShaderMaterial>;
    Object.assign(material.defines, { FOLK_SPLAT: 1, FLAT_DEPTH: 1 });
    material.transparent = false;
    levels.addLevel(new Mesh(shape.near, material), 0);
    levels.addLevel(new Mesh(shape.far, material), 9, .1);
    mesh.layers.disableAll();
    mesh.add(levels);
    dressed.set(clay, mesh);
    skin.addEventListener("dispose", () => material.dispose());
  }
  return mesh;
}

// Slopes of several values over a patch, each around its own mean.
function slopes(xs: readonly number[], ys: readonly number[], of: readonly number[]) {
  const n = xs.length, mean = of.reduce((a, b) => a + b, 0) / n;
  let xx = 1e-9, yy = 1e-9, xy = 0, xv = 0, yv = 0;
  for (let i = 0; i < n; i++) { const v = of[i] - mean; xx += xs[i] * xs[i]; yy += ys[i] * ys[i]; xy += xs[i] * ys[i]; xv += xs[i] * v; yv += ys[i] * v; }
  // Lean towards level where there is little to go by.
  xx *= 1.05; yy *= 1.05;
  const det = xx * yy - xy * xy;
  return det > 1e-3 * xx * yy ? [(xv * yy - yv * xy) / det, (yv * xx - xv * xy) / det] : [0, 0];
}
const limit = (x: number, most: number) => Math.max(-most, Math.min(most, x));

function pool(skin: BufferGeometry, factor: number) {
  const at = (name: string) => skin.getAttribute(name), P = at("center"), R = at("rotation"), C = at("pigment"), F = at("finish"), S = at("radii"), study = at("studyAt"), open = at("open");
  const bind = skin.getAttribute("parentBind"), horn = skin.getAttribute("hornGrain"), count = P.count, q = new Quaternion();
  const N = new Float32Array(count * 3), v = new Vector3(), n = new Vector3(), u = new Vector3(), w = new Vector3(), d = new Vector3();
  for (let i = 0; i < count; i++) v.set(0, 0, 1).applyQuaternion(q.fromBufferAttribute(R as never, i)).toArray(N, i * 3);
  // How sharply the skin turns from one corner to the next.
  const sharp = new Float32Array(count), index = skin.index!.array;
  for (let t = 0; t < index.length; t++) {
    const a = index[t], b = index[t % 3 === 2 ? t - 2 : t + 1], turned = 1 - N[a * 3] * N[b * 3] - N[a * 3 + 1] * N[b * 3 + 1] - N[a * 3 + 2] * N[b * 3 + 2];
    sharp[a] = Math.max(sharp[a], turned); sharp[b] = Math.max(sharp[b], turned);
  }
  // Where two parts meet, the skin is pulled and twisted most.
  const yields = (i: number) => !!bind && bind.getX(i) > .01 && bind.getX(i) < .99;
  // How far apart the corners lie here, and so how wide a patch can be. Teeth,
  // claws, ridges and the face keep more of their shape.
  const cellOf = (i: number) => S.getX(i) / .75, fine = (i: number) => !!horn && horn.getW(i) > 1.5, widths = Float32Array.from({ length: count }, (_, i) => cellOf(i) * (1 + (factor - 1) * (yields(i) ? factor > 3 ? .45 : .1 : 1) * (fine(i) ? factor > 3 ? .32 : 0 : 1 / (1 + 7 * sharp[i]) * (factor < 3 && cellOf(i) < .006 ? .35 : 1))));
  let widest = 0;
  for (let i = 0; i < count; i++) widest = Math.max(widest, widths[i]);
  const key = (x: number, y: number, z: number) => (Math.floor(x / widest) + 512) + 1024 * (Math.floor(y / widest) + 512) + 1048576 * (Math.floor(z / widest) + 512);
  const seeds = new Map<number, number[]>(), members: number[][] = [], seedOf: number[] = [];
  let best = -1;
  // How far the nearest seed is, in widths, and which one that is.
  const close = (i: number) => {
    const x = P.getX(i), y = P.getY(i), z = P.getZ(i), width = widths[i], low = (t: number) => Math.floor((t - width) / widest), high = (t: number) => Math.floor((t + width) / widest);
    let least = Infinity;
    best = -1;
    for (let c = low(z); c <= high(z); c++) for (let b = low(y); b <= high(y); b++) for (let a = low(x); a <= high(x); a++) {
      const list = seeds.get(a + 512 + 1024 * (b + 512) + 1048576 * (c + 512));
      if (list) for (const s of list) {
        const o = seedOf[s], along = N[i * 3] * N[o * 3] + N[i * 3 + 1] * N[o * 3 + 1] + N[i * 3 + 2] * N[o * 3 + 2];
        if (along < .55 || Math.abs(F.getY(o) - F.getY(i)) > .05) continue;
        const far = Math.hypot(x - P.getX(o), y - P.getY(o), z - P.getZ(o)) / width * (1.5 - .5 * along);
        if (far < least) { least = far; best = s; }
      }
    }
    return least;
  };
  // Seeds spread evenly, then every corner joins the nearest of them.
  for (let k = 0, stride = 7919; k < count; k++) {
    while (count % stride === 0) stride++;
    const i = k * stride % count;
    if (close(i) < .95) continue;
    const spot = key(P.getX(i), P.getY(i), P.getZ(i)), list = seeds.get(spot);
    if (list) list.push(seedOf.length); else seeds.set(spot, [seedOf.length]);
    seedOf.push(i);
    members.push([]);
  }
  for (let i = 0; i < count; i++) { close(i); members[best].push(i); }

  const splats: Splat[] = [], bends: number[] = [], tones: number[] = [], spots: number[] = [], drifts: number[] = [], grains: number[] = [], pigments: number[] = [], basis = new Matrix4();
  for (const list of members) {
    if (!list.length) continue;
    const center = new Vector3(), m = list.length, mean = (of: (i: number) => number) => list.reduce((sum, i) => sum + of(i), 0) / m;
    n.set(0, 0, 0);
    for (const i of list) { center.add(v.fromBufferAttribute(P as never, i)); n.add(v.fromArray(N, i * 3)); }
    center.divideScalar(m); n.normalize();
    u.set(Math.abs(n.y) > .9 ? 1 : 0, Math.abs(n.y) > .9 ? 0 : 1, 0).cross(n).normalize(); w.crossVectors(n, u);
    // Lay it along the patch.
    let xx = 0, yy = 0, xy = 0;
    for (const i of list) { v.fromBufferAttribute(P as never, i).sub(center); const x = v.dot(u), y = v.dot(w); xx += x * x; yy += y * y; xy += x * y; }
    const turn = .5 * Math.atan2(2 * xy, xx - yy);
    u.multiplyScalar(Math.cos(turn)).addScaledVector(w, Math.sin(turn)).normalize(); w.crossVectors(n, u);
    const xs: number[] = [], ys: number[] = [], tilts: number[][] = [[], []], cell = mean(cellOf);
    for (const i of list) {
      v.fromBufferAttribute(P as never, i).sub(center); xs.push(v.dot(u)); ys.push(v.dot(w));
      d.fromArray(N, i * 3); const up = Math.max(.3, d.dot(n)); tilts[0].push(d.dot(u) / up); tilts[1].push(d.dot(w) / up);
    }
    // Wide enough for all of its corners, and to meet the next patch. On a
    // sharp edge, such as an eyelid, it would stick out as a flake.
    const spare = cell * (.6 - .18 * Math.min(1, 2.5 * mean(i => sharp[i])));
    let a = Math.max(...xs.map(Math.abs)) + spare, b = Math.max(...ys.map(Math.abs)) + spare;
    const reach = Math.max(1, ...xs.map((x, i) => Math.hypot((Math.abs(x) + .83 * spare) / a, (Math.abs(ys[i]) + .83 * spare) / b)));
    a *= reach; b *= reach;
    const lay = new Quaternion().setFromRotationMatrix(basis.makeBasis(u, w, n)), tint: [number, number, number] = [mean(i => C.getX(i)), mean(i => C.getY(i)), mean(i => C.getZ(i))], light = tint[0] + tint[1] + tint[2] + 1e-4;
    const [p0, p1] = slopes(xs, ys, tilts[0]), [r0, r1] = slopes(xs, ys, tilts[1]), most = .7 / Math.max(a, b);
    const color = slopes(xs, ys, list.map(i => (C.getX(i) + C.getY(i) + C.getZ(i)) / light)).map(k => limit(k, most));
    const shade = slopes(xs, ys, list.map(i => open.getX(i))).map(k => limit(k, most));
    bends.push(limit(p0, 1.2 / a), limit((p1 + r0) / 2, 1 / Math.max(a, b)), limit(r1, 1.2 / b), mean(i => open.getX(i)));
    tones.push(...color, ...shade);
    spots.push(...[0, 1, 2, 3].map(k => mean(i => study.getComponent(i, k))));
    // Across, down and from front to back, as the body lies in its painting.
    for (let k = 0; k < 3; k++) {
      let along = 0, span = 1e-9;
      const mid = spots[spots.length - 4 + k];
      for (const i of list) { const off = P.getComponent(i, k) - center.getComponent(k); along += off * (study.getComponent(i, k) - mid); span += off * off; }
      drifts.push(limit(along / (span * 1.05 + 1e-7), 8));
    }
    const first = list.reduce((best, i) => v.fromBufferAttribute(P as never, i).distanceToSquared(center) < v.fromBufferAttribute(P as never, best).distanceToSquared(center) ? i : best, list[0]);
    if (horn) grains.push(...[0, 1, 2, 3].map(k => horn.getComponent(first, k)));
    const splat: Splat = { p: center.toArray(), q: lay, s: [a, b, .12 * Math.min(a, b)], c: 0, rough: F.getY(first) };
    if (bind) {
      splat.parentWeight = mean(i => bind.getX(i));
      // How fast the share of the turn grows, along the new axes.
      d.set(0, 0, 0);
      for (const i of list) { q.fromBufferAttribute(R as never, i); d.addScaledVector(v.set(1, 0, 0).applyQuaternion(q), bind.getY(i) / m).addScaledVector(v.set(0, 1, 0).applyQuaternion(q), bind.getZ(i) / m); }
      splat.parentSlope = [d.dot(u), d.dot(w)];
    }
    splats.push(splat);
    pigments.push(...tint);
  }
  const shape = splatGeometry(splats), add = (name: string, size: number, values: number[]) => shape.setAttribute(name, new InstancedBufferAttribute(new Float32Array(values), size));
  add("pigment", 3, pigments);
  add("skinBend", 4, bends); add("skinTone", 4, tones); add("studyAt", 4, spots); add("studyDrift", 3, drifts);
  if (horn) add("hornGrain", 4, grains);
  return shape;
}

export const folkSplatVaryings = /* glsl */`
#ifdef FOLK_SPLAT
flat varying vec4 bendOfSkin, toneOfSkin, spotOfStudy;
flat varying vec3 driftOfStudy;
#endif
`;
export const folkSplatAttributes = /* glsl */`
#ifdef FOLK_SPLAT
attribute vec4 skinBend, skinTone, studyAt;
attribute vec3 studyDrift;
${folkSplatVaryings}
#endif
`;
export const folkSplatVertex = /* glsl */`
#ifdef FOLK_SPLAT
  bendOfSkin=skinBend; toneOfSkin=skinTone; spotOfStudy=studyAt; driftOfStudy=studyDrift;
#endif
`;
