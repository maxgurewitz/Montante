// Cloudflare takes no file of more than 25 MiB. So the models are cut into
// parts, and this looks at everything that is about to be published:
//   node tools/file_sizes.mjs dist
import { existsSync, mkdirSync, readdirSync, readFileSync, renameSync, statSync, writeFileSync } from "node:fs";
import { basename, dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const MiB = 2 ** 20;
export const limit = 25 * MiB, worry = 20 * MiB, partSize = 8 * MiB;

// Cuts a file into equal parts that lie in a folder beside it, unless they are
// there already. Put together again they are the same file, to the byte.
export function cutUp(path, most = partSize) {
  const { size } = statSync(path), count = Math.max(1, Math.ceil(size / most)), step = Math.ceil(size / count);
  const folder = join(dirname(path), "parts"), name = basename(path, ".bin");
  const parts = Array.from({ length: count }, (_, i) => join(folder, `${name}-${i + 1}of${count}.bin`));
  const long = i => Math.min(size, (i + 1) * step) - i * step;
  if (parts.every((part, i) => existsSync(part) && statSync(part).size === long(i))) return parts;
  const whole = readFileSync(path);
  mkdirSync(folder, { recursive: true });
  for (const [i, part] of parts.entries()) {
    // Several builds can do this at the same time.
    writeFileSync(part + "." + process.pid, whole.subarray(i * step, (i + 1) * step));
    renameSync(part + "." + process.pid, part);
  }
  return parts;
}

export function bigFiles(folder, from = worry) {
  return readdirSync(folder, { recursive: true, withFileTypes: true }).filter(file => file.isFile())
    .map(file => join(file.parentPath, file.name)).map(path => ({ path, size: statSync(path).size }))
    .filter(({ size }) => size >= from).sort((a, b) => b.size - a.size);
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const folder = process.argv[2];
  if (!folder) throw Error("Which folder?");
  const [largest] = bigFiles(folder, 0), say = ({ path, size }) => `${path} has ${(size / MiB).toFixed(1)} MiB`;
  if (!largest) throw Error(`There is nothing in ${folder}.`);
  for (const file of bigFiles(folder)) {
    const over = file.size > limit;
    console.log(`::${over ? "error" : "warning"}::${say(file)}, and ${limit / MiB} is the most that can be hosted.`);
    if (over) process.exitCode = 1;
  }
  console.log("The largest file: " + say(largest));
}
