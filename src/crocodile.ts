import type { Color, Vector3 } from "three";
import { bindTo, eyeballs, folkOrbit, folkSkin, mouthParts, shadeTo as ink, skinTone, socketEyes } from "./beastfolk";
import { crocForm } from "./bestiary";
import { abs, bump, Clay, clamp01, cloudy, cos, edgeOf, egg, max, min, PI, rod, sin, skinClay, step, type V3 } from "./carve";
import type { Splat } from "./splats";

// The crocodile that walks: a person whose back was drawn out until there was
// nothing left to it but ribs. The trunk is one long shape from its pelvis to
// its skull, cut into links that bend like the links of its tail, so a wave can
// run through all of them.
export const crocBelly = [.10, .40, .70] as const;   // where each link of the back begins, from the pelvis
export const crocChest = .98, crocNeck = 1.32, crocThroat: V3 = [0, .20, -.035], crocCrown: V3 = [0, .20, -.075];
export const crocShoulder: V3 = [.150, .22, -.01], crocPelvis = .125;
export const crocTailRoot: V3 = [0, -.05, .05], crocTailLink: V3 = [0, -.012, .325];
export const crocHinge: V3 = [0, .095, -.045];
export const crocLip: V3 = [0, .10, -.72];

const wide = (y: number) => .146 + .030 * bump(y - 1.08, .24) + .012 * bump(y - .02, .16) - .010 * bump(y - .42, .24);
const deep = (y: number) => .132 + .040 * bump(y - 1.06, .26) + .012 * bump(y, .15) - .018 * bump(y - .40, .22) + .020 * bump(y - 1.22, .16);
const lean = (y: number) => y < crocNeck ? .012 : -.10 * step(y, crocNeck, crocNeck + .34);
let whole: Clay | undefined;
function trunk() {
  if (whole) return whole;
  const neck = (y: number) => step(y, 1.20, 1.36), clay = new Clay().add((x, y, z) => {
    const n = neck(y), a = wide(y) * (1 - n) + (.142 - .034 * step(y, 1.50, 1.74)) * n, b = deep(y) * (1 - n) + (.130 - .050 * step(y, 1.48, 1.72)) * n, r = Math.hypot(x / a, (z - lean(y)) / b);
    return (r - 1) * min(a, b);
  }, 0);
  // Shoulders like a person's, a pelvis, and the blades behind.
  clay.add(rod([.02, crocChest + .245, .012], [.140, crocChest + .225, -.004], .046, .050), .06).add(egg([.080, crocChest + .10, .085], [.050, .100, .030], .1, .2), .04)
    .add(rod([.018, crocChest + .20, -.110], [.140, crocChest + .245, -.035], .013, .012), .016).add(egg([.066, crocChest + .11, -.105], [.062, .060, .028]), .03)
    .add(egg([.075, -.03, .03], [.080, .11, .085]), .06).add(rod([.03, .09, -.075], [.115, .07, -.03], .020, .020), .03)
    // The cords of its throat.
    .add(rod([.03, crocChest + .23, -.09], [.065, 1.62, -.17], .030, .034), .04);
  // Ribs, all the way down. They circle it, and drop towards the breastbone.
  clay.raise((x, y, z) => { const m = step(y, .12, .22) * (1 - step(y, 1.10, 1.18)); return m ? .0040 * m * (.35 + .65 * step(y, .45, .70)) * (.75 + .25 * cos(y * 23)) * step(abs(x) + max(0, z) * .4, .03, .06) * cos((y + .30 * abs(x) * (z < 0 ? 1 : -.6)) * 2 * PI / .062) : 0; });
  // Knuckles of the spine down the middle of the back, and folds in the neck.
  clay.raise((x, y, z) => z > 0 ? .012 * bump(x, .017) * step(y, -.1, 0) * (.4 + .6 * cos(y * 2 * PI / .062)) : -.005 * bump(x, .010) * step(y, .15, .3));
  clay.raise((x, y, z) => y > 1.3 ? .0017 * step(-z, .02, .06) * cos(y * 150 + 3 * abs(x) * 30 + 2 * cos(y * 31)) : 0);
  // A navel, and nipples on its long chest.
  clay.raise((x, y, z) => z > .03 ? 0 : .005 * bump(abs(x) - .062, .009) * bump(y - 1.10, .009) - .010 * bump(x, .010) * bump(y - .20, .013));
  return whole = clay;
}
// Broad plates across the belly, small pebbles on the flanks.
function scaly(out: Color, x: number, y: number, z: number, belly: number) {
  const grid = 30, u = x * grid + .5 * (Math.floor(y * grid) & 1), v = y * grid, w = z * grid, cell = max(abs(cos(PI * u)), abs(cos(PI * v)) * .9, abs(cos(PI * w)) * .7);
  ink(out, 0x1c211a, .62 * (1 - belly) * step(cell, .84, .98));
  ink(out, 0x5d6048, .55 * belly * step(cos(y * 2 * PI / .031), .55, .95));
}
function tone(p: Vector3, out: Color, belly: number, back: number) {
  skinTone(out, folkSkin[crocForm], p);
  ink(out, 0xb9b48c, .72 * belly); ink(out, 0x3c4a3c, .55 * back);
  ink(out, 0x2e3a31, .55 * step(cloudy(p.x * 6, p.y * 9, p.z * 6 + 2), .55, .75) * (1 - belly));
  scaly(out, p.x, p.y, p.z, belly);
}
// Horned plates in a double row that runs together towards the tail.
function crest(rows: { x: number; y: number; z: number; tall: number }[], along: 1 | 2): Splat[] {
  if (!rows.length) return [];
  const clay = new Clay(), a: [number, number, number] = [9, 9, 9], b: [number, number, number] = [-9, -9, -9];
  for (const { x, y, z, tall } of rows) {
    const r = tall * .60, base: V3 = [x, y, z], out: V3 = along === 1 ? [x * .25, 0, 1] : [x * .25, 1, 0], back: V3 = along === 1 ? [0, -1, 0] : [0, 0, 1];
    clay.add((px, py, pz) => {
      const dx = px - base[0], dy = py - base[1], dz = pz - base[2], up = dx * out[0] + dy * out[1] + dz * out[2], down = dx * back[0] + dy * back[1] + dz * back[2], h = clamp01(up / tall);
      return max((Math.hypot(dx / .52, down - .55 * tall * h * h) - r * (1 - .94 * h)) * .52, -up - .02, up - tall);
    }, .004, false);
    for (const [k, v] of base.entries()) { a[k] = min(a[k], v - tall * 1.4); b[k] = max(b[k], v + tall * 1.7); }
  }
  return skinClay(clay, { from: a, to: b, grain: .0068, rough: .42, paint: (p, _n, _s, out) => {
    let h = 0; for (const r of rows) { const d = Math.hypot(p.x - r.x, along === 1 ? p.y - r.y : p.z - r.z); if (d < r.tall) h = max(h, along === 1 ? (p.z - r.z) / r.tall : (p.y - r.y) / r.tall); }
    out.set(0x465244); ink(out, 0x9a9a78, .75 * step(h, .35, 1)); ink(out, 0x1f2620, .5 * (1 - step(h, -.05, .2)));
  } });
}
function piece(from: number, to: number, origin: V3, neck = false): Splat[] {
  const clay = trunk(), splats = skinClay(clay, { from: [-.30, from, -.30], to: [.30, to, .26], grain: .0115, paint: (p, n, _s, out) => {
    const belly = step(-n.z, .30, .72) * step(-p.z, -.01, .04), back = step(n.z, .1, .7);
    tone(p, out, belly, back);
    const m = step(p.y, .12, .22) * (1 - step(p.y, 1.10, 1.18)), c = cos((p.y + .30 * abs(p.x) * (p.z < 0 ? 1 : -.6)) * 2 * PI / .062);
    ink(out, 0xb2b592, .16 * m * step(c, .3, 1) * step(abs(n.x), .3, .8)); ink(out, 0x2f3a30, .16 * m * step(-c, .3, 1) * step(abs(n.x), .3, .8));
  } });
  const rows = [];
  for (let i = 0; i < 40; i++) {
    const y = -.06 + i * .068;
    if (y < from + .03 || y >= to - .035 && !neck || y > 1.60) continue;
    const pair = step(y, .75, .95) * (1 - step(y, 1.40, 1.52)), size = .040 + .026 * bump(y - .95, .45);
    for (const x of pair > .5 ? [-.042, .042] : [0]) { const z = edgeOf(clay, [x, y, lean(y)], [0, 0, 1]).z - .008; rows.push({ x, y, z, tall: size * (pair > .5 ? .86 : 1) }); }
  }
  splats.push(...crest(rows, 1));
  for (const s of splats) s.p = [s.p[0] - origin[0], s.p[1] - origin[1], s.p[2] - origin[2]];
  return splats;
}
const link = (i: number) => crocBelly[i] ?? crocChest;

