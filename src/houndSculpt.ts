import * as T from "three";
import { orbitalSculpt } from "./chimeraEyes";
import { splatGeometry, type Splat } from "./splats";

// The skin of the dachshund: one closed surface over its bones and muscles,
// from the nose to the tail, that bends over a skeleton. It stands on the
// ground at y = 0 and faces -Z. All in metres.

type V = readonly [number, number, number];
const { smoothstep, clamp, lerp } = T.MathUtils, { abs, hypot, max, min, exp, sin, cos, PI, sqrt } = Math;
const v = (x = 0, y = 0, z = 0) => new T.Vector3(x, y, z);

const middle = {
  chest: [undefined, [0, .25, 0]], pelvis: [undefined, [0, .25, 0]],
  neck: ["chest", [0, .275, -.225]], head: ["neck", [0, .400, -.312]], jaw: ["head", [0, .396, -.345]],
  tail: ["pelvis", [0, .278, .315]], tail2: ["tail", [0, .283, .415]], tail3: ["tail2", [0, .298, .515]],
} as const;
const paired = {
  ear: ["head", [.050, .462, -.322]], earTip: ["ear", [.070, .400, -.322]],
  upper: ["chest", [.070, .222, -.218]], fore: ["upper", [.078, .150, -.176]], paw: ["fore", [.074, .056, -.190]],
  thigh: ["pelvis", [.060, .228, .232]], shin: ["thigh", [.078, .150, .188]], hock: ["shin", [.077, .078, .274]], toes: ["hock", [.078, .020, .262]],
} as const;
export type PairedBone = keyof typeof paired;
export type BoneName = keyof typeof middle | `${PairedBone}${"L" | "R"}`;
// Every bone, after the one that it hangs from, with where it turns.
export const houndBones: readonly { name: BoneName; parent?: BoneName; at: V }[] = [
  ...Object.entries(middle).map(([name, [parent, at]]) => ({ name: name as BoneName, parent: parent as BoneName | undefined, at })),
  ...(["L", "R"] as const).flatMap(side => Object.entries(paired).map(([name, [parent, [x, y, z]]]) => ({
    name: name + side as BoneName, parent: (parent in paired ? parent + side : parent) as BoneName, at: [side === "L" ? -x : x, y, z] as const,
  }))),
];
export const boneIndex = Object.fromEntries(houndBones.map(({ name }, i) => [name, i])) as Record<BoneName, number>;
export const houndEye = { place: [.0375, .4425, -.3850], normal: [.60, .20, -.78], radius: .0158, lidHeight: 1.06, lidTilt: .13 };

