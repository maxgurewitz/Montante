import { availableParallelism } from "node:os";
import { fileURLToPath } from "node:url";
import { isMainThread, parentPort, Worker } from "node:worker_threads";
import { Matrix4, Quaternion, Vector3 } from "three";
import { createServer } from "vite";

// Works out how the parts of a body shade themselves (see src/bodyShade.ts).
// The part is looked at from many directions all around it. Whatever can't be
// seen from there is in the shade of a sun that stands there.
const looks = 256, sheet = 320;
const directions = Array.from({ length: looks / 2 }, (_, i) => {
  // Half of them, as the picture from behind shows the opposite ones.
  const y = 1 - (2 * i + 1) / looks, a = i * Math.PI * (3 - Math.sqrt(5)), r = Math.sqrt(1 - y * y);
  return new Vector3(r * Math.cos(a), y, r * Math.sin(a));
});
const median = values => values.toSorted((a, b) => a - b)[values.length >> 1] ?? 0;

// The splats of a mesh in the space of `frame`. Light goes through loose hair
// and feathers, so those stand in nobody's way. Nor do eyes, which have to be seen.
export function solid({ mesh, frame, key = "" }) {
  const { center, radii, rotation, finish } = mesh.geometry.attributes, { count } = center, turn = frame.matrixWorld.clone().invert().multiply(mesh.matrixWorld);
  const at = new Float64Array(3 * count), axes = new Float64Array(9 * count), q = new Quaternion(), v = new Vector3();
  for (let i = 0; i < count; i++) {
    v.fromBufferAttribute(center, i).applyMatrix4(turn).toArray(at, 3 * i);
    q.fromBufferAttribute(rotation, i).normalize();
    for (let k = 0; k < 3; k++) {
      const size = radii.getComponent(i, k), scale = turn.getMaxScaleOnAxis();
      v.set(+(k === 0), +(k === 1), +(k === 2)).applyQuaternion(q).transformDirection(turn).multiplyScalar(size * scale).toArray(axes, 9 * i + 3 * k);
    }
  }
  const loose = Uint8Array.from({ length: count }, (_, i) => [-1, -6].includes(finish.getX(i)) || finish.getX(i) < -8.5 ? 1 : 0);
  // The locks of a fighter. Their faces and their hair are told apart like this.
  const locks = Uint8Array.from({ length: count }, (_, i) => key.startsWith("fighter/hair/") || key.startsWith("fighter/head/") && finish.getY(i) > .9 ? 1 : 0);
  return { at, axes, loose, locks, count, turn: turn.elements };
}

