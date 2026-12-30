import * as T from "three";
import { trouserSurface } from "./fittedAnatomy";
import { fauld, lineAt, skirtAngle, Surface, tassetKeepers, tassetLames, tassetStraps, type ArmorCut } from "./heroSurface";
import { gorgetLip, humanFit } from "./humanFit";
import type { Splat } from "./splats";

// A cuirassier's harness: a long, narrow-waisted cuirass that deepens toward
// the belt, broad caps on the shoulders and lames that run on over the knee.
// Heights are in metres in the frame of the bone that carries each plate.
const { lerp, clamp, smoothstep } = T.MathUtils;
const vector = (x: number, y: number, z: number) => new T.Vector3(x, y, z);
const bump = (x: number, center: number, spread: number) => Math.exp(-(((x - center) / spread) ** 2));

const fold = (u: number) => .150 + .150 * Math.sin(Math.PI * .5 * u);
function half(side: number, back: boolean, u: number, v: number) {
  const angle = Math.PI * .5 * u, flank = Math.sin(angle), front = Math.cos(angle), crest = 1 - flank;
  const bottom = back ? .022 - .014 * crest : .022 - .070 * crest;
  const top = back ? .424 + .004 * Math.sin(Math.PI * flank) - .118 * smoothstep(flank, .40, 1) : .438 - .110 * flank ** 4;
  // The waist is the narrowest place. The ribs spread evenly up to the arms,
  // and the shoulders draw in again to run on beneath the pauldrons.
  const width = .157 + .057 * smoothstep(v, .03, .70) + .004 * (1 - smoothstep(v, 0, .06)) - .040 * smoothstep(v, .62, 1);
  const x = side * width * flank, y = lerp(bottom, top, v);
  if (back) {
    const depth = .080 + .036 * Math.sin(Math.PI * Math.min(1, .12 + .88 * v)) ** 1.2 - .032 * smoothstep(v, .78, 1);
    const blade = .010 * bump(flank, .52, .24) * Math.sin(Math.PI * v) ** 2;
    return vector(x, y, -.020 + depth * front + .014 * crest ** 1.35 + blade);
  }
  // The breast slopes out from the collar almost straight, to a peak just
  // over the belt, and turns back under it.
  const at = fold(u), along = (v - at) / (1 - at), lower = .30 + .70 * v / at, chest = 1 - along + .24 * along * (1 - along);
  const fillet = Math.max(0, .20 - Math.abs(lower - chest)), beak = Math.min(lower, chest) - fillet * fillet / .8;
  const sideDepth = .118 + .044 * Math.sin(Math.PI * Math.min(1, v * .9 + .05)) - .020 * v ** 3;
  const projection = .164 + .088 * beak - .040 * v;
  return vector(x, y, -.026 - sideDepth * front - (projection - sideDepth) * crest ** 1.15);
}

// How far forward the breastplate stands there.
export function breastAt(x: number, y: number) {
  let u = .5, v = .7;
  for (let i = 0; i < 12; i++) {
    const { x: across, y: up } = half(1, false, u, v);
    v = clamp(v + (y - up) / .41, .01, 1);
    u = clamp(u + (Math.abs(x) - across) / .30, 0, 1);
  }
  return half(1, false, u, v).z;
}

// Flares over the hips, dipping to a point between the thighs.
function hem(angle: number) {
  const sin = Math.sin(angle), cos = Math.cos(angle), crest = 1 - Math.abs(sin);
  return vector(.216 * Math.sign(sin) * Math.abs(sin) ** .92, .012 - (cos > 0 ? .052 : .010) * crest,
    -.012 - (cos > 0 ? .160 : .148) * cos - .020 * Math.max(0, cos) * crest);
}

// Each band slopes in to the one above it, rather than standing upright.
const collar = [
  [.384, .478, .166, .092, .156, .074, .018, .002],
  [.462, .502, .117, .092, .104, .081],
  [.494, gorgetLip.y, .098, gorgetLip.width, .086, gorgetLip.depth],
];

