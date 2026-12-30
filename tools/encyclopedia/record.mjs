// Films the entries of the encyclopedia in the real game:
//   node tools/encyclopedia/record.mjs [--check] [--out DIR] [id ...]
// Each scene is played twice, with mouse and keys for the film, and with thumbs
// to be sure that the same thing works there. --check plays both and films
// nothing, which takes seconds. Filming needs ffmpeg, and without a graphics
// card several minutes for each entry.
import { spawn } from "node:child_process";
import { once } from "node:events";
import { mkdirSync, renameSync, rmSync, writeFileSync } from "node:fs";
import { resolve } from "node:path";
import { parseArgs } from "node:util";
import { blind, Game, launch, serve } from "../qa/game.mjs";
import { clipFolder, sceneIds, sourceStamp } from "./source.mjs";

const { values: { check, out }, positionals } = parseArgs({ allowPositionals: true,
  options: { check: { type: "boolean" }, out: { type: "string", default: clipFolder } } });
const ids = positionals.length ? positionals : sceneIds(), fps = 30, width = 640, height = 360, folder = resolve(out);

// Lent to performer.ts from inside src/main.ts.
const theater = `
import { Performance } from "/tools/encyclopedia/performer.ts";
{ let nearer = 1; const v = new Vector3(), usual = cameraman.zoom.bind(cameraman);
  cameraman.zoom = (...how) => nearer * usual(...how);
  // The game trades sharpness for speed on a slow machine. A film can wait.
  stage.adapt = () => {};
  stage.renderScale = 1;
  const theater = {
    canvas,
    lay({ seed: land, lens, gifts }, place) {
      nearer = lens;
      clearScenes();
      pointer.release();
      seed = land;
      stage.resize();
      study.reset(fixture);
      // Planting the same land again wipes the traces of the last take off it.
      stage.plant(country());
      const { study: settings } = study.plan(fixture);
      lay({ gifts, study: { ...settings, alone: true } });
      change(() => { begin(); place(); });
      ui("playing");
    },
    enter() { session.game.enter(); },
    me: () => show.me,
    project(x, z) { v.set(x, 0, z).project(stage.camera); return [(v.x + 1) / 2 * canvas.clientWidth, (1 - v.y) / 2 * canvas.clientHeight]; },
    step(draw) { window.qaDraw(draw); window.qaStep(1000 / 60); },
  };
  window.perform = (id, scheme) => { window.performance_ = new Performance(theater, id, scheme); };
  window.rehearse = (id, scheme) => {
    const play = new Performance(theater, id, scheme);
    while (!play.over) play.step(false);
    return { missing: play.verdict(), seen: play.seen, seconds: play.ticks / 60 };
  };
}`;

async function rehearse(page, id, scheme) {
  const take = await page.evaluate(([id, scheme]) => window.rehearse(id, scheme), [id, scheme]);
  if (take.missing) throw Error(`${id}, ${scheme}: ${take.missing} after ${take.seconds.toFixed(1)} s ${JSON.stringify(take.seen)}`);
  console.log(`${id}, ${scheme}: ${take.seconds.toFixed(1)} s`, JSON.stringify(take.seen));
}

async function film(page, id) {
  const file = name => resolve(folder, id + name), part = file(".part.mp4");
  const ffmpeg = spawn("ffmpeg", ["-y", "-loglevel", "error", "-f", "image2pipe", "-c:v", "mjpeg", "-framerate", String(fps), "-i", "-",
    "-c:v", "libx264", "-preset", "slow", "-crf", "28", "-pix_fmt", "yuv420p", "-movflags", "+faststart", part], { stdio: ["pipe", "inherit", "inherit"] });
  const closed = once(ffmpeg, "close"), rows = [], images = [];
  await page.evaluate(id => window.perform(id, "desktop"), id);
  for (;;) {
    const next = await page.evaluate(() => window.performance_.picture());
    if (!next) break;
    const image = Buffer.from(next.image.slice(next.image.indexOf(",") + 1), "base64");
    rows.push(next.row);
    images.push(image);
    if (!ffmpeg.stdin.write(image)) await once(ffmpeg.stdin, "drain");
  }
  ffmpeg.stdin.end();
  const [code] = await closed, missing = await page.evaluate(() => window.performance_.verdict());
  if (code || missing) {
    rmSync(part, { force: true });
    throw Error(id + ": " + (missing ?? "ffmpeg stopped with " + code));
  }
  renameSync(part, file(".mp4"));
  writeFileSync(file(".jpg"), images[Math.floor(images.length * .45)]);
  writeFileSync(file(".json"), JSON.stringify({ id, source: sourceStamp(), fps, rows }));
  console.log(`${id}: ${rows.length} pictures`);
}

const unknown = ids.filter(id => !sceneIds().includes(id));
if (unknown.length) throw Error("No such entry: " + unknown.join(", "));
if (!check) mkdirSync(folder, { recursive: true });
const server = await serve(theater + (check ? blind : "")), browser = await launch();
let failed = 0;
try {
  const { page, errors } = await Game.open(browser, server.url + "?fixture=encyclopedia", { width, height, patience: 300000 });
  // The first step after loading is a long one.
  await page.evaluate(() => { window.qaDraw(false); window.qaStep(0); });
  for (const id of ids) try {
    await rehearse(page, id, "touch");
    await rehearse(page, id, "desktop");
    if (!check) await film(page, id);
  } catch (error) { failed++; console.error(error.message); }
  if (errors.length) { failed++; console.error(errors.join("\n")); }
} finally {
  await browser.close();
  await server.close();
}
process.exitCode = failed ? 1 : 0;
