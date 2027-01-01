// Works out how the fighter and the beasts shade themselves (see src/bodyShade.ts).
// Runs by itself with a build, and with the first page of a dev server:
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
  const { Figure } = await vite.ssrLoadModule("/src/figures.ts");
  const { bestiary, isFolk } = await vite.ssrLoadModule("/src/bestiary.ts"), module = await vite.ssrLoadModule("/src/bodyShade.ts"), bake = {};
  // The folk wear a skin of their own (see src/folkSplats.ts), which takes no shade yet.
  const beasts = [...bestiary.keys()].filter(form => !isFolk(form)).map(form => new Figure(true, form));
  for (const fig of [new Figure(false, 0), ...beasts]) {
    const start = Date.now(), made = await bakeFigure(module, fig);
    Object.assign(bake, made);
    console.log(`${fig.beast ? bestiary[fig.form].species : "fighter"}: ${Object.values(made).reduce((sum, { facing }) => sum + facing.length / 2, 0)} splats in ${Date.now() - start} ms`);
  }
  mkdirSync(dirname(path), { recursive: true });
  writeFileSync(path + "." + process.pid, gzipSync(module.packShade(bake), { level: 9 }));
  renameSync(path + "." + process.pid, path);
}
console.log(`${path}: ${(readFileSync(path).length / 1e6).toFixed(2)} MB`);
process.exit();
