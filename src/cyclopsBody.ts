import { Matrix4, Quaternion, Vector3 } from "three";

// The flesh of the Mistaken Cyclops, as one closed surface. Muscle, fat and
// bone are solid shapes that melt into one another, so a shoulder runs into a
// chest without a seam. He was modelled with his arms held half out and his
// trunk held forward, where nothing touches anything else.
//
// Every point then goes to the joint that moves it. Near another joint it
// follows both, and the points on either side of the line agree, so the skin
// stays closed however far he bends.
const { sin, cos, abs, exp, max, min, hypot, sqrt, sign, ceil, PI } = Math;
type Point = [number, number, number];

// How high each joint of the trunk of his body stands, when he stands up straight.
export const cyclopsHeights = { hips: 1.92, spine: 2.36, chest: 3.30, neck: 4.26, head: 4.58 } as const;
export const cyclopsLimbs = { hip: .56, thigh: .88, shin: .73, ankle: .27, shoulder: 1.10, upperArm: 1.20, forearm: 1.08,
  palm: .60, knuckle: .34, trunkLink: .235, trunkLinks: 8, tailLink: .48, tailLinks: 4, eye: .31 } as const;
export const cyclopsEye: Point = [0, .86, .22];
const l = cyclopsLimbs, h = cyclopsHeights;
const headAt: Point = [0, h.head, .10];
export const socketAt = { shoulder: [l.shoulder, h.chest + .50, -.04] as Point, hip: [l.hip, h.hips - .04, 0] as Point,
  trunk: [0, .47, .50] as Point, thumb: [.27, -.20, .07] as Point };
// The chin and the lower lip swing on a hinge below the ears.
export const cyclopsHinge: Point = [0, .16, -.02];
const armOut = .78, trunkOut = -.80;

const clamp = (x: number, a: number, b: number) => x < a ? a : x > b ? b : x;
const mix = (a: number, b: number, t: number) => a + (b - a) * t;
// 0 below `a`, 1 above `b`.
export function rise(x: number, a: number, b: number) { const t = clamp((x - a) / (b - a), 0, 1); return t * t * (3 - 2 * t); }
const bump = (x: number, at: number, wide: number) => { const t = (x - at) / wide; return exp(-t * t); };

// ---- Solid shapes. Each says how far away its surface is, and less than 0 inside.
function egg(x: number, y: number, z: number, cx: number, cy: number, cz: number, rx: number, ry: number, rz: number) {
  const a = (x - cx) / rx, b = (y - cy) / ry, c = (z - cz) / rz, k = sqrt(a * a + b * b + c * c);
  if (k < 1e-6) return -min(rx, ry, rz);
  const u = a / rx, v = b / ry, w = c / rz;
  return k * (k - 1) / sqrt(u * u + v * v + w * w);
}
// A bone from one point to another, with a radius at either end.
function bone(x: number, y: number, z: number, ax: number, ay: number, az: number, bx: number, by: number, bz: number, ra: number, rb: number) {
  const ux = bx - ax, uy = by - ay, uz = bz - az, px = x - ax, py = y - ay, pz = z - az;
  const t = clamp((px * ux + py * uy + pz * uz) / (ux * ux + uy * uy + uz * uz), 0, 1);
  return hypot(px - t * ux, py - t * uy, pz - t * uz) - mix(ra, rb, t);
}
// Join two shapes with a fillet `k` wide.
function melt(a: number, b: number, k: number) { const t = max(0, k - abs(a - b)) / k; return min(a, b) - t * t * k * .25; }
const carve = (a: number, b: number, k: number) => -melt(-a, b, k);
// No two muscles of his are quite alike, and nothing on him is quite even.
const lumps = (x: number, y: number, z: number) => .5 * (sin(x * 3.3 + 1.9 * sin(y * 2.1 + z)) + sin(y * 4.1 + 1.6 * sin(z * 2.7 + x * 1.3))) * .6 +
  .2 * sin(x * 8.3 + 2 * sin(y * 5.7)) * sin(z * 7.9 + y * 6.1 + 1.3);

