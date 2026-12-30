// Which recordings there should be, and which game they show.
import { createHash } from "node:crypto";
import { existsSync, readdirSync, readFileSync } from "node:fs";
import { resolve } from "node:path";
import { pathToFileURL } from "node:url";

const root = resolve(import.meta.dirname, "../..");
// Vite serves it, and copies it into a build. Git leaves it alone.
export const clipFolder = resolve(root, "public/encyclopedia");

const sceneText = () => readFileSync(resolve(root, "tools/encyclopedia/scenes.ts"), "utf8");
// Each scene begins with its name and ends with a brace, two spaces in.
const sceneBlocks = () => new Map([...sceneText().matchAll(/^  "?([a-z-]+)"?: \{\n[^]*?^  \},$/gm)].map(([text, id]) => [id, text]));
export const sceneIds = () => [...sceneBlocks().keys()];
const digest = text => createHash("sha256").update(text).digest("hex").slice(0, 16);
export const sceneStamp = id => digest(sceneBlocks().get(id));

// Everything that a recording could show. The page around it, the words and the
// music can change without a new take.
const unseen = /^src\/(.*\.(css|mp3|txt)$|encyclopedia\/(view|overlay|entries)\.ts$)/;
export function sourceStamp() {
  const hash = createHash("sha256");
  for (const folder of ["src", "tools/encyclopedia"])
    for (const name of readdirSync(resolve(root, folder), { recursive: true, withFileTypes: true })
      .filter(f => f.isFile()).map(f => resolve(f.parentPath, f.name).slice(root.length + 1).replaceAll("\\", "/")).filter(f => !unseen.test(f)).sort())
      hash.update(name).update(readFileSync(resolve(root, name)));
  for (const name of ["tools/qa/game.mjs", "pnpm-lock.yaml"]) hash.update(readFileSync(resolve(root, name)));
  return hash.digest("hex").slice(0, 16);
}

// The entries whose recording is missing from this folder or shows another game.
// With `urgent`, only those that have none or whose own scene was rewritten.
export function staleIds(folder = clipFolder, urgent = false) {
  const stamp = sourceStamp();
  return sceneIds().filter(id => {
    const files = [".mp4", ".jpg", ".json"].map(ending => resolve(folder, id + ending));
    if (!files.every(existsSync)) return true;
    const { source, scene } = JSON.parse(readFileSync(files[2], "utf8"));
    return urgent ? scene !== sceneStamp(id) : source !== stamp;
  });
}

// "node tools/encyclopedia/source.mjs [--urgent]" lists them for the workflow.
if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href)
  console.log(JSON.stringify(staleIds(clipFolder, process.argv.includes("--urgent"))));
