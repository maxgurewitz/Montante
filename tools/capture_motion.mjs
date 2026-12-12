// Only the temporary local server exposes the recording hook.
import { writeFile } from "node:fs/promises";
import { execFileSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import { createServer } from "vite";
import { chromium } from "playwright-core";

const output = process.argv[2];
if (!output) throw Error("Usage: pnpm study:wheel <output.json>");
const root = fileURLToPath(new URL("../", import.meta.url));
const server = await createServer({
  root, logLevel: "error", server: { host: "127.0.0.1", port: 0, hmr: false },
  plugins: [{
    name: "qa-motion-capture",
    transform(code, id) {
      if (id !== root + "src/main.ts") return;
      return code + `
import { sampleWheel } from "/tools/sample_wheel.mjs";
export async function recordWheel() {
  await combatReady;
  renderer.setAnimationLoop(null);
  reset();
  wheelControl.checked = true;
  controls.reset();
  ui("playing");
  clock = 3;
  player.set(7.5, 0, 8);
  fairy.reset(player);
  trees.update(player);
  updateGround(player.x, player.z);
  cameraYaw = hero.root.rotation.y = 0;
  camera.position.copy(player).add(new T.Vector3(0, 8, 7));
  camera.lookAt(player);
  camera.updateMatrixWorld();
  side = 1;
  velocity.set(0, 0);
  const tick = () => { clock += 1 / 120; updateHero(1 / 120); };
  for (let i = 0; i < 5; i++) tick();
  return sampleWheel(hero, player.clone(), camera, tick, strike, () => swing);
}`;
    },
  }],
});
let browser;
try {
  await server.listen();
  browser = await chromium.launch(process.env.CHROME_PATH
    ? { executablePath: process.env.CHROME_PATH } : { channel: "chrome" });
  const page = await browser.newPage({ viewport: { width: 670, height: 800 } });
  await page.goto(server.resolvedUrls.local[0]);
  const take = await page.evaluate(async () => (await import("/src/main.ts")).recordWheel());
  try { take.revision = execFileSync("git", ["describe", "--always", "--dirty"], { cwd: root, encoding: "utf8" }).trim(); }
  catch { /* A source archive can be sampled without Git metadata. */ }
  await writeFile(output, JSON.stringify(take) + "\n");
  console.log(`Saved ${take.frames.length} frames to ${output}`);
} finally {
  await browser?.close();
  await server.close();
}