// ---- The body
//            height, half width, front, back
const barrel: readonly (readonly number[])[] = [
  [1.55, .50, .32, .42], [1.80, .92, .60, .62], [2.10, 1.02, .74, .64], [2.40, 1.02, .82, .60], [2.70, 1.00, .84, .56], [3.00, .98, .74, .58],
  [3.30, 1.02, .66, .62], [3.60, 1.06, .62, .64], [3.85, .98, .50, .58], [4.05, .74, .36, .48], [4.22, .44, .26, .36],
];
function trunkOfBody(x: number, y: number, z: number) {
  let i = 0;
  while (i < barrel.length - 2 && barrel[i + 1][0] < y) i++;
  const a = barrel[i], b = barrel[i + 1], t = rise(y, a[0], b[0]) * .5 + clamp((y - a[0]) / (b[0] - a[0]), 0, 1) * .5;
  const w = mix(a[1], b[1], t), d = z > 0 ? mix(a[2], b[2], t) : mix(a[3], b[3], t);
  const n = 2.3, r = ((x / w) ** n + (abs(z) / d) ** n) ** (1 / n), beyond = max(0, barrel[0][0] - y, y - barrel[barrel.length - 1][0]);
  return hypot(max(0, r - 1) * min(w, d), beyond) + min(0, r - 1) * min(w, d);
}
export const nippleAt = [.55, 3.36] as const, navelAt = 2.60;
function torso(sx: number, y: number, z: number) {
  const x = abs(sx);
  let f = trunkOfBody(x, y, z);
  if (f > 1.1) return f;
  // Fat over the hips, and a belly that hangs over the belt.
  f = melt(f, egg(x, y, z, 0, 2.62, .30, .98, .62, .84), .30);
  f = melt(f, egg(x, y, z, .74, 2.46, -.12, .42, .27, .56), .16);
  f = melt(f, egg(x, y, z, .70, 2.88, -.20, .42, .20, .46), .14);
  // A heavy chest. It joins softly above, and with a sharp fold beneath.
  f = melt(f, egg(x, y, z, .48, 3.72, .34, .52, .34, .30), .20);
  f = melt(f, egg(x, y, z, .53, 3.40, .52, .43, .29, .33), mix(.07, .22, rise(y, 3.20, 3.55)));
  // Back: the slope from neck to shoulder, the blades, and two columns along the spine.
  f = melt(f, bone(x, y, z, .16, 4.36, -.10, 1.02, 3.98, -.12, .24, .22), .22);
  f = melt(f, egg(x, y, z, .52, 3.62, -.50, .40, .42, .22), .16);
  f = melt(f, egg(x, y, z, .84, 3.20, -.24, .26, .56, .40), .18);
  f = melt(f, bone(x, y, z, .17, 2.2, -.52, .19, 3.7, -.58, .13, .15), .12);
  // Behind.
  f = melt(f, egg(x, y, z, .44, 1.86, -.40, .46, .44, .44), .10);
  // Collarbones, the pit of the throat, and the breastbone.
  f = melt(f, bone(x, y, z, .10, 4.04, .34, .92, 4.05, .18, .050, .055), .10);
  f += .05 * bump(x, 0, .10) * bump(y, 4.06, .11) * rise(z, 0, .2);
  f += .030 * bump(x, 0, .05) * rise(y, 3.1, 3.3) * (1 - rise(y, 3.75, 3.95)) * rise(z, .2, .5);
  f += .045 * bump(x, 0, .06) * rise(y, 2.0, 2.3) * (1 - rise(y, 3.9, 4.2)) * rise(-z, .1, .4);
  // The navel, and the folds where he creases when he sits.
  f += .16 * bump(x, 0, .065) * bump(y, navelAt, .06) * rise(z, .5, .8);
  const fold = y - .10 * x * x + .02 * sin(x * 7);
  f += .055 * bump(fold, 2.93, .055) * rise(x, .12, .4) * rise(z, -.45, .1);
  f += .040 * bump(y + .09 * z, 2.68, .050) * rise(x, .62, .9);
  f += .040 * bump(y - .12 * z, 3.04, .052) * rise(-z, .15, .4) * rise(x, .18, .5);
  f += .036 * bump(y - .06 * z, 2.74, .050) * rise(-z, .15, .4) * rise(x, .18, .5);
  return f;
}
// ---- An arm, hanging from its shoulder. His left: the thumb is at +X.
export const fingerSpread = [-.225, -.078, .072, .215] as const;
export const fingerLength = [.86, 1.03, 1, .82] as const;
function digits(x: number, y: number, z: number) {
  let f = 9;
  for (let i = 0; i < 4; i++) {
    const at = fingerSpread[i], long = fingerLength[i], first = l.knuckle * long, second = .33 * long, y0 = -l.palm;
    const a = at * 1.06, b = at * 1.12, c = at * 1.16;
    let d = bone(x, y, z, at, y0 + .06, -.02, a, y0 - first, 0, .083, .074);
    d = melt(d, bone(x, y, z, a, y0 - first, 0, c, y0 - first - second, .006, .074, .054), .02);
    // The knuckles are wider than what is between them.
    d = melt(d, egg(x, y, z, a, y0 - first, -.012, .088, .072, .084), .05);
    d = melt(d, egg(x, y, z, b, y0 - first - second * .50, -.004, .076, .058, .070), .05);
    d += .012 * (bump(y, y0 - first, .012) + bump(y, y0 - first * .52, .012)) * rise(z, -.02, .04);
    f = min(f, d);
  }
  return f;
}
function thumb(x: number, y: number, z: number) {
  const [tx, ty, tz] = socketAt.thumb;
  let f = bone(x, y, z, tx - .07, ty + .02, tz, tx + .16, ty - .25, tz + .05, .115, .088);
  f = melt(f, bone(x, y, z, tx + .16, ty - .25, tz + .05, tx + .22, ty - .50, tz + .07, .086, .060), .03);
  return melt(f, egg(x, y, z, tx + .16, ty - .25, tz + .04, .098, .078, .094), .05);
}
function hand(x: number, y: number, z: number) {
  let f = bone(x, y, z, 0, .10, 0, 0, -.10, 0, .185, .20);
  for (let i = 0; i < 4; i++) f = melt(f, bone(x, y, z, fingerSpread[i] * .55, -.08, -.02, fingerSpread[i], -l.palm + .03, -.028, .125, .098), .07);
  // The heel of the hand, the ball of the thumb, and the pads under the fingers.
  f = melt(f, egg(x, y, z, .17, -.21, .075, .145, .20, .115), .07);
  f = melt(f, egg(x, y, z, -.17, -.26, .055, .11, .22, .095), .07);
  f = melt(f, egg(x, y, z, 0, -.53, .035, .27, .085, .075), .06);
  f += .020 * bump(y + .34 * x + .06, -.34, .016) * rise(z, .03, .09) + .016 * bump(y - .42 * x, -.43, .016) * rise(z, .03, .09);
  f += .022 * (bump(y, .02, .018) + bump(y, -.045, .016)) * rise(z, -.05, .08);
  // Tendons over the back of it.
  for (let i = 0; i < 4; i++) f -= .010 * bump(x, mix(fingerSpread[i] * .55, fingerSpread[i], clamp(-y / l.palm, 0, 1)), .020) * rise(-z, .06, .11) * rise(-y, .12, .3);
  return f;
}
function arm(x: number, y: number, z: number) {
  let f = 9;
  if (y > -2.45) {
    // The cap of the shoulder, in three heads.
    f = egg(x, y, z, .05, -.16, 0, .36, .50, .40);
    f = melt(f, bone(x, y, z, 0, -.06, 0, 0, -1.10, 0, .35, .265), .14);
    f = melt(f, egg(x, y, z, .01, -.60, .115, .235, .40, .225), .09);
    f = melt(f, egg(x, y, z, .00, -.56, -.145, .255, .44, .205), .10);
    // Loose flesh under the arm.
    f = melt(f, egg(x, y, z, -.15, -.62, -.03, .20, .40, .21), .10);
    f += .022 * bump(y + .16 * x, -.42, .055) * rise(x, .05, .25);
    // Elbow, and the thick of the forearm.
    f = melt(f, bone(x, y, z, 0, -1.14, -.02, 0, -2.16, .005, .255, .182), .10);
    f = melt(f, egg(x, y, z, .075, -1.44, .035, .225, .40, .225), .09);
    f = melt(f, egg(x, y, z, -.085, -1.46, .02, .195, .42, .215), .09);
    f = melt(f, egg(x, y, z, 0, -1.20, -.185, .125, .15, .11), .08);
    f += .034 * (bump(y + .10 * abs(x), -1.16, .042) + .7 * bump(y - .08 * abs(x), -1.29, .040)) * rise(z, .05, .18);
    // The bones at the wrist.
    f = melt(f, egg(x, y, z, -.13, -2.16, -.05, .085, .085, .085), .07);
    f += .010 * rise(y, -1.75, -1.45) * (1 - rise(y, -1.2, -1.1)) * bump(x + .12 * sin(y * 7), .02, .022) * rise(z, 0, .1);
    f += .014 * sin(y * 34 + 3 * sin(x * 7)) * bump(y, -1.20, .13) * rise(-z, .05, .2);
  }
  if (y < -1.95) {
    const palm = y + l.upperArm + l.forearm;
    f = melt(f, hand(x, palm, z), .10);
    f = melt(f, digits(x, palm, z), .045);
    f = melt(f, thumb(x, palm, z), .07);
  }
  return f;
}
// ---- A leg, below its hip
export const footLength = { toe: .62, heel: .46 } as const;
export const toeAt = (i: number): Point => { const a = i * .36; return [.40 * sin(a) + .01 * i, -l.ankle + .105, .07 + .50 * cos(a)]; };
function leg(x: number, y: number, z: number) {
  let f = bone(x, y, z, 0, .02, 0, .0, -.80, .02, .475, .365);
  f = melt(f, egg(x, y, z, .06, -.36, .16, .37, .50, .37), .12);
  f = melt(f, egg(x, y, z, .0, -.40, -.16, .36, .48, .33), .12);
  // The knee cap, and the bags of skin above and below it.
  f = melt(f, egg(x, y, z, .01, -.87, .20, .225, .20, .205), .10);
  const s = y + l.thigh, a = s + l.shin;
  f = melt(f, bone(x, y, z, 0, -l.thigh, 0, 0, -l.thigh - .56, -.01, .355, .335), .12);
  f = melt(f, egg(x, s, z, .0, -.24, -.12, .33, .30, .31), .10);
  f = melt(f, bone(x, s, z, 0, -.52, .0, 0, -.70, .02, .355, .40), .10);
  const around = .5 + .5 * sin(1.7 * x + 2.3 * z);
  f += .024 * sin(y * 37 + 5 * around + 2 * sin(x * 5)) * (bump(y, -.70, .13) * rise(z, 0, .3) + .9 * bump(s, -.17, .09) * rise(z, 0, .3) + .8 * bump(s, 0, .16) * rise(-z, 0, .25));
  f += .026 * sin(s * 44 + 4 * around) * bump(s, -.60, .13);
  // A foot like a column, with a pad under it and a toe behind every nail.
  let foot = egg(x, a, z, 0, -.03, .05, .45, .30, .56);
  foot = melt(foot, egg(x, a, z, 0, -.20, .06, .475, .19, .59), .08);
  for (let i = -2; i <= 2; i++) { const [tx, ty, tz] = toeAt(i); foot = melt(foot, egg(x, a, z, tx, ty - .01, tz, .115, .135, .13), .045); }
  foot = max(foot, -l.ankle - a);
  return melt(f, foot, .12);
}
// ---- The head, from its own joint. His mouth is at .06, his eye at .86 and the top at 1.5.
export const mouthLine = (x: number) => .055 - .50 * x * x;
function skullField(sx: number, y: number, z: number) {
  const x = abs(sx);
  let f = egg(x, y, z, 0, .93, -.06, .60, .57, .61);
  // Two domes, with a dent between them.
  f = melt(f, egg(x, y, z, .215, 1.19, -.03, .285, .345, .42), .12);
  f = melt(f, egg(x, y, z, 0, .42, .05, .51, .56, .45), .20);
  // The heavy jaw, sagging cheeks and a small tired chin.
  f = melt(f, egg(x, y, z, 0, .02, .06, .44, .30, .44), .16);
  f = melt(f, egg(x, y, z, .36, .10, .22, .175, .27, .23), .10);
  f = melt(f, egg(x, y, z, 0, -.17, .36, .22, .13, .17), .10);
  // Cheekbones, and the hollow under them.
  f = melt(f, bone(x, y, z, .28, .53, .44, .54, .60, .10, .105, .09), .10);
  f += .055 * bump(x, .43, .10) * bump(y, .33, .12) * rise(z, .05, .3);
  f += .050 * bump(y, 1.02, .16) * bump(z, .24, .16) * rise(x, .40, .52);
  // The socket is where the trunk should have been. The brow hangs over it.
  f = carve(f, egg(x, y, z, 0, .86, .60, .395, .285, .34), .10);
  f = melt(f, bone(x, y, z, 0, 1.185, .495, .27, 1.13, .455, .085, .090), .09);
  f = melt(f, bone(x, y, z, .27, 1.13, .455, .47, .90, .30, .090, .070), .08);
  f = melt(f, bone(x, y, z, 0, .575, .50, .27, .635, .47, .070, .066), .07);
  f = melt(f, bone(x, y, z, .27, .635, .47, .46, .82, .30, .066, .050), .07);
  // Bags under the eye.
  f += .022 * sin((y - .35 * x * x) * 62) * bump(y - .35 * x * x, .56, .10) * rise(z, .2, .4) * rise(x, .16, .24) * (1 - rise(x, .40, .5));
  // Lips, turned down at the corners.
  const lip = y - mouthLine(x), wide = 1 - rise(x, .33, .42), front = rise(z, .18, .34);
  f -= front * wide * (.038 * bump(lip, .062, .048) + .034 * bump(lip, -.060, .042));
  f += front * wide * .055 * bump(lip, 0, .016);
  // From the root of the trunk to the corners of the mouth, and across the forehead.
  f += .030 * bump(x - .19 - .46 * (.50 - y), 0, .026) * rise(y, .02, .14) * (1 - rise(y, .44, .54)) * front;
  f += .022 * bump(x - .34 - .30 * (.34 - y), 0, .022) * rise(y, -.12, .02) * (1 - rise(y, .32, .42)) * front;
  const across = y + .05 * cos(x * 5) + .012 * sin(x * 13);
  f += .010 * cos(across * 58) * rise(y, 1.20, 1.27) * (1 - rise(y, 1.40, 1.46)) * rise(z, .02, .25) * (1 - rise(x, .32, .46));
  f += .014 * cos((y + .8 * (z - .2)) * 60) * bump(x, .56, .07) * bump(y, .82, .14) * bump(z, .20, .12);
  // Creases between the brows.
  f += .020 * bump(x, .055 + .10 * (y - 1.2), .016) * bump(y, 1.20, .09) * rise(z, .2, .4);
  return f;
}
export const trunkRadius = (along: number) => .078 + .120 * (1 - along) ** 1.25 + .035 * exp(-((along / .10) ** 2));
const trunkLong = l.trunkLink * l.trunkLinks;
function proboscis(x: number, y: number, z: number) {
  const t = clamp(-y / (trunkLong - .05), 0, 1), r = trunkRadius(t), d = hypot(x, z * 1.07, y - clamp(y, .05 - trunkLong, 0));
  // Rings, closer together towards the tip, that never quite meet behind.
  const ring = cos((y + .010 * sin(x * 17) + .012 * z) * 2 * PI / mix(.092, .060, t) + .7 * sign(x));
  return d - r + mix(.0045, .002, t) * ring * mix(1, .55, rise(-z, 0, r)) + .012 * bump(z, -r, .05) * bump(x, 0, .03);
}

