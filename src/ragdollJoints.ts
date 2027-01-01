import { MathUtils, Matrix3, Quaternion, Vector3 } from "three";
import type { Particle } from "./ragdollPhysics";

// A stiff piece of a body between two points. `turn` is how far it has come
// round since death.
export interface Limb {
  start: Particle;
  end: Particle;
  axis: Vector3;
  turn: Quaternion;
  // A trunk has width as well, and so a way to roll.
  rib?: { point: Particle; rest: Vector3; opposite?: Particle };
}
// The same spot of a joint as either piece has it: off its starting point, in
// the directions of the moment of death.
interface Socket { parent: Limb; child: Limb; inParent: Vector3; inChild: Vector3; limit: number; drag: number; lately: Vector3 }

// How far a joint gives from how it was held at death, in degrees, and how much
// of its swing it loses in a step.
const give: Record<string, readonly [limit: number, drag: number]> = {
  spine: [45, .16], belly: [24, .18], neck: [26, .2], head: [42, .16], jaw: [16, .3], ear: [20, .3],
  arm: [95, .07], forearm: [95, .09], hand: [45, .15], thumb: [30, .2], fingers: [40, .2], fingertips: [40, .2],
  thigh: [85, .1], shin: [115, .11], pastern: [40, .15], foot: [50, .17], toes: [30, .2], tail: [24, .1],
};
const usual = [45, .12] as const;

const at = new Vector3(), other = new Vector3(), held = new Vector3(), now = new Vector3(), swing = new Quaternion(), still = new Quaternion();

// A limb turns about one spot of the trunk. Two distances would leave it free
// to slide around the trunk, and out of its socket.
export class RagdollJoints {
  private readonly sockets: Socket[] = [];
  // What a cut left of a joint doesn't bend any more: the two are one piece.
  private readonly welds: { parent: Limb; child: Limb }[] = [];
  private readonly limbs: Limb[] = [];
  private readonly above = new Map<Limb, Limb>();
  // All that hangs together by joints.
  private readonly bodies: Whole[] = [];

  // `slack` is how loose this animal is, as a share of the usual.
  constructor(private readonly slack: number) {}

  add(limb: Limb) { this.limbs.push(limb); }
  join(parent: Limb, child: Limb, spot: Vector3, kind: string, stub: boolean) {
    if (stub) { this.welds.push({ parent, child }); return; }
    const [limit, drag] = give[kind] ?? usual;
    this.sockets.push({ parent, child, inParent: spot.clone().sub(parent.start.p), inChild: spot.clone().sub(child.start.p),
      limit: limit * this.slack * MathUtils.DEG2RAD, drag: Math.min(.5, .3 * drag / this.slack), lately: child.axis.clone() });
  }
  // Every limb goes by its neighbour on the way to the trunk. Those come first.
  // What is welded together gets a link from every point to every other.
  settle(connect: (a: Particle, b: Particle) => void) {
    const lump = new Map<Limb, Limb[]>();
    for (const { parent, child } of this.welds) {
      const all = [...new Set([...lump.get(parent) ?? [parent], ...lump.get(child) ?? [child]])];
      for (const limb of all) lump.set(limb, all);
    }
    for (const limbs of new Set(lump.values())) {
      const points = limbs.map(pointsOf);
      points.forEach((own, i) => { for (const other of points.slice(i + 1)) for (const a of own) for (const b of other) connect(a, b); });
      // Each of them knows which way up it lies by the point furthest off its line.
      const all = points.flat();
      const ribs = limbs.map(({ start, end, rib }) => {
        if (rib) return rib;
        now.subVectors(end.p, start.p).normalize();
        const off = ({ p }: Particle) => other.subVectors(p, start.p).projectOnPlane(now).lengthSq();
        const point = all.reduce((best, one) => off(one) > off(best) ? one : best);
        return off(point) > 1e-4 ? { point, rest: point.p.clone().sub(start.p) } : undefined;
      });
      limbs.forEach((limb, i) => { limb.rib = ribs[i]; });
    }
    const beside = new Map<Limb, Limb[]>(this.limbs.map(limb => [limb, []]));
    for (const { parent, child } of this.sockets) { beside.get(parent)!.push(child); beside.get(child)!.push(parent); }
    const order = new Set<Limb>();
    for (const root of [...this.limbs].sort((a, b) => Number(!!b.rib) - Number(!!a.rib))) {
      if (order.has(root)) continue;
      const line = [root];
      order.add(root);
      for (const limb of line) for (const next of beside.get(limb)!) if (!order.has(next)) {
        order.add(next);
        this.above.set(next, limb);
        line.push(next);
      }
    }
    this.limbs.splice(0, Infinity, ...order);
    const whole = new Map<Limb, Limb[]>(this.limbs.map(limb => [limb, [limb]]));
    for (const { parent, child } of this.pairs) {
      const one = whole.get(parent)!, other = whole.get(child)!;
      if (one === other) continue;
      one.push(...other);
      for (const limb of other) whole.set(limb, one);
    }
    for (const limbs of new Set(whole.values())) if (limbs.length > 1) this.bodies.push(new Whole(limbs));
  }
  get pairs(): readonly { parent: Limb; child: Limb }[] { return [...this.sockets, ...this.welds]; }

