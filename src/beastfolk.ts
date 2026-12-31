import { Color, Matrix4, Quaternion, Vector3 } from "three";
import { bestiary, crocForm, isFolk } from "./bestiary";
import { abs, bump, Clay, clamp01, cloudy, cos, edgeOf, egg, exp, max, min, PI, rod, sin, skinClay, step, strand, type V3, within } from "./carve";
import { sculptCrocodile } from "./crocodile";
import type { EnemyPart } from "./enemySurface";
import { layStudy } from "./folkStudy";
import { growAlong, growHorn } from "./hornSurface";
import type { Splat } from "./splats";

// The animals drawn anew: a hyena, a wolf, a ram and a macaque that are nearly
// people. Bare, aged human skin over a body that shows what it lives on, with
// hands, and with a face that looks back. Each part is modelled around its own
// joint, like those of the others. Their hair grows in beastHair.ts.
const formOf = (species: string) => bestiary.findIndex(entry => entry.species === species);
export const ramFolk = formOf("folk-goat"), wolfFolk = formOf("folk-wolf"), hyenaFolk = formOf("folk-hyena"), apeFolk = formOf("folk-monkey");

type Tint = (p: Vector3, n: Vector3, shade: number, out: Color) => void;
interface Body {
  shoulder: number; pelvis: number; chest: number; neck: number; nose: number;
  // How long the bones are: upper arm, forearm to the palm, thigh and shin.
  arm: number; fore: number; thigh: number; shin: number;
}
export const folkBuild: Record<number, Body> = {
  [ramFolk]: { shoulder: .262, pelvis: .118, chest: .86, neck: 1.04, nose: -.13, arm: .46, fore: .49, thigh: .66, shin: .60 },
  [wolfFolk]: { shoulder: .402, pelvis: .152, chest: .86, neck: 1.04, nose: -.16, arm: .56, fore: .56, thigh: .72, shin: .60 },
  [hyenaFolk]: { shoulder: .345, pelvis: .138, chest: .80, neck: 1.00, nose: -.15, arm: .42, fore: .49, thigh: .46, shin: .41 },
  [crocForm]: { shoulder: .150, pelvis: .125, chest: .22, neck: .34, nose: 0, arm: .23, fore: .25, thigh: .42, shin: .39 },
  [apeFolk]: { shoulder: .208, pelvis: .112, chest: .56, neck: .655, nose: -.095, arm: .34, fore: .35, thigh: .36, shin: .31 },
};
// Where the jaw hangs, from the middle of the neck.
export const folkHinge: Record<number, V3> = { [ramFolk]: [0, .085, -.035], [wolfFolk]: [0, .075, -.05], [hyenaFolk]: [0, .085, -.05], [apeFolk]: [0, .07, -.05] };

// A spotted hyena's spots: dark, uneven blots a hand's breadth apart, no two of
// one size. Its hair takes them from the same place as its skin.
export function spotted({ x, y, z }: { x: number; y: number; z: number }, many = 1, seed = 0) {
  if (many <= 0) return 0;
  const g = 9, cx = Math.floor(x * g), cy = Math.floor(y * g), cz = Math.floor(z * g);
  const rand = (a: number, b: number, c: number, k: number) => { const v = sin(a * 127.1 + b * 311.7 + c * 74.7 + k * 41.3 + seed * 17.9) * 43758.5453; return v - Math.floor(v); };
  let ink_ = 0;
  for (let i = -1; i < 2; i++) for (let j = -1; j < 2; j++) for (let k = -1; k < 2; k++) {
    const a = cx + i, b = cy + j, c = cz + k;
    if (rand(a, b, c, 0) > .80 * many) continue;
    const dx = x * g - a - .15 - .7 * rand(a, b, c, 1), dy = y * g - b - .15 - .7 * rand(a, b, c, 2), dz = z * g - c - .15 - .7 * rand(a, b, c, 3), r = .30 + .17 * rand(a, b, c, 4);
    ink_ = max(ink_, 1 - step(Math.hypot(dx, dy * .85, dz) + .05 * sin(x * 90 + y * 70), r * .70, r * 1.08));
  }
  return ink_;
}
const mix = (a: number, b: number, t: number) => a + (b - a) * t;
export const shadeTo = (out: Color, c: number, t: number) => { if (t > 0) out.lerp(shadeOf(c), clamp01(t)); return out; };
const ink = shadeTo;
const shades = new Map<number, Color>();
const shadeOf = (c: number) => { let s = shades.get(c); if (!s) shades.set(c, s = new Color(c)); return s; };
// Skin is never one colour: blood under it, liver spots on it, and old scars.
function hide(out: Color, base: number, blood: number, stain: number, p: Vector3, spots = .5) {
  out.set(shadeOf(base));
  ink(out, blood, .30 * step(cloudy(p.x * 9 + 3, p.y * 7, p.z * 9), .35, .8));
  ink(out, stain, .55 * spots * step(cloudy(p.x * 26, p.y * 26 + 7, p.z * 26), .55, .95));
  ink(out, stain, .22 * step(cloudy(p.x * 5, p.y * 5, p.z * 5 + 4), .5, .8));
  return out;
}
export const skinTone = (out: Color, s: Skin, p: Vector3) => hide(out, s.base, s.blood, s.stain, p, s.spots);
export interface Skin { base: number; blood: number; stain: number; spots: number; bone: number }
export const folkSkin: Record<number, Skin> = {
  [ramFolk]: { base: 0x7a6a5c, blood: 0x664a3e, stain: 0x3c3029, spots: .4, bone: 0xb8a792 },
  [wolfFolk]: { base: 0x3c3836, blood: 0x42322e, stain: 0x1c1a1b, spots: .2, bone: 0x7d756e },
  [hyenaFolk]: { base: 0x86634b, blood: 0x6e4032, stain: 0x3a241a, spots: .4, bone: 0xc4a588 },
  [crocForm]: { base: 0x34382a, blood: 0x3c3626, stain: 0x171a13, spots: .4, bone: 0x9c9c78 },
  [apeFolk]: { base: 0xa67c68, blood: 0x9c6556, stain: 0x8a6151, spots: .1, bone: 0xcaa892 },
};

export interface Gaze { place: number[]; normal: number[]; radius: number; lidHeight: number; lidTilt: number; reach?: number[] }
export const folkOrbit: Record<number, Gaze> = {
  [hyenaFolk]: { place: [.060, .248, -.176], normal: [.26, .02, -.96], radius: .023, lidHeight: 1.30, lidTilt: .10 },
  [wolfFolk]: { place: [.062, .246, -.180], normal: [.20, .03, -.98], radius: .0215, lidHeight: .80, lidTilt: -.10 },
  [ramFolk]: { place: [.066, .262, -.138], normal: [.26, .03, -.96], radius: .0225, lidHeight: .80, lidTilt: -.34 },
  [crocForm]: { place: [.060, .222, -.146], normal: [.34, .05, -.94], radius: .0190, lidHeight: .70, lidTilt: -.26 },
  [apeFolk]: { place: [.050, .203, -.166], normal: [.16, .0, -.98], radius: .0250, lidHeight: 1.02, lidTilt: -.12 },
};
export const folkIris: Record<number, number> = { [hyenaFolk]: 0x1a0d07, [wolfFolk]: 0xe0a010, [ramFolk]: 0xc07a1c, [apeFolk]: 0x4a6030, [crocForm]: 0x62602e };

// A round one with something of the white around it, one that lies across, a
// bead that is dark all over, one that stands upright, and a round one alone.
export const folkPupil: Record<number, number> = { [apeFolk]: 0, [ramFolk]: 1, [hyenaFolk]: 2, [crocForm]: 0, [wolfFolk]: 0 };

// ---- The person inside
// Somebody is caught in every one of them. It shows in how they are built, never
// in their skin: a brow drawn up in pain, eyes with a white around them, a nose
// and cheekbones over the root of the muzzle, collarbones, ribs and hands.
// A forehead drawn up in the middle, and folds between the brows.
const anguish = (y: number, front: number) => (x: number, py: number, z: number) => step(-z, front - .10, front - .05) * bump(abs(x), .075) * (
  .0036 * bump(py - y - .045, .032) * cos((py - .55 * max(0, .05 - abs(x))) * 260) - .0050 * bump(abs(x) - .011, .0045) * bump(py - y - .010, .022));

// The person's own skin shows in two places, around the eyes and on the hands. The
// eyes have a bare ring of it, plainest at the lids, that fades little by little
// into the hide. From 0 to 1.
export function ringOf(form: number, x: number, y: number, z: number) {
  const { place: [cx, cy, cz], normal: [nx, ny, nz], radius: r } = folkOrbit[form], a = abs(x) - cx, b = y - cy, c = z - cz, n = Math.hypot(nx, ny, nz), deep = (a * nx + b * ny + c * nz) / n;
  if (deep < -1.3 * r || abs(a) > 4 * r || abs(b) > 4 * r) return 0;
  const away = Math.sqrt(max(0, a * a + b * b * 1.25 + c * c - deep * deep)) / r;
  return (1 - step(away + .6 * (cloudy(x * 55, y * 55, z * 55 + form) - .5), 1.0, 2.9)) * step(deep / r, -1.3, -.8);
}
function humanSkin(out: Color, form: number, p: Vector3) {
  const ring = ringOf(form, p.x, p.y, p.z);
  if (!ring) return;
  const { place: [cx, cy], radius: r } = folkOrbit[form], down = (p.y - cy) / r, across = (abs(p.x) - cx) / r;
  ink(out, 0xc4977a, .62 * ring);
  // Blood under it, a tired shadow below the eye, and red along the lids.
  ink(out, 0xb98062, ring * .18 * step(cloudy(p.x * 40, p.y * 40, p.z * 40), .45, .8));
  ink(out, 0x94605a, ring * .32 * bump(down + 1.35, .40) * bump(across, 1.3)); ink(out, 0xa04c40, ring * .28 * bump(Math.hypot(across, down * 1.5) - 1, .22));
}
// The hands have it from the fingertips up, and lose it over the wrist. `down` is
// how far below the wrist it is.
function humanHand(out: Color, form: number, p: Vector3, down: number) {
  const bare = step(down + .07 * (cloudy(p.x * 34, p.y * 34, p.z * 34) - .5), -.045, .085);
  if (!bare) return;
  // Against a dark hide a little of it goes a long way.
  const dark = form === wolfFolk || form === crocForm;
  ink(out, 0xc4977a, (dark ? .38 : .54) * bare);
  // Raw over the knuckles and at the tips, and grimy in between.
  ink(out, 0xa65f4c, bare * (dark ? .6 : 1) * (.24 * step(cloudy(p.x * 48 + 4, p.y * 48, p.z * 48), .50, .82) + .20 * step(down, .10, .17)));
  ink(out, 0x4a352a, bare * .30 * step(cloudy(p.x * 27, p.y * 27 + 8, p.z * 27), .55, .85));
}

// ---- Heads
// A neck as deep as the skull is high: it starts at the crown and goes straight
// over into the hump between the shoulders.
const nape = (clay: Clay, k: number, y = 0, z = 0, long = 1) => clay
  .add(muscle([[0, .285 + y, .035 + z], [0, .170 + y, .135 + z], [0, .17 - .18 * long, .135 + .065 * long + z], [0, .17 - .37 * long, .135 + .095 * long + z]], [.125 * k, .165 * k, .182 * k, .160 * k]), .06)
  .add(muscle([[.055 * k, .330 + y, .055 + z], [.085 * k, .160 + y, .165 + z], [.085 * k, .16 - .28 * long, .165 + .095 * long + z]], [.045 * k, .062 * k, .050 * k]), .04)
  .add(muscle([[.095 * k, .215 + y, z], [.128 * k, .060, .085 + z], [.120 * k, .06 - .20 * long, .085 + .045 * long + z]], [.034 * k, .046 * k, .040 * k]), .03);
