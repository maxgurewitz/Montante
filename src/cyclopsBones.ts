import * as T from "three";
import { bonesGoneAt, type Laid, type Sample, Skeleton, windAt } from "./corpseDecay";
import { cyclopsHeights as h, cyclopsLimbs as l, fingerLength, fingerSpread } from "./cyclopsBody";
import { groundY } from "./world";

type Point = [number, number, number];
const { sin, cos, PI } = Math;
const { clamp, lerp } = T.MathUtils;

// ---- How his skeleton lies
// He falls on his face, so his ribs stand on the grass like a beached whale's,
// with his spine along the top. +Z is the way to his head, +Y is up and his left
// is −X. Z runs from his hips.
function trace() {
  const samples: Sample[] = [];
  const path = (a: Point, b: Point, r0: number, r1 = r0, tint = 1) => { samples.push({ a: new T.Vector3(...a), b: new T.Vector3(...b), r0, r1, tint }); };
  const bead = (at: Point, r: number, tint = 1) => path(at, at, r, r, tint);
  const neck = h.neck - h.hips, ribsFrom = .72, ribsTo = neck - .12;
  const back = (z: number) => .54 + .66 * sin(PI * clamp((z + .5) / (neck + 1.0), 0, 1)) - .22 * T.MathUtils.smoothstep(z, ribsTo, neck + .5);

  // His spine, a drum and a long spur to each joint of it.
  const joints = 19, along = (i: number) => lerp(-.30, neck + .34, i / joints);
  for (let i = 0; i < joints; i++) {
    const z = along(i), y = back(z), next = along(i + 1), chest = z > ribsFrom && z < ribsTo;
    path([0, y, z + .02], [0, back(next), next - .02], .088, .080, .66);
    bead([0, y, z], .112, .95);
    path([0, y + .06, z], [0, y + (chest ? .30 : .20), z - .10], .048, .026, .82);
    for (const s of [-1, 1]) path([0, y + .03, z], [s * (chest ? .19 : .27), y + .02, z - .02], .046, .028, .78);
  }
  // Eleven pairs of ribs. A few have sprung loose, and one is broken.
  const pairs = 11;
  for (const s of [-1, 1]) for (let i = 0; i < pairs; i++) {
    const t = i / (pairs - 1), z = lerp(ribsFrom, ribsTo, t), top = back(z), swell = sin(.55 + 2.05 * t);
    const wide = .50 + .44 * swell, slump = s > 0 && (i === 2 || i === 7) ? .20 : 0, end = s < 0 && i === 5 ? 6 : t < .2 ? 9 : 12;
    let from: Point = [0, top, z];
    for (let j = 1; j <= end; j++) {
      const a = j / 12 * (2.55 + .25 * swell), deep = top * .52;
      const to: Point = [s * (wide * sin(a) * (1 + .18 * slump) + slump * .6 * (j / 12)), top - deep * (1 - cos(a)) - slump * .25 * (j / 12), z + .20 * sin(a * .6) - .5 * slump * (j / 12)];
      path(from, to, .056 - .0016 * j, .054 - .0016 * j, .80 + .16 * sin(a));
      from = to;
    }
  }
  // The breastbone lies under them.
  path([0, .06, 1.05], [.03, .06, 2.0], .075, .10, .72);
  // Shoulder blades, broad and thin, and the collarbones in front of them.
  for (const s of [-1, 1]) {
    const socket: Point = [s * 1.0, .42, 1.92];
    for (let i = 0; i < 6; i++) path([s * .84, .66, 1.86], [s * lerp(.38, .66, i / 5), 1.02 - .10 * i, lerp(1.86, 1.16, i / 5)], .062, .046, .86);
    path([s * .38, 1.04, 1.86], [s * .66, .52, 1.16], .040, .040, .80);
    path([s * .84, .68, 1.86], socket, .10, .13);
    path([s * .10, .26, 2.16], [s * .98, .40, 2.02], .052, .064, .9);
  }
  // The hips: two great wings, joined below.
  for (const s of [-1, 1]) {
    const rim: Point[] = [[.12, .62, .10], [.40, .74, .34], [.70, .62, .34], [.80, .42, .14], [.60, .27, -.06]];
    for (let i = 1; i < rim.length; i++) path([s * rim[i - 1][0], rim[i - 1][1], rim[i - 1][2]], [s * rim[i][0], rim[i][1], rim[i][2]], .088, .094, .92);
    for (let i = 0; i < 4; i++) path([s * .16, .58, -.02], [s * rim[i][0], rim[i][1], rim[i][2]], .080, .058, .76);
    path([s * .60, .27, -.06], [0, .13, -.12], .095, .064);
    path([s * .60, .27, -.06], [s * .32, .12, -.42], .085, .075, .88);
    path([s * .32, .12, -.42], [0, .13, -.12], .062, .055, .80);
  }
  // ---- Limbs, dropped where they lay
  const shaft = (a: Point, b: Point, r: number, bow = .05) => {
    const mid: Point = [(a[0] + b[0]) / 2 + bow, (a[1] + b[1]) / 2 + .02, (a[2] + b[2]) / 2];
    path(a, mid, r * 1.25, r * .82, .92);
    path(mid, b, r * .82, r * 1.2, .92);
    const x = b[0] - a[0], z = b[2] - a[2], k = r * .85 / Math.hypot(x, z);
    for (const at of [a, b]) for (const s of [-1, 1]) bead([at[0] - s * z * k, at[1], at[2] + s * x * k], r * 1.35, .96);
  };
  const go = ([x, y, z]: Point, bearing: number, far: number, to = y): Point => [x + sin(bearing) * far, to, z + cos(bearing) * far];
  // A row of small bones, for a finger or a toe.
  const row = (from: Point, bearing: number, links: readonly number[], r: number) => {
    let at = from;
    for (const [i, long] of links.entries()) {
      const wide = r * (1 - .16 * i), start = go(at, bearing, .025), end = go(at, bearing += .05 * (i - 1), long - .025, wide * 1.1);
      path(start, end, wide, wide * .84, .9);
      bead(start, wide * 1.22, .96);
      at = end;
    }
  };
  for (const s of [-1, 1]) {
    // One arm reaches ahead of him and the other is folded.
    const out = s > 0 ? .62 : 1.12, fold = s > 0 ? .10 : -.32, socket: Point = [s * 1.06, .30, 1.94], elbow = go(socket, s * out, l.upperArm, .13);
    shaft(socket, elbow, .098, .05 * s);
    const wrist = go(elbow, s * fold, l.forearm, .10), beside = (p: Point, k: number): Point => [p[0] + k * s, p[1], p[2]];
    shaft(beside(elbow, .06), beside(wrist, .07), .066, .05 * s);
    shaft(beside(elbow, -.09), beside(wrist, -.07), .056, -.04 * s);
    for (let i = 0; i < 7; i++) bead(go(beside(wrist, -.13 + .087 * (i % 4)), s * fold, .10 + .09 * Math.floor(i / 4), .075), .064, .84 + .05 * (i % 3));
    for (const [i, x] of fingerSpread.entries()) {
      const root = go(beside(wrist, x * .62), s * fold, .22, .07), way = s * fold + s * x * .8;
      row(root, way, [l.palm - .16, l.knuckle * fingerLength[i], .22 * fingerLength[i], .15 * fingerLength[i]], .058);
    }
    row(go(beside(wrist, -.17), s * fold, .14, .07), s * (fold - .75), [.26, .25, .20], .056);
    // His knees were under him, and the shins behind.
    const hip: Point = [s * .74, .26, .02], wide = s > 0 ? 1.25 : 1.75, knee = go(hip, s * wide, l.thigh, .15);
    bead(hip, .15);
    shaft(hip, knee, .118, .06 * s);
    bead(go(knee, s * wide, .13, .13), .105, 1);
    const ankle = go(knee, s * (s > 0 ? 3.0 : 2.75), l.shin, .11);
    shaft(beside(knee, -.05), beside(ankle, -.03), .086, .03 * s);
    path(go(beside(knee, .13), PI, .05), beside(ankle, .10), .040, .036, .86);
    const heel = go(ankle, s * 3.0, .16, .10), sole = s * (s > 0 ? 2.6 : 3.5);
    path(ankle, heel, .12, .13, .94);
    for (let i = 0; i < 5; i++) row(go(beside(heel, -.16 + .08 * i), sole, .06, .07), sole - s * .12 * (i - 2), [.28, .12, .08], .054 - .003 * i);
  }
  // His tail, a string of knuckles that runs down to the grass.
  let at: Point = [0, .52, -.36];
  for (let i = 0; i < 13; i++) {
    const next: Point = [.30 * sin(i * .33), Math.max(.05, at[1] - .13), at[2] - .125], r = lerp(.062, .026, i / 12);
    path(at, next, r * .7, r * .62, .8);
    bead(at, r, .95);
    at = next;
  }
  return samples;
}
// The skull has a shape of its own. This only gives the wind something to carry
// off, well inside of it.
function grit() {
  const samples: Sample[] = [];
  let from = new T.Vector3(.2, .15, -.1);
  for (let i = 1; i <= 90; i++) {
    const a = i * .62, to = new T.Vector3(.30 * cos(a), .15 + 1.15 * i / 90, -.13 + .20 * sin(a));
    samples.push({ a: from, b: to, r0: .012, r1: .012, tint: .5 });
    from = to;
  }
  return samples;
}
let traced: { readonly bones: readonly Sample[]; readonly grit: readonly Sample[] } | undefined;

