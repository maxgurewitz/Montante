import type { Color, Vector3 } from "three";
import { bindTo, eyeballs, folkOrbit, folkSkin, growTeeth, mouthParts, shadeTo as ink, skinTone, socketEyes } from "./beastfolk";
import { crocForm } from "./bestiary";
import { abs, bump, Clay, clamp01, cloudy, cos, edgeOf, egg, max, min, PI, rod, sin, skinClay, step, strand, type V3 } from "./carve";
import type { Splat } from "./splats";

// The crocodile that walks: a person whose back was drawn out until there was
// nothing left to it but ribs. The trunk is one long shape from its pelvis to
// its skull, cut into links that bend like the links of its tail, so a wave can
// run through all of them.
export const crocBelly = [.10, .285, .47] as const;   // where each link of the back begins, from the pelvis
export const crocChest = .65, crocNeck = .99, crocThroat: V3 = [0, .20, -.035], crocCrown: V3 = [0, .20, -.075];
export const crocShoulder: V3 = [.205, .21, -.01], crocPelvis = .158;
export const crocTailRoot: V3 = [0, -.05, .004], crocTailLink: V3 = [0, -.012, .325];
export const crocHinge: V3 = [0, .095, -.045];
export const crocLip: V3 = [0, .10, -.72];

// It has no waist: as thick as the root of the tail behind it, the trunk runs on
// into the belly and swells slowly to the chest.
const wide = (y: number) => .176 + .048 * bump(y - .74, .30) + .006 * bump(y - .02, .20);
const deep = (y: number) => .182 + .016 * bump(y - .62, .30) + .010 * bump(y - .89, .16);
const lean = (y: number) => y < crocNeck ? .012 : -.10 * step(y, crocNeck, crocNeck + .34);
let whole: Clay | undefined;
function trunk() {
  if (whole) return whole;
  const neck = (y: number) => step(y, .87, 1.03), clay = new Clay().add((x, y, z) => {
    const n = neck(y), a = wide(y) * (1 - n) + (.142 - .034 * step(y, 1.17, 1.41)) * n, b = deep(y) * (1 - n) + (.130 - .050 * step(y, 1.15, 1.39)) * n, r = Math.hypot(x / a, (z - lean(y)) / b);
    return (r - 1) * min(a, b);
  }, 0);
  // Shoulders like a person's, a pelvis, and the blades behind.
  clay.add(rod([.02, crocChest + .245, .012], [.140, crocChest + .225, -.004], .046, .050), .06).add(egg([.080, crocChest + .10, .085], [.050, .100, .030], .1, .2), .04)
    .add(rod([.018, crocChest + .20, -.110], [.140, crocChest + .245, -.035], .013, .012), .016).add(egg([.066, crocChest + .11, -.105], [.062, .060, .028]), .03)
    .add(egg([.080, -.03, .045], [.088, .125, .100]), .05).add(rod([.03, .09, -.075], [.115, .07, -.03], .020, .020), .03)
    // All its strength is in the trunk: two columns up the whole of the back, the
  // broad muscles under the arms, a chest, and slips between the ribs.
  clay.add(strand([[.052, -.14, .152], [.058, .22, .158], [.062, .50, .162], [.062, .77, .166], [.050, 1.01, .104]], [.044, .048, .052, .058, .044]), .014)
    .add(strand([[.176, crocChest + .20, .035], [.190, crocChest + .04, .050], [.160, .49, .075], [.140, .26, .095]], [.046, .064, .054, .020]), .016)
    .add(strand([[.040, 1.29, .015], [.086, 1.05, .040], [.168, crocChest + .225, .018]], [.044, .068, .052]), .022)
    .add(egg([.080, crocChest + .150, -.158], [.088, .096, .044], .25), .020);
  for (let i = 0; i < 5; i++) clay.add(egg([.150 - .009 * i, crocChest - .02 - .054 * i, -.082 + .006 * i], [.022, .028, .060], .45), .018);
  // The belly in pads, in two rows.
  clay.raise((x, y, z) => { if (z > 0) return 0; const ax = abs(x), on = step(y, -.06, .02) * (1 - step(y, .59, .67)), v = (y - .10) / .100; return on * (.016 * (1 - step(ax, .070, .088)) * abs(sin(PI * v)) ** .5 - .010 * bump(x, .009) - .010 * bump(ax - .094, .014)); });
  // The cords of its throat.
  clay.add(rod([.03, crocChest + .23, -.09], [.058, 1.29, -.145], .030, .026), .04);
  // Ribs, all the way down. They circle it, and drop towards the breastbone.
  clay.raise((x, y, z) => { const m = step(y, .12, .22) * (1 - step(y, .77, .85)); return m ? .0012 * m * (.35 + .65 * step(y, .30, .47)) * (.75 + .25 * cos(y * 23)) * step(abs(x) + max(0, z) * .4, .03, .06) * cos((y + .30 * abs(x) * (z < 0 ? 1 : -.6)) * 2 * PI / .062) : 0; });
  // Knuckles of the spine down the middle of the back, and folds in the neck.
  clay.raise((x, y, z) => z > 0 ? .012 * bump(x, .017) * step(y, -.1, 0) * (.4 + .6 * cos(y * 2 * PI / .062)) : -.005 * bump(x, .010) * step(y, .15, .3));
  clay.raise((x, y, z) => y > .97 ? .0017 * step(-z, .02, .06) * cos(y * 150 + 3 * abs(x) * 30 + 2 * cos(y * 31)) : 0);
  // A navel, and nipples on its long chest.
  clay.raise((x, y, z) => z > .03 ? 0 : .005 * bump(abs(x) - .062, .009) * bump(y - .77, .009) - .010 * bump(x, .010) * bump(y - .16, .013));
  return whole = clay;
}
// Broad plates across the belly, small pebbles on the flanks.
function scaly(out: Color, x: number, y: number, z: number, belly: number) {
  const grid = 30, u = x * grid + .5 * (Math.floor(y * grid) & 1), v = y * grid, w = z * grid, cell = max(abs(cos(PI * u)), abs(cos(PI * v)) * .9, abs(cos(PI * w)) * .7);
  ink(out, 0x65684a, .26 * (1 - belly) * (1 - step(cell, .45, .80)));
  ink(out, 0x12150f, .70 * (1 - belly) * step(cell, .84, .98));
  ink(out, 0x8a7f5c, .50 * belly * step(cos(y * 2 * PI / .031), .55, .95));
}
// It is all but black above and cream below, with a ragged edge between the two.
// Broken dark bars hang from the back over the olive flanks. On the tail it is
// the other way about: that is dark, with pale bars up its sides. `up` goes from
// -1 under the belly to 1 along the spine, and `along` runs the length of it.
function tone(p: Vector3, out: Color, up: number, along: number, tail = 0) {
  const { x, y, z } = p, side = x > 0 ? 3.1 : 0, ragged = cloudy(x * 13 + side, y * 13, z * 13) - .5, soft = cloudy(x * 5 + side, y * 5 + 3, z * 5) - .5;
  const edge = up + .50 * ragged + .34 * soft, cream = 1 - step(edge, -.46, -.26), back = step(edge, .22, .62);
  skinTone(out, folkSkin[crocForm], p);
  ink(out, 0x5b5f3f, .80 * (1 - back) * (1 - .55 * tail));
  // No two bars are as wide, and some stop halfway.
  const wave = cos((along + .034 * soft + .012 * sin(along * 31 + side)) * 2 * PI / .150), broken = step(cloudy(x * 8 + side, y * 8 + 1, z * 8 + 5), .30, .52);
  ink(out, 0x191c12, .86 * (1 - tail) * step(wave, .05, .55) * broken * step(edge, -.42, -.10));
  ink(out, 0x1b1e14, .90 * back);
  // A few paler scales are left on the back, or it would be one black shape.
  ink(out, 0x595c3e, .42 * back * step(cloudy(x * 21, y * 21 + 9, z * 21), .62, .82));
  ink(out, 0xb6b27c, .92 * cream);
  ink(out, 0xa39970, .74 * tail * step(wave + .9 * soft + .5 * ragged, .42, .86) * (.10 + .90 * broken) * step(up + .35 * ragged, -.55, -.25) * (1 - step(up + .45 * ragged, .30, .62)));
  scaly(out, x, y, z, cream);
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
    out.set(0x23261a); ink(out, 0xc2b88e, .92 * step(h, .30, .85)); ink(out, 0x12150f, .5 * (1 - step(h, -.05, .2)));
  } });
}
function piece(from: number, to: number, origin: V3, neck = false): Splat[] {
  const clay = trunk(), splats = skinClay(clay, { from: [-.36, from, -.34], to: [.36, to, .32], grain: .0115, paint: (p, n, _s, out) => {
    const round = (p.z - lean(p.y)) / Math.hypot(p.x, p.z - lean(p.y), .02);
    tone(p, out, .6 * round + .4 * n.z, p.y);
    const m = step(p.y, .12, .22) * (1 - step(p.y, .77, .85)), c = cos((p.y + .30 * abs(p.x) * (p.z < 0 ? 1 : -.6)) * 2 * PI / .062);
    ink(out, 0xb2b592, .05 * m * step(c, .3, 1) * step(abs(n.x), .3, .8)); ink(out, 0x2f3a30, .05 * m * step(-c, .3, 1) * step(abs(n.x), .3, .8));
  } });
  const rows = [];
  for (let i = 0; i < 40; i++) {
    const y = -.06 + i * .068;
    if (y < from + .03 || y >= to - .035 && !neck || y > 1.27) continue;
    const pair = step(y, .50, .64) * (1 - step(y, 1.07, 1.19)), size = .040 + .026 * bump(y - .64, .36);
    for (const x of pair > .5 ? [-.042, .042] : [0]) { const z = edgeOf(clay, [x, y, lean(y)], [0, 0, 1]).z - .008; rows.push({ x, y, z, tall: size * (pair > .5 ? .86 : 1) }); }
  }
  splats.push(...crest(rows, 1));
  for (const s of splats) s.p = [s.p[0] - origin[0], s.p[1] - origin[1], s.p[2] - origin[2]];
  return splats;
}
const link = (i: number) => crocBelly[i] ?? crocChest;

