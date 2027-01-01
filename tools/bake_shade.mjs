// Works out how the fighter and the Minotaur shade themselves, for the fixture
// of the shadows on bodies:
//   node tools/bake_shade.mjs [--fresh]
// As long as no source has changed, the last file is used again.
import { existsSync, mkdirSync, readFileSync, renameSync, writeFileSync } from "node:fs";
import { dirname } from "node:path";
import { fileURLToPath } from "node:url";
import { gzipSync } from "node:zlib";
import { createServer } from "vite";
import { shadePath } from "./model_path.mjs";
import { bakeFigure } from "./shade_bake.mjs";

const root = fileURLToPath(new URL("..", import.meta.url)), path = shadePath(root);
if (!existsSync(path) || process.argv.includes("--fresh")) {
  const vite = await createServer({ root, logLevel: "error", appType: "custom", server: { middlewareMode: true, hmr: false, watch: null, ws: false } });
  await vite.ssrLoadModule("/src/rules/stableMath.ts");
  const { Figure } = await vite.ssrLoadModule("/src/figures.ts"), { RidingOutfit } = await vite.ssrLoadModule("/src/ridingOutfit.ts");
  const module = await vite.ssrLoadModule("/src/bodyShade.ts"), bake = {};
  for (const fig of [new Figure(false, 0), new Figure(true, 0)]) {
    if (!fig.beast) fig.outfit = new RidingOutfit(fig);
    const start = Date.now(), made = await bakeFigure(module, fig);
    Object.assign(bake, made);
    console.log(`${fig.beast ? "Minotaur" : "fighter"}: ${Object.values(made).reduce((sum, { facing }) => sum + facing.length / 2, 0)} splats in ${Date.now() - start} ms`);
  }
  mkdirSync(dirname(path), { recursive: true });
  writeFileSync(path + "." + process.pid, gzipSync(module.packShade(bake), { level: 9 }));
  renameSync(path + "." + process.pid, path);
}
console.log(`${path}: ${(readFileSync(path).length / 1e6).toFixed(2)} MB`);
process.exit();
