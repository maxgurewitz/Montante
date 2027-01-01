import { dayNight } from "./dayNight";
import { downwind, galeAt } from "./gale";
import * as T from "three";
import type { Drape } from "./cape";
import { ClothGrid } from "./clothGrid";
import { capeLine } from "./capeCut";
import { groundY } from "./world";

const columns = 5, rows = 8, step = 1 / 120;
const { clamp, lerp, smoothstep } = T.MathUtils;

// Which way each patch between four points faces when it hangs at rest: out
// from the body or in, seen from the line down the middle of it.
const patches = (columns - 1) * (rows - 2);
function facings(points: readonly T.Vector3[], out: number[]) {
  for (let k = 0; k < patches; k++) {
    const i = columns + k + Math.floor(k / (columns - 1));
    const a = points[i], b = points[i + 1], c = points[i + columns], d = points[i + columns + 1];
    normal.subVectors(d, a).cross(edge.subVectors(c, b)).normalize();
    out[k] = normal.dot(edge.copy(a).add(b).add(c).add(d).setY(0).normalize());
  }
  return out;
}
// How far the cape is lifted up instead of straight back, and how much farther
// than usual it may stray from its place while an arm holds it off.
const tilt = .8, slack = .2;
const normal = new T.Vector3(), edge = new T.Vector3();

