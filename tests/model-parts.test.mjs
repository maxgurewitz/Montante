import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { basename, join } from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";
import { gzipSync } from "node:zlib";
import { createServer } from "vite";
import { cutUp, limit, partSize } from "../tools/file_sizes.mjs";

const tool = fileURLToPath(new URL("../tools/file_sizes.mjs", import.meta.url));
function folder(t) { const path = mkdtempSync(join(tmpdir(), "parts-")); t.after(() => rmSync(path, { recursive: true })); return path; }
const noise = length => { let seed = 1; return Uint8Array.from({ length }, () => (seed = seed * 16807 % 2147483647) & 255); };

test("the parts of a file are small, and make up the whole again", t => {
  const path = join(folder(t), "abc"), whole = Buffer.from(noise(10_001));
  for (const most of [1000, 3333, 10_001, partSize]) {
    const files = cutUp(whole, path, "models", most), parts = files.map(part => readFileSync(part));
    // The build adds a hash of what is in it. Anything else would only get in the way.
    assert.ok(files.every(file => /^models(-\dof\d+|-\d+of\d+)?\.bin$/.test(basename(file))));
    assert.equal(parts.length, Math.ceil(whole.length / most));
    assert.ok(parts.every(({ length }) => length > 0 && length <= most));
    assert.ok(Buffer.concat(parts).equals(whole));
  }
  assert.ok(partSize < limit / 2);
});

test("the game joins the parts in order, asks again for a lost one and does without them when it stays away", async t => {
  const server = await createServer({ server: { middlewareMode: true, hmr: false, ws: false, watch: null }, appType: "custom" });
  t.after(() => server.close());
  const { canUndo, gather } = await server.ssrLoadModule("/src/modelPack.ts");
  const whole = noise(50_000), packed = gzipSync(whole), parts = [0, 1, 2].map(i => packed.subarray(i * 20_000, (i + 1) * 20_000));
  const asked = [0, 0, 0];
  let lost = () => false;
  t.mock.method(globalThis, "fetch", async url => {
    const i = +url;
    asked[i]++;
    // The first part is the last to arrive.
    await new Promise(done => setTimeout(done, 20 * (3 - i)));
    return lost(i) ? new Response("", { status: 404 }) : new Response(parts[i]);
  });
  const seen = [];
  assert.deepEqual(await gather([["0", "1", "2"]], "gzip", bytes => seen.push(bytes)), [whole]);
  assert.equal(seen.at(-1), packed.length);
  assert.deepEqual(asked, [1, 1, 1]);

  lost = i => i === 1 && asked[1] === 2;
  assert.deepEqual(await gather([["0", "1", "2"]], "gzip", () => {}), [whole]);
  assert.deepEqual(asked, [2, 3, 2]);

  lost = i => i === 1;
  await assert.rejects(gather([["0", "1", "2"]], "gzip", () => {}));

  // Packs arrive in any order, and come back in theirs.
  lost = () => false;
  const other = noise(100).reverse(), small = gzipSync(other);
  parts.push(small); asked.push(0);
  assert.deepEqual(await gather([["3"], ["0", "1", "2"]], "gzip", () => {}), [other, whole]);
  assert.ok(canUndo("gzip") && !canUndo("something else"));
});

test("a folder with a file that can't be hosted is refused", t => {
  const path = folder(t), check = () => execFileSync(process.execPath, [tool, path], { encoding: "utf8", stdio: "pipe" });
  mkdirSync(join(path, "music"));
  writeFileSync(join(path, "music/long.mp3"), Buffer.alloc(limit - 1));
  assert.match(check(), /::warning::.*long\.mp3/);
  writeFileSync(join(path, "music/long.mp3"), Buffer.alloc(limit + 1));
  assert.throws(check, ({ status, stdout }) => status === 1 && /::error::.*long\.mp3/.test(stdout));
  writeFileSync(join(path, "music/long.mp3"), "short");
  assert.doesNotMatch(check(), /::/);
});
