// Carves every model once and packs them for the game to download:
//   node tools/bake_models.mjs [--fresh]
// The build does this by itself. As long as no source has changed, the last
// file is used again.
import { existsSync, mkdirSync, readFileSync, renameSync, writeFileSync } from "node:fs";
import { dirname } from "node:path";
import { fileURLToPath } from "node:url";
import { createServer } from "vite";
import { bundle, compress, modelPacker } from "./model_pack.mjs";
import { modelPath } from "./model_path.mjs";

const root = fileURLToPath(new URL("..", import.meta.url)), path = modelPath(root);
if (!existsSync(path) || process.argv.includes("--fresh")) {
  // The same modules that the tests load, with nothing baked yet.
  const vite = await createServer({ root, logLevel: "error", appType: "custom", server: { middlewareMode: true, hmr: false, watch: null, ws: false } });
  await vite.ssrLoadModule("/src/rules/stableMath.ts");
  const { freeze } = await vite.ssrLoadModule("/src/baked.ts"), { buildModels } = await vite.ssrLoadModule("/src/models.ts");
  const pack = await modelPacker(freeze);
  buildModels(pack.add);
  const packed = bundle(await compress(pack.finish()));
  mkdirSync(dirname(path), { recursive: true });
  // Several builds can do this at the same time.
  writeFileSync(path + "." + process.pid, packed);
  renameSync(path + "." + process.pid, path);
}
console.log(`${path}: ${(readFileSync(path).length / 1e6).toFixed(1)} MB, with everything in it twice`);
process.exit();
