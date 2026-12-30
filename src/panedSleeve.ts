import * as T from "three";
import { gloveCuffPoint, gloveSurface } from "./fittedAnatomy";
import { berserkerArmband, lineAt, Surface } from "./heroSurface";
import { armband, sleeve } from "./sleeveBend";
import type { Splat } from "./splats";

const { lerp, smoothstep, degToRad } = T.MathUtils;
const tau = Math.PI * 2;
// The outfit's shader tells the cloths and leathers apart by their roughness.
const linen = { m: 0, rough: .99, continuous: true };
const velvet = { m: 0, rough: .97, continuous: true };
const ribbon = { m: 0, rough: .97 };
const gauntletLeather = { m: 0, rough: .62, continuous: true };
const stitch = { m: 0, rough: .72 };
// Below .4, so that braid on the gauntlets bends with the leather (see splats.ts).
export const braid = { m: .36, rough: .46 };
const jet = 0x151210, gold = 0xc99a43, paleGold = 0xe6c274, snow = 0xdedad0, shadow = 0x86858a;
const white = new T.Color(snow), shade = new T.Color();

// Distance down the arm, then the reach outward, toward the body, and fore and
// aft. Two puffs are drawn in by the tie above the elbow and by the gauntlet.
const profile = [
  [-.05, .040, .046, .058], [.060, .062, .056, .078], [.100, .072, .058, .080], [.165, .097, .064, .095], [.200, .092, .063, .089],
  [sleeve.tie, .053, .048, .058], [.345, .070, .060, .069], [.441, .043, .042, .043], [sleeve.end, .037, .036, .037],
];
function girth(s: number) {
  let i = 0;
  while (i < profile.length - 2 && s > profile[i + 1][0]) i++;
  const a = profile[i], b = profile[i + 1], t = smoothstep(s, a[0], b[0]);
  return [lerp(a[1], b[1], t), lerp(a[2], b[2], t), lerp(a[3], b[3], t)];
}
function tube(side: number, s: number, a: number, relief = 0) {
  const sn = Math.sin(a), [out, inside, depth] = girth(s);
  // Ease between the outer and the inner half, without a corner at the front.
  const width = lerp(inside, out, smoothstep(sn, -.6, .6));
  return new T.Vector3(side * (width + relief) * sn, -s, -(depth + relief) * Math.cos(a));
}

// Angles from the front of the arm, over its outside to the back. The strips
// crowd the outside, and leave the linen open where the arm faces the chest.
const panes = [8, 40, 72, 104, 136, 168, 204, 246, 292].map(degToRad);
const top = .092;
// How freely the cloth stands between its ties: none at each, all in the middle.
const slack = (s: number) => s < sleeve.tie ? Math.sin(Math.PI * T.MathUtils.clamp((s - top) / (sleeve.tie - top), 0, 1))
  : Math.sin(Math.PI * T.MathUtils.clamp((s - sleeve.tie) / (.455 - sleeve.tie), 0, 1));
const halfPane = (s: number) => degToRad(lerp(15.5, 10.6, slack(s) ** .7));

function linenPuffs(s: Surface, side: number) {
  for (const [i, left] of panes.entries()) {
    const right = i + 1 < panes.length ? panes[i + 1] : panes[0] + tau, span = right - left;
    const wide = smoothstep(span, .6, 1.2), folds = wide > .5 ? 3 : 1.5, seed = i * 2.4 + side;
    // The height of the folds at a place, from -1 to 1.
    const fold = (u: number, v: number) => {
      const at = lerp(top - .012, sleeve.end, v), free = slack(at);
      // Gathers run out of each tie and die away over the fullest part, where
      // softer creases cross them at a slant.
      const gathers = (1 - .72 * free) * Math.cos(tau * folds * u + seed + 5 * v);
      const creases = free * Math.sin(58 * at + 5.2 * u + seed) * Math.sin(23 * at - 3.1 * u + seed * 1.7);
      return .55 * gathers + creases;
    };
    s.sheet((u, v) => {
      const at = lerp(top - .012, sleeve.end, v), bulge = Math.sin(Math.PI * u) ** 1.3;
      return tube(side, at, left + span * u, -.0025 + bulge * ((.010 + .003 * wide) * slack(at) + (.0036 + .0024 * wide) * fold(u, v)));
    }, wide > .5 ? 18 : 9, 62, (u, v) => {
      // Light is lost in the hollows, and along the strips that press on the cloth.
      const hollow = smoothstep(fold(u, v), -.75, .35), clear = smoothstep(Math.sin(Math.PI * u), .1, .75);
      return shade.setHex(shadow).lerp(white, (.25 + .75 * hollow) * (.35 + .65 * clear)).getHex();
    }, linen, .0008);
  }
}

