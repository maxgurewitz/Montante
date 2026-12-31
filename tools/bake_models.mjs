// Carves every model once and packs them into the files that the game downloads:
//   node tools/bake_models.mjs [--fresh]
// The build does this by itself. As long as no source has changed, the last
// files are used again.
import { existsSync, mkdirSync, readFileSync, renameSync, writeFileSync } from "node:fs";
import { dirname } from "node:path";
import { fileURLToPath } from "node:url";
import { createServer } from "vite";
import { modelPacker } from "./model_pack.mjs";
import { modelPacks, modelPath } from "./model_path.mjs";

const root = fileURLToPath(new URL("..", import.meta.url));
if (modelPacks.some(name => !existsSync(modelPath(root, name))) || process.argv.includes("--fresh")) {
  // The same modules that the tests load, with nothing baked yet.
  const vite = await createServer({ root, logLevel: "error", appType: "custom", server: { middlewareMode: true, hmr: false, watch: null, ws: false } });
  await vite.ssrLoadModule("/src/rules/stableMath.ts");
  const { freeze } = await vite.ssrLoadModule("/src/baked.ts"), { buildModels } = await vite.ssrLoadModule("/src/models.ts");
  for (const name of modelPacks) {
    const pack = await modelPacker(freeze), path = modelPath(root, name);
    buildModels(pack.add, name);
    mkdirSync(dirname(path), { recursive: true });
    // Several builds can do this at the same time.
    writeFileSync(path + "." + process.pid, pack.finish());
    renameSync(path + "." + process.pid, path);
  }
}
for (const path of modelPacks.map(name => modelPath(root, name))) console.log(`${path}: ${(readFileSync(path).length / 1e6).toFixed(1)} MB`);
process.exit();
