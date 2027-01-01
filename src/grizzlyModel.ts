import { CatmullRomCurve3, Color, Matrix4, Quaternion, Vector3 } from "three";
import { orbitalSculpt } from "./chimeraEyes";
import { sculptSamples, type SculptLayout } from "./creatureSculpt";
import { keepLionCheek, sculptLionMouth } from "./lionMouth";
import { splatGeometry, type Splat } from "./splats";
import { baked } from "./baked";
import study from "./grizzly-study.json";

// The Hungry Bear, carved piece by piece.
//
// The body is made of solids, blended from muscles and bones around each joint.
// Their surface is covered in thin splats that show photographed hides, and
// hair is combed over them. The bear looks along -Z. One unit is 1.8 m in the
// game. tools/bake_grizzly.py makes the plate.
//
// The animal is a starved grizzly. The person inside it shows in the face: wet
// eyes with whites, a brow drawn up in grief, and bare skin worn by tears.
const v = (x = 0, y = 0, z = 0) => new Vector3(x, y, z);
type Solid = (p: Vector3) => number;
const { hypot, min, max, abs, sin, cos } = Math;
const clamp = (n: number, lo = 0, hi = 1) => min(hi, max(lo, n));
const smooth = (n: number, lo: number, hi: number) => { const t = clamp((n - lo) / (hi - lo)); return t * t * (3 - 2 * t); };

const ball = (cx: number, cy: number, cz: number, rx: number, ry = rx, rz = rx): Solid => p => {
  const x = p.x - cx, y = p.y - cy, z = p.z - cz, k = hypot(x / rx, y / ry, z / rz), g = hypot(x / (rx * rx), y / (ry * ry), z / (rz * rz));
  return g < 1e-9 ? -min(rx, ry, rz) : k * (k - 1) / g;
};
const rod = (a: Vector3, b: Vector3, ra: number, rb = ra): Solid => {
  const along = b.clone().sub(a), length = along.lengthSq();
  return p => {
    const t = clamp(((p.x - a.x) * along.x + (p.y - a.y) * along.y + (p.z - a.z) * along.z) / length);
    return hypot(p.x - a.x - along.x * t, p.y - a.y - along.y * t, p.z - a.z - along.z * t) - ra - (rb - ra) * t;
  };
};
const blend = (k: number, ...solids: Solid[]): Solid => p => {
  let d = Infinity;
  for (const solid of solids) {
    const e = solid(p), h = max(k - abs(d - e), 0) / k;
    d = min(d, e) - (d === Infinity ? 0 : h * h * k * .25);
  }
  return d;
};
const both = (solid: (side: number) => Solid): Solid => { const l = solid(-1), r = solid(1); return p => min(l(p), r(p)); };

// ---- What lies on the surface
// Which photographed hide covers it. The shader tells them apart by how rough
// a splat is, and `shade` darkens it from .5.
const hides = { coat: .95, short: .85, paw: .75, ribs: .65, scab: .55, pad: .4 } as const;
interface Paint {
  hide: keyof typeof hides; shade?: number;
  // How long the hairs are here, how many, which way they are combed and what
  // share of them has a silver tip.
  hair?: number; thick?: number; flow?: Vector3; silver?: number;
}
type Painter = (p: Vector3, n: Vector3) => Paint;
const hex = (n: number) => new Color(n);
const claw = hex(0x2b211b), clawTip = hex(0xa8957a);
const locks = [0x2c1e16, 0x3a281c, 0x493324, 0x5a402c].map(hex), pale = [0x6a543e, 0x87705a, 0x776049].map(hex);

class Carving {
  readonly splats: Splat[] = [];
  private seed = 90217;
  private rand() { return (this.seed = (Math.imul(this.seed, 1664525) + 1013904223) >>> 0) / 4294967296; }
  private readonly basis = new Matrix4();
  private turn(u: Vector3, w: Vector3, n: Vector3) { return new Quaternion().setFromRotationMatrix(this.basis.makeBasis(u, w, n)); }

