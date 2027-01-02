// Which recordings there should be, and which game they show.
import { createHash } from "node:crypto";
import { existsSync, readdirSync, readFileSync } from "node:fs";
import { resolve } from "node:path";
import { pathToFileURL } from "node:url";

const root = resolve(import.meta.dirname, "../..");
// Vite serves it, and copies it into a build. Git leaves it alone.
export const clipFolder = resolve(root, "public/encyclopedia");

// Each scene begins with its name, two spaces in.
export const sceneIds = () => [...readFileSync(resolve(root, "tools/encyclopedia/scenes.ts"), "utf8").matchAll(/^  "?([a-z-]+)"?: \{$/gm)].map(([, id]) => id);

// Nobody can read about these (see src/armbands.ts), so they aren't filmed
// unless someone asks for them by name.
const putAside = ["berserker-armbands"];
export const filmedIds = () => sceneIds().filter(id => !putAside.includes(id));
export const clipFiles = id => [".mp4", ".jpg", ".json"].map(ending => id + ending);
// A build leaves old takes behind: of those, and of entries that are gone.
export function strayClips(folder) {
  const wanted = new Set(filmedIds().flatMap(clipFiles));
  return existsSync(folder) ? readdirSync(folder).filter(file => /\.(mp4|jpg|json)$/.test(file) && !wanted.has(file)) : [];
}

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
export function staleIds(folder = clipFolder) {
  const stamp = sourceStamp();
  return filmedIds().filter(id => {
    const files = clipFiles(id).map(file => resolve(folder, file));
    return !files.every(existsSync) || JSON.parse(readFileSync(files[2], "utf8")).source !== stamp;
  });
}

// "node tools/encyclopedia/source.mjs" shares them out between four machines.
if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const shares = [[], [], [], []];
  staleIds().forEach((id, i) => shares[i % shares.length].push(id));
  console.log(JSON.stringify(shares.filter(share => share.length).map(share => share.join(" "))));
}
