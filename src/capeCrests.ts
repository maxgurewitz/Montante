import * as T from "three";
import { capeLine } from "./capeCut";
import { braid } from "./panedSleeve";

// What is embroidered on the backs of the riding capes. The sun is after
// docs/reference/riding-cape-sun.png:
// a calm face in a corded ring, eight straight rays, eight that wave, and a
// sprig of fine thread in each gap. It is stitched in gold and stands a little
// off the velvet. All of it is measured in radii of the face.
const { lerp, smoothstep, clamp } = T.MathUtils;
// One up to `from`, and nothing beyond `to`.
const until = (x: number, from: number, to: number) => 1 - smoothstep(x, from, to);
const tau = Math.PI * 2, radius = .069, middle = { s: .205, t: .395 };

// ---- Where a stitch lands on the cloth
// Seen from straight behind it, the picture is flat: each place in the picture is
// carried onto the cape along the way that the middle of it faces.
const reach = .182, cells = 28;
let chart: { s: number; t: number }[] | undefined;
function charted() {
  const at = (s: number, t: number) => capeLine(s, t), o = at(middle.s, middle.t), e = .004;
  const out = at(middle.s + e, middle.t).sub(at(middle.s - e, middle.t)).cross(at(middle.s, middle.t + e).sub(at(middle.s, middle.t - e))).normalize();
  const up = new T.Vector3(0, 1, 0).addScaledVector(out, -out.y).normalize(), right = up.clone().cross(out);
  const seen = (s: number, t: number) => { const p = at(s, t).sub(o); return [p.dot(right), p.dot(up)]; };
  const places: { s: number; t: number }[] = [];
  for (let j = 0; j <= cells; j++) for (let i = 0; i <= cells; i++) {
    const x = (2 * i / cells - 1) * reach, y = (2 * j / cells - 1) * reach;
    // From the place below, for the cape turns away over the shoulder at the top.
    let { s, t } = j ? places[places.length - cells - 1] : i ? places[places.length - 1] : middle;
    for (let n = 0; n < 12; n++) {
      const [a, b] = seen(s, t), [as, bs] = seen(s + e, t), [au, bu] = seen(s, t + e);
      const xs = (as - a) / e, ys = (bs - b) / e, xt = (au - a) / e, yt = (bu - b) / e, det = xs * yt - xt * ys;
      s = clamp(s + clamp(((x - a) * yt - (y - b) * xt) / det, -.06, .06), -.05, .6);
      t = clamp(t + clamp(((y - b) * xs - (x - a) * ys) / det, -.06, .06), .05, .9);
    }
    places.push({ s, t });
  }
  return places;
}
function sewn(x: number, y: number): [number, number] {
  chart ??= charted();
  const a = clamp((x / reach + 1) / 2, 0, .9999) * cells, b = clamp((y / reach + 1) / 2, 0, .9999) * cells, i = Math.floor(a), j = Math.floor(b);
  const p = chart[j * (cells + 1) + i], q = chart[j * (cells + 1) + i + 1], r = chart[(j + 1) * (cells + 1) + i], w = chart[(j + 1) * (cells + 1) + i + 1];
  return [lerp(lerp(p.s, q.s, a - i), lerp(r.s, w.s, a - i), b - j), lerp(lerp(p.t, q.t, a - i), lerp(r.t, w.t, a - i), b - j)];
}

// ---- The thread
// Less of the sky shows in it than in the braid, so that the drawing stays clear.
const thread = { m: .14, rough: braid.rough };
const ramp = (...hexes: number[]) => hexes.map(hex => new T.Color(hex)), ink = new T.Color();
const gold = ramp(0x2b1503, 0x6b3f0d, 0xad6f19, 0xd9952a, 0xf7bf55), silver = ramp(0x1b1815, 0x5b534a, 0x9a9083, 0xcfc5b5, 0xf6eedf);
const dyed = (ramp: T.Color[], light: number) => {
  const x = clamp(light, 0, .9999) * (ramp.length - 1), i = Math.floor(x);
  return ink.lerpColors(ramp[i], ramp[i + 1], x - i).getHex();
};
// Short stitches, laid like bricks.
const stitch = (along: number, across: number) => .045 * Math.sin(tau * (along + .5 * (Math.floor(across) & 1))) + .025 * Math.sin(tau * across);