// ---- Muscle
// A cone with round ends, from a to b. `flat` narrows it from side to side
// around its own middle, and `blend` is how softly it joins the rest.
interface Muscle { bone: number; a: V; b: V; ra: number; rb: number; flat: number; blend: number }
const body: Muscle[] = [], mandible: Muscle[] = [];
function muscle(bone: BoneName, a: V, ra: number, b: V, rb: number, blend = .022, flat = 1, into = body) {
  into.push({ bone: boneIndex[bone], a, b, ra, rb, flat, blend });
}
function pair(bone: PairedBone | "chest" | "pelvis" | "neck" | "head", a: V, ra: number, b: V, rb: number, blend = .018, flat = 1) {
  for (const side of [-1, 1]) {
    const name = (bone in paired ? bone + (side < 0 ? "L" : "R") : bone) as BoneName;
    muscle(name, [a[0] * side, a[1], a[2]], ra, [b[0] * side, b[1], b[2]], rb, blend, flat);
  }
}
// The barrel hangs deep between the front legs and tucks up behind the ribs.
muscle("chest", [0, .232, -.165], .096, [0, .236, -.030], .090, .03, .90);
muscle("chest", [0, .236, -.050], .089, [0, .250, .110], .070, .03, .94);
muscle("pelvis", [0, .252, .090], .068, [0, .254, .220], .070, .03);
muscle("pelvis", [0, .252, .230], .070, [0, .244, .282], .058, .03, .95);
muscle("chest", [0, .232, -.246], .040, [0, .170, -.130], .040, .035, .85);
muscle("chest", [0, .302, -.170], .026, [0, .300, -.010], .022, .03);
muscle("pelvis", [0, .300, .040], .018, [0, .298, .250], .024, .03);
// A long neck, with a throat that runs straight down into the breast.
muscle("neck", [0, .262, -.205], .074, [0, .372, -.296], .052, .035);
muscle("neck", [0, .236, -.244], .050, [0, .358, -.330], .034, .035);
muscle("neck", [0, .312, -.180], .034, [0, .428, -.282], .037, .035);
pair("neck", [.030, .245, -.262], .022, [.036, .385, -.310], .017, .024);
// Shoulder blade, upper arm, triceps and forearm.
pair("chest", [.040, .290, -.150], .024, [.070, .222, -.222], .035, .040);
pair("upper", [.072, .222, -.222], .036, [.078, .152, -.178], .028, .022);
pair("upper", [.070, .240, -.158], .028, [.078, .160, -.164], .020, .022);
pair("fore", [.078, .154, -.176], .0265, [.076, .095, -.184], .0225, .014);
pair("fore", [.076, .100, -.183], .0215, [.074, .056, -.189], .0180, .012);
pair("fore", [.078, .168, -.158], .0115, [.078, .150, -.162], .0130, .012);
pair("paw", [.074, .058, -.188], .0185, [.075, .026, -.206], .0215, .012);
// Croup, quadriceps, hamstring and calf, and the tendon to the heel.
pair("pelvis", [.040, .278, .215], .034, [.052, .240, .262], .040, .03);
pair("thigh", [.058, .232, .222], .056, [.074, .160, .196], .035, .028, .82);
pair("thigh", [.054, .228, .272], .044, [.072, .158, .232], .024, .026, .85);
pair("shin", [.077, .153, .190], .0285, [.077, .115, .230], .0225, .016);
pair("shin", [.077, .118, .228], .0200, [.077, .080, .270], .0140, .013);
pair("shin", [.076, .140, .236], .0120, [.077, .088, .284], .0070, .016);
pair("hock", [.077, .084, .280], .0130, [.077, .068, .274], .0150, .010);
pair("hock", [.077, .070, .273], .0145, [.078, .026, .262], .0175, .011);
// Four knuckled toes to a foot. The two in the middle reach further.
for (const [bone, x, z] of [["paw", .0755, -.206], ["toes", .078, .256]] as const) for (const k of [-1.5, -.5, .5, 1.5]) {
  const outer = abs(k) > 1, tip = z - (outer ? .030 : .040);
  pair(bone, [x + k * .0095, .0245, z + .006], .0110, [x + k * .0122, .0215, lerp(z, tip, .55)], .0112, .0045);
  pair(bone, [x + k * .0122, .0205, lerp(z, tip, .55)], .0108, [x + k * .0128, .0105, tip], .0088, .0045);
}
// The tail
muscle("tail", [0, .276, .300], .026, [0, .282, .415], .0165, .022);
muscle("tail2", [0, .282, .415], .0165, [0, .298, .515], .0110, .01);
muscle("tail3", [0, .298, .515], .0110, [0, .326, .610], .0040, .01);
// The skull is domed, with full cheeks and soft brows. The long muzzle leaves it
// with hardly a stop, and the lips hang a little over the jaw.
muscle("head", [0, .436, -.318], .0535, [0, .434, -.348], .0490, .02);
muscle("head", [0, .446, -.292], .034, [0, .420, -.296], .040, .025);
muscle("head", [0, .430, -.365], .0400, [0, .407, -.462], .0245, .022);
muscle("head", [0, .446, -.368], .0200, [0, .4185, -.486], .0115, .018);
pair("head", [.033, .412, -.338], .0270, [.027, .404, -.388], .0215, .02);
pair("head", [.022, .462, -.372], .0140, [.040, .4600, -.362], .0110, .014);
pair("head", [.022, .4260, -.402], .0150, [.013, .4060, -.470], .0140, .016);
pair("head", [.0175, .3985, -.390], .0180, [.0125, .3905, -.476], .0145, .012);
muscle("head", [0, .400, -.484], .0165, [0, .398, -.490], .0140, .012);
muscle("head", [-.0060, .4110, -.4960], .0118, [.0060, .4110, -.4960], .0118, .004);
muscle("jaw", [0, .3930, -.338], .0230, [0, .3830, -.400], .0165, .012, 1.12, mandible);
muscle("jaw", [0, .3830, -.400], .0165, [0, .3805, -.470], .0110, .012, 1.12, mandible);

