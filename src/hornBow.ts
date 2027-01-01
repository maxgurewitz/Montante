import * as T from "three";
import { Sculpt } from "./enemySurface";
import { sweptHorn } from "./hornSurface";
import type { Splat } from "./splats";

// The bow of an old hunter: two long horns, set root to root. After the bow of
// Pandarus in the Iliad, with what a composite bow is made of besides.
//
//   grip ──► ridged root ──► binding ──► smooth horn ──► gold ring ──► clear tip
//            (bow-limb)      over the    (bow-tip)       with the
//                            joint                       string
//
// Sinew runs down the side that is away from the archer.

const { sin, cos, abs, PI } = Math, smooth = T.MathUtils.smoothstep, mix = T.MathUtils.lerp;
const joint = [.77, .30] as const, nock = [.65, .07] as const;
// Both arcs end where the pose has the joint and the string (see staveTip). They
// keep close to where the stave always was, clear of the jackal's own head, and the
// binding hides how much the horn bends at the joint.
const inner = (t: number) => new T.Vector3(0, joint[0] * t, .06 * t + .24 * t * t);
const outer = (t: number) => new T.Vector3(0, nock[0] * t, .25 * t - .18 * t * t);
const width = { root: .064, joint: .039, nock: .017 };
const beyond = 1.11;
const thick = (far: boolean, t: number) => !far ? mix(width.root, width.joint, t)
  : t < 1 ? mix(width.joint, width.nock, t ** .9) : width.nock * Math.sqrt(Math.max(.002, 1 - ((t - 1) / (beyond - 1)) ** 2));

interface Arc { at: (t: number) => T.Vector3; from: number; to: number }
// The direction along it, and the one away from the archer.
function frame({ at }: Arc, t: number) {
  const along = at(t + .004).sub(at(t - .004)).normalize();
  return { along, out: new T.Vector3(0, along.z, -along.y) };
}
// A tube along part of an arc. `a` is 0 on the side away from the archer.
function sleeve(s: Sculpt, arc: Arc, around: number, rings: number, radius: (t: number, a: number) => number, color: (a: number, t: number) => T.Color, flat = .78) {
  const first = s.splats.length, place = (u: number) => mix(arc.from, arc.to, u);
  s.shell(around, rings, (a, u) => {
    const t = place(u), { out } = frame(arc, t), r = radius(t, a);
    return arc.at(t).addScaledVector(out, flat * r * cos(a)).add(new T.Vector3(r * sin(a), 0, 0)).toArray() as [number, number, number];
  }, (a, u) => color(a, place(u)));
  const surface = s.splats.slice(first);
  // So small a tube needs them thick, or their rims glint like scales.
  for (const splat of surface) splat.s[2] *= 2;
  return surface;
}
const tone = (...stops: [at: number, hex: number][]) => (t: number) => {
  const i = Math.max(1, stops.findIndex(([at]) => at >= t)), [a, from] = stops[i - 1], [b, to] = stops[i] ?? stops[i - 1];
  return new T.Color(from).lerp(new T.Color(to), smooth(t, a, Math.max(b, a + .001)));
};
const keratin = tone([0, 0x2a1f1b], [.34, 0x4b372a], [.66, 0x8a6a47], [.88, 0xc2a070], [1, 0xd9bf90]);

