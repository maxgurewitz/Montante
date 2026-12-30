import { MathUtils, Matrix4, Vector2, Vector3 } from "three";
import { humanFit } from "./humanFit";
import type { Joint } from "./skeleton";

type BodyHit = { fraction: number; normal: Vector2; radius: number };
const uprightRadius = .24;

// In the joint's scaled coordinates the ellipsoid is a unit sphere. Sweeping
// the fighter's upright axis past it gives a capsule with two spherical ends.
class BodyPart {
  private readonly inverse = new Matrix4();
  private readonly previous = new Matrix4();
  private readonly foot = new Vector3();
  private readonly x = new Vector3();
  private readonly up = new Vector3();
  private readonly z = new Vector3();
  private readonly p = new Vector3();
  private readonly d = new Vector3();
  private readonly unit = new Vector3();
  private upSq = 1;
  private height = 0;

  constructor(private readonly joint: Joint, private readonly center: Vector3, private readonly radii: Vector3) {}

  capturePose() {
    this.joint.updateWorldMatrix(true, false);
    this.previous.copy(this.joint.matrixWorld);
  }

  surfaceTravel(position: Vector3, radius: number) {
    const height = this.closest(0, 0);
    this.p.copy(position);
    this.p.y += radius + height;
    this.p.applyMatrix4(this.inverse).applyMatrix4(this.previous);
    return new Vector2(position.x - this.p.x, position.z - this.p.z);
  }

  prepare(position: Vector3, radius: number, height: number) {
    this.joint.updateWorldMatrix(true, false);
    const world = this.joint.matrixWorld;
    const padding = radius / world.getMaxScaleOnAxis();
    this.unit.copy(this.radii).addScalar(padding);
    this.inverse.copy(world).invert();
    this.x.setFromMatrixColumn(this.inverse, 0).divide(this.unit);
    this.up.setFromMatrixColumn(this.inverse, 1).divide(this.unit);
    this.z.setFromMatrixColumn(this.inverse, 2).divide(this.unit);
    this.foot.copy(position).applyMatrix4(this.inverse).sub(this.center).divide(this.unit).addScaledVector(this.up, radius);
    this.upSq = this.up.lengthSq();
    this.height = Math.max(0, height - 2 * radius);
  }

  private closest(dx: number, dz: number) {
    this.p.copy(this.foot).addScaledVector(this.x, dx).addScaledVector(this.z, dz);
    const h = MathUtils.clamp(-this.p.dot(this.up) / this.upSq, 0, this.height);
    this.p.addScaledVector(this.up, h);
    return h;
  }

  inside() {
    this.closest(0, 0);
    return this.p.lengthSq() < 1 - 1e-8;
  }

  contact(dx: number, dz: number) {
    const h = this.closest(dx, dz);
    const normal = new Vector2(this.p.dot(this.x), this.p.dot(this.z));
    const gradient = normal.length();
    if (gradient > 1e-8) normal.divideScalar(gradient);
    else {
      const m = this.joint.matrixWorld.elements;
      normal.set(m[0], m[2]).normalize();
      if (!normal.lengthSq()) normal.set(1, 0);
    }
    this.d.copy(this.x).multiplyScalar(-normal.y).addScaledVector(this.z, normal.x);
    if (h > 0 && h < this.height) this.d.addScaledVector(this.up, -this.d.dot(this.up) / this.upSq);
    // Local radius of curvature determines how the catch steps round the flank.
    return { normal, radius: MathUtils.clamp(gradient / Math.max(1e-9, this.d.lengthSq()), .2, 8) };
  }

