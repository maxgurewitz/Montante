import { type Object3D, Quaternion, Sphere, Vector3, Vector4 } from "three";
import { FurSpring } from "./fur";
import { grizzlyParts, grizzlySize, type GrizzlyParts } from "./grizzlyRig";

// What hangs loose on the grizzly. The rules never look at it.
//
// Under the skin are pads of fat. Each is a heavy weight on a soft spring, held
// by one bone: it stays behind when the bone sets off, runs on when it stops,
// and sinks towards the ground when the bear stands up. A splat of skin moves
// with all the pads around it, measured in the pose the body was carved in, so
// that the skin stays whole where two bones meet. What is further from the
// middle of a pad follows a little later, and so a blow runs out in a wave.
//
// The hair grows on that skin, and each tuft swings between two springs of its
// own, a limp one and a stiff one.
const v = (x = 0, y = 0, z = 0) => new Vector3(x, y, z);

interface Pad {
  of(parts: GrizzlyParts<Object3D>): Object3D;
  // The middle and the reach, on the bear as it was carved.
  at: Vector3; reach: number;
  // Swings a second.
  rate: number;
}
const paired = (pad: (side: number, i: number) => Pad) => [pad(-1, 0), pad(1, 1)];
const pads: readonly Pad[] = [
  { of: ({ pelvis }) => pelvis, at: v(0, .68, .14), reach: .52, rate: 1.6 },
  { of: ({ chest }) => chest, at: v(0, .66, -.30), reach: .46, rate: 1.9 },
  { of: ({ chest }) => chest, at: v(0, 1.42, -.36), reach: .36, rate: 2.4 },
  { of: ({ neck }) => neck, at: v(0, .92, -.80), reach: .36, rate: 2.1 },
  ...paired(side => ({ of: ({ pelvis }) => pelvis, at: v(side * .21, 1.14, .68), reach: .38, rate: 2.0 })),
  ...paired(side => ({ of: ({ pelvis }) => pelvis, at: v(side * .28, .94, .16), reach: .36, rate: 1.8 })),
  ...paired(side => ({ of: ({ chest }) => chest, at: v(side * .28, 1.10, -.42), reach: .32, rate: 2.5 })),
  ...paired((side, i) => ({ of: ({ legs }) => legs[2 + i].upper, at: v(side * .25, .74, .56), reach: .30, rate: 2.3 })),
  ...paired((side, i) => ({ of: ({ legs }) => legs[i].upper, at: v(side * .33, .72, -.44), reach: .26, rate: 2.7 })),
];
export const mostPads = pads.length;
// How far skin can slide over the bone, how much the movement is made of, how
// quickly it dies away, and how far a pad sinks when it is turned over.
const slack = .10, gain = 1.05, damping = .15, sinks = .05;