  // Cover a solid inside a box with one splat for each cell it passes through.
  cover(solid: Solid, from: Vector3, to: Vector3, step: number, paint: Painter) {
    const seen = new Set<number>(), e = step * .3, n = v(), p = v(), wide = Math.ceil((to.x - from.x) / step) + 3, high = Math.ceil((to.y - from.y) / step) + 3;
    const probe = v(), slope = (at: Vector3) => {
      const d = (x: number, y: number, z: number) => solid(probe.set(at.x + x, at.y + y, at.z + z));
      n.set(d(e, 0, 0) - d(-e, 0, 0), d(0, e, 0) - d(0, -e, 0), d(0, 0, e) - d(0, 0, -e));
      return n.length() / (2 * e);
    };
    for (let z = from.z; z <= to.z; z += step) for (let y = from.y; y <= to.y; y += step) for (let x = from.x; x <= to.x; x += step) {
      p.set(x, y, z);
      let d = solid(p);
      if (abs(d) > step * .95) continue;
      for (let i = 0; i < 3; i++) {
        const steep = slope(p);
        if (steep < 1e-6) break;
        p.addScaledVector(n.normalize(), -d / steep);
        d = solid(p);
      }
      if (abs(d) > step * .2) continue;
      const cell = Math.round((p.x - from.x) / step) + 1 + wide * (Math.round((p.y - from.y) / step) + 1 + high * (Math.round((p.z - from.z) / step) + 1));
      if (seen.has(cell)) continue;
      seen.add(cell);
      slope(p);
      this.lay(p, n.normalize(), step, paint(p, n));
    }
  }
  private lay(p: Vector3, n: Vector3, step: number, { hide, shade = 0, hair = 0, thick = 1, flow, silver = .2 }: Paint) {
    const w = flow?.clone() ?? v(0, -1, 0);
    w.addScaledVector(n, -w.dot(n));
    if (w.lengthSq() < 1e-4) w.set(1, 0, 0).addScaledVector(n, -n.x);
    w.normalize();
    const u = w.clone().cross(n), tone = clamp(.5 * (1 - shade) * (.95 + .10 * this.rand()), .05, .8);
    this.splats.push({ p: p.toArray(), s: [step * .92, step * .96, step * .16], q: this.turn(u, w, n), c: new Color(tone, tone, tone), rough: hides[hide] });
    if (hair) this.tuft(p, n, hair, w, silver, thick * .30, step);
  }
  // Hair grows in tufts of three.
  tuft(p: Vector3, n: Vector3, hair: number, flow: Vector3, silver: number, chance: number, step = .025) {
    if (this.rand() > chance) return;
    const w = flow.clone().addScaledVector(n, -flow.dot(n)).normalize(), u = w.clone().cross(n);
    const root = p.clone().addScaledVector(u, (this.rand() - .5) * step).addScaledVector(w, (this.rand() - .5) * step).addScaledVector(n, -.008);
    const lift = .05 + .15 * this.rand(), sweep = hair * (.7 + .6 * this.rand()), kind = Math.floor(this.rand() * 3), tipped = this.rand() < silver;
    for (let i = -1; i < 2; i++) {
      const long = sweep * (.8 + .4 * this.rand()), color = (tipped && i ? pale : locks)[min(2, kind + (this.rand() < .4 ? 1 : 0))];
      this.strand(root, n, w, u, long, lift, i * (.05 + .13 * this.rand()), (.005 + .024 * hair) * (i ? .8 : 1), .0022, color);
    }
  }
  private strand(root: Vector3, n: Vector3, w: Vector3, u: Vector3, length: number, lift: number, splay: number, width: number, thickness: number, c: Color) {
    const axis = w.clone().addScaledVector(n, lift).addScaledVector(u, splay).normalize(), across = axis.clone().cross(n).normalize();
    this.splats.push({ p: root.clone().addScaledVector(axis, length * .5).toArray(), s: [width, length * .5, thickness], q: this.turn(across, axis, across.clone().cross(axis)),
      c, fiber: true });
  }
  // A tapered curve of overlapping rings, for claws.
  horn(points: Vector3[], radius: number, steps = 15) {
    const curve = new CatmullRomCurve3(points), length = curve.getLength() / steps;
    for (let i = 0; i < steps; i++) {
      const t = (i + .5) / steps, r = radius * (1 - t) ** .62;
      this.splats.push({ p: curve.getPoint(t).toArray(), s: [r * .82, max(r * .9, length), r], q: new Quaternion().setFromUnitVectors(v(0, 1, 0), curve.getTangent(t)),
        c: claw.clone().lerp(clawTip, t * t), rough: .2 });
    }
  }
  get geometry() { return splatGeometry(this.splats); }
}