function reach({ a, b, ra, rb, flat }: Muscle, x: number, y: number, z: number) {
  const cx = (a[0] + b[0]) / 2, px = cx + (x - cx) / flat;
  const dx = b[0] - a[0], dy = b[1] - a[1], dz = b[2] - a[2], ex = px - a[0], ey = y - a[1], ez = z - a[2];
  const l2 = dx * dx + dy * dy + dz * dz || 1e-9, dr = ra - rb, along = ex * dx + ey * dy + ez * dz;
  // The nearest point on a cone lies a little toward its thick end.
  const off = sqrt(max(0, (ex * ex + ey * ey + ez * ez) - along * along / l2)), t = clamp(along / l2 - off * dr / sqrt(max(1e-9, l2 - dr * dr) * l2), 0, 1);
  return (hypot(ex - t * dx, ey - t * dy, ez - t * dz) - ra - t * (rb - ra)) * min(1, flat);
}
const nostrils = [-1, 1].map(s => [s * .0088, .4105, -.5078] as const);
type Field = (x: number, y: number, z: number) => number;
// While one block of the surface is worked out, only the muscles by it count.
let nearby: Muscle[] | undefined;
const field = (muscles: Muscle[], detail: (d: number, x: number, y: number, z: number) => number = d => d): Field => (x, y, z) => {
  let d = 1;
  for (const m of nearby ?? muscles) {
    const e = reach(m, x, y, z), k = m.blend, h = max(k - abs(d - e), 0) / k;
    d = min(d, e) - h * h * k * .25;
  }
  return detail(d, x, y, z);
};
const bell = (d: number, w: number) => exp(-((d / w) ** 2));
const hide = field(body, (d, x, y, z) => {
  if (d > .03) return d;
  const side = abs(x);
  // Ribs under a thin coat, the hollow of the flank and the groove of the back.
  if (side > .03 && z > -.13 && z < .12) d += .0011 * cos((z + .32 * (y - .24)) * 235) * bell(y - .235, .05) * smoothstep(z, -.13, -.06) * (1 - smoothstep(z, .06, .12));
  d += .006 * bell(z - .150, .045) * bell(y - .225, .038) * smoothstep(side, .03, .06);
  d += .0035 * bell(x, .010) * smoothstep(y, .28, .31) * smoothstep(z, -.10, .0);
  // Folds of loose skin behind the elbow and across the breast.
  d += .0016 * sin(330 * (z + .5 * y) + 9 * sin(40 * y)) * bell(z + .118, .022) * bell(y - .175, .04) * smoothstep(side, .035, .055);
  if (z < -.36) {
    // The furrow of the brow, the hollow under each eye, and the split lip.
    d += .0030 * bell(x, .0075) * bell(z + .372, .030) * smoothstep(y, .44, .46);
    d += .0034 * bell(side - .029, .011) * bell(y - .4235, .008) * bell(z + .412, .024);
    d += .0025 * bell(x, .0022) * smoothstep(-z, .485, .497) * (1 - smoothstep(y, .404, .409));
    for (const n of nostrils) d = max(d, .0041 - hypot((x - n[0]) / 1.05, (y - n[1]) / .85, (z - n[2]) / 1.5));
  }
  return d;
});
const lowerJaw = field(mandible);