const along: Record<number, V3> = { [hyenaFolk]: [0, -.6, .8], [wolfFolk]: [0, -.6, .8], [ramFolk]: [0, -.75, .66], [apeFolk]: [0, -.75, .66] };
interface Head {
  // Whose it is, if a person's skin shows around its eyes.
  form?: number;
  // How far behind the lips the tongue ends.
  tongue?: number;
  // The head with its mouth shut.
  clay: Clay;
  // Where the lips meet, and how far they stay apart from each other.
  mouth(x: number, z: number): number; gap(x: number, z: number): number;
  back: number;   // how far back it opens
  throat: Clay;   // the hollow of the mouth
  teeth?: { from: number; count: number; reach: number; long(u: number, lower: boolean): number; wide: number; ivory: number; inset: number;
    // Those of a hunter stand apart in the gum, each with its own place, length and
    // thickness: small ones in front, the fangs, and stout cones that break bones.
    upper?: readonly V3[]; below?: readonly V3[]; stain?: number };
  tint: Tint; face: { from: V3; to: V3 };
  from: V3; to: V3;
  extra?(head: Clay): Splat[];
}
const lipShade = (form: number) => form === apeFolk ? 0x74403a : form === wolfFolk ? 0x2a2022 : form === hyenaFolk ? 0x4a2c26 : 0x6a4238;

function hyenaHead(): Head {
  const s = folkSkin[hyenaFolk], clay = nape(new Clay(), 1)
    .add(egg([0, .27, -.02], [.122, .150, .150]), .05).add(egg([0, .17, -.07], [.105, .15, .115]), .05)
    // The muzzle, long and human at once, with full cheeks pulled up by the grin.
    .add(rod([0, .165, -.14], [0, .128, -.325], .080, .052), .06).add(egg([.066, .165, -.165], [.046, .040, .052]), .035)
    .add(rod([0, .066, -.09], [0, .052, -.285], .080, .046), .05).add(egg([0, .038, -.285], [.038, .030, .032]), .03)
    // The muscles that shut the jaw, from the temple to its corner.
    .add(egg([.098, .125, -.055], [.040, .095, .075], .15), .03).add(egg([.080, .300, -.060], [.040, .060, .075]), .04)
    // The brow, the bridge and the nose at the end of it.
    .add(rod([.022, .286, -.166], [.098, .298, -.118], .024, .018), .030).add(rod([0, .262, -.165], [0, .185, -.325], .028, .026), .035)
    .add(egg([0, .176, -.352], [.038, .028, .028]), .015).add(egg([.024, .168, -.345], [.018, .017, .020]), .012)
    .dig(egg([.060, .248, -.200], [.034, .028, .028]), .035).dig(egg([.018, .166, -.376], [.010, .008, .014]), .006)
    
    // Broad ears that run up to a blunt point.
    .add(rod([.128, .345, .006], [.196, .458, .022], .0225, .0052, .30), .018).dig(rod([.131, .350, -.018], [.190, .437, .000], .0215, .0040, .38), .010).add(egg([.112, .31, -.012], [.020, .030, .016]), .02)
    .raise((x, y, z) => .0022 * bump(abs(x), .08) * step(z, -.04, -.12) * step(y, .31, .33) * (1 - step(y, .38, .41)) * cos(y * 260 + 5 * cos(x * 26)))
    .raise((x, y, z) => .003 * step(abs(x), .055, .075) * bump(y - .15, .05) * bump(z + .18, .06) * cos(abs(x) * 170 + y * 130));
  return {
    clay, back: -.055, from: [-.28, -.38, -.42], to: [.28, .52, .40],
    mouth: (x, z) => .098 + .062 * step(z, -.30, -.12) + 1.6 * x * x, gap: (_x, z) => .030 * step(z, -.075, -.13),
    throat: new Clay().add(rod([0, .10, -.10], [0, .095, -.27], .055, .032, 1), 0),
    teeth: { from: -.10, count: 11, reach: 1.35, long: () => .02, wide: .0098, ivory: 0xc9a562, inset: .021, stain: 0x8a4c17,
      upper: [[.035, .013, .0062], [.095, .014, .0066], [.155, .020, .0080], [.245, .047, .0128], [.36, .020, .0098], [.48, .031, .0140], [.62, .036, .0162], [.76, .029, .0140]],
      below: [[.030, .012, .0056], [.085, .013, .0060], [.180, .046, .0126], [.300, .018, .0090], [.42, .029, .0136], [.55, .034, .0158], [.69, .031, .0148]] },
    face: { from: [-.14, -.02, -.41], to: [.14, .35, -.075] },
    tint(p, n, _shade, out) {
      const { x, y, z } = p, ax = abs(x);
      hide(out, s.base, s.blood, s.stain, p, .7);
      // Sandy under the fur, and dark over the muzzle and up to the eyes.
      ink(out, 0x8d7350, .62 * step(z, -.20, -.12)); ink(out, 0x170d08, .90 * spotted(p, step(z, .02, .10))); ink(out, 0x231a18, .80 * step(-z, .14, .21) * bump(ax, .10) * (1 - step(y, .26, .31)) * step(y, .06, .12));
      ink(out, 0x3a2620, .82 * step(-z, .20, .30) * step(y, .03, .09)); ink(out, 0x4d2a2c, .55 * bump(ax - .062, .05) * bump(y - .235, .034) * step(-z, .08, .12));
      ink(out, 0x140c0b, step(-z, .328, .342) * step(y, .148, .158)); ink(out, 0x0a0505, bump(ax - .018, .011) * bump(y - .166, .009) * step(-z, .35, .36));
      ink(out, 0x4a3530, .6 * step(y, .25, .30) * bump(ax - .152, .05) * step(-n.z, .3, .8) * step(ax, .10, .13));
      ink(out, 0x3a2620, .5 * bump(y - (.318 + .05 * ax), .011) * step(-z, .10, .13) * step(ax, .02, .03) * (1 - step(ax, .09, .11)));
    },
  };
}
// The end of a person's nose: a tip, a wing on either side with a fold around it,
// and nostrils that open downwards. The place is the middle of the tip.
const personNose = (clay: Clay, y: number, z: number, k: number) => clay
  .add(egg([0, y, z], [.0205 * k, .0200 * k, .0260 * k]), .016 * k).add(egg([0, y - .011 * k, z - .010 * k], [.0095 * k, .0120 * k, .0130 * k]), .008 * k)
  .add(egg([.0255 * k, y - .0095 * k, z + .012 * k], [.0115 * k, .0140 * k, .0215 * k], .15), .0065 * k)
  .dig(egg([.0142 * k, y - .0215 * k, z - .006 * k], [.0072 * k, .0095 * k, .0130 * k]), .003 * k)
  .raise((X, Y, Z) => -.0035 * k * bump(Math.hypot(abs(X) - .022 * k, (Y - y - .007 * k) * .9, (Z - z - .012 * k) * .5) - .010 * k, .004 * k) * step(-Z, -z - .044 * k, -z - .024 * k) * step(Y, y - .005 * k, y + .003 * k));