// `solids` stand in the way, and `receivers` get shaded. All are in one space.
function shadeGroup({ readFacing, writeFacing, across, shadeSides }, solids, receivers) {
  let reach = 0;
  for (const r of receivers) { r.turn = new Matrix4().fromArray(r.turn); r.back = r.turn.clone().invert(); }
  const middle = new Vector3(), low = new Vector3(Infinity, Infinity, Infinity), high = low.clone().negate(), v = new Vector3();
  for (const { at, count } of solids) for (let i = 0; i < count; i++) { v.fromArray(at, 3 * i); low.min(v); high.max(v); }
  middle.addVectors(low, high).multiplyScalar(.5);
  reach = .5 * low.distanceTo(high) + .02;
  const cell = 2 * reach / sheet, grain = median(solids.flatMap(({ axes, count }) => Array.from({ length: count }, (_, i) => Math.hypot(axes[9 * i], axes[9 * i + 1], axes[9 * i + 2]))));
  const step = .6 * cell + .4 * Math.min(grain, .02) + .001;
  const front = new Float32Array(sheet * sheet), back = new Float32Array(sheet * sheet), u = new Vector3(), w = new Vector3();

  // Where each of them looks. A flat splat knows that but for the side.
  for (const r of receivers) {
    r.seen = new Uint8Array(r.count * looks);
    r.flat = new Float64Array(3 * r.count);
    r.open = new Float64Array(3 * r.count);
    for (let i = 0; i < r.count; i++) {
      const size = k => Math.hypot(r.axes[9 * i + 3 * k], r.axes[9 * i + 3 * k + 1], r.axes[9 * i + 3 * k + 2]), [a, b, c] = [size(0), size(1), size(2)];
      if (c < .45 * Math.min(a, b)) for (let k = 0; k < 3; k++) r.flat[3 * i + k] = r.axes[9 * i + 6 + k] / c;
    }
  }
  const draw = (bald = false) => directions.forEach((d, look) => {
    across(d, u, w);
    front.fill(-Infinity); back.fill(Infinity);
    for (const { at, axes, loose, locks, count } of solids) for (let i = 0; i < count; i++) {
      if (loose[i] || bald && locks[i]) continue;
      const x = at[3 * i] - middle.x, y = at[3 * i + 1] - middle.y, z = at[3 * i + 2] - middle.z;
      let uu = 0, uw = 0, ww = 0, du = 0, dw = 0;
      for (let k = 9 * i; k < 9 * i + 9; k += 3) {
        const a = axes[k], b = axes[k + 1], c = axes[k + 2], pu = a * u.x + b * u.y + c * u.z, pw = a * w.x + b * w.y + c * w.z, pd = a * d.x + b * d.y + c * d.z;
        uu += pu * pu; uw += pu * pw; ww += pw * pw; du += pd * pu; dw += pd * pw;
      }
      const cu = x * u.x + y * u.y + z * u.z, cw = x * w.x + y * w.y + z * w.z, depth = x * d.x + y * d.y + z * d.z;
      // A little wider than it is, so that no light falls between two of them.
      uu += .2 * cell * cell; ww += .2 * cell * cell;
      const area = uu * ww - uw * uw, iu = ww / area, iw = uu / area, io = -uw / area, ru = Math.sqrt(uu), rw = Math.sqrt(ww);
      const su = du * iu + dw * io, sw = du * io + dw * iw;
      const x1 = Math.min(sheet - 1, Math.floor((cu + ru + reach) / cell)), y1 = Math.min(sheet - 1, Math.floor((cw + rw + reach) / cell));
      for (let py = Math.max(0, Math.ceil((cw - rw + reach) / cell - .5)); py <= y1; py++) for (let px = Math.max(0, Math.ceil((cu - ru + reach) / cell - .5)); px <= x1; px++) {
        const ou = (px + .5) * cell - reach - cu, ow = (py + .5) * cell - reach - cw;
        if (ou * ou * iu + 2 * ou * ow * io + ow * ow * iw > 1) continue;
        const h = depth + su * ou + sw * ow, to = py * sheet + px;
        if (h > front[to]) front[to] = h;
        if (h < back[to]) back[to] = h;
      }
    }
    for (const { at, count, seen, flat, open, known } of receivers) for (let i = 0; i < count; i++) for (const side of [1, -1]) {
      const from = known ?? flat;
      let nx = from[3 * i], ny = from[3 * i + 1], nz = from[3 * i + 2];
      const facing = nx * d.x + ny * d.y + nz * d.z;
      if (known ? facing * side < -.05 : false) continue;
      // The side of a flat one is not known at first: take the one that looks there.
      const flip = !known && facing * side < 0 ? -step : step;
      const x = at[3 * i] - middle.x + nx * flip, y = at[3 * i + 1] - middle.y + ny * flip, z = at[3 * i + 2] - middle.z + nz * flip;
      const h = x * d.x + y * d.y + z * d.z, pu = (x * u.x + y * u.y + z * u.z + reach) / cell - .5, pw = (x * w.x + y * w.y + z * w.z + reach) / cell - .5;
      const fu = Math.floor(pu), fw = Math.floor(pw);
      // The more it lies along the light, the more its neighbors rise before it.
      const slack = step + cell * Math.min(3, .8 / Math.max(.2, Math.abs(known ? facing : 1)));
      let lit = 0;
      for (let k = 0; k < 4; k++) {
        const px = fu + (k & 1), py = fw + (k >> 1), share = (k & 1 ? pu - fu : 1 - pu + fu) * (k >> 1 ? pw - fw : 1 - pw + fw);
        if (px < 0 || py < 0 || px >= sheet || py >= sheet) { lit += share; continue; }
        const to = py * sheet + px;
        if (side > 0 ? front[to] <= h + slack : back[to] >= h - slack) lit += share;
      }
      seen[i * looks + 2 * look + (side < 0 ? 1 : 0)] = Math.round(255 * lit);
      if (!known) { const much = lit * (flat[3 * i] || flat[3 * i + 1] || flat[3 * i + 2] ? Math.abs(facing) : 1) * side; open[3 * i] += much * d.x; open[3 * i + 1] += much * d.y; open[3 * i + 2] += much * d.z; }
    }
  });
  draw();
  for (const r of receivers) {
    r.facing = new Uint8Array(2 * r.count);
    r.known = new Float64Array(3 * r.count);
    for (let i = 0; i < r.count; i++) {
      const out = new Vector3().fromArray(r.open, 3 * i), n = new Vector3().fromArray(r.flat, 3 * i);
      if (!n.lengthSq()) n.copy(out.lengthSq() > 1e-9 ? out.normalize() : new Vector3(0, 1, 0));
      else if (n.dot(out) < 0) n.negate();
      // The numbers are in the space of the mesh, and the picture in that of the bone.
      const code = writeFacing(n.transformDirection(r.back));
      // All zeros would say that nothing was baked.
      if (!code[0] && !code[1]) code[0] = 1;
      r.facing.set(code, 2 * i);
      readFacing(code[0], code[1], n).transformDirection(r.turn).toArray(r.known, 3 * i);
    }
    r.seen.fill(0);
  }
  draw();

  const n = new Vector3(), a = new Vector3(), b = new Vector3(), d = new Vector3();
  const horizons = r => {
    const sides = new Uint8Array(shadeSides * r.count), local = directions.map(dir => dir.clone().transformDirection(r.back));
    const rises = new Float64Array(looks), turns = new Float64Array(looks), lit = new Float64Array(looks);
    for (let i = 0; i < r.count; i++) {
      readFacing(r.facing[2 * i], r.facing[2 * i + 1], n);
      across(n, a, b);
      let many = 0;
      for (let k = 0; k < looks; k++) {
        d.copy(local[k >> 1]).multiplyScalar(k & 1 ? -1 : 1);
        const rise = d.dot(n);
        if (rise <= .02) continue;
        rises[many] = rise; turns[many] = Math.atan2(d.dot(b), d.dot(a)); lit[many++] = r.seen[i * looks + k] / 255;
      }
      const order = Array.from({ length: many }, (_, k) => k).sort((x, y) => rises[x] - rises[y]);
      for (let side = 0; side < shadeSides; side++) {
        const middleTurn = side * 2 * Math.PI / shadeSides;
        // Walk up from level, and take the height that agrees best with what
        // can be seen: shade below it and sun above.
        let wrong = 0, best = 0, least = 0, last = 0;
        for (const k of order) {
          const off = Math.cos(turns[k] - middleTurn), weight = Math.max(0, (off - .68) / .32) + (rises[k] > .96 ? .15 : 0);
          if (!weight) continue;
          wrong += weight * (2 * lit[k] - 1);
          if (wrong < least - 1e-9) { least = wrong; best = rises[k]; last = 1; }
          else if (last) { best = .5 * (best + rises[k]); last = 0; }
        }
        sides[i * shadeSides + side] = Math.round(255 * Math.min(1, best));
      }
    }
    return sides;
  };
  const shade = receivers.map(horizons);
  // Locks that hang over a face are no brim of a helmet. Under one as dense as
  // that the brow is dark and the mouth bright, as if the light came from below.
  if (solids.some(({ locks }) => locks.includes(1))) {
    for (const r of receivers) r.seen.fill(0);
    draw(true);
    receivers.forEach((r, which) => {
      const bare = horizons(r), sides = shade[which];
      for (let i = 0; i < r.count; i++) if (!r.locks[i]) for (let k = i * shadeSides; k < (i + 1) * shadeSides; k++) sides[k] = Math.round(bare[k] + .3 * Math.max(0, sides[k] - bare[k]));
    });
  }
  return receivers.map((r, which) => {
    const sides = shade[which];
    // Some sunlight always comes through hair.
    for (let i = 0; i < r.count; i++) if (r.loose[i]) for (let k = 0; k < shadeSides; k++) sides[i * shadeSides + k] *= .6;
    lift(r, sides, shadeSides, Math.max(.004, 2.5 * Math.min(grain, .02)));
    const lower = new Uint8Array(4 * r.count), upper = new Uint8Array(4 * r.count);
    for (let i = 0; i < r.count; i++) for (let k = 0; k < 4; k++) { lower[4 * i + k] = sides[8 * i + k]; upper[4 * i + k] = sides[8 * i + 4 + k]; }
    return { facing: r.facing, low: lower, high: upper };
  });
}