  crossing(dx: number, dz: number, exit: boolean) {
    const direction = this.unit.copy(this.x).multiplyScalar(dx).addScaledVector(this.z, dz);
    const h0 = -this.foot.dot(this.up) / this.upSq;
    const dh = -direction.dot(this.up) / this.upSq;
    let best = Infinity;
    for (const region of [-1, 0, 1]) {
      this.p.copy(this.foot);
      this.d.copy(direction);
      if (region === 1) this.p.addScaledVector(this.up, this.height);
      if (region === 0) {
        this.p.addScaledVector(this.up, h0);
        this.d.addScaledVector(this.up, dh);
      }
      const a = this.d.lengthSq(), b = this.p.dot(this.d), c = this.p.lengthSq() - 1;
      const disc = b * b - a * c;
      if (a < 1e-14 || disc <= 0) continue;
      const root = Math.sqrt(disc);
      const t = exit ? (-b + root) / a : c / (-b + root);
      if (!Number.isFinite(t) || t < -1e-7 || t >= best) continue;
      const h = h0 + dh * t;
      if (region === -1 && h > 1e-7 || region === 1 && h < this.height - 1e-7 ||
        region === 0 && (h < -1e-7 || h > this.height + 1e-7)) continue;
      best = Math.max(0, t);
    }
    return best;
  }
}

export const bodyPart = (joint: Joint, center: Vector3, radii: Vector3) => new BodyPart(joint, center, radii);

// A large body that nobody can walk through.
export class SolidBody {
  constructor(private readonly parts: readonly BodyPart[]) {}

  capturePose() {
    for (const part of this.parts) part.capturePose();
  }

  touching(position: Vector3, margin: number) {
    return this.parts.some(part => {
      part.prepare(position, uprightRadius + margin, humanFit.skullY);
      return part.inside();
    });
  }

  firstImpact(position: Vector3, dx: number, dz: number, radius = uprightRadius) {
    if (dx * dx + dz * dz < 1e-14) return;
    let hit: BodyHit | undefined;
    for (const part of this.parts) {
      part.prepare(position, radius, humanFit.skullY);
      const t = part.crossing(dx, dz, false);
      if (t > 1 || t >= (hit?.fraction ?? Infinity)) continue;
      const contact = part.contact(t * dx, t * dz);
      if (contact.normal.x * dx + contact.normal.y * dz < 0) hit = { fraction: t, ...contact };
    }
    return hit;
  }

  separate(position: Vector3, radius = uprightRadius, height: number = humanFit.skullY) {
    let hit: { normal: Vector2; radius: number; distance: number; surfaceTravel: Vector2 } | undefined;
    for (const part of this.parts) {
      part.prepare(position, radius, height);
      if (!part.inside()) continue;
      const contact = part.contact(0, 0);
      const distance = part.crossing(contact.normal.x, contact.normal.y, true);
      if (Number.isFinite(distance) && distance > (hit?.distance ?? 0)) {
        hit = { ...contact, distance, surfaceTravel: part.surfaceTravel(position, radius) };
      }
    }
    if (!hit) return;
    const { normal } = hit;
    let step = hit.distance;
    hit.distance = 0;
    // Keep one escape direction through overlapping chest/haunch volumes.
    for (let i = 0; i < this.parts.length && step > 0; i++) {
      step += 1e-6;
      position.x += normal.x * step;
      position.z += normal.y * step;
      hit.distance += step;
      step = 0;
      for (const part of this.parts) {
        part.prepare(position, radius, height);
        if (!part.inside()) continue;
        const exit = part.crossing(normal.x, normal.y, true);
        if (Number.isFinite(exit)) step = Math.max(step, exit);
      }
    }
    return hit;
  }
}

export class ChimeraBody extends SolidBody {
  constructor(shoulders: Joint, pelvis: Joint, lion: Joint, ram: Joint) {
    const v = (x: number, y: number, z: number) => new Vector3(x, y, z);
    super([
      new BodyPart(shoulders, v(0, -.02, -.36), v(.59, .60, .90)),
      new BodyPart(pelvis, v(0, .025, .54), v(.51, .49, .70)),
      new BodyPart(lion, v(0, .005, .08), v(.39, .37, .42)),
      new BodyPart(ram, v(0, .015, -.02), v(.20, .23, .34)),
    ]);
  }
}