// ---- Shoulders
// Every sheet asks for the same few heights again and again, on both shoulders.
const rail = (points: readonly (readonly [number, number, number])[]) => {
  const curve = new T.CatmullRomCurve3(points.map(p => vector(...p))), known = new Map<number, T.Vector3>();
  return (v: number) => {
    let at = known.get(v);
    if (!at) known.set(v, at = curve.getPoint(v));
    return at;
  };
};
// From the foot of the front lobe, over the shoulder, to the foot of the rear
// one. The plate is a narrow band on top of the shoulder, clear of the neck,
// and spreads into broad round lobes over the upper chest and the back. Their
// edges stand a finger's breadth and more off the cuirass.
const inner = rail([
  [.174, .222, -.174], [.134, .228, -.198], [.098, .256, -.210], [.075, .304, -.213], [.074, .350, -.208], [.095, .392, -.184],
  [.136, .428, -.130], [.159, .444, -.055], [.137, .427, .022],
  [.097, .392, .076], [.076, .350, .105], [.075, .300, .119], [.098, .250, .123], [.136, .220, .117], [.174, .212, .104],
]);
const outer = rail([
  [.193, .224, -.167], [.211, .240, -.164], [.221, .268, -.163], [.229, .300, -.160], [.238, .328, -.150], [.247, .346, -.127],
  [.254, .358, -.092], [.256, .361, -.051], [.254, .358, -.010],
  [.247, .346, .029], [.238, .327, .056], [.229, .296, .069], [.221, .262, .077], [.211, .232, .086], [.193, .214, .096],
]);
const plate = { m: .69, rough: .40, continuous: true }, burnished = { m: .73, rough: .32, continuous: true };
const shadow = { m: .32, rough: .55, continuous: true }, dark = { m: 0, rough: .9 };
const brass = { m: .7, rough: .37 }, hide = { m: 0, rough: .65, continuous: true };

// The outer face of a plate, in the frame of the spine.
function shell(u: number, v: number, relief = 0) {
  const p = inner(clamp(v, 0, 1)).clone().lerp(outer(clamp(v, 0, 1)), u);
  // Full in the middle and turned down all around, like a shallow dish.
  const crown = Math.max(0, 1 - Math.abs(2 * u - 1) ** 2.5) * (1 - Math.abs(2 * v - 1) ** 9);
  const over = bump(v, .5, .20), turn = Math.PI * v, out = vector(.30 + .40 * over, Math.sin(turn), -Math.cos(turn)).normalize();
  return { p: p.addScaledVector(out, (.018 - .007 * over) * crown + relief), out };
}