const nostrils = (out: Color, ax: number, py: number, pz: number, y: number, z: number, k: number) => ink(out, 0x090505, bump(ax - .0142 * k, .0066 * k) * bump(py - y + .0215 * k, .0080 * k) * step(-pz, -z - .008 * k, -z));
function wolfHead(): Head {
  const s = folkSkin[wolfFolk], clay = nape(new Clay(), .98)
    // A broad flat skull, a deep muzzle, and jaws that go back to the ears.
    .add(egg([0, .275, -.015], [.132, .125, .150]), .05).add(egg([0, .165, -.06], [.118, .13, .12]), .05)
    .add(rod([0, .176, -.15], [0, .150, -.368], .084, .053), .055).add(rod([0, .070, -.09], [0, .076, -.340], .078, .040), .045)
    .add(egg([.100, .135, -.060], [.042, .090, .080], .15), .03).add(egg([.084, .300, -.060], [.042, .055, .075]), .04).add(egg([.090, .200, -.135], [.036, .034, .060]), .035)
    // The brow frowns down to a long straight bridge.
    .add(rod([.018, .296, -.182], [.100, .276, -.128], .020, .017), .024).add(rod([0, .262, -.170], [0, .204, -.405], .028, .024), .03).add(egg([.088, .200, -.150], [.030, .022, .030]), .025).raise(anguish(.286, .17))
    .add(egg([.036, .140, -.350], [.030, .032, .046]), .02)
    .dig(egg([.062, .246, -.210], [.032, .022, .028]), .026)
    // Upright ears, wide at the root.
    .add(rod([.112, .350, .010], [.158, .505, .022], .0230, .0045, .30), .022).dig(rod([.114, .358, -.016], [.154, .480, .000], .0215, .0035, .38), .010)
    // It snarls: the skin bunches up beside the nose.
    .raise((x, y, z) => .0024 * bump(abs(x) - .036, .026) * step(-z, .22, .26) * (1 - step(-z, .33, .37)) * step(y, .15, .19) * cos(z * 175 + 60 * abs(x) + 1.6 * cos(y * 60)))
    .raise((x, y, z) => .003 * bump(abs(x), .08) * step(-z, .06, .12) * step(y, .305, .32) * (1 - step(y, .36, .39)) * cos(y * 230 + 4 * cos(x * 22)));
  personNose(clay, .192, -.424, 1.32);
  return {
    clay, back: -.06, from: [-.28, -.38, -.50], to: [.28, .56, .40], tongue: .050,
    mouth: (x, z) => .104 + .040 * step(z, -.34, -.12) + 1.3 * x * x, gap: (_x, z) => .030 * step(z, -.09, -.15),
    throat: new Clay().add(rod([0, .108, -.10], [0, .110, -.33], .058, .032), 0),
    teeth: { from: -.11, count: 11, reach: 1.4, long: () => .02, wide: .0098, ivory: 0xb5a37a, inset: .020, stain: 0x7a5a30,
      upper: [[.030, .013, .0060], [.080, .014, .0064], [.130, .019, .0076], [.215, .050, .0094], [.33, .017, .0080], [.43, .021, .0092], [.54, .026, .0110], [.67, .034, .0136], [.79, .022, .0110]],
      below: [[.026, .012, .0054], [.072, .013, .0058], [.155, .044, .0090], [.270, .015, .0074], [.37, .019, .0088], [.48, .023, .0100], [.60, .032, .0132], [.73, .022, .0110]] },
    face: { from: [-.14, -.01, -.49], to: [.14, .35, -.075] },
    tint(p, n, _shade, out) {
      const { x, y, z } = p, ax = abs(x);
      hide(out, s.base, s.blood, s.stain, p, .2);
      // The face is a lighter grey than the rest of him, lightest on the cheeks.
      const face = step(-z, .04, .13) * (1 - step(y, .31, .37)); ink(out, 0x74716f, .62 * face); ink(out, 0x8d8a87, .40 * face * bump(ax - .070, .045) * (1 - step(y, .21, .25)));
      ink(out, 0x2a2829, .50 * (1 - step(-z, .36, .40)) * step(-z, .16, .24) * bump(ax, .034) * step(y, .15, .20));
      ink(out, 0x7a6054, .60 * (1 - step(Math.hypot((ax - .061) / .050, (y - .246) / .040), .55, 1.1)) * step(-z, .11, .15)); ink(out, 0x4a2a2c, .60 * bump(ax - .062, .036) * bump(y - .228, .018) * step(-z, .12, .15)); ink(out, 0x17110f, .85 * bump(y - (.298 - .20 * ax), .010) * step(-z, .11, .13) * step(ax, .012, .022) * (1 - step(ax, .092, .108)));
      ink(out, 0x352c2b, .85 * step(-z, .365, .415) * step(y, .148, .162)); nostrils(out, ax, y, z, .192, -.424, 1.32); ink(out, 0x3a2e2e, .7 * step(y, .36, .40) * step(-n.z, .2, .7));
      ink(out, 0x141112, .8 * step(-z, .30, .32) * (1 - step(-z, .38, .39)) * step(ax, .02, .03) * step(cos(z * 420) * cos(y * 420), .45, .75) * step(y, .11, .125));
      // The scar across one eye.
      ink(out, 0xb08078, .9 * bump(x - (.058 + .12 * (y - .25)), .0055) * step(y, .15, .18) * (1 - step(y, .36, .38)) * step(-z, .08, .1));
    },
  };
}
function ramHead(): Head {
  const s = folkSkin[ramFolk], clay = nape(new Clay(), .80, -.02, -.005)
    // The long face of a goat, with the sunken cheeks of an old man.
    .add(egg([0, .295, -.015], [.104, .115, .130]), .05).add(rod([0, .165, -.085], [0, .112, -.290], .092, .056), .05).add(egg([0, .040, -.255], [.038, .034, .040]), .035)
    .add(rod([0, .085, -.06], [0, .050, -.24], .066, .040), .05).add(egg([.078, .135, -.050], [.034, .075, .060], .3), .03)
    .add(egg([.080, .225, -.105], [.026, .024, .042]), .03).add(rod([.018, .316, -.130], [.096, .290, -.080], .020, .017), .024).add(egg([.080, .212, -.110], [.028, .022, .030]), .025).raise(anguish(.305, .14))
    // The bridge of somebody's nose, drawn out into the muzzle of a goat.
    .add(rod([0, .298, -.132], [0, .238, -.190], .016, .024), .025).add(rod([0, .238, -.190], [0, .148, -.318], .026, .024), .035)
    .dig(egg([.066, .262, -.170], [.036, .027, .030]), .024).dig(egg([.080, .150, -.165], [.022, .040, .050]), .045)
    .add(rod([0, .090, -.312], [.036, .080, -.275], .015, .010), .014).add(rod([0, .062, -.300], [.030, .060, -.270], .013, .009), .012)
    // Ears that hang out to the side.
    .add(strand([[.098, .285, .010], [.165, .268, .018], [.265, .200, .010]], [.016, .030, .004], .40), .02).dig(strand([[.125, .274, -.008], [.172, .260, -.004], [.236, .216, -.004]], [.005, .017, .003], .5), .008)
    .raise((x, y, z) => .0030 * bump(abs(x), .07) * step(-z, .05, .1) * step(y, .315, .33) * (1 - step(y, .37, .39)) * cos(y * 250 + 4 * cos(x * 26)))
    .raise((x, y, z) => -.0040 * bump(abs(x) - (.034 + .34 * (.13 - y)), .006) * step(y, .05, .065) * (1 - step(y, .12, .14)) * step(-z, .20, .24));
  personNose(clay, .140, -.336, 1.42);
  return {
    clay, back: -.055, tongue: .075, from: [-.30, -.36, -.40], to: [.30, .46, .38],
    mouth: (x, z) => .076 - .9 * x * x + .010 * step(z, -.20, -.10), gap: () => .0016,
    throat: new Clay().add(rod([0, .072, -.09], [0, .074, -.245], .034, .022), 0),
    teeth: { from: -.12, count: 6, reach: 1.1, long: () => .013, wide: .0085, ivory: 0x9c8250, inset: .018 },
    face: { from: [-.13, .0, -.395], to: [.13, .36, -.06] },
    tint(p, n, _shade, out) {
      const { x, y, z } = p, ax = abs(x);
      hide(out, s.base, s.blood, s.stain, p, .45);
      ink(out, 0x9a7a66, .60 * (1 - step(Math.hypot((ax - .064) / .054, (y - .262) / .042), .55, 1.1)) * step(-z, .07, .11)); ink(out, 0x55302e, .62 * bump(ax - .066, .036) * bump(y - .242, .020) * step(-z, .08, .11)); ink(out, 0x5e5247, .7 * bump(y - (.318 - .28 * ax), .010) * step(-z, .07, .09) * step(ax, .012, .022) * (1 - step(ax, .088, .102)));
      ink(out, 0x6e443a, .42 * step(-z, .29, .33) * step(y, .100, .115)); nostrils(out, ax, y, z, .140, -.336, 1.42);
      ink(out, 0x4a2e2a, .75 * bump(y - .076, .015) * step(-z, .25, .27)); ink(out, 0x6e4a40, .5 * step(ax, .13, .16) * step(-n.z, .2, .7));
      // The horns have rubbed the skin raw where they break through it.
      ink(out, 0x7a2a22, .75 * bump(ax - .062, .040) * bump(y - .385, .035));
    },
    extra: () => horns(),
  };
}
// Heavy ribbed horns, once around and out.
function horns() {
  const splats: Splat[] = [];
  for (const side of [-1, 1]) {
    const curl = (t: number): [number, number, number] => { const a = -.62 + t * 5.0, r = .165 - .062 * t; return [side * (.070 + .10 * t ** .8 + .085 * t * t), .345 + r * sin(a + 1.05) * .92 + .01, .055 - r * cos(a + 1.05)]; };
    // The first of it is deep in the skull.
    const at = (t: number) => { const [x, y, z] = curl(t), k = 1 - step(t, 0, .13); return [mix(x, side * .040, k), mix(y, .325, k), mix(z, -.010, k)] as const; };
    const points = Array.from({ length: 27 }, (_, i) => at(i / 26)), radii = points.map((_, i) => .054 * (1 - i / 26) ** .72 + .005);
    const nearest = (x: number, y: number, z: number) => { let best = 0, d = 9; for (let i = 0; i < 27; i++) { const [a, b, c] = points[i], e = (a - x) ** 2 + (b - y) ** 2 + (c - z) ** 2; if (e < d) { d = e; best = i; } }
      const [a, b, c] = points[best], j = min(26, best + 1), k = max(0, best - 1), tx = points[j][0] - points[k][0], ty = points[j][1] - points[k][1], tz = points[j][2] - points[k][2];
      return best / 26 + ((x - a) * tx + (y - b) * ty + (z - c) * tz) / (tx * tx + ty * ty + tz * tz) * (j - k) / 26; };
    const clay = new Clay().add(strand(points, radii), 0, false).raise((x, y, z) => { const t = nearest(x, y, z); return .0052 * (1 - t) * cos(t * 175); });
    const horn = skinClay(clay, { from: [side < 0 ? -.40 : 0, .1, -.2], to: [side < 0 ? 0 : .40, .62, .3], grain: .0125, rough: .3, paint: (p, _n, _s, out) => {
      const t = nearest(p.x, p.y, p.z);
      out.set(shadeOf(0x6e5f4a)); ink(out, 0x2c221a, .45 - .45 * cos(t * 175)); ink(out, 0xa89878, .5 * t); ink(out, 0x241a14, .7 * step(t, .93, 1)); ink(out, 0x4a2a20, .55 * (1 - step(t, .05, .14)));
    } });
    growHorn(horn, "horn", s => step(nearest(...s.p), .30, 1), s => { const i = Math.round(clamp01(nearest(...s.p)) * 26), a = points[max(0, i - 1)], b = points[min(26, i + 1)]; return new Vector3(b[0] - a[0], b[1] - a[1], b[2] - a[2]); });
    splats.push(...horn);
  }
  return splats;
}
function apeHead(): Head {
  const s = folkSkin[apeFolk], clay = nape(new Clay(), .70, -.02, -.035, .62)
    // The round skull and the full cheeks of a cherub, with a grown man looking
    // out of them.
    .add(egg([0, .248, -.010], [.150, .142, .156]), .05).add(egg([0, .150, -.06], [.120, .102, .112]), .055)
    .add(rod([0, .118, -.12], [0, .110, -.188], .062, .044), .05).add(egg([0, .050, -.146], [.040, .032, .044]), .035).add(egg([0, .018, -.100], [.074, .036, .060]), .04)
    .add(egg([.074, .128, -.128], [.060, .056, .058]), .030)
    // A soft brow.
    .add(rod([.018, .250, -.166], [.088, .238, -.132], .015, .013), .030)
    .add(rod([0, .205, -.165], [0, .160, -.204], .013, .016), .025).add(egg([0, .154, -.218], [.020, .017, .016]), .010).add(egg([.016, .149, -.210], [.012, .011, .013]), .008)
    .dig(egg([.050, .203, -.190], [.033, .025, .030]), .022).dig(egg([.0105, .142, -.226], [.0058, .0055, .008]), .004)
    .add(rod([0, .100, -.226], [.032, .108, -.200], .013, .007), .010).add(rod([0, .076, -.220], [.027, .084, -.198], .014, .008), .010)
    .add(egg([.150, .200, .000], [.030, .046, .013], 0, -.25), .016).dig(egg([.156, .202, -.014], [.018, .031, .014], 0, -.25), .008)
    .raise((x, y, z) => -.0028 * bump(abs(x) - (.030 + .55 * (.150 - y)), .0055) * step(y, .085, .10) * (1 - step(y, .145, .16)) * step(-z, .13, .16))
    .raise((x, y, z) => -.0010 * bump(abs(x) - .052, .030) * step(-z, .12, .15) * bump(y - .176, .012) * (1 + cos(y * 700)))
    .raise((x, y, z) => .0009 * bump(abs(x), .07) * step(-z, .1, .13) * step(y, .252, .262) * (1 - step(y, .29, .31)) * cos(y * 300 + 4 * cos(x * 30)));
  return {
    clay, back: -.05, from: [-.26, -.36, -.30], to: [.26, .44, .38],
    // He smirks with one side only.
    mouth: (x, z) => .088 + .16 * max(-.05, min(.05, x)) + 6.5 * min(.05, abs(x)) ** 2 - .75 * max(0, min(.06, abs(x) - .056)), gap: () => .0012,
    throat: new Clay().add(rod([0, .090, -.08], [0, .092, -.180], .030, .016), 0),
    tongue: .070,
    teeth: { from: -.150, count: 6, reach: 1.12, long: (u, lower) => !lower && u > .36 && u < .56 ? .027 : .007, wide: .0085, ivory: 0xc8bc98, inset: .022 },
    face: { from: [-.125, .01, -.29], to: [.125, .32, -.06] },
    tint(p, n, _shade, out) {
      const { x, y, z } = p, ax = abs(x);
      hide(out, s.base, s.blood, s.stain, p, .25);
      ink(out, 0xb0604e, .42 * (1 - step(Math.hypot((ax - .078) / .056, (y - .132) / .050), .1, 1.2)) * step(-z, .08, .12));
      ink(out, 0x6e4438, .35 * bump(ax - .050, .036) * bump(y - .196, .030) * step(-z, .11, .14)); ink(out, 0x4a302a, .35 * bump(ax - .050, .030) * bump(y - .176, .012) * step(-z, .12, .15));
      ink(out, 0x5c3a32, .28 * step(-z, .17, .23) * step(y, .06, .08) * (1 - step(y, .16, .18)));
      ink(out, 0x5a2e2a, .8 * step(-z, .20, .22) * bump(y - (.088 + .16 * x + 6.5 * x * x), .012) * step(.052 - ax, 0, .01)); ink(out, 0x120707, bump(ax - .0105, .0060) * bump(y - .142, .0060) * step(-z, .208, .216));
      ink(out, 0x3a2820, .75 * bump(y - (.258 - .18 * ax), .009) * step(-z, .11, .13) * (1 - step(ax, .092, .106)));
      ink(out, 0x7a5044, .5 * step(ax, .13, .15) * step(-n.z, .2, .7));
    },
  };
}
const heads: Record<number, () => Head> = { [hyenaFolk]: hyenaHead, [wolfFolk]: wolfHead, [ramFolk]: ramHead, [apeFolk]: apeHead };
const built = new Map<number, Head>();
const headOf = (form: number) => { let h = built.get(form); if (!h) { built.set(form, h = heads[form]()); h.form = form; socketEyes(h.clay, folkOrbit[form]); } return h; };