// ---- Skin
const grain = (x: number, y: number, z: number) => sin(x * 397 + 3 * sin(y * 213)) * sin(z * 353 + y * 171) * .6 + .4 * sin(z * 811 + x * 643 + y * 577);
const inkier = new T.Color(0x171519), warmer = new T.Color(0x261d1a), snowy = new T.Color(0xb9b3a8), cream = new T.Color(0x92887c);
// A thin strip from the throat down the breast, and four white paws.
function whiteness(x: number, y: number, z: number) {
  const n = grain(x, y, z), sock = 1 - smoothstep(y + .006 * n + .008 * sin(9 * x + 21 * z), .043, .053);
  if (sock > 0 && y < .07) return sock;
  if (z > -.10 || y > .335 || y < .13) return 0;
  const wide = .0125 * smoothstep(.335 - y, 0, .05) * (.55 + .45 * smoothstep(y, .13, .17)) + .0022 * sin(61 * y) + .0028 * n;
  return 1 - smoothstep(abs(x + .0025 * sin(33 * y)), wide - .002, wide + .002);
}
function dye(x: number, y: number, z: number, random: number) {
  // Where the coat is thin, under the neck and behind the legs, it is warmer.
  const thin = clamp(.18 + .4 * bell(y - .19, .05) * smoothstep(-z, .10, .24) + .3 * (random - .5), 0, 1);
  return inkier.clone().lerp(warmer, thin).lerp(snowy.clone().lerp(cream, .55 * random), whiteness(x, y, z));
}