export function pauldron(side: number): Splat[] {
  const s = new Surface();
  const place = (p: T.Vector3) => { p.x *= side; return p; };
  const face = (u: number, v: number, relief = 0) => place(shell(u, v, relief).p);
  s.sheet(face, 32, 64, 0x635f56, plate, .0009);
  // Two engraved lines sweep down from the outer lip to the inner edge.
  for (const [v0, v1] of [[.395, .290], [.350, .225]]) for (const rear of [false, true]) {
    const at = (u: number) => { const v = lerp(v1, v0, u) - .014 * Math.sin(Math.PI * u); return rear ? 1 - v : v; };
    const range = (u: number) => lerp(.06, .95, u), step = rear ? -1 : 1;
    s.sheet((u, t) => face(range(u), at(range(u)) + step * .0032 * t, .0010), 34, 2, 0x3a3731, shadow, .0007);
    s.sheet((u, t) => face(range(u), at(range(u)) + step * (.0032 + .0026 * t), .0010), 34, 2, 0x807b70, burnished, .0007);
  }
  // The edge, once around: up the inner side, and back down along the arm.
  const around = (t: number, relief = 0) => {
    const k = ((t % 1) + 1) % 1;
    return k < .48 ? shell(0, k / .48, relief) : k < .5 ? shell((k - .48) / .02, 1, relief)
      : k < .98 ? shell(1, 1 - (k - .5) / .48, relief) : shell(1 - (k - .98) / .02, 0, relief);
  };
  // A thick roll, filed like a rope, and behind it the plate's dark inside
  // turning away toward the body.
  const thick = .0046, tau = Math.PI * 2;
  s.sheet((u, v) => {
    const { p, out } = around(u), tangent = around(u + .002).p.sub(around(u - .002).p).normalize();
    const across = tangent.clone().cross(out).normalize(), up = across.clone().cross(tangent);
    return place(p.addScaledVector(up, thick * Math.sin(tau * v)).addScaledVector(across, thick * Math.cos(tau * v)));
  }, 440, 8, (u, v) => (u * 110 + v) % 1 < .26 ? 0x4a453c : 0x8a8172, burnished, .0009);
  s.sheet((u, v) => { const { p, out } = around(u); return place(p.addScaledVector(out, -.004 - (.013 - .012 * smoothstep(.17 - Math.abs(u - .24), 0, .05)) * v)); }, 110, 3, 0x0d0c0b, dark, .0012);
  s.sheet((u, v) => face(u, v, -.0085), 24, 48, 0x100f0e, dark, .0012);
  // Rivets follow the inner edge closely, and the arm's more sparsely.
  for (const v of [.045, .085, .13, .175, .22, .265, .31, .36, .64, .69, .735, .78, .825, .87, .915, .955]) s.stud(face(.10, v, .0022), .0043, 0x9c825b, brass);
  for (const v of [.05, .14, .25, .38, .62, .75, .86, .95]) s.stud(face(.90, v, .0022), .0040, 0x9c825b, brass);
  // A narrow leather comes over from the collar and is buckled on top.
  const collarEnd = vector(.101, .476, -.058);
  const strap = (u: number, v: number, lift = 0) => {
    const w = (v - .5) * .021 * (1 - .8 * smoothstep(u, .88, 1)), on = clamp((u - .28) / .72, 0, 1);
    const { p, out } = shell(.02 + .44 * on, .5 + w, .0065 + lift), off = 1 - smoothstep(u, 0, .28);
    const end = collarEnd.clone().add(vector(0, 0, w * 1.0)).addScaledVector(out, lift);
    return place(p.lerp(end, off).add(vector(0, .006 * Math.sin(Math.PI * off), 0)));
  };
  s.sheet(strap, 22, 4, 0x7a4526, hide, .0012);
  s.sheet((u, v) => strap(u, v, -.002), 18, 3, 0x2c180d, hide, .0012);
  for (const u of [.42, .58]) s.seam(lineAt(v => strap(u, 1.3 * v - .15, .002), 2), .0019, 0xa7895d, brass);
  for (const v of [-.15, 1.15]) s.seam(lineAt(u => strap(lerp(.42, .58, u), v, .002), 2), .0019, 0xa7895d, brass);
  s.stud(strap(.86, .5, .001), .0032, 0x9c825b, brass);
  return s.items;
}

// The renderer casts no shadow from one plate onto the next. Darken what lies
// behind the pauldrons once, as light from above and in front would leave it.
const canopy = (() => {
  let points: T.Vector3[] | undefined;
  return () => points ??= Array.from({ length: 24 * 72 }, (_, i) => shell((i % 24) / 23, Math.floor(i / 24) / 71).p);
})();
export function shadeUnderPauldrons(items: Splat[]): Splat[] {
  const p = new T.Vector3(), light = new T.Vector3(), color = new T.Color(), cover = canopy();
  return items.map(item => {
    p.fromArray(item.p);
    p.x = Math.abs(p.x);
    if (p.x < .03 || p.y < .06 || p.y > .42) return item;
    const back = p.z > -.02;
    light.set(.10, .62, back ? 1 : -1).normalize();
    let shade = 0;
    for (const q of cover) {
      const x = q.x - p.x, y = q.y - p.y, z = q.z - p.z, h = x * light.x + y * light.y + z * light.z;
      if (h < .003 || h > .16) continue;
      const aside = Math.sqrt(Math.max(0, x * x + y * y + z * z - h * h)), blur = .014 + .22 * h;
      if (aside < blur + .006) shade = Math.max(shade, 1 - smoothstep(aside, .006, blur + .006));
    }
    // The collar lies over the edges of the plates.
    shade *= 1 - smoothstep(p.y, .36, .42);
    if (shade < .02) return item;
    const dim = 1 - .86 * shade;
    return { ...item, c: color.set(item.c).multiplyScalar(dim).getHex(), ...(item.m && { m: item.m * dim }) };
  });
}

