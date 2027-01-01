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
import { destroy } from "/src/rules/ecs.ts";
import { Runner, Study } from "/src/rules/schema.ts";
import { recallStance, rigOf, setYaw, swingOf } from "/src/rules/fighter.ts";
export async function recordWheel() {
  await combatReady;
  const { renderer, camera } = stage;
  renderer.setAnimationLoop(null);
  shown();
  desk.tell({ k: "new" });
  desk.tell({ k: "pick", scene: "monkey" });
  // Nobody else comes to this field.
  change(() => {
    Study.alone[arena] = 1;
    Wave.queued[arena] = 0;
    for (const e of living.enemies.list()) destroy(e);
  });
  const f = show.me, start = new Vector3(7.5, 0, 8);
  change(() => { Position.at(f).copy(start); Runner.before.at(f).copy(start); setYaw(f, 0); });
  cameraman.place(start, 0);
  camera.position.copy(start).add(new Vector3(0, 8, 7));
  camera.lookAt(start);
  camera.updateMatrixWorld();
  // The study steps at 120 Hz and the game at 60. The rules' own skeleton is
  // what a blade is judged by, so sample that.
  // The camera stands still, but the stick aims from wherever the feet are.
  const play = () => { session.advance(show.read()); recallStance(f); cameraman.take(0, Position.at(f)); };
  let half = false;
  const tick = () => { if (half) play(); half = !half; };
  for (let i = 0; i < 3; i++) play();
  return sampleWheel(rigOf(f), start, camera, tick, hands.strike, () => swingOf(f));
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