// ---- The face of the sun
const bump = (d: number, width: number) => Math.exp(-((d / width) ** 2));
const segment = (x: number, y: number, ax: number, ay: number, bx: number, by: number) => {
  const dx = bx - ax, dy = by - ay, k = clamp(((x - ax) * dx + (y - ay) * dy) / (dx * dx + dy * dy), 0, 1);
  return Math.hypot(x - ax - k * dx, y - ay - k * dy);
};
const eye = { x: .41, y: .20, half: .27 };
// How high the brow runs, from beside the nose out to the temple.
const brow = (x: number) => .455 - 1.05 * (x - .43) ** 2 - .28 * until(x, .06, .24);
// How far the lids stand open.
const lids = (x: number) => { const k = (x - eye.x) / eye.half; return Math.abs(k) < 1 ? [.125 * (1 - k * k) ** .8, -.085 * (1 - k * k)] : [0, 0]; };
function relief(px: number, y: number) {
  const x = Math.abs(px), r = Math.hypot(x, y);
  let h = .34 * Math.sqrt(Math.max(0, 1 - .8 * r * r));
  // Sockets under the brow, then the ball of the eye and its lids.
  h -= .085 * bump(Math.hypot((x - .39) / 1.5, y - .24), .17);
  if (x > .1 && x < .84) h += .050 * bump(y - brow(x), .050) * smoothstep(x, .10, .2) * (1 - smoothstep(x, .70, .84));
  h += .050 * bump(Math.hypot((x - eye.x) / 1.7, y - eye.y), .12);
  const [top, low] = lids(x);
  if (top) h += .036 * bump(y - eye.y - top - .02, .028) + .026 * bump(y - eye.y - low + .018, .026);
  h += .018 * bump(y - eye.y + .19 - .22 * (x - eye.x) ** 2, .035) * bump(x - eye.x, .2);
  // The nose, with its wings, and cheeks beside it.
  const down = smoothstep(-y, -.36, .27);
  h += (.055 + .115 * down) * bump(x, lerp(.075, .125, down)) * smoothstep(y, -.36, -.25) * (1 - smoothstep(y, .30, .62));
  h += .055 * bump(Math.hypot(x - .165, y + .225), .068);
  h += .045 * bump(Math.hypot(x - .48, y + .20), .24);
  // Two lips, and the chin.
  const wide = until(x, .20, .33);
  h += .058 * wide * bump(y + .465 - .035 * bump(x, .08) + .03 * bump(x - .09, .05), .040) + .066 * wide * bump(y + .585 + .02 * (x / .3) ** 2, .050);
  h -= .055 * wide * bump(y + .522, .016) + .030 * bump(Math.hypot(x / 1.7, y + .685), .06);
  h += .055 * bump(Math.hypot(x / 1.2, y + .82), .13);
  return h;
}
const key = new T.Vector3(-.36, .60, .71).normalize(), slope = new T.Vector3();
function faceLight(x: number, y: number) {
  const e = .014, k = 1.55;
  slope.set(-k * (relief(x + e, y) - relief(x - e, y)) / (2 * e), -k * (relief(x, y + e) - relief(x, y - e)) / (2 * e), 1).normalize();
  let light = .14 + .74 * Math.max(0, slope.dot(key));
  const a = Math.abs(x), [top, low] = lids(a), rise = y - eye.y;
  // What the needle draws in dark thread.
  let line = 0;
  if (top) line = Math.max(line, .95 * bump(rise - top, .021), .60 * bump(rise - low, .016));
  if (top && rise < top && rise > low) {
    const iris = Math.hypot(a - eye.x, rise - .02);
    light = .74;
    line = Math.max(line, .80 * bump(iris - .082, .019), .95 * bump(iris, .036));
  }
  if (a > .1 && a < .82) line = Math.max(line, .50 * bump(y - brow(a) + .062, .022) * smoothstep(a, .10, .16));
  line = Math.max(line, .42 * bump(segment(a, y, .125, .18, .13, -.12), .024), .75 * bump(segment(a, y, .06, -.325, .20, -.30), .022), .45 * bump(Math.hypot(a - .245, y + .225) - .02, .024));
  line = Math.max(line, .90 * bump(y + .522, .017) * until(a, .25, .32), .42 * bump(y + .672, .024) * until(a, .10, .22));
  for (const height of [.60, .69]) line = Math.max(line, .16 * bump(y - height + .10 * a * a, .014) * until(a, .2, .46));
  return light * (1 - .78 * line);
}