export function teethOf(h: Pick<Head, "clay" | "mouth" | "gap" | "teeth">, lower: boolean): Splat[] {
  const { clay, mouth, gap, teeth } = h, row = new Clay(), sign = lower ? 1 : -1;
  if (!teeth) return [];
  const { from, reach, long, wide, ivory, inset } = teeth, box = { a: [9, 9, 9], b: [-9, -9, -9] }, roots: V3[] = [], arch: [number, number, number, number, number][] = [];
  // Along the gum, one tooth beside the next.
  for (let i = 0; i <= 60; i++) {
    const a = i / 60 * reach, dx = sin(a), dz = -cos(a), first = edgeOf(clay, [0, mouth(0, from - .1), from], [dx, 0, dz]), out = edgeOf(clay, [0, mouth(first.x, first.z), from], [dx, 0, dz]), x = out.x - dx * inset, z = out.z - dz * inset, last = arch.at(-1);
    arch.push([x, z, dx, dz, last ? last[4] + Math.hypot(x - last[0], z - last[1]) : 0]);
  }
  const whole = arch.at(-1)![4], hunter = lower ? teeth.below : teeth.upper, spot = (run: number) => { const k = max(1, arch.findIndex(p => p[4] >= run)), p = arch[k - 1], q = arch[k], t = (run - p[4]) / max(1e-6, q[4] - p[4]); return [0, 1, 2, 3].map(n => mix(p[n], q[n], t)); };
  if (hunter) {
    const gums = new Clay(), fangs: V3[][] = [], line = (x: number, z: number) => mouth(x, z) - sign * (gap(x, z) * .5 + .004), low = { a: [9, 9, 9], b: [-9, -9, -9] };
    const ridge = Array.from({ length: 17 }, (_, i): V3 => { const [x, z, dx, dz] = spot(i / 16 * whole * .84); return [x - dx * .002, line(x, z) + sign * .001, z - dz * .002]; });
    gums.add(strand(ridge, ridge.map(() => .0082)), 0);
    for (const [u, long_, w] of hunter) {
      const [x, z, dx, dz] = spot(u * whole), y = line(x, z), fang = long_ > .04, uneven = .92 + .16 * abs(sin(u * 37 + sign));
      const base: V3 = [x, y + sign * w * .45, z], mid: V3 = [x + dx * .003, y + sign * long_ * .42, z + dz * .003], end: V3 = [x - dx * (fang ? .005 : .001), y + sign * long_ * uneven, z - dz * (fang ? .005 : .001)];
      fangs.push([base, end]);
      row.add(strand([base, mid, end], [w * .90, w * .80, fang ? .0024 : w * .42]), .001);
      gums.add(egg([x, y + sign * .003, z], [w * 1.12, .009, w * 1.12]), .008);
    }
    for (const p of ridge) for (const k of [0, 1, 2]) for (const v of k ? [p[k]] : [p[k], -p[k]]) { low.a[k] = min(low.a[k], v - .075); low.b[k] = max(low.b[k], v + .075); }
    const from_ = low.a as unknown as V3, to_ = low.b as unknown as V3;
    const bites = skinClay(row, { from: from_, to: to_, grain: .0034, rough: .20, shade: .5, paint: (p, _n, _s, out) => {
        const h = sign * (p.y - line(p.x, p.z)); out.set(shadeOf(ivory)); ink(out, teeth.stain ?? 0x6b4a26, .85 * (1 - step(h, .008, .024)) + .25 * step(cloudy(p.x * 90, p.y * 30, p.z * 90), .5, .9));
      } });
    growTeeth(bites, fangs);
    return [
      ...skinClay(gums, { from: from_, to: to_, grain: .0046, rough: .5, shade: .8, paint: (p, _n, _s, out) => { out.set(shadeOf(0x6b3735)); ink(out, 0x2a1414, .5 * step(cloudy(p.x * 60, p.y * 60, p.z * 60), .5, .8)); } }),
      ...bites,
    ];
  }
  const many = Math.floor(whole / (wide * 1.92)), lines: V3[][] = [];
  for (let i = -many; i <= many; i++) {
    const run = (abs(i) + (lower ? .5 : 0)) / many * whole;
    if (run > whole || lower && i === many) continue;
    const k = max(1, arch.findIndex(p => p[4] >= run)), [p, q] = [arch[k - 1], arch[k]], t = (run - p[4]) / max(1e-6, q[4] - p[4]), side = i < 0 ? -1 : 1;
    const x = side * mix(p[0], q[0], t), z = mix(p[1], q[1], t), dx = side * mix(p[2], q[2], t), dz = mix(p[3], q[3], t), u = side * run / whole;
    const y = mouth(x, z) - sign * (gap(x, z) * .5 + .006), l = long(u, lower), fang = l > .03, w = wide * (fang ? 1.1 : .92 + .12 * sin(i * 5.3 + sign));
    const ax: V3 = [x, y - sign * .010, z], bx: V3 = [x * .985 + dx * (fang ? .002 : 0), y + sign * (l - w * .5) * (1 + .12 * sin(i * 3.1)), z + dz * (fang ? .005 : 0)];
    // A person's teeth are blunt and flat; a fang is neither.
    if (fang) row.add(rod(ax, bx, w * .92, .0014), .001, false);
    else { const tall = abs(bx[1] - ax[1]) * .5 + w * .35, cy = (ax[1] + bx[1]) / 2, lean = .05 * sin(i * 7.7); row.add(within((px, py, pz) => { const X = px - x, Y = py - cy, Z = pz - z, along = X * -dz + Z * dx - lean * Y, out = X * dx + Z * dz, taper = 1 - .16 * clamp01(-sign * Y / tall * .5 + .5); return (Math.pow(Math.pow(abs(along) / (w * taper), 3.2) + Math.pow(abs(out) / (w * .72), 2.4) + Math.pow(abs(Y) / tall, 4), 1 / 3) - 1) * w * .72; }, [x, cy, z, tall + w]), .0006, false); }
    roots.push([x, y, z]); lines.push([ax, bx]);
    for (const [k, v] of [x, y, z].entries()) { box.a[k] = min(box.a[k], v - .075); box.b[k] = max(box.b[k], v + .075); }
  }
  if (!roots.length) return [];
  const bites = skinClay(row, { from: box.a as unknown as V3, to: box.b as unknown as V3, grain: .0036, rough: .22, shade: .55, paint: (p, _n, _s, out) => {
    let near = roots[0]; for (const r of roots) if ((r[0] - p.x) ** 2 + (r[2] - p.z) ** 2 < (near[0] - p.x) ** 2 + (near[2] - p.z) ** 2) near = r;
    out.set(shadeOf(ivory)); ink(out, 0x6b4a26, .85 * (1 - step(sign * (p.y - near[1]), -.002, .016)));
  } });
  growTeeth(bites, lines);
  return bites;
}
// Each belongs to the tooth that it is nearest to.
export function growTeeth(splats: readonly Splat[], teeth: readonly V3[][], kind: "tooth" | "claw" = "tooth") {
  const rows = teeth.map((): Splat[] => []), off = ([a, b]: V3[], [x, y, z]: readonly number[]) => {
    const d = [b[0] - a[0], b[1] - a[1], b[2] - a[2]], t = clamp01(((x - a[0]) * d[0] + (y - a[1]) * d[1] + (z - a[2]) * d[2]) / (d[0] ** 2 + d[1] ** 2 + d[2] ** 2));
    return Math.hypot(x - a[0] - d[0] * t, y - a[1] - d[1] * t, z - a[2] - d[2] * t);
  };
  for (const s of splats) { let best = 0, least = 9; for (const [i, line] of teeth.entries()) { const d = off(line, s.p); if (d < least) { least = d; best = i; } } rows[best].push(s); }
  for (const [i, row] of rows.entries()) growAlong(row, kind, teeth[i]);
}
export function mouthParts(h: Head, lower: boolean, lip: number, tongue: number): Splat[] {
  const { clay, mouth, gap, back, throat, tint } = h;
  const hollow = (x: number, y: number, z: number) => throat.uncut(x, y, z);
  // Both halves of the same head. The upper one keeps everything behind the hinge.
  const half = clay.within((x, y, z) => {
    const line = mouth(x, z), open = gap(x, z) * .5, cut = lower ? max(y - line + open, z - (back + .055)) : min(line + open - y, back - z);
    return max(lower ? cut : -min(-cut, 9), -hollow(x, y, z));
  });
  const skin = skinClay(half, { from: h.from, to: h.to, grain: .0092, fine: [{ ...h.face, grain: .0046 }], paint: (p, n, shade, out) => {
    const inside = clay.uncut(p.x, p.y, p.z) < -.0035, line = mouth(p.x, p.z), off = lower ? line - gap(p.x, p.z) * .5 - p.y : p.y - line - gap(p.x, p.z) * .5;
    if (inside) { out.set(shadeOf(0x4a1a1c)); ink(out, 0x5e302e, .8 * (1 - step(-clay.uncut(p.x, p.y, p.z), .004, .026))); return; }
    tint(p, n, shade, out);
    if (!lower && h.form !== undefined) humanSkin(out, h.form, p);
    if (p.z < back - .02) ink(out, lip, .8 * (1 - step(off, .002, .011)));
  } });
  if (!lower) return skin;
  // A tongue that lies in it.
  const z0 = h.teeth ? h.teeth.from : -.1, front = edgeOf(clay, [0, mouth(0, z0), z0], [0, 0, -1]).z + (h.tongue ?? .038);
  const flesh = new Clay().add(strand([[0, mouth(0, z0) - .030, z0 + .02], [0, mouth(0, (z0 + front) / 2) - .020, (z0 + front) / 2], [0, mouth(0, front) - .022, front]], [.030, .027, .016], .8), 0).raise(x => -.006 * bump(x, .005));
  return [...skin, ...skinClay(flesh, { from: [-.06, -.05, front - .04], to: [.06, .25, z0 + .06], grain: .0085, rough: .36, shade: .8, paint: (_p, _n, _s, out) => { out.set(shadeOf(tongue)); } })];
}
// The lids are part of the face: a fold of skin over the ball of the eye, and an
// opening in it with a corner on either side. The ball itself turns.
export function socketEyes(clay: Clay, { place: [cx, cy, cz], normal, radius: r, lidHeight, lidTilt }: Gaze) {
  const axis = new Vector3(...normal).normalize(), right = new Vector3(0, 1, 0).cross(axis).normalize(), rise = axis.clone().cross(right);
  const local = (x: number, y: number, z: number) => { const a = x - cx, b = y - cy, c = z - cz; return [a * right.x + b * right.y + c * right.z, a * rise.x + b * rise.y + c * rise.z, a * axis.x + b * axis.y + c * axis.z]; };
  // Towards the nose is +X here.
  const slit = (X: number, Y: number) => { const e = 1 - (X / (.98 * r)) ** 2, y = Y + lidTilt * X; return max(y - .50 * lidHeight * r * e, -y - .36 * lidHeight * r * e); };
  return clay.add(egg([cx, cy, cz], [r * 1.15, r * 1.12, r * 1.15]), .016)
    .dig((x, y, z) => { const [X, Y, Z] = local(x, y, z); return max(slit(X, Y) * .75, .30 * r - Z); }, .0022)
    // The crease over the upper lid, and the bags under the lower one.
    .raise((x, y, z) => { const [X, Y, Z] = local(abs(x), y, z); if (Z < 0 || abs(X) > r * 1.8 || abs(Y) > r * 2) return 0; const s_ = slit(X, Y), e = bump(X, r * 1.2); return e * (Y > 0 ? -.0042 * bump(s_ - r * .34, r * .10) : -.0030 * bump(s_ - r * .30, r * .09) - .0034 * bump(s_ - r * .80, r * .13) + .0030 * bump(s_ - r * .55, r * .2)); });
}
export const eyeballs = ({ place: [x, y, z], normal, radius: r }: Gaze): Splat[] => [-1, 1].map(side => {
  const axis = new Vector3(normal[0] * side, normal[1], normal[2]).normalize(), right = new Vector3(0, 1, 0).cross(axis).normalize();
  return { p: [x * side, y, z], s: [r, r, r], q: new Quaternion().setFromRotationMatrix(new Matrix4().makeBasis(right, axis.clone().cross(right), axis)), c: 0x9c8277, skin: "eye", rough: .1 };
});

