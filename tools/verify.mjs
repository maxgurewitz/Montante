// Checks the state machine around the game (src/ux) against everything that
// players, partners, servers and bad lines can do, with tla-ts. What can
// happen, and what must always be true, is in tests/ux.
// node tools/verify.mjs [studies] [game] [land] [computer] [phone]
import { spawn } from "node:child_process";
import { readFile, rm, writeFile } from "node:fs/promises";
import { availableParallelism } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";

const root = fileURLToPath(new URL("..", import.meta.url));
// Each check is about one page, and which one is a constant in its file.
const files = { alone: ["studies", "game", "land"], together: ["computer", "phone"] }, checks = Object.values(files).flat();
const asked = process.argv.slice(2), unknown = asked.find(name => !checks.includes(name));
if (unknown) throw Error(`There is no check "${unknown}", only ${checks.join(", ")}.`);

// The copy has to lie beside the original, as tla-ts follows its imports from there.
async function fileFor(page) {
  const [name] = Object.entries(files).find(([, pages]) => pages.includes(page)), beside = file => join(root, "tests/ux", file + ".tla.ts");
  const source = await readFile(beside(name), "utf8"), line = /^const page: string = "\w+";$/m, copy = beside("_" + page);
  if (!line.test(source)) throw Error(`tests/ux/${name}.tla.ts no longer says which page it is about.`);
  await writeFile(copy, source.replace(line, `const page: string = "${page}";`));
  return copy;
}
let failed = 0;
for (const name of asked.length ? asked : checks) {
  const file = await fileFor(name);
  try {
    let said = "";
    const check = spawn(join(root, "node_modules/.bin/tla"), [file, "-workers", String(availableParallelism()), "-difftrace"], { cwd: root });
    for (const stream of [check.stdout, check.stderr]) stream.on("data", text => {
      said += text;
      const far = /^Progress.*?([\d,]+) distinct states found.*?([\d,]+) states left/m.exec(text);
      if (far) console.log(`${name}: ${far[1]} states so far, ${far[2]} of them still to look into`);
    });
    const code = await new Promise((done, fail) => { check.on("error", fail).on("close", done); });
    // The full trace names every step, and what changed with it.
    if (code) { failed++; console.log(said); }
    const count = said.match(/(\d+) distinct states found, 0 states left/)?.[1], time = said.match(/Finished in (.+?) at/)?.[1];
    if (!code && !count) { failed++; console.log(said); }
    console.log(code || !count ? `${name}: FAILED` : `${name}: every promise holds in all ${(+count).toLocaleString("en")} states (${time})`);
  } finally { await rm(file); }
}
process.exitCode = failed ? 1 : 0;