// Here and there a splat lies just below its neighbors, and would be a black
// speck among them. It takes the shade of the nearest one that sees the sky.
function lift({ at, count, facing }, sides, size, cell) {
  const buried = Uint8Array.from({ length: count }, (_, i) => {
    let sum = 0;
    for (let k = 0; k < size; k++) sum += (sides[i * size + k] / 255) ** 2;
    return sum / size > .82 ? 1 : 0;
  });
  const cells = new Map(), place = i => [0, 1, 2].map(k => Math.floor(at[3 * i + k] / cell)), name = (x, y, z) => `${x}/${y}/${z}`;
  for (let i = 0; i < count; i++) {
    const key = name(...place(i)), known = cells.get(key);
    if (known) known.push(i); else cells.set(key, [i]);
  }
  const taken = [];
  for (let i = 0; i < count; i++) {
    if (!buried[i]) continue;
    const [x, y, z] = place(i);
    let near = -1, least = cell * cell, open = 0, all = 0;
    for (let a = -1; a < 2; a++) for (let b = -1; b < 2; b++) for (let c = -1; c < 2; c++) for (const j of cells.get(name(x + a, y + b, z + c)) ?? []) {
      const far = (at[3 * i] - at[3 * j]) ** 2 + (at[3 * i + 1] - at[3 * j + 1]) ** 2 + (at[3 * i + 2] - at[3 * j + 2]) ** 2;
      if (j === i || far > cell * cell) continue;
      all++;
      if (buried[j]) continue;
      open++;
      if (far < least) { least = far; near = j; }
    }
    if (near >= 0 && open > .45 * all) taken.push([i, near]);
  }
  for (const [i, from] of taken) {
    sides.copyWithin(i * size, from * size, (from + 1) * size);
    facing.copyWithin(2 * i, 2 * from, 2 * from + 2);
  }
}