// ---- All of him
const cosArm = cos(armOut), sinArm = sin(armOut), cosTrunk = cos(trunkOut), sinTrunk = sin(trunkOut);
const [shoulderX, shoulderY, shoulderZ] = socketAt.shoulder, [hipX, hipY] = socketAt.hip;
const rootY = headAt[1] + socketAt.trunk[1], rootZ = headAt[2] + socketAt.trunk[2];
// From where he was modelled into the frame of a limb. The sides are mirrored.
const toArm = (x: number, y: number): readonly [number, number] => {
  const dx = abs(x) - shoulderX, dy = y - shoulderY;
  return [dx * cosArm + dy * sinArm, -dx * sinArm + dy * cosArm];
};
const toTrunk = (y: number, z: number): readonly [number, number] => {
  const dy = y - rootY, dz = z - rootZ;
  return [dy * cosTrunk + dz * sinTrunk, -dy * sinTrunk + dz * cosTrunk];
};
export function cyclopsField(x: number, y: number, z: number) {
  let f = 9;
  if (y > 1.2 && y < 4.8) f = torso(x, y, z);
  if (y > 3.8) {
    f = melt(f, bone(abs(x), y, z, 0, 4.05, -.06, 0, 4.80, .04, .375, .345), .26);
    if (z < 0) f += .018 * cos((y - .10 * z + .02 * sin(x * 6)) * 37) * bump(y, 4.42, .17) * rise(-z, .05, .25) * (1 - rise(abs(x), .32, .5));
    else f += .012 * cos(x * 26) * bump(y, 4.24, .12) * (1 - rise(abs(x), .25, .4));
    f = melt(f, skullField(x - headAt[0], y - headAt[1], z - headAt[2]), .09);
  }
  if (y > 3 && z > .3) { const [ty, tz] = toTrunk(y, z); f = melt(f, proboscis(x, ty, tz), .13); }
  if (abs(x) > .45 && y > .5) { const [ax, ay] = toArm(x, y); if (ay < .75) f = melt(f, arm(ax, ay, z - shoulderZ), .20); }
  if (y < 2.6) f = melt(f, leg(abs(x) - hipX, y - hipY, z), .13);
  return f - .013 * lumps(abs(x), y, z);
}
// How far in front of him the skin is.
export function skinFront(x: number, y: number, from = 1.9) { return inward(t => cyclopsField(x, y, t), from); }
// How far from his middle the skin is, at a height and in a direction.
export const girth = (a: number, y: number) => inward(r => min(torso(cos(a) * r, y, sin(a) * r), leg(abs(cos(a) * r) - hipX, y - hipY, sin(a) * r)), 1.8);
function inward(f: (r: number) => number, from: number) {
  let r = from;
  for (let i = 0; i < 60 && r > 0; i++) { const d = f(r); if (d < .002) break; r -= max(.004, d * .7); }
  return r;
}