function strips(s: Surface, side: number) {
  for (const [i, center] of panes.entries()) {
    const face = (u: number, at: number, lift = 0) => {
      const w = 2 * u - 1, free = slack(at);
      return tube(side, at, center + w * halfPane(at),
        .0045 + .0028 * (1 - w * w) + .0035 * free + .0012 * Math.sin(at * 47 + i * 2.1) * free + lift);
    };
    s.sheet((u, v) => face(u, lerp(top - .01, sleeve.end, v)), 6, 48, jet, velvet, .0009);
    // A turned edge gives the strip some thickness over the linen.
    for (const u of [0, 1]) s.sheet((x, v) => face(u, lerp(top, sleeve.end - .01, v), -.0055 * x), 2, 40, jet, velvet, .0008);
    // Braid: a flat cord with a lighter strand crossing back and forth over it.
    for (const u of [.075, .925]) {
      s.seam(lineAt(v => face(u, lerp(top, .459, v), .0008), 46), .0021, gold, braid);
      s.seam(lineAt(v => face(u + .028 * Math.sin(v * 150), lerp(top, .459, v), .0021), 92), .0010, paleGold, braid);
    }
  }
}

// A stuffed roll covers the seam at the shoulder, crossed by bars of braid.
function shoulderRoll(s: Surface, side: number) {
  const roll = (u: number, v: number, lift = 0) => {
    const a = tau * u, turn = Math.PI * (1.12 * v - .06), puff = Math.sin(turn);
    const outside = smoothstep(Math.sin(a), -.2, .85);
    return tube(side, .074 + .020 * outside - (.024 + .003 * outside) * Math.cos(turn), a,
      (.005 + .025 * outside) * puff + lift + .0012 * Math.cos(20 * a) * puff);
  };
  s.sheet((u, v) => roll(u, v), 52, 10, jet, velvet, .0009);
  for (let i = 0; i < 20; i++) {
    const u = (i + .5) / 20;
    if (Math.sin(tau * u) < -.8) continue;
    for (const shift of [-.0045, .0045])
      s.seam(lineAt(v => roll(u + shift, lerp(.06, .94, v), .0012), 9), .0018, shift < 0 ? gold : paleGold, braid);
  }
}

// The ribbon is tied in a bow on the outside, a little toward the back.
function tie(s: Surface, side: number) {
  const band = (u: number, v: number) =>
    tube(side, sleeve.tie + .013 * (v - .5) + .002 * Math.sin(tau * u), tau * u, .0085 + .002 * Math.sin(Math.PI * v));
  s.sheet(band, 40, 4, jet, velvet, .0009);
  const angle = degToRad(100), knot = tube(side, sleeve.tie, angle, .014);
  const out = new T.Vector3(side * Math.sin(angle), 0, -Math.cos(angle)), across = new T.Vector3(side * Math.cos(angle), 0, Math.sin(angle));
  const place = (x: number, y: number, z: number) => knot.clone().addScaledVector(across, x).addScaledVector(out, z).add(new T.Vector3(0, y, 0));
  s.items.push({ p: place(0, 0, .001).toArray(), s: [.0085, .0085, .0085], c: jet, ...ribbon });
  for (const d of [-1, 1]) {
    s.sheet((u, v) => {
      const a = tau * v, reach = (1 - Math.cos(a)) * .5;
      return place(d * (.004 + .036 * reach), -.012 * reach + .0095 * Math.sin(a) + .011 * (u - .5) * Math.cos(a * .5) ** 2 + .006 * (u - .5), .001 + .005 * reach + (u - .5) * .012);
    }, 4, 18, jet, velvet, .0009);
    const tail = (t: number) => place(d * (.004 + .017 * Math.sin(1.9 * t)), -.004 - (d < 0 ? .078 : .066) * t, .003 + .007 * Math.sin(Math.PI * t));
    s.sheet((u, v) => tail(v).addScaledVector(across, (u - .5) * .0085), 3, 14, jet, velvet, .0009);
    const end = tail(1);
    s.seam([end.toArray(), end.add(new T.Vector3(0, -.015, 0)).toArray()], .0026, gold, braid);
  }
}