function tailPiece(index: number): Splat[] {
  const count = 8, long = crocTailLink[2], at = (z: number) => clamp01((index + z / long) / count);
  const w = (t: number) => (.70 + .30 * step(t, -.02, .13)) * .134 * (1 - t) ** .92 + .010, h = (t: number) => (.62 + .38 * step(t, -.02, .15)) * .152 * (1 - t) ** .80 + .016;
  const clay = new Clay().add((x, y, z) => { const t = at(z), a = w(t), b = h(t), r = Math.hypot(x / a, (y + .012 * z / long) / b); return max((r - 1) * min(a, b), index === count - 1 ? z - long : z - long - .03, -z - .05); }, 0)
    .raise((_x, y, z) => .0040 * (1 - at(z)) * cos((z + index * long) * 2 * PI / .055 + abs(y) * 8));
  const splats = skinClay(clay, { from: [-.18, -.21, -.05], to: [.18, .20, long + .05], grain: .0105, paint: (p, n, _s, out) => tone(p, out, step(-n.y, .3, .7), step(n.y, .1, .7)) });
  const rows = [];
  for (let k = 0; k < 5; k++) { const z = (k + .5) * long / 5, t = at(z), tall = (.066 - .036 * t); if (t > .96) continue; for (const x of t < .42 ? [-w(t) * .42, w(t) * .42] : [0]) rows.push({ x, y: h(t) * (t < .42 ? .84 : .94) - .012 * z / long - .005, z, tall }); }
  splats.push(...crest(rows, 2));
  bindTo(splats, .10, -.03, 2);
  return splats;
}

