// Makes the pages for the game's old address, which send everybody on to the
// new one with their saved runs (see src/moving.ts):
//   node tools/build_forward.mjs <folder>
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { build } from "vite";

const from = resolve(import.meta.dirname, "../forward");
export async function forwardPage() {
  const [{ output: [{ code }] }] = await build({ configFile: false, logLevel: "error",
    build: { write: false, target: "es2020", lib: { entry: from + "/page.ts", formats: ["iife"], name: "forward" } } });
  const page = readFileSync(from + "/page.html", "utf8"), place = "/* page.ts */";
  if (!page.includes(place) || code.includes("</script")) throw Error("The script doesn't fit into the page.");
  return page.replace(place, () => code.trim());
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const folder = process.argv[2];
  if (!folder) throw Error("Which folder?");
  const page = await forwardPage();
  // GitHub shows the last one for every other address.
  for (const name of ["index.html", "qa/index.html", "404.html"]) {
    const path = resolve(folder, name);
    mkdirSync(dirname(path), { recursive: true });
    writeFileSync(path, page);
  }
}