function tailPiece(index: number): Splat[] {
  const count = 8, long = crocTailLink[2], at = (z: number) => clamp01((index + z / long) / count);
  const w = (t: number) => .176 * (1 - t) ** .92 + .010, h = (t: number) => .188 * (1 - t) ** .80 + .016;
  const clay = new Clay().add((x, y, z) => { const t = at(z), a = w(t), b = h(t), r = Math.hypot(x / a, (y + .012 * z / long) / b); return max((r - 1) * min(a, b), index === count - 1 ? z - long : z - long - .03, -z - .05); }, 0)
    // Four thick bundles run along it, with a groove between each two, and the
    // muscles in them lie in chevrons.
    .raise((x, y, z) => { const t = at(z), a = Math.atan2(y / h(t), x / w(t)), k = (1 - t) ** .8; return -.0230 * k * (1 - .65 * step(abs(sin(a)), .86, .97)) * cos(4 * a) + .0052 * k * cos((z + index * long) * 2 * PI / .078 + abs(abs(y) - h(t) * .5) * 26); });
  const splats = skinClay(clay, { from: [-.23, -.25, -.05], to: [.23, .25, long + .05], grain: .0105, paint: (p, n, _s, out) => tone(p, out, .6 * p.y / Math.hypot(p.x, p.y, .02) + .4 * n.y, p.z + index * long, step(index + p.z / long, 0, 1.4)) });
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
  .add(egg([0, .175, .010], [.132, .082, .165]), .05).add(egg([0, .125, -.06], [.120, .080, .125]), .05).add(egg([0, .108, .070], [.122, .098, .110]), .07).add(rod([0, .110, .075], [0, -.080, .072], .124, .084), .06)
  .add(egg([.112, .100, .010], [.046, .062, .095]), .04)
  // Forehead, temples and cheekbones.
  .add(egg([0, .206, -.030], [.112, .082, .116]), .05).add(egg([.080, .200, -.112], [.034, .024, .034]), .025)
  .add(rod([0, .118, -.11], [0, .116, -.36], .082, .044, .85), .035).add(rod([0, .118, -.30], [0, .104, -.70], .033, .024, .85), .03)
  .add(rod([0, .062, -.05], [0, .068, -.34], .082, .036, .85), .05).add(rod([0, .072, -.30], [0, .076, -.695], .026, .019, .8), .03)
  // Its tip is an upper lip.
  .add(egg([0, .108, -.708], [.037, .020, .034]), .02).add(egg([0, .074, -.710], [.032, .018, .030]), .015)
  .add(rod([.020, .264, -.146], [.092, .244, -.100], .017, .014), .036)
  .raise((x, y, z) => step(-z, .04, .09) * bump(abs(x), .07) * (.0036 * bump(y - .286, .024) * cos((y - .55 * max(0, .05 - abs(x))) * 250) - .0055 * bump(abs(x) - .010, .0045) * bump(y - .262, .020)))
  .dig(egg([.060, .222, -.172], [.030, .017, .024]), .030)
  .add(egg([.140, .185, .030], [.014, .034, .024], .1), .012).dig(egg([.154, .188, .024], [.010, .022, .015], .1), .006)
  .raise((x, y, z) => .0032 * step(-z, .13, .19) * (1 - step(-z, .64, .68)) * step(abs(x), .012, .030) * step(y, .11, .125) * cos(z * 2 * PI / .029) * (.6 + .4 * cos(x * 160)))
  // A person's nose, stretched with the rest of the face: it starts between the
  // eyes, its bridge runs the whole length of the snout, and the tip with its
  // wings and nostrils sits at the very end.
  .add(strand([[0, .262, -.142], [0, .214, -.200], [0, .172, -.310], [0, .150, -.440], [0, .141, -.570], [0, .144, -.690]], [.016, .017, .0145, .0125, .0120, .0145]), .016)
  .add(egg([0, .143, -.724], [.0205, .0200, .0260]), .016).add(egg([0, .132, -.736], [.0100, .0120, .0130]), .010).add(egg([.0260, .1335, -.712], [.0115, .0140, .0215], .15), .0065)
  .dig(egg([.0145, .1205, -.7310], [.0070, .0095, .0125]), .003).raise((x, y, z) => -.0035 * bump(Math.hypot(abs(x) - .022, (y - .150) * .9, (z + .712) * .5) - .010, .004) * step(-z, .68, .70) * step(y, .138, .146))
  .raise((x, y, z) => -.0030 * bump(x, .0055) * bump(y - .112, .010) * step(-z, .70, .72))
  // Plates over the skull and the cheeks.
  .raise((x, y, z) => .0024 * step(z, -.06, .0) * step(y, .15, .19) * (max(abs(cos(x * 80 + 1.2 * cos(z * 40))), abs(cos(z * 74 + 1.1 * cos(x * 50)))) < .92 ? 1 : -.4));
const crocHead = {
  clay: crocClay, back: crocHinge[2], tongue: .36, from: [-.21, -.21, -.81] as V3, to: [.21, .40, .27] as V3,
  // The line of the lips wanders like a real one's.
  mouth: (_x: number, z: number) => .094 + .016 * step(z, -.20, -.10) + .0035 * cos(z * 52) * snout(z), gap: (_x: number, z: number) => .010 * step(z, -.10, -.16),
  throat: new Clay().add(rod([0, .092, -.08], [0, .092, -.30], .036, .017), .01).add(rod([0, .092, -.30], [0, .094, -.70], .015, .012), .01),
  face: { from: [-.13, .02, -.800] as V3, to: [.13, .37, -.035] as V3 },
  tint(p: Vector3, n: Vector3, _shade: number, out: Color) {
    const { x, y, z } = p, ax = abs(x), lips = .094 + .016 * step(z, -.20, -.10);
    // Cream from the lips down and along the edge of the upper jaw, and dark over the skull.
    tone(p, out, max(clamp01((y - lips + .06) / .12) * 1.5 - .95 + .25 * n.y, clamp01((z - .02) / .10) * 1.6 - .5), z);
    // Paler over the face, as they are along the jaw.
    const face = (1 - step(ax, .070, .125)) * step(y, .12, .17) * (1 - step(y, .31, .37)) * step(-z, .02, .09) * (1 - step(-z, .20, .25));
    ink(out, 0x8a845c, .46 * face);
    // Thin sore skin is left close round the eyes, and nowhere else.
    ink(out, 0x8f6c56, .62 * (1 - step(Math.hypot((ax - .058) / .046, (y - .222) / .032), .55, 1.1)) * step(-z, .08, .12));
    ink(out, 0x23261c, .70 * bump(ax - .056, .036) * bump(y - .206, .016) * step(-z, .08, .11));
    ink(out, 0x1c2018, .70 * bump(y - (.268 - .22 * ax), .009) * step(-z, .07, .09) * step(ax, .012, .022) * (1 - step(ax, .082, .096)));
    // So is that of the nose, which grows paler up the bridge.
    const tip = step(-z, .655, .70) * step(y, .118, .128) * (1 - step(ax, .036, .046)), bridge = (1 - step(ax, .008, .020)) * step(n.y, .35, .75) * step(-z, .15, .20);
    ink(out, 0x8a6e54, max(.40 * tip, .22 * bridge)); ink(out, 0x7a4c3c, .16 * tip);
    ink(out, 0x0d0a08, bump(ax - .0145, .0068) * bump(y - .121, .0080) * step(-z, .716, .724));
    ink(out, 0x8f6a58, .4 * step(ax, .138, .148) * bump(y - .185, .03));
  },
};
function crocTeeth(lower: boolean): Splat[] {
  const row = new Clay(), sign = lower ? 1 : -1, { mouth, gap } = crocHead, lines: V3[][] = [];
  for (const side of [-1, 1]) for (let i = 0; i < 19; i++) {
    const z = -.185 - (i + (lower ? .5 : 0)) * .0282, y = mouth(0, z), out = edgeOf(crocClay, [0, y, z], [side, 0, 0]).x, x = out - side * .0065, r = y - sign * (gap(0, z) * .5 + .003);
    const long = .024 + .010 * abs(sin(i * 2.4)) + (i > 15 ? .010 : 0);
    const line: V3[] = [[x, r - sign * .006, z], [x + side * .009, r + sign * long, z + .003 * cos(i * 5)]];
    lines.push(line);
    row.add(rod(line[0], line[1], .0050, .0009), .001, false);
  }
  const teeth = skinClay(row, { from: [-.08, .02, -.76], to: [.08, .16, -.15], grain: .0036, rough: .22, shade: .4, paint: (p, _n, _s, out) => { out.set(0xd9cca0); ink(out, 0x6d5230, .8 * (1 - step(sign * (p.y - mouth(0, p.z)), -.006, .008))); } });
  growTeeth(teeth, lines);
  return teeth;
}

let eyed = false;
export function sculptCrocodile(part: string, index: number): Splat[] {
  switch (part) {
    case "hip": return piece(-.20, crocBelly[0] + .02, [0, 0, 0]);
    case "belly": { const y = link(index), splats = piece(y - .02, link(index + 1) + .02, [0, y, 0]); bindTo(splats, .15, -.03); return splats; }
    case "spine": { const splats = piece(crocChest - .02, crocNeck + .02, [0, crocChest, 0]); bindTo(splats, .15, -.03); return splats; }
    case "neck": {
      // Two links of it.
      const y = crocNeck + index * crocThroat[1], z = index * crocThroat[2], splats = piece(y - .02, index ? 1.43 : y + crocThroat[1] + .02, [0, y, z], index > 0);
      bindTo(splats, .13, -.03);
      return splats;
    }
    case "tail": return tailPiece(index);
    case "head": case "jaw": {
      if (!eyed) { eyed = true; socketEyes(crocClay, folkOrbit[crocForm]); }
      const lower = part === "jaw", splats = mouthParts({ ...crocHead, teeth: undefined, form: crocForm }, lower, 0x54604c, 0x43201f), all = [...splats, ...crocTeeth(lower)];
      if (lower) { for (const s of all) s.p = [s.p[0], s.p[1] - crocHinge[1], s.p[2] - crocHinge[2]]; return all; }
      bindTo(splats, -.03, .11, [0, -.8, .6]);
      return [...all, ...eyeballs(folkOrbit[crocForm])];
    }
  }
  return [];
}