// How the riding cape hangs. It is sewn to the collar along its top row, rests
// on the left shoulder and slides off the arm as that rises.
export class CapeHang implements Drape {
  private readonly grid = new ClothGrid(columns, rows, capeLine);
  readonly bones = this.grid.bones;
  // Where every point would hang if he stood still, and how each patch faces there.
  private readonly ties = this.grid.rest.map(() => new T.Vector3());
  private readonly outward = facings(this.grid.rest, []).map(Math.sign);
  private readonly faces: number[] = [];
  private readonly local = this.grid.rest.map(() => new T.Vector3());
  // How far the cloth has been drawn in, because it had turned inside out.
  private drawn = 0;
  // Whether the left arm reaches back, and lifts the cape off his back from below.
  // Only the fixture of the pistol tries that out.
  reaching = false;
  private readonly inside = [0, 1, 2].map(() => new T.Vector3());
  private readonly under = new T.Vector3();
  // Seen from above and behind him, where the cape has to cover the arm.
  private readonly above = new T.Matrix4();
  private readonly back = new T.Matrix4();
  private clock = NaN;
  private remainder = 0;
  private readonly anchor = new T.Vector3();
  private readonly lastAnchor = new T.Vector3();
  private readonly inverse = new T.Matrix4();
  private readonly shoulder = new T.Vector3();
  private readonly elbow = new T.Vector3();
  private readonly wrist = new T.Vector3();
  private readonly waist = new T.Vector3();
  private readonly neck = new T.Vector3();
  private readonly legs: { a: T.Vector3; b: T.Vector3 }[];
  private readonly aside = new T.Vector3();
  private readonly scratch = new T.Vector3();
  private readonly line = new T.Vector3();
  private readonly away = new T.Vector3();
  private readonly velocity = new T.Vector3();
  private readonly touched = new T.Vector3();
  constructor(private readonly node: T.Object3D, private readonly arm: T.Object3D, private readonly forearm: T.Object3D,
    private readonly hip: T.Object3D, private readonly head: T.Object3D, private readonly limbs: readonly (readonly [T.Object3D, T.Object3D])[]) {
    this.legs = limbs.map(() => ({ a: new T.Vector3(), b: new T.Vector3() }));
  }
  // Keeps a point clear of a limb that is `from` thick at one end and `to` at the other.
  private clear(p: T.Vector3, a: T.Vector3, b: T.Vector3, from: number, to: number, bias?: T.Vector3) {
    const line = this.line.subVectors(b, a), away = this.away.subVectors(p, a);
    const k = clamp(away.dot(line) / Math.max(1e-5, line.lengthSq()), 0, 1), r = lerp(from, to, smoothstep(k, 0, .45));
    const gap = away.addScaledVector(line, -k).length();
    if (gap >= r) return;
    // A fold that would be caught on the limb slips off to the outside.
    if (bias) away.addScaledVector(bias, .03);
    away.setLength(r - gap);
    p.add(away);
  }
  // An arm that reaches back is always under the cape. Pushing the cloth to
  // whichever side is nearer would press it into his back once the elbow is past it.
  private liftOver(p: T.Vector3) {
    const { inside, under } = this, was = under.copy(p).applyMatrix4(this.above).z;
    for (let k = 0; k < 2; k++) {
      const a = inside[k], b = inside[k + 1], x = b.x - a.x, y = b.y - a.y;
      const along = clamp(((under.x - a.x) * x + (under.y - a.y) * y) / Math.max(1e-5, x * x + y * y), 0, 1);
      const aside = Math.hypot(under.x - a.x - along * x, under.y - a.y - along * y), r = k ? .125 : lerp(.09, .145, smoothstep(along, 0, .45));
      if (aside < r) under.z = Math.max(under.z, a.z + along * (b.z - a.z) + Math.sqrt(r * r - aside * aside));
    }
    const lift = under.z - was;
    // It slides up over the arm, rather than jumping there.
    if (lift > 0) p.copy(under.setZ(was + Math.min(lift, .03)).applyMatrix4(this.back));
  }
  // The links between the points are as content with a cape that is inside out,
  // so somebody has to look.
  private insideOut() {
    const { local, faces, outward, inverse } = this;
    this.grid.pos.forEach((p, i) => local[i].copy(p).applyMatrix4(inverse));
    facings(local, faces);
    let wrong = 0;
    for (let k = 0; k < patches; k++) if (faces[k] * outward[k] < -.2) wrong++;
    // A single turned corner rights itself. Once it's being drawn in, all of it has to be right.
    return wrong > (this.drawn ? 0 : 1);
  }
  update(time: number, run = 0, _glide = 0, roll = 0) {
    const { grid, node, anchor, lastAnchor, inverse } = this;
    node.updateWorldMatrix(true, false);
    inverse.copy(node.matrixWorld).invert();
    anchor.setFromMatrixPosition(node.matrixWorld);
    const dt = time - this.clock;
    this.clock = time;
    if (!(dt >= 0 && dt <= .2) || time === 0 || anchor.distanceToSquared(lastAnchor) > 4) {
      grid.reset(node.matrixWorld);
      this.remainder = this.drawn = 0;
      // Let it settle onto the arms before anybody sees it.
      this.fall(90, 0, 0);
    } else {
      this.remainder += dt;
      const steps = Math.floor(this.remainder / step);
      this.remainder -= steps * step;
      // The longer it is the wrong way round, the closer it's drawn to where it
      // belongs, and then it's let out again.
      this.drawn = clamp(this.drawn + (!roll && this.insideOut() ? dt / .25 : -dt / .5), 0, 1);
      this.fall(steps, run, roll);
    }
    lastAnchor.copy(anchor);
    grid.updateBones(inverse);
  }
  private fall(steps: number, run: number, roll: number) {
    const { grid, node, inverse, scratch, velocity, aside, shoulder, elbow, wrist, waist, neck, legs, ties } = this, { pos, prev, rest } = grid;
    ties.forEach((tie, i) => tie.copy(rest[i]).applyMatrix4(node.matrixWorld));
    this.arm.getWorldPosition(shoulder);
    this.forearm.getWorldPosition(elbow);
    this.forearm.localToWorld(wrist.set(0, -.27, 0));
    this.hip.getWorldPosition(waist);
    this.head.getWorldPosition(neck);
    if (this.reaching) {
      // However far he bends over, up is up.
      const behind = this.away.set(0, 0, 1).transformDirection(node.matrixWorld).setY(0).normalize(), across = this.line.set(behind.z, 0, -behind.x);
      const lift = this.touched.copy(behind).multiplyScalar(Math.cos(tilt)).setY(Math.sin(tilt));
      this.back.makeBasis(across, scratch.crossVectors(lift, across), lift).setPosition(this.anchor);
      this.above.copy(this.back).invert();
      [shoulder, elbow, wrist].forEach((joint, i) => this.inside[i].copy(joint).applyMatrix4(this.above));
    }
    legs.forEach(({ a, b }, i) => { this.limbs[i][0].getWorldPosition(a); this.limbs[i][1].getWorldPosition(b); });
    aside.set(-.55, .6, .55).transformDirection(node.matrixWorld);
    // The plate on the shoulder lifts along with the arm, and the cape with the plate.
    const raised = smoothstep(this.line.subVectors(elbow, shoulder).normalize().dot(this.away.set(0, 1, 0).transformDirection(node.matrixWorld)), -.75, .1);
    const cap = lerp(.055, .125, raised);
    const slipstream = smoothstep(run, .36, .94);
    // In a roll the back turns under. The cape goes over with it, and spills to its own side.
    const wrap = smoothstep(roll, .16, .42) * (1 - smoothstep(roll, .78, 1)), fold = wrap * (1 - smoothstep(roll, .59, .86));
    const blow = galeAt(shoulder.x, shoulder.z) * (1 - roll), { seconds } = dayNight.uniform.value;
    for (let n = 0; n < steps; n++) {
      for (let i = 0; i < pos.length; i++) {
        const p = pos[i], lower = Math.floor(i / columns) / (rows - 1), target = scratch.copy(rest[i]);
        target.x -= .45 * fold * lower ** 2;
        target.y += .50 * fold * lower ** 2;
        target.applyMatrix4(node.matrixWorld);
        if (i < columns) { prev[i].copy(p.copy(target)); continue; }
        velocity.subVectors(p, prev[i]).multiplyScalar(.972 - .16 * wrap).clampLength(0, 11 * step);
        prev[i].copy(p);
        p.add(velocity);
        // Stiff over the shoulder, where the collar and the lining double it.
        const hold = 10 + 150 * (1 - smoothstep(lower, .10, .38)) + 1350 * wrap;
        p.addScaledVector(target.sub(p), hold * step * step);
        p.y -= 9.81 * step * step;
        if (blow) {
          // It fills, and snaps along its length.
          const snap = Math.sin(13 * seconds + 5 * lower + .8 * (i % columns)), force = blow * lower * step * step;
          p.x += force * (downwind.x * (8 + 3 * snap) - 3 * downwind.z * snap);
          p.z += force * (downwind.z * (8 + 3 * snap) + 3 * downwind.x * snap);
          p.y += force * (2.5 + 2 * snap);
        }
      }
      for (let pass = 0; pass < 5; pass++) {
        grid.constrain();
        for (let i = columns; i < pos.length; i++) {
          const p = pos[i], lower = Math.floor(i / columns) / (rows - 1), column = i % columns;
          const touched = this.touched.copy(p);
          // However wildly it is flung, the hem never comes over the shoulder.
          // Unless he bends down in front of it, to reach back.
          const ceiling = neck.y - .06 - lerp(.30, .12, slipstream) * lower + (this.reaching ? .25 : 0);
          if (p.y > ceiling) p.y = ceiling;
          this.clear(p, waist, neck, .20, .20);
          if (!this.reaching) {
            this.clear(p, shoulder, elbow, cap, .125, aside);
            this.clear(p, elbow, wrist, .110, .085, aside);
          }
          for (const { a, b } of legs) this.clear(p, a, b, .170, .135);
          // The backplate is flatter than that, and the folds behind it need room.
          if (column < 3 && !wrap) {
            const local = scratch.copy(p).applyMatrix4(inverse), over = (1 - smoothstep(Math.abs(local.x), .19, .28)) * smoothstep(local.y, -.62, -.45);
            const least = .098 + .030 * smoothstep(-local.y, .05, .4);
            if (over && local.z < least) p.copy(local.setZ(lerp(local.z, least, over))).applyMatrix4(node.matrixWorld);
          }
          // No point strays farther than this from where it belongs, or the hem would
          // go round him in a quick turn and stay there.
          const most = lerp(.05 + .45 * lower + (this.reaching ? slack * smoothstep(lower, 0, .3) : 0), .02, this.drawn) + 2 * wrap, far = p.distanceTo(ties[i]);
          if (far > most) p.lerp(ties[i], 1 - most / far);
          if (this.reaching) this.liftOver(p);
          // Lying on the ground, its folds need room as well.
          p.y = Math.max(p.y, groundY + .035 + .055 * smoothstep(lower, 0, .4));
          // A limb moves the cloth aside, but doesn't throw it.
          prev[i].add(touched.subVectors(p, touched).multiplyScalar(.85));
        }
      }
    }
  }
  sample(p: T.Vector3, chart?: T.Vector2) {
    if (!chart) return p;
    const x = clamp(chart.x, 0, 1) * (columns - 1), y = clamp(chart.y, 0, 1) * (rows - 1);
    const i = Math.min(columns - 2, Math.floor(x)), j = Math.min(rows - 2, Math.floor(y)), dx = x - i, dy = y - j;
    const rest = this.velocity.copy(p);
    p.set(0, 0, 0);
    for (let v = 0; v < 2; v++) for (let u = 0; u < 2; u++)
      p.addScaledVector(this.scratch.copy(rest).applyMatrix4(this.bones[(j + v) * columns + i + u]), (u ? dx : 1 - dx) * (v ? dy : 1 - dy));
    return p.lerp(rest, 1 - smoothstep(chart.y, .01, .12));
  }
}