export function sculptHound() {
  const splats: Splat[] = [], bones: number[] = [], weights: number[] = [];
  let seed = 9173;
  const rand = () => (seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0) / 4294967296;
  const basis = new T.Matrix4(), n = v(), flow = v(), u = v();
  const turned = () => new T.Quaternion().setFromRotationMatrix(basis.makeBasis(u, flow, n));
  const add = (sample: Splat, held: [bone: number, weight: number][]) => {
    // Skin that lies between two limbs is pulled about the most.
    const best = held.filter(([, w]) => w > .004).sort((a, b) => b[1] - a[1]).slice(0, 4), sum = best.reduce((s, [, w]) => s + w, 0);
    for (let i = 0; i < 4; i++) { bones.push(best[i]?.[0] ?? 0); weights.push(best[i] ? best[i][1] / sum : 0); }
    const pull = best.length > 1 && !sample.skin && !sample.fiber && sample.p[1] > .06 && sample.p[2] > -.30 ? 1 + 2.6 * (best[0][1] / sum) * (best[1][1] / sum) : 1;
    splats.push(pull > 1 ? { ...sample, s: [sample.s[0] * pull, sample.s[1] * pull, sample.s[2]] } : sample);
  };
  // How far each bone carries a point of the skin: as far as its own muscles
  // are near.
  const hold = (muscles: Muscle[], x: number, y: number, z: number) => {
    const near = new Map<number, number>();
    let nearest = 1;
    for (const m of muscles) {
      const d = reach(m, x, y, z);
      nearest = min(nearest, d);
      if (d < (near.get(m.bone) ?? 1)) near.set(m.bone, d);
    }
    const width = y < .06 || z < -.33 ? .012 : .030, out: [number, number][] = [];
    for (const [bone, d] of near) {
      const w = max(0, 1 - (d - nearest) / width) ** 2;
      // The back bends over its whole length.
      if (bone === boneIndex.chest || bone === boneIndex.pelvis) {
        const back = smoothstep(z, -.09, .13);
        out.push([boneIndex.chest, w * (1 - back)], [boneIndex.pelvis, w * back]);
      } else out.push([bone, w]);
    }
    const total = new Map<number, number>();
    for (const [bone, w] of out) total.set(bone, max(w, total.get(bone) ?? 0));
    return [...total];
  };
  // Which way the hair lies.
  const comb = (x: number, y: number, z: number) => {
    const leg = smoothstep(.19 - y, 0, .05), throat = smoothstep(-z, .19, .25) * (1 - smoothstep(y, .37, .41));
    flow.set(.25 * x / .08, -.28, 1);
    flow.lerp(u.set(x * 3, -1, .12), max(leg, .85 * throat));
    if (y > .37 && z < -.30) flow.set(2.2 * x, (y - .425) * 3 - .12 * smoothstep(-z, .30, .38), 1);
    flow.addScaledVector(n, -flow.dot(n));
    if (flow.lengthSq() < 1e-4) flow.set(1, 0, 0).addScaledVector(n, -n.x);
    flow.normalize();
    u.crossVectors(flow, n).normalize();
  };

  const p = v();
  function skin(at: Field, muscles: Muscle[], low: V, high: V, h: number, within: (x: number, y: number, z: number) => boolean) {
    const slope = (q: T.Vector3) => {
      const e = .0011;
      return n.set(at(q.x + e, q.y, q.z) - at(q.x - e, q.y, q.z), at(q.x, q.y + e, q.z) - at(q.x, q.y - e, q.z), at(q.x, q.y, q.z + e) - at(q.x, q.y, q.z - e)).divideScalar(2 * e);
    };
    const block = 5, cells = low.map((l, i) => Math.ceil((high[i] - l) / h));
    for (let bi = 0; bi < cells[0]; bi += block) for (let bj = 0; bj < cells[1]; bj += block) for (let bk = 0; bk < cells[2]; bk += block) {
      const half = block * h / 2;
      const mx = low[0] + bi * h + half, my = low[1] + bj * h + half, mz = low[2] + bk * h + half;
      nearby = undefined;
      if (abs(at(mx, my, mz)) > half * 1.75 + .010) continue;
      nearby = muscles.filter(m => reach(m, mx, my, mz) < half * 1.75 + .060);
      for (let i = bi; i < bi + block; i++) for (let j = bj; j < bj + block; j++) for (let k = bk; k < bk + block; k++) {
        const cx = low[0] + (i + .5) * h, cy = low[1] + (j + .5) * h, cz = low[2] + (k + .5) * h;
        const d = at(cx, cy, cz);
        if (abs(d) > h * 1.05) continue;
        p.set(cx, cy, cz);
        for (let step = 0; step < 3; step++) {
          const s = slope(p), l = max(.25, s.lengthSq());
          p.addScaledVector(s, -at(p.x, p.y, p.z) / l);
        }
        // The cell that it came out in is the one that keeps it.
        if (max(abs(p.x - cx), abs(p.y - cy), abs(p.z - cz)) > h * .56 || !within(p.x, p.y, p.z)) continue;
        slope(p).normalize();
        comb(p.x, p.y, p.z);
        cover(p.x, p.y, p.z, h, hold(nearby, p.x, p.y, p.z), muscles === mandible);
      }
    }
    nearby = undefined;
  }
  function cover(x: number, y: number, z: number, h: number, held: [number, number][], jaw: boolean) {
    // Little sky reaches the clefts between toes, lips and folds.
    const open = (far: number) => clamp(hide(x + n.x * far, y + n.y * far, z + n.z * far) / far, 0, 1);
    const light = jaw ? .8 : (.25 + .75 * open(.005)) * (.45 + .55 * open(.022));
    const nose = !jaw && z < -.4905 && y > .4015, r = rand();
    const lining = jaw ? n.y > .45 && z < -.36 : z < -.37 && z > -.468 && n.y < -.75 && abs(x) < .009;
    const c = nose ? new T.Color(nostrils.some(o => hypot(x - o[0], y - o[1], z - o[2]) < .0052) ? 0x010101 : 0x0d0b0c)
      : lining ? new T.Color(0x3a181b) : dye(x, y, z, r);
    c.multiplyScalar(light);
    add({ p: [x, y, z], q: turned(), s: [h * .93, h * .98, h * .14], c, rough: nose ? .15 : lining ? .3 : .9 }, held);
    if (nose || lining || y < .030) return;
    // The coat itself: short hairs, closer and finer toward the nose and feet.
    const face = z < -.33 && y > .36, foot = y < .06, tail = z > .34;
    const length = face ? lerp(.0038, .0075, smoothstep(z, -.48, -.33)) : foot ? .005 : tail ? .0125 : .0105;
    // Longer behind the thighs, along the breastbone and under the tail.
    const feather = max(bell(z - .30, .03) * bell(y - .19, .05), .7 * bell(x, .02) * bell(y - .145, .02), tail && n.y < 0 ? .55 : 0);
    for (let i = 0; i < (face ? 1 : 2); i++) {
      if (rand() > .80) continue;
      const long = length * (.65 + .7 * rand()) * (1 + .55 * feather), rootAt = v(x, y, z).addScaledVector(u, (rand() - .5) * h).addScaledVector(flow, (rand() - .5) * h);
      const lie = flow.clone().addScaledVector(u, (rand() - .5) * .30).addScaledVector(n, .02 + .07 * rand() + .12 * feather).normalize();
      const across = lie.clone().cross(n).normalize(), facing = across.clone().cross(lie);
      const root = rootAt.toArray(), tone = dye(...root, rand()).multiplyScalar(light);
      add({ p: rootAt.addScaledVector(lie, long * .5).addScaledVector(n, h * .08).toArray(), s: [.0010 + .0007 * rand(), long * .5, .0010],
        q: new T.Quaternion().setFromRotationMatrix(new T.Matrix4().makeBasis(across, lie, facing)), c: tone, fiber: true }, held);
    }
  }
  const face = (_x: number, y: number, z: number) => z < -.30 && y > .345, foot = (_x: number, y: number) => y < .056;
  skin(hide, body, [-.12, 0, -.36], [.12, .40, .64], .0082, (x, y, z) => !face(x, y, z) && !foot(x, y));
  skin(hide, body, [-.075, .345, -.52], [.075, .50, -.30], .0046, face);
  for (const z of [-.26, .205]) for (const x of [-.115, .04]) skin(hide, body, [x, 0, z], [x + .075, .056, z + .095], .0048, foot);
  skin(lowerJaw, mandible, [-.04, .35, -.49], [.04, .425, -.30], .0050, (_x, _y, z) => z < -.335);

  const headed: [number, number][] = [[boneIndex.head, 1]], jawed: [number, number][] = [[boneIndex.jaw, 1]];
  for (const sample of orbitalSculpt(houndEye, splats.filter(s => s.p[2] < -.33 && !s.fiber))) add({ ...sample, c: sample.skin === "eye" ? 0x2a1a12 : 0x0b090a }, headed);

  // ---- Ears: a leather flap that folds over at the root and hangs, broad and
  // round, past the jaw.
  for (const side of [-1, 1]) {
    const bone = boneIndex[side < 0 ? "earL" : "earR"], tip = boneIndex[side < 0 ? "earTipL" : "earTipR"];
    const leather = (a: number, t: number, face: number) => {
      const drop = .152 * (t - .11 * sin(PI * min(1, t * 3.2)) * (1 - t)), s = 2 * a - 1;
      const wide = (.017 + .0300 * smoothstep(t, .02, .60)) * sqrt(max(.0001, 1 - max(0, (t - .66) / .345) ** 2.3));
      const curl = .010 * s * s * (1 - .4 * t) + .0045 * sin(5.2 * s + 4 * t) * smoothstep(t, .15, .7);
      const out = .0350 + .0405 * smoothstep(t, 0, .27) - .004 * t - curl + face * .0019;
      return v(side * out, .4580 + .0050 * sin(PI * min(1, t * 3.4)) - drop - .008 * s * (1 - t), -.3230 + s * wide + .007 * t);
    };
    const cols = 19, rows = 32;
    for (const layer of [1, -1]) for (let j = 0; j < rows; j++) for (let i = 0; i < cols; i++) {
      const a = (i + .5) / cols, t = (j + .5) / rows, q = leather(a, t, layer);
      const across = leather(a + .5 / cols, t, layer).sub(leather(a - .5 / cols, t, layer)), down = leather(a, min(1, t + .5 / rows), layer).sub(leather(a, t - .5 / rows, layer));
      const w = across.length(), l = down.length();
      n.crossVectors(across, down).normalize();
      if (n.x * side * layer < 0) n.negate();
      flow.copy(down).normalize(); u.crossVectors(flow, n).normalize();
      const low = smoothstep(t, .22, .62), held: [number, number][] = [[bone, 1 - low], [tip, low]], tone = dye(q.x, q.y, q.z, rand());
      if (layer < 0) tone.lerp(new T.Color(0x3a2725), .45);
      add({ p: q.toArray(), q: turned(), s: [max(.0022, w * .78), l * .82, .0007], c: tone, rough: .9 }, held);
      if (layer < 0) continue;
      for (let k = 0; k < 2; k++) {
        const long = .010 * (.6 + .8 * rand()), lie = flow.clone().addScaledVector(u, (rand() - .5) * .34).addScaledVector(n, .05 + .09 * rand()).normalize();
        const over = lie.clone().cross(n).normalize(), root = q.clone().addScaledVector(u, (rand() - .5) * w).addScaledVector(lie, long * .5);
        add({ p: root.toArray(), s: [.0011 + .0007 * rand(), long * .5, .001], c: dye(q.x, q.y, q.z, rand()), fiber: true,
          q: new T.Quaternion().setFromRotationMatrix(new T.Matrix4().makeBasis(over, lie, over.clone().cross(lie))) }, held);
      }
    }
    // Teeth
    for (const [x, y, z, long, w, held] of [[.0125, .3865, -.4700, .0105, .0026, headed], [.0095, .3905, -.4735, .0085, .0022, jawed]] as const)
      add({ p: [side * x, y, z], s: [w, long * .5, w], c: 0xd9ceb4, rough: .3 }, held);
    // Claws
    for (const [name, x, z] of [["paw", .0755, -.206], ["toes", .078, .256]] as const) for (const k of [-1.5, -.5, .5, 1.5]) {
      const end = z - (abs(k) > 1 ? .030 : .040) - .0095;
      add({ p: [side * (x + k * .0131), .0070, end], s: [.0021, .0024, .0055], c: 0x211b1a, rough: .3, q: new T.Quaternion().setFromAxisAngle(v(1, 0, 0), -.45) }, [[boneIndex[name + (side < 0 ? "L" : "R") as BoneName], 1]]);
    }
  }
  // The tongue lies along the floor of the mouth.
  for (let i = 0; i < 9; i++) {
    const t = i / 8;
    add({ p: [0, .3955 - .003 * t, -.375 - .090 * t], s: [.0115 * (1 - .25 * t * t), .0036, .0100], c: 0x9b4a4f, rough: .3 }, jawed);
  }
  // Black skin first and hair after it, so that the hair lies on top.
  const order = splats.map((_, i) => i).sort((a, b) => Number(!!splats[a].fiber) - Number(!!splats[b].fiber) || a - b);
  const geometry = splatGeometry(order.map(i => splats[i]));
  const sorted = (list: number[]) => new T.InstancedBufferAttribute(Float32Array.from(order.flatMap(i => list.slice(4 * i, 4 * i + 4))), 4);
  geometry.setAttribute("boneIds", sorted(bones));
  geometry.setAttribute("boneWeights", sorted(weights));
  geometry.boundingSphere!.radius += .25;
  return geometry;
}
