// Works out how much of the ground each splat of a body sees past all the rest
// of that body (see src/groundLight.ts), for the fixture "Finer picture".
//   node tools/bake_ground.mjs
// The whole figure is looked at from many directions below, as it stands at rest.
// Whoever is first in the way of the ground hides it from those behind.
import { execFileSync } from "node:child_process";
import { existsSync, mkdirSync, readFileSync, renameSync, writeFileSync } from "node:fs";
import { dirname } from "node:path";
import { fileURLToPath } from "node:url";
import { gunzipSync, gzipSync } from "node:zlib";
import { Vector3 } from "three";
import { createServer } from "vite";
import { groundPath, shadePath } from "./model_path.mjs";
import { solid } from "./shade_bake.mjs";

const root = fileURLToPath(new URL("..", import.meta.url)), path = groundPath(root);
const looks = 96, sheet = 448;
const directions = Array.from({ length: looks }, (_, i) => {
  const y = -(i + .5) / looks, a = i * Math.PI * (3 - Math.sqrt(5)), r = Math.sqrt(1 - y * y);
  return new Vector3(r * Math.cos(a), y, r * Math.sin(a));
});

function seesGround({ across, readFacing }, parts, shade) {
  const middle = new Vector3(), low = new Vector3(Infinity, Infinity, Infinity), high = low.clone().negate(), v = new Vector3(), u = new Vector3(), w = new Vector3();
  for (const { at, count } of parts) for (let i = 0; i < count; i++) { v.fromArray(at, 3 * i); low.min(v); high.max(v); }
  middle.addVectors(low, high).multiplyScalar(.5);
  const reach = .5 * low.distanceTo(high) + .05, cell = 2 * reach / sheet, front = new Float32Array(sheet * sheet);
  for (const part of parts) {
    const known = shade[part.key]?.facing;
    part.facing = new Float64Array(3 * part.count); part.seen = new Float64Array(part.count); part.all = new Float64Array(part.count);
    for (let i = 0; i < part.count; i++) (known ? readFacing(known[2 * i], known[2 * i + 1], v).transformDirection(part.toRoot) : v.set(0, 0, 0)).toArray(part.facing, 3 * i);
  }
  for (const d of directions) {
    across(d, u, w);
    front.fill(-Infinity);
    for (const { at, axes, loose, count, near } of parts) if (near) for (let i = 0; i < count; i++) {
      if (loose[i]) continue;
      const x = at[3 * i] - middle.x, y = at[3 * i + 1] - middle.y, z = at[3 * i + 2] - middle.z;
      let uu = .2 * cell * cell, uw = 0, ww = uu;
      for (let k = 9 * i; k < 9 * i + 9; k += 3) {
        const pu = axes[k] * u.x + axes[k + 1] * u.y + axes[k + 2] * u.z, pw = axes[k] * w.x + axes[k + 1] * w.y + axes[k + 2] * w.z;
        uu += pu * pu; uw += pu * pw; ww += pw * pw;
      }
      const cu = x * u.x + y * u.y + z * u.z + reach, cw = x * w.x + y * w.y + z * w.z + reach, h = x * d.x + y * d.y + z * d.z;
      const area = uu * ww - uw * uw, iu = ww / area, iw = uu / area, io = -uw / area, ru = Math.sqrt(uu), rw = Math.sqrt(ww);
      const x1 = Math.min(sheet - 1, Math.floor((cu + ru) / cell)), y1 = Math.min(sheet - 1, Math.floor((cw + rw) / cell));
      for (let py = Math.max(0, Math.ceil((cw - rw) / cell - .5)); py <= y1; py++) for (let px = Math.max(0, Math.ceil((cu - ru) / cell - .5)); px <= x1; px++) {
        const ou = (px + .5) * cell - cu, ow = (py + .5) * cell - cw, to = py * sheet + px;
        if (h > front[to] && ou * ou * iu + 2 * ou * ow * io + ow * ow * iw <= 1) front[to] = h;
      }
    }
    for (const { at, count, facing, seen, all } of parts) for (let i = 0; i < count; i++) {
      const nx = facing[3 * i], ny = facing[3 * i + 1], nz = facing[3 * i + 2], much = nx * d.x + ny * d.y + nz * d.z;
      if (much <= 0) continue;
      // Step off the skin, and let its neighbours rise a little before it.
      const step = 1.2 * cell, x = at[3 * i] - middle.x + nx * step, y = at[3 * i + 1] - middle.y + ny * step, z = at[3 * i + 2] - middle.z + nz * step;
      const px = Math.floor((x * u.x + y * u.y + z * u.z + reach) / cell), py = Math.floor((x * w.x + y * w.y + z * w.z + reach) / cell);
      all[i] += much;
      if (px < 0 || py < 0 || px >= sheet || py >= sheet || front[py * sheet + px] <= x * d.x + y * d.y + z * d.z + cell * Math.min(3, .8 / Math.max(.2, much))) seen[i] += much;
    }
  }
  // Zero would say that nothing is known.
  return Object.fromEntries(parts.map(({ key, count, seen, all }) => [key, Uint8Array.from({ length: count }, (_, i) => all[i] ? Math.max(1, Math.round(255 * seen[i] / all[i])) : 255)]));
}

// Which way each splat looks is in the bake of the shade already.
async function bakeGround(load, log) {
  const module = await load("/src/bodyShade.ts"), { Figure } = await load("/src/figures.ts"), { bestiary } = await load("/src/bestiary.ts"), all = {};
  if (!existsSync(shadePath(root))) execFileSync(process.execPath, [root + "/tools/bake_shade.mjs"], { cwd: root, stdio: "inherit" });
  const shade = module.unpackShade(gunzipSync(readFileSync(shadePath(root))));
  for (const form of [undefined, ...bestiary.keys()]) {
    const start = Date.now(), fig = new Figure(form !== undefined, form ?? 0), seen = new Set(), parts = [];
    fig.root.updateMatrixWorld(true);
    for (const { mesh, key, near } of module.shadedParts(fig)) {
      if (seen.has(mesh.geometry)) continue;
      seen.add(mesh.geometry);
      parts.push({ ...solid({ mesh, frame: fig.root, key }), key, near, toRoot: fig.root.matrixWorld.clone().invert().multiply(mesh.matrixWorld) });
    }
    Object.assign(all, seesGround(module, parts, shade));
    log(`${form === undefined ? "fighter" : bestiary[form].species}: ${Date.now() - start} ms`);
  }
  return all;
}
if (process.argv[1] === fileURLToPath(import.meta.url) && !existsSync(path)) {
  const vite = await createServer({ root, logLevel: "error", appType: "custom", server: { middlewareMode: true, hmr: false, watch: null, ws: false } });
  await vite.ssrLoadModule("/src/rules/stableMath.ts");
  const bake = await bakeGround(file => vite.ssrLoadModule(file), console.log);
  const list = new TextEncoder().encode(JSON.stringify(Object.entries(bake).map(([key, { length }]) => [key, length])));
  const file = Buffer.concat([new Uint8Array(new Uint32Array([list.length]).buffer), list, ...Object.values(bake)]);
  mkdirSync(dirname(path), { recursive: true });
  writeFileSync(path + "." + process.pid, gzipSync(file, { level: 9 }));
  renameSync(path + "." + process.pid, path);
  process.exit();
}
