// Plays from a wave and lists everything that the renderer did for the first
// time after loading, and the longest frames.
// node tools/qa/render-profile.mjs [wave] [seconds of real time to play]
import { Game, launch, serve } from "./game.mjs";
import { nameDrawings, printInclusive, profile, quantile, watchDrawing } from "./render-support.mjs";

const wave = Number(process.argv[2] ?? 1), seconds = Number(process.argv[3] ?? 35);
const server = await serve(nameDrawings + `
;{ const watch = window.qaWatch, clock = window.qaClock, draw = frame, rows = window.qaRows = [];
  frame = function gameFrame(at) {
    // The first of these is still behind the loading screen.
    if (!rows.length) rows.push({ ...watch.take(), time: 0 });
    const start = clock();
    draw(at);
    rows.push({ ...watch.take(), time: clock() - start, foes: show.field.figures.length, bodies: show.remains.bodies.length });
  }; }
`), browser = await launch();
try {
  // An iPhone held sideways.
  const context = await browser.newContext({ viewport: { width: 874, height: 402 }, deviceScaleFactor: 3 });
  await context.addInitScript(watchDrawing);
  await context.addInitScript(() => { window.qaWatch.rasterize = false; });
  const saved = { version: 1, seed: 4242, wave, stage: "fight", health: 100, kills: 20, owned: [], defeated: ["chimera"], lastBoss: "chimera" };
  const game = await Game.open(browser, server.url, { context, storage: wave > 1 ? { "montante-run": JSON.stringify(saved) } : {} });
  if (wave > 1) await game.page.click("#action"); else await game.scenario("Normal game");
  let s;
  const { profile: recorded } = await profile(game.page, async () => {
    for (const end = Date.now() + seconds * 1000; Date.now() < end; await game.step(3)) {
      s = await game.state();
      if (s.mode !== "playing") break;
      await game.play(s);
    }
  });
  const [loading, opening, ...frames] = await game.page.evaluate(() => window.qaRows);
  console.log(`Loading: ${loading.first.length + opening.first.length} first draws, ${loading.links + opening.links} programs linked`);
  console.log(`Play: wave ${wave} to ${s.wave}, ${frames.length} frames, ends ${s.mode}`);
  frames.forEach(({ first, links, time }, i) => {
    if (!first.length && !links) return;
    console.log(`frame ${i}, ${time.toFixed(1)} ms: ${links} linked, ${first.length} first draws`);
    for (const { kind, object, defines, into } of first) console.log(`  ${kind} ${object} [${defines}] into ${into}`);
  });
  const sum = count => frames.reduce((total, frame) => total + count(frame), 0);
  console.log(`First draws after loading: ${sum(f => f.first.filter(({ kind }) => kind === "new").length)} new programs, `
    + `${sum(f => f.first.filter(({ kind }) => kind === "variant").length)} other pipelines. Programs linked: ${sum(f => f.links)}`);
  const times = frames.map(({ time }) => time);
  console.log(`CPU per frame: median ${quantile(times).toFixed(1)} ms, 99% ${quantile(times, .99).toFixed(1)} ms`);
  console.log("Longest frames:");
  for (const { i, time, draws, buffers, foes, bodies } of frames.map((frame, i) => ({ ...frame, i })).sort((a, b) => b.time - a.time).slice(0, 8))
    console.log(`  frame ${i}: ${time.toFixed(1)} ms, ${draws} draws, ${buffers} new buffers, ${foes} enemies, ${bodies} bodies`);
  printInclusive(recorded, "gameFrame");
  if (game.errors.length) throw Error(game.errors.join("\n"));
} finally { await browser.close(); await server.close(); }