// The groups share nothing, so each core takes the largest that is left.
export async function bakeFigure(module, fig) {
  const groups = new Map(), jobs = [], bake = {};
  fig.root.updateMatrixWorld(true);
  for (const part of module.shadedParts(fig)) {
    if (!groups.has(part.group)) groups.set(part.group, []);
    groups.get(part.group).push(part);
  }
  for (const parts of groups.values()) {
    const frame = parts[0].mesh.parent, solids = parts.filter(({ near }) => near).map(({ mesh, key }) => solid({ mesh, frame, key }));
    // One shape can be listed twice, as itself and as its own near level.
    const seen = new Set(), fresh = parts.filter(({ mesh: { geometry } }) => !seen.has(geometry) && seen.add(geometry));
    jobs.push({ keys: fresh.map(({ key }) => key), solids, receivers: fresh.map(({ mesh, key }) => solid({ mesh, frame, key })) });
  }
  const work = ({ solids, receivers }) => solids.concat(receivers).reduce((sum, { count }) => sum + count, 0);
  jobs.sort((a, b) => work(b) - work(a));
  await Promise.all(Array.from({ length: Math.min(jobs.length, availableParallelism()) }, async () => {
    const worker = new Worker(new URL(import.meta.url));
    for (let job; (job = jobs.shift());) {
      worker.postMessage(job);
      const shades = await new Promise((done, fail) => { worker.once("message", done); worker.once("error", fail); });
      job.keys.forEach((key, i) => { bake[key] = shades[i]; });
    }
    await worker.terminate();
  }));
  return Object.fromEntries(Object.entries(bake).sort(([a], [b]) => a < b ? -1 : 1));
}
if (!isMainThread && parentPort) {
  const vite = await createServer({ root: fileURLToPath(new URL("..", import.meta.url)), configFile: false, logLevel: "error", appType: "custom", optimizeDeps: { noDiscovery: true }, server: { middlewareMode: true, hmr: false, watch: null, ws: false } });
  const module = await vite.ssrLoadModule("/src/bodyShade.ts");
  parentPort.on("message", ({ solids, receivers }) => parentPort.postMessage(shadeGroup(module, solids, receivers)));
}
