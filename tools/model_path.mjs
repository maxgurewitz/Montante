import { createHash } from "node:crypto";
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";

// Where the baked models of the present sources are, or would be. This is
// apart from bake_models.mjs, because Vite runs its config again in there.
export const modelPath = root => sourcePath(root, "models", ["bake_models.mjs", "model_pack.mjs", "model_path.mjs"]);
// The same for the shade that is baked on bodies.
export const shadePath = root => sourcePath(root, "shade", ["bake_shade.mjs", "shade_bake.mjs", "model_path.mjs"]);
// And for how much of the ground each bit of a body sees.
export const groundPath = root => sourcePath(root, "ground", ["bake_ground.mjs", "shade_bake.mjs", "model_path.mjs"]);
function sourcePath(root, kind, tools) {
  const hash = createHash("sha256"), add = path => hash.update(path).update(readFileSync(join(root, path)));
  for (const name of readdirSync(join(root, "src"), { recursive: true, encoding: "utf8" }).map(name => name.replaceAll("\\", "/")).sort())
    if (/\.(ts|json|b64)$/.test(name) || name === "heroFace.bin") add("src/" + name);
  for (const name of tools) add("tools/" + name);
  for (const used of ["three", "meshoptimizer"]) add(`node_modules/${used}/package.json`);
  return join(root, "node_modules/.cache/montante", `${kind}-${hash.digest("hex").slice(0, 16)}.bin`);
}