// ---- What becomes of it
// The flesh of anything else goes four seconds after it died. His goes sooner,
// and there is so much of him that he lies there for longer.
const fleshFrom = 1.8, lead = 4 - fleshFrom, still = windAt - .1, lingers = 5;
export function boneAge(dead: number) {
  const age = dead + lead;
  return age < still ? age : Math.max(still, age - lingers);
}
export class GiantBones {
  private body?: Skeleton;
  private grit?: Skeleton;
  private gone = false;
  private readonly shape = traced ??= { bones: trace(), grit: grit() };

  // The bones lie still from the moment that his flesh begins to go. Says how
  // much of his skull the wind has taken, from 0 to 1.
  update(dead: number, begun: boolean, head: T.Object3D, neck: T.Object3D, skull: T.Vector3 | undefined, scene: T.Object3D | null) {
    if (!begun || !scene) { this.dispose(); return 0; }
    if (this.gone) return 1;
    if (!this.body) {
      const at = neck.getWorldPosition(new T.Vector3()), ahead = new T.Vector3(0, 0, 1).applyQuaternion(head.getWorldQuaternion(new T.Quaternion())).setY(0);
      const turn = new T.Quaternion().setFromAxisAngle(new T.Vector3(0, 1, 0), Math.atan2(ahead.x, ahead.z));
      // His neck ends where his head was.
      at.add(new T.Vector3(0, 0, h.hips - h.neck).applyQuaternion(turn)).setY(groundY);
      this.body = this.lay(scene, { matrix: new T.Matrix4().compose(at, turn, new T.Vector3(1, 1, 1)), samples: this.shape.bones, span: .12 });
    }
    const age = boneAge(dead);
    // The wind only comes once the skull has long been at rest.
    if (skull && age >= still && !this.grit) this.grit = this.lay(scene, { matrix: new T.Matrix4().makeTranslation(skull.x, groundY, skull.z), samples: this.shape.grit, span: .05 });
    this.body.age = age;
    if (this.grit) this.grit.age = age;
    if (age > bonesGoneAt + 2.6) {
      this.dispose();
      this.gone = true;
      return 1;
    }
    return this.grit && skull ? clamp(this.grit.blown(skull, age) / 1.1, 0, 1) : 0;
  }
  private lay(scene: T.Object3D, laid: Laid) {
    const skeleton = new Skeleton();
    skeleton.lay([laid], groundY);
    scene.add(skeleton.bones, skeleton.dust);
    return skeleton;
  }
  dispose() {
    this.body?.dispose();
    this.grit?.dispose();
    this.body = this.grit = undefined;
    this.gone = false;
  }
}
