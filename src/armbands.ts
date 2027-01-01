import * as T from "three";
import { fitClothing } from "./fittedAnatomy";
import { lineAt, Surface } from "./heroSurface";
import { tube } from "./panedSleeve";
import { armband } from "./sleeveBend";
import { cloud } from "./splats";

// The Berserker armbands are put aside, and no build has them. Whoever wants
// something from this file, or their words from fairyScript.ts, asks
// `import.meta.env.DEV` first:
//
//   pnpm dev and the tests ──► the armbands, carved on the spot
//   any build ───────────────► only their place in the list of gifts
//
// Saves and messages count by that list, so the place stays.

const { lerp } = T.MathUtils, tau = Math.PI * 2;
const gold = { m: .76, rough: .32 }, brass = { m: .7, rough: .37 };

// An open-backed gold cuff can be pressed onto the upper arm with one hand.
// It lies on the keeper's cloth in a round of its own. On a fighter it follows
// `worn`, the surface at an angle, a height down the band and a relief.
function sculpt(side: number, worn?: (angle: number, v: number, relief: number) => T.Vector3) {
  const s = new Surface();
  const point = (u: number, v: number, relief = 0) => {
    const a = tau * (.595 + .81 * u);
    if (worn) return worn(side < 0 ? -a : a, v, relief);
    const radius = lerp(.115, .103, v) + relief;
    return new T.Vector3(side * .059 + Math.sin(a) * radius, -.169 - .063 * v, -Math.cos(a) * radius);
  };
  s.sheet((u, v) => point(u, v), 48, 8, (u, v) => Math.sin(u * tau * 12 + Math.sin(v * 8)) > .45 ? 0xc28c38 : 0xb58132, gold);
  s.sheet((u, v) => point(u, v, -.009), 40, 4, 0x775026, brass);
  for (const edge of [0, 1]) {
    s.sheet((u, v) => point(u, edge, -.009 * v), 48, 2, 0xe0b763, gold);
    s.seam(lineAt(u => point(u, edge, .001), 48), .0045, 0xf2c96d, gold);
    s.sheet((u, v) => point(edge, v, -.009 * u), 2, 6, 0xb98b48, gold);
    s.seam(lineAt(v => point(edge, v), 8), .0045, 0xe4b657, gold);
  }
  for (let i = 0; i < 12; i++) s.seam(lineAt(t => point((i + t) / 12, .27 + .46 * (1 - Math.abs(2 * t - 1)), .002), 6), .0033, 0xe4b657, gold);
  if (!worn) fitClothing("arm", side, s.items);
  return s.items;
}

// As it is worn, snug around the puff that it draws in.
export function wornArmband(side: number) {
  const band = cloud(sculpt(side, (angle, v, relief) => {
    const p = tube(side, lerp(armband.top, armband.bottom, v), side * angle);
    p.x *= armband.girth; p.z *= armband.girth;
    const out = Math.hypot(p.x, p.z), wide = 1 + (.019 + relief) / out;
    return p.set(p.x * wide, p.y, p.z * wide);
  }));
  band.name = "Berserker armband";
  return band;
}
// Both, on the keeper's cloth.
export function armbandsOnCloth() {
  const pair = new T.Group();
  for (const side of [-1, 1]) {
    const band = cloud(sculpt(side));
    band.rotation.y = side * .38;
    band.position.set(side * .115, .134, side * .024);
    pair.add(band);
  }
  return pair;
}