// One straight sleeve. The vertex shader bends it with the arm.
export function panedSleeve(side: number): Splat[] {
  const s = new Surface();
  // A dome of dark cloth closes the sleeve over the shoulder, under the pauldron.
  s.sheet((u, v) => {
    const t = Math.PI * .5 * v, p = tube(side, .066 - .026 * Math.sin(t) + .030 * smoothstep(-Math.sin(tau * u), .1, .9) * Math.cos(t), tau * u, -.002);
    p.x *= Math.cos(t); p.z *= Math.cos(t);
    return p;
  }, 32, 10, jet, velvet, .0009);
  linenPuffs(s, side);
  strips(s, side);
  shoulderRoll(s, side);
  tie(s, side);
  return s.items;
}

// The Berserker armband as it is worn, snug around the puff that it draws in.
export const sleeveArmband = (side: number) => berserkerArmband(side, (angle, v, relief) => {
  const p = tube(side, lerp(armband.top, armband.bottom, v), side * angle);
  p.x *= armband.girth; p.z *= armband.girth;
  const out = Math.hypot(p.x, p.z), wide = 1 + (.019 + relief) / out;
  return p.set(p.x * wide, p.y, p.z * wide);
});

// Thick leather over a large hand. It grows about the middle of the grip, so
// the fingers still close around the hilt.
const handSize = 1.2;
// Black leather, with a stiff cuff that opens over the end of the sleeve.
export function gauntlet(side: number): Splat[] {
  const s = new Surface();
  const cuff = (u: number, v: number, lift = 0) => {
    const a = tau * u, sn = Math.sin(a);
    // The mouth is cut higher on the outside of the arm.
    const mouth = -.166 + .010 * sn - .005 * Math.cos(a), y = lerp(mouth, -.284, v);
    return gloveCuffPoint(side, a, y, .0035 + .025 * (1 - v) ** 1.6 * (1 + .25 * sn) + lift, handSize);
  };
  s.sheet((u, v) => cuff(u, v), 46, 22, 0x1d1a17, gauntletLeather, .0008);
  s.sheet((u, v) => cuff(u, .55 * v, -.0035), 40, 9, 0x100f12, gauntletLeather, .0008);
  s.seam(lineAt(u => cuff(u, 0, -.001), 60), .0026, 0x282420, stitch);
  s.seam(lineAt(u => cuff(u, .985, .001), 40), .0018, 0x282420, stitch);
  // Two lines of gold thread hold a running zigzag between them.
  for (const v of [.045, .185]) s.seam(lineAt(u => cuff(u, v, .0012), 64), .0010, gold, braid);
  const points = 26;
  s.seam(lineAt(t => cuff(t, .115 + .052 * (1 - 4 * Math.abs((t * points) % 1 - .5)), .0014), points * 4), .0012, paleGold, braid);
  // The side seam, sewn down to the wrist.
  s.sheet((u, v) => cuff(.70 + .02 * u, lerp(.2, 1, v), .0012), 3, 18, 0x25211d, gauntletLeather, .0006);
  return s.items.concat(gloveSurface(side, false, { leather: 0x1b1815, wear: 0x3d3834, seam: 0x2f2b27 }, handSize));
}