// ---- Whose skin it is
export interface Bind { readonly name: string; readonly parent?: string; readonly at: Vector3; readonly turn: Quaternion }
const binds: Record<string, Bind> = {};
export const childrenOf: Record<string, string[]> = {};
function join(name: string, parent: string | undefined, [x, y, z]: readonly number[], turn = new Quaternion()) {
  const from = parent ? binds[parent] : undefined, at = new Vector3(x, y, z);
  if (from) at.applyQuaternion(from.turn).add(from.at);
  binds[name] = { name, parent, at, turn: from ? from.turn.clone().multiply(turn) : turn };
  if (parent) (childrenOf[parent] ??= []).push(name);
}
const about = (x: number, y: number, z: number, a: number) => new Quaternion().setFromAxisAngle(new Vector3(x, y, z), a);
join("hips", undefined, [0, h.hips, 0]);
join("spine", "hips", [0, h.spine - h.hips, 0]);
join("chest", "spine", [0, h.chest - h.spine, 0]);
join("neck", "chest", [0, h.neck - h.chest, 0]);
join("head", "neck", [0, h.head - h.neck, headAt[2]]);
join("jaw", "head", cyclopsHinge);
for (let i = 0; i < l.trunkLinks; i++) join(`trunk${i}`, i ? `trunk${i - 1}` : "head", i ? [0, -l.trunkLink, 0] : socketAt.trunk, i ? undefined : about(1, 0, 0, trunkOut));
for (const side of [1, -1]) {
  const s = side > 0 ? "" : "-right", [x, y, z] = socketAt.thumb;
  join("upperArm" + s, "chest", [side * shoulderX, shoulderY - h.chest, shoulderZ], about(0, 0, 1, side * armOut));
  join("forearm" + s, "upperArm" + s, [0, -l.upperArm, 0]);
  join("hand" + s, "forearm" + s, [0, -l.forearm, 0]);
  join("knuckles" + s, "hand" + s, [0, -l.palm, 0]);
  join("fingertips" + s, "knuckles" + s, [0, -l.knuckle, 0]);
  join("thumb" + s, "hand" + s, [side * x, y, z]);
  join("thigh" + s, "hips", [side * hipX, hipY - h.hips, 0]);
  join("shin" + s, "thigh" + s, [0, -l.thigh, 0]);
  join("foot" + s, "shin" + s, [0, -l.shin, 0]);
}
export const bindOrder: readonly string[] = Object.keys(binds);
export const bindOf = (name: string) => binds[name];
// The turn of a joint against its parent while he was modelled.
export function bindTurn(name: string) {
  const { parent, turn } = binds[name];
  return parent ? binds[parent].turn.clone().invert().multiply(turn) : turn.clone();
}