// ---- The trunk
// Mange has bared both flanks, and the ribs stand out under the skin. Below
// them hangs the belly, still in its fur.
const bareFlank = (x: number, y: number, z: number, from: number, to: number) => {
  const ragged = .035 * sin(z * 31) + .03 * sin(y * 37 + z * 11);
  return smooth(z + ragged, from, from + .10) * (1 - smooth(z + ragged, to - .10, to)) * (1 - smooth(y + ragged, .13, .23)) * smooth(abs(x), .09, .17) * smooth(y + ragged, -.30, -.18);
};
function flank(p: Vector3, bare: number, furred: Paint): Paint {
  if (bare < .4) return furred;
  // The edge of the coat is thin and scabbed.
  return bare < .72 ? { hide: "scab", shade: .12, hair: .07, thick: .5, flow: furred.flow, silver: .05 } : { hide: "ribs", shade: -.05 + .18 * smooth(-p.y, .05, .3) };
}
// Skin hangs in the hollows between one rib and the next.
const ribs = (solid: Solid, zone: (p: Vector3) => number, z0: number): Solid => p => {
  const bare = zone(p);
  return solid(p) + (bare > 0 ? bare * (.016 - .015 * cos((p.z + z0 + .30 * p.y) * 50)) : 0);
};
const under = (n: Vector3) => .34 * smooth(-n.y, .1, .9) - .06 * n.y;
function pelvis() {
  const zone = (p: Vector3) => bareFlank(p.x, p.y - .05, p.z, -.95, -.14);
  const solid = ribs(blend(.13, ball(0, -.02, .10, .29, .34, .36), rod(v(0, .04, 0), v(0, .05, -.50), .255, .24), ball(0, .24, .02, .10, .09, .30),
    ball(0, -.21, -.10, .27, .30, .38),
    both(s => blend(.08, ball(s * .19, -.03, .11, .185, .31, .30), ball(s * .20, .13, -.03, .09, .10, .14)))), zone, -.47);
  const carving = new Carving();
  carving.cover(solid, v(-.5, -.66, -.72), v(.5, .5, .55), .027, (p, n) => flank(p, zone(p),
    { hide: "coat", shade: under(n), hair: .15 + .06 * smooth(p.z, .1, .4), flow: v(0, -.55, 1), silver: .12 + .30 * smooth(n.y, .2, .9), thick: .9 }));
  carving.cover(rod(v(0, .12, .42), v(0, .0, .53), .06, .035), v(-.15, -.15, .30), v(.15, .25, .65), .026, () => ({ hide: "coat", shade: .2, hair: .13, flow: v(0, -1, .3) }));
  return carving;
}
function chest() {
  const zone = (p: Vector3) => bareFlank(p.x, p.y, p.z, -.16, .60);
  // The hump is the muscle that swings the forelegs. The shoulder blades slide
  // under the coat beside it, and the breast hangs between them.
  const solid = ribs(blend(.12, ball(0, -.06, -.24, .315, .385, .48), ball(0, .29, -.36, .19, .26, .33), ball(0, -.20, -.52, .18, .24, .22), ball(0, -.24, -.02, .25, .27, .34),
    both(s => blend(.07, ball(s * .205, .06, -.40, .145, .30, .19), rod(v(s * .10, .36, -.30), v(s * .25, .02, -.48), .075, .10), ball(s * .225, -.16, -.34, .11, .17, .15))),
    rod(v(0, -.02, 0), v(0, -.01, .17), .265, .24)), zone, 0);
  const carving = new Carving();
  carving.cover(solid, v(-.55, -.68, -.90), v(.55, .75, .46), .027, (p, n) => {
    const hump = smooth(p.y, .18, .5);
    return flank(p, zone(p), { hide: "coat", shade: under(n) - .10 * hump, hair: .15 + .12 * hump + .07 * smooth(-n.y, .3, .9),
      flow: v(0, -.6 + .3 * hump, 1), silver: .42 * hump + .12 * smooth(n.y, .2, .9), thick: .9 + .8 * hump });
  });
  return carving;
}
function neck() {
  const carving = new Carving(), solid = blend(.12, rod(v(0, .02, .12), v(0, .05, -.30), .25, .20), ball(0, -.10, -.12, .17, .19, .24), ball(0, -.21, -.02, .14, .17, .22), both(s => rod(v(s * .16, .08, .10), v(s * .13, .02, -.30), .10, .09)));
  carving.cover(solid, v(-.45, -.55, -.62), v(.45, .45, .45), .028, (_, n) =>
    ({ hide: "coat", shade: under(n), hair: .20, flow: v(n.x * .25, -.5, .9), silver: .04 + .22 * smooth(n.y, 0, .8), thick: 1.3 }));
  return carving;
}

