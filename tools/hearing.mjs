import { createHash } from "node:crypto";
import { existsSync, mkdirSync, readFileSync, renameSync, writeFileSync } from "node:fs";
import { join } from "node:path";

// What the game hears speech with: Moonshine's smallest model for English that
// listens along (MIT licence, moonshine.ai). It is too large for the repository,
// so a build fetches it once. These hashes say that it is still the same one.
const from = "https://download.moonshine.ai/model/tiny-streaming-en/quantized_26_07_30/";
export const hearingFiles = {
  "adapter.ort": "22ecc949e146c49667fda28d102d4e30749a107dc88a396292aa8f277ef1347c",
  "cross_kv.ort": "143a36667b8d05fd9d04e8c337b7ee121f37ef299aea6b3d82bdb3d3401950b4",
  "decoder_kv.ort": "8852553f312adb6c9aa4d17418015049b30f412209ee569d336548c0044627de",
  "encoder.ort": "a8414e1a5dedf9f2093d7680601dd8a9b0433e7020260eafe0e370ead91134ca",
  "frontend.ort": "271a563251f11e6311949530f8025ed4d345c5d69d4ac1efa74093779927d636",
  "streaming_config.json": "74fe5ddebd63b17caf59e8a3b18c17547ff7bce1642050edbb1c3962674f8950",
  "tokenizer.bin": "6884b35fd6377d4c4d32336a0bc152f36b64d1e45b6503683cdc238250a8472d",
};
export const isHearing = (name, bytes) => createHash("sha256").update(bytes).digest("hex") === hearingFiles[name];

async function fetched(name) {
  for (let tries = 3; ; tries--) {
    try {
      const answer = await fetch(from + name);
      if (!answer.ok) throw Error(`${name}: ${answer.status}`);
      const bytes = Buffer.from(await answer.arrayBuffer());
      if (!isHearing(name, bytes)) throw Error(`${name} is not the file it was.`);
      return bytes;
    } catch (error) { if (tries <= 1) throw error; }
  }
}

// The folder that has them all.
export async function bringHearing(root) {
  const folder = join(root, "node_modules/.cache/montante/hearing");
  mkdirSync(folder, { recursive: true });
  await Promise.all(Object.keys(hearingFiles).map(async name => {
    const path = join(folder, name);
    if (existsSync(path) && isHearing(name, readFileSync(path))) return;
    const bytes = await fetched(name);
    // Several builds can do this at the same time.
    writeFileSync(path + "." + process.pid, bytes);
    renameSync(path + "." + process.pid, path);
  }));
  return folder;
}