// How far round the corner of his mouth, from 0 at his lips.
const cornerAt = (x: number, z: number) => rise(x, .27, .44) + (1 - rise(z, .14, .34));
// All of his chin goes with his head.
const headShare = (y: number, z: number) => rise(y + .50 * z + .8 * max(0, z - .15), 4.52, 4.80);
const pulledByArm = (x: number, y: number, z: number) => y > 2.4 && y < 4.4 ? rise(share(x < 0 ? "upperArm-right" : "upperArm", x, y, z), 0, .12) : 0;
// How much of a joint's turn the skin here takes, seen from the joint above.
function share(child: string, x: number, y: number, z: number): number {
  const right = child.endsWith("-right"), name = right ? child.slice(0, -6) : child, ax = abs(x);
  if (right !== x < 0 && /^(upperArm|forearm|hand|knuckles|fingertips|thumb|thigh|shin|foot)$/.test(name)) return 0;
  // His arms and his trunk are held out over what is lower down.
  const held = max(rise(ax, 1.18, 1.34), y > 3.4 ? rise(z, .86, 1.0) : 0);
  switch (name) {
    // Whatever an arm pulls on has to belong to his chest, or it would tear.
    case "spine": return max(held, rise(y + .10 * z, 2.24, 2.62), pulledByArm(x, y, z));
    case "chest": return max(held, rise(y, 3.02, 3.46), pulledByArm(x, y, z));
    case "neck": return z > .86 && y > 3.4 ? 1 : rise(y - .16 * z, 4.10, 4.44) * (1 - rise(ax, .48, .80));
    case "head": return z > .86 && y > 3.4 ? 1 : headShare(y, z);
    case "jaw": {
      const hx = ax, hy = y - headAt[1], hz = z - headAt[2], lip = mouthLine(hx) - hy, corner = cornerAt(hx, hz);
      return rise(lip, mix(-.0004, -.16, min(1, corner)), mix(.0004, .16, min(1, corner))) * rise(hz, -.22, .16) * (1 - rise(hz, .64, .72))
        // What his neck still pulls on, his jaw leaves alone. Skin can follow only one of them.
        * rise(headShare(y, z), .82, 1);
    }
    case "upperArm": {
      // The flank below his armpit is near the arm, but stays where it is.
      const [qx, qy] = toArm(x, y), qz = z - shoulderZ, along = rise(-qy, -.30, .34) * (1 - rise(hypot(qx, qz), .44, .92));
      return along > .003 ? along * rise(torso(x, y, z) - arm(qx, qy, qz), -.17, .13) : 0;
    }
    case "forearm": return rise(-toArm(x, y)[1], 1.20 - .20, 1.20 + .20);
    case "hand": return rise(-toArm(x, y)[1], 2.28 - .11, 2.28 + .11);
    case "knuckles": return rise(-toArm(x, y)[1], 2.88 - .055, 2.88 + .055) * (1 - rise(toArm(x, y)[0], .33, .36));
    case "fingertips": return rise(-toArm(x, y)[1], 3.20 - .05, 3.20 + .05);
    case "thumb": {
      const [qx, qy] = toArm(x, y), qz = z - shoulderZ, py = qy + l.upperArm + l.forearm;
      return rise(min(hand(qx, py, qz), digits(qx, py, qz)) - thumb(qx, py, qz), -.05, .05);
    }
    // Below his seat there is nothing but leg.
    case "thigh": return max(rise(hipY - y, -.22, .30) * (1 - rise(hypot(ax - hipX, z), .54, 1.0)) * rise(ax, 0, .20), ax < 1.4 ? 1 - rise(y, .90, 1.10) : 0);
    case "shin": return rise(hipY - y, l.thigh - .19, l.thigh + .19);
    case "foot": return rise(hipY - y, l.thigh + l.shin - .12, l.thigh + l.shin + .12);
    default: {
      const i = Number(name.slice(5)), [ty, tz] = toTrunk(y, z);
      if (i) return rise(-ty, i * l.trunkLink - .075, i * l.trunkLink + .075);
      return rise(-ty, -.10, .16) * (1 - rise(hypot(x, tz), .27, .48));
    }
  }
}
// Skin that follows a second joint: 0 is the joint above, then those below in order.
export interface Follow { slot: number; weight: number; slope: Point }
export interface Sample { part: string; p: Vector3; n: Vector3; at: Point; shade: number; follow?: Follow }
const reachOf = (name: string) => /^(upperArm|thigh)/.test(name) ? 8 : 1;
function owner(x: number, y: number, z: number) {
  let part = "hips", own = 1, slot = -1, weight = .004, pull = 0;
  for (;;) {
    let next = "", most = .5;
    slot = -1; weight = .004; pull = 0;
    for (const [i, child] of (childrenOf[part] ?? []).entries()) {
      const w = share(child, x, y, z);
      // An arm or a leg turns much further than his back does.
      if (w > most) { most = w; next = child; } else if (w > .004 && w * reachOf(child) > weight) { weight = w * reachOf(child); slot = i + 1; pull = w; }
    }
    if (!next) break;
    part = next; own = most;
  }
  if ((1 - own) * reachOf(part) > weight) { pull = 1 - own; slot = 0; }
  return { part, slot, weight: pull };
}

