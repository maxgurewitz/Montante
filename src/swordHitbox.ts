import { Box3, Matrix4, Mesh, Triangle, Vector3 } from "three";
import { ConvexHull } from "three/addons/math/ConvexHull.js";
import { greatsword, swordPoint } from "./greatsword";

// Sweep the padded cross-sections from one animated heel pose to the next.
const edgeAllowance = .08, tipAllowance = .18;
function bladeProfile(extended: boolean) {
  const sections = [
    [greatsword.heel, 0, greatsword.heelHalfWidth, .05],
    [greatsword.taperStart, 0, greatsword.taperHalfWidth, .05],
  ];
  if (extended) sections.push([swordPoint.taperStart, .011, swordPoint.halfWidth, .05]);
  sections.push([(extended ? swordPoint.tip : greatsword.tip) + tipAllowance,
    greatsword.tipOffset, greatsword.tipHalfWidth, .025]);
  const points: Vector3[] = [];
  for (const [height, center, halfWidth, thickness] of sections)
    for (const side of [-1, 1]) for (const face of [-1, 1])
      points.push(new Vector3(center + side*(halfWidth+edgeAllowance), height-greatsword.heel, face*thickness));
  return points;
}
const ordinary = bladeProfile(false), extended = bladeProfile(true);

export class BladeVolume {
  readonly bounds = new Box3();
  protected readonly corners: Vector3[] = [];
  private readonly hull = new ConvexHull();
  private readonly targetBounds = new Box3();
  private readonly sample = new Vector3();
  private readonly face = new Triangle();

  protected sizeCorners(count: number) {
    while (this.corners.length < count) this.corners.push(new Vector3());
    this.corners.length = count;
  }

  protected build() {
    this.bounds.setFromPoints(this.corners);
    this.hull.setFromPoints(this.corners);
  }

  mapFrom(source: BladeVolume, transform: (p: Vector3) => Vector3) {
    this.sizeCorners(source.corners.length);
    this.corners.forEach((p, i) => p.copy(transform(source.corners[i])));
    this.build();
    return this;
  }

  contains(p: Vector3) {
    return this.bounds.containsPoint(p) && this.hull.containsPoint(p);
  }

  closestPointToPoint(p: Vector3, out: Vector3) {
    if (this.contains(p)) return out.copy(p);
    let best = Infinity;
    for (const {edge} of this.hull.faces) {
      this.face.set(edge.vertex.point, edge.next.vertex.point, edge.prev.vertex.point);
      this.face.closestPointToPoint(p, this.sample);
      const d = this.sample.distanceToSquared(p);
      if (d < best) { best = d; out.copy(this.sample); }
    }
    return out;
  }

  skinContact(mesh: Mesh) {
    this.targetBounds.copy(mesh.geometry.boundingBox!).applyMatrix4(mesh.matrixWorld);
    if (!this.bounds.intersectsBox(this.targetBounds)) return;
    const skin = mesh.geometry.getAttribute("center");
    for (let i = 0; i < skin.count; i++) {
      this.sample.fromBufferAttribute(skin, i).applyMatrix4(mesh.matrixWorld);
      if (this.contains(this.sample)) return { point: this.sample.clone(), depth: 0 };
    }
  }
}

export class SwordHitbox extends BladeVolume {
  sweep(previousHeel: Matrix4, currentHeel: Matrix4, hasPoint = false) {
    const profile = hasPoint ? extended : ordinary;
    this.sizeCorners(2 * profile.length);
    profile.forEach((p, i) => {
      this.corners[i].copy(p).applyMatrix4(previousHeel);
      this.corners[i + profile.length].copy(p).applyMatrix4(currentHeel);
    });
    this.build();
  }
}