// ---- The head: the flat skull of a gharial, and in front of it somebody's face
// down to the cheekbones, under the same scales. Its nose has been drawn out into
// the snout.
const snout = (z: number) => step(-z, .16, .30);
const crocClay = new Clay()
  // The low flat skull of a crocodile on a neck of the same width, with the
  // eyes and the brows on top of it, and the muscle of its jaws bulging behind.
  .add(egg([0, .175, .010], [.132, .082, .165]), .05).add(egg([0, .125, -.06], [.120, .080, .125]), .05).add(egg([0, .108, .070], [.122, .098, .110]), .07).add(rod([0, .110, .075], [0, -.080, .050], .124, .106), .06)
  .add(egg([.112, .100, .010], [.046, .062, .095]), .04)
  // Forehead, temples and cheekbones.
  .add(egg([0, .206, -.030], [.112, .082, .116]), .05).add(egg([.080, .200, -.112], [.034, .024, .034]), .025)
  .add(rod([0, .118, -.11], [0, .116, -.36], .082, .044, .85), .035).add(rod([0, .118, -.30], [0, .104, -.70], .033, .024, .85), .03)
  .add(rod([0, .062, -.05], [0, .068, -.34], .082, .036, .85), .05).add(rod([0, .072, -.30], [0, .076, -.695], .026, .019, .8), .03)
  // The knob at its tip, with two nostrils.
  .add(egg([0, .116, -.715], [.040, .027, .036]), .02).add(egg([0, .074, -.710], [.032, .018, .030]), .015).dig(egg([.014, .142, -.722], [.007, .010, .010]), .005)
  .add(rod([.020, .264, -.146], [.092, .244, -.100], .017, .014), .036)
  // The bridge of a nose that has been drawn out into the snout.
  .add(rod([0, .262, -.142], [0, .210, -.196], .016, .021), .025).add(rod([0, .210, -.196], [0, .148, -.340], .022, .018), .035)
  .raise((x, y, z) => step(-z, .04, .09) * bump(abs(x), .07) * (.0036 * bump(y - .286, .024) * cos((y - .55 * max(0, .05 - abs(x))) * 250) - .0055 * bump(abs(x) - .010, .0045) * bump(y - .262, .020)))
  .dig(egg([.060, .222, -.172], [.030, .017, .024]), .030)
  .add(egg([.140, .185, .030], [.014, .034, .024], .1), .012).dig(egg([.154, .188, .024], [.010, .022, .015], .1), .006)
  .raise((x, y, z) => .0032 * step(-z, .13, .19) * step(y, .11, .125) * cos(z * 2 * PI / .029) * (.6 + .4 * cos(x * 160)))
  // Plates over the skull and the cheeks.
  .raise((x, y, z) => .0024 * step(z, -.06, .0) * step(y, .15, .19) * (max(abs(cos(x * 80 + 1.2 * cos(z * 40))), abs(cos(z * 74 + 1.1 * cos(x * 50)))) < .92 ? 1 : -.4));