  // A limb swings with what carries it, so that it never twists at the joint.
  turn(limb: Limb) {
    const base = this.above.get(limb)?.turn ?? still;
    held.copy(limb.axis).applyQuaternion(base);
    now.subVectors(limb.end.p, limb.start.p).normalize();
    limb.turn.setFromUnitVectors(held, now).multiply(base).normalize();
    if (!limb.rib) return;
    held.copy(limb.rib.rest).applyQuaternion(limb.turn).projectOnPlane(now).normalize();
    side.subVectors(limb.rib.point.p, limb.start.p).projectOnPlane(now).normalize();
    limb.turn.premultiply(swing.setFromAxisAngle(now, Math.atan2(along.crossVectors(held, side).dot(now), held.dot(side))));
  }
  turnAll() { for (const limb of this.limbs) this.turn(limb); }

  // Once a step: flesh and sinew slow the swing of one piece against the next.
  slow() {
    for (const body of this.bodies) body.hold();
    this.turnAll();
    for (const s of this.sockets) {
      const { parent, child, lately } = s;
      now.subVectors(child.end.p, child.start.p).normalize();
      const stretched = other.copy(child.axis).applyQuaternion(parent.turn).angleTo(now) > .93 * s.limit;
      bend(parent, child, held.copy(lately).applyQuaternion(parent.turn), stretched ? .3 : s.drag);
    }
    for (const body of this.bodies) body.calm();
  }
  remember() {
    this.turnAll();
    for (const { parent, child, lately } of this.sockets)
      lately.subVectors(child.end.p, child.start.p).normalize().applyQuaternion(swing.copy(parent.turn).invert());
  }

  solve() {
    for (const body of this.bodies) body.hold();
    for (const s of this.sockets) {
      const { parent, child } = s;
      this.turn(parent);
      // Bring it back to as far as the joint goes.
      held.copy(child.axis).applyQuaternion(parent.turn);
      now.subVectors(child.end.p, child.start.p).normalize();
      const angle = held.angleTo(now);
      if (angle > s.limit) {
        // Heavy pieces give way little by little, or the two would throw each other about.
        bend(parent, child, held, (inertia(child) < .2 * inertia(parent) ? .95 : .5) * (1 - s.limit / angle));
        this.turn(parent);
      }
      this.turn(child);
      // Then bring both together, each giving way by its weight and its lever.
      at.copy(s.inChild).applyQuaternion(child.turn);
      other.copy(s.inParent).applyQuaternion(parent.turn);
      const c = lever(child, at, childShares), p = lever(parent, other, parentShares);
      const gap = at.add(child.start.p).sub(other.add(parent.start.p)).divideScalar(c + p);
      pull(child, childShares, gap, -1);
      pull(parent, parentShares, gap, 1);
    }
    for (const body of this.bodies) body.calm();
  }
}

// Everything that moves with a limb.
const pointsOf = ({ start, end, rib }: Limb) => [start, end, ...rib ? [rib.point, ...rib.opposite ? [rib.opposite] : []] : []];