// ---- The sun
type Lay = (at: (u: number, v: number) => [number, number, number], nu: number, nv: number,
  color: (u: number, v: number) => number, finish: { m: number; rough: number }, thickness?: number) => void;
// Lays the sun on the cloth, a sheet of stitches at a time.
export function sunCrest(lay: Lay) {
  const sheet = (at: (u: number, v: number) => [number, number, number], nu: number, nv: number, light: (u: number, v: number) => number) =>
    lay((u, v) => { const [x, y, lift] = at(u, v), [s, t] = sewn(x * radius, y * radius); return [s, t, .0050 + lift * radius]; }, nu, nv, (u, v) => dyed(gold, light(u, v)), thread, .0011);
  // A place `out` along a ray and `aside` of it. Angles run clockwise from the top.
  const along = (angle: number, out: number, aside: number): [number, number] =>
    [Math.sin(angle) * out + Math.cos(angle) * aside, Math.cos(angle) * out - Math.sin(angle) * aside];
  // Which way a slope to one side of the ray faces the light.
  const sided = (angle: number, tilt: number) => .16 + .74 * Math.max(0, slope.set(Math.cos(angle) * tilt, -Math.sin(angle) * tilt, 1).normalize().dot(key));
  for (let k = 0; k < 16; k++) {
    const angle = tau * k / 16, waves = k % 2 === 1, hand = k < 8 ? 1 : -1;
    if (!waves) {
      const tip = k % 8 ? 2.38 : 2.46, half = (v: number) => .215 * (1 - v) ** .92 + .004;
      sheet((u, v) => {
        const a = 2 * u - 1, [x, y] = along(angle, lerp(.93, tip, v), a * half(v));
        return [x, y, .10 * (1 - Math.abs(a)) * Math.sqrt(1 - v)];
      }, 12, 34, (u, v) => {
        const a = 2 * u - 1;
        return sided(angle, Math.sign(a) * .85) * (1 - .62 * bump(a, .13)) * (1 - .45 * smoothstep(Math.abs(a), .74, 1)) + stitch(v * 26, u * 7);
      });
    } else {
      const half = (v: number) => lerp(.205, .078, smoothstep(v, 0, .9)) * Math.sqrt(clamp((1 - v) / .06, 0, 1));
      const sway = (v: number) => hand * .135 * Math.sin(tau * 1.22 * v + .2) * smoothstep(v, 0, .22) * (1 + .25 * v);
      sheet((u, v) => {
        const a = 2 * u - 1, lean = (sway(v + .01) - sway(v - .01)) / (.02 * 1.38), aside = a * half(v);
        const [x, y] = along(angle, lerp(.93, 2.31, v) - aside * lean * .8, sway(v) + aside);
        return [x, y, .085 * Math.sqrt(1 - a * a * .96)];
      }, 13, 40, (u, v) => {
        // Two dark furrows between three cords.
        const a = 2 * u - 1, cords = Math.abs(a) - .36;
        return sided(angle, .95 * Math.sin(Math.PI * 1.5 * a)) * (1 - .58 * bump(cords, .10)) * (1 - .45 * smoothstep(Math.abs(a), .80, 1)) + stitch(v * 30, u * 7);
      });
    }
  }
  // Sprigs of thread, with three little loops at the end of each.
  for (let k = 0; k < 16; k++) {
    const angle = tau * (k + .5) / 16, bend = (v: number) => .035 * Math.sin(7 * v + 2.1 * k);
    sheet((u, v) => { const [x, y] = along(angle, lerp(1.22, 1.80, v), bend(v) + (u - .5) * .027); return [x, y, .03]; }, 2, 15, (_, v) => .62 + .3 * Math.sin(v * 44));
    for (const [out, aside, r] of [[1.87, -.060, .046], [1.89, .062, .046], [1.98, .004, .052]])
      sheet((u, v) => { const a = tau * u, w = r + (v - .5) * .025, [x, y] = along(angle, out + w * Math.cos(a), aside + bend(1) + w * Math.sin(a)); return [x, y, .03]; }, 13, 2, u => .72 + .25 * Math.sin(tau * 3 * u));
  }
  // The face is domed. Spread evenly over a disc, its stitches are all one size.
  const disc = (u: number, v: number): [number, number] => { const a = 2 * u - 1, b = 1 - 2 * v; return [a * Math.sqrt(1 - b * b / 2), b * Math.sqrt(1 - a * a / 2)]; };
  sheet((u, v) => { const [x, y] = disc(u, v); return [.97 * x, .97 * y, .06 + .42 * relief(x, y)]; }, 88, 88, (u, v) => {
    const [x, y] = disc(u, v);
    return faceLight(x, y) + .35 * stitch(x * 15, y * 17);
  });
  // The cord round it.
  sheet((u, v) => { const a = tau * u, w = .955 + .10 * v; return [w * Math.sin(a), w * Math.cos(a), .15 + .075 * Math.sin(Math.PI * v)]; }, 130, 6,
    (u, v) => sided(tau * u, 1.1 * (2 * v - 1)) * (1 - .5 * bump(v - .04, .10) - .35 * bump(v - 1, .12)) + .07 * Math.sin(tau * (62 * u + v)));
}