const crocHead = {
  clay: crocClay, back: crocHinge[2], from: [-.21, -.21, -.79] as V3, to: [.21, .40, .27] as V3,
  // The line of the lips wanders like a real one's.
  mouth: (_x: number, z: number) => .094 + .016 * step(z, -.20, -.10) + .0035 * cos(z * 52) * snout(z), gap: (_x: number, z: number) => .010 * step(z, -.10, -.16),
  throat: new Clay().add(rod([0, .092, -.08], [0, .092, -.30], .036, .017), .01).add(rod([0, .092, -.30], [0, .094, -.70], .015, .012), .01),
  face: { from: [-.13, .02, -.785] as V3, to: [.13, .37, -.035] as V3 },
  tint(p: Vector3, n: Vector3, _shade: number, out: Color) {
    const { x, y, z } = p, ax = abs(x), belly = step(-n.y, .2, .7) * step(.10 - y, 0, .02);
    tone(p, out, belly, .7 * step(n.y, .3, .8) * step(-z, .15, .3));
    // Paler over the face, as they are along the jaw.
    const face = (1 - step(ax, .070, .125)) * step(y, .12, .17) * (1 - step(y, .31, .37)) * step(-z, .02, .09) * (1 - step(-z, .20, .25));
    ink(out, 0x7d7a58, .42 * face);
    // Thin sore skin is left close round the eyes, and nowhere else.
    ink(out, 0x8f6c56, .62 * (1 - step(Math.hypot((ax - .058) / .046, (y - .222) / .032), .55, 1.1)) * step(-z, .08, .12));
    ink(out, 0x23261c, .70 * bump(ax - .056, .036) * bump(y - .206, .016) * step(-z, .08, .11));
    ink(out, 0x1c2018, .70 * bump(y - (.268 - .22 * ax), .009) * step(-z, .07, .09) * step(ax, .012, .022) * (1 - step(ax, .082, .096)));
    ink(out, 0x0d0a08, bump(ax - .014, .008) * bump(y - .140, .012) * step(-z, .705, .712)); 
    ink(out, 0x8f6a58, .4 * step(ax, .138, .148) * bump(y - .185, .03));
  },
};
function crocTeeth(lower: boolean): Splat[] {
  const row = new Clay(), sign = lower ? 1 : -1, { mouth, gap } = crocHead;
  for (const side of [-1, 1]) for (let i = 0; i < 19; i++) {
    const z = -.185 - (i + (lower ? .5 : 0)) * .0282, y = mouth(0, z), out = edgeOf(crocClay, [0, y, z], [side, 0, 0]).x, x = out - side * .0065, r = y - sign * (gap(0, z) * .5 + .003);
    const long = .024 + .010 * abs(sin(i * 2.4)) + (i > 15 ? .010 : 0);
    row.add(rod([x, r - sign * .006, z], [x + side * .009, r + sign * long, z + .003 * cos(i * 5)], .0050, .0009), .001, false);
  }
  return skinClay(row, { from: [-.08, .02, -.76], to: [.08, .16, -.15], grain: .0036, rough: .22, shade: .4, paint: (p, _n, _s, out) => { out.set(0xd9cca0); ink(out, 0x6d5230, .8 * (1 - step(sign * (p.y - mouth(0, p.z)), -.006, .008))); } });
}

let eyed = false;
export function sculptCrocodile(part: string, index: number): Splat[] {
  switch (part) {
    case "hip": return piece(-.20, crocBelly[0] + .02, [0, 0, 0]);
    case "belly": { const y = link(index), splats = piece(y - .02, link(index + 1) + .02, [0, y, 0]); bindTo(splats, .15, -.03); return splats; }
    case "spine": { const splats = piece(crocChest - .02, crocNeck + .02, [0, crocChest, 0]); bindTo(splats, .15, -.03); return splats; }
    case "neck": {
      // Two links of it.
      const y = crocNeck + index * crocThroat[1], z = index * crocThroat[2], splats = piece(y - .02, index ? 1.76 : y + crocThroat[1] + .02, [0, y, z], index > 0);
      bindTo(splats, .13, -.03);
      return splats;
    }
    case "tail": return tailPiece(index);
    case "head": case "jaw": {
      if (!eyed) { eyed = true; socketEyes(crocClay, folkOrbit[crocForm]); }
      const lower = part === "jaw", splats = mouthParts({ ...crocHead, teeth: undefined }, lower, 0x54604c, 0x43201f), all = [...splats, ...crocTeeth(lower)];
      if (lower) { for (const s of all) s.p = [s.p[0], s.p[1] - crocHinge[1], s.p[2] - crocHinge[2]]; return all; }
      bindTo(splats, -.03, .11, [0, -.8, .6]);
      return [...all, ...eyeballs(folkOrbit[crocForm])];
    }
  }
  return [];
}