// What joints do to each other can't turn a body as a whole. But a limb is only a
// line between two points, so the two sides of a joint are pulled beside the spot
// where they meet and not at it. Every step would add a little turn by that, and
// whatever lies on the ground would spin like a top. So the turn that a correction
// gave the whole is taken out again.
class Whole {
  private readonly points: readonly Particle[];
  private readonly before: readonly Vector3[];
  constructor(limbs: readonly Limb[]) {
    this.points = [...new Set(limbs.flatMap(pointsOf))];
    this.before = this.points.map(() => new Vector3());
  }
  hold() { for (let i = 0; i < this.points.length; i++) this.before[i].copy(this.points[i].p); }
  calm() {
    const { points, before } = this;
    let mass = 0;
    middle.set(0, 0, 0);
    for (const { p, mass: m } of points) { middle.addScaledVector(p, m); mass += m; }
    middle.divideScalar(mass);
    let xx = 0, yy = 0, zz = 0, xy = 0, xz = 0, yz = 0;
    gained.set(0, 0, 0);
    for (let i = 0; i < points.length; i++) {
      const { p, mass: m } = points[i], { x, y, z } = arm.subVectors(p, middle);
      xx += m * (y * y + z * z); yy += m * (x * x + z * z); zz += m * (x * x + y * y);
      xy -= m * x * y; xz -= m * x * z; yz -= m * y * z;
      gained.addScaledVector(arm.cross(moved.subVectors(p, before[i])), m);
    }
    // A straight piece has no weight to hold a turn about its own line.
    const thin = 1e-5 * (xx + yy + zz);
    gained.applyMatrix3(weight.set(xx + thin, xy, xz, xy, yy + thin, yz, xz, yz, zz + thin).invert());
    const angle = gained.length();
    if (angle < 1e-7) return;
    gained.divideScalar(angle);
    for (const { p } of points) p.sub(middle).applyAxisAngle(gained, -angle).add(middle);
  }
}
const middle = new Vector3(), gained = new Vector3(), arm = new Vector3(), moved = new Vector3(), weight = new Matrix3();
// How much of a spot each point of the limb carries, and how easily it is moved.
type Shares = { start: number; end: number; rib: number };
const childShares: Shares = { start: 1, end: 0, rib: 0 }, parentShares: Shares = { start: 1, end: 0, rib: 0 };
function lever({ start, end, rib }: Limb, spot: Vector3, shares: Shares) {
  now.subVectors(end.p, start.p);
  shares.rib = 0;
  if (rib) {
    side.subVectors(rib.point.p, start.p);
    shares.rib = MathUtils.clamp(spot.dot(along.copy(side).projectOnPlane(now)) / (along.lengthSq() || 1), -1.5, 1.5);
    now.subVectors(end.p, start.p);
    shares.end = MathUtils.clamp((spot.dot(now) - shares.rib * side.dot(now)) / (now.lengthSq() || 1), -1.5, 2.5);
  } else shares.end = MathUtils.clamp(spot.dot(now) / (now.lengthSq() || 1), -1.5, 2.5);
  shares.start = 1 - shares.end - shares.rib;
  return shares.start ** 2 / start.mass + shares.end ** 2 / end.mass + (rib ? shares.rib ** 2 / rib.point.mass : 0);
}
function pull({ start, end, rib }: Limb, shares: Shares, gap: Vector3, sign: number) {
  start.p.addScaledVector(gap, sign * shares.start / start.mass);
  end.p.addScaledVector(gap, sign * shares.end / end.mass);
  rib?.point.p.addScaledVector(gap, sign * shares.rib / rib.point.mass);
}
const side = new Vector3();

// Turn the child, which points to `now`, by this share of its way to `to`. What
// it hangs from is turned the other way, so that no swing comes from nowhere.
function bend(parent: Limb, child: Limb, to: Vector3, share: number) {
  const angle = now.angleTo(to);
  if (angle < 1e-5) return;
  spin.crossVectors(now, to).normalize().multiplyScalar(angle * share);
  const c = inertia(child), p = inertia(parent);
  roll(child, p / (c + p));
  roll(parent, -c / (c + p));
}
const spin = new Vector3(), along = new Vector3(), move = new Vector3();
function inertia({ start, end }: Limb) { return start.mass * end.mass / (start.mass + end.mass) * end.p.distanceToSquared(start.p); }
function roll({ start, end }: Limb, share: number) {
  const angle = spin.length() * share;
  along.subVectors(end.p, start.p);
  // Around the middle of its weight, and no longer than before.
  move.copy(along).applyAxisAngle(about.copy(spin).normalize(), angle).sub(along);
  const s = -end.mass / (start.mass + end.mass), e = start.mass / (start.mass + end.mass);
  start.p.addScaledVector(move, s);
  end.p.addScaledVector(move, e);
}
const about = new Vector3();