// ---- Bodies
interface Trunk { deep: number; wide: number; waist: number; ribs: number; meat: number; cords: number; belly: number; neckWide: number }
const trunks: Record<number, Trunk> = {
  [hyenaFolk]: { deep: .198, wide: .226, waist: .202, ribs: .0110, meat: .56, cords: 1, belly: -.05, neckWide: .108 },
  [ramFolk]: { deep: .165, wide: .196, waist: .138, ribs: .0080, meat: .52, cords: 1, belly: -.03, neckWide: .092 },
  [wolfFolk]: { deep: .205, wide: .262, waist: .196, ribs: .0030, meat: 1.15, cords: .35, belly: 0, neckWide: .125 },
  [crocForm]: { deep: .15, wide: .15, waist: .1, ribs: 0, meat: .62, cords: 1, belly: 0, neckWide: .06 },
  [apeFolk]: { deep: .158, wide: .186, waist: .188, ribs: 0, meat: .60, cords: 0, belly: .130, neckWide: .094 },
};
const muscle = (points: readonly V3[], radii: readonly number[], flat = 1) => strand(points, radii, flat);
function torso(form: number) {
  const b = folkBuild[form], t = trunks[form], top = b.chest, w = b.shoulder, m = t.meat, scale = top / .85, nz = b.nose, ny = b.neck, lean = m < .6, k = fullness[form] ? .016 : .010 + .022 * m;
  const clay = new Clay()
    // The cage of the ribs, the spine under it, and what is left of a belly.
    .add(egg([0, top * .68, .010], [t.wide * .92, top * .36, t.deep * .94]), .05).add(egg([0, top * .88, .02], [t.wide * .72, top * .16, t.deep * .72]), .05)
    .add(egg([0, top * .16, .016], [t.waist, top * .34, t.waist * .78]), .09)
    .add(muscle([[0, top * .90, .035], [0, ny - .02, nz * .55 + .02], [0, ny + .07, nz + .012]], [t.neckWide * 1.25, t.neckWide * 1.02, t.neckWide]), .06)
    // Across the shoulders: the blade behind, the slope of the neck above.
    .add(rod([.05, top + .01, .040], [w * .80, top - .01, .018], .050 * scale + .012 * m, .046 * scale + .018 * m), .05)
    .add(muscle([[.018, ny + .03, nz + .055], [w * .30, top + .070, .050], [w * .80, top + .020, .025]], [.026 + .014 * m, .034 + .030 * m, .024 + .014 * m]), k + .014)
    .add(egg([w * .50, top * .80, t.deep * .66], [.088 * scale + .02 * m, .130 * scale, .036 + .016 * m], .1, .25), .055)
    // What lies under the collarbone, out to the arm.
    .add(egg([w * .46, top * .925, -t.deep * .20], [w * .50, top * .105, t.deep * .52], 0, -.12), .05);
  pelvis(clay, form, -.12);
  // The hump of a hyena: all the muscle it has goes into carrying its head.
  // The others carry theirs the same way, on somewhat less.
  const h = form === hyenaFolk ? 1 : form === wolfFolk ? .98 : form === ramFolk ? .78 : .56, high = ny - top;
  clay.add(egg([0, top - .02 * h, .130 * h], [.170 * h, .200 * h, .155 * h], -.35), .08)
    .add(muscle([[.050 * h, ny - .02, .060 * h], [.085 * h, top, .215 * h], [.070, top * .60, t.deep * .89]], [.062 * h, .070 * h, .024]), .05)
    .add(muscle([[.095 * h, ny - .04, -.060], [.150 * h, top + high * .25, .030], [w * .72, top * .98, .045]], [.050 * h, .060 * h, .036]), .05);
  // Its back is one long bow of muscle, from the nape over the shoulders, where it
  // stands highest, and down to the rump, with nothing to break the line.
  if (form === hyenaFolk) clay.add(muscle([[.050, ny + .01, .050], [.095, top + .115, .175], [.125, top - .04, .245], [.120, top - .23, .238], [.095, top - .43, .182], [.070, top - .62, .110], [.060, top - .80, .060]], [.100, .150, .178, .174, .154, .128, .100]), .12);
  if (form !== apeFolk) clay
    // Collarbones, and the cords that run from them to the ears.
    .add(muscle([[.016, top - .030, -t.deep * .74], [w * .42, top + .012, -t.deep * .62], [w * .82, top + .020, -.040]], [.014, .012, .014]), .022)
    .add(muscle([[.014, top - .035, -t.deep * .74], [.036, top + .07, nz * .5 - t.neckWide * .72], [.048, ny + .04, nz - .010]], [.009, .014 + .006 * m, .013]), .020);
  // The caps of the shoulders, so that the arm grows out of the trunk.
  const f = haunch[form] ?? fullness[form] ?? 0; if (f) clay.add(egg([w * .90, top - .012, .004], [.088 * f, .080 * f, .078 * f]), .05);
  // The hyena's are heavy: a thick cap over each joint, and the slope that ties it
  // to the neck.
  if (form === hyenaFolk) clay.add(egg([w * .92, top + .020, .010], [.142, .128, .134], 0, .25), .05)
    .add(muscle([[.075, ny - .04, .010], [w * .55, top + .100, .060], [w * .92, top + .055, .020]], [.055, .078, .064]), .08);
  // The chest, in three bundles that come together under the arm.
  const px = w * .82, py = top * .86, pz = -.045;
  if (form !== apeFolk) for (const [y, z, r] of [[.93, .70, .7], [.84, .82, 1], [.74, .86, .85]]) clay.add(muscle([[.020, top * y, -t.deep * z], [w * .42, top * (y * .72 + .235), -t.deep * (.74 + .06 * m)], [px, py, pz]], [.012 + .010 * m, (.020 + .036 * m * (f ? .66 : 1)) * r, .015 + .016 * m], .62), k);
  // The flanks go straight down to the hips.
  clay.add(muscle([[t.wide * .52, top * .52, .012], [t.waist * .62, top * .24, .014], [t.waist * .66, .00, .014]], [t.deep * .52, t.waist * .50, t.waist * .52]), .06);
  // The wide muscle of the back, down to the waist, and the ones that lie over the ribs like fingers.
  clay.add(muscle([[w * .78, top * .80, .045], [t.wide * .84, top * .58, .055], [t.waist * .78, top * .24, .055]], [.030 + .030 * m, .024 + .034 * m, .012 + .008 * m], .7), k + .02);
  if (t.belly > 0) clay.add(egg([0, top * .30, -t.waist * .30], [t.waist * .98, top * .40, t.waist * .80 + t.belly * .5]), .09);
  else if (!lean) clay.add(egg([0, top * .22, -t.waist * .35], [t.waist * .85, top * .24, t.waist * .55]), .05);
  // A starved belly is drawn in below the ribs.
  if (t.belly < 0 && form !== hyenaFolk) clay.dig(egg([0, top * .24, -t.waist * 1.14], [t.waist * 1.05, top * .20, t.waist * .52]), .08);
  // The belly: two rows of flat pads with a line down the middle, and the slant
  // edge of the ribs above them.
  if (f && form !== apeFolk && form !== hyenaFolk) clay.raise((x, y, z) => { if (z > 0) return 0; const ax = abs(x), v = y / top, on = step(v, .02, .10) * (1 - step(v, .50, .58)), half = t.waist * .46; return on * (.007 * (1 - step(ax, half * .82, half * 1.12)) - .010 * bump(ax, .012) - .008 * (1 - step(ax, half * .8, half)) * (bump(v - .40, .020) + bump(v - .285, .020) + bump(v - .17, .020)) - .006 * bump(ax - half * 1.14, .014)); });
  if (form === hyenaFolk) for (const [i, y] of [.40, .30, .20].entries()) clay.add(egg([.030 + .008 * m, top * y, -t.waist * (.80 - .10 * i) + (lean ? .022 : -.010) * (1 - i * .2)], [.024 + .008 * m, top * .042, .014 + .010 * m]), .010);
  // Two ridges along the spine, and its knuckles between them.
  clay.add(muscle([[.034, .02, t.waist * .60], [.040, top * .5, t.deep * .80], [.036, top * .86, t.deep * .74]], [.020 + .018 * m, .020 + .018 * m, .016 + .012 * m]), .025);
  if (lean) clay.raise((x, y, z) => z < 0 ? 0 : (form === hyenaFolk ? .006 : .013) * bump(x, .015) * step(y, -.02, .05) * (.35 + .65 * cos(y * 2 * PI / .062) ** 2) * (1 - step(y, ny - .05, ny + .02)));
  else if (form === wolfFolk) clay.raise((x, y, z) => -.012 * bump(x, .018) * step(z, .02, .08));
  // Below the waist it dives under the skin of the hips.
  clay.raise((_x, y) => -.016 * step(-y, .10, .19));
  // The ribs drop towards the front, and fade out under muscle.
  const slant = (x: number, z: number) => abs(x) * (z < 0 ? .50 : -.28), pitch = .058 * scale;
  const ribs = (x: number, y: number, z: number) => { const ax = abs(x), v = y + slant(x, z); return step(v, top * .34, top * .46) * (1 - step(v, top * .92, top * 1.02)) * step(ax, .030, .070) * (form === hyenaFolk ? 1 - step(z, .02, .12) : 1) * (z < 0 ? 1 - .85 * step(v, top * .74, top * .84) : .75) * (1 - .5 * m); };
  if (t.ribs) clay.raise((x, y, z) => { const much = ribs(x, y, z); if (much < .01) return 0; const c = .5 + .5 * cos((y + slant(x, z)) * 2 * PI / pitch); return t.ribs * much * (c * c * (3 - 2 * c) - .5); });
  // Navel and nipples.
  if (form !== apeFolk) clay.raise((x, y, z) => z < 0 ? .006 * bump(abs(x) - w * .46, .010) * bump(y - top * .755, .010) : 0);
  const s = folkSkin[form], splats = skinClay(clay, { from: [-w - .2, -.34, -.42], to: [w + .2, ny + (form === hyenaFolk ? .28 : .14), form === hyenaFolk ? .66 : .40], grain: .0125, paint: (p, _n, _s, out) => {
    hide(out, s.base, s.blood, s.stain, p, s.spots);
    const ax = abs(p.x);
    if (t.ribs) { const k = ribs(p.x, p.y, p.z), c = cos((p.y + slant(p.x, p.z)) * 2 * PI / pitch); ink(out, s.bone, .30 * k * step(c, .3, 1)); ink(out, s.stain, .35 * k * step(-c, .2, 1)); }
    ink(out, 0x5c2f2a, .75 * bump(ax - w * .46, .016) * bump(p.y - top * .755, .016) * step(-p.z, .05, .08) * (form === apeFolk ? 0 : 1));
    if (form === hyenaFolk) ink(out, 0x8d7350, .62 * step(p.z, -.13, -.02));
    if (form === ramFolk) ink(out, 0x85745f, .60);
    if (form === wolfFolk) ink(out, 0x3a3432, .5);
    if (form === apeFolk) ink(out, 0x5f4a3a, .75 * (1 - step(p.y, b.neck - .04, b.neck + .04)));
    if (form === hyenaFolk) ink(out, 0x170d08, .90 * spotted(p, step(p.z, -.13, -.04)));
  }, });
  bindTo(splats, .16, -.10);
  return splats;
}
// How full the limbs are, next to those of an ordinary person of the same length.
const fullness: Record<number, number> = { [wolfFolk]: 1.36, [ramFolk]: .84, [apeFolk]: .90, [crocForm]: .56, [hyenaFolk]: 1.0 };
// Who is all haunch: the ram, starved everywhere else, and the crocodile, whose
// hind legs have the whole of it to carry while its arms wither.
const haunch: Record<number, number> = { [ramFolk]: 1.62, [crocForm]: 1.12, [hyenaFolk]: 1.12 };
// The pelvis is modelled into the hips and into the trunk above, so that one
// goes over into the other however the back is bent.
function pelvis(clay: Clay, form: number, y: number) {
  const { pelvis: p } = folkBuild[form], { waist, meat: m } = trunks[form];
  // The muscle over the hip joint covers the top of the thigh.
  const f = fullness[form] ?? 0; if (f) clay.add(egg([p * .92, .02 + y, .024], [.112 * f, .165, .128 * f], 0, .12), .06);
  if (form === ramFolk) clay.add(egg([p * .78, -.035 + y, .098], [.098, .122, .094], -.18, .10), .030).add(egg([p * 1.16, .045 + y, .040], [.062, .100, .084], .20), .030);
  return clay.add(egg([0, .05 + y, .01], [waist * 1.05, .19, waist * .84]), .05).add(egg([0, -.02 + y, .015], [p + .055 + .042 * (fullness[form] ?? 0), .115, .095 + .02 * m + .012 * (fullness[form] ?? 0)]), .06)
    .add(egg([p * .66, -.060 + y, .064], [.064 + .034 * m, .088, .056 + .030 * m]), .035).add(muscle([[p * .86, .075 + y, .050], [p * .94, .085 + y, -.015], [p * .74, .030 + y, -.074]], [.012, .013, .009]), .040);
}
function hips(form: number) {
  const s = folkSkin[form], clay = pelvis(new Clay(), form, 0).add(egg([0, -.10, 0], [.07, .07, .075]), .05).raise((_x, y) => -.016 * step(y, .0, .10));
  const splats = skinClay(clay, { from: [-.36, -.24, -.26], to: [.36, .32, .28], grain: .0135, paint: (q, _n, _s, out) => { hide(out, s.base, s.blood, s.stain, q, s.spots); if (form === apeFolk) ink(out, 0x5f4a3a, .75); if (form === hyenaFolk) ink(out, 0x8d7350, .5); if (form === hyenaFolk) ink(out, 0x170d08, .90 * spotted(q, 1)); } });
  return splats;
}
// The muscles of a limb, each from where it springs to where its tendon holds.
// Across and through they are measured in metres on a strong person, along the
// bone in shares of its length. None of them lies in the middle: what bends a
// joint is on one side of the bone and what stretches it on the other.
type Muscle = readonly (readonly [number, number, number, number])[];
const muscles: Record<"arm" | "forearm" | "thigh" | "shin", readonly Muscle[]> = {
  arm: [
    [[0, .02, 0, .044], [.012, .34, 0, .046], [.028, .70, 0, .040], [.040, 1, 0, .037]],
    // Three heads over the shoulder, which end halfway down the outside.
    [[-.034, -.07, -.032, .024], [.014, .10, -.050, .040], [.034, .33, -.028, .025], [.036, .52, -.006, .008]],
    [[-.004, -.08, .002, .028], [.042, .10, .002, .045], [.048, .32, .000, .028], [.036, .54, .000, .009]],
    [[-.034, -.07, .034, .024], [.014, .11, .050, .040], [.032, .34, .028, .023], [.036, .52, .006, .008]],
    [[-.012, .12, -.026, .015], [-.004, .42, -.046, .034], [.008, .64, -.048, .036], [.022, .82, -.038, .020], [.034, .97, -.024, .009]],
    [[-.018, .08, .028, .018], [-.016, .36, .050, .039], [.002, .60, .046, .032], [.024, .80, .034, .015], [.040, .98, .026, .012]],
    [[.026, .22, .024, .015], [.040, .44, .036, .031], [.040, .62, .032, .023], [.042, .92, .022, .010]],
    [[.030, .46, -.010, .012], [.042, .70, -.018, .025], [.042, .94, -.012, .014]],
    [[.040, .96, .024, .016], [.040, 1.02, .022, .017]],
  ],
  forearm: [
    [[0, 0, 0, .037], [0, .20, -.002, .039], [0, .50, -.010, .029], [0, .90, -.022, .022]],
    [[.018, -.16, -.004, .013], [.028, -.02, -.018, .023], [.032, .14, -.028, .030], [.026, .34, -.030, .024], [.014, .60, -.030, .010], [.012, .90, -.030, .008]],
    [[-.016, -.10, .002, .015], [-.028, .03, -.006, .027], [-.034, .17, -.012, .036], [-.026, .40, -.018, .027], [-.012, .68, -.028, .011], [-.006, .90, -.034, .008]],
    [[.012, -.02, .022, .018], [.016, .19, .026, .033], [.010, .43, .014, .024], [.004, .68, -.002, .011], [.002, .90, -.010, .009]],
    [[-.006, -.02, .030, .015], [-.016, .35, .022, .014], [-.014, .90, -.008, .012]],
  ],
  thigh: [
    [[0, .02, .010, .074], [0, .30, .006, .078], [0, .66, .000, .058], [0, 1, -.004, .043]],
    // In front: the long one, the one outside, and the drop above the knee.
    [[.034, -.08, -.014, .030], [.030, .08, -.054, .044], [.018, .30, -.080, .056], [.006, .62, -.066, .047], [0, .82, -.050, .024], [0, .97, -.044, .014]],
    [[.040, -.06, .004, .034], [.068, .14, -.014, .048], [.070, .34, -.030, .055], [.054, .68, -.038, .042], [.030, .86, -.036, .020], [.018, 1, -.030, .010]],
    [[.004, .20, -.050, .020], [-.044, .58, -.046, .037], [-.046, .78, -.042, .038], [-.028, .92, -.036, .020], [-.012, 1.01, -.030, .010]],
    // Inside.
    [[-.040, -.02, .008, .046], [-.056, .24, .012, .052], [-.042, .54, .010, .032], [-.030, .92, .010, .013]],
    // Behind: two that part above the hollow of the knee.
    [[.018, .02, .066, .050], [.036, .34, .086, .055], [.046, .64, .064, .038], [.044, .86, .036, .016], [.036, 1.05, .016, .010]],
    [[-.014, .02, .068, .048], [-.024, .36, .086, .051], [-.038, .66, .060, .035], [-.040, .86, .034, .015], [-.032, 1.05, .014, .010]],
    [[.020, -.04, .046, .066], [.026, .10, .060, .062]],
    [[0, .965, -.040, .021], [0, 1.01, -.038, .020]],
  ],
  shin: [
    [[0, 0, -.002, .043], [-.002, .22, .004, .042], [-.002, .50, -.010, .033], [0, .78, -.022, .026], [0, 1, -.030, .029]],
    // The calf is high, higher outside than inside, and goes into its tendon.
    [[-.020, -.10, .006, .016], [-.030, .04, .026, .029], [-.034, .16, .042, .040], [-.032, .33, .050, .040], [-.014, .52, .032, .017], [-.002, .68, .022, .009]],
    [[.020, -.10, .006, .016], [.030, .04, .024, .028], [.034, .14, .038, .038], [.030, .28, .044, .035], [.012, .46, .030, .015], [.002, .64, .022, .009]],
    [[.002, .30, .022, .038], [.002, .56, .012, .029], [0, .82, .002, .019], [0, 1, -.004, .018]],
    [[0, .56, .026, .010], [0, .82, .020, .008], [0, 1.02, .020, .011]],
    [[.018, .02, -.022, .013], [.026, .22, -.030, .025], [.016, .52, -.038, .015], [-.002, .94, -.052, .008]],
    [[.036, .06, .006, .012], [.040, .32, .004, .019], [.030, .70, -.012, .011], [.027, .98, -.020, .010]],
  ],
};
// A muscle has no corners: a curve through its points, thickness and all.
const curved = (m: Muscle): number[][] => {
  const out: number[][] = [], at = (i: number) => m[max(0, min(m.length - 1, i))];
  for (let i = 0; i < m.length - 1; i++) for (let k = 0; k < 3; k++) { const t = k / 3, a = at(i - 1), b = at(i), c = at(i + 1), d = at(i + 2);
    out.push(b.map((v, j) => max(j === 3 ? .004 : -9, .5 * (2 * v + (c[j] - a[j]) * t + (2 * a[j] - 5 * v + 4 * c[j] - d[j]) * t * t + (3 * v - a[j] - 3 * c[j] + d[j]) * t * t * t)))); }
  return [...out, [...m[m.length - 1]]];
};
function limb(form: number, part: "arm" | "forearm" | "thigh" | "shin" | "foot", side: number): Splat[] {
  const b = folkBuild[form], t = trunks[form], s = folkSkin[form], m = t.meat, ape = form === apeFolk, croc = form === crocForm, wolf = form === wolfFolk || croc, ram = form === ramFolk, clay = new Clay(), nails = new Clay(), tips: V3[][] = [], add = (l: Parameters<Clay["add"]>[0], k = .03) => clay.add(l, k, false);
  const bulk = part === "shin" && croc ? .92 : part === "thigh" ? haunch[form] ?? fullness[form] ?? 0 : fullness[form] ?? 0, fleshed = bulk > 0, cut = form === ramFolk ? part === "thigh" ? .062 : .022 : ape ? .060 : .030;
  const flesh = (which: "arm" | "forearm" | "thigh" | "shin", L: number, end = 1) => {
    // A haunch is full at the hip and lean at the knee, and a hyena's arm is heavy
    // at the shoulder.
    const full = (y: number) => which === "arm" && form === hyenaFolk ? bulk + .48 * (1 - step(y, .22, .85)) : which === "thigh" && haunch[form] ? bulk + (.90 - bulk) * step(y, .28, .95) : bulk;
    for (const m of muscles[which].map(curved)) clay.add(strand(m.map(([x, y, z]): V3 => [side * (which === "arm" ? .04 * y + (x - .04 * y) * full(y) : x * full(y)), -L * min(y, end > 0 && y > .85 && which === "forearm" ? end : y), z * full(y)]), m.map(p => p[3] * full(p[1]))), cut, false);
  };
  let from: V3, to: V3, grain = .0115;
  const nail = ram ? 0x2b211b : wolf ? 0x17130f : ape ? 0x8a6a58 : 0x4a3826;
  // What is lean shows every string it has; what is fed has them run together.
  const melted = .007 + .016 * m, pull = (points: V3[], radii: number[], k = melted) => clay.add(strand(points.map(([x, y, z]): V3 => [side * x, y, z]), radii), k, false);
  if (part === "arm") {
    const L = b.arm, bone = (ape ? .034 : .026) + .010 * m, big = (n: number) => n * (.62 + .80 * m); from = [-.26, -L - .10, -.26]; to = [.26, .18, .26];
    if (fleshed) flesh("arm", L); else {
    add(rod([0, -.03, 0], [side * .04, -L, 0], bone, bone * .92)); add(egg([side * .004, .000, .002], [.050 + .024 * m, .052 + .02 * m, .052 + .024 * m]), .03);
    // The three heads over the shoulder come from the collarbone and the blade.
    pull([[-.050, .040, -.030], [.020, -.050, -.044 - .020 * m], [.030, -L * .46, -.012]], [.016, big(.034) * .92, .010]); pull([[-.030, .050, .008], [.046 + .014 * m, -.050, .002], [.034, -L * .50, .002]], [.018, big(.036) * .90, .012]); pull([[-.050, .036, .040], [.022, -.055, .044 + .018 * m], [.032, -L * .44, .014]], [.016, big(.032), .008]);
    // Two that bend the arm, and three that stretch it.
    pull([[.000, -.080, -.030], [.004, -L * .56, -.030 - .024 * m], [.030, -L * .95, -.022]], [.012, big(.034), .012]); pull([[.022, -.090, -.028], [.034, -L * .54, -.024 - .022 * m], [.044, -L * .93, -.022]], [.008, big(.026), .007]);
    pull([[-.008, -.080, .026], [-.002, -L * .44, .036 + .018 * m], [.028, -L * .92, .024]], [.012, big(.035), .012]); pull([[.026, -.120, .022], [.042 + .010 * m, -L * .50, .024 + .014 * m], [.046, -L * .90, .020]], [.008, big(.027), .007]);
    add(egg([side * .040, -L + .004, .020], [.018, .026, .020]), .012); add(egg([side * .040, -L, 0], [.034 + .010 * m, .034, .030 + .008 * m]), .018);
    }
  } else if (part === "forearm") {
    const L = b.fore, k = ape ? .72 : ram ? .56 : croc ? .98 : wolf ? 1.24 : 1.0, wrist = -L + .055 * k, r = .034 + .014 * m;
    const big = (n: number) => n * (.66 + .74 * m) * (ape ? 1.1 : 1);
    if (fleshed) flesh("forearm", L, -wrist / L); else {
    add(egg([0, 0, .004], [.034 + .010 * m, .038, .034 + .008 * m]), .02); add(rod([0, 0, 0], [0, wrist, -.022], r * .72, .021 * (.6 + .4 * k) + .003 * m), .03);
    // The strings that move the fingers: thick below the elbow, all cord at the wrist.
    pull([[.022, .018, -.012], [.030 + .010 * m, -L * .24, -.018], [.014, wrist + .02, -.034]], [.010, big(.026), .0065]); pull([[-.022, .010, -.006], [-.026 - .010 * m, -L * .22, -.010], [-.012, wrist + .02, -.036]], [.010, big(.027), .006]);
    pull([[.012, .010, .022], [.018, -L * .26, .026 + .010 * m], [.008, wrist + .02, -.004]], [.009, big(.023), .006]); pull([[-.012, .004, .022], [-.012, -L * .28, .024 + .010 * m], [-.010, wrist + .02, -.006]], [.008, big(.021), .006]); pull([[0, -.010, -.024], [.002, -L * .24, -.034 - .010 * m], [0, wrist + .01, -.042]], [.008, big(.020), .0055]);
    }
    // The hand: palm to the back, thumb to the inside, and long bent fingers.
    const y0 = -L + .02 * k, z0 = -.028, X = (x: number) => side * x * k;
    add(egg([0, y0 - .010 * k, z0], [.046 * k, .058 * k, .024 * k]), .022);
    const long = wolf ? [.105, .122, .114, .088] : ram ? [.070, .080, .074, .058] : ape ? [.072, .082, .076, .060] : [.118, .138, .128, .098];
    const curl = wolf || form === hyenaFolk ? .34 : .62;
    for (let i = 0; i < 4; i++) {
      const x = (i - 1.5) * .0235, fan = (i - 1.5) * (wolf || form === hyenaFolk ? .20 : .07), l = long[i] * k, thick = (.0112 - .0008 * abs(i - 1.4)) * k;
      let a = .10, px = X(x), py = y0 - .052 * k, pz = z0 - .004 * k;
      const points: V3[] = [[X(x * .8), y0 - .02 * k, z0], [px, py, pz]];
      for (const share of [.44, .32, .24]) { px += side * fan * l * share; py -= cos(a) * l * share; pz += (sin(a) - .16) * l * share; a += curl; points.push([px, py, pz]); }
      clay.add(strand(points, [thick * 1.15, thick * 1.18, thick * 1.02, thick * .98, thick * .74]), .010, false);
      for (const j of [1, 2, 3]) clay.add(egg([points[j][0], points[j][1], points[j][2] - .002 * k], [thick * 1.22, thick * 1.2, thick * 1.2]), .008, false);
      const claw = wolf ? .042 : form === hyenaFolk ? .034 : .010, [ex, ey, ez] = points[4];
      if (claw > .02) tips.push([[ex, ey + .004, ez - .003], [ex + side * fan * claw * .8, ey - claw * 1.05, ez + claw * .5]]);
      nails.add(claw > .02 ? strand([[ex, ey + .004, ez - .003], [ex + side * fan * claw * .5, ey - claw * .62, ez + .004], [ex + side * fan * claw * .8, ey - claw * 1.05, ez + claw * .5]], [.0066 * k, .0050 * k, .0008]) : egg([ex, ey, ez - thick * .55], [thick * .60, thick * .85, thick * .25]), .001, false);
    }
    const thumb: V3[] = [[X(-.026), y0 + .012 * k, z0 + .004], [X(-.058), y0 - .026 * k, z0 + .004], [X(-.074), y0 - .062 * k, z0 + .010], [X(-.076), y0 - .092 * k, z0 + .022]];
    clay.add(strand(thumb, [.019 * k, .0145 * k, .0115 * k, .0085 * k]), .014, false);
    if (wolf || form === hyenaFolk) tips.push([thumb[3], [thumb[3][0], thumb[3][1] - .034, thumb[3][2] + .014]]);
    nails.add(wolf || form === hyenaFolk ? rod(thumb[3], [thumb[3][0], thumb[3][1] - .034, thumb[3][2] + .014], .006 * k, .0008) : egg([thumb[3][0], thumb[3][1], thumb[3][2] - .006 * k], [.0065 * k, .009 * k, .0025 * k]), .001, false);
    from = [-.20, -L - .26, -.20]; to = [.20, .08, .20];
    grain = ram || ape ? .0068 : .0078;
    if (!ape) clay.raise((x, y, z) => .0030 * (1 - step(y, wrist - .06, wrist)) * step(y, y0 - .06 * k, y0 - .04 * k) * step(-z, .03, .045) * cos(x * 270 / k));
  } else if (part === "thigh") {
    const L = b.thigh, bone = (ape ? .046 : .034) + .014 * m, big = (n: number) => n * (.60 + .74 * m) * (ape ? 1.25 : 1);
    from = [-.28, -L - .10, -.28]; to = [.28, .18, .30];
    if (fleshed) flesh("thigh", L); else {
    add(egg([0, -.02, .012], [.062 + .034 * m, .080, .066 + .032 * m])); add(rod([0, -.03, 0], [0, -L, 0], bone, bone), .04);
    // In front, outside, and the drop over the knee; the long one that crosses them.
    pull([[.016, .040, -.052], [.004, -L * .42, -.046 - .024 * m], [0, -L * .90, -.036]], [.018, big(.047), .014]); pull([[.046, .000, .000], [.046 + .016 * m, -L * .46, -.016], [.022, -L * .92, -.026]], [.020, big(.047), .014]); pull([[-.024, -L * .20, -.030], [-.036 - .010 * m, -L * .68, -.026], [-.018, -L * .95, -.026]], [.010, big(.034), .010]);
    pull([[.040, .040, -.040], [-.010, -L * .34, -.056 - .020 * m], [-.040, -L * .86, -.002], [-.024, -L * .99, -.008]], [.009, .011 + .008 * m, .008, .006]);
    // Inside, and the two strings behind the knee.
    pull([[-.038, -.030, .000], [-.044 - .012 * m, -L * .26, .010], [-.022, -L * .74, .008]], [.022, big(.040), .010]);
    pull([[.012, -.040, .052], [.024, -L * .46, .046 + .022 * m], [.030, -L * .97, .024]], [.022, big(.037), .008]); pull([[-.010, -.050, .054], [-.018, -L * .46, .048 + .022 * m], [-.028, -L * .97, .024]], [.022, big(.036), .008]);
    add(egg([0, -L + .004, -.030], [.026 + .004 * m, .032, .018]), .012); add(egg([0, -L, -.006], [.036 + .010 * m, .042, .034]), .02);
    }
  } else if (part === "shin") {
    const L = b.shin, big = (n: number) => n * (.64 + .74 * m) * (ape ? 1.3 : 1);
    from = [-.18, -L - .08, -.20]; to = [.18, .10, .24];
    if (fleshed) flesh("shin", L); else {
    add(egg([0, 0, -.008], [.036 + .010 * m, .042, .036]), .02); add(rod([0, 0, -.004], [0, -L, -.034], (ape ? .036 : .026) + .008 * m, .024 + .006 * m), .03);
    // The calf in two heads over its tendon, and the edge of the shin.
    pull([[.022, .010, .022], [.024 + .008 * m, -L * .28, .038 + .018 * m], [.004, -L * .66, .014]], [.012, big(.036), .009]); pull([[-.022, .010, .022], [-.022 - .010 * m, -L * .31, .036 + .018 * m], [-.004, -L * .68, .014]], [.012, big(.037), .009]);
    pull([[0, -L * .55, .018], [0, -L * .96, .012]], [.012, .009]); pull([[.022, -.020, -.014], [.030 + .008 * m, -L * .30, -.010], [.018, -L * .92, -.022]], [.010, big(.022), .006]); pull([[-.004, -.030, -.034], [-.008, -L * .40, -.040], [0, -L * .92, -.056]], [.010, .009, .008]);
    }
    add(egg([side * .026, -L + .012, -.030], [.012, .018, .014]), .010); add(egg([side * -.026, -L + .018, -.034], [.012, .018, .014]), .010);
  } else {
    const sole = -.225;
    if (fleshed) add(rod([0, .02, .002], [0, -.07, .006], .032 * bulk, .030 * bulk), .02);
    add(rod([0, .03, .004], [0, -.06, .004], .029 + .006 * m, .031 + .004 * m), .02); add(egg([side * .026, .010, .002], [.012, .020, .015]), .014); add(egg([side * -.026, .016, -.002], [.012, .020, .015]), .014); pull([[0, .04, .044], [0, -.07, .048]], [.010, .010], .02);
    if (ram) {
      // Bone, a tuft over it, and two dark hooves.
      add(rod([0, -.05, .004], [0, sole + .10, -.035], .036, .034), .03);
      // A hoof is thick, and hardly lets any light through at the rim.
      for (const x of [-1, 1]) tips.push([[x * .029, sole + .24, -.06], [x * .029, sole, -.075]]);
      for (const x of [-1, 1]) nails.add((px, py, pz) => { const h = clamp01((py - sole) / .10), cx = x * .029, cz = -.075 + .035 * h; return max(Math.hypot((px - cx) / .85, (pz - cz) / 1.75) * .9 - (.034 - .008 * h), sole - py, py - sole - .10); }, .003, false);
    } else {
      const paw = wolf ? 1.16 : ape ? .86 : 1.04, lift = wolf ? .105 : 0, y = sole + .030, ankle = sole + .085 + lift;
      add(rod([0, -.05, .004], [0, ankle, .012], .030, .036), .03);
      add(egg([0, sole + .036 + lift, .040], [.036 * paw, .036, .042]), .03);
      add(rod([0, ankle - .01, -.01], [0, y + .008, -.150 * paw], .040 * paw, .030 * paw, .9), .035); add(egg([0, y + .002, -.125 * paw], [.056 * paw, .027, .058 * paw]), .025);
      if (wolf) add(egg([0, y - .004, -.115], [.050, .026, .05]), .02);
      for (let i = 0; i < 5; i++) {
        const x = side * (i - 2) * -.0225 * paw, big = i === 0 && !wolf ? 1.35 : 1, l = (wolf ? .060 : .052 - .005 * i) * paw, z = -(.168 - .010 * abs(i - 1)) * paw;
        clay.add(strand([[x, y + .006, z], [x * 1.08, y + .010, z - l * .55], [x * 1.12, sole + .012 * big, z - l]], [.0135 * paw * big, .0125 * paw * big, .0105 * paw * big]), .009, false);
        const claw = wolf ? .034 : form === hyenaFolk ? .016 : .006;
        if (claw > .01) tips.push([[x * 1.12, sole + .016, z - l - .004], [x * 1.16, sole + .004, z - l - claw - .006]]);
        nails.add(claw > .01 ? rod([x * 1.12, sole + .016, z - l - .004], [x * 1.16, sole + .004, z - l - claw - .006], .0065 * paw, .001) : egg([x * 1.12, sole + .021 * big, z - l - .001], [.0075 * big, .004, .008 * big]), .001, false);
      }
    }
    // Flat underneath.
    clay.dig((_x, y) => y - sole, .006, false);
    from = [-.15, -.26, -.36]; to = [.15, .06, .16]; grain = .0082;
  }
  // Veins stand out on whoever has no fat over them.
  if (!ape && part !== "foot" && part !== "thigh") clay.raise((x, y, z) => .0020 * bump(x * side - .020 * sin(y * 17) - .012, .0040) * step(-z, .005, .02));
  const tint: Tint = (p, _n, _s, out) => {
    hide(out, s.base, s.blood, s.stain, p, s.spots);
    if (part === "forearm") { const tip = step(-p.y, b.fore, b.fore + .12); ink(out, croc ? 0x39453a : wolf ? 0x2a2426 : s.blood, (wolf ? .75 : .45) * tip); }
    if (part === "foot") ink(out, s.stain, .45 * step(-p.y, .14, .22) + .2 * step(-p.z, .15, .22));
    if (ape && part !== "foot") ink(out, 0x5f4a3a, .75 * (part === "forearm" ? 1 - step(-p.y, b.fore - .10, b.fore - .04) : part === "shin" ? 1 - step(-p.y, b.shin - .05, b.shin) : 1));
    if (form === ramFolk && part !== "foot") ink(out, 0x7d6d59, .60);
    if (form === hyenaFolk && part !== "foot") ink(out, 0x8d7350, .5 * (part === "forearm" ? 1 - step(-p.y, .5 * b.fore, .8 * b.fore) : 1));
    if (form === hyenaFolk && part !== "foot") ink(out, 0x170d08, .90 * spotted(p, part === "arm" || part === "thigh" ? 1 : .7));
    if (croc) { const g = 44, cell = max(abs(cos(PI * g * p.x)), abs(cos(PI * g * p.y)), abs(cos(PI * g * p.z)) * .8); ink(out, 0x2f3a30, .32 * step(cell, .84, 1)); ink(out, 0xb0ad88, .35 * step(-p.x * side, .01, .05)); }
    if (part === "forearm") humanHand(out, form, p, -p.y - b.fore);
  };
  const splats = skinClay(clay, { from, to, grain, paint: tint }), claws = skinClay(nails, { from, to, grain: ram && part === "foot" ? .009 : .0036, rough: .3, shade: .4, paint: (p, _n, _s, out) => { out.set(shadeOf(nail)); ink(out, 0x8c7858, .30 * step(cloudy(p.x * 60, p.y * 20, p.z * 60), .5, .8)); } });
  if (tips.length) growTeeth(claws, tips, "claw");
  // The skin over a joint goes along with both sides of it.
  if (part === "forearm" || part === "shin") bindTo(splats, -.10, .05);
  if (part === "arm") bindTo(splats, -.08, .07);
  if (part === "thigh") bindTo(splats, -.10, .06);
  if (part === "foot") bindTo(splats, -.09, .03);
  return [...splats, ...claws];
}
// Skin near a joint takes a share of the turn, more of it the nearer it is.
export function bindTo(splats: Splat[], free: number, fixed: number, about: V3 | number = 1) {
  const axis = new Vector3(), span = fixed - free, along = typeof about === "number" ? new Vector3().setComponent(about, 1) : new Vector3(...about);
  for (const p of splats) {
    if (!p.q) continue;
    const t = clamp01((along.x * p.p[0] + along.y * p.p[1] + along.z * p.p[2] - free) / span);
    if (t <= 0) continue;
    p.parentWeight = t * t * (3 - 2 * t);
    const slope = 6 * t * (1 - t) / span;
    p.parentSlope = [slope * along.dot(axis.set(1, 0, 0).applyQuaternion(p.q)), slope * along.dot(axis.set(0, 1, 0).applyQuaternion(p.q))];
  }
}
// Tails are thin, and mostly hair. The monkey's is as thick as its wrist where it
// leaves the body, and narrows slowly over the whole of its length.
const apeTail = (t: number) => .058 * (1 - t) ** .62 + .012 + .022 * (1 - step(t, -.02, .10));
function longTail(index: number) {
  const { tailSegments: count } = bestiary[apeFolk], s = folkSkin[apeFolk], [, drop, long] = tailLink(apeFolk), last = index === count - 1;
  const clay = new Clay().add((x, y, z) => {
    const t = (index + z / long) / count, r = apeTail(clamp01(t));
    return max(Math.hypot(x, y - drop * z / long) - r, z - long - (last ? 0 : .03), -z - .04);
  }, .01, false).raise((_x, _y, z) => .0018 * cos((index + z / long) * 2 * PI * 3));
  const splats = skinClay(clay, { from: [-.11, -.13, -.06], to: [.11, .11, long + .05], grain: .010, paint: (p, n, _s, out) => {
    hide(out, s.base, s.blood, s.stain, p, .2); ink(out, 0x4f3e2e, .82 + .10 * step(n.y, -.3, .5));
  } });
  bindTo(splats, .07, -.035, 2);
  return splats;
}
function tail(form: number, index: number) {
  if (form === apeFolk) return longTail(index);
  const { tailSegments: count } = bestiary[form], s = folkSkin[form], long = tailLink(form), r = (i: number) => (form === ramFolk ? .040 : .034) * (1 - .62 * i / count);
  const clay = new Clay().add(rod([0, 0, -.01], [0, long[1], long[2] + .01], r(index), r(index + 1)), 0, false);
  const splats = skinClay(clay, { from: [-.08, -.14, -.06], to: [.08, .08, long[2] + .08], grain: .010, paint: (p, _n, _s, out) => { hide(out, s.base, s.blood, s.stain, p, .2); } });
  return splats;
}
export const tailLink = (form: number): [number, number, number] => form === apeFolk ? [0, -.018, .185] : form === ramFolk ? [0, -.012, .085] : form === wolfFolk ? [0, -.030, .165] : [0, -.022, .140];

