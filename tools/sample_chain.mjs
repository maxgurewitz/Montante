// Plays the chained cuts through the rules alone and writes them down in the
// format of tools/studies/composed-rule-1.json, seen from the same side.
//   node tools/sample_chain.mjs game-chain.json
import { writeFile } from "node:fs/promises";
import { Vector3 } from "three";
import { openRules } from "../tests/rules.support.mjs";

const output = process.argv[2], count = 6;
if (!output) throw Error("Usage: node tools/sample_chain.mjs <output.json>");
const r = await openRules();
const { greatsword } = await r.load("/src/greatsword.ts"), { palmAt } = await r.load("/src/swordsmanPose.ts");
const game = new r.Game().enter();
r.setInputs([r.idle()]);
r.layRun({ seed: 7, players: 1, fixture: "chained-cuts", study: { alone: true, chain: "always" } });
const step = (...acts) => { game.enter(); r.advance([{ ...r.idle(), acts }]); game.enter(); };
step({ k: "begin" });
const f = r.fighterAt(0), { Position, Wheeling, Swinging, Facing } = r;
for (let i = 0; i < 40; i++) step();
r.setYaw(f, 0);
for (let i = 0; i < 30; i++) step();
const start = Position.at(f).clone(), frames = [], cuts = [];
const point = (node, x = 0, y = 0, z = 0) => node.localToWorld(new Vector3(x, y, z));
let origin, height, angle, pass = -1, over = 0;
const record = () => {
  r.recallStance(f);
  const hero = r.rigOf(f), pose = {};
  hero.root.updateMatrixWorld(true);
  pose.head = point(hero.head, 0, .13, -.015);
  for (const [i, side] of ["left", "right"].entries()) {
    pose[side + "_shoulder"] = point(hero.arms[i]); pose[side + "_elbow"] = point(hero.forearms[i]);
    pose[side + "_hand"] = palmAt(hero, i, new Vector3());
    pose[side + "_hip"] = point(hero.thighs[i]); pose[side + "_knee"] = point(hero.shins[i]);
    pose[side + "_foot"] = point(hero.feet[i], 0, -.045, -.06);
  }
  const shoulders = pose.left_shoulder.clone().lerp(pose.right_shoulder, .5), hips = pose.left_hip.clone().lerp(pose.right_hip, .5);
  pose.chest = shoulders.clone().lerp(hips, .3); pose.neck = shoulders.clone().lerp(pose.head, .36);
  pose.pommel = point(hero.weapon, 0, greatsword.pommel); pose.grip = point(hero.weapon, 0, .01);
  pose.guard = point(hero.weapon, 0, .265); pose.tip = point(hero.bladeTip);
  const flat = p => [start.z - p.z, p.y];
  origin ??= flat(pose.right_foot); height ??= 1.09 * (flat(pose.head)[1] - origin[1]);
  const [ax, ay] = flat(pose.tip), [bx, by] = flat(pose.pommel), next = Math.atan2(ay - by, ax - bx) * 180 / Math.PI;
  angle = angle === undefined ? next : angle + ((next - angle + 540) % 360 + 360) % 360 - 180;
  frames.push({ frame: frames.length, time: frames.length / 30, height: 1, bladeAngle: Math.round(angle * 10) / 10, phase: r.swingOf(f), yaw: Facing.yaw[f],
    points: Object.fromEntries(Object.entries(pose).map(([k, p]) => [k, flat(p).map((v, i) => Math.round((v - origin[i]) / height * 1e4) / 1e4)])),
    world: Object.fromEntries(Object.entries(pose).map(([k, p]) => [k, p.clone().sub(start).toArray().map(v => Math.round(v * 1e3) / 1e3)])) });
};
step({ k: "strike", heading: 0 });
for (let t = 0; t < 900 && over < 20; t++) {
  if (t % 2 === 0) record();
  const swinging = Swinging.has(f);
  if (swinging && Wheeling.pass[f] !== pass) {
    if (cuts.length) cuts.at(-1).stop = frames.length - 1;
    pass = Wheeling.pass[f];
    const link = Wheeling.link.of(f);
    cuts.push({ cut: cuts.length + 1, name: link, side: Wheeling.hand[f] > 0 ? "right" : "left", stop: 0 });
  }
  if (!swinging) over++;
  // Another press while the last cut runs out.
  const press = swinging && Swinging.phase[f] > .45 && Wheeling.queued.of(f) === undefined && cuts.length < count;
  step(...press ? [{ k: "strike", heading: 0 }] : []);
}
cuts.at(-1).stop = frames.length - 1;
const { groups, links } = JSON.parse(await (await import("node:fs/promises")).readFile(new URL("./studies/composed-rule-1.json", import.meta.url), "utf8"));
await writeFile(output, JSON.stringify({ label: "Chained cuts in the game", fps: 30, space: "opening-height-y-up", cuts, groups, links, frames }) + "\n");
console.log(cuts.map(c => `${c.side} ${c.name} to ${c.stop}`).join(", "));
await r.close();