function horn(far: boolean) {
  const s = new Sculpt(new T.Vector3(1, 1, 1)), arc: Arc = { at: far ? outer : inner, from: 0, to: far ? beyond : 1 };
  // How far one is from the root of the whole horn to its tip.
  const whole = (t: number) => Math.min(1, far ? .5 + .5 * t / beyond : .5 * t);
  // Knuckles at the root, close and high, that die away halfway out.
  const knuckle = (t: number) => far ? 0 : (1 - smooth(t, .35, .95)) * (abs(sin(PI * 8 * t ** .92)) ** .7 - .55);
  const surface = sleeve(s, arc, 20, far ? 42 : 72,
    (t, a) => thick(far, t) * (1 + .15 * knuckle(t) + .008 * sin(5 * a + 4 * t)),
    (a, t) => keratin(whole(t)).multiplyScalar(1 + .55 * knuckle(t) + .06 * sin(5 * a + 9 * t)));
  for (const splat of surface) {
    const t = splat.p[1] / (far ? nock[0] : joint[0]);
    splat.rough = .26;
    splat.horn = sweptHorn("horn", new T.Quaternion().setFromUnitVectors(new T.Vector3(0, 1, 0), frame(arc, t).along), smooth(whole(t), .30, 1));
  }
  // A flat ribbon of sinew, laid on in many short threads that overlap.
  const ends = far ? .86 : 1, long = far ? nock[0] : joint[0], rows = far ? 26 : 32;
  for (let i = 0; i < rows; i++) for (let j = -4; j <= 4; j++) {
    const t = ends * Math.min(1, (i + .5 + .31 * ((5 * i + 3 * j) % 3 - 1)) / rows), { along, out } = frame(arc, t), r = thick(far, t) * (1 + .15 * knuckle(t));
    const side = .145 * j, normal = out.clone().multiplyScalar(Math.sqrt(1 - side * side)).add(new T.Vector3(side, 0, 0)).normalize();
    const at = arc.at(t).addScaledVector(out, .78 * r * Math.sqrt(1 - side * side)).add(new T.Vector3(side * r, 0, 0)).addScaledVector(normal, .0035);
    const q = new T.Quaternion().setFromRotationMatrix(new T.Matrix4().makeBasis(new T.Vector3().crossVectors(along, normal), along, normal));
    const pale = .5 + .5 * sin(12.7 * i + 7.3 * j);
    s.splats.push({ p: at.toArray(), q, s: [.11 * r, 1.25 * ends * long / rows, .0018], c: new T.Color(0x6f5a3e).lerp(new T.Color(0x9c8560), pale), rough: .74 });
  }
  const cord = (from: number, to: number, high: number, turns: number, hex: number) => sleeve(s, { ...arc, from, to }, 18, turns * 4, (t) => {
    const u = 2 * (t - from) / (to - from) - 1;
    return thick(far, Math.min(t, 1)) + high * (1 - u ** 4) * (.86 + .14 * abs(cos(PI * turns * (u + 1) / 2)));
  }, (a, t) => {
    const u = (t - from) / (to - from);
    return new T.Color(hex).multiplyScalar(.52 + .5 * abs(cos(PI * turns * u + .12 * a)) ** .6);
  });
  if (far) {
    cord(.50, .58, .006, 4, 0x8a7048);
    // The ring that holds the string.
    for (const splat of sleeve(s, { ...arc, from: .945, to: 1.01 }, 16, 7, t => width.nock + .008 - .004 * abs(cos(PI * 2 * (t - .945) / .065)), () => new T.Color(0xa87f35))) Object.assign(splat, { m: .72, rough: .36 });
  } else {
    cord(.17, .25, .007, 4, 0x8a7048);
    // A swelling of cord around the joint, round enough to hide that it bends.
    const middle = inner(1), { along } = frame({ ...arc, at: inner }, 1), straight = new T.Quaternion().setFromUnitVectors(new T.Vector3(0, 1, 0), along);
    const turns = 9, half = .088;
    s.shell(20, turns * 4, (a, u) => {
      const h = 2 * u - 1, r = (.052 * (1 - h ** 4) ** .5 + .004) * (.95 + .05 * abs(cos(PI * turns * u)));
      return new T.Vector3(r * sin(a), h * half, -.9 * r * cos(a)).applyQuaternion(straight).add(middle).toArray() as [number, number, number];
    }, (a, u) => new T.Color(0x86693f).multiplyScalar(.50 + .5 * abs(cos(PI * turns * u + .12 * a)) ** .6));
  }
  return s.splats;
}
// Worn leather, wound in a slant over both roots.
function grip() {
  const s = new Sculpt(new T.Vector3(1, 1, 1)), half = .155, turns = 5;
  const wound = (a: number, u: number) => (turns * u + a / (2 * PI)) % 1;
  sleeve(s, { at: t => new T.Vector3(0, t, .2 * abs(t) * smooth(abs(t), .02, .16)), from: -half, to: half }, 22, 48,
    (t, a) => .068 + .006 * abs(t) / half + .005 * sin(PI * wound(a, (t + half) / (2 * half))) ** .5,
    (a, t) => new T.Color(0x3a2419).lerp(new T.Color(0x6d4a30), sin(PI * wound(a, (t + half) / (2 * half)))));
  for (const splat of s.splats) splat.rough = .66;
  return s.splats;
}
export const hornBowPart = { bow: grip, "bow-limb": () => horn(false), "bow-tip": () => horn(true) } satisfies Record<string, () => Splat[]>;