// ---- The legs
// Both long bones hang along -Y. A front leg turns its elbow back.
export const legLengths = { front: [.48, .41, .09], rear: [.45, .40, .09] } as const;
function limb(rear: boolean, lower: boolean, side: number) {
  const carving = new Carving(), [upperLength, lowerLength] = legLengths[rear ? "rear" : "front"], length = lower ? lowerLength : upperLength;
  const solid = lower
    // A calf that ends in the heel cord, or the two bones of a forearm under
    // the thick muscles that work its claws.
    ? rear ? blend(.06, rod(v(0, .02, 0), v(0, -length, .012), .098, .062), ball(side * .02, -.11, .055, .070, .135, .070), rod(v(0, -.18, .06), v(0, -length, .045), .034, .030), ball(0, .0, -.035, .080, .075, .075))
      : blend(.06, rod(v(0, .02, 0), v(0, -length, 0), .112, .084), ball(side * .035, -.10, -.015, .092, .165, .108), ball(-side * .040, -.12, .035, .066, .150, .080), ball(0, .025, .065, .062, .080, .070))
    : rear ? blend(.09, ball(0, -.08, -.03, .150, .27, .19), ball(side * .03, -.12, .09, .125, .24, .13), rod(v(0, -.1, 0), v(0, -length, -.01), .135, .098))
      : blend(.08, ball(side * .02, -.06, -.02, .150, .25, .19), ball(0, -.17, .085, .115, .23, .12), rod(v(0, -.1, 0), v(0, -length, 0), .130, .112));
  carving.cover(solid, v(-.35, -length - .16, -.35), v(.35, .35, .40), .025, (p, n) => {
    return { hide: lower ? "short" : "coat", shade: (lower ? .34 + .22 * smooth(-p.y, .1, .4) : .06 + .26 * smooth(-p.y, .1, .4)) + .18 * smooth(n.z, .2, 1) + .2 * smooth(-side * n.x, .2, 1), hair: lower ? .085 + .05 * smooth(n.z, .2, .9) : .14,
        flow: v(0, -1, .30), silver: lower ? .05 : .14, thick: lower ? .7 : .85 };
  });
  return carving;
}
function hindPaw(side: number) {
  const carving = new Carving(), toes = [-2, -1, 0, 1, 2].map(i => v(i * .044, -.048, -.205 + .0105 * i * i + .008 * side * i));
  const solid = blend(.026, ball(0, -.035, -.03, .096, .054, .165), rod(v(0, .05, .01), v(0, -.02, -.03), .070, .072),
    ...toes.flatMap(({ x, y, z }) => [rod(v(x * .8, y + .030, z + .075), v(x, y + .012, z), .027, .031), ball(x, y - .012, z - .010, .029, .027, .036)]));
  carving.cover(solid, v(-.2, -.14, -.36), v(.2, .16, .25), .0165, (p, n) => n.y < -.5 && p.y < -.045 ? { hide: "pad" }
    : { hide: "paw", shade: .22 + .3 * smooth(-n.y, -.2, .6), hair: .055, flow: v(0, -.25, -1), silver: .04, thick: .30 });
  for (const { x, y, z } of toes) carving.horn([v(x, y + .008, z - .017), v(x, y + .022, z - .064), v(x, y + .010, z - .11), v(x, y - .026, z - .143)], .0165);
  return carving;
}
// The front paws are hands: a palm, a thumb on the inner side, and four long
// fingers that arch from the knuckles to their tips. The fur gives out over
// the back of the hand. What is left is skin, and nails grown into claws.
export const knuckles = v(0, -.004, -.118);
const skinOfHand = (p: Vector3, n: Vector3, joints: readonly Vector3[]): Paint => {
  // Creases darken over each joint, and the fingertips are worn dark.
  let crease = 0;
  for (const joint of joints) crease = max(crease, 1 - smooth(p.distanceTo(joint), .016, .036));
  return { hide: n.y < -.78 ? "pad" : "ribs", shade: .16 + .34 * crease * smooth(n.y, -.2, .6) + .30 * smooth(-n.y, 0, .8) };
};
function finger(carving: Carving, bones: readonly Vector3[], radii: readonly number[]) {
  // Bones, with a knob at every joint and a soft pad under the tip.
  const solid = blend(.012, ...bones.slice(1).map((to, i) => rod(bones[i], to, radii[i] * .94, radii[i + 1] * .93)),
    ...bones.slice(0, -1).map(({ x, y, z }, i) => ball(x, y + .003, z, radii[i] * 1.05, radii[i] * 1.03, radii[i] * 1.04)), ball(bones.at(-1)!.x, bones.at(-1)!.y - .003, bones.at(-1)!.z, radii.at(-1)! * 1.04, radii.at(-1)!, radii.at(-1)! * 1.15));
  const low = v(9, 9, 9), high = v(-9, -9, -9);
  for (const p of bones) { low.min(p); high.max(p); }
  carving.cover(solid, low.subScalar(.045), high.addScalar(.045), .0115, (p, n) => skinOfHand(p, n, bones.slice(0, -1)));
  const tip = bones.at(-1)!, along = tip.clone().sub(bones.at(-2)!).normalize(), r = radii.at(-1)!, root = tip.clone().addScaledVector(along, -.012).add(v(0, r * .55, -r * .30));
  carving.horn([root, root.clone().addScaledVector(along, .035).add(v(0, .012, -.018)), root.clone().addScaledVector(along, .065).add(v(0, .010, -.045)), root.clone().addScaledVector(along, .098).add(v(0, -.002, -.060))], r * .74);
}
function hand(side: number) {
  const palm = new Carving(), row = [-1.5, -.5, .5, 1.5].map(i => v(i * .048, knuckles.y + .012 - .006 * i * i, knuckles.z + .010 * i * i + .008 * side * i));
  const solid = blend(.030, rod(v(0, .06, .01), v(0, -.004, -.02), .070, .060), ball(0, -.022, -.055, .088, .040, .080), ball(-side * .058, -.030, -.030, .042, .038, .056), ball(side * .050, -.036, -.015, .038, .032, .055),
    ...row.map(p => rod(v(p.x * .55, .014, -.035), p, .024, .027)));
  palm.cover(solid, v(-.2, -.13, -.21), v(.2, .17, .14), .0150, (p, n) => {
    if (n.y < -.5) return { hide: "pad" };
    const bare = smooth(-p.z, .035, .085);
    return bare > .5 ? { ...skinOfHand(p, n, row), hair: .045, thick: .3 * (1 - bare), flow: v(0, -.1, -1), silver: 0 }
      : { hide: "paw", shade: .22 + .25 * smooth(-n.y, -.2, .6), hair: .075, flow: v(0, -.35, -1), silver: .05, thick: .55 };
  });
  finger(palm, [v(-side * .070, -.018, -.030), v(-side * .122, -.022, -.078), v(-side * .142, -.062, -.125)], [.032, .026, .021]);
  const fingers = new Carving();
  for (const [k, p] of row.entries()) {
    const i = k - 1.5, long = [.92, 1.06, 1.10, .96][side < 0 ? 3 - k : k], root = p.clone().sub(knuckles), spread = i * .014;
    finger(fingers, [root, v(root.x + spread, root.y + .026, root.z - .080 * long), v(root.x + 1.5 * spread, root.y - .022, root.z - .140 * long), v(root.x + 1.7 * spread, -.064 , root.z - .172 * long)], [.029, .0255, .0225, .0195]);
  }
  return { palm, fingers };
}