// ---- From a solid to its skin
const mirrored = (part: string) => part.endsWith("-right") ? part.slice(0, -6) : binds[part + "-right"] ? part + "-right" : part;
const local = new Vector3(), undo = new Quaternion();
// The samples again, joined into a surface. `corners` has three for each
// triangle. Where the grain changes the two sides overlap by a triangle.
export interface Patch { samples: Sample[]; corners: number[] }
// One sample wherever the surface crosses a cell, moved onto it exactly.
// Neighbours that share an edge of the grid are joined.
function skinIn(low: Point, high: Point, cell: number, keep: (part: string) => boolean, out: Sample[]): Patch {
  const samples: Sample[] = [], twins: Sample[] = [], corners: number[] = [], kept: boolean[] = [];
  // One more layer lies across the middle, where his two halves meet.
  low = [low[0] - cell, low[1], low[2]];
  const [nx, ny, nz] = low.map((a, i) => ceil((high[i] - a) / cell) + 1), grid = new Float32Array(nx * ny * nz).fill(NaN), step = 4;
  const place = new Int32Array(nx * ny * nz).fill(-1);
  const at = (i: number, j: number, k: number) => {
    const n = (k * ny + j) * nx + i;
    if (grid[n] !== grid[n]) grid[n] = cyclopsField(low[0] + i * cell, low[1] + j * cell, low[2] + k * cell);
    return grid[n];
  };
  const reach = step * cell * 1.5, e = .006;
  for (let c = 0; c < nz - 1; c += step) for (let b = 0; b < ny - 1; b += step) for (let a = 0; a < nx - 1; a += step) {
    if (abs(cyclopsField(low[0] + (a + 2) * cell, low[1] + (b + 2) * cell, low[2] + (c + 2) * cell)) > reach) continue;
    for (let k = c; k < min(c + step, nz - 1); k++) for (let j = b; j < min(b + step, ny - 1); j++) for (let i = a; i < min(a + step, nx - 1); i++) {
      let inside = 0, count = 0, sx = 0, sy = 0, sz = 0;
      for (let n = 0; n < 8; n++) if (at(i + (n & 1), j + (n >> 1 & 1), k + (n >> 2)) < 0) inside++;
      if (!inside || inside === 8) continue;
      for (let n = 0; n < 8; n++) for (let d = 0; d < 3; d++) {
        if (n >> d & 1) continue;
        const m = n | 1 << d, u = at(i + (n & 1), j + (n >> 1 & 1), k + (n >> 2)), v = at(i + (m & 1), j + (m >> 1 & 1), k + (m >> 2));
        if (u < 0 === v < 0) continue;
        const t = u / (u - v);
        count++; sx += (n & 1) + (d === 0 ? t : 0); sy += (n >> 1 & 1) + (d === 1 ? t : 0); sz += (n >> 2) + (d === 2 ? t : 0);
      }
      let x = low[0] + (i + sx / count) * cell, y = low[1] + (j + sy / count) * cell, z = low[2] + (k + sz / count) * cell;
      const f = cyclopsField(x, y, z);
      let gx = cyclopsField(x + e, y, z) - f, gy = cyclopsField(x, y + e, z) - f, gz = cyclopsField(x, y, z + e) - f;
      const g = hypot(gx, gy, gz) || 1, back = clamp(f * e / g, -.5 * cell, .5 * cell);
      gx /= g; gy /= g; gz /= g;
      x -= gx * back; y -= gy * back; z -= gz * back;
      const { part, slot, weight } = owner(x, y, z);
      // How shut in it is: in a fold there is something close in front of it.
      let shut = 0;
      for (const [d, much] of [[.05, .30], [.14, .34], [.36, .36]]) shut += much * clamp(1 - cyclopsField(x + gx * d, y + gy * d, z + gz * d) / d, 0, 1);
      let follow: Follow | undefined;
      if (slot >= 0) {
        const child = slot ? childrenOf[part][slot - 1] : part, w = share(child, x, y, z), q = .012, s = slot ? 1 : -1;
        follow = { slot, weight, slope: [(share(child, x + q, y, z) - w) * s / q, (share(child, x, y + q, z) - w) * s / q, (share(child, x, y, z + q) - w) * s / q] };
      }
      const { at: origin, turn } = binds[part];
      undo.copy(turn).invert();
      const sample: Sample = { part, at: [x, y, z], p: local.set(x, y, z).sub(origin).applyQuaternion(undo).clone(), n: local.set(gx, gy, gz).applyQuaternion(undo).clone(), shade: 1 - shut, follow };
      // He is the same on either side, so only his left half is worked out.
      const twin = mirrored(part), { at: across, turn: over } = binds[twin];
      let same: Follow | undefined;
      if (follow) {
        const { slot, weight, slope: [a, b, c] } = follow;
        same = { slot: slot ? childrenOf[twin].indexOf(mirrored(childrenOf[part][slot - 1])) + 1 : 0, weight, slope: [-a, b, c] };
      }
      undo.copy(over).invert();
      const other: Sample = { part: twin, at: [-x, y, z], p: local.set(-x, y, z).sub(across).applyQuaternion(undo).clone(), n: local.set(-gx, gy, gz).applyQuaternion(undo).clone(), shade: 1 - shut, follow: same };
      place[(k * ny + j) * nx + i] = samples.length;
      samples.push(sample); twins.push(other); kept.push(keep(part));
      if (i && keep(part)) out.push(sample, other);
    }
  }
  // An edge of the grid that goes through his skin has a cell on each of its
  // four sides, and those make a square.
  const beside = [[ny * nx, nx], [1, ny * nx], [nx, 1]], stride = [1, nx, ny * nx];
  for (let k = 1; k < nz - 1; k++) for (let j = 1; j < ny - 1; j++) for (let i = 1; i < nx - 1; i++) {
    const n = (k * ny + j) * nx + i, here = grid[n];
    if (here !== here) continue;
    for (let d = 0; d < 3; d++) {
      const there = grid[n + stride[d]];
      if (there !== there || here < 0 === there < 0) continue;
      const [u, v] = beside[d], a = place[n - u - v], b = place[n - v], c = place[n], e = place[n - u];
      if (a < 0 || b < 0 || c < 0 || e < 0) continue;
      const turned = here < 0;
      for (const [p, q, r] of turned ? [[a, c, b], [a, e, c]] : [[a, b, c], [a, c, e]])
        if ((kept[p] || kept[q] || kept[r]) && !torn(samples[p], samples[q], samples[r])) corners.push(p, q, r);
    }
  }
  const half = samples.length;
  for (let n = corners.length / 3 - 1; n >= 0; n--) corners.push(corners[n * 3] + half, corners[n * 3 + 2] + half, corners[n * 3 + 1] + half);
  return { samples: [...samples, ...twins], corners };
}
export const cellOf = (part: string) => /^(head|jaw|trunk)/.test(part) ? .029 : /^(hand|knuckles|fingertips|thumb)/.test(part) ? .027 : part.startsWith("foot") ? .036 : .047;
// His lips part. Nothing joins the upper one to the lower one, as far as the
// corners of his mouth. From there on back his cheek stretches.
function torn(...at: Sample[]) {
  const above = at.map(({ at: [x, y] }) => y - headAt[1] - mouthLine(abs(x)));
  return max(...above) >= 0 && min(...above) < 0 && at.every(({ part, at: [x, , z] }) => /^(head|jaw)$/.test(part) && cornerAt(abs(x), z - headAt[2]) < .10);
}
let skin: Map<string, Sample[]> | undefined;
const patches: Patch[] = [];
export function cyclopsPatches(): readonly Patch[] { cyclopsFlesh(); return patches; }
// Every sample of his skin, by the joint that carries it. Carved once.
export function cyclopsFlesh() {
  if (skin) return skin;
  const all: Sample[] = [], fine = (part: string) => cellOf(part);
  const add = (...grid: [Point, Point, number, (part: string) => boolean, Sample[]]) => patches.push(skinIn(...grid));
  add([0, .05, -1.35], [2.95, 4.95, 1.45], .047, part => fine(part) === .047, all);
  add([0, 3.50, -.95], [.95, 6.30, 2.30], .029, part => fine(part) === .029, all);
  add([2.0, .85, -.62], [3.9, 2.55, .60], .027, part => fine(part) === .027, all);
  add([0, -.210, -.72], [hipX + .62, .50, .82], .036, part => fine(part) === .036, all);
  skin = new Map();
  for (const sample of all) {
    const list = skin.get(sample.part);
    if (list) list.push(sample); else skin.set(sample.part, [sample]);
  }
  return skin;
}
const axisX = new Vector3(), axisY = new Vector3(), frame = new Matrix4();
// A flat brush stroke on the skin, turned to face outwards.
export function facing(n: Vector3, up = new Vector3(0, 1, 0)) {
  axisX.crossVectors(up, n);
  if (axisX.lengthSq() < .01) axisX.set(1, 0, 0).addScaledVector(n, -n.x);
  axisX.normalize();
  axisY.crossVectors(n, axisX);
  return new Quaternion().setFromRotationMatrix(frame.makeBasis(axisX, axisY, n));
}