const down = v(0, -1, 0), anchor = v(), step = v(), drive = v(), pull = v(), hang = v(), turn = new Quaternion();
class PadSpring {
  readonly center: Vector4;
  private readonly local: Vector3;
  private readonly node: Object3D;
  private readonly omega: number;
  private readonly last = v();
  // Where the fat is from where its bone would have it, in metres.
  private readonly offset = v();
  private readonly velocity = v();
  private fresh = true;
  constructor(readonly pad: Pad, parts: GrizzlyParts<Object3D>, rest: ReadonlyMap<Object3D, Vector3>) {
    this.node = pad.of(parts);
    this.local = pad.at.clone().sub(rest.get(this.node)!);
    this.center = new Vector4(...pad.at.toArray(), 1 / pad.reach ** 2);
    this.omega = 2 * Math.PI * pad.rate;
  }
  update(dt: number) {
    anchor.copy(this.local).applyMatrix4(this.node.matrixWorld);
    step.subVectors(anchor, this.last);
    this.last.copy(anchor);
    if (this.fresh || dt > .12 || step.lengthSq() > 2) {
      this.fresh = false;
      this.offset.set(0, 0, 0);
      this.velocity.set(0, 0, 0);
      return;
    }
    // On all fours it hangs where it was carved.
    this.node.getWorldQuaternion(turn);
    hang.copy(down).sub(pull.copy(down).applyQuaternion(turn)).multiplyScalar(sinks * grizzlySize / gain);
    const steps = Math.ceil(dt * 240), h = dt / steps, { omega, offset, velocity } = this;
    drive.copy(step).divideScalar(dt);
    // `velocity` is that of the fat itself. The bone moves on underneath.
    for (let i = 0; i < steps; i++) {
      velocity.addScaledVector(pull.subVectors(hang, offset), omega * omega * h)
        .lerp(drive, 1 - Math.exp(-2 * damping * omega * h));
      offset.addScaledVector(velocity, h).addScaledVector(drive, -h);
    }
    this.speed.subVectors(velocity, drive);
  }
  private readonly speed = v();
  push(from: Vector3, impulse: Vector3, reach: number) {
    const share = Math.max(0, 1 - this.last.distanceTo(from) / reach);
    this.velocity.addScaledVector(impulse, share);
  }
  // Seen by a part that is turned like this. Skin gives less and less.
  write(back: Quaternion, sag: Vector3, flow: Vector3) {
    const scale = gain / grizzlySize;
    sag.copy(this.offset).multiplyScalar(scale);
    flow.copy(this.speed).multiplyScalar(scale / this.omega);
    const much = 1 / (1 + Math.hypot(sag.length(), flow.length()) / slack);
    sag.multiplyScalar(much).applyQuaternion(back);
    flow.multiplyScalar(much).applyQuaternion(back);
  }
  still() { this.offset.set(0, 0, 0); this.speed.set(0, 0, 0); }
}

interface Skin { node: Object3D; springs: readonly PadSpring[]; sag: Vector3[]; flow: Vector3[] }
export class GrizzlyFlesh {
  private readonly springs: readonly PadSpring[];
  private readonly skins: Skin[] = [];
  private readonly hair: { limp: FurSpring; stiff: FurSpring; loose: Vector3 }[] = [];
  private clock = 0;

  // `rest` is where each node was carved.
  constructor(nodes: readonly Object3D[], private readonly rest: ReadonlyMap<Object3D, Vector3>) {
    const parts = grizzlyParts(nodes);
    this.springs = pads.map(pad => new PadSpring(pad, parts, rest));
  }
  // The uniforms of a part's skin and hair. `around` is the skin in its own space.
  bind(node: Object3D, around: Sphere) {
    const at = this.rest.get(node)!, middle = around.center.clone().add(at);
    const springs = this.springs.filter(({ pad }) => pad.at.distanceTo(middle) < pad.reach + around.radius);
    const fill = () => Array.from({ length: mostPads }, () => v()), skin = { node, springs, sag: fill(), flow: fill() }, loose = v();
    this.skins.push(skin);
    // The coat trails from the far end of whatever it grows on.
    const probe = around.center.clone().multiplyScalar(1.5);
    this.hair.push({ limp: new FurSpring(node, probe, 18, grizzlySize), stiff: new FurSpring(node, probe, 34, grizzlySize), loose });
    return { fatCount: { value: springs.length }, fatPads: { value: Array.from({ length: mostPads }, (_, i) => springs[i]?.center ?? new Vector4()) },
      fatSag: { value: skin.sag }, fatFlow: { value: skin.flow }, furLoose: { value: loose } };
  }
  // Once the bones are in place.
  update(dt: number) {
    if (dt <= 0) return;
    this.clock += dt;
    for (const spring of this.springs) spring.update(dt);
    this.write();
    for (const { limp, stiff, loose } of this.hair) {
      limp.update(this.clock);
      stiff.update(this.clock);
      loose.copy(limp.lag);
    }
  }
  private write() {
    for (const { node, springs, sag, flow } of this.skins) {
      node.getWorldQuaternion(turn).invert();
      springs.forEach((spring, i) => spring.write(turn, sag[i], flow[i]));
    }
  }
  // A paw comes down, or a blade goes in, and the fat around it is thrown.
  push(from: Vector3, impulse: Vector3, reach: number) { for (const spring of this.springs) spring.push(from, impulse, reach); }
  still() {
    for (const spring of this.springs) spring.still();
    this.write();
  }
}
