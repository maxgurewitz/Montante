import * as T from "three";

// The weight of the Cyclops's trunk. His pose says where he would hold it. Each
// link is pulled there by muscle, which is strong at the root and slack at the
// tip, and is judged against the link before it, so a turn of his head travels
// down the trunk and cracks at the end. It keeps its length, and lies on his
// chest instead of going into it. His tail is one as well, only lighter.
const v = () => new T.Vector3();
const { min, max, exp, PI } = Math;
const down = new T.Vector3(0, -1, 0);

export class HeavyTrunk {
  // Which way each link lies, how fast it turns, and how its upper end moves.
  private readonly state: readonly { lies: T.Vector3; spin: T.Vector3; at: T.Vector3; speed: T.Vector3; posed: T.Vector3; before: T.Vector3; turn: T.Quaternion }[];
  private readonly from = v();
  private readonly to = v();
  private readonly end = v();
  private readonly speed = v();
  private readonly jolt = v();
  private readonly aim = v();
  private readonly off = v();
  private readonly middle = v();
  private readonly size = v();
  private readonly bend = new T.Quaternion();
  private readonly follow = new T.Quaternion();
  private readonly above = new T.Quaternion();
  private known = false;

  // `flesh` are the round parts of him that it can lie against.
  constructor(private readonly links: readonly T.Object3D[], private readonly long: number,
    private readonly flesh: readonly { node: T.Object3D; at: T.Vector3; reach: number }[],
    // How many times a second the root and the tip swing by themselves, and how
    // far one link can fold on the next.
    private readonly swing = { root: 2.6, tip: 1.1, fold: .75 }) {
    this.state = links.map(() => ({ lies: v(), spin: v(), at: v(), speed: v(), posed: v(), before: v(), turn: new T.Quaternion() }));
  }

  // `strain` is how hard he holds it: 0 lets it hang, and 1 strikes with it.
  update(dt: number, strain: number) {
    const { links, state, flesh, from, to, end, speed, jolt, aim, off, middle, bend, follow, above } = this, last = links.length;
    links[0].updateWorldMatrix(true, true);
    const step = this.long * links[0].getWorldScale(this.size).x;
    links[0].getWorldPosition(to);
    if (!this.known || from.distanceTo(to) > 3) from.copy(to);
    for (const [i, link] of state.entries()) {
      link.before.copy(link.posed);
      link.posed.copy(down).applyQuaternion(links[i].getWorldQuaternion(link.turn));
      if (this.known) continue;
      link.before.copy(link.posed);
      link.lies.copy(link.posed);
    }
    this.known = true;
    // Fixed small steps, so that it moves the same at any frame rate.
    const steps = dt > 0 ? max(1, Math.ceil(dt * 240)) : 0, h = dt / max(1, steps);
    for (let n = 1; n <= steps; n++) {
      end.lerpVectors(from, to, n / steps);
      speed.subVectors(to, from).divideScalar(dt);
      bend.identity();
      for (const [i, link] of state.entries()) {
        const { lies, spin, posed, before } = link, t = (i + 1) / last;
        // Its upper end is jolted, and its weight stays behind.
        jolt.subVectors(speed, link.speed).clampLength(0, 2);
        link.speed.copy(speed);
        link.at.copy(end);
        spin.addScaledVector(off.crossVectors(jolt, lies), .62 * (1 - .6 * strain));
        // Muscle pulls it to the pose, carried round by the links above. The
        // tip hangs slack and swings slowest. In use it is firm all along.
        aim.lerpVectors(before, posed, n / steps).normalize().applyQuaternion(follow.identity().slerp(bend, .45));
        const w = 2 * PI * T.MathUtils.lerp(T.MathUtils.lerp(this.swing.root, this.swing.tip, t ** .7), 6 - 2 * t, strain);
        spin.addScaledVector(off.crossVectors(lies, aim), w * w * h);
        spin.multiplyScalar(exp(-2 * T.MathUtils.lerp(.20, .5, strain) * w * h));
        const angle = spin.length();
        if (angle > 1e-6) lies.applyAxisAngle(off.copy(spin).divideScalar(angle), angle * h).normalize();
        // No link folds back on the one above.
        if (i) {
          const fold = state[i - 1].lies.angleTo(lies);
          if (fold > this.swing.fold) lies.lerp(state[i - 1].lies, 1 - this.swing.fold / fold).normalize();
        }
        for (const { node, at, reach } of flesh) {
          middle.copy(at).applyMatrix4(node.matrixWorld);
          // Never further out than where he holds it himself.
          const room = min(reach, off.copy(end).addScaledVector(aim, step).distanceTo(middle)), near = off.copy(end).addScaledVector(lies, step).sub(middle).length();
          if (near >= room || near < .01) continue;
          lies.copy(middle).addScaledVector(off, room / near).sub(end).normalize();
          spin.multiplyScalar(exp(-9 * h));
        }
        speed.add(off.crossVectors(spin, lies).multiplyScalar(step));
        end.addScaledVector(lies, step);
        bend.setFromUnitVectors(aim.lerpVectors(before, posed, n / steps).normalize(), lies);
      }
    }
    from.copy(to);
    // Turn each link to lie along what was worked out.
    links[0].parent!.getWorldQuaternion(above);
    for (const [i, { posed, lies, turn }] of state.entries()) {
      const world = bend.setFromUnitVectors(posed, lies).multiply(turn);
      links[i].quaternion.copy(above.invert()).multiply(world);
      above.copy(world);
    }
    links[0].updateMatrixWorld(true);
  }
  // How far the tip is from where he holds it.
  get slack() {
    this.off.set(0, 0, 0);
    for (const { lies, posed } of this.state) this.off.add(lies).sub(posed);
    return this.off.length() * this.long;
  }
}
