import { createHash } from "node:crypto";
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";

// The models are in two files. Only the study of the new looks asks for the
// second, so nobody else has to wait for those.
export const modelPacks = ["game", "looks"];
// Where the baked models of the present sources are, or would be. This is
// apart from bake_models.mjs, because Vite runs its config again in there.
export function modelPath(root, pack = "game") {
  const hash = createHash("sha256"), add = path => hash.update(path).update(readFileSync(join(root, path)));
  for (const name of readdirSync(join(root, "src"), { recursive: true, encoding: "utf8" }).map(name => name.replaceAll("\\", "/")).sort())
    if (/\.(ts|json|b64)$/.test(name)) add("src/" + name);
  for (const name of ["bake_models.mjs", "model_pack.mjs", "model_path.mjs"]) add("tools/" + name);
  for (const used of ["three", "meshoptimizer"]) add(`node_modules/${used}/package.json`);
  return join(root, "node_modules/.cache/montante", `models-${hash.digest("hex").slice(0, 16)}-${pack}.bin`);
}