const sizes: Record<number, number> = { [apeFolk]: 1.27, [hyenaFolk]: 1.29, [wolfFolk]: 1.08, [ramFolk]: 1.12 };
export const headSize = (form: number) => sizes[form] ?? 1;
const grown = (splats: Splat[], k: number) => { for (const s of splats) { s.p = [s.p[0] * k, s.p[1] * k, s.p[2] * k]; s.s = [s.s[0] * k, s.s[1] * k, s.s[2] * k]; } return splats; };
export function gazeOf(form: number): Gaze { const { place, radius, ...rest } = folkOrbit[form], k = headSize(form); return { ...rest, place: place.map(v => v * k), radius: radius * k }; }
export const hingeOf = (form: number): [number, number, number] => folkHinge[form].map(v => v * headSize(form)) as [number, number, number];

// Where each part lies in the painted study.
function laid(splats: Splat[], part: EnemyPart, form: number, side: number) {
  const b = folkBuild[form], at = new Vector3(), bare = (p: readonly number[]) => form === hyenaFolk ? .55 * (1 - .92 * spotted(at.fromArray(p), 1)) : form === apeFolk ? .28 : form === ramFolk ? .5 : form === wolfFolk ? .45 : 1;
  if (part === "spine") layStudy(splats, form, { row: 1, top: b.neck + .06, bottom: 0, from: 0, to: .80 }, side, bare);
  if (part === "hip") layStudy(splats, form, { row: 1, top: .16, bottom: -.20, from: .76, to: 1 }, side, bare);
  if (part === "arm") layStudy(splats, form, { row: 2, top: .10, bottom: -b.arm, from: 0, to: .43 }, side, bare);
  if (part === "forearm") layStudy(splats, form, { row: 2, top: 0, bottom: -b.fore, from: .43, to: .74 }, side, p => bare(p) * (1 - step(-p[1], b.fore - .10, b.fore)));
  if (part === "thigh") layStudy(splats, form, { row: 3, top: .08, bottom: -b.thigh, from: 0, to: .42 }, side, bare);
  if (part === "shin") layStudy(splats, form, { row: 3, top: 0, bottom: -b.shin, from: .42, to: .80 }, side, p => bare(p) * (1 - step(-p[1], b.shin - .10, b.shin)));
  return splats;
}
export function sculptFolk(part: EnemyPart, form: number, index: number, side: number): Splat[] { return laid(carved(part, form, index, side), part, form, side); }
function carved(part: EnemyPart, form: number, index: number, side: number): Splat[] {
  if (form === crocForm && !/arm|thigh|shin|foot/.test(part)) return sculptCrocodile(part, index);
  switch (part) {
    case "spine": return torso(form);
    case "hip": return hips(form);
    case "tail": return tail(form, index);
    case "arm": case "forearm": case "thigh": case "shin": case "foot": return limb(form, part, side);
    case "head": case "jaw": {
      const h = headOf(form), lower = part === "jaw", splats = mouthParts(h, lower, lipShade(form), 0x43201f), k = headSize(form);
      if (lower) {
        const [, y, z] = folkHinge[form], all = [...splats, ...teethOf(h, true)];
        for (const s of all) s.p = [s.p[0], s.p[1] - y, s.p[2] - z];
        return grown(all, k);
      }
      grown(splats, k);
      bindTo(splats, -.10, .24, along[form]);
      return [...splats, ...grown([...eyeballs(folkOrbit[form]), ...teethOf(h, false), ...h.extra?.(h.clay) ?? []], k)];
    }
    default: return [];
  }
}
export { isFolk, mix };