// The arm's swing away from hanging straight down, as an axis scaled by its
// angle, for the shader that moves the plate with it.
const reach = new T.Vector3();
export function swingPauldron(arm: T.Quaternion, out: T.Vector3) {
  reach.set(0, -1, 0).applyQuaternion(arm);
  const across = Math.hypot(reach.x, reach.z);
  return out.set(-reach.z, 0, reach.x).multiplyScalar(across < 1e-5 ? 0 : Math.min(2.3, Math.atan2(across, -reach.y)) / across);
}

// ---- Thighs
// Half the width and depth of the steel around the thigh, and its middle.
const girth = [
  [.02, .108, .152], [-.10, .120, .150], [-.24, .113, .134], [-.38, .096, .112], [-.467, .088, .104], [-.545, .081, .099],
];
const foot = -humanFit.thigh - .076;
function thighPlate(angle: number, y: number, relief: number) {
  let i = 0;
  while (i < girth.length - 2 && y < girth[i + 1][0]) i++;
  const a = girth[i], b = girth[i + 1], t = clamp((y - a[0]) / (b[0] - a[0]), 0, 1), e = t * t * (3 - 2 * t);
  const w = lerp(a[1], b[1], lerp(t, e, .4)) + relief, d = lerp(a[2], b[2], lerp(t, e, .4)) + relief;
  const front = trouserSurface(1, y, 0, 0), out = trouserSurface(1, y, Math.PI / 2, 0), rear = trouserSurface(1, y, Math.PI, 0), inside = trouserSurface(1, y, -Math.PI / 2, 0);
  const sn = Math.sin(angle), c = Math.cos(angle);
  return vector((out.x + inside.x) / 2 + w * sn, y, (front.z + rear.z) / 2 - d * c);
}
function thighLames(u: number, t: number, relief: number) {
  const waistAngle = skirtAngle(u), waist = hem(waistAngle);
  waist.x -= humanFit.hipHalfWidth;
  const open = smoothstep(t, 0, .26), low = clamp((t - .26) / .74, 0, 1);
  const angle = lerp(waistAngle, lerp(lerp(-.92, -1.20, low), 2.24, u), open);
  const corner = Math.abs(2 * u - 1), end = smoothstep(t, .86, 1);
  // The last plate is a cup over the knee with a full round foot.
  const y = lerp(waist.y, foot, t) + (.050 * corner ** 2.4 + .022 * corner ** 8) * end - .010 * Math.cos(angle) * open * (1 - end);
  const cup = .005 * Math.sin(Math.PI * clamp((t - .82) / .18, 0, 1)) * (1 - corner ** 3);
  const p = waist.clone().lerp(thighPlate(angle, y, cup), open);
  p.x += relief * Math.sin(angle);
  p.y = y;
  p.z -= relief * Math.cos(angle);
  return p;
}

export const cuirassierCut: ArmorCut = {
  half, fold, hem, collar, detail: 3, neck: .410, articulated: { waist: .915, overlap: .050 },
  // The caps move with the arms, so they are models of their own.
  shoulder() {},
  tasset: thighLames,
  lames: [0, .165, .235, .305, .375, .445, .515, .585, .655, .730, .820, 1],
  keepers: [.53, .80],
};

