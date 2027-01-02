// The blurred land that the title comes into focus from, one for each season.
//
//   node tools/bake_loading.mjs [spring summer autumn winter]
//
// Takes the real title of several runs that begin in a season, and keeps the
// one that is the most like all of them together. style.css crops it the way the
// lens would (see Cameraman.zoom), so it is taken 2:1 with the widest desktop lens.
import { writeFileSync } from "node:fs";
import { launch, serve } from "./qa/game.mjs";
import { seasonNames, seasonOf } from "../src/year.ts";

const runs = 5, wide = 128, high = 64, wanted = process.argv.slice(2);
const server = await serve(`;window.bakeLand=async next=>{
  seed=next;saved=undefined;reset(false);
  cameraman.zoom=()=>.74;
  // The land streams in over several frames.
  for(let i=0;i<12;i++){nextFrame(last+50);await new Promise(done=>setTimeout(done));}
  cameraman.setZoom(.74);redraw=true;nextFrame(last+1);
  const small=document.createElement("canvas");small.width=${wide};small.height=${high};
  const pen=small.getContext("2d",{willReadFrequently:true});
  pen.imageSmoothingQuality="high";pen.filter="blur(2px)";
  // Past the edges, so that the blur doesn't darken them.
  pen.drawImage(canvas,-4,-2,${wide + 8},${high + 4});
  return {colors:[...pen.getImageData(0,0,${wide},${high}).data],picture:small.toDataURL("image/webp",.6)};
};`), browser = await launch();
try {
  const page = await browser.newPage({ viewport: { width: 640, height: 320 } });
  page.setDefaultTimeout(300000);
  await page.goto(server.url);
  await page.waitForFunction(() => window.bakeLand && !document.getElementById("game").dataset.boot, null, { polling: 500 });
  for (const season of wanted.length ? wanted : seasonNames) {
    const taken = [];
    for (let seed = 1; taken.length < runs; seed++) if (seasonOf(seed, 1) === season) taken.push({ seed, ...await page.evaluate(seed => window.bakeLand(seed), seed) });
    const mean = taken[0].colors.map((_, i) => taken.reduce((sum, { colors }) => sum + colors[i], 0) / runs);
    for (const one of taken) one.off = one.colors.reduce((sum, color, i) => sum + (color - mean[i]) ** 2, 0);
    const [best] = taken.sort((a, b) => a.off - b.off), bytes = Buffer.from(best.picture.split(",")[1], "base64");
    writeFileSync(new URL(`../src/loading-${season}.webp`, import.meta.url), bytes);
    const color = [0, 1, 2].map(c => Math.round(mean.reduce((sum, v, i) => i % 4 === c ? sum + v : sum, 0) / (wide * high)).toString(16).padStart(2, "0")).join("");
    console.log(season, `seed ${best.seed}, ${bytes.length} bytes, #${color} on average`);
  }
} finally { await browser.close(); await server.close(); }
