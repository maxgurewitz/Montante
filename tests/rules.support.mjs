// Loads the shared rules without a browser, and plays them with pretend
// players. Nothing is drawn.
import { fileURLToPath } from "node:url";
import { createServer } from "vite";

const root = fileURLToPath(new URL("..", import.meta.url));
export async function openRules() {
  const vite = await createServer({ root, mode: "qa", logLevel: "error", appType: "custom",
    server: { middlewareMode: true, hmr: false, watch: null, ws: false } });
  const load = path => vite.ssrLoadModule(path);
  await load("/src/rules/stableMath.ts");
  const modules = {};
  for (const name of ["ecs", "schema", "run", "advance", "input", "time", "fighter", "chimera", "centipede", "effects", "waves", "harm", "gifts", "wood", "presence", "luck", "moves", "enemies", "stride"])
    Object.assign(modules, await load(`/src/rules/${name}.ts`));
  const time = await load("/src/rules/time.ts");
  return { ...modules, load, close: () => vite.close(), get now() { return time.now; } };
}

const angle = (x, z) => Math.atan2(-x, -z);
// A plain brawler: walk to the nearest enemy and swing, and take any gift.
export function brawler(rules, seat, { dodge = 0, seed = 1 } = {}) {
  const { living, place, Crawler, PartOf, chimera, inputOf, fighterIn, settle, idle, Run, arena } = rules;
  let dice = seed, next = 0;
  const roll = () => (dice = Math.imul(dice ^ dice >>> 15, 0x2c1b3c6d) + 0x9e3779b9 | 0, (dice >>> 0) / 2 ** 32);
  return () => {
    const f = fighterIn(seat), { at } = f, acts = [];
    let x = 0, z = 0;
    if (f.standing) {
      const foes = [...living.enemies].map(e => ({ p: place(e), r: .4 }));
      for (const e of living.crawlers) for (const ring of PartOf.from(e)) foes.push({ p: place(ring), r: .4 });
      if (rules.livingChimera()) foes.push({ p: place(chimera), r: 1.1 });
      let best, least = Infinity;
      for (const { p, r } of foes) { const d = Math.hypot(p.x - at.x, p.z - at.z) - r; if (d < least) { least = d; best = p; } }
      if (best) {
        const dx = best.x - at.x, dz = best.z - at.z, l = Math.hypot(dx, dz) || 1;
        if (least > 1.5) { x = dx / l; z = dz / l; }
        if (least < 2.3 && f.swing < 0 && next-- <= 0) { acts.push({ k: "strike", heading: angle(dx, dz) }); next = 4 + Math.floor(12 * roll()); }
        if (roll() < dodge) { acts.push({ k: "leap" }); x = -dz / l; z = dx / l; }
      }
      if (f.lift?.selectable && !f.giftWalk) acts.push({ k: "take", gift: f.lift.offers.at(0).gift });
    }
    const view = { eye: [at.x, 12.5, at.z + 8.4], look: [at.x, .5, at.z - 1.1], fov: 46, aspect: 1.6, yaw: 0 };
    return settle({ ...idle(), x, z, view, acts });
  };
}

// Someone who also plays with everything else on the controls.
export function fidget(rules, seat, seed) {
  const brawl = brawler(rules, seat, { dodge: .006, seed });
  let dice = seed * 77 + 1, holding = 0, whirl = 0;
  const roll = () => (dice = Math.imul(dice ^ dice >>> 15, 0x2c1b3c6d) + 0x9e3779b9 | 0, (dice >>> 0) / 2 ** 32);
  return () => {
    const input = brawl(), acts = [...input.acts];
    if (holding) {
      acts.push({ k: "hold", x: roll() * 2 - 1, y: roll() * 2 - 1, heading: roll() * 6 - 3 });
      if (!--holding) acts.push({ k: "lift", fired: roll() < .8 });
    } else if (roll() < .008) { acts.push({ k: "press" }); holding = 10 + Math.floor(40 * roll()); }
    if (whirl) { whirl--; if (roll() < .3) acts.push({ k: "sustain" }); }
    else if (roll() < .006) { acts.push({ k: "whirl", way: roll() < .5 ? -1 : 1 }); whirl = 90; }
    return rules.settle({ ...input, jump: roll() < .3, acts });
  };
}