// ---- The hips
// The steel here never flexes. The skirt is one ring on the hips. The first
// lame of each thigh plate hinges on its hem, the next two fan out between
// that one and the leg, and everything below is fast to the thigh. A share is
// how much of the leg's motion a lame takes: in its turn, and in its place.
export const slidingLames = [
  { turn: .45, place: 0 }, { turn: .72, place: .62 }, { turn: .90, place: .90 },
] as const;

// Drop the cloth-like blend between two bones that the stock armor uses.
const rigid = (s: Surface): Splat[] => s.items.map(({ parentWeight, parentSlope, ...item }) => item);

// In the frame of the spine.
export function skirt(): Splat[] {
  const s = new Surface();
  fauld(s, cuirassierCut);
  // Dark cloth closes the waist when the body leans away from the skirt.
  const p0 = (a: number) => {
    const back = Math.cos(a) < 0, u = Math.asin(Math.min(1, Math.abs(Math.sin(a)))) / (Math.PI / 2);
    return half(Math.sin(a) < 0 ? -1 : 1, back, u, 0);
  };
  s.sheet((u, v) => {
    const p = p0(Math.PI * 2 * u), k = lerp(.90, .58, v);
    return vector(p.x * k, p.y + .085 * v, p.z * k);
  }, 44, 6, 0x15120f, { m: 0, rough: .94, continuous: true });
  return rigid(s);
}
// The rest are in the frame of the thigh.
export function slidingLame(side: number, index: number): Splat[] {
  const s = new Surface();
  tassetLames(s, side, cuirassierCut, index, index + 1);
  if (!index) tassetStraps(s, side, cuirassierCut);
  return rigid(s);
}
export function fixedLames(s: Surface, side: number) {
  const own = new Surface();
  tassetLames(own, side, cuirassierCut, slidingLames.length, cuirassierCut.lames.length - 1);
  tassetKeepers(own, side, cuirassierCut);
  s.items.push(...rigid(own));
}
// What each sliding lame turns about: the hem, then the middle of the leg.
export function lamePivot(side: number, index: number) {
  if (!index) { const p = thighLames(.45, 0, 0); p.x *= side; return p; }
  return vector(0, thighLames(.45, cuirassierCut.lames[index], 0).y, 0);
}

const lean = new T.Quaternion(), still = new T.Quaternion(), a = new T.Vector3(), b = new T.Vector3();
// The skirt gives a little as the body leans, and lets it twist freely.
export function seatSkirt(spine: T.Object3D, out: T.Object3D) {
  const q = spine.quaternion, n = Math.hypot(q.y, q.w) || 1;
  lean.set(0, -q.y / n, 0, q.w / n).premultiply(q);
  out.quaternion.slerpQuaternions(still, lean, .30);
  out.position.copy(spine.position);
}
// Everything here is in the frame of the hips.
export function seatLame(index: number, pivot: T.Vector3, skirt: T.Object3D, thigh: T.Object3D, out: T.Object3D) {
  // As the thigh comes up, the lames ride up with it and slide in under the
  // skirt. As it goes back, they are drawn out to bridge the hip.
  reach.set(0, -1, 0).applyQuaternion(thigh.quaternion);
  const raised = smoothstep(-reach.z, .08, .55);
  const turn = lerp(slidingLames[index].turn, 1, raised), place = lerp(slidingLames[index].place, 1, raised);
  out.quaternion.slerpQuaternions(skirt.quaternion, thigh.quaternion, turn);
  a.copy(thigh.position).add(pivot).sub(skirt.position).applyQuaternion(skirt.quaternion).add(skirt.position);
  b.copy(pivot).applyQuaternion(thigh.quaternion).add(thigh.position);
  out.position.copy(a.lerp(b, place)).sub(b.copy(pivot).applyQuaternion(out.quaternion));
}