// ---- The moon
// After docs/reference/riding-cape-moon.png: a silver crescent, open to the
// right, whose inner edge is a face in profile. Measured in its own radii.
const moonRadius = .105, moonAside = .22, tip = 48 * Math.PI / 180, cheek = Math.PI - Math.asin(.565);
const inner = { x: .372, r: .80 }, groove = { x: .132, r: .862 };
// The profile from the forehead to under the chin, as places [across, up].
const profile = [[-.20, .565], [-.232, .47], [-.240, .38], [-.226, .285], [-.232, .215], [-.246, .16], [-.215, .09], [-.178, .02], [-.140, -.055], [-.142, -.088], [-.170, -.125],
  [-.226, -.150], [-.232, -.190], [-.208, -.235], [-.226, -.262], [-.252, -.276], [-.222, -.298], [-.224, -.328], [-.262, -.368], [-.244, -.410], [-.210, -.465], [-.218, -.515], [-.20, -.565]];
const outline = (y: number) => {
  let i = 1;
  while (i < profile.length - 1 && profile[i][1] > y) i++;
  const [a, b] = profile[i - 1], [c, d] = profile[i];
  return lerp(a, c, clamp((b - y) / (b - d), 0, 1));
};
// How far a place lies inside the edge that opens to the right.
const inside = (x: number, y: number) => {
  const arc = Math.hypot(x - inner.x, y) - inner.r;
  return Math.abs(y) < .565 ? lerp(outline(y) - x, arc, smoothstep(y, .36, .565) + smoothstep(-y, .52, .565)) : arc;
};
const moonBrow = (x: number) => .285 - 2.6 * (x + .42) ** 2;
const moonLids = (x: number) => { const k = (x + .440) / .100; return Math.abs(k) < 1 ? [.046 * (1 - k * k) ** .8, -.034 * (1 - k * k)] : [0, 0]; };
function moonRelief(x: number, y: number) {
  const rim = 1 - Math.hypot(x, y), seam = groove.r - Math.hypot(x - groove.x, y), edge = inside(x, y);
  // The outer band is a padded roll. The rest is a softer slope to the edge.
  if (seam < 0) { const k = clamp(rim / Math.max(.001, rim - seam), 0, 1); return .16 * Math.sqrt(k * (1 - k)) * smoothstep(rim - seam, 0, .16) + .06; }
  let h = .055 + .10 * Math.sqrt(clamp(edge / .20, 0, 1)) * smoothstep(seam + edge, 0, .3) * smoothstep(seam, -.02, .09);
  if (Math.abs(y) > .66) return h;
  const eye = y - .145;
  h -= .035 * bump(Math.hypot((x + .40) / 1.4, y - .17), .085);
  if (x > -.64) h += .026 * bump(y - moonBrow(x), .026) * smoothstep(x, -.64, -.54);
  h += .026 * bump(Math.hypot((x + .435) / 1.5, eye), .058);
  const [top, low] = moonLids(x);
  if (top) h += .014 * bump(eye - top - .010, .013) + .011 * bump(eye - low + .010, .013);
  // The ridge of the nose and its wing, the cheek, the lips and the chin.
  h += .045 * bump(segment(x, y, -.265, .13, -.185, -.06), .045) + .034 * bump(Math.hypot(x + .285, y + .095), .040);
  h += .030 * bump(Math.hypot(x + .49, y + .07), .13);
  h += .022 * bump(y + .240, .020) * smoothstep(x, -.40, -.32) + .025 * bump(y + .312, .022) * smoothstep(x, -.38, -.30);
  h += .032 * bump(Math.hypot((x + .29) / 1.1, y + .455), .075) - .014 * bump(Math.hypot((x + .29) / 1.6, y + .372), .026);
  return h;
}
function moonLight(x: number, y: number) {
  const e = .007, k = 1.5;
  slope.set(-k * (moonRelief(x + e, y) - moonRelief(x - e, y)) / (2 * e), -k * (moonRelief(x, y + e) - moonRelief(x, y - e)) / (2 * e), 1).normalize();
  let light = .20 + .72 * Math.max(0, slope.dot(key));
  const [top, low] = moonLids(x), eye = y - .145, rim = 1 - Math.hypot(x, y), seam = groove.r - Math.hypot(x - groove.x, y);
  let line = .80 * bump(seam, .011) * smoothstep(rim + inside(x, y), .05, .14);
  if (top) line = Math.max(line, .90 * bump(eye - top, .010), .55 * bump(eye - low, .008));
  if (top && eye < top && eye > low) { const iris = Math.hypot(x + .415, eye - .004); light = .80; line = Math.max(line, .75 * bump(iris - .031, .008), .95 * bump(iris, .015)); }
  if (x > -.62 && x < -.25) line = Math.max(line, .40 * bump(y - moonBrow(x) + .032, .012) * smoothstep(x, -.62, -.52));
  line = Math.max(line, .75 * bump(segment(x, y, -.275, -.148, -.225, -.140), .012), .45 * bump(segment(x, y, -.335, -.075, -.325, -.135), .012), .42 * bump(segment(x, y, -.350, -.120, -.425, -.255), .013));
  line = Math.max(line, .92 * bump(segment(x, y, -.395, -.288, -.255, -.276), .010), .32 * bump(segment(x, y, -.36, -.368, -.28, -.372), .013));
  line = Math.max(line, .38 * bump(segment(x, y, -.53, -.545, -.24, -.560), .016), .26 * bump(segment(x, y, -.50, .465, -.27, .455), .011), .15 * bump(segment(x, y, -.46, .400, -.27, .395), .010));
  return Math.max(light * (1 - .78 * line), .92 * bump(rim - .010, .012));
}
// Where the rays inside the crescent end, and the stars with their sizes.
const gleams = [[.02, .56], [.02, .416], [.276, .51], [.11, .264], [.39, .264], [.25, .089], [.52, -.01], [.25, -.098], [.37, -.26], [.147, -.285], [.25, -.48], [.03, -.41], [.05, -.61], [-.086, -.53]];
const stars = [[-1.15, 1.17, .095], [.416, 1.20, .065], [.505, .43, .048], [.72, -.01, .105], [.47, -.46, .048], [.516, -1.185, .105], [-.944, -1.27, .052]];
const longRays = [80, 98, 117, 139, 160, 180, 203, 222, 241, 261, 281];
export function moonCrest(lay: Lay) {
  const sheet = (at: (u: number, v: number) => [number, number, number], nu: number, nv: number, light: (u: number, v: number) => number) =>
    lay((u, v) => { const [x, y, lift] = at(u, v), [s, t] = sewn((x + moonAside) * moonRadius, y * moonRadius); return [s, t, .0050 + lift * moonRadius]; }, nu, nv, (u, v) => dyed(silver, light(u, v)), thread, .0010);
  // The two horns, and the face between them, whose rows are level.
  const part = (at: (u: number, v: number) => [number, number], nu: number, nv: number) => sheet((u, v) => { const [x, y] = at(u, v); return [x, y, .5 * moonRelief(x, y)]; }, nu, nv, (u, v) => {
    const [x, y] = at(u, v);
    return moonLight(x, y) + .5 * stitch(x * 24, y * 30);
  });
  const join = Math.PI - Math.atan2(.565, .572), top = Math.atan2(Math.sin(tip), Math.cos(tip) - inner.x);
  for (const side of [1, -1]) part((u, v) => {
    const a = lerp(tip, cheek, v), b = lerp(top, join, v);
    return [lerp(Math.cos(a), inner.x + inner.r * Math.cos(b), u), side * lerp(Math.sin(a), inner.r * Math.sin(b), u)];
  }, 40, 124);
  part((u, v) => { const y = lerp(.565, -.565, v); return [lerp(-Math.sqrt(1 - y * y), outline(y), u), y]; }, 60, 100);
  const strand = (ax: number, ay: number, bx: number, by: number, width = .020) => {
    const long = Math.hypot(bx - ax, by - ay), px = -(by - ay) / long, py = (bx - ax) / long;
    sheet((u, v) => { const w = (u - .5) * width * (1 - .5 * v); return [lerp(ax, bx, v) + w * px, lerp(ay, by, v) + w * py, .012]; }, 2, Math.max(4, Math.ceil(long * 62)), (_, v) => .82 + .12 * Math.sin(v * long * 150));
  };
  const spoke = (degrees: number, to: number, width?: number) => { const a = degrees * Math.PI / 180, x = Math.cos(a), y = Math.sin(a); strand(1.025 * x, 1.025 * y, to * x, to * y, width); };
  longRays.forEach((degrees, i) => {
    spoke(degrees, i % 5 ? 1.38 : 1.48, .024);
    // Between two long ones they rise to a middling one.
    const next = longRays[i + 1];
    if (next) for (let k = 1; k < 7; k++) spoke(lerp(degrees, next, k / 7), k === 4 ? 1.27 : 1.10 + .045 * (k % 3), .015);
  });
  for (const [x, y] of gleams) {
    let k = 0;
    const from = -.27;
    while (k < .9 && inside(lerp(from, x, k), y * k) > -.045) k += .01;
    strand(lerp(from, x, k), y * k, x, y);
  }
  for (const [x, y, size] of stars) for (let k = 0; k < 8; k++) {
    const a = tau * k / 8, r = size * (k % 2 ? .66 : 1);
    strand(x, y, x + r * Math.cos(a), y + r * Math.sin(a), .022);
  }
}