// ---- The head
// The skull comes from the grizzly's own plate, carved like the lion's. It
// shares the lion's landmarks, so its sockets, lids, lips and palate fit.
export const headSize = .66;
// Wide open and wet, set to the front like a person's, under lids that droop
// towards the temples. They turn only as far as a person's can, so that the
// iris never slips behind a lid.
export const grizzlyEye = { place: [.136, .156, -.372], normal: [.33, .26, -.90], radius: .086, lidHeight: .90, lidTilt: -.17, lashes: 72, reach: [.52, .16],
  front: [.118, .363, .051, .026], side: [.218, .356, .039, .026], mid: .501 };
export const jawHinge = v(0, -1.13 * .16, -1.12 * .04);
export const headLayout = (): SculptLayout => {
  const local = new Matrix4().makeScale(-study.size[0], -study.size[1], study.size[2]);
  local.setPosition(study.size[0] / 2, study.size[1] / 2, -study.size[2] / 2);
  return { study, row: 0, local, boss: true, form: -1, part: "head", start: 0, end: 1 } as SculptLayout;
};
// A nose halfway to a person's: a bridge that starts between the eyes, a broad
// tip as dark as the leather it was, two wings and the nostrils beneath them.
const noseSkin = hex(0x805a4a), noseTip = hex(0x5d3f38), nostril = hex(0x140907);
const flesh = blend(.034, rod(v(0, .185, -.442), v(0, .062, -.562), .027, .037), ball(0, .034, -.578, .045, .036, .037), both(s => ball(s * .052, .014, -.556, .027, .027, .036)), ball(0, -.004, -.556, .015, .022, .032));
function nose(): Splat[] {
  const carving = new Carving();
  const holes = both(s => ball(s * .027, -.004, -.580, .0145, .0165, .019));
  carving.cover(p => max(flesh(p), -holes(p)), v(-.09, -.05, -.68), v(.09, .23, -.42), .0075, () => ({ hide: "ribs" }));
  return carving.splats.map(splat => {
    const p = v(...splat.p as [number, number, number]), c = noseSkin.clone().lerp(noseTip, smooth(-p.z, .53, .60)).lerp(nostril, 1 - smooth(holes(p), .000, .005));
    return { ...splat, c, skin: "face" as const };
  });
}
function head() {
  const skull = sculptSamples(headLayout()).filter(({ p }) => keepLionCheek(p) && flesh(v(...p as [number, number, number])) > .002), mandible: Splat[] = [], carving = new Carving();
  // A ruff combed back from the cheeks, the crown and the throat.
  const normal = v(), at = v(), flow = v();
  for (const { p, q } of skull) {
    at.fromArray(p);
    const back = smooth(at.z + .30 * hypot(at.x, at.y - .02), -.16, .10);
    if (!back || (at.y > .30 && abs(at.x) > .20) || (at.y < -.30 && at.z < -.10)) continue;
    normal.set(0, 0, 1).applyQuaternion(q!);
    flow.set(at.x * 1.4, .25 + at.y * 1.2 - .5 * smooth(-at.y, 0, .3), 1.1);
    carving.tuft(at, normal, .10 + .14 * back, flow, .20, .16 + .40 * back);
  }
  skull.push(...orbitalSculpt(grizzlyEye, skull), ...nose());
  sculptLionMouth(skull, mandible, true);
  skull.push(...carving.splats);
  return { skull: splatGeometry(skull), jaw: splatGeometry(mandible) };
}

function frontPaw(side: number) {
  const { palm, fingers } = hand(side);
  return { paw: palm.geometry, fingers: fingers.geometry };
}

let model: ReturnType<typeof carve> | undefined;
function carve() {
  return {
    pelvis: pelvis().geometry, chest: chest().geometry, neck: neck().geometry, ...head(),
    // Front left, front right, rear left, rear right.
    legs: [0, 1, 2, 3].map(i => {
      const rear = i > 1, side = i % 2 ? 1 : -1;
      return { upper: limb(rear, false, side).geometry, lower: limb(rear, true, side).geometry, ...(rear ? { paw: hindPaw(side).geometry, fingers: undefined } : frontPaw(side)) };
    }),
  };
}
// Carved once, for the rules and the screen alike.
export const grizzlyModel = () => model ??= baked("grizzly", carve);
