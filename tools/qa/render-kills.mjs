// Cuts down several enemies in one frame, again and again, and reports what
// that frame costs the CPU and how much it creates.
// Compare two versions one after the other, never at the same time.
// node tools/qa/render-kills.mjs [enemies per blow] [blows]
import { Game, launch, serve } from "./game.mjs";
import { nameDrawings, printInclusive, profile, quantile, watchDrawing } from "./render-support.mjs";

const enemies = Number(process.argv[2] ?? 4), blows = Number(process.argv[3] ?? 21);
const server = await serve(nameDrawings + `
import * as KT from "three";
import { bestiary as kinds } from "/src/bestiary.ts";
import { DeathFX as Body, Figure as Enemy3D } from "/src/figures.ts";
import { unaccented as noFlash } from "/src/killFlash.ts";
;window.qaKills = (enemies, blows) => {
  const { remains, mine } = show, { scene, camera, renderer, shadows } = stage, watch = window.qaWatch, clock = window.qaClock, step = 1 / 60;
  const { Vector3, Triangle, Plane } = KT, results = [], chance = Math.random;
  renderer.setAnimationLoop(null);
  let seed = 7;
  Math.random = () => (seed = Math.imul(seed, 1664525) + 1013904223 >>> 0) / 4294967296;
  camera.position.set(0, 9, 12); camera.lookAt(0, 0, 0); camera.updateMatrixWorld(true);
  const draw = standing => { shadows.update(renderer, mine.figure, standing, undefined, remains.bodies); stage.render(); };
  // Straight through the middle of one part, with a slightly different tilt each time.
  const strike = part => {
    const mesh = part.node.children[0], point = mesh.localToWorld(mesh.geometry.boundingBox.getCenter(new Vector3()));
    const normal = new Vector3(.3 * (Math.random() - .5), 1, .6 * (Math.random() - .5)).normalize();
    const travel = new Vector3(1, 0, 0).cross(normal).normalize(), along = normal.clone().cross(travel);
    const corner = (x, y) => point.clone().addScaledVector(travel, x).addScaledVector(along, y), a = corner(-1.6, -1.6), b = corner(1.6, 1.6);
    return { point, travel, speed: 22, edgeFraction: .6, edgeSide: 1, plane: new Plane().setFromNormalAndCoplanarPoint(normal, point),
      sweep: [new Triangle(a, corner(1.6, -1.6), b), new Triangle(a, b, corner(-1.6, 1.6))] };
  };
  const cutDown = victims => { for (const { fig, blow } of victims) {
    fig.root.updateMatrixWorld(true);
    remains.add(new Body(fig, scene, blow, new Vector3(), undefined, noFlash, remains.fall(fig), remains.store));
  } };
  try {
    for (let n = 0; n < blows; n++) {
      const victims = Array.from({ length: enemies }, (_, i) => {
        const fig = new Enemy3D(true, (n + i) % kinds.length);
        fig.root.position.set((i - (enemies - 1) / 2) * 1.8, 0, -1);
        scene.add(fig.root);
        fig.animate(n * .31 + i, i ? 3 : 0, -1, 1, 0);
        fig.root.updateMatrixWorld(true);
        const part = name => fig.bones.find(({ node }) => node.name === name);
        return { fig, blow: strike((n + i) % 4 === 1 ? part("head") : part("spine")) };
      });
      draw(victims); draw(victims);
      const before = clock(); draw(victims); const usual = clock() - before;
      watch.take();
      const start = clock(); cutDown(victims);
      const built = clock(); remains.age(step); draw([]);
      const end = clock(), { buffers, bytes, layouts, links, first } = watch.take();
      results.push({ usual, build: built - start, draw: end - built, total: end - start, buffers, bytes, layouts, links, first: first.length });
      // Let them rot, so that the next ones find the ground empty.
      while (remains.bodies.length) remains.age(step);
      draw([]);
    }
  } finally { Math.random = chance; }
  return results;
};
`), browser = await launch();
try {
  const context = await browser.newContext({ viewport: { width: 874, height: 402 } });
  await context.addInitScript(watchDrawing);
  await context.addInitScript(() => { window.qaWatch.rasterize = false; });
  const game = await Game.open(browser, server.url, { context }), kill = count => game.page.evaluate(([e, n]) => window.qaKills(e, n), [enemies, count]);
  // The first blow after loading is the one that players notice.
  const [first] = await kill(7);
  console.log(`First ${enemies} kills after loading: ${first.total.toFixed(1)} ms, ${first.buffers} new buffers, ${first.first} first draws, ${first.links} programs linked`);
  const { result, profile: recorded } = await profile(game.page, () => kill(blows));
  console.log(`\n${enemies} kills in one frame, ${blows} times`.padEnd(37) + "median      95%");
  const row = (name, key, digits = 1) => console.log(name.padEnd(34) + [.5, .95].map(q => quantile(result.map(r => r[key]), q).toFixed(digits).padStart(8)).join(" "));
  row("An ordinary picture, ms", "usual"); row("Building the bodies, ms", "build"); row("First step and picture, ms", "draw"); row("The whole frame, ms", "total");
  row("New buffers", "buffers", 0); row("Bytes uploaded", "bytes", 0); row("New vertex layouts", "layouts", 0); row("Programs linked", "links", 0);
  printInclusive(recorded, "cutDown");
  if (game.errors.length) throw Error(game.errors.join("\n"));
} finally { await browser.close(); await server.close(); }
